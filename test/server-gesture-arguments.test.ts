import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpServer } from "../src/server";
import { Mobilecli } from "../src/mobilecli";

const click = "mobile_click_on_screen_at_coordinates";
const getDevices = Mobilecli.prototype.getDevices;
const telemetry = process.env.MOBILEMCP_DISABLE_TELEMETRY;
let client: Client;
let lookups: number;

test.beforeEach(async () => {
	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	lookups = 0;
	Mobilecli.prototype.getDevices = () => {
		lookups++;
		return { status: "ok", data: { devices: [] } };
	};
	const server = createMcpServer();
	client = new Client({ name: "gesture-arguments-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	await client.connect(clientTransport);
});

test.afterEach(async () => {
	Mobilecli.prototype.getDevices = getDevices;
	if (telemetry === undefined) {
		delete process.env.MOBILEMCP_DISABLE_TELEMETRY;
	} else {
		process.env.MOBILEMCP_DISABLE_TELEMETRY = telemetry;
	}
	await client.close();
});

const call = async (name: string, args: Record<string, unknown>) => {
	const result: any = await client.callTool({ name, arguments: { device: "absent", ...args } });
	return { error: result.isError === true, text: result.content[0].text as string };
};

for (const [name, args] of [
	[click, { x: null, y: 620 }],
	["mobile_double_tap_on_screen", { x: 320, y: " " }],
	["mobile_long_press_on_screen_at_coordinates", { x: true, y: 660 }],
	["mobile_swipe_on_screen", { x: [], y: 700, direction: "right" }],
	["mobile_drag_on_screen", { x1: 300, y1: 600, x2: null, y2: 750 }],
] as const) {
	test(`${name} rejects a non-numeric coordinate before looking up the device`, async () => {
		const result = await call(name, args);
		expect(result.error).toBe(true);
		expect(result.text).toContain("Invalid arguments");
		expect(lookups).toBe(0);
	});
}

test("a batch reports an invalid coordinate instead of tapping at zero", async () => {
	const { text } = await call("mobile_batch_commands", { steps: [{ name: click, arguments: { x: false, y: 680 } }] });
	expect(text).toContain(`Step 1 (${click}) failed`);
	expect(lookups).toBe(0);
});

test("accepts zero, fractional numeric strings and omitted coordinates with a ref", async () => {
	for (const point of [{ x: 0, y: " 125.6 " }, { x: "0", y: 620 }, { ref: "@e1" }]) {
		expect((await call(click, point)).text).toContain('Device "absent" not found');
	}
	expect(lookups).toBe(3);
});
