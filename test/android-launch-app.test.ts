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

	test("reports an activity that disappears between query and start even when am exits successfully", async () => {
		const robot = new AndroidRobot("test");
		robot.silentAdb = (...args) => Buffer.from(args[1] === "cmd"
			? "com.example.app/.Main\n"
			: "Starting: Intent { cmp=com.example.app/.Main }\r\nError type 3\r\nError: Activity class does not exist.\r\n");

		await expect(robot.launchApp("com.example.app")).rejects.toThrow(ActionableError);
	});

	test("reports a missing launcher even when adb exits successfully", async () => {
		const robot = new AndroidRobot("test");
		robot.silentAdb = () => Buffer.from("No activities found\n");

		await expect(robot.launchApp("com.example.missing")).rejects.toThrow(ActionableError);
	});
});
