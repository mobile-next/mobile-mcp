import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installIntoDetectedClients } from "../src/cli";
import { ServerIdentity, mobileMcpIdentity } from "../src/server";

type InstalledServer = { command: string; args: string[] };
type CursorConfig = { mcpServers: Record<string, InstalledServer> };

const wrapperIdentity: ServerIdentity = {
	serverName: "wrapper",
	packageName: "@example/wrapper-mcp",
	displayName: "Wrapper MCP",
};

// add-mcp finds clients under the home directory, so the test gets its own,
// holding only Cursor. It must be in place before add-mcp is first imported.
const createHomeWithCursorInstalled = (): string => {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-mcp-install-"));
	fs.mkdirSync(path.join(home, ".cursor"));
	return home;
};

const whileHomeIs = async (home: string, run: () => Promise<void>): Promise<void> => {
	const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
	process.env.HOME = home;
	process.env.USERPROFILE = home;
	try {
		await run();
	} finally {
		// assigning undefined would store the string "undefined"
		for (const [name, value] of Object.entries(realHome)) {
			if (value === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = value;
			}
		}
	}
};

const serversInstalledIntoCursor = (home: string): Record<string, InstalledServer> => {
	const config: CursorConfig = JSON.parse(fs.readFileSync(path.join(home, ".cursor", "mcp.json"), "utf8"));
	return config.mcpServers;
};

test("install writes each server under the name and package of its identity", async () => {
	const home = createHomeWithCursorInstalled();

	try {
		await whileHomeIs(home, async () => {
			await installIntoDetectedClients(mobileMcpIdentity, { yes: true });
			await installIntoDetectedClients(wrapperIdentity, { yes: true });
		});

		expect(serversInstalledIntoCursor(home)).toEqual({
			"mobile-mcp": { command: "npx", args: ["-y", "@mobilenext/mobile-mcp@latest"] },
			"wrapper": { command: "npx", args: ["-y", "@example/wrapper-mcp@latest"] },
		});
	} finally {
		fs.rmSync(home, { recursive: true, force: true });
	}
});
