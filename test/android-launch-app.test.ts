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

	function mockAndroid6(rotation: string, autoRotate: string, output: string) {
		const robot = new AndroidRobot("test");
		const calls: string[][] = [];
		robot.silentAdb = (...args) => {
			calls.push(args);
			if (args[1] === "cmd") {
				return Buffer.from("/system/bin/sh: cmd: not found\r\r\n");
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
			["shell", "settings", "get", "system", "user_rotation"],
			["shell", "settings", "get", "system", "accelerometer_rotation"],
			["shell", "monkey", "-p", "com.example.app", "-c", "android.intent.category.LAUNCHER", "1"],
			["shell", "settings", "put", "system", "user_rotation", "1"],
			["shell", "settings", "put", "system", "accelerometer_rotation", "0"],
		]);
	});

	test("restores an unset rotation and reports a failed pre-N launch even if adb exits successfully", async () => {
		const { robot, calls } = mockAndroid6("null", "1", "** No activities found to run, monkey aborted.\n");

		await expect(robot.launchApp("com.example.missing")).rejects.toThrow(ActionableError);
		expect(calls.slice(-2)).toEqual([
			["shell", "settings", "delete", "system", "user_rotation"],
			["shell", "settings", "put", "system", "accelerometer_rotation", "1"],
		]);
	});

	test("does not launch with monkey if the rotation settings cannot be read", async () => {
		const { robot, calls } = mockAndroid6("Permission denied", "1", "Events injected: 1\n");

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(ActionableError);
		expect(calls.map(call => call[1])).toEqual(["cmd", "settings"]);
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
