import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { EventEmitter, once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer } from "../src/server";

test("a stopped recording holds its output until the file is saved", async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recording-test-"));
	const output = path.join(dir, "capture.mp4");
	const device = "emulator-5554";
	const execute = Mobilecli.prototype.executeCommand;
	const spawn = Mobilecli.prototype.spawnCommand;
	const child = new EventEmitter() as any;
	child.kill = () => child.emit("exit");
	Mobilecli.prototype.executeCommand = args => args[0] === "--version" ? "mobilecli version 1.0.29"
		: JSON.stringify({ status: "ok", data: { devices: [{ id: device, platform: "android", type: "emulator" }] } });
	Mobilecli.prototype.spawnCommand = args => {
		fs.writeFileSync(args[args.indexOf("--output") + 1], "VIDEO");
		return child;
	};

	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "recording-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const start = () => client.callTool({ name: "mobile_start_screen_recording", arguments: { device, output } });
	try {
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		expect((await start()).isError).toBeFalsy();
		const exited = once(child, "exit");
		const stopping = client.callTool({ name: "mobile_stop_screen_recording", arguments: { device } });
		await exited;
		const overlapping = await start();
		child.emit("close");
		expect((await stopping).isError).toBeFalsy();
		expect(overlapping.isError).toBe(true);
		expect(fs.readFileSync(output, "utf8")).toBe("VIDEO");
		expect((await start()).isError).toBeFalsy();
		child.emit("exit");
		child.emit("close");
	} finally {
		Mobilecli.prototype.executeCommand = execute;
		Mobilecli.prototype.spawnCommand = spawn;
		await client.close();
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
