import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import http from "node:http";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { formatListenHost, parseListenAddress } from "../src/listen";

const CLI = path.resolve(__dirname, "../lib/index.js");

const findFreeIpv6Port = (): Promise<number> => new Promise((resolve, reject) => {
	const probe = createServer();
	probe.on("error", reject);
	probe.listen(0, "::1", () => {
		const { port } = probe.address() as AddressInfo;
		probe.close(() => resolve(port));
	});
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

	test("strips brackets on [::1]:port so localhost Host validation stays active", async () => {
		const port = await findFreeIpv6Port();
		const child = spawn(process.execPath, [CLI, "--listen", `[::1]:${port}`], {
			stdio: ["ignore", "pipe", "pipe"],
			env: { ...process.env, MOBILEMCP_AUTH: "" },
		});

		let stderr = "";
		child.stderr.on("data", chunk => {
			stderr += String(chunk);
		});

		try {
			await expect.poll(() => stderr.includes(`http://[::1]:${port}/mcp`), { timeout: 5000 }).toBe(true);

			const status = await new Promise<number>((resolve, reject) => {
				const req = http.request({
					host: "::1",
					port,
					path: "/mcp",
					method: "GET",
					headers: { Host: "evil.example" },
				}, res => {
					res.resume();
					resolve(res.statusCode ?? 0);
				});
				req.on("error", reject);
				req.end();
			});
			expect(status).toBe(403);
		} finally {
			child.kill();
		}
	});

	test("rejects malformed port suffixes such as 8080abc on the CLI", async () => {
		const child = spawn(process.execPath, [CLI, "--listen", "127.0.0.1:8080abc"], {
			stdio: "ignore",
		});
		const exitCode = await new Promise<number | null>(resolve => {
			const timer = setTimeout(() => {
				child.kill();
				resolve(null);
			}, 3000);
			child.on("close", code => {
				clearTimeout(timer);
				resolve(code);
			});
		});
		expect(exitCode).toBe(1);
	});
});
