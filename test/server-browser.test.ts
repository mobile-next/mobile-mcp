import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpServer } from "../src/server";
import { Mobilecli } from "../src/mobilecli";

const ANDROID_DEVICE = "emulator-5554";

interface FakeElement {
	innerText: string;
	outerHTML: string;
}

interface FakeDocument {
	body: FakeElement;
	documentElement: FakeElement;
	querySelectorAll: (selector: string) => FakeElement[];
}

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

const elementWithText = (text: string): FakeElement => ({ innerText: text, outerHTML: `<p>${text}</p>` });

// runs the script the tool sends, the way the browser would, against a page with the given elements
const pretendPageContains = (pageText: string, elementsBySelector: Record<string, FakeElement[]> = {}) => {
	const document: FakeDocument = {
		body: elementWithText(pageText),
		documentElement: { innerText: pageText, outerHTML: `<html>${pageText}</html>` },
		querySelectorAll: selector => elementsBySelector[selector] ?? [],
	};

	pretendMobilecliAnswersWebviewCommands((_command, args) => new Function("document", `return ${args[1]}`)(document));
};

const connectClient = async (): Promise<Client> => {
	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "browser-test", version: "1.0.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	await client.connect(clientTransport);
	return client;
};

const allowEvaluate = () => {
	process.env.MOBILEMCP_ALLOW_EVALUATE = "1";
};

const pretendExpressionEvaluatesTo = (result: unknown) => pretendMobilecliAnswersWebviewCommands(() => result);

const evaluate = (expression: string): Promise<ToolResult> => callTool("mobile_browser_evaluate", { tab: "2", expression });

const listToolNames = async (): Promise<string[]> => {
	const client = await connectClient();
	try {
		return (await client.listTools()).tools.map(tool => tool.name);
	} finally {
		await client.close();
	}
};

const callTool = async (name: string, args: Record<string, unknown>): Promise<ToolResult> => {
	const client = await connectClient();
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
	delete process.env.MOBILEMCP_ALLOW_EVALUATE;
});

test.afterEach(() => {
	Mobilecli.prototype.executeCommand = originalExecuteCommand;
	delete process.env.MOBILEMCP_ALLOW_EVALUATE;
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

test("reads the text of the whole page", async () => {
	pretendPageContains("Hello there");
	expect(await callTool("mobile_browser_get_content", { tab: "2" })).toEqual({ text: "Hello there", isError: false });
});

test("reads the html of the whole page", async () => {
	pretendPageContains("Hello there");
	const result = await callTool("mobile_browser_get_content", { tab: "2", format: "html" });
	expect(result.text).toBe("<html>Hello there</html>");
});

for (const selector of ["p", "[title=\"it's \\\\ quoted\"]", "-dash", "\"); throw new Error(\"injected\"); (\""]) {
	test(`reads every element that matches ${selector}`, async () => {
		pretendPageContains("Whole page", { [selector]: [elementWithText("One"), elementWithText("Two")] });
		const result = await callTool("mobile_browser_get_content", { tab: "2", selector });
		expect(result).toEqual({ text: "One\nTwo", isError: false });
	});
}

test("says so when no element matches the selector", async () => {
	pretendPageContains("Whole page");
	const result = await callTool("mobile_browser_get_content", { tab: "2", selector: "#missing" });
	expect(result.isError).toBe(true);
	expect(result.text).toContain("No element on the page matches the selector #missing");
});

test("reports an invalid selector", async () => {
	pretendMobilecliAnswersWebviewCommands(() => failLikeMobilecli("webview evaluate failed: SyntaxError: 'a[[' is not a valid selector."));
	const result = await callTool("mobile_browser_get_content", { tab: "2", selector: "a[[" });
	expect(result.isError).toBe(true);
	expect(result.text).toContain("'a[[' is not a valid selector");
});

test("cuts a long page and says how much is missing", async () => {
	pretendPageContains("x".repeat(20001));
	const result = await callTool("mobile_browser_get_content", { tab: "2" });
	expect(result.text.startsWith("x".repeat(20000) + "\n[Cut at 20000 of 20001 characters")).toBe(true);
});

test("does not cut a page that just fits", async () => {
	pretendPageContains("x".repeat(20000));
	const result = await callTool("mobile_browser_get_content", { tab: "2" });
	expect(result.text).toBe("x".repeat(20000));
});

test("has no evaluate tool unless it is allowed", async () => {
	expect(await listToolNames()).not.toContain("mobile_browser_evaluate");
	allowEvaluate();
	expect(await listToolNames()).toContain("mobile_browser_evaluate");
});

test("does not evaluate from a batch unless it is allowed", async () => {
	pretendExpressionEvaluatesTo("secret");
	const result = await callTool("mobile_batch_commands", { steps: [{ name: "mobile_browser_evaluate", arguments: { tab: "2", expression: "document.cookie" } }] });
	expect(result.isError).toBe(true);
	expect(result.text).toContain("Unknown tool in step 1: mobile_browser_evaluate");
	expect(webviewCommands).toEqual([]);
});

test("returns the result of an expression as json", async () => {
	allowEvaluate();
	pretendExpressionEvaluatesTo({ items: 2 });
	expect(await evaluate("-1")).toEqual({ text: "{\"items\":2}", isError: false });
	expect(argumentsAfterDoubleDash(webviewCommands[0])).toEqual(["2", "-1"]);
});

test("says undefined when an expression has no result", async () => {
	allowEvaluate();
	pretendExpressionEvaluatesTo(undefined);
	expect(await evaluate("localStorage.setItem('a', '1')")).toEqual({ text: "undefined", isError: false });
});

test("cuts a long result", async () => {
	allowEvaluate();
	pretendExpressionEvaluatesTo("x".repeat(30000));
	expect((await evaluate("'x'.repeat(30000)")).text).toContain("[Cut at 20000 of 30002 characters");
});

test("reports the error the page throws", async () => {
	allowEvaluate();
	pretendMobilecliAnswersWebviewCommands(() => failLikeMobilecli("webview evaluate failed: ReferenceError: nope is not defined"));
	const result = await evaluate("nope");
	expect(result.isError).toBe(true);
	expect(result.text).toContain("ReferenceError: nope is not defined");
});
