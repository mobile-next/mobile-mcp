import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpServer } from "../src/server";
import { Mobilecli } from "../src/mobilecli";

const DEVICE = "emulator-5554";

const originalExecuteCommand = Mobilecli.prototype.executeCommand;

let swipes: string[] = [];

// answers the mobilecli commands that mobile_swipe_on_screen runs, as if an emulator with this screen is attached
const pretendDeviceIsAttached = (screenSize?: { width: number; height: number; scale: number }) => {
	swipes = [];
	Mobilecli.prototype.executeCommand = function(args: string[]): string {
		if (args[0] === "--version") {
			return "mobilecli version 1.0.30";
		}

		if (args[0] === "devices") {
			return JSON.stringify({ status: "ok", data: { devices: [
				{ id: DEVICE, name: "Pixel", platform: "android", type: "emulator", version: "16", state: "online" },
			] } });
		}

		if (args[0] === "agent" && args[1] === "status") {
			return JSON.stringify({ status: "ok", data: { message: "agent is running" } });
		}

		if (args[0] === "device" && args[1] === "info") {
			return JSON.stringify({ status: "ok", data: { device: { screenSize } } });
		}

		if (args[0] === "io" && args[1] === "swipe") {
			swipes.push(args[2]);
			return JSON.stringify({ status: "ok", data: {} });
		}

		throw new Error(`unexpected mobilecli command: ${args.join(" ")}`);
	};
};

const swipe = async (args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> => {
	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "swipe-distance-test", version: "1.0.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	await client.connect(clientTransport);
	try {
		const result: any = await client.callTool({ name: "mobile_swipe_on_screen", arguments: { device: DEVICE, ...args } });
		return { text: result.content[0].text, isError: result.isError === true };
	} finally {
		await client.close();
	}
};

test.beforeEach(() => {
	pretendDeviceIsAttached({ width: 402, height: 874, scale: 3 });
});

test.afterEach(() => {
	Mobilecli.prototype.executeCommand = originalExecuteCommand;
});

for (const [direction, distance, coordinates] of [
	["up", 100, "201,487,201,387"],
	["down", 500, "201,187,201,687"],
	["left", 200, "301,437,101,437"],
	["right", 200, "101,437,301,437"],
] as const) {
	test(`swipes ${direction} ${distance} pixels across the center when no point is given`, async () => {
		const result = await swipe({ direction, distance });
		expect(result).toEqual({ text: `Swiped ${direction} ${distance} pixels on screen`, isError: false });
		expect(swipes).toEqual([coordinates]);
	});
}

test("shortens a distance that does not fit and says so", async () => {
	const result = await swipe({ direction: "up", distance: 1000 });
	expect(result.text).toBe("Swiped up 524 pixels on screen, the longest swipe that fits");
	expect(swipes).toEqual(["201,699,201,175"]);
});

test("keeps the default swipe when no distance is given", async () => {
	const result = await swipe({ direction: "up" });
	expect(result.text).toBe("Swiped up on screen");
	expect(swipes).toEqual(["201,637,201,237"]);
});

test("asks for a starting point when the screen size is unknown", async () => {
	pretendDeviceIsAttached(undefined);
	const result = await swipe({ direction: "up", distance: 100 });
	expect(result.text).toContain("Provide x and y");
	expect(swipes).toEqual([]);
});
