import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer, formatAvailableDevices } from "../src/server";

const bootedSimulator = {
	id: "A1B2C3",
	name: "iPhone 17",
	platform: "ios" as const,
	type: "simulator" as const,
	version: "26.0",
	state: "online" as const,
};

test("points to remote devices when no local device is available", () => {
	const response = JSON.parse(formatAvailableDevices([]));

	expect(response.devices).toEqual([]);
	expect(response.hint).toContain("mobile_list_remote_devices");
	expect(response.hint).toContain("ask");
});

test("returns only the devices when a local device is available", () => {
	const response = JSON.parse(formatAvailableDevices([bootedSimulator]));

	expect(response).toEqual({ devices: [bootedSimulator] });
});

test("reports iOS points and Android pixels without querying orientation", async () => {
	const devices = [
		{ ...bootedSimulator, id: "ipad", type: "real" },
		{ ...bootedSimulator, id: "android", platform: "android", type: "emulator" },
		bootedSimulator,
	];
	const original = Mobilecli.prototype.executeCommand;
	const env = process.env;
	const client = new Client({ name: "screen-size-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	Mobilecli.prototype.executeCommand = args => {
		if (args[0] === "--version") {
			return "mobilecli version 1.0.30";
		}
		if (args[0] === "devices") {
			return JSON.stringify({ status: "ok", data: { devices } });
		}
		if (args.join(" ") === "agent status --device " + bootedSimulator.id) {
			return JSON.stringify({ status: "ok" });
		}
		if (args[0] === "device" && args[1] === "info") {
			// The same scale can occur on either platform.
			const screenSize = { width: 1032, height: 1376, scale: 2 };
			return JSON.stringify({ status: "ok", data: { device: { screenSize } } });
		}
		throw new Error("Unexpected command: " + args.join(" "));
	};

	try {
		process.env = { ...env, MOBILEMCP_DISABLE_TELEMETRY: "1", MOBILEMCP_LEGACY_ROBOT: "0" };
		const server = createMcpServer();
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		for (const device of devices) {
			const result = await client.callTool({ name: "mobile_get_screen_size", arguments: { device: device.id } });
			expect(result.isError).toBeFalsy();
			const unit = device.platform === "ios" ? "points" : "pixels";
			expect(result.content).toMatchObject([{ text: "Screen size is 1032x1376 " + unit }]);
		}
	} finally {
		process.env = env;
		Mobilecli.prototype.executeCommand = original;
		await client.close();
	}
});
