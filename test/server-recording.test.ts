import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { EventEmitter, once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer } from "../src/server";

async function checkOutputReservation(useTempPath: boolean) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recording-test-"));
	const tmpdir = os.tmpdir;
	let output: string | undefined = useTempPath ? undefined : path.join(dir, "capture.mp4");
	const device = "emulator-5554";
	const execute = Mobilecli.prototype.executeCommand;
	const spawn = Mobilecli.prototype.spawnCommand;
	const child = new EventEmitter() as any;
	child.exitCode = 0;
	// Two nine-byte MP4 boxes with one byte of payload each.
	const video = Buffer.from("\x00\x00\x00\x09moovX\x00\x00\x00\x09mdatX");
	child.kill = () => child.emit("exit");
	Mobilecli.prototype.executeCommand = args => args[0] === "--version" ? "mobilecli version 1.0.29"
		: JSON.stringify({ status: "ok", data: { devices: [{ id: device, platform: "android", type: "emulator" }] } });
	Mobilecli.prototype.spawnCommand = args => {
		const file = args[args.indexOf("--output") + 1];
		fs.writeFileSync(file, video);
		output ??= file;
		return child;
	};

	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "recording-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const start = (id = device, file = output) => client.callTool({
		name: "mobile_start_screen_recording", arguments: { device: id, output: file },
	});
	try {
		if (useTempPath) {
			// A temporary directory can be reached through a link, e.g. /var on macOS.
			const real = path.join(dir, "real");
			const alias = path.join(dir, "alias");
			fs.mkdirSync(real);
			fs.symlinkSync(real, alias, "junction");
			os.tmpdir = () => alias;
		}
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		expect((await start()).isError).toBeFalsy();
		const exited = once(child, "exit");
		const stopping = client.callTool({ name: "mobile_stop_screen_recording", arguments: { device } });
		await exited;
		const sameOutput = await start("emulator-5556");
		const sameDevice = await start(device, path.join(path.dirname(output!), "other.mp4"));
		child.emit("close");
		expect((await stopping).isError).toBeFalsy();
		expect(sameOutput.isError).toBe(true);
		expect(sameOutput.content).toMatchObject([{ text: expect.stringContaining("still using") }]);
		expect(sameDevice.isError).toBe(true);
		expect(sameDevice.content).toMatchObject([{ text: expect.stringContaining("still stopping") }]);
		expect(fs.readFileSync(output!)).toEqual(video);
		expect((await start()).isError).toBeFalsy();
		child.emit("exit");
		child.emit("close");
	} finally {
		os.tmpdir = tmpdir;
		Mobilecli.prototype.executeCommand = execute;
		Mobilecli.prototype.spawnCommand = spawn;
		await client.close();
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

test("a stopped recording holds its output until the file is saved", () => checkOutputReservation(false));
test("a temporary recording reserves its path through a linked directory", () => checkOutputReservation(true));
