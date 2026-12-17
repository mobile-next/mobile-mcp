import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpServer } from "../src/server";
import { Mobilecli } from "../src/mobilecli";

const ANDROID_DEVICE = "emulator-5554";
const IOS_SIMULATOR = "11111111-2222-3333-4444-555555555555";

const originalExecuteCommand = Mobilecli.prototype.executeCommand;

let foldCalls: string[][] = [];

// answers the mobilecli commands that mobile_fold_device runs, as if a foldable android emulator and a foldable ios simulator are attached
const pretendFoldableDevicesAreAttached = () => {
	foldCalls = [];
	Mobilecli.prototype.executeCommand = function(args: string[]): string {
		if (args[0] === "--version") {
			return "mobilecli version 1.0.27";
		}

		if (args[0] === "devices") {
			return JSON.stringify({ status: "ok", data: { devices: [
				{ id: ANDROID_DEVICE, name: "Pixel Fold", platform: "android", type: "emulator", version: "15", state: "online" },
				{ id: IOS_SIMULATOR, name: "iPhone Duo", platform: "ios", type: "simulator", version: "27.0", state: "online" },
			] } });
		}

		if (args[0] === "agent" && args[1] === "status") {
			return JSON.stringify({ status: "ok", data: { message: "agent is running" } });
		}

		if (args[0] === "device" && args[1] === "fold") {
			foldCalls.push(args);
			return JSON.stringify({ status: "ok", data: {} });
		}

		throw new Error(`unexpected mobilecli command: ${args.join(" ")}`);
	};
};

const callFold = async (args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> => {
	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "fold-test", version: "1.0.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	await client.connect(clientTransport);
	try {
		const result: any = await client.callTool({ name: "mobile_fold_device", arguments: args });
		return { text: result.content[0].text, isError: result.isError === true };
	} finally {
		await client.close();
	}
};

test.beforeEach(() => {
	pretendFoldableDevicesAreAttached();
});

test.afterEach(() => {
	Mobilecli.prototype.executeCommand = originalExecuteCommand;
});

for (const device of [ANDROID_DEVICE, IOS_SIMULATOR]) {
	test.describe(device === ANDROID_DEVICE ? "android emulator" : "ios simulator", () => {
		test("folds to a named posture", async () => {
			const result = await callFold({ device, posture: "half-open" });
			expect(result).toEqual({ text: "Changed device posture to half-open", isError: false });
			expect(foldCalls).toEqual([["device", "fold", "half-open", "--device", device]]);
		});

		test("sets the hinge to an angle in degrees", async () => {
			const result = await callFold({ device, angle: 120 });
			expect(result).toEqual({ text: "Set device hinge angle to 120 degrees", isError: false });
			expect(foldCalls).toEqual([["device", "fold", "120", "--device", device]]);
		});
	});
}

test("rejects posture and angle together", async () => {
	const result = await callFold({ device: ANDROID_DEVICE, posture: "open", angle: 45 });
	expect(result.isError).toBe(true);
	expect(result.text).toContain("Provide either posture or angle, not both");
	expect(foldCalls).toEqual([]);
});

test("rejects a call with neither posture nor angle", async () => {
	const result = await callFold({ device: ANDROID_DEVICE });
	expect(result.isError).toBe(true);
	expect(result.text).toContain("Either posture or angle is required");
	expect(foldCalls).toEqual([]);
});

test("rejects an angle outside 0-180", async () => {
	const result = await callFold({ device: ANDROID_DEVICE, angle: 200 });
	expect(result.isError).toBe(true);
	expect(foldCalls).toEqual([]);
});

test("does not call the angle iOS only", async () => {
	const tools = await (async () => {
		process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
		const server = createMcpServer();
		const client = new Client({ name: "fold-description-test", version: "1.0.0" });
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		try {
			return (await client.listTools()).tools as any[];
		} finally {
			await client.close();
		}
	})();
	const fold = tools.find(tool => tool.name === "mobile_fold_device");
	expect(fold.inputSchema.properties.angle.description).not.toContain("iOS only");
});
