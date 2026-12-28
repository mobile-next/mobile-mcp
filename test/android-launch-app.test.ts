import { expect, test } from "@playwright/test";

import { AndroidRobot } from "../src/android";
import { ActionableError } from "../src/robot";

test.describe("legacy Android launchApp", () => {
	test("launches the first launcher activity without running monkey or changing rotation settings", async () => {
		const robot = new AndroidRobot("test");
		const calls: string[][] = [];
		robot.silentAdb = (...args) => {
			calls.push(args);
			return Buffer.from(calls.length === 1
				? "com.example.app/.Main$Launcher\r\ncom.example.app/.Other\r\n"
				: "Warning: Activity not started, intent has been delivered to currently running top-most instance.\r\n");
		};

		await robot.launchApp("com.example.app");

		const intent = ["-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER"];
		expect(calls).toEqual([
			["shell", "cmd", "package", "query-activities", "--components", ...intent, "-p", "com.example.app"],
			["shell", "am", "start", ...intent, "--activity-reset-task-if-needed", "-n", "com.example.app/.Main\\$Launcher", "2>&1"],
		]);
	});

	function mockAndroid6(rotation: string, autoRotate: string, output: string, focus = "  mFocusedActivity: ActivityRecord{abc u0 com.example/.Home t5}\r\r\n") {
		const robot = new AndroidRobot("test");
		const calls: string[][] = [];
		robot.silentAdb = (...args) => {
			calls.push(args);
			if (args[1] === "cmd") {
				return Buffer.from("/system/bin/sh: cmd: not found\r\r\n");
			}
			if (args[1] === "dumpsys") {
				return Buffer.from(focus);
			}
			if (args[1] === "monkey") {
				return Buffer.from(output);
			}
			return Buffer.from((args[4] === "user_rotation" ? rotation : autoRotate) + "\r\r\n");
		};
		return { robot, calls };
	}

	test("preserves rotation on Android 6 where cmd package is unavailable", async () => {
		const { robot, calls } = mockAndroid6("1", "0", "Events injected: 1\n");

		await robot.launchApp("com.example.app");

		expect(calls.slice(1)).toEqual([
			["shell", "dumpsys", "activity", "activities", "|", "grep", "-e", "mFocusedActivity", "-e", "mResumedActivity"],
			["shell", "settings", "get", "system", "user_rotation"],
			["shell", "settings", "get", "system", "accelerometer_rotation"],
			["shell", "monkey", "-p", "com.example.app", "-c", "android.intent.category.LAUNCHER", "1"],
			["shell", "settings", "put", "system", "user_rotation", "1"],
			["shell", "settings", "get", "system", "user_rotation"],
			["shell", "settings", "put", "system", "accelerometer_rotation", "0"],
			["shell", "settings", "get", "system", "accelerometer_rotation"],
		]);
	});

	test("accepts the resumed Android 6 launcher when force-stop leaves no focused activity", async () => {
		const resumed = "    mResumedActivity: ActivityRecord{abc u0 com.android.launcher3/.Launcher t3}\r\r\n";
		const { robot, calls } = mockAndroid6("1", "0", "Events injected: 1\n", resumed);

		await robot.launchApp("com.example.app");

		expect(calls.filter(call => call[1] === "monkey")).toHaveLength(1);
	});

	test("does not run monkey if the Android 6 foreground user is secondary, ambiguous or unknown", async () => {
		for (const focus of [
			"mFocusedActivity: ActivityRecord{abc u10 com.example/.Home t5}",
			"mResumedActivity: ActivityRecord{abc u10 com.example/.Home t5}",
			"mResumedActivity: ActivityRecord{abc u0 com.example/.Home t5}\r\r\n  mFocusedActivity: ActivityRecord{def u10 com.example/.Other t6}",
			"mFocusedActivity: null",
			"",
		]) {
			const { robot, calls } = mockAndroid6("1", "0", "Events injected: 1\n", focus);

			await expect(robot.launchApp("com.example.app")).rejects.toThrow(/owner/);
			expect(calls.map(call => call[1])).toEqual(["cmd", "dumpsys"]);
		}
	});

	test("restores an unset rotation and reports a failed pre-N launch even if adb exits successfully", async () => {
		const { robot, calls } = mockAndroid6("null", "1", "** No activities found to run, monkey aborted.\n");

		await expect(robot.launchApp("com.example.missing")).rejects.toThrow(ActionableError);
		expect(calls.filter(call => call[2] === "delete" || call[2] === "put")).toEqual([
			["shell", "settings", "delete", "system", "user_rotation"],
			["shell", "settings", "put", "system", "accelerometer_rotation", "1"],
		]);
	});

	test("does not launch with monkey if the rotation settings cannot be read", async () => {
		const { robot, calls } = mockAndroid6("Permission denied", "1", "Events injected: 1\n");

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(/Cannot read.*user_rotation/);
		expect(calls.map(call => call[1])).toEqual(["cmd", "dumpsys", "settings"]);
	});

	test("still restores auto-rotate and reports both failures when the launch and first restore fail", async () => {
		const { robot, calls } = mockAndroid6("1", "0", "** No activities found to run, monkey aborted.\n");
		const adb = robot.silentAdb;
		robot.silentAdb = (...args) => {
			if (args[2] === "put" && args[4] === "user_rotation") {
				throw new Error("adb timed out");
			}
			return adb(...args);
		};

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(/Failed launching.*restore.*user_rotation/);
		expect(calls).toContainEqual(["shell", "settings", "put", "system", "accelerometer_rotation", "0"]);
	});

	test("reports a failed rotation restore even if settings exits successfully", async () => {
		const { robot } = mockAndroid6("null", "0", "Events injected: 1\n");
		const adb = robot.silentAdb;
		let launched = false;
		robot.silentAdb = (...args) => {
			if (args[1] === "monkey") {
				launched = true;
			}
			if (launched && args[2] === "get") {
				return Buffer.from(args[4] === "user_rotation" ? "0" : "1");
			}
			return adb(...args);
		};

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(/restore.*user_rotation.*accelerometer_rotation/);
	});

	test("skips a private launcher alias when another launcher is exported", async () => {
		const robot = new AndroidRobot("test");
		const starts: string[] = [];
		robot.silentAdb = (...args) => {
			if (args[1] === "cmd") {
				return Buffer.from("com.example.app/.Private\ncom.example.app/.Public\n");
			}
			starts.push(args[args.indexOf("-n") + 1]);
			if (starts.length === 1) {
				throw Object.assign(new Error("am start failed"), {
					status: 255,
					stdout: Buffer.from("java.lang.SecurityException: Permission Denial: starting Intent { cmp=com.example.app/.Private } from null (uid=2000) not exported from uid 10132\n"),
				});
			}
			return Buffer.from("Starting: Intent { cmp=com.example.app/.Public }\n");
		};

		await robot.launchApp("com.example.app");
		expect(starts).toEqual(["com.example.app/.Private", "com.example.app/.Public"]);
	});

	test("tries the public launcher if Android requires a permission for the first alias", async () => {
		const robot = new AndroidRobot("test");
		const starts: string[] = [];
		robot.silentAdb = (...args) => {
			if (args[1] === "cmd") {
				return Buffer.from("com.example.app/.Restricted\ncom.example.app/.Public\n");
			}
			starts.push(args[args.indexOf("-n") + 1]);
			return Buffer.from(starts.length === 1
				? "Permission Denial: starting Intent { cmp=com.example.app/.Restricted } from null (pid=1692, uid=2000) requires com.example.OWNER\r\n"
				: "Starting: Intent { cmp=com.example.app/.Public }\n");
		};

		await robot.launchApp("com.example.app");
		expect(starts).toEqual(["com.example.app/.Restricted", "com.example.app/.Public"]);
	});

	test("rejects a private-only launcher even if am exits successfully", async () => {
		const robot = new AndroidRobot("test");
		robot.silentAdb = (...args) => Buffer.from(args[1] === "cmd"
			? "com.example.app/.Private\n"
			: "Permission Denial: starting Intent { cmp=com.example.app/.Private } not exported from uid 10132\n");

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(ActionableError);
	});

	test("does not try another launcher after an ambiguous ADB failure", async () => {
		const robot = new AndroidRobot("test");
		let starts = 0;
		robot.silentAdb = (...args) => {
			if (args[1] === "cmd") {
				return Buffer.from("com.example.app/.Main\ncom.example.app/.Other\n");
			}
			starts++;
			throw new Error("adb timed out");
		};

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(ActionableError);
		expect(starts).toBe(1);
	});

	test("reports an activity that disappears between query and start even when am exits successfully", async () => {
		const robot = new AndroidRobot("test");
		robot.silentAdb = (...args) => Buffer.from(args[1] === "cmd"
			? "com.example.app/.Main\n"
			: "Starting: Intent { cmp=com.example.app/.Main }\r\nError type 3\r\nError: Activity class does not exist.\r\n");

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(ActionableError);
	});

	test("reports a missing launcher even when adb exits successfully", async () => {
		const robot = new AndroidRobot("test");
		const calls: string[][] = [];
		robot.silentAdb = (...args) => {
			calls.push(args);
			return Buffer.from("No activities found\n");
		};

		await expect(robot.launchApp("com.example.missing")).rejects.toThrow(ActionableError);
		expect(calls).toHaveLength(1);
	});
});
