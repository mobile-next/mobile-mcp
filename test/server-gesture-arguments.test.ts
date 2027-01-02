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

const gestures = [
	[click, { x: null, y: 620 }],
	["mobile_double_tap_on_screen", { x: 320, y: " " }],
	["mobile_long_press_on_screen_at_coordinates", { x: true, y: 660 }],
	["mobile_swipe_on_screen", { x: [], y: 700, direction: "right" }],
	["mobile_drag_on_screen", { x1: 300, y1: 600, x2: null, y2: 750 }],
] as const;

test("lists gesture coordinates in Android pixels and iOS points", async () => {
	const { tools } = await client.listTools();
	for (const [name] of gestures) {
		const fields = tools.find(tool => tool.name === name)?.inputSchema.properties;
		const axes = name === "mobile_drag_on_screen" ? ["x1", "y1", "x2", "y2"] : ["x", "y"];
		for (const axis of axes) {
			expect(fields?.[axis], `${name}.${axis}`).toMatchObject({
				type: "number",
				minimum: 0,
				description: expect.stringMatching(/Android pixels.*iOS points/),
			});
		}
	}
});

test("describes swipe distance in device units and distinguishes the legacy Android default", async () => {
	const { tools } = await client.listTools();
	const swipe = tools.find(tool => tool.name === "mobile_swipe_on_screen");
	const distance = swipe?.inputSchema.properties?.distance;
	expect(distance).toMatchObject({ type: "number", minimum: 1 });
	expect(distance?.description).toContain("Android pixels or iOS points");
	expect(distance?.description).toContain("x and y");
	expect(distance?.description).toContain("legacy Android");
});

for (const [name, args] of gestures) {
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

const parameters = [
	{ name: "mobile_long_press_on_screen_at_coordinates", args: { x: 300, y: 620 }, field: "duration", min: 1, max: 10000 },
	{ name: "mobile_swipe_on_screen", args: { x: 300, y: 620, direction: "right" }, field: "distance", min: 1 },
	{ name: "mobile_drag_on_screen", args: { x1: 300, y1: 620, x2: 500, y2: 740 }, field: "hold", min: 0, max: 10000 },
];

for (const { name, args, field, min, max } of parameters) {
	test(`${name} validates ${field} before dispatch and keeps its numeric bounds`, async () => {
		for (const value of [true, [180], null, " ", min - 1, ...(max ? [max + 1] : [])]) {
			const result = await call(name, { ...args, [field]: value });
			expect(result.text, JSON.stringify(value)).toContain("Invalid arguments");
		}
		expect(lookups).toBe(0);
		for (const value of [min, " 180 ", max ?? 10001]) {
			expect((await call(name, { ...args, [field]: value })).text).toContain('Device "absent" not found');
		}
		expect(lookups).toBe(3);
	});
}

test("accepts zero, fractional numeric strings and omitted coordinates with a ref", async () => {
	for (const point of [{ x: 0, y: " 125.6 " }, { x: "0", y: 620 }, { ref: "@e1" }]) {
		expect((await call(click, point)).text).toContain('Device "absent" not found');
	}
	expect(lookups).toBe(3);
});
