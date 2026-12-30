import { expect, test } from "@playwright/test";
import { AndroidRobot } from "../src/android";

const androidWithDisplay = (displays: string | Error, rotation = 0, wmSize: string | Error = "Physical size: 1080x2400\nOverride size: 720x1520\n") => {
	const robot = new AndroidRobot("emulator");
	const calls: string[][] = [];
	robot.silentAdb = (...args) => {
		calls.push(args);
		if (displays instanceof Error) {
			throw displays;
		}
		return Buffer.from(displays);
	};
	robot.adb = (...args) => {
		switch (args.join(" ")) {
			case "shell settings get system user_rotation": return Buffer.from(String(rotation));
			case "shell wm density": return Buffer.from("Physical density: 320\n");
			case "shell settings get system accelerometer_rotation": return Buffer.from("0");
			case "shell wm size":
				if (wmSize instanceof Error) {
					throw wmSize;
				}
				return Buffer.from(wmSize);
			default: throw new Error(`Unexpected command: ${args.join(" ")}`);
		}
	};
	// The display fallback catches errors thrown inside silentAdb, including assertions.
	const checked = async <T>(query: Promise<T>) => {
		const result = await query;
		expect(calls.splice(0)).toEqual([["shell", "dumpsys", "window", "displays"]]);
		return result;
	};
	return {
		robot,
		getScreenSize: () => checked(robot.getScreenSize()),
		getOrientation: () => checked(robot.getOrientation()),
	};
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
		const [width, height] = rotation % 2 === 0 ? [720, 1520] : [1520, 720];
		expect(await robot.getScreenSize()).toEqual({ width, height, scale: 2 });
	}
});

test("legacy Android rotates landscape-natural displays relative to their wm size", async () => {
	for (const rotation of [0, 1, 2, 3]) {
		const robot = androidWithDisplay("unknown format", rotation, "Physical size: 1280x800\r\n");
		const [width, height] = rotation % 2 === 0 ? [1280, 800] : [800, 1280];
		expect(await robot.getOrientation()).toBe(width > height ? "landscape" : "portrait");
		expect(await robot.getScreenSize()).toEqual({ width, height, scale: 2 });
	}
});

test("legacy Android still reports rotation when wm size is unavailable", async () => {
	for (const size of [new Error("Permission denied"), "unknown size"]) {
		expect(await androidWithDisplay("", 1, size).getOrientation()).toBe("landscape");
		expect(await androidWithDisplay("", 2, size).getOrientation()).toBe("portrait");
	}
});

test("legacy Android keeps wm size when the saved rotation is stale or unreadable", async () => {
	for (const autoRotate of [true, false]) {
		const display = androidWithDisplay("", 1);
		const adb = display.robot.adb;
		display.robot.adb = (...args) => {
			if (args.includes("accelerometer_rotation") && autoRotate) {
				return Buffer.from("1");
			}
			if (args.includes("user_rotation") && !autoRotate) {
				throw new Error("Permission denied");
			}
			return adb(...args);
		};
		expect(await display.getScreenSize()).toEqual({ width: 720, height: 1520, scale: 2 });
		expect(await display.getOrientation()).toBe("portrait");
	}
});

const readLock = "settings --user 10 get system accelerometer_rotation; settings --user 10 get system user_rotation";

test("legacy Android sets the rotation lock relative to the natural display size", async () => {
	for (const [size, portrait, landscape] of [
		["Physical size: 1280x800", 1, 0],
		["Physical size: 720x1520", 0, 1],
		["Physical size: 1280x800\nOverride size: 720x1080", 0, 1],
		["Physical size: 720x1520\nOverride size: 1280x800", 1, 0],
	] as const) {
		const robot = new AndroidRobot("emulator");
		const commands: string[] = [];
		let angle = "3";
		let auto = "1";
		robot.adb = (...args) => {
			if (args[1] === "am") {
				return Buffer.from("10\r\n");
			}
			if (args[1] === readLock) {
				return Buffer.from(auto + "\r\n" + angle + "\r\n");
			}
			if (args.includes("accelerometer_rotation")) {
				auto = "0";
			}
			if (args.includes("user_rotation")) {
				angle = args[args.length - 1].slice(-1);
			}
			commands.push(args.join(" "));
			return Buffer.from(args.join(" ") === "shell wm size" ? size : "");
		};
		for (const [orientation, rotation] of [["portrait", portrait], ["landscape", landscape]] as const) {
			auto = "1";
			await robot.setOrientation(orientation);
			expect(commands.splice(0)).toEqual([
				"shell wm size",
				"shell settings --user 10 put system accelerometer_rotation 0",
				`shell settings --user 10 put system user_rotation ${rotation}`,
			]);
		}
	}
});

const robotWithLock = (initial: string, onWrite: (write: string, lock: { value: string }) => void, getUser = () => "10") => {
	const robot = new AndroidRobot("emulator");
	const writes: string[] = [];
	const lock = { value: initial };
	robot.adb = (...args) => {
		if (args[1] === "wm") {
			return Buffer.from("Physical size: 720x1520");
		}
		if (args[1] === "am") {
			return Buffer.from(getUser());
		}
		if (args[1] === readLock) {
			return Buffer.from(lock.value);
		}
		expect(args.slice(0, 6)).toEqual(["shell", "settings", "--user", "10", "put", "system"]);
		const write = args.includes("user_rotation") ? "angle" : args[args.length - 1];
		writes.push(write);
		onWrite(write, lock);
		return Buffer.alloc(0);
	};
	return { robot, writes };
};

