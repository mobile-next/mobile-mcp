import { expect, test } from "@playwright/test";

import { formatElements } from "../src/format-elements";
import { ScreenElement } from "../src/robot";

const incrementButton: ScreenElement = {
	ref: "@e42",
	type: "android.widget.Button",
	text: "+",
	identifier: "com.mobilenext.playground:id/stepper_increment",
	rect: { x: 1070, y: 1340, width: 120, height: 120 },
};

const focusedTextField: ScreenElement = {
	ref: "@e32",
	type: "android.widget.EditText",
	text: "Hello World",
	label: "text_field",
	rect: { x: 48, y: 447, width: 1184, height: 149 },
	focused: true,
	enabled: false,
};

test("text format emits one self-describing line per element with coordinates", () => {
	const lines = formatElements([incrementButton, focusedTextField], "text").split("\n");
	expect(lines[0]).toContain("@ref Type");
	expect(lines[1]).toBe("@e42 Button text=\"+\" id=\"com.mobilenext.playground:id/stepper_increment\" at=1070,1340 size=120x120");
	expect(lines[2]).toBe("@e32 EditText text=\"Hello World\" label=\"text_field\" at=48,447 size=1184x149 focused disabled");
});

test("text and json report clickable independently of disabled", () => {
	const elements = [
		{ ...incrementButton, clickable: true },
		{ ...incrementButton, clickable: true, enabled: false },
		{ ...incrementButton, clickable: false },
		incrementButton,
	];
	const [header, active, disabled, inactive, unknown] = formatElements(elements, "text").split("\n");
	expect(header).toContain("[clickable]");
	expect(active).toMatch(/ clickable$/);
	expect(disabled).toMatch(/ clickable disabled$/);
	expect(inactive).not.toContain("clickable");
	expect(unknown).toBe(inactive);

	const json = JSON.parse(formatElements(elements, "json").replace("Found these elements on screen: ", ""));
	expect(json[0].clickable).toBe(true);
	expect(json[1]).toMatchObject({ clickable: true, enabled: false });
	expect(json[2]).not.toHaveProperty("clickable");
	expect(json[3]).not.toHaveProperty("clickable");
});

test("json format keeps the legacy shape", () => {
	const text = formatElements([incrementButton], "json");
	const parsed = JSON.parse(text.replace("Found these elements on screen: ", ""));
	expect(parsed[0].coordinates).toEqual({ x: 1070, y: 1340, width: 120, height: 120 });
	expect(parsed[0].enabled).toBeUndefined();
});

const iosCellWithSpacesInIdentifier: ScreenElement = {
	ref: "@e7",
	type: "XCUIElementTypeCell",
	identifier: "row 3\nsecond line",
	rect: { x: 0, y: 200, width: 390, height: 44 },
};

test("text format quotes identifiers so whitespace stays inside one key=value pair", () => {
	const lines = formatElements([iosCellWithSpacesInIdentifier], "text").split("\n");
	expect(lines.length).toBe(2);
	expect(lines[1]).toBe("@e7 XCUIElementTypeCell id=\"row 3\\nsecond line\" at=0,200 size=390x44");
});
