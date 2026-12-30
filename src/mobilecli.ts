import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, sep, toNamespacedPath } from "node:path";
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

const TIMEOUT = 30000;
const MAX_BUFFER_SIZE = 1024 * 1024 * 8;
const DEFAULT_ALLOCATE_TIMEOUT_SECONDS = 900; // matches mobilecli's own "remote allocate --wait" default

export class Mobilecli {
	private path: string | null = null;

	constructor() { }

	private getPath(): string {
		this.path ??= Mobilecli.getMobilecliPath();
		// Leave bare commands on PATH. For relative paths, the working directory
		// and unnormalized components like ".\" count towards MAX_PATH on Windows.
		if (process.platform === "win32" && /[\\/]/.test(this.path)) {
			const length = isAbsolute(this.path) ? this.path.length : process.cwd().length + 1 + this.path.length;
			if (length >= 260) {
				return toNamespacedPath(this.path);
			}
		}
		return this.path;
	}

	public executeCommand(args: string[], timeoutMs?: number): string {
		const path = this.getPath();
		const options: { encoding: "utf8"; maxBuffer: number; timeout?: number } = { encoding: "utf8", maxBuffer: MAX_BUFFER_SIZE };
		if (timeoutMs !== undefined) {
			options.timeout = timeoutMs;
		}

		return execFileSync(path, args, options).toString().trim();
	}

	public spawnCommand(args: string[], captureOutput = false): ChildProcess {
		const binaryPath = this.getPath();
		return spawn(binaryPath, args, {
			stdio: ["ignore", captureOutput ? "pipe" : "ignore", captureOutput ? "pipe" : "ignore"],
		});
	}

	public executeCommandBuffer(args: string[]): Buffer {
		const path = this.getPath();
		return execFileSync(path, args, {
			encoding: "buffer",
			maxBuffer: MAX_BUFFER_SIZE,
			timeout: TIMEOUT,
		}) as Buffer;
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
			: undefined;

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
		// mobilecli would parse an id such as "--help" as an option
		if (id.startsWith("-")) {
			throw new ActionableError(`Invalid crash report id: "${id}"`);
		}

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
		this.executeCommand(["agent", "install", "--device", deviceId]);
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
