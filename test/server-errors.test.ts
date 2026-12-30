import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createMcpServer } from "../src/server";

const createConnectedClient = async () => {
	process.env.MOBILEMCP_DISABLE_TELEMETRY = "1";
	const server = createMcpServer();
	const client = new Client({ name: "errors-test", version: "1.0.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	await client.connect(clientTransport);
	return client;
};

// a batch step naming an unknown tool makes the batch tool throw an ActionableError, no device needed
const callToolThatThrowsActionableError = async (client: Client): Promise<any> => {
	return client.callTool({
		name: "mobile_batch_commands",
		arguments: { device: "nope", steps: [{ name: "mobile_does_not_exist", arguments: {} }] },
	});
};

// regression test for #489: a failed tool call must not look like a success to the client
test("reports an ActionableError as a tool error", async () => {
	const client = await createConnectedClient();
	const result = await callToolThatThrowsActionableError(client);

	expect(result.isError).toBe(true);
	expect(result.content[0].text).toBe("Unknown tool in step 1: mobile_does_not_exist. Please fix the issue and try again.");
});

test("validates the recording time limit before starting mobilecli", async () => {
	const client = await createConnectedClient();
	// A bad extension stops valid limits at the first check in the handler, before any device lookup.
	const start = async (timeLimit: unknown) => {
		const result: any = await client.callTool({
			name: "mobile_start_screen_recording",
			arguments: { device: "nope", output: "clip.txt", timeLimit },
		});
		expect(result.isError).toBe(true);
		return result.content[0].text;
	};

	try {
		for (const limit of [-1, 1.5, 4294967296, "-1", "1e-400", "-1e-400", "4294967295.0000001", "0x0", "", null, false, []]) {
			expect(await start(limit)).toContain("timeLimit");
		}
		for (const limit of [undefined, 0, "0", "3", " 003 ", 4294967295]) {
			expect(await start(limit)).toContain(".mp4");
		}
	} finally {
		await client.close();
	}
});
