import { test, expect } from "@playwright/test";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";

const TOKEN = "s3cret";

const findFreePort = (): Promise<number> => new Promise((resolve, reject) => {
	const probe = createServer();
	probe.on("error", reject);
	probe.listen(0, "127.0.0.1", () => {
		const { port } = probe.address() as AddressInfo;
		probe.close(() => resolve(port));
	});
});

test.describe("MOBILEMCP_AUTH", () => {

	let url: string;

	const statusFor = async (authorization?: string): Promise<number> => {
		const response = await fetch(url, { headers: authorization === undefined ? {} : { authorization } });
		return response.status;
	};

	// src/index.ts starts the server when it is imported, with the arguments and
	// environment of this process. It stops when the test worker exits.
	test.beforeAll(async () => {
		const port = await findFreePort();
		url = `http://127.0.0.1:${port}/mcp`;

		const previousArgv = process.argv;
		const previousAuth = process.env.MOBILEMCP_AUTH;
		process.argv = [process.argv[0], "index.js", "--listen", `127.0.0.1:${port}`];
		process.env.MOBILEMCP_AUTH = TOKEN;
		try {
			// a dynamic import() would skip the typescript loader on Node.js 22
			require("../src/index");
			await expect.poll(() => statusFor().catch(() => 0)).toBeGreaterThan(0);
		} finally {
			process.argv = previousArgv;
			if (previousAuth === undefined) {
				delete process.env.MOBILEMCP_AUTH;
			} else {
				process.env.MOBILEMCP_AUTH = previousAuth;
			}
		}
	});

	test("should reject a request without an authorization header", async () => {
		expect(await statusFor()).toBe(401);
	});

	test("should reject a wrong or malformed token", async () => {
		const headers = ["", TOKEN, "Bearer", "Bearer wrong", "Bearer s3cres", `Bearer ${TOKEN}2`, `bearer ${TOKEN}`];
		for (const header of headers) {
			expect(await statusFor(header), `authorization: "${header}"`).toBe(401);
		}
	});

	// GET /mcp is answered with 405 by the route itself, so the request got past auth
	test("should accept the matching token", async () => {
		expect(await statusFor(`Bearer ${TOKEN}`)).toBe(405);
	});
});
