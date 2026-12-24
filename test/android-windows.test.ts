import { expect, test } from "@playwright/test";
import { AndroidRobot } from "../src/android";

const node = (text: string) => `<hierarchy><node text="${text}" bounds="[162,516][522,660]" /></hierarchy>`;
const popup = `<window id="7" type="TYPE_APPLICATION" active="false">${node("Continue")}</window>`;
const page = (children: string, active = true) => `<window id="3" type="TYPE_APPLICATION" active="${active}">${children}${node("Background")}</window>`;
const display = (windows: string) => `<displays><display id="0">${windows}</display></displays>`;

const robotWithDumps = (...dumps: (string | Error)[]) => {
	const robot = new AndroidRobot("test");
	const calls: string[][] = [];
	robot.adb = (...args: string[]) => {
		calls.push(args);
		const dump = dumps.shift();
		if (dump === undefined) {
			throw new Error("Unexpected dump");
		}
		if (dump instanceof Error) {
			throw dump;
		}
		return Buffer.from(`<?xml version="1.0"?>${dump}UI hierchary dumped to: /dev/tty\r\n`);
	};
	return { robot, calls };
};

test("lists attached popups once, excluding unrelated apps and system windows", async () => {
	const other = `<window type="TYPE_APPLICATION" active="false">${node("Other app")}</window>`;
	const bar = `<window type="TYPE_SYSTEM" active="false">${node("Status bar")}</window>`;
	const second = `<window id="8" type="TYPE_APPLICATION" active="false">${node("Dismiss")}</window>`;
	const { robot, calls } = robotWithDumps(display(bar + other + popup + second + page(popup + second + bar)));
	const elements = await robot.getElementsOnScreen();
	expect(elements.map(el => el.text)).toEqual(["Continue", "Dismiss", "Background"]);
	expect(elements[0].rect).toEqual({ x: 162, y: 516, width: 360, height: 144 });
	expect(calls).toEqual([["shell", "-tt", "uiautomator", "dump", "--windows", "/dev/tty"]]);
});

test("a focused popup stays the only root even if it also occurs under the inactive page", async () => {
	const active = popup.replace('active="false"', 'active="true"');
	const parent = page(active, false);
	const { robot } = robotWithDumps(display(active + parent));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Continue"]);
});

test("accepts a single hierarchy when the device ignores --windows", async () => {
	const { robot, calls } = robotWithDumps(node("Older Android"));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Older Android"]);
	expect(calls).toHaveLength(1);
});

test("falls back to the active root dump when displays disagree on the active window", async () => {
	const multiple = `<displays><display id="0">${page(popup)}</display><display id="2">${page(popup)}</display></displays>`;
	const { robot, calls } = robotWithDumps(multiple, node("Current display"));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Current display"]);
	expect(calls[1]).toEqual(["exec-out", "uiautomator", "dump", "/dev/tty"]);
});

test("a large window dump can still fall back to the smaller active hierarchy", async () => {
	const overflow = Object.assign(new Error("buffer full"), { code: "ENOBUFS" });
	const { robot, calls } = robotWithDumps(overflow, node("Current app"));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Current app"]);
	expect(calls).toHaveLength(2);
});

test("a timed-out adb command is not repeated", async () => {
	const timeout = Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
	const { robot, calls } = robotWithDumps(timeout);
	await expect(robot.getElementsOnScreen()).rejects.toThrow("timeout");
	expect(calls).toHaveLength(1);
});

test("retries a transient null root before reading the window hierarchy", async () => {
	const { robot, calls } = robotWithDumps("ERROR: null root node returned by UiTestAutomationBridge.", display(page(popup)));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Continue", "Background"]);
	expect(calls[1]).toEqual(calls[0]);
});
