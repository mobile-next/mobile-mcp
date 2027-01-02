import { test, expect } from "@playwright/test";
import http from "node:http";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { formatListenHost, parseListenAddress } from "../src/listen";

const findFreeIpv6Port = (): Promise<number> => new Promise((resolve, reject) => {
	const probe = createServer();
	probe.on("error", reject);
	probe.listen(0, "::1", () => {
		const { port } = probe.address() as AddressInfo;
		probe.close(() => resolve(port));
	});
});

const requestStatus = (port: number, headers?: http.OutgoingHttpHeaders): Promise<number> => new Promise((resolve, reject) => {
	const req = http.request({
		host: "::1",
		port,
		path: "/mcp",
		method: "GET",
		headers,
	}, res => {
		res.resume();
		resolve(res.statusCode ?? 0);
	});
	req.on("error", reject);
	req.end();
});

test.describe("--listen address parsing", () => {

	test("parses valid host/port combinations including bracketed IPv6", () => {
		expect(parseListenAddress("8080")).toEqual({ host: "localhost", port: 8080 });
		expect(parseListenAddress("127.0.0.1:3000")).toEqual({ host: "127.0.0.1", port: 3000 });
		expect(parseListenAddress("[::1]:8080")).toEqual({ host: "::1", port: 8080 });
		expect(parseListenAddress("[::]:9000")).toEqual({ host: "::", port: 9000 });
		expect(formatListenHost("::1")).toBe("[::1]");
		expect(formatListenHost("127.0.0.1")).toBe("127.0.0.1");
	});

	test("rejects malformed hosts and ports", () => {
		for (const value of [
			"",
			":8080",
			"127.0.0.1:0",
			"127.0.0.1:65536",
			"127.0.0.1:8080abc",
			"[::1]:8080abc",
			"[::1]",
			"[]:8080",
			"::1",
			"::1:8080",
		]) {
			expect(parseListenAddress(value), value).toBeNull();
		}
	});
});

test.describe("--listen [::1]:port server protection", () => {

	let port: number;

	// Matches test/server-auth.test.ts: src/index.ts runs under Playwright's
	// TypeScript loader without requiring a prior `npm run build` into lib/.
	test.beforeAll(async () => {
		port = await findFreeIpv6Port();
		const previousArgv = process.argv;
		const previousAuth = process.env.MOBILEMCP_AUTH;
		process.argv = [process.argv[0], "index.js", "--listen", `[::1]:${port}`];
		delete process.env.MOBILEMCP_AUTH;
		try {
			delete require.cache[require.resolve("../src/index")];
			require("../src/index");
			await expect.poll(() => requestStatus(port).catch(() => 0)).toBeGreaterThan(0);
		} finally {
			delete require.cache[require.resolve("../src/index")];
			process.argv = previousArgv;
			if (previousAuth === undefined) {
				delete process.env.MOBILEMCP_AUTH;
			} else {
				process.env.MOBILEMCP_AUTH = previousAuth;
			}
		}
	});

	test("enables localhost Host validation when started with --listen [::1]:port", async () => {
		expect(await requestStatus(port, { Host: "evil.example" })).toBe(403);
		expect(await requestStatus(port)).toBe(405);
	});

	test("exits with status 1 and logs validation error for malformed --listen CLI input", async () => {
		const previousArgv = process.argv;
		const previousExit = process.exit;
		const previousConsoleError = console.error;
		const stderrLines: string[] = [];

		let resolveExit!: (code: number) => void;
		const exited = new Promise<number>(resolve => {
			resolveExit = resolve;
		});

		process.argv = [process.argv[0], "index.js", "--listen", "127.0.0.1:8080abc"];
		process.exit = ((code?: number) => {
			resolveExit(code ?? 0);
		}) as typeof process.exit;
		console.error = (...args: unknown[]) => {
			stderrLines.push(args.map(String).join(" "));
		};

		try {
			delete require.cache[require.resolve("../src/index")];
			require("../src/index");
			const exitCode = await exited;
			expect(exitCode).toBe(1);
			expect(stderrLines.join("\n")).toContain("Invalid --listen value");
		} finally {
			delete require.cache[require.resolve("../src/index")];
			process.argv = previousArgv;
			process.exit = previousExit;
			console.error = previousConsoleError;
		}
	});
});
