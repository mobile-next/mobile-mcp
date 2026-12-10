import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpServer } from "../src/server";
import { Mobilecli } from "../src/mobilecli";

const ANDROID_DEVICE = "emulator-5554";

interface ToolResult {
	text: string;
	isError: boolean;
}

interface FakeTab {
	id: string;
	url: string;
	title: string;
	isVisible: boolean;
}

type WebviewAnswer = (command: string, args: string[]) => unknown;

const originalExecuteCommand = Mobilecli.prototype.executeCommand;
let webviewCommands: string[][] = [];
let webviewTimeouts: (number | undefined)[] = [];

const argumentsAfterDoubleDash = (args: string[]): string[] => args.slice(args.indexOf("--") + 1);

// answers as if one android emulator is attached, and records the webview commands it was sent
const pretendMobilecliAnswersWebviewCommands = (answer: WebviewAnswer) => {
	Mobilecli.prototype.executeCommand = function(args: string[], timeoutMs?: number): string {
		if (args[0] === "--version") {
			return "mobilecli version 1.0.25";
		}

		if (args[0] === "devices") {
			return JSON.stringify({ status: "ok", data: { devices: [{ id: ANDROID_DEVICE, name: "Pixel", platform: "android", type: "emulator", version: "15", state: "online" }] } });
		}

		if (args[0] === "webview") {
			webviewCommands.push(args);
			webviewTimeouts.push(timeoutMs);
			return JSON.stringify({ status: "ok", data: answer(args[1], argumentsAfterDoubleDash(args)) });
		}

		throw new Error(`unexpected mobilecli command: ${args.join(" ")}`);
	};
};

const pretendBrowserHasTabs = (tabs: FakeTab[]) => pretendMobilecliAnswersWebviewCommands(() => tabs);

// the way execFileSync fails when mobilecli exits 1
const failLikeMobilecli = (message: string): never => {
	throw Object.assign(new Error("Command failed: mobilecli webview"), { stdout: JSON.stringify({ status: "error", error: message }) });
};

const isPageIdentityQuery = (expression: string): boolean => expression.includes("timeOrigin");

// like safari, which keeps answering for the previous page for a while after a reload
const pretendPageIsReplacedAfter = (identityQueries: number) => {
	let queries = 0;
	pretendMobilecliAnswersWebviewCommands((command, args) => {
		if (command !== "eval") {
			return { status: "ok" };
		}

		if (isPageIdentityQuery(args[1])) {
			queries++;
			return queries > identityQueries ? "new page" : "old page";
		}

		return { url: "https://example.com/", title: queries > identityQueries ? "New" : "Old" };
	});
};

const callTool = async (name: string, args: Record<string, unknown>): Promise<ToolResult> => {
	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "browser-test", version: "1.0.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	await client.connect(clientTransport);
	try {
		const result: any = await client.callTool({ name, arguments: { device: ANDROID_DEVICE, ...args } });
		return { text: result.content[0].text, isError: result.isError === true };
	} finally {
		await client.close();
	}
};

const webviewCommandNames = (): string[] => webviewCommands.map(args => args[1]);

test.beforeEach(() => {
	webviewCommands = [];
	webviewTimeouts = [];
	delete process.env.MOBILEMCP_ALLOW_UNSAFE_URLS;
});

test.afterEach(() => {
	Mobilecli.prototype.executeCommand = originalExecuteCommand;
});

test("lists the visible tab first", async () => {
	pretendBrowserHasTabs([
		{ id: "1", url: "https://example.com/hidden", title: "Hidden", isVisible: false },
		{ id: "2", url: "https://example.com/shown", title: "Shown \"quoted\"", isVisible: true },
	]);

	const result = await callTool("mobile_browser_list_tabs", {});
	expect(result.text.split("\n")).toEqual([
		"tab=2 visible title=\"Shown \\\"quoted\\\"\" url=https://example.com/shown",
		"tab=1 title=\"Hidden\" url=https://example.com/hidden",
	]);
});

test("says how to open a browser when there are no tabs", async () => {
	pretendBrowserHasTabs([]);
	const result = await callTool("mobile_browser_list_tabs", {});
	expect(result.isError).toBe(true);
	expect(result.text).toContain("mobile_open_url");
});

test("says how to open a browser when another app is in the foreground", async () => {
	pretendMobilecliAnswersWebviewCommands(() => failLikeMobilecli("webview list failed: not debuggable"));
	const result = await callTool("mobile_browser_list_tabs", {});
	expect(result.isError).toBe(true);
	expect(result.text).toContain("mobile_open_url");
	expect(result.text).toContain("webview list failed: not debuggable");
});

test("goes to a url and reports the page it landed on", async () => {
	pretendMobilecliAnswersWebviewCommands(command => command === "eval" ? { url: "https://example.com/home", title: "Home" } : { status: "ok" });
	const result = await callTool("mobile_browser_navigate", { tab: "2", action: "goto", url: "HTTPS://example.com" });
	expect(result.text).toBe("Page is now title=\"Home\" url=https://example.com/home");
	expect(webviewCommandNames()).toEqual(["goto", "wait", "eval"]);
	expect(argumentsAfterDoubleDash(webviewCommands[0])).toEqual(["2", "https://example.com"]);
});

for (const action of ["back", "forward", "reload"]) {
	test(`waits for the previous page to be replaced on ${action}`, async () => {
		pretendPageIsReplacedAfter(3);
		const result = await callTool("mobile_browser_navigate", { tab: "2", action });
		expect(result.text).toBe("Page is now title=\"New\" url=https://example.com/");
	});
}

test("limits how long every mobilecli call can block", async () => {
	pretendPageIsReplacedAfter(2);
	await callTool("mobile_browser_navigate", { tab: "2", action: "reload" });

	const [identify, reload, ...rest] = webviewTimeouts;
	const [firstPoll, secondPoll] = rest;
	expect([identify, reload]).toEqual([45000, 45000]);
	expect(firstPoll).toBe(10000);
	expect(secondPoll).toBeLessThan(10000);
	expect(webviewTimeouts).not.toContain(undefined);
});

test("says so when mobilecli does not answer in time", async () => {
	pretendMobilecliAnswersWebviewCommands(() => {
		throw Object.assign(new Error("spawnSync mobilecli ETIMEDOUT"), { code: "ETIMEDOUT", stdout: "" });
	});

	const result = await callTool("mobile_browser_navigate", { tab: "2", action: "reload" });
	expect(result).toEqual({ text: "mobilecli did not answer in time. Please fix the issue and try again.", isError: true });
});

test("requires a url to go to", async () => {
	pretendBrowserHasTabs([]);
	const result = await callTool("mobile_browser_navigate", { tab: "2", action: "goto" });
	expect(result.isError).toBe(true);
	expect(result.text).toContain("url is required");
	expect(webviewCommands).toEqual([]);
});

for (const url of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "file:///etc/hosts", "-h"]) {
	test(`does not navigate to ${url}`, async () => {
		pretendBrowserHasTabs([]);
		const result = await callTool("mobile_browser_navigate", { tab: "2", action: "goto", url });
		expect(result.isError).toBe(true);
		expect(result.text).toContain("Only http:// and https:// URLs are allowed");
		expect(webviewCommands).toEqual([]);
	});
}

test("reports the reason mobilecli gives for a failure", async () => {
	pretendMobilecliAnswersWebviewCommands(() => failLikeMobilecli("webview not found: 9"));
	const result = await callTool("mobile_browser_navigate", { tab: "9", action: "reload" });
	expect(result).toEqual({ text: "webview not found: 9. Please fix the issue and try again.", isError: true });
});
