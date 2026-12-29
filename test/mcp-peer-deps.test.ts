import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

interface PackageManifest {
	version: string;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
}

const parseSemver = (raw: string): [number, number, number] => {
	const cleaned = raw.replace(/^[~^]/, "");
	const match = /^(\d+)\.(\d+)\.(\d+)/.exec(cleaned);
	if (!match) {
		throw new Error(`Unsupported semver string: ${raw}`);
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const satisfiesCaret = (version: string, range: string): boolean => {
	const [vMaj, vMin, vPat] = parseSemver(version);
	const [rMaj, rMin, rPat] = parseSemver(range);
	if (!range.startsWith("^")) {
		return vMaj === rMaj && vMin === rMin && vPat === rPat;
	}
	if (vMaj !== rMaj) {
		return false;
	}
	if (vMin !== rMin) {
		return vMin > rMin;
	}
	return vPat >= rPat;
};

test.describe("MCP package peer dependencies", () => {
	test("runtime @modelcontextprotocol/* dependencies align with @modelcontextprotocol/server", () => {
		const repoRoot = path.resolve(__dirname, "..");
		const rootPkg = JSON.parse(
			fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")
		) as PackageManifest;
		const deps = rootPkg.dependencies ?? {};
		const serverSpec = deps["@modelcontextprotocol/server"];

		expect(serverSpec).toBeTruthy();

		const serverPkg = JSON.parse(
			fs.readFileSync(
				path.join(repoRoot, "node_modules", "@modelcontextprotocol", "server", "package.json"),
				"utf8"
			)
		) as PackageManifest;

		const mcpSiblings = Object.entries(deps).filter(
			([name]) => name.startsWith("@modelcontextprotocol/") && name !== "@modelcontextprotocol/server"
		);
		expect(mcpSiblings.length).toBeGreaterThan(0);

		const hasCaretSibling = mcpSiblings.some(([, spec]) => spec.startsWith("^"));
		if (hasCaretSibling) {
			// Pinning @modelcontextprotocol/server to an exact version while a sibling uses `^`
			// causes npm global installs to resolve a newer sibling whose peerDependency exceeds the pin.
			expect(serverSpec.startsWith("^")).toBe(true);
		}

		for (const [name] of mcpSiblings) {
			const pkgPath = path.join(repoRoot, "node_modules", ...name.split("/"), "package.json");
			const siblingPkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as PackageManifest;
			const peerRange = siblingPkg.peerDependencies?.["@modelcontextprotocol/server"];
			if (peerRange) {
				expect(
					satisfiesCaret(serverPkg.version, peerRange),
					`${name}@${siblingPkg.version} expects @modelcontextprotocol/server ${peerRange}, found ${serverPkg.version}`
				).toBe(true);
				expect(
					satisfiesCaret(parseSemver(serverSpec).join("."), peerRange),
					`package.json @modelcontextprotocol/server (${serverSpec}) does not satisfy ${name} peer ${peerRange}`
				).toBe(true);
			}
		}
	});
});
