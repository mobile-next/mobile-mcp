import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { EventEmitter, once } from "node:events";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { MobileDevice } from "../src/mobile-device";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer, stopActiveRecordings, waitForRecordingStops } from "../src/server";

const device = "emulator-5554";

async function withLogClient(run: (client: Client, commands: string[]) => Promise<void>) {
	const { executeCommand, spawnCommand } = Mobilecli.prototype;
	const getLogs = MobileDevice.prototype.getLogs;
	const env = process.env;
	const client = new Client({ name: "logs-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const commands: string[] = [];
	try {
		process.env = { ...env, MOBILEMCP_DISABLE_TELEMETRY: "1", MOBILEMCP_LEGACY_ROBOT: "0" };
		Mobilecli.prototype.executeCommand = args => {
			commands.push(args[0]);
			return args[0] === "--version" ? "mobilecli version 1.0.29"
				: JSON.stringify({ status: "ok", data: { devices: [{ id: device, platform: "android", type: "emulator" }] } });
		};
		await createMcpServer().connect(serverTransport);
		await client.connect(clientTransport);
		await run(client, commands);
	} finally {
		MobileDevice.prototype.getLogs = getLogs;
		Mobilecli.prototype.executeCommand = executeCommand;
		Mobilecli.prototype.spawnCommand = spawnCommand;
		process.env = env;
		await client.close();
	}
}

test("log filters use a total deadline and unfiltered calls keep the idle timeout", async ({}, testInfo) => {
	await withLogClient(async client => {
		const calls: Parameters<MobileDevice["getLogs"]>[] = [];
		MobileDevice.prototype.getLogs = async (limit, filters, timeout, mode) => {
			calls.push([limit, filters, timeout, mode]);
			return "";
		};
		const logs = (args: Record<string, unknown>) => client.callTool({
			name: "mobile_get_device_logs", arguments: { device, limit: 8, ...args }
		});
		const filter = ["tag=ActivityManager"];
		expect((await logs({ filter })).content[0]).toMatchObject({ text: "No matching log entries received" });
		expect((await logs({})).content[0]).toMatchObject({ text: "No log entries received" });
		const saveTo = testInfo.outputPath("empty.jsonl");
		const saved = await logs({ filter, timeoutSeconds: 5, saveTo });
		expect(saved.content[0]).toMatchObject({ text: `Saved 0 log entries to: ${saveTo}` });
		expect(readFileSync(saveTo, "utf8")).toBe("");
		await logs({ timeoutSeconds: 2 });
		for (const timeoutSeconds of [0, 0.5, 2147484]) {
			expect((await logs({ filter, timeoutSeconds })).isError).toBe(true);
		}
		expect(calls).toEqual([
			[8, filter, 20000, "total"],
			[8, [], 30000, "idle"],
			[8, filter, 5000, "total"],
			[8, [], 2000, "total"],
		]);
	});
});

test("cancelling a log capture preserves the file and stops the batch", async ({}, testInfo) => {
	await withLogClient(async (client, commands) => {
		const child = new EventEmitter() as any;
		child.stdout = new EventEmitter();
		child.kill = () => {
			child.killed = true;
			child.emit("close", null);
		};
		Mobilecli.prototype.spawnCommand = () => {
			child.emit("started");
			return child;
		};
		const saveTo = testInfo.outputPath("existing.jsonl");
		writeFileSync(saveTo, "PREVIOUS");
		const controller = new AbortController();
		const started = once(child, "started");
		const call = client.callTool({
			name: "mobile_batch_commands", arguments: { device, stopOnError: false, steps: [
				{ name: "mobile_get_device_logs", arguments: { saveTo, timeoutSeconds: 2 } },
				{ name: "mobile_list_available_devices", arguments: {} },
			] }
		}, { signal: controller.signal });
		await started;
		child.stdout.emit("data", Buffer.from('{"message":"partial"}\n'));
		controller.abort();
		await expect(call).rejects.toThrow();
		await client.ping();
		expect(child.killed).toBe(true);
		expect(readFileSync(saveTo, "utf8")).toBe("PREVIOUS");
		expect(commands).toEqual(["--version", "devices"]);
	});
});

const video = Buffer.from("\x00\x00\x00\x09moovX\x00\x00\x00\x09mdatX");

function mockRecorder() {
	const recorder = new EventEmitter() as any;
	recorder.kill = () => {
		recorder.killed = true;
		setImmediate(() => {
			recorder.emit("exit", 0);
			recorder.emit("close", 0);
		});
	};
	return recorder;
}

test("cancelling log capture also stops a recording started by the same batch", async ({}, testInfo) => {
	await withLogClient(async client => {
		const recorder = mockRecorder();
		recorder.kill = () => { recorder.killed = true; };
		const output = testInfo.outputPath("capture.mp4");
		Mobilecli.prototype.spawnCommand = args => {
			writeFileSync(args[args.indexOf("--output") + 1], video);
			return recorder;
		};
		MobileDevice.prototype.getLogs = async (_limit, _filters, _timeout, _mode, signal) => {
			recorder.emit("collecting");
			await once(signal!, "abort");
			return "";
		};

		const controller = new AbortController();
		const collecting = once(recorder, "collecting");
		const call = client.callTool({
			name: "mobile_batch_commands", arguments: { device, steps: [
				{ name: "mobile_start_screen_recording", arguments: { output } },
				{ name: "mobile_get_device_logs", arguments: { timeoutSeconds: 2 } },
				{ name: "mobile_stop_screen_recording", arguments: {} },
			] }
		}, { signal: controller.signal });
		await collecting;
		await waitForRecordingStops();
		controller.abort();
		await expect(call).rejects.toThrow();
		await client.ping();
		expect(recorder.killed).toBe(true);
		let finished = false;
		const pending = waitForRecordingStops().then(() => { finished = true; });
		await new Promise(resolve => setImmediate(resolve));
		const finishedBeforeClose = finished;
		recorder.emit("exit", 0);
		recorder.emit("close", 0);
		await pending;
		expect(finishedBeforeClose).toBe(false);
		expect(readFileSync(output)).toEqual(video);
	});
});

test("a late exit from a failed recorder leaves its replacement stoppable", async ({}, testInfo) => {
	await withLogClient(async client => {
		const first = mockRecorder();
		const second = mockRecorder();
		const children = [first, second];
		Mobilecli.prototype.spawnCommand = args => {
			writeFileSync(args[args.indexOf("--output") + 1], video);
			return children.shift();
		};
		const start = (name: string) => client.callTool({
			name: "mobile_start_screen_recording", arguments: { device, output: testInfo.outputPath(name) },
		});

		expect((await start("first.mp4")).isError).toBeFalsy();
		first.emit("error", new Error("recorder failed"));
		expect((await start("second.mp4")).isError).toBeFalsy();
		first.emit("exit", 1);
		first.emit("close", 1);

		const stopped = await client.callTool({ name: "mobile_stop_screen_recording", arguments: { device } });
		expect(stopped.isError).toBeFalsy();
		expect(second.killed).toBe(true);
	});
});

test("shutdown saves a recording from an already completed request", async ({}, testInfo) => {
	await withLogClient(async client => {
		const recorder = mockRecorder();
		const output = testInfo.outputPath("shutdown.mp4");
		Mobilecli.prototype.spawnCommand = args => {
			writeFileSync(args[args.indexOf("--output") + 1], video);
			return recorder;
		};

		const started = await client.callTool({ name: "mobile_start_screen_recording", arguments: { device, output } });
		expect(started.isError).toBeFalsy();
		expect(recorder.killed).toBeFalsy();
		stopActiveRecordings();
		expect(recorder.killed).toBe(true);
		await waitForRecordingStops();
		expect(readFileSync(output)).toEqual(video);
	});
});

for (const batch of [false, true]) {
	test(`a completed HTTP ${batch ? "batch" : "start"} leaves the recording running`, async ({}, testInfo) => {
		await withLogClient(async () => {
			const recorder = mockRecorder();
			Mobilecli.prototype.spawnCommand = args => {
				writeFileSync(args[args.indexOf("--output") + 1], video);
				return recorder;
			};

			const start = { name: "mobile_start_screen_recording", arguments: { device, output: testInfo.outputPath("timed.mp4"), timeLimit: 10 } };
			const params = batch ? { name: "mobile_batch_commands", arguments: { device, steps: [start] } } : start;
			const handler = createMcpHandler(() => createMcpServer());
			const controller = new AbortController();
			const response = await handler.fetch(new Request("http://localhost/mcp", {
				method: "POST",
				headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }),
				signal: controller.signal,
			}));
			expect(await response.text()).toContain("Screen recording started");
			// The HTTP transport may close the request after delivering its response.
			controller.abort();
			await new Promise(resolve => setImmediate(resolve));
			expect(recorder.killed).toBeFalsy();
			recorder.exitCode = 0;
			recorder.emit("exit", 0);
			recorder.emit("close", 0);
			expect(readFileSync(start.arguments.output)).toEqual(video);
		});
	});
}