test("legacy Android stops before the first rotation write if the user changed", async () => {
	for (const auto of ["0", "1"]) {
		let reads = 0;
		const { robot, writes } = robotWithLock(auto + "\n0", () => {
			throw new Error("Unexpected write");
		}, () => ++reads === 1 ? "10" : "0");
		await expect(robot.setOrientation("landscape")).rejects.toThrow(/user changed/);
		expect(writes).toEqual([]);
	}
});

test("legacy Android skips the angle and restores Auto-rotate for the original user after a switch", async () => {
	for (const orientation of ["portrait", "landscape"] as const) {
		let user = "10";
		const { robot, writes } = robotWithLock("1\n0", (write, lock) => {
			user = "0";
			lock.value = write + "\n0";
		}, () => user);
		await expect(robot.setOrientation(orientation)).rejects.toThrow(/user changed/);
		expect(writes).toEqual(["0", "1"]);
	}
});

test("legacy Android restores only a rotation lock changed by the failed call", async () => {
	for (const [before, current, expected] of [
		["1\n3", "0\n3", ["0", "angle", "1"]],
		["1\nnull", "0\nnull", ["0", "angle", "1"]], // No stored angle on a fresh Android 6 device.
		["0\n3", "0\n3", ["angle"]],
		["1\n3", "0\n2", ["0", "angle"]], // Another change to the angle.
		["1\n3", "1\n3", ["0", "angle"]],
	] as const) {
		const denied = new Error("angle refused");
		const { robot, writes } = robotWithLock(before, (write, lock) => {
			if (write === "angle") {
				lock.value = current;
				throw denied;
			}
			lock.value = write === "0" ? before.replace(/^1/, "0") : before;
		});
		await expect(robot.setOrientation("landscape")).rejects.toBe(denied);
		expect(writes).toEqual(expected);
	}
});

test("legacy Android does not change settings after an incomplete rotation read", async () => {
	const { robot, writes } = robotWithLock("1\n", () => { throw new Error("Unexpected write"); });
	await expect(robot.setOrientation("portrait")).rejects.toThrow("Failed to read");
	expect(writes).toEqual([]);
});

test("legacy Android checks the angle even if the write exited successfully", async () => {
	const { robot, writes } = robotWithLock("1\n3", (_, lock) => { lock.value = "0\n3"; });
	await expect(robot.setOrientation("landscape")).rejects.toThrow(/rotation lock.*Auto-rotate/);
	expect(writes).toEqual(["0", "angle", "1"]);
});

test("legacy Android stops before writing an angle if the switch failed or the angle changed", async () => {
	for (const state of ["1\n3", "0\n2"]) {
		const { robot, writes } = robotWithLock("1\n3", (_, lock) => { lock.value = state; });
		await expect(robot.setOrientation("landscape")).rejects.toThrow(/Auto-rotate/);
		expect(writes).toEqual(["0"]);
	}
});

test("legacy Android writes only settings that need to change", async () => {
	for (const [before, expected] of [["0\n1", []], ["1\n1", ["0"]], ["0\n3", ["angle"]]] as const) {
		const { robot, writes } = robotWithLock(before, (_, lock) => { lock.value = "0\n1"; });
		await robot.setOrientation("landscape");
		expect(writes).toEqual(expected);
	}
});

test("legacy Android leaves the lock alone if it cannot determine the natural size", async () => {
	for (const size of [
		"unknown size",
		"Physical size: -720x1520",
		"Physical size: 1280x800\nOverride size: -720x1080",
		"Physical size: 720x1520\nOverride size: 1280.5x800",
		"Physical size: 1280x800\nOverride size: 0x1080",
	]) {
		const robot = new AndroidRobot("emulator");
		const commands: string[] = [];
		robot.adb = (...args) => {
			commands.push(args.join(" "));
			return Buffer.from(size);
		};

		await expect(robot.setOrientation("portrait")).rejects.toThrow("Failed to get screen size");
		expect(commands).toEqual(["shell wm size"]);
	}
});

test("legacy Android requires consistent foreground user records on Android 6", async () => {
	const focused = "mFocusedActivity: ActivityRecord{abc u10 com.example/.Main t5}";
	const resumed = "mResumedActivity: ActivityRecord{abc u10 com.example/.Main t5}";
	for (const [records, known] of [
		[focused, true],
		[resumed, true],
		[resumed + "\r\r\n  " + focused, true],
		[resumed + "\r\r\n  " + focused.replace("u10", "u0"), false],
		["mFocusedActivity: null", false],
		["", false],
	] as const) {
		const robot = new AndroidRobot("emulator");
		const settings: string[] = [];
		robot.adb = (...args) => {
			switch (args[1]) {
				case "wm": return Buffer.from("Physical size: 720x1520");
				case "am": return Buffer.from("usage: am ...\r\r\nError: unknown command 'get-current-user'\r\r\n");
				case "dumpsys":
					expect(args.slice(4)).toEqual(["|", "grep", "-e", "mFocusedActivity", "-e", "mResumedActivity"]);
					return Buffer.from(records);
				default:
					settings.push(args.join(" "));
					return Buffer.from("0\n1");
			}
		};
		if (!known) {
			await expect(robot.setOrientation("landscape")).rejects.toThrow(/user/);
			expect(settings).toEqual([]);
		} else {
			await robot.setOrientation("landscape");
			expect(settings).toEqual(["shell " + readLock]);
		}
	}
});
