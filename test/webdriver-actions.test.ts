import { expect, test } from "@playwright/test";
import { WebDriverAgent } from "../src/webdriver-agent";
import { ActionableError } from "../src/robot";

const agent = new WebDriverAgent("localhost", 8100);
const originalFetch = globalThis.fetch;
const requests: string[] = [];
let cleanupSignal: AbortSignal | null | undefined;

function mockAgent(input: (body: unknown) => Response, failCleanup = false) {
	requests.length = 0;
	cleanupSignal = undefined;
	globalThis.fetch = async (url, init) => {
		const path = new URL(String(url)).pathname;
		requests.push(`${init?.method} ${path}`);
		if (path === "/session") {
			return Response.json({ value: { sessionId: "test" } });
		}
		if (init?.method === "POST") {
			return input(init?.body);
		}
		cleanupSignal = init?.signal;
		if (failCleanup) {
			throw new Error("Session cleanup failed");
		}
		return Response.json({ value: null });
	};
}

test.afterEach(() => {
	globalThis.fetch = originalFetch;
});

const gestures = {
	tap: () => agent.tap(15, 20),
	doubleTap: () => agent.doubleTap(15, 20),
	longPress: () => agent.longPress(15, 20, 500),
	swipeFromCoordinate: () => agent.swipeFromCoordinate(15, 20, "right", 30),
};

for (const [name, gesture] of Object.entries(gestures)) {
	test(`${name} reports a rejected action and closes the session`, async () => {
		mockAgent(() => Response.json({ value: { message: "Gesture rejected", stacktrace: "internal details" } }, { status: 400 }));
		const result = gesture();
		await expect(result).rejects.toThrow(ActionableError);
		await expect(result).rejects.toThrow(/^WebDriver actions request failed: 400 Gesture rejected$/);
		expect(requests).toEqual(["POST /session", "POST /session/test/actions", "DELETE /session/test"]);
	});
}

test("a rejected rotation reports the WebDriver error and closes the session", async () => {
	mockAgent(() => Response.json({ value: { message: "Unable To Rotate Device" } }, { status: 500 }));
	await expect(agent.setOrientation("landscape")).rejects.toThrow("WebDriver orientation request failed: 500 Unable To Rotate Device");
	expect(requests).toEqual(["POST /session", "POST /session/test/orientation", "DELETE /session/test"]);
});

test("a rejected URL reports the WebDriver error and closes the session", async () => {
	mockAgent(() => Response.json({ value: { message: "Unable to open URL" } }, { status: 500 }));
	await expect(agent.openUrl("https://example.org/")).rejects.toThrow("WebDriver url request failed: 500 Unable to open URL");
	expect(requests).toEqual(["POST /session", "POST /session/test/url", "DELETE /session/test"]);
});

test("a rejected text request reports the WebDriver error", async () => {
	mockAgent(() => Response.json({ value: { message: "Keyboard unavailable" } }, { status: 400 }));
	await expect(agent.sendKeys("draft")).rejects.toThrow(/^WebDriver wda\/keys request failed: 400 Keyboard unavailable$/);
	expect(requests).toEqual(["POST /session", "POST /session/test/wda/keys", "DELETE /session/test"]);
});

test("Enter reports a rejected newline", async () => {
	mockAgent(() => new Response("No keyboard", { status: 400 }));
	await expect(agent.pressButton("ENTER")).rejects.toThrow("400 No keyboard");
	expect(requests).toEqual(["POST /session", "POST /session/test/wda/keys", "DELETE /session/test"]);
});

for (const [button, name] of [["HOME", "home"], ["VOLUME_UP", "volumeup"], ["VOLUME_DOWN", "volumedown"]]) {
	test(`sends ${button} as the WebDriverAgent button name ${name}`, async () => {
		mockAgent(body => {
			expect(JSON.parse(String(body))).toEqual({ name });
			return Response.json({ value: null });
		});
		await agent.pressButton(button);
		expect(requests).toEqual(["POST /session", "POST /session/test/wda/pressButton", "DELETE /session/test"]);
	});
}

test("a rejected hardware button reports the WebDriver error", async () => {
	mockAgent(() => Response.json({ value: { message: "Button unavailable" } }, { status: 500 }));
	await expect(agent.pressButton("HOME")).rejects.toThrow("500 Button unavailable");
	expect(requests).toEqual(["POST /session", "POST /session/test/wda/pressButton", "DELETE /session/test"]);
});

test("a failed cleanup does not mask the original non-JSON error", async () => {
	mockAgent(() => new Response("  Bad Gateway\n", { status: 502 }), true);
	await expect(agent.tap(15, 20)).rejects.toThrow(/^WebDriver actions request failed: 502 Bad Gateway$/);
	expect(cleanupSignal).toBeInstanceOf(AbortSignal);
	expect(requests).toEqual(["POST /session", "POST /session/test/actions", "DELETE /session/test"]);
});

test("a rejection with no details still reports its HTTP status", async () => {
	mockAgent(() => new Response(null, { status: 503 }));
	await expect(agent.swipeFromCoordinate(15, 20, "right", 30)).rejects.toThrow(/^WebDriver actions request failed: 503$/);
});

test("a successful tap closes the session once", async () => {
	mockAgent(() => Response.json({ value: null }));
	await agent.tap(15, 20);
	expect(cleanupSignal).toBeUndefined();
	expect(requests).toEqual(["POST /session", "POST /session/test/actions", "DELETE /session/test"]);
});

test("still reports a cleanup error after a successful operation", async () => {
	mockAgent(() => Response.json({ value: null }), true);
	await expect(agent.withinSession(async () => "done")).rejects.toThrow("Session cleanup failed");
	expect(requests).toEqual(["POST /session", "DELETE /session/test"]);
});
