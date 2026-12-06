import path from "node:path";
import { test as base } from "@playwright/test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const SERVER_PATH = path.join(__dirname, "..", "lib", "index.js");
const TOOL_TIMEOUT_MS = 120_000;

export interface DeviceOptions {
	platform: "android" | "ios";
	deviceType: "real" | "emulator" | "simulator";
}

interface ListedDevice {
	id: string;
	platform: string;
	type: string;
	provider?: object;
}

interface ListedDevices {
	devices: ListedDevice[];
}

type ToolArguments = Record<string, string | number | boolean>;

export class Device {
	constructor(private readonly client: Client, private readonly id: string) {}

	// calls a tool on this device, and throws what the agent would see when it fails
	async call(tool: string, args: ToolArguments = {}): Promise<string> {
		return callTool(this.client, tool, { device: this.id, ...args });
	}
}

interface DeviceFixtures {
	device: Device;
}

const callTool = async (client: Client, name: string, args: ToolArguments): Promise<string> => {
	const result = await client.callTool({ name, arguments: args }, { timeout: TOOL_TIMEOUT_MS });
	const text = result.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
	if (result.isError) {
		throw new Error(`${name} failed: ${text}`);
	}

	return text;
};

const connectToServer = async (): Promise<Client> => {
	const client = new Client({ name: "mobile-mcp-e2e", version: "1.0.0" });
	const environment = Object.fromEntries(Object.entries(process.env).flatMap(([key, value]) => value === undefined ? [] : [[key, value]]));
	await client.connect(new StdioClientTransport({
		command: process.execPath,
		args: [SERVER_PATH],
		env: { ...environment, MOBILEMCP_DISABLE_TELEMETRY: "1", MOBILEMCP_ALLOW_EVALUATE: "1" },
		stderr: "ignore",
	}));
	return client;
};

// set to a device id to leave the other attached devices alone
const isSelected = (device: ListedDevice): boolean => !process.env.E2E_DEVICE || process.env.E2E_DEVICE === device.id;

// a device of the cloud fleet is listed too while it is allocated, and has a provider
const findLocalDevice = async (client: Client, { platform, deviceType }: DeviceOptions): Promise<ListedDevice | undefined> => {
	const listed: ListedDevices = JSON.parse(await callTool(client, "mobile_list_available_devices", {}));
	return listed.devices.find(device => device.platform === platform && device.type === deviceType && !device.provider && isSelected(device));
};

export const test = base.extend<DeviceFixtures & DeviceOptions>({
	platform: ["android", { option: true }],
	deviceType: ["emulator", { option: true }],
	device: async ({ platform, deviceType }, use, testInfo) => {
		const client = await connectToServer();
		try {
			const found = await findLocalDevice(client, { platform, deviceType });
			if (!found) {
				// ci must never pass because a device was unplugged
				testInfo.skip(!process.env.CI, `no ${platform} ${deviceType} device is attached`);
				throw new Error(`No ${platform} ${deviceType} device is attached to this machine`);
			}

			await use(new Device(client, found.id));
		} finally {
			await client.close();
		}
	},
});

export { expect } from "@playwright/test";
