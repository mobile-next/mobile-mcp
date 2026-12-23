import { expect, test } from "@playwright/test";
import { WebDriverAgent } from "../src/webdriver-agent";
import { ActionableError } from "../src/robot";

const agent = new WebDriverAgent("localhost", 8100);
const originalFetch = globalThis.fetch;
const requests: string[] = [];

function mockAgent(actions: () => Response, failCleanup = false) {
	requests.length = 0;
	globalThis.fetch = async (url, init) => {
		const path = new URL(String(url)).pathname;
		requests.push(`${init?.method} ${path}`);
		if (path === "/session") {
			return Response.json({ value: { sessionId: "test" } });
		}
		if (path === "/session/test/actions") {
			return actions();
		}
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

test("a failed cleanup does not mask the original non-JSON error", async () => {
	mockAgent(() => new Response("Bad Gateway", { status: 502 }), true);
	await expect(agent.tap(15, 20)).rejects.toThrow(/^WebDriver actions request failed: 502$/);
	expect(requests).toEqual(["POST /session", "POST /session/test/actions", "DELETE /session/test"]);
});

test("a successful tap closes the session once", async () => {
	mockAgent(() => Response.json({ value: null }));
	await agent.tap(15, 20);
	expect(requests).toEqual(["POST /session", "POST /session/test/actions", "DELETE /session/test"]);
});

test("still reports a cleanup error after a successful operation", async () => {
	mockAgent(() => Response.json({ value: null }), true);
	await expect(agent.withinSession(async () => "done")).rejects.toThrow("Session cleanup failed");
	expect(requests).toEqual(["POST /session", "DELETE /session/test"]);
});
