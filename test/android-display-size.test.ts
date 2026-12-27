import { expect, test } from "@playwright/test";
import { AndroidRobot } from "../src/android";

const androidWithDisplay = (displays: string | Error, rotation = 0): AndroidRobot => {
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
			case "shell settings get system user_rotation": return Buffer.from(String(rotation));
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

test("legacy Android reads the current size from the default display header on older releases", async () => {
	const robot = androidWithDisplay([
		"  Display: mDisplayId=10",
		"    init=1920x1080 160dpi cur=1920x1080 app=1920x1080",
		"  Display: mDisplayId=0",
		"    init=720x1520 320dpi cur=1520x720 app=1424x720 rng=720x672-1424x1376",
	].join("\r\r\n"));
	expect(await robot.getScreenSize()).toEqual({ width: 1520, height: 720, scale: 2 });
});

test("legacy Android reads the logical size after an override with scaling disabled", async () => {
	const robot = androidWithDisplay([
		"  Display: mDisplayId=0 (organized)",
		"    init=720x1520 320dpi mMinSizeOfResizeableTaskDp=220 base=600x1100 320dpi noscale",
		" cur=1100x600 app=1004x600",
	].join("\n"));
	expect(await robot.getScreenSize()).toEqual({ width: 1100, height: 600, scale: 2 });
});

test("legacy Android does not take the current size from the next display", async () => {
	const robot = androidWithDisplay([
		"  Display: mDisplayId=0 stacks=2",
		"    init=720x1520 320dpi",
		"  Display: mDisplayId=1",
		"    init=1920x1080 160dpi cur=1920x1080 app=1920x1080",
	].join("\n"));
	expect(await robot.getScreenSize()).toEqual({ width: 720, height: 1520, scale: 2 });
});

test("legacy Android keeps the wm size override when display info is unavailable", async () => {
	for (const info of [new Error("Permission denied"), "unknown format", 'mDisplayInfo=DisplayInfo{"External", displayId 1, real 1920 x 1080}']) {
		expect(await androidWithDisplay(info).getScreenSize()).toEqual({ width: 720, height: 1520, scale: 2 });
	}
});

test("legacy Android reports the visible orientation even when the app overrides the rotation lock", async () => {
	const display = (size: string) => "Display: mDisplayId=0\n  init=720x1520 320dpi cur=" + size;
	expect(await androidWithDisplay(display("1520x720"), 0).getOrientation()).toBe("landscape");
	expect(await androidWithDisplay(display("720x1520"), 1).getOrientation()).toBe("portrait");
});

test("legacy Android maps all four rotation locks when display info is unavailable", async () => {
	for (const rotation of [0, 1, 2, 3]) {
		const robot = androidWithDisplay(new Error("Permission denied"), rotation);
		expect(await robot.getOrientation()).toBe(rotation % 2 === 0 ? "portrait" : "landscape");
	}
});
