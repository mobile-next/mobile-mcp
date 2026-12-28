import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { EventEmitter, once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer, stopActiveRecordings, waitForRecordingStops } from "../src/server";

const device = "emulator-5554";
// Two nine-byte MP4 boxes with one byte of payload each.
const video = Buffer.from("\x00\x00\x00\x09moovX\x00\x00\x00\x09mdatX");

async function withRecorder(run: (client: Client, dir: string, child: EventEmitter, recordingPath: () => string) => Promise<void>) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recording-test-"));
	const tmpdir = os.tmpdir;
	let recordingPath: string;
	const execute = Mobilecli.prototype.executeCommand;
	const spawn = Mobilecli.prototype.spawnCommand;
	const child = new EventEmitter() as any;
	child.kill = () => {
		child.killed = true;
		child.emit("exit");
	};
	Mobilecli.prototype.executeCommand = args => args[0] === "--version" ? "mobilecli version 1.0.29"
		: JSON.stringify({ status: "ok", data: { devices: [{ id: device, platform: "android", type: "emulator" }] } });
	Mobilecli.prototype.spawnCommand = args => {
		const file = args[args.indexOf("--output") + 1];
		fs.writeFileSync(file, video);
		recordingPath = file;
		return child;
	};

	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "recording-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	try {
		os.tmpdir = () => dir;
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		await run(client, dir, child, () => recordingPath);
	} finally {
		os.tmpdir = tmpdir;
		Mobilecli.prototype.executeCommand = execute;
		Mobilecli.prototype.spawnCommand = spawn;
		await client.close();
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

async function checkOutputReservation(useTempPath: boolean) {
	await withRecorder(async (client, dir, child, recordingPath) => {
		const destination = useTempPath ? undefined : path.join(dir, "capture.mp4");
		const start = (id = device, file = destination) => client.callTool({
			name: "mobile_start_screen_recording", arguments: { device: id, output: file },
		});
		if (useTempPath) {
			// A temporary directory can be reached through a link, e.g. /var on macOS.
			const real = path.join(dir, "real");
			const alias = path.join(dir, "alias");
			fs.mkdirSync(real);
			fs.symlinkSync(real, alias, "junction");
			os.tmpdir = () => alias;
		}
		expect((await start()).isError).toBeFalsy();
		const output = destination ?? recordingPath();
		const exited = once(child, "exit");
		const stopping = client.callTool({ name: "mobile_stop_screen_recording", arguments: { device } });
		await exited;
		const sameOutput = await start("emulator-5556", output);
		const sameDevice = await start(device, path.join(path.dirname(output), "other.mp4"));
		child.emit("close", 0);
		expect((await stopping).isError).toBeFalsy();
		expect(sameOutput.isError).toBe(true);
		expect(sameOutput.content).toMatchObject([{ text: expect.stringContaining("still using") }]);
		expect(sameDevice.isError).toBe(true);
		expect(sameDevice.content).toMatchObject([{ text: expect.stringContaining("still stopping") }]);
		expect(fs.readFileSync(output)).toEqual(video);
		expect((await start(device, output)).isError).toBeFalsy();
		child.emit("exit");
		child.emit("close", 0);
	});
}

test("a stopped recording holds its output until the file is saved", () => checkOutputReservation(false));
test("a temporary recording reserves its path through a linked directory", () => checkOutputReservation(true));

test("a failed recording save reports the recovery path and stops a batch by default", async () => {
	await withRecorder(async (client, dir, child, recordingPath) => {
		const output = path.join(dir, "occupied.mp4");
		fs.mkdirSync(output);
		const steps = [
			{ name: "mobile_start_screen_recording", arguments: { output } },
			{ name: "mobile_stop_screen_recording", arguments: {} },
			{ name: "delay", arguments: { milliseconds: 1 } },
		];

		child.on("exit", () => child.emit("close", 0));
		const started = await client.callTool({ name: "mobile_start_screen_recording", arguments: { device, output } });
		expect(started.isError).toBeFalsy();
		const stopped = await client.callTool({ name: "mobile_stop_screen_recording", arguments: { device } });
		expect(stopped.isError).toBe(true);
		expect(stopped.content).toMatchObject([{ text: expect.stringContaining(recordingPath()) }]);

		for (const stopOnError of [undefined, false]) {
			const result: any = await client.callTool({ name: "mobile_batch_commands", arguments: { device, steps, stopOnError } });
			const text = result.content[0].text;
			expect(text).toContain("Step 2 (mobile_stop_screen_recording) failed:");
			expect(text).toContain(recordingPath());
			expect(text.includes("Step 3 (delay)")).toBe(stopOnError === false);
			expect(fs.readFileSync(recordingPath())).toEqual(video);
		}
	});
});

test("a failed recording process cannot overwrite an existing video", async () => {
	await withRecorder(async (client, dir, child, recordingPath) => {
		const output = path.join(dir, "previous.mp4");
		fs.writeFileSync(output, "previous");
		const start = await client.callTool({
			name: "mobile_start_screen_recording", arguments: { device, output, timeLimit: 1 },
		});
		expect(start.isError).toBeFalsy();
		child.emit("exit", 1);
		child.emit("close", 1);
		await new Promise(resolve => setImmediate(resolve));
		expect(fs.readFileSync(output, "utf8")).toBe("previous");
		expect(fs.readFileSync(recordingPath())).toEqual(video);
	});
});

for (const { reason, exitCode, data } of [
	{ reason: "a failed CLI exit", exitCode: 1, data: video },
	{ reason: "a truncated MP4", exitCode: 0, data: video.subarray(0, -1) },
]) {
	test(`stop reports ${reason} and preserves the previous video`, async () => {
		await withRecorder(async (client, dir, child, recordingPath) => {
			const output = path.join(dir, "previous.mp4");
			fs.writeFileSync(output, "previous");
			child.on("exit", () => child.emit("close", exitCode));
			const start = await client.callTool({ name: "mobile_start_screen_recording", arguments: { device, output } });
			expect(start.isError).toBeFalsy();
			fs.writeFileSync(recordingPath(), data);
			const stop = await client.callTool({ name: "mobile_stop_screen_recording", arguments: { device } });
			expect(stop.isError).toBe(true);
			expect(stop.content).toMatchObject([{ text: expect.stringContaining(recordingPath()) }]);
			expect(fs.readFileSync(output, "utf8")).toBe("previous");
			expect(fs.readFileSync(recordingPath())).toEqual(data);
		});
	});
}

test("shutdown waits for a timed recording to finish copying across filesystems", async () => {
	await withRecorder(async (client, dir, child, recordingPath) => {
		const output = path.join(dir, "timed.mp4");
		fs.writeFileSync(output, "previous");
		const start = await client.callTool({
			name: "mobile_start_screen_recording", arguments: { device, output, timeLimit: 1 },
		});
		expect(start.isError).toBeFalsy();

		const rename = fs.renameSync;
		const copy = fs.promises.copyFile;
		let resume!: () => void;
		const paused = new Promise<void>(resolve => { resume = resolve; });
		try {
			fs.renameSync = (from, to) => {
				if (from === recordingPath() && to === output) {
					throw Object.assign(new Error("cross-device link"), { code: "EXDEV" });
				}
				rename(from, to);
			};
			fs.promises.copyFile = async (...args) => {
				await paused;
				fs.copyFileSync(...args);
			};
			child.emit("exit", 0);
			child.emit("close", 0);
			let finished = false;
			const shutdown = waitForRecordingStops().then(() => { finished = true; });
			await new Promise(resolve => setImmediate(resolve));
			expect(finished).toBe(false);
			expect(fs.readFileSync(output, "utf8")).toBe("previous");
			resume();
			await shutdown;
			expect(fs.readFileSync(output)).toEqual(video);
		} finally {
			resume();
			await new Promise(resolve => setImmediate(resolve));
			fs.renameSync = rename;
			fs.promises.copyFile = copy;
		}
	});
});

test("shutdown stops an active recording once and waits for its output", async () => {
	await withRecorder(async (client, dir, child) => {
		const output = path.join(dir, "shutdown.mp4");
		const start = await client.callTool({ name: "mobile_start_screen_recording", arguments: { device, output } });
		expect(start.isError).toBeFalsy();
		let exits = 0;
		child.on("exit", () => { exits++; });
		stopActiveRecordings();
		stopActiveRecordings();
		expect(exits).toBe(1);
		expect(fs.existsSync(output)).toBe(false);
		child.emit("close", 0);
		await waitForRecordingStops();
		expect(fs.readFileSync(output)).toEqual(video);
	});
});
