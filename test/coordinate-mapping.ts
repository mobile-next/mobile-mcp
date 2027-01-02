import { test, expect } from "@playwright/test";
import { describeCoordinateMapping } from "../src/coordinate-mapping";

test.describe("coordinate mapping", () => {
	test("tells the model to multiply when the screenshot is smaller than the screen", () => {
		const text = describeCoordinateMapping({ width: 590, height: 1278 }, { width: 1179, height: 2556 });
		expect(text).toBe("Screenshot is 590x1278. Screen coordinates are 1179x2556. To tap something you see in this screenshot, multiply its x by 1.998 and y by 2.");
	});

	test("says coordinates match when the screenshot is the same size as the screen", () => {
		const text = describeCoordinateMapping({ width: 1080, height: 2400 }, { width: 1080, height: 2400 });
		expect(text).toBe("Screenshot is 1080x2400 and its coordinates match the screen.");
	});

	test("does not claim a match when the sizes differ by a single pixel", () => {
		const text = describeCoordinateMapping({ width: 10001, height: 2400 }, { width: 10000, height: 2400 });
		expect(text).toBe("Screenshot is 10001x2400. Screen coordinates are 10000x2400. To tap something you see in this screenshot, multiply its x by 1 and y by 1.");
	});

	test("handles a full-size pixel screenshot of a screen measured in points", () => {
		const text = describeCoordinateMapping({ width: 1179, height: 2556 }, { width: 393, height: 852 });
		expect(text).toBe("Screenshot is 1179x2556. Screen coordinates are 393x852. To tap something you see in this screenshot, multiply its x by 0.333 and y by 0.333.");
	});

	test("uses the rotated screen size when a landscape app is in front of a portrait-reported screen", () => {
		// A 720x1600 Android phone running a landscape-locked app: the screenshot is landscape,
		// but the device reports its natural portrait size.
		const text = describeCoordinateMapping({ width: 1024, height: 461 }, { width: 720, height: 1600 });
		expect(text).toBe("Screenshot is 1024x461. Screen coordinates are 1600x720. To tap something you see in this screenshot, multiply its x by 1.563 and y by 1.562.");
	});

	test("says coordinates match when a full-size landscape screenshot meets a portrait-reported screen", () => {
		const text = describeCoordinateMapping({ width: 1600, height: 720 }, { width: 720, height: 1600 });
		expect(text).toBe("Screenshot is 1600x720 and its coordinates match the screen.");
	});

	test("rotates a portrait screen measured in points to match a landscape pixel screenshot", () => {
		const text = describeCoordinateMapping({ width: 2556, height: 1179 }, { width: 393, height: 852 });
		expect(text).toBe("Screenshot is 2556x1179. Screen coordinates are 852x393. To tap something you see in this screenshot, multiply its x by 0.333 and y by 0.333.");
	});

	test("keeps a landscape-reported screen as is when the screenshot is landscape too", () => {
		const text = describeCoordinateMapping({ width: 1024, height: 461 }, { width: 1600, height: 720 });
		expect(text).toBe("Screenshot is 1024x461. Screen coordinates are 1600x720. To tap something you see in this screenshot, multiply its x by 1.563 and y by 1.562.");
	});

	test("returns nothing when the screen size is unknown", () => {
		expect(describeCoordinateMapping({ width: 590, height: 1278 }, { width: 0, height: 0 })).toBeNull();
	});

	test("returns nothing when the screenshot size is unknown", () => {
		expect(describeCoordinateMapping({ width: 0, height: 0 }, { width: 1080, height: 2400 })).toBeNull();
	});

	test("adds the clip offset when the screenshot shows only a region of the screen", () => {
		const text = describeCoordinateMapping({ width: 432, height: 500 }, { width: 1080, height: 2424 }, { x: 60, y: 740, width: 864, height: 1000 });
		expect(text).toBe("Screenshot is 432x500 and shows the screen region at 60,740 sized 864x1000. To tap something you see in this screenshot, multiply its x by 2 and add 60, multiply its y by 2 and add 740.");
	});

	test("multiplies by 1 when a clipped screenshot is not scaled", () => {
		const text = describeCoordinateMapping({ width: 864, height: 1000 }, { width: 1080, height: 2424 }, { x: 60, y: 740, width: 864, height: 1000 });
		expect(text).toBe("Screenshot is 864x1000 and shows the screen region at 60,740 sized 864x1000. To tap something you see in this screenshot, multiply its x by 1 and add 60, multiply its y by 1 and add 740.");
	});

	test("maps a clipped screenshot even when the screen size is unknown", () => {
		const text = describeCoordinateMapping({ width: 432, height: 500 }, { width: 0, height: 0 }, { x: 60, y: 740, width: 864, height: 1000 });
		expect(text).toBe("Screenshot is 432x500 and shows the screen region at 60,740 sized 864x1000. To tap something you see in this screenshot, multiply its x by 2 and add 60, multiply its y by 2 and add 740.");
	});

	test("maps a downscaled crop that extends past the right edge", () => {
		const text = describeCoordinateMapping({ width: 90, height: 240 }, { width: 1080, height: 2400 }, { x: 900, y: 480, width: 360, height: 480 });
		expect(text).toBe("Screenshot is 90x240 and shows the screen region at 900,480 sized 180x480. To tap something you see in this screenshot, multiply its x by 2 and add 900, multiply its y by 2 and add 480.");
	});

	test("clips both edges even when the requested and visible regions have the same aspect ratio", () => {
		const text = describeCoordinateMapping({ width: 180, height: 200 }, { width: 1080, height: 2400 }, { x: 900, y: 2200, width: 360, height: 400 });
		expect(text).toContain("sized 180x200");
	});

	test("maps a portrait crop on a rotated screen reported in portrait points", () => {
		// The app is 852x393 points. Only 93 points of the requested height are visible.
		const text = describeCoordinateMapping({ width: 120, height: 279 }, { width: 393, height: 852 }, { x: 100, y: 300, width: 40, height: 180 });
		expect(text).toContain("sized 40x93");
		expect(text).toContain("multiply its y by 0.333 and add 300");
	});

	test("keeps an in-bounds crop that only fits in landscape, allowing for resize rounding", () => {
		const text = describeCoordinateMapping({ width: 85, height: 128 }, { width: 393, height: 852 }, { x: 600, y: 10, width: 200, height: 300 });
		expect(text).toContain("sized 200x300");
	});

	test("uses the same integer region passed to mobilecli", () => {
		const text = describeCoordinateMapping({ width: 300, height: 361 }, { width: 1080, height: 2400 }, { x: 99.7, y: 199.7, width: 300.1, height: 360.7 });
		expect(text).toContain("at 100,200 sized 300x361");
	});

	test("omits the hint when the resized image cannot distinguish two different visible regions", () => {
		expect(describeCoordinateMapping({ width: 1, height: 1 }, { width: 400, height: 800 }, { x: 300, y: 300, width: 120, height: 120 })).toBeNull();
	});

	test("omits the hint when the image disagrees with the clip and screen bounds are unknown", () => {
		expect(describeCoordinateMapping({ width: 180, height: 480 }, { width: 0, height: 0 }, { x: 900, y: 480, width: 360, height: 480 })).toBeNull();
	});

	test("returns nothing when a clipped screenshot has no size", () => {
		expect(describeCoordinateMapping({ width: 0, height: 0 }, { width: 1080, height: 2424 }, { x: 60, y: 740, width: 864, height: 1000 })).toBeNull();
	});
});
