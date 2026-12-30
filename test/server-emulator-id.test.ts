import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { expect, test } from "@playwright/test";
import { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { IosManager } from "../src/ios";
import { AndroidDeviceManager, AndroidRobot } from "../src/android";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer } from "../src/server";

const serial = "emulator-5554";
const avd = "Pixel_7_API_33";
const emulator = { id: avd, name: "Pixel 7 API 33", state: "online", platform: "android", type: "emulator", version: "13" } as const;

const original = {
	getDevices: Mobilecli.prototype.getDevices,
	getVersion: Mobilecli.prototype.getVersion,
	crashesList: Mobilecli.prototype.crashesList,
	crashesGet: Mobilecli.prototype.crashesGet,
	silentAdb: AndroidRobot.prototype.silentAdb,
};
const previousLegacy = process.env.MOBILEMCP_LEGACY_ROBOT;
const previousTelemetry = process.env.MOBILEMCP_DISABLE_TELEMETRY;

let client: Client;
let server: ReturnType<typeof createMcpServer>;
let ids: string[];
const list = (device: string) => client.callTool({ name: "mobile_list_crashes", arguments: { device } });

test.beforeEach(async () => {
	process.env.MOBILEMCP_LEGACY_ROBOT = "1";
	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	ids = [];
	Mobilecli.prototype.getVersion = () => "1.0.30";
	Mobilecli.prototype.getDevices = () => ({ status: "ok", data: { devices: [emulator] } });
	Mobilecli.prototype.crashesList = device => {
		ids.push(device);
		return { status: "ok", data: [] };
	};
	Mobilecli.prototype.crashesGet = device => {
		ids.push(device);
		return { status: "ok", data: { content: "report", id: "1" } };
	};
	AndroidRobot.prototype.silentAdb = () => { throw new Error("unexpected adb lookup"); };
	server = createMcpServer();
	client = new Client({ name: "emulator-id-test", version: "1" });
	const [ct, st] = InMemoryTransport.createLinkedPair();
	await server.connect(st);
	await client.connect(ct);
});

test.afterEach(async () => {
	await client.close();
	await server.close();
	const { silentAdb, ...methods } = original;
	Object.assign(Mobilecli.prototype, methods);
	AndroidRobot.prototype.silentAdb = silentAdb;
	if (previousLegacy === undefined) {
		delete process.env.MOBILEMCP_LEGACY_ROBOT;
	} else {
		process.env.MOBILEMCP_LEGACY_ROBOT = previousLegacy;
	}
	if (previousTelemetry === undefined) {
		delete process.env.MOBILEMCP_DISABLE_TELEMETRY;
	} else {
		process.env.MOBILEMCP_DISABLE_TELEMETRY = previousTelemetry;
	}
});

test("legacy crash tools use the exact AVD id and recheck a reused port", async () => {
	let name = avd;
	AndroidRobot.prototype.silentAdb = (...args) => {
		expect(args).toEqual(["shell", "getprop", "ro.boot.qemu.avd_name"]);
		return Buffer.from(name + "\r\n");
	};
	Mobilecli.prototype.getDevices = () => ({ status: "ok", data: { devices: [emulator, { ...emulator, id: "Tablet" }] } });
	expect((await list(serial)).isError).toBeFalsy();
	expect((await client.callTool({ name: "mobile_get_crash", arguments: { device: serial, id: "1" } })).isError).toBeFalsy();
	name = "Tablet";
	expect((await list(serial)).isError).toBeFalsy();
	expect(ids).toEqual([avd, avd, "Tablet"]);
});

test("older images can expose the AVD name only in ro.kernel", async () => {
	AndroidRobot.prototype.silentAdb = (...args) => Buffer.from(args[2] === "ro.kernel.qemu.avd_name" ? avd : "");
	expect((await list(serial)).isError).toBeFalsy();
	expect(ids).toEqual([avd]);
});

test("try the kernel property after a failed boot property read", async () => {
	AndroidRobot.prototype.silentAdb = (...args) => {
		if (args[2] === "ro.boot.qemu.avd_name") {
			throw Object.assign(new Error("getprop failed"), { status: 1 });
		}
		expect(args[2]).toBe("ro.kernel.qemu.avd_name");
		return Buffer.from(avd);
	};
	expect((await list(serial)).isError).toBeFalsy();
	expect(ids).toEqual([avd]);
});

