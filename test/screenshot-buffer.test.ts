import { test, expect } from "@playwright/test";
import childProcess, { type ExecFileSyncOptions } from "node:child_process";
import { mock } from "node:test";
import { AndroidRobot } from "../src/android";
import { MobileDevice } from "../src/mobile-device";
import { Mobilecli } from "../src/mobilecli";

// Substitute node for the device binaries but exercise the real stdout limit.
const size = 9 * 1024 * 1024;
const exec = childProcess.execFileSync;

test.beforeEach(() => {
	mock.method(childProcess, "execFileSync", (_file: string, args: string[], options: ExecFileSyncOptions) => {
		if (args.includes("dumpsys")) {
			return Buffer.alloc(0); // Single display.
		}

		return exec(process.execPath, ["-e", `process.stdout.write(Buffer.alloc(${size}))`], options);
	});
});

test.afterEach(() => {
	mock.restoreAll();
});

test("mobilecli can return a full-size PNG larger than 8 MiB", async () => {
	const image = await new MobileDevice("test").getScreenshot({ format: "png" });
	expect(image.length).toBe(size);
});

test("legacy Android can return a screencap larger than 8 MiB", async () => {
	const image = await new AndroidRobot("test").getScreenshot();
	expect(image.length).toBe(size);
});

test("other binary commands retain the smaller output limit", () => {
	expect(() => new Mobilecli().executeCommandBuffer(["device", "crashes", "get", "1"])).toThrow(/ENOBUFS/);
	expect(() => new AndroidRobot("test").adb("exec-out", "uiautomator", "dump", "/dev/tty")).toThrow(/ENOBUFS/);
});
