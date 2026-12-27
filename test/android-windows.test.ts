import { expect, test } from "@playwright/test";
import { AndroidRobot } from "../src/android";

const node = (text: string) => `<hierarchy><node text="${text}" bounds="[162,516][522,660]" /></hierarchy>`;
const rootError = "ERROR: null root node returned by UiTestAutomationBridge.";
const popup = `<window id="7" type="TYPE_APPLICATION" active="false">${node("Continue")}</window>`;
const page = (children: string, active = true) => `<window id="3" type="TYPE_APPLICATION" active="${active}">${children}${node("Background")}</window>`;
const display = (windows: string) => `<?xml version="1.0"?><displays><display id="0">${windows}</display></displays>UI hierchary dumped to: /dev/tty\r\n`;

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
		return Buffer.from(dump);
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

test("a Compose popup button with only a test tag keeps its full bounds", async () => {
	const button = '<node class="android.widget.Button" text="" content-desc="" resource-id="test_button" bounds="[180,670][540,814]" />';
	const tagged = `<window id="7" type="TYPE_APPLICATION" active="false"><hierarchy>${button}</hierarchy></window>`;
	const { robot } = robotWithDumps(display(tagged + page(tagged)));
	const elements = await robot.getElementsOnScreen();
	const matches = elements.filter(element => element.identifier === "test_button");
	expect(matches).toHaveLength(1);
	expect(matches[0].rect).toEqual({ x: 180, y: 670, width: 360, height: 144 });
});

test("keeps a clickable popup button without an exported tag but skips a passive role node", async () => {
	const button = (clickable: boolean) => `<node class="android.widget.Button" clickable="${clickable}" bounds="[180,670][540,814]" />`;
	const tagged = '<node class="android.view.View" clickable="true" resource-id="test_button" bounds="[180,670][540,814]" />';
	for (const [nodes, type] of [[button(true), "android.widget.Button"], [tagged + button(false), "android.view.View"]]) {
		const child = `<window type="TYPE_APPLICATION"><hierarchy><node>${nodes}</node></hierarchy></window>`;
		const { robot } = robotWithDumps(display(page(child)));
		const elements = await robot.getElementsOnScreen();
		expect(elements.map(element => element.type)).toEqual([type, "text"]);
		expect(elements[0].rect).toEqual({ x: 180, y: 670, width: 360, height: 144 });
	}
});

test("a focused popup stays the only root even if it also occurs under the inactive page", async () => {
	const active = popup.replace('active="false"', 'active="true"');
	const parent = page(active, false);
	const { robot } = robotWithDumps(display(active + parent));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Continue"]);
});

const menuWindow = (text: string, layer: string, pkg = "app", type = "TYPE_APPLICATION", children = "") =>
	`<window type="${type}" active="${text === "Menu"}" layer="${layer}">${children}` +
	`<hierarchy><node package="${pkg}" text="${text}" bounds="[150,520][450,660]" /></hierarchy></window>`;

test("lists the frontmost popup first when multiple buttons occupy the same bounds", async () => {
	const lower = menuWindow("Submenu", "9");
	const upper = menuWindow("Continue", "10");
	for (const windows of [
		upper + lower + page(lower + upper),
		lower + upper + menuWindow("Menu", "8"),
	]) {
		const { robot } = robotWithDumps(display(windows));
		const elements = await robot.getElementsOnScreen();
		expect(elements.slice(0, 2).map(el => el.text)).toEqual(["Continue", "Submenu"]);
		expect(elements[0].rect).toEqual(elements[1].rect);
		expect(elements).toHaveLength(3);
	}
});

test("keeps the attached window order when a popup layer is missing or invalid", async () => {
	for (const layer of ["", "unknown"]) {
		const children = menuWindow("First", "1") + menuWindow("Second", layer) + menuWindow("Third", "3");
		const { robot } = robotWithDumps(display(page(children)));
		expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["First", "Second", "Third", "Background"]);
	}
});

test("a focused menu can have a non-focusable submenu above it with no parent window in the dump", async () => {
	const windows = [
		menuWindow("System", "14", "app", "TYPE_SYSTEM"),
		menuWindow("Other app", "13", "other"),
		menuWindow("Submenu", "10"),
		menuWindow("Menu", "9"),
		menuWindow("Background", "8"),
	].join("");
	const otherDisplay = `<display id="2">${menuWindow("Other display", "11")}</display>`;
	const { robot } = robotWithDumps(display(windows).replace("</displays>", otherDisplay + "</displays>"));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Submenu", "Menu"]);
});

