import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { mock } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mobilecli } from "../src/mobilecli";
import { MobileDevice } from "../src/mobile-device";
import { createMcpServer } from "../src/server";

const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYAAAAAMAAWgmWQ0AAAAASUVORK5CYII=", "base64");
// Pad the 1x1 PNG so one base64 image fits in 4 KiB but two do not.
const png = Buffer.concat([pixel, Buffer.alloc(1536)]);

const shot = { name: "mobile_take_screenshot", arguments: {} };
const size = { name: "mobile_get_screen_size", arguments: {} };
const list = { name: "mobile_list_elements_on_screen", arguments: {} };

const withClient = async (maxContentBytes: number, run: (client: Client) => Promise<void>) => {
	const server = createMcpServer({ maxContentBytes });
	const client = new Client({ name: "screenshot-test", version: "1" });
	const [ct, st] = InMemoryTransport.createLinkedPair();
	mock.method(Mobilecli.prototype, "getVersion", () => "1.0.29");
	mock.method(Mobilecli.prototype, "getDevices", () => ({ status: "ok", data: { devices: [{ id: "test", platform: "android" }] } }));
	mock.method(MobileDevice.prototype, "getScreenshot", async () => png);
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

test("an empty or truncated capture cannot replace an existing screenshot", async () => {
	const dir = mkdtempSync(join(tmpdir(), "screen-save-"));
	try {
		await withClient(4096, async client => {
			const jpeg = readFileSync(join(__dirname, "fixtures", "progressive.jpg"));
			const partial = Buffer.concat([pixel.subarray(0, -12), Buffer.alloc(9 * 1024 * 1024)]);
			let capture: Buffer = pixel;
			mock.method(MobileDevice.prototype, "getScreenshot", async () => capture);
			for (const [extension, good, bad] of [
				["png", pixel, Buffer.alloc(0)],
				["png", pixel, partial],
				["jpeg", jpeg, jpeg.subarray(0, -2)],
			] as const) {
				const saveTo = join(dir, "capture." + extension);
				const save = () => client.callTool({ name: "mobile_save_screenshot", arguments: { device: "test", saveTo } });
				writeFileSync(saveTo, "previous");
				capture = bad;
				expect((await save()).isError).toBe(true);
				expect(readFileSync(saveTo, "utf8")).toBe("previous");
				capture = good;
				expect((await save()).isError).toBeFalsy();
				expect(readFileSync(saveTo)).toEqual(good);
			}
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("an oversized inline screenshot suggests saving the file and leaves the connection usable", async () => {
	await withClient(512, async client => {
		const result = await client.callTool({ name: "mobile_take_screenshot", arguments: { device: "test" } });
		expect(result.isError).toBe(true);
		expect(result.content).toEqual([{ type: "text", text: expect.stringContaining("mobile_save_screenshot") }]);
		await client.ping();
	});
});

test("a batch counts base64 images together and keeps the first screenshot when the next one cannot fit", async () => {
	await withClient(4096, async client => {
		const result = await client.callTool({
			name: "mobile_batch_commands", arguments: { device: "test", steps: [shot, shot, size], stopOnError: false },
		});
		expect(result.content).toEqual([
			{ type: "text", text: expect.stringMatching(/Step 2 .*failed: Screenshot too large.*\nStep 3 .*Screen size/) },
			{ type: "image", mimeType: "image/png", data: png.toString("base64") },
		]);
	});
});

test("a batch measures escaped UTF-8 text before adding an image or a final listing", async () => {
	await withClient(4096, async client => {
		mock.method(MobileDevice.prototype, "getElementsOnScreen", async () => [{
			type: "TextView", text: '界"\n'.repeat(157), rect: { x: 0, y: 0, width: 1, height: 1 },
		}]);
		const batch = async (steps: typeof shot[], listElementsAtEnd = false) => {
			const result = await client.callTool({
				name: "mobile_batch_commands", arguments: { device: "test", steps, listElementsAtEnd },
			});
			expect(Buffer.byteLength(JSON.stringify(result.content))).toBeLessThanOrEqual(4096);
			return result.content;
		};

		expect(await batch([list, shot, size])).toEqual([
			{ type: "text", text: expect.stringMatching(/TextView.*\nStep 2 .*failed.*$/) },
		]);
		expect(await batch([shot], true)).toEqual([
			{ type: "text", text: expect.stringContaining("Element listing too large") },
			{ type: "image", mimeType: "image/png", data: png.toString("base64") },
		]);
	});
});

test("oversized text and error messages leave the connection usable", async () => {
	await withClient(512, async client => {
		mock.method(MobileDevice.prototype, "getRawUIHierarchy", async () => "界".repeat(200));
		mock.method(MobileDevice.prototype, "getElementsOnScreen", async () => { throw new Error('"'.repeat(512)); });
		for (const format of ["raw", "text"]) {
			const result = await client.callTool({ name: list.name, arguments: { device: "test", format } });
			expect(result.isError).toBe(true);
			expect(result.content).toEqual([{ type: "text", text: expect.stringContaining("too large for stdio") }]);
		}
		await client.ping();
	});
});

test("a tap that ran after a near-limit screenshot is reported as completed", async () => {
	await withClient(4096, async client => {
		const image = Buffer.concat([png], 2754);
		mock.method(MobileDevice.prototype, "getScreenshot", async () => image);
		const tap = mock.method(MobileDevice.prototype, "tap", async () => undefined);
		const click = { name: "mobile_click_on_screen_at_coordinates", arguments: { x: 1, y: 1 } };
		const result = await client.callTool({
			name: "mobile_batch_commands", arguments: { device: "test", steps: [shot, click, click] },
		});
		expect(tap.mock.callCount()).toBe(2);
		expect(result.content).toEqual([
			{ type: "text", text: expect.stringContaining("Step 2 completed") },
			{ type: "image", mimeType: "image/png", data: image.toString("base64") },
		]);
	});
});

test("repeated omissions keep the image, distinguish failures and run later steps", async () => {
	await withClient(4096, async client => {
		const image = Buffer.concat([png], 2754);
		mock.method(MobileDevice.prototype, "getScreenshot", async () => image);
		const tap = mock.method(MobileDevice.prototype, "tap", async () => { throw new Error("Tap rejected"); });
		const click = { name: "mobile_click_on_screen_at_coordinates", arguments: { x: 1, y: 1 } };
		const steps = [shot, ...Array(8).fill(size), click, click];
		const result = await client.callTool({
			name: "mobile_batch_commands", arguments: { device: "test", steps, stopOnError: false },
		});
		expect(tap.mock.callCount()).toBe(2);
		expect(Buffer.byteLength(JSON.stringify(result.content))).toBeLessThanOrEqual(4096);
		expect(result.content).toEqual([
			{ type: "text", text: expect.stringMatching(/7 completed.*2 failed/) },
			{ type: "image", mimeType: "image/png", data: image.toString("base64") },
		]);
	});
});
