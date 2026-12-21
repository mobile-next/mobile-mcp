import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { MobileDevice } from "../src/mobile-device";
import { Mobilecli } from "../src/mobilecli";
import { createMcpServer } from "../src/server";

test("log filters use a total deadline and unfiltered calls keep the idle timeout", async ({}, testInfo) => {
	const device = "emulator-5554";
	const execute = Mobilecli.prototype.executeCommand;
	const getLogs = MobileDevice.prototype.getLogs;
	const calls: Parameters<MobileDevice["getLogs"]>[] = [];
	const env = process.env;
	const client = new Client({ name: "logs-test", version: "1.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	try {
		process.env = { ...env, MOBILEMCP_DISABLE_TELEMETRY: "1", MOBILEMCP_LEGACY_ROBOT: "0" };
		Mobilecli.prototype.executeCommand = args => args[0] === "--version" ? "mobilecli version 1.0.29"
			: JSON.stringify({ status: "ok", data: { devices: [{ id: device, platform: "android", type: "emulator" }] } });
		MobileDevice.prototype.getLogs = async (...args) => {
			calls.push(args);
			return "";
		};
		await createMcpServer().connect(serverTransport);
		await client.connect(clientTransport);
		const logs = (args: Record<string, unknown>) => client.callTool({
			name: "mobile_get_device_logs", arguments: { device, limit: 8, ...args }
		});
		const filter = ["tag=ActivityManager"];
		expect((await logs({ filter })).content[0]).toMatchObject({ text: "No matching log entries received" });
		expect((await logs({})).content[0]).toMatchObject({ text: "No log entries received" });
		const saveTo = testInfo.outputPath("empty.jsonl");
		const saved = await logs({ filter, timeoutSeconds: 5, saveTo });
		expect(saved.content[0]).toMatchObject({ text: `Saved 0 log entries to: ${saveTo}` });
		expect(readFileSync(saveTo, "utf8")).toBe("");
		await logs({ timeoutSeconds: 2 });
		for (const timeoutSeconds of [0, 0.5, 2147484]) {
			expect((await logs({ filter, timeoutSeconds })).isError).toBe(true);
		}
		expect(calls).toEqual([
			[8, filter, 20000, "total"],
			[8, [], 30000, "idle"],
			[8, filter, 5000, "total"],
			[8, [], 2000, "total"],
		]);
	} finally {
		MobileDevice.prototype.getLogs = getLogs;
		Mobilecli.prototype.executeCommand = execute;
		process.env = env;
		await client.close();
	}
});
