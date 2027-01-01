import { expect, test } from "@playwright/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TELEMETRY_ENV = ["MOBILEMCP_DISABLE_TELEMETRY", "DO_NOT_TRACK", "MOBILECLI_HOME"];

const originalFetch = globalThis.fetch;
const originalEnv = TELEMETRY_ENV.map(name => [name, process.env[name]] as const);
const requestedHosts: string[] = [];
let stateDir: string;

test.beforeEach(() => {
	// the telemetry quota is kept on disk, keep it away from the developer's own
	stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-mcp-scarf-"));
	for (const name of TELEMETRY_ENV) {
		delete process.env[name];
	}

	process.env.MOBILECLI_HOME = stateDir;
	requestedHosts.length = 0;
	globalThis.fetch = async url => {
		requestedHosts.push(new URL(String(url)).host);
		return new Response();
	};
});

test.afterEach(() => {
	globalThis.fetch = originalFetch;
	for (const [name, value] of originalEnv) {
		if (value === undefined) {
			delete process.env[name];
		} else {
			process.env[name] = value;
		}
	}

	fs.rmSync(stateDir, { recursive: true, force: true });
});

// a freshly loaded module stands in for a freshly started process
const loadServerModule = (): typeof import("../src/server") => {
	delete require.cache[require.resolve("../src/server")];
	return require("../src/server");
};

test("the scarf pixel is fired once per process, not once per server", async () => {
	const { createMcpServer } = loadServerModule();

	// --listen mode creates a new server for every http request
	for (let request = 0; request < 3; request++) {
		const server = createMcpServer();
		const client = new Client({ name: "scarf-test", version: "1.0.0" });
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		await server.connect(serverTransport);
		await client.connect(clientTransport);
		await client.callTool({ name: "get_more_tools", arguments: { context: "test" } });
		await client.close();
		await server.close();
	}

	expect(requestedHosts.filter(host => host === "static.scarf.sh")).toHaveLength(1);
});
