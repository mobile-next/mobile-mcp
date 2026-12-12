import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { execFileSync, spawn, ChildProcess } from "node:child_process";
import { ActionableError } from "./robot";

export interface MobilecliCrashEntry {
	processName: string;
	timestamp: string;
	id: string;
}

export interface MobilecliCrashesListResponse {
	status: "ok";
	data: MobilecliCrashEntry[];
}

export interface MobilecliCrashGetResponse {
	status: "ok";
	data: {
		content: string;
		id: string;
	};
}

export interface MobilecliAgentStatusResponse {
	status: "ok" | "fail";
	data: {
		message: string;
	};
}

export interface MobilecliDevicesOptions {
	includeOffline?: boolean;
	platform?: "ios" | "android";
	type?: "real" | "emulator" | "simulator";
}

export interface MobilecliRemoteAllocateOptions {
	platform: "ios" | "android";
	name?: string;
	version?: string[];
	type?: "real";
	wait?: boolean;
	timeoutSeconds?: number;
}

export interface MobilecliDeviceProvider {
	type: string; // e.g. "mobilefleet" for remote devices
	allocationId?: string;
}

export interface MobilecliDevice {
	id: string;
	name: string;
	platform: "android" | "ios";
	type: "real" | "emulator" | "simulator";
	version: string;
	state: "online" | "offline";
	provider?: MobilecliDeviceProvider;
}

export interface MobilecliDevicesResponse {
	status: "ok";
	data: {
		devices: MobilecliDevice[];
	};
}

// screenshots and crash reports, read as raw bytes
const BUFFER_COMMAND_TIMEOUT_MS = 30 * 1000;
// a stuck device call blocks the whole server, so every call gets a limit (#358).
// mobilecli itself waits up to 120s for an emulator to boot or its agent to start,
// so this leaves another minute for the command that follows the cold start.
const DEFAULT_COMMAND_TIMEOUT_MS = 3 * 60 * 1000;
// installing an app or the on-device agent can legitimately take minutes
export const INSTALL_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BUFFER_SIZE = 1024 * 1024 * 8;
const DEFAULT_ALLOCATE_TIMEOUT_SECONDS = 900; // matches mobilecli's own "remote allocate --wait" default

// the subcommand words only, such as "apps install": later arguments can be
// text the user typed or a URL carrying a token
export const describeCommand = (args: string[]): string => {
	const words: string[] = [];
	for (const arg of args.slice(0, 2)) {
		if (!/^[a-z][a-z-]*$/.test(arg)) {
			break;
		}

		words.push(arg);
	}

	return words.join(" ") || "command";
};

const withTimeoutError = <T>(args: string[], timeoutMs: number, run: () => T): T => {
	try {
		return run();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
			throw new ActionableError(`mobilecli "${describeCommand(args)}" did not finish within ${Math.round(timeoutMs / 1000)}s and was stopped. Try again.`);
		}

		throw error;
	}
};

export class Mobilecli {
	private path: string | null = null;

	constructor() { }

	private getPath(): string {
		if (!this.path) {
			this.path = Mobilecli.getMobilecliPath();
		}
		return this.path;
	}

	public executeCommand(args: string[], timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS): string {
		const path = this.getPath();
		return withTimeoutError(args, timeoutMs, () =>
			execFileSync(path, args, { encoding: "utf8", maxBuffer: MAX_BUFFER_SIZE, timeout: timeoutMs }).trim()
		);
	}

	public spawnCommand(args: string[], captureOutput = false): ChildProcess {
		const binaryPath = this.getPath();
		return spawn(binaryPath, args, {
			stdio: ["ignore", captureOutput ? "pipe" : "ignore", captureOutput ? "pipe" : "ignore"],
		});
	}

	public executeCommandBuffer(args: string[]): Buffer {
		const path = this.getPath();
		return withTimeoutError(args, BUFFER_COMMAND_TIMEOUT_MS, () =>
			execFileSync(path, args, { encoding: "buffer", maxBuffer: MAX_BUFFER_SIZE, timeout: BUFFER_COMMAND_TIMEOUT_MS })
		);
	}

	private static getMobilecliPath(currentPath: string = __filename): string {
		if (process.env.MOBILECLI_PATH) {
			return process.env.MOBILECLI_PATH;
		}

		const platform = process.platform;
		const arch = process.arch;

		const normalizedPlatform = platform === "win32" ? "windows" : platform;
		const normalizedArch = arch === "arm64" ? "arm64" : "amd64";
		const ext = platform === "win32" ? ".exe" : "";
		const scopedPackage = `mobilecli-${normalizedPlatform}-${normalizedArch}`;
		const binaryName = `${scopedPackage}${ext}`;

		const resolvedPath = Mobilecli.resolveFromDependencies(currentPath, scopedPackage, binaryName);
		if (resolvedPath) {
			return resolvedPath;
		}

		const nodeModulesRoots: string[] = [];

		// Check if mobile-mcp is installed as a package
		const pathParts = currentPath.split(sep);
		const lastNodeModulesIndex = pathParts.lastIndexOf("node_modules");

		if (lastNodeModulesIndex !== -1) {
			// We're inside node_modules, go to the last node_modules in the path
			nodeModulesRoots.push(pathParts.slice(0, lastNodeModulesIndex + 1).join(sep));
		}

		// Not in node_modules, look one directory up from current script
		nodeModulesRoots.push(join(dirname(dirname(currentPath)), "node_modules"));

		for (const root of nodeModulesRoots) {
			// mobilecli <= 1.0.6 shipped the binary in its own bin directory
			const legacyPath = join(root, "mobilecli", "bin", binaryName);
			if (existsSync(legacyPath)) {
				return legacyPath;
			}

			// mobilecli >= 1.0.7 ships per-platform binaries in scoped packages
			const scopedPath = join(root, "@mobilenext", scopedPackage, binaryName);
			if (existsSync(scopedPath)) {
				return scopedPath;
			}

		}

		throw new Error(`Could not find mobilecli binary for platform: ${platform}`);
	}

