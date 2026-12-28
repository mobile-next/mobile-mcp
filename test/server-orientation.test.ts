import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer } from "../src/server";

test("setting orientation explains the persistent rotation lock only on Android", async () => {
	const execute = Mobilecli.prototype.executeCommand;
	let fail = false;
	const devices = ["android", "ios"].map(platform => ({ id: platform, platform, type: "real" }));
	Mobilecli.prototype.executeCommand = args => {
		if (args[0] === "--version") {
			return "mobilecli version 1.0.29";
		}
		if (args[0] === "devices") {
			return JSON.stringify({ status: "ok", data: { devices } });
		}
		if (args.slice(0, 3).join(" ") === "device orientation set") {
			if (fail) {
				throw new Error("failed to set orientation");
			}
			return JSON.stringify({ status: "ok" });
		}
		throw new Error(`Unexpected command: ${args.join(" ")}`);
	};

	const env = process.env;
	const client = new Client({ name: "orientation-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	try {
		process.env = { ...env, MOBILEMCP_DISABLE_TELEMETRY: "1", MOBILEMCP_LEGACY_ROBOT: "0" };
		const server = createMcpServer();
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		const setOrientation = async (device: string, orientation: string) => {
			const result: any = await client.callTool({ name: "mobile_set_orientation", arguments: { device, orientation } });
			expect(!!result.isError).toBe(fail);
			return result.content[0].text;
		};

		const landscape = await setOrientation("android", "landscape");
		expect(landscape).toContain("Requested landscape orientation");
		expect(landscape).toContain("Apps can override the rotation lock");
		expect(landscape).toContain("Auto-rotate stays off after disconnecting");
		expect(await setOrientation("android", "portrait")).toContain("Quick Settings");
		expect(await setOrientation("ios", "portrait")).toBe("Changed device orientation to portrait");
		fail = true;
		const failure = await setOrientation("android", "landscape");
		expect(failure).toContain("failed to set orientation");
		expect(failure).toContain("Auto-rotate may be off");
		expect(await setOrientation("ios", "portrait")).toBe("Error: failed to set orientation");

		const { tools } = await client.listTools();
		expect(tools.find(tool => tool.name === "mobile_set_orientation")?.description).toContain("does not restore");
	} finally {
		process.env = env;
		Mobilecli.prototype.executeCommand = execute;
		await client.close();
	}
});