test("does not infer siblings without a package or layer, or above an active system window", async () => {
	const sibling = menuWindow("Submenu", "1");
	for (const windows of [
		sibling + menuWindow("Menu", ""),
		menuWindow("Submenu", "") + menuWindow("Menu", "0"),
		menuWindow("Submenu", "1", "") + menuWindow("Menu", "0", ""),
		sibling + menuWindow("Menu", "0", "app", "TYPE_SYSTEM"),
	]) {
		const { robot } = robotWithDumps(display(windows));
		expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Menu"]);
	}
});

test("a submenu listed as both a sibling and a child appears once", async () => {
	const sibling = menuWindow("Submenu", "1");
	const menu = menuWindow("Menu", "0", "app", "TYPE_APPLICATION", sibling);
	const { robot } = robotWithDumps(display(sibling + menu));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Submenu", "Menu"]);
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

test("a failed window command must not be masked by a successful active-root dump", async () => {
	const failure = Object.assign(new Error("device offline"), { status: 1 });
	const { robot, calls } = robotWithDumps(failure, node("Background"));
	await expect(robot.getElementsOnScreen()).rejects.toBe(failure);
	expect(calls).toHaveLength(1);
});

test("a killed window dump reports the exit status and suggests checking for another session", async () => {
	const killed = Object.assign(new Error("Command failed"), { status: 137 });
	const { robot, calls } = robotWithDumps(killed, node("Background"));
	await expect(robot.getElementsOnScreen()).rejects.toThrow(/UIAutomator.*137.*another automation session/);
	expect(calls).toHaveLength(1);
});

test("exec-out can report a killed dump on stdout with a successful exit", async () => {
	const { robot, calls } = robotWithDumps(display(""), "Killed \r\n");
	await expect(robot.getElementsOnScreen()).rejects.toThrow(/UIAutomator.*another automation session/);
	expect(calls).toHaveLength(2);
});

test("a label saying Killed is still a valid element", async () => {
	const { robot } = robotWithDumps(node("Killed"));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Killed"]);
});

test("a timed-out adb command is not repeated", async () => {
	const timeout = Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
	const { robot, calls } = robotWithDumps(timeout);
	await expect(robot.getElementsOnScreen()).rejects.toThrow("timeout");
	expect(calls).toHaveLength(1);
});

test("retries a transient null root before reading the window hierarchy", async () => {
	const { robot, calls } = robotWithDumps(rootError, display(page(popup)));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Continue", "Background"]);
	expect(calls[1]).toEqual(calls[0]);
});

test("screen text that quotes a UiAutomator error is still a valid result", async () => {
	const { robot, calls } = robotWithDumps(display(page(popup.replace("Continue", rootError))));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual([rootError, "Background"]);
	expect(calls).toHaveLength(1);
});

test("does not return a partial list when the window dump is cut short", async () => {
	const truncated = display(page(popup)).replace("</display></displays>", "");
	const { robot, calls } = robotWithDumps(truncated, node("Current app"));
	expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Current app"]);
	expect(calls).toHaveLength(2);
});

test("malformed dumps never include screen text in the error", async () => {
	const broken = '<hierarchy><node text="private screen text';
	const { robot, calls } = robotWithDumps(broken, broken);
	await expect(robot.getElementsOnScreen()).rejects.toThrow(/^Failed to get UIAutomator XML$/);
	expect(calls).toHaveLength(2);
});

test("the active root fallback is still available after nine null roots", async () => {
	const overflow = Object.assign(new Error("buffer full"), { code: "ENOBUFS" });
	for (const lastDump of [overflow, display("")]) {
		const { robot, calls } = robotWithDumps(...Array(9).fill(rootError), lastDump, node("Current app"));
		expect((await robot.getElementsOnScreen()).map(el => el.text)).toEqual(["Current app"]);
		expect(calls).toHaveLength(11);
		expect(calls[10]).toEqual(["exec-out", "uiautomator", "dump", "/dev/tty"]);
	}
});

test("persistent null roots still stop after ten attempts", async () => {
	const { robot, calls } = robotWithDumps(...Array(10).fill(rootError));
	await expect(robot.getElementsOnScreen()).rejects.toThrow("Failed to get UIAutomator XML");
	expect(calls).toHaveLength(10);
});
