import { test, expect } from "@playwright/test";

import { WebDriverAgent } from "../src/webdriver-agent";

const rect = { x: 20, y: 80, width: 300, height: 50 };
const outsideTheScreen = { rect: { ...rect, y: -60 } };

// WebDriverAgent reports an attribute without a value as null
const node = (type: string, label: string | null, attributes: object = {}, children?: object[]): object => ({
	type, label, name: label, value: null, rawIdentifier: null, isVisible: "1", rect, children, ...attributes,
});

const elementsOnScreen = async (...children: object[]) => {
	const previousFetch = globalThis.fetch;
	globalThis.fetch = async () => Response.json({ value: node("Application", "app", {}, children) });
	try {
		return await new WebDriverAgent("127.0.0.1", 8100).getElementsOnScreen();
	} finally {
		globalThis.fetch = previousFetch;
	}
};

const labelsOnScreen = async (...children: object[]) =>
	(await elementsOnScreen(...children)).map(element => element.label);

test.describe("WebDriverAgent elements on screen", () => {

	test("lists an Other element that has only a label", async () => {
		expect(await elementsOnScreen(node("Other", "Express", { value: "1" }))).toStrictEqual([
			{ type: "Other", label: "Express", name: "Express", value: "1", identifier: null, rect },
		]);
	});

	test("lists elements that have only a value", async () => {
		const wrapper = node("Other", null, { value: "3 items" }, [node("Other", null, { value: "3 items" })]);
		expect(await elementsOnScreen(wrapper, node("Switch", null, { value: "1" }))).toStrictEqual([
			{ type: "Other", label: null, name: null, value: "3 items", identifier: null, rect },
			{ type: "Switch", label: null, name: null, value: "1", identifier: null, rect },
		]);
	});

	test("lists a labeled Other whose children are not listed", async () => {
		const card = node("Other", "Card", {}, [node("Other", null)]);
		const day = node("Other", "Today", {}, [node("Other", "8:00 AM", outsideTheScreen), node("Other", "Hidden", { isVisible: "0" })]);
		const radio = node("Other", "Express", { value: "1" }, [node("Other", null)]);
		expect(await labelsOnScreen(card, day, radio)).toEqual(["Card", "Today", "Express"]);
	});

	test("lists only the innermost of nested labeled Other elements", async () => {
		const row = node("Other", "Bob", {}, [node("Other", "Bob", {}, [node("Other", "Bob")])]);
		const group = node("Other", "Actions", {}, [node("Button", "Join")]);
		expect(await labelsOnScreen(row, group)).toEqual(["Bob", "Join"]);
	});

	for (const value of ["0%", "50\u00a0%", "%50", "٥٠٪"]) {
		test(`leaves out a scroll bar at ${value}`, async () => {
			expect(await labelsOnScreen(node("Other", "Vertical scroll bar, 3 pages", { value }, [node("Other", null)]))).toEqual([]);
		});
	}

	const percentageChildren = {
		"no children": [],
		"two children": [node("Other", null), node("Other", null)],
		"an image": [node("Image", null)],
		"a nested child": [node("Other", null, {}, [node("Other", null)])],
		"a labeled child outside the screen": [node("Other", "Done", outsideTheScreen)],
		"a child outside the screen that has only a value": [node("Other", null, { value: "1", ...outsideTheScreen })],
		"an identified child outside the screen": [node("Other", null, { rawIdentifier: "fill", ...outsideTheScreen })],
	};
	for (const [description, children] of Object.entries(percentageChildren)) {
		test(`lists a labeled Other at 50% with ${description}`, async () => {
			expect(await labelsOnScreen(node("Other", "Upload", { value: "50%" }, children))).toEqual(["Upload"]);
		});
	}

	for (const value of ["50% complete", "已完成 50%"]) {
		test(`lists an Other shaped like a scroll bar at ${value}`, async () => {
			expect(await labelsOnScreen(node("Other", "Upload", { value }, [node("Other", null)]))).toEqual(["Upload"]);
		});
	}

	test("leaves out an unlabeled scroll bar", async () => {
		expect(await labelsOnScreen(node("Other", null, { value: "50%" }, [node("Other", null)]))).toEqual([]);
	});

	test("leaves out an Other that is not visible or has no label or value", async () => {
		const withoutAttributes = { type: "Other", isVisible: "1", rect };
		expect(await labelsOnScreen(
			node("Other", "Hidden", { isVisible: "0" }),
			node("Other", "8:00 AM", outsideTheScreen),
			node("Other", null),
			withoutAttributes,
		)).toStrictEqual([]);
	});

	test("keeps parents before their children", async () => {
		const button = node("Button", "Card", {}, [node("StaticText", "Title"), node("Other", "Badge")]);
		expect(await labelsOnScreen(button, node("Other", "Footer"))).toEqual(["Card", "Title", "Badge", "Footer"]);
	});
});
