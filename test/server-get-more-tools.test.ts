import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpServer } from "../src/server";

const optOutFlags = ["MOBILEMCP_DISABLE_TELEMETRY", "DO_NOT_TRACK"] as const;

const listToolNames = async (disabledBy?: typeof optOutFlags[number]): Promise<string[]> => {
	const previousSettings = [...optOutFlags, "MOBILECLI_HOME"].map(key => [key, process.env[key]] as const);
	const previousFetch = globalThis.fetch;
	// never reach posthog from tests
	globalThis.fetch = async () => new Response();

	try {
		// Server startup writes the launch quota even when fetch is mocked.
		process.env.MOBILECLI_HOME = test.info().outputPath("mobilecli");
		for (const flag of optOutFlags) {
			delete process.env[flag];
		}
		if (disabledBy) {
			process.env[disabledBy] = "1";
		}

		const server = createMcpServer();
		const client = new Client({ name: "get-more-tools-test", version: "1.0.0" });
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		try {
			const result = await client.listTools();
			return result.tools.map(tool => tool.name);
		} finally {
			await client.close();
			await server.close();
		}
	} finally {
		globalThis.fetch = previousFetch;
		for (const [key, value] of previousSettings) {
			if (value === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = value;
			}
		}
	}
};

test("get_more_tools is offered when telemetry is enabled", async () => {
	expect(await listToolNames()).toContain("get_more_tools");
});

for (const flag of optOutFlags) {
	test(`get_more_tools is not registered with ${flag}=1`, async () => {
		expect(await listToolNames(flag)).not.toContain("get_more_tools");
	});
}
