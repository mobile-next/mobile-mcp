import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { mock } from "node:test";
import { Mobilecli } from "../src/mobilecli";
import { MobileDevice } from "../src/mobile-device";
import { createMcpServer } from "../src/server";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYAAAAAMAAWgmWQ0AAAAASUVORK5CYII=";

const withClient = async (maxInlineImageChars: number, run: (client: Client) => Promise<void>) => {
	const server = createMcpServer({ maxInlineImageChars });
	const client = new Client({ name: "screenshot-test", version: "1" });
	const [ct, st] = InMemoryTransport.createLinkedPair();
	mock.method(Mobilecli.prototype, "getVersion", () => "1.0.29");
	mock.method(Mobilecli.prototype, "getDevices", () => ({ status: "ok", data: { devices: [{ id: "test", platform: "android" }] } }));
	mock.method(MobileDevice.prototype, "getScreenshot", async () => Buffer.from(png, "base64"));
	mock.method(MobileDevice.prototype, "getScreenSize", async () => ({ width: 1, height: 1, scale: 1 }));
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

test("an oversized inline screenshot suggests saving the file and leaves the connection usable", async () => {
	await withClient(png.length - 1, async client => {
		const result = await client.callTool({ name: "mobile_take_screenshot", arguments: { device: "test" } });
		expect(result.isError).toBe(true);
		expect(result.content).toEqual([{ type: "text", text: expect.stringContaining("mobile_save_screenshot") }]);
		await client.ping();
	});
});

test("a batch counts base64 images together and keeps the first screenshot when the next one cannot fit", async () => {
	await withClient(png.length, async client => {
		const step = { name: "mobile_take_screenshot", arguments: {} };
		const result = await client.callTool({
			name: "mobile_batch_commands", arguments: { device: "test", steps: [step, step] },
		});
		expect(result.content).toEqual([
			{ type: "text", text: expect.stringContaining("Step 2 (mobile_take_screenshot) failed") },
			{ type: "image", mimeType: "image/png", data: png },
		]);
	});
});
