import { expect, test } from "@playwright/test";
import { AndroidRobot } from "../src/android";
import { describeCoordinateMapping } from "../src/coordinate-mapping";

const portrait = { width: 720, height: 1520 };
const screen = { width: 600, height: 1100 };
const viewport = "mDefaultViewport=DisplayViewport{valid=true, displayId=0, orientation=0, logicalFrame=Rect(0, 0 - 600, 1100), physicalFrame=Rect(0, 100 - 720, 1420), deviceWidth=720, deviceHeight=1520}";

const robotWith = (dump: string) => {
	const robot = new AndroidRobot("emulator");
	robot.silentAdb = () => Buffer.from(dump);
	return robot;
};

test("legacy Android takes the padding out before scaling screenshot coordinates", () => {
	const frame = robotWith(viewport).getScreenshotViewport(portrait, screen);
	expect(frame).toEqual({ screen, x: 0, y: 100, width: 720, height: 1320 });
	expect(describeCoordinateMapping(portrait, screen, undefined, frame)).toContain("subtract 0 from x and 100 from y, then multiply x by 0.833 and y by 0.833");
});

test("legacy Android respects the landscape frame even when wm size reports portrait", () => {
	const landscape = { width: 1520, height: 720 };
	const dump = "mDefaultViewport=DisplayViewport{valid=true, displayId=0, orientation=1, logicalFrame=Rect(0, 0 - 1100, 600), physicalFrame=Rect(100, 0 - 1420, 720), deviceWidth=1520, deviceHeight=720}";
	const frame = robotWith(dump).getScreenshotViewport(landscape, screen);
	expect(describeCoordinateMapping(landscape, screen, undefined, frame)).toContain("subtract 100 from x and 0 from y, then multiply x by 0.833 and y by 0.833");
});

test("legacy Android skips the display query when the PNG is already in logical coordinates", () => {
	const robot = robotWith("");
	let calls = 0;
	robot.silentAdb = () => { calls++; return Buffer.from(viewport); };
	expect(robot.getScreenshotViewport(screen, screen)).toBeUndefined();
	expect(robot.getScreenshotViewport({ width: 1100, height: 600 }, screen)).toBeUndefined();
	expect(calls).toBe(0);
});

test("legacy Android omits the tap hint without a matching default viewport", () => {
	for (const dump of [
		"", viewport.replace("valid=true", "valid=false"), viewport.replace("displayId=0", "displayId=1"),
		viewport.replace("600, 1100", "600, 1200"), viewport.replace("720, 1420", "720, 1550"),
		viewport.replace("deviceWidth=720", "deviceWidth=800"), viewport.replace("720, 1420", "720, 100"),
		viewport.replace("valid=true", "valid=true, isActive=false"),
	]) {
		const frame = robotWith(dump).getScreenshotViewport(portrait, screen);
		expect(describeCoordinateMapping(portrait, screen, undefined, frame)).toBeNull();
	}
});

test("a failed viewport query leaves the screenshot usable without a guessed tap hint", () => {
	const robot = robotWith("");
	robot.silentAdb = () => { throw new Error("Permission denied"); };
	expect(robot.getScreenshotViewport(portrait, screen)).toBeNull();
});

test("keeps the usual scaling hint when the physical frame fills the whole PNG", () => {
	const dump = viewport.replace("0, 100 - 720, 1420", "0, 0 - 720, 1520").replace("600, 1100", "360, 760");
	const half = { width: 360, height: 760 };
	const frame = robotWith(dump).getScreenshotViewport(portrait, half);
	expect(describeCoordinateMapping(portrait, half, undefined, frame)).toContain("multiply its x by 0.5 and y by 0.5");
});

test("uses the logical frame when the override and the physical PNG have different orientations", () => {
	const dump = "mDefaultViewport=DisplayViewport{valid=true, displayId=0, orientation=0, logicalFrame=Rect(0, 0 - 1000, 600), physicalFrame=Rect(0, 544 - 720, 976), deviceWidth=720, deviceHeight=1520}";
	const wide = { width: 1000, height: 600 };
	const frame = robotWith(dump).getScreenshotViewport(portrait, wide);
	const hint = describeCoordinateMapping(portrait, wide, undefined, frame);
	expect(hint).toContain("Screen coordinates are 1000x600");
	expect(hint).toContain("subtract 0 from x and 544 from y, then multiply x by 1.389 and y by 1.389");
});

test("follows the rotated logical frame on a landscape PNG with a portrait override", () => {
	const dump = "mDefaultViewport=DisplayViewport{valid=true, displayId=0, orientation=1, logicalFrame=Rect(0, 0 - 600, 1000), physicalFrame=Rect(544, 0 - 976, 720), deviceWidth=1520, deviceHeight=720}";
	const png = { width: 1520, height: 720 };
	for (const size of [{ width: 1000, height: 600 }, { width: 600, height: 1000 }]) {
		const frame = robotWith(dump).getScreenshotViewport(png, size);
		const hint = describeCoordinateMapping(png, size, undefined, frame);
		expect(hint).toContain("Screen coordinates are 600x1000");
		expect(hint).toContain("subtract 544 from x and 0 from y, then multiply x by 1.389 and y by 1.389");
	}
});
