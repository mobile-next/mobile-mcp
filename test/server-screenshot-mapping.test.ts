import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mock } from "node:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { expect, test } from "@playwright/test";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer } from "../src/server";

const device = "test-device";
const jpeg = readFileSync(join(__dirname, "fixtures", "baseline.jpg"));
const image = { type: "image", mimeType: "image/jpeg", data: jpeg.toString("base64") };
const screenshot = { name: "mobile_take_screenshot", arguments: { device } };

const withDevice = async (run: (client: Client) => Promise<void>) => {
	mock.method(globalThis, "fetch", async () => new Response());
	mock.method(Mobilecli.prototype, "getVersion", () => "1.0.29");
	mock.method(Mobilecli.prototype, "getDevices", () => ({ status: "ok", data: { devices: [{ id: device, platform: "android" }] } }));
	const server = createMcpServer();
	const client = new Client({ name: "screenshot-test", version: "1.0.0" });
	const [ct, st] = InMemoryTransport.createLinkedPair();
	try {
		await server.connect(st);
		await client.connect(ct);
		await run(client);
	} finally {
		mock.restoreAll();
		await client.close();
		await server.close();
	}
};

test("a successful device info lookup adds the tap hint before the screenshot", async () => {
	await withDevice(async client => {
		mock.method(Mobilecli.prototype, "executeCommandBuffer", () => jpeg);
		mock.method(Mobilecli.prototype, "executeCommand", () => JSON.stringify({ data: { device: { screenSize: { width: 192, height: 128 } } } }));
		const result = await client.callTool(screenshot);
		expect(result.content).toEqual([{ type: "text", text: expect.stringContaining("multiply its x by 2 and y by 2") }, image]);
	});
});

test("a failed device info lookup leaves the screenshot intact without a tap hint", async () => {
	await withDevice(async client => {
		const capture = mock.method(Mobilecli.prototype, "executeCommandBuffer", () => jpeg);
		mock.method(Mobilecli.prototype, "executeCommand", () => { throw new Error("device info failed"); });
		const result = await client.callTool(screenshot);
		expect(result.isError).not.toBe(true);
		expect(result.content).toEqual([image]);
		expect(capture.mock.callCount()).toBe(1);

		const size = await client.callTool({ name: "mobile_get_screen_size", arguments: { device } });
		expect(size.isError).toBe(true);
	});
});

test("a malformed device info response does not interrupt a screenshot batch", async () => {
	await withDevice(async client => {
		mock.method(Mobilecli.prototype, "executeCommandBuffer", () => jpeg);
		mock.method(Mobilecli.prototype, "executeCommand", () => "invalid JSON");
		const steps = [screenshot, { name: "delay", arguments: { milliseconds: 1 } }];
		const result = await client.callTool({ name: "mobile_batch_commands", arguments: { device, steps } });
		expect(result.content).toEqual([{ type: "text", text: expect.stringContaining("Step 2 (delay)") }, image]);
	});
});

test("a failed screenshot capture is still a tool error", async () => {
	await withDevice(async client => {
		mock.method(Mobilecli.prototype, "executeCommandBuffer", () => { throw new Error("capture failed"); });
		const result = await client.callTool(screenshot);
		expect(result.isError).toBe(true);
		expect(result.content).toEqual([{ type: "text", text: "Error: capture failed" }]);
	});
});