test("keep the adb diagnostic and discovery hint if neither property resolves", async () => {
	AndroidRobot.prototype.silentAdb = (...args) => {
		if (args[2] === "ro.boot.qemu.avd_name") {
			throw Object.assign(new Error("Command failed: /sdk/adb"), { status: 1, stderr: Buffer.from("adb: device offline\n") });
		}
		return Buffer.from("\r\n");
	};
	const result = await list(serial);
	expect(result.isError).toBe(true);
	expect(result.content).toMatchObject([{ text: expect.stringContaining("adb: device offline") }]);
	expect(result.content).toMatchObject([{ text: expect.not.stringContaining("/sdk/adb") }]);
	expect(result.content).toMatchObject([{ text: expect.stringContaining("mobile_list_available_devices") }]);
	expect(ids).toEqual([]);
});

test("do not wait for a second adb timeout", async () => {
	let calls = 0;
	AndroidRobot.prototype.silentAdb = () => {
		calls++;
		throw Object.assign(new Error("adb timed out"), { code: "ETIMEDOUT" });
	};
	const result = await list(serial);
	expect(result.isError).toBe(true);
	expect(result.content).toMatchObject([{ text: expect.stringContaining("adb timed out") }]);
	expect(calls).toBe(1);
	expect(ids).toEqual([]);
});

test("keep the serial if mobilecli lists it", async () => {
	Mobilecli.prototype.getDevices = () => ({ status: "ok", data: { devices: [{ ...emulator, id: serial }] } });
	expect((await list(serial)).isError).toBeFalsy();
	expect(ids).toEqual([serial]);
});

test("do not guess from a display name, an offline device or duplicate AVD ids", async () => {
	AndroidRobot.prototype.silentAdb = () => Buffer.from(avd);
	for (const devices of [[{ ...emulator, id: "other" }], [{ ...emulator, state: "offline" as const }], [emulator, emulator]]) {
		Mobilecli.prototype.getDevices = () => ({ status: "ok", data: { devices } });
		const result = await list(serial);
		expect(result.isError).toBe(true);
		expect(result.content).toMatchObject([{ text: expect.stringContaining(`Cannot match "${serial}"`) }]);
	}
	expect(ids).toEqual([]);
});

test("skip discovery for other identifiers and the default backend", async () => {
	Mobilecli.prototype.getDevices = () => { throw new Error("unexpected device discovery"); };
	for (const device of [avd, "R3CN123", "192.0.2.1:5555"]) {
		expect((await list(device)).isError).toBeFalsy();
	}
	process.env.MOBILEMCP_LEGACY_ROBOT = "0";
	expect((await list(serial)).isError).toBeFalsy();
	expect(ids).toEqual([avd, "R3CN123", "192.0.2.1:5555", serial]);
});

test("record via the AVD id but stop via the original adb serial", async () => {
	const connected = AndroidDeviceManager.prototype.getConnectedDevices;
	const ios = IosManager.prototype.listDevices;
	const spawn = Mobilecli.prototype.spawnCommand;
	const child = new ChildProcess();
	child.kill = () => {
		setImmediate(() => child.emit("close", 0));
		return true;
	};
	let output: string | undefined;
	try {
		AndroidDeviceManager.prototype.getConnectedDevices = () => [{ deviceId: serial, deviceType: "mobile" }];
		IosManager.prototype.listDevices = () => [];
		AndroidRobot.prototype.silentAdb = () => Buffer.from(avd);
		Mobilecli.prototype.spawnCommand = args => {
			ids.push(args[args.indexOf("--device") + 1]);
			output = args[args.indexOf("--output") + 1];
			fs.writeFileSync(output, Buffer.from("\x00\x00\x00\x09moovX\x00\x00\x00\x09mdatX"));
			return child;
		};
		const start = await client.callTool({ name: "mobile_start_screen_recording", arguments: { device: serial } });
		expect(start.isError).toBeFalsy();
		expect(ids).toEqual([avd]);
		Mobilecli.prototype.getDevices = () => { throw new Error("stop should not rediscover the emulator"); };
		const stop = await client.callTool({ name: "mobile_stop_screen_recording", arguments: { device: serial } });
		expect(stop.content).toMatchObject([{ text: expect.stringContaining("Recording stopped. File:") }]);
	} finally {
		AndroidDeviceManager.prototype.getConnectedDevices = connected;
		IosManager.prototype.listDevices = ios;
		Mobilecli.prototype.spawnCommand = spawn;
		if (output) {
			fs.unlinkSync(output);
			fs.rmdirSync(path.dirname(output));
		}
	}
});
