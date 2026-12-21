import { expect, test } from "@playwright/test";
import { AndroidRobot } from "../src/android";

const androidWithDisplay = (displays: string | Error): AndroidRobot => {
	const robot = new AndroidRobot("emulator");
	robot.silentAdb = (...args) => {
		expect(args).toEqual(["shell", "dumpsys", "window", "displays"]);
		if (displays instanceof Error) {
			throw displays;
		}
		return Buffer.from(displays);
	};
	robot.adb = (...args) => {
		switch (args.join(" ")) {
			case "shell wm density": return Buffer.from("Physical density: 320\n");
			case "shell wm size": return Buffer.from("Physical size: 1080x2400\nOverride size: 720x1520\n");
			default: throw new Error(`Unexpected command: ${args.join(" ")}`);
		}
	};
	return robot;
};

test("legacy Android uses the rotated default display for input coordinates", async () => {
	const robot = androidWithDisplay([
		'    mDisplayInfo=DisplayInfo{"External", displayId 10, real 1920 x 1080, rotation 0}',
		'    mDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0, FLAG_SECURE, real 1520 x 720, rotation 1}',
	].join("\n"));
	expect(await robot.getScreenSize()).toEqual({ width: 1520, height: 720, scale: 2 });
});

test("legacy Android keeps the wm size override when display info is unavailable", async () => {
	for (const info of [new Error("Permission denied"), "unknown format", 'mDisplayInfo=DisplayInfo{"External", displayId 1, real 1920 x 1080}']) {
		expect(await androidWithDisplay(info).getScreenSize()).toEqual({ width: 720, height: 1520, scale: 2 });
	}
});