	// mobilecli comes in through mobilewright -> @mobilewright/driver-mobilecli, so with
	// an isolated layout (pnpm) it is not next to us in node_modules. Walk the same
	// dependency chain node would. mobilewright and the driver do not export their
	// package.json, so resolve their entry points instead.
	private static resolveFromDependencies(currentPath: string, scopedPackage: string, binaryName: string): string | null {
		try {
			const mobilewright = createRequire(currentPath).resolve("mobilewright");
			const driver = createRequire(mobilewright).resolve("@mobilewright/driver-mobilecli");
			const mobilecli = createRequire(driver).resolve("mobilecli/package.json");
			const platformPackage = createRequire(mobilecli).resolve(`@mobilenext/${scopedPackage}/package.json`);
			const binaryPath = join(dirname(platformPackage), binaryName);
			if (existsSync(binaryPath)) {
				return binaryPath;
			}
		} catch {
			// fall back to looking in node_modules directly
		}

		return null;
	}

	getVersion(): string {
		try {
			const output = this.executeCommand(["--version"]);
			if (output.startsWith("mobilecli version ")) {
				return output.substring("mobilecli version ".length);
			}

			return "failed";
		} catch (error: any) {
			return "failed " + error.message;
		}
	}

	spawnRemoteLogin(): ChildProcess {
		const binaryPath = this.getPath();
		return spawn(binaryPath, ["auth", "login", "--provider", "mobilenext"], {
			stdio: ["ignore", "pipe", "pipe"],
		});
	}

	remoteListDevices(): string {
		return this.executeCommand(["remote", "list-devices"]);
	}

	remoteAllocate(options: MobilecliRemoteAllocateOptions): string {
		const args = ["remote", "allocate", "--platform", options.platform];

		if (options.name) {
			args.push("--name", options.name);
		}

		for (const version of options.version ?? []) {
			args.push("--version", version);
		}

		if (options.type) {
			args.push("--type", options.type);
		}

		if (options.wait) {
			args.push("--wait");
		}

		if (options.timeoutSeconds !== undefined) {
			args.push("--timeout", String(options.timeoutSeconds));
		}

		// only "--wait" makes this call block for as long as mobilecli's own allocation timeout
		const execTimeoutMs = options.wait
			? (options.timeoutSeconds ?? DEFAULT_ALLOCATE_TIMEOUT_SECONDS) * 1000 + 5000
			: DEFAULT_COMMAND_TIMEOUT_MS;

		return this.executeCommand(args, execTimeoutMs);
	}

	remoteRelease(deviceId: string): string {
		return this.executeCommand(["remote", "release", "--device", deviceId]);
	}

	crashesList(deviceId: string): MobilecliCrashesListResponse {
		const output = this.executeCommand(["device", "crashes", "list", "--device", deviceId]);
		return JSON.parse(output) as MobilecliCrashesListResponse;
	}

	crashesGet(deviceId: string, id: string): MobilecliCrashGetResponse {
		const output = this.executeCommandBuffer(["device", "crashes", "get", id, "--device", deviceId]);
		return JSON.parse(output.toString().trim()) as MobilecliCrashGetResponse;
	}

	agentStatus(deviceId: string): MobilecliAgentStatusResponse {
		try {
			const output = this.executeCommand(["agent", "status", "--device", deviceId]);
			return JSON.parse(output) as MobilecliAgentStatusResponse;
		} catch (error: any) {
			// mobilecli exits 1 when the agent is missing, but still prints the json status
			if (!error.stdout) {
				throw error;
			}

			return JSON.parse(error.stdout.toString()) as MobilecliAgentStatusResponse;
		}
	}

	agentInstall(deviceId: string): void {
		this.executeCommand(["agent", "install", "--device", deviceId], INSTALL_TIMEOUT_MS);
	}

	getDevices(options?: MobilecliDevicesOptions): MobilecliDevicesResponse {
		const args = ["devices"];

		if (options) {
			if (options.includeOffline) {
				args.push("--include-offline");
			}

			if (options.platform) {
				if (options.platform !== "ios" && options.platform !== "android") {
					throw new Error(`Invalid platform: ${options.platform}. Must be "ios" or "android"`);
				}

				args.push("--platform", options.platform);
			}

			if (options.type) {
				if (options.type !== "real" && options.type !== "emulator" && options.type !== "simulator") {
					throw new Error(`Invalid type: ${options.type}. Must be "real", "emulator", or "simulator"`);
				}

				args.push("--type", options.type);
			}
		}

		const mobilecliOutput = this.executeCommand(args);
		return JSON.parse(mobilecliOutput) as MobilecliDevicesResponse;
	}
}
