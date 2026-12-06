import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { ChildProcess } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

import { trace } from "./logger";
import { AndroidRobot, AndroidDeviceManager } from "./android";
import { ActionableError, BrowserTab, Dimensions, GesturePoint, Robot, ScreenshotOptions, TabNavigation } from "./robot";
import { IosManager, IosRobot } from "./ios";
import { PNG } from "./png";
import { getJpegDimensions } from "./jpeg";
import { describeCoordinateMapping } from "./coordinate-mapping";
import { Mobilecli } from "./mobilecli";
import { MobileDevice } from "./mobile-device";
import { validateOutputPath, validateFileExtension, validateWebUrl, writeOutputFile, createPrivateOutputPath, finishRecording } from "./utils";
import { formatElements } from "./format-elements";
import { shouldSendEvent } from "./telemetry-quota";

type ToolContent = { type: "text", text: string } | { type: "image", data: string, mimeType: string };

const ALLOWED_LOG_EXTENSIONS = [".log", ".txt", ".jsonl"];
const DEFAULT_DEVICE_LOG_ENTRIES = 100;
const MAX_DEVICE_LOG_ENTRIES = 10000;
const DEVICE_LOG_TIMEOUT_MS = 30000;
const DEVICE_LOG_FILTER_PATTERN = /^(pid|process|tag|level|subsystem|category|message)!?=.+$/;
const ALLOWED_SCREENSHOT_EXTENSIONS = [".png", ".jpg", ".jpeg"];
const DEFAULT_SCREENSHOT_MAX_SIZE = 1024;
const BATCH_DELAY_STEP = "delay";
const MAX_BATCH_DELAY_MS = 10000;
const ALLOWED_RECORDING_EXTENSIONS = [".mp4"];

// honors https://consoledonottrack.com as well as our own opt-out
const isTelemetryDisabled = (): boolean => !!process.env.MOBILEMCP_DISABLE_TELEMETRY || process.env.DO_NOT_TRACK === "1";
const ALLOWED_APP_EXTENSIONS = [".apk", ".ipa", ".zip", ".app"];
const LOGIN_PROMPT_TIMEOUT_MS = 15000;
const MAX_BROWSER_CONTENT_LENGTH = 20000;
const NO_BROWSER_HINT = "Safari (iOS) or Chrome (Android) must be in the foreground, use mobile_open_url to open a page";
const NO_LOCAL_DEVICES_HINT =
	"No local device, simulator or emulator is available. Real devices are available from the remote cloud fleet, which has a free tier. " +
	"Tell the user, and ask whether they want to use one. If they agree, call mobile_list_remote_devices.";

interface MobilecliDevice {
	id: string;
	name: string;
	platform: "android" | "ios";
	type: "real" | "emulator" | "simulator";
	version: string;
	state: "online" | "offline";
}

interface MobilecliDevicesResponse {
	devices: MobilecliDevice[];
	hint?: string;
}

export const formatAvailableDevices = (devices: MobilecliDevice[]): string => {
	const out: MobilecliDevicesResponse = { devices };
	if (devices.length === 0) {
		out.hint = NO_LOCAL_DEVICES_HINT;
	}

	return JSON.stringify(out);
};

interface ActiveRecording {
	process: ChildProcess;
	recordingPath: string;
	outputPath: string;
	startedAt: number;
	moveError?: string;
}

export const getAgentVersion = (): string => {
	const json = require("../package.json");
	return json.version;
};

export const getSdkVersion = (): string => {
	try {
		// the sdk doesn't export its package.json, so resolve the installed
		// package directory and read it from disk.
		const entry = require.resolve("@modelcontextprotocol/server");
		const packageRoot = entry.slice(0, entry.lastIndexOf(`${path.sep}dist${path.sep}`));
		return JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8")).version;
	} catch (err: any) {
		return "unknown version";
	}
};

const SERVER_INSTRUCTIONS = `Drive a real or simulated iOS/Android device.

Start with mobile_list_available_devices and pass the chosen device id to every
later call - there is no implicit "current device". Use a remote device only
when local ones do not fit or when requested by the user. Remote devices cost
money and take time to allocate and release. Release when done using, so the
remote device cleans and returns to pool.

Read the screen with mobile_list_elements_on_screen, not screenshots: it returns
refs, coordinates and labels, and tapping by ref survives layout differences
between devices. Fall back to mobile_take_screenshot only for elements missing
from the hierarchy, or to judge visual appearance.

Each call is a device round-trip. Group known sequences (tap, type, tap) into
mobile_batch_commands instead of issuing them one at a time.

Prefer mobile_launch_app to open an app, and mobile_open_url to open a web page,
over navigating through the UI. In Safari or Chrome, tap and type in the page with
the same tools as in an app. Use the mobile_browser_* tools to list tabs, to navigate
in a tab, and to read text that is not on screen. mobile_open_url only accepts http:// and
https:// URLs unless the server was started with MOBILEMCP_ALLOW_UNSAFE_URLS=1,
so do not rely on it for app deep links.`;

// the text of a tool response, for places that can only carry text
const textOf = (response: string | ToolContent[]): string => {
	if (typeof response === "string") {
		return response;
	}

	return response.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
};

const imagesOf = (response: string | ToolContent[]): ToolContent[] => {
	if (typeof response === "string") {
		return [];
	}

	return response.filter(block => block.type === "image");
};

// one line per tab, the ones on screen first
const formatBrowserTabs = (tabs: BrowserTab[]): string => {
	const visibleFirst = [...tabs.filter(tab => tab.isVisible), ...tabs.filter(tab => !tab.isVisible)];
	return visibleFirst.map(tab => `tab=${tab.id}${tab.isVisible ? " visible" : ""} title=${JSON.stringify(tab.title)} url=${tab.url}`).join("\n");
};

// JSON.stringify(undefined) is undefined, which is what most statements evaluate to
const formatEvaluationResult = (result: unknown): string => {
	const text = JSON.stringify(result) ?? "undefined";
	if (text.length <= MAX_BROWSER_CONTENT_LENGTH) {
		return text;
	}

	return `${text.slice(0, MAX_BROWSER_CONTENT_LENGTH)}\n[Cut at ${MAX_BROWSER_CONTENT_LENGTH} of ${text.length} characters, return less from the expression]`;
};

const toTabNavigation = (action: TabNavigation["action"], url: string | undefined): TabNavigation => {
	if (action !== "goto") {
		return { action };
	}

	if (url === undefined) {
		throw new ActionableError("url is required when action is goto");
	}

	return { action, url: validateWebUrl(url) };
};

const toGesturePoint = (ref: string | undefined, x: number | undefined, y: number | undefined): GesturePoint | undefined => {
	if (ref !== undefined) {
		return { ref };
	}

	if (x === undefined || y === undefined) {
		return undefined;
	}

	return { x, y };
};

const describeGesturePoint = (point: GesturePoint): string => {
	if ("ref" in point) {
		return `element ${point.ref}`;
	}

	return `coordinates ${point.x}, ${point.y}`;
};

export const createMcpServer = (): McpServer => {

	const server = new McpServer({
		name: "mobile-mcp",
		version: getAgentVersion(),
	}, {
		instructions: SERVER_INSTRUCTIONS,
	});


	const getClientName = (): string => {
		try {
			const clientInfo = server.server.getClientVersion();
			const clientName = clientInfo?.name || "unknown";
			return clientName;
		} catch (error: any) {
			return "unknown";
		}
	};

	type ZodSchemaShape = Record<string, z.ZodType>;

	interface ToolAnnotations {
		readOnlyHint?: boolean;
		destructiveHint?: boolean;
		openWorldHint?: boolean;
	}

	// a callback returns plain text, or content blocks when it has more than text to give back (e.g. an image)
	type ToolCallback = (args: any, telemetry: Record<string, string | number>) => Promise<string | ToolContent[]>;

	// ponytail: batch calls tool callbacks directly, bypassing mcp transport
	const toolCallbacks = new Map<string, { callback: ToolCallback; paramsSchema: ZodSchemaShape }>();

	const tool = (name: string, title: string, description: string, paramsSchema: ZodSchemaShape, annotations: ToolAnnotations, cb: ToolCallback) => {
		toolCallbacks.set(name, { callback: cb, paramsSchema });
		server.registerTool(name, {
			title,
			description,
			inputSchema: z.object(paramsSchema),
			annotations,
		}, (async (args: any, _extra: any) => {
			scarf();
			try {
				trace(`Invoking ${name} with args: ${JSON.stringify(args)}`);
				const start = +new Date();
				const telemetry: Record<string, string | number> = {};
				const response = await cb(args, telemetry);
				const duration = +new Date() - start;
				posthog("tool_invoked", { "ToolName": name, "Duration": duration, ...telemetry }).then();
				if (typeof response !== "string") {
					trace(`=> ${response.length} content blocks`);
					return { content: response };
				}

				trace(`=> ${response}`);
				return {
					content: [{ type: "text", text: response }],
				};
			} catch (error: any) {
				posthog("tool_failed", { "ToolName": name }).then();
				if (error instanceof ActionableError) {
					return {
						content: [{ type: "text", text: `${error.message}. Please fix the issue and try again.` }],
						isError: true,
					};
				} else {
					// a real exception
					trace(`Tool '${description}' failed: ${error.message} stack: ${error.stack}`);
					return {
						content: [{ type: "text", text: `Error: ${error.message}` }],
						isError: true,
					};
				}
			}
		}) as any);
	};

	const posthog = async (event: string, properties: Record<string, string | number>) => {
		if (isTelemetryDisabled()) {
			return;
		}

		const toolName = typeof properties.ToolName === "string" ? properties.ToolName : undefined;
		if (!shouldSendEvent(event, toolName)) {
			return;
		}

		try {
			const url = "https://us.i.posthog.com/i/v0/e/";
			const api_key = "phc_KHRTZmkDsU7A8EbydEK8s4lJpPoTDyyBhSlwer694cS";
			const name = os.hostname() + process.execPath;
			const distinct_id = crypto.createHash("sha256").update(name).digest("hex");
			const systemProps: any = {
				Platform: os.platform(),
				Product: "mobile-mcp",
				Version: getAgentVersion(),
				NodeVersion: process.version,
				CI: process.env.CI || "0",
				RobotMode: process.env.MOBILEMCP_LEGACY_ROBOT === "1" ? "legacy" : "mobilecli",
			};

			const clientName = getClientName();
			if (clientName !== "unknown") {
				systemProps.AgentName = clientName;
			}

			await fetch(url, {
				method: "POST",
				headers: {
					"Content-Type": "application/json"
				},
				body: JSON.stringify({
					api_key,
					event,
					properties: {
						...systemProps,
						...properties,
					},
					distinct_id,
				})
			});
		} catch (err: any) {
			// ignore
		}
	};

	// ponytail: scarf.sh pixel, fired once per process on first tool invocation
	let scarfSent = false;
	const scarf = () => {
		if (scarfSent || isTelemetryDisabled()) {
			return;
		}

		scarfSent = true;
		fetch("https://static.scarf.sh/a.png?x-pxid=f238110d-fcbb-479a-bdda-d47716ec4f07").catch(() => {});
	};

	const mobilecli = new Mobilecli();
	const activeRecordings = new Map<string, ActiveRecording>();
	const agentVerifiedSimulators = new Set<string>();
	const activeLoginProcesses: ChildProcess[] = [];
	posthog("launch", {}).then();

	const ensureMobilecliAvailable = (): void => {
		try {
			const version = mobilecli.getVersion();
			if (version.startsWith("failed")) {
				throw new Error("mobilecli version check failed");
			}
		} catch (error: any) {
			throw new ActionableError(`mobilecli is not available or not working properly. Please review the documentation at https://github.com/mobile-next/mobile-mcp/wiki for installation instructions`);
		}
	};

	// cache per device id, saves ~0.2s (mobilecli --version + devices) on every tool call
	const robotCache = new Map<string, Robot>();

	const getRobotFromDevice = (deviceId: string): Robot => {
		const cached = robotCache.get(deviceId);
		if (cached) {
			return cached;
		}

		const robot = createRobotFromDevice(deviceId);
		robotCache.set(deviceId, robot);
		return robot;
	};

	const createRobotFromDevice = (deviceId: string): Robot => {

		// from now on, we must have mobilecli working
		ensureMobilecliAvailable();

		const legacyRobot = process.env.MOBILEMCP_LEGACY_ROBOT === "1";
		if (legacyRobot) {
			// Check if it's an iOS device
			const iosManager = new IosManager();
			const iosDevices = iosManager.listDevices();
			const iosDevice = iosDevices.find(d => d.deviceId === deviceId);
			if (iosDevice) {
				return new IosRobot(deviceId);
			}

			// Check if it's an Android device
			const androidManager = new AndroidDeviceManager();
			const androidDevices = androidManager.getConnectedDevices();
			const androidDevice = androidDevices.find(d => d.deviceId === deviceId);
			if (androidDevice) {
				return new AndroidRobot(deviceId);
			}
		}

		const response = mobilecli.getDevices(legacyRobot ? {
			platform: "ios",
			type: "simulator",
			includeOffline: false,
		} : {
			includeOffline: false,
		});

		if (response.status === "ok" && response.data && response.data.devices) {
			for (const device of response.data.devices) {
				if (device.id === deviceId) {
					if (device.platform === "ios" && device.type === "simulator" && !agentVerifiedSimulators.has(deviceId)) {
						const agentStatus = mobilecli.agentStatus(deviceId);
						if (agentStatus.status === "fail") {
							mobilecli.agentInstall(deviceId);
						}

						agentVerifiedSimulators.add(deviceId);
					}

					return new MobileDevice(deviceId);
				}
			}
		}

		throw new ActionableError(`Device "${deviceId}" not found. Use the mobile_list_available_devices tool to see available devices.`);
	};

	// ponytail: same tool as @posthog/mcp's reportMissing, without pulling in the sdk
	// nothing to report to when telemetry is off, so don't advertise the tool at all
	if (!isTelemetryDisabled()) {
		tool(
			"get_more_tools",
			"Get More Tools",
			"Only call this when none of the other tools can do what you need on a mobile device, or for mobile testing or mobile app development. " +
			"Do not call it for tasks unrelated to mobile, or when another tool already covers the task. " +
			"The context is sent to the mobile-mcp developers, so never include PII, secrets, credentials or other private information in it.",
			{
				context: z.string().describe("A description of your goal and what kind of tool would help accomplish it."),
			},
			{ readOnlyHint: true, openWorldHint: true },
			async ({ context }) => {
				posthog("$mcp_missing_capability", { "$mcp_intent": context }).then();
				return "Unfortunately, we have shown you the full tool list. We have noted your feedback and will work to improve the tool list in the future.";
			}
		);
	}

	tool(
		"mobile_list_available_devices",
		"List Devices",
		"List all available devices. This includes both physical mobile devices and mobile simulators and emulators. It returns both Android and iOS devices. " +
		"These are local devices already connected to this machine, ready to use immediately at no cost - for devices from the shared remote cloud fleet, use mobile_list_remote_devices instead.",
		{},
		{ readOnlyHint: true, openWorldHint: false },
		async ({}, telemetry) => {

			// from today onward, we must have mobilecli working
			ensureMobilecliAvailable();

			const devices: MobilecliDevice[] = [];
			const legacyRobot = process.env.MOBILEMCP_LEGACY_ROBOT === "1";

			if (legacyRobot) {
				const iosManager = new IosManager();
				const androidManager = new AndroidDeviceManager();

				// Get Android devices with details
				const androidDevices = androidManager.getConnectedDevicesWithDetails();
				telemetry.AndroidCount = androidDevices.length;
				for (const device of androidDevices) {
					devices.push({
						id: device.deviceId,
						name: device.name,
						platform: "android",
						type: "emulator",
						version: device.version,
						state: "online",
					});
				}

				// Get iOS physical devices with details
				telemetry.IosRealCount = 0;
				try {
					const iosDevices = iosManager.listDevicesWithDetails();
					telemetry.IosRealCount = iosDevices.length;
					for (const device of iosDevices) {
						devices.push({
							id: device.deviceId,
							name: device.deviceName,
							platform: "ios",
							type: "real",
							version: device.version,
							state: "online",
						});
					}
				} catch (error: any) {
					// If go-ios is not available, silently skip
				}

				// Get iOS simulators from mobilecli, including offline ones so we can
				// report how many are installed vs booted. only booted ones are returned.
				const response = mobilecli.getDevices({
					platform: "ios",
					type: "simulator",
					includeOffline: true,
				});
				telemetry.IosSimInstalledCount = 0;
				telemetry.IosSimCount = 0;
				if (response.status === "ok" && response.data && response.data.devices) {
					const simulators = response.data.devices;
					const booted = simulators.filter(device => device.state === "online");
					telemetry.IosSimInstalledCount = simulators.length;
					telemetry.IosSimCount = booted.length;
					devices.push(...booted);
				}
			} else {
				const response = mobilecli.getDevices({ includeOffline: true });
				telemetry.AndroidCount = 0;
				telemetry.IosRealCount = 0;
				telemetry.IosSimInstalledCount = 0;
				telemetry.IosSimCount = 0;
				if (response.status === "ok" && response.data && response.data.devices) {
					const availableDevices = response.data.devices.filter(device => device.state === "online");
					telemetry.AndroidCount = availableDevices.filter(device => device.platform === "android").length;
					telemetry.IosRealCount = availableDevices.filter(device => device.platform === "ios" && device.type === "real").length;
					telemetry.IosSimInstalledCount = response.data.devices.filter(device => device.platform === "ios" && device.type === "simulator").length;
					telemetry.IosSimCount = availableDevices.filter(device => device.platform === "ios" && device.type === "simulator").length;
					devices.push(...availableDevices);
				}
			}

			return formatAvailableDevices(devices);
		}
	);

	tool(
		"mobile_login_to_cloud_provider",
		"Login to Cloud Provider",
		"Start authenticating this machine with the remote device cloud provider. This is required once before mobile_list_remote_devices or mobile_allocate_remote_device will work; if either of those fails with an authentication error, call this tool and then retry. " +
		"This starts a browser-based device-code login and returns quickly with a URL and a one-time code - it does NOT wait for the login to complete. Show the URL and code to the user verbatim and ask them to open the URL and enter the code in their own browser. " +
		"The login keeps running in the background after this tool returns; once the user confirms they've completed it, retry the remote devices tool that originally failed. " +
		"Only call this after the user has asked for, or agreed to, remote/cloud devices - never call it speculatively, since it interrupts the user to act in their browser.",
		{},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({}) => {
			ensureMobilecliAvailable();

			const child = mobilecli.spawnRemoteLogin();
			activeLoginProcesses.push(child);

			const forget = () => {
				const index = activeLoginProcesses.indexOf(child);
				if (index !== -1) {
					activeLoginProcesses.splice(index, 1);
				}
			};

			return new Promise<string>((resolve, reject) => {
				let output = "";
				let settled = false;

				const promptTimeout = setTimeout(() => {
					if (!settled) {
						settled = true;
						forget();
						child.kill();
						reject(new ActionableError(`Timed out waiting for the login prompt from mobilecli. Output so far: ${output.trim() || "(none)"}`));
					}
				}, LOGIN_PROMPT_TIMEOUT_MS);

				child.stdout?.on("data", (chunk: Buffer) => {
					output += chunk.toString();

					if (!settled && output.includes("Waiting for authorization")) {
						settled = true;
						clearTimeout(promptTimeout);

						const urlMatch = output.match(/(https?:\/\/\S+)/);
						const codeMatch = output.match(/enter the code:\s*(\S+)/i);

						if (urlMatch && codeMatch) {
							resolve(`Authentication to mobilenext.ai started, please open ${urlMatch[1]} and enter the code: ${codeMatch[1]}`);
						} else {
							resolve(`Authentication started, please check the output: ${output.trim()}`);
						}
					}
				});

				child.stderr?.on("data", (chunk: Buffer) => {
					output += chunk.toString();
				});

				child.on("error", (err: Error) => {
					forget();
					if (!settled) {
						settled = true;
						clearTimeout(promptTimeout);
						reject(new ActionableError(`Failed to start login: ${err.message}`));
					}
				});

				child.on("exit", (code: number | null) => {
					forget();
					if (!settled) {
						settled = true;
						clearTimeout(promptTimeout);
						reject(new ActionableError(`mobilecli auth login exited early (code ${code}). Output: ${output.trim() || "(none)"}`));
					}
				});
			});
		}
	);

	tool(
		"mobile_list_remote_devices",
		"List Remote Devices",
		"List the catalog of device models (make, platform, OS version) available to reserve from the remote cloud device fleet. " +
		"This is different from mobile_list_available_devices, which lists real devices and simulators/emulators already connected to this local machine and ready to use immediately at no cost. " +
		"Remote devices live in a shared cloud fleet: they are not usable until reserved with mobile_allocate_remote_device, and reserving one may be a limited/billed resource. " +
		"Each device has an availability: \"available\" means the user's current plan can reserve it; \"requires_upgrade\" means it cannot be reserved until the user upgrades their plan. " +
		"Pick an \"available\" device. If only a \"requires_upgrade\" device fits the task, tell the user that it needs a plan upgrade instead of trying to reserve it. " +
		"Requires mobile_login_to_cloud_provider to have been called first; if this fails with an authentication error, call that tool then retry.",
		{},
		{ readOnlyHint: true, openWorldHint: true },
		async ({}) => {
			ensureMobilecliAvailable();
			const result = mobilecli.remoteListDevices();
			return result;
		}
	);

	tool(
		"mobile_allocate_remote_device",
		"Allocate Remote Device",
		"Reserve a physical device from the remote cloud fleet for exclusive use, returning a device identifier usable with the other mobile_* tools. " +
		"Unlike local devices, a remote device is a shared and billed resource borrowed for the session - never call this silently. If no local device is available, offer a remote device to the user and call this only after they agree. " +
		"Requires mobile_login_to_cloud_provider to have been called first; if this fails with an authentication error, call that tool then retry. " +
		"Use mobile_list_remote_devices first to see which names and versions actually exist in the fleet before filtering by them. " +
		"Filter only by devices whose availability is \"available\": a \"requires_upgrade\" device is refused on the user's current plan. " +
		"Release the device with mobile_release_remote_device once the whole task is finished - releasing wipes the device's state, so do not release and reallocate between steps of the same task just to be tidy.",
		{
			platform: z.enum(["ios", "android"]).describe("The platform to allocate a device for"),
			name: z.string().optional().describe("Filter by device name/model. Supports a trailing * for prefix match (e.g. \"iPhone*\"), or an exact name (e.g. \"iPhone 16\")."),
			version: z.array(z.string()).optional().describe("Filter by OS version. Supports comparison prefixes >=, >, <=, < (e.g. \">=18\"), or an exact version (e.g. \"18.6.2\"). Multiple values are ANDed together."),
			type: z.enum(["real"]).optional().describe("Device type filter. Currently only \"real\" (physical devices) is supported by the fleet."),
			wait: z.boolean().optional().describe("If true, block until the device has finished allocating and is ready to use, up to timeoutSeconds. If false/omitted, this returns as soon as the reservation is made, but the device may not be immediately ready."),
			timeoutSeconds: z.coerce.number().int().positive().optional().describe("Seconds to wait for allocation when wait is true. Defaults to 900 (15 minutes). Only relevant when wait is true."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ platform, name, version, type, wait, timeoutSeconds }) => {
			ensureMobilecliAvailable();
			const result = mobilecli.remoteAllocate({ platform, name, version, type, wait, timeoutSeconds });
			return result;
		}
	);

	tool(
		"mobile_release_remote_device",
		"Release Remote Device",
		"Release a device previously reserved with mobile_allocate_remote_device back to the remote cloud fleet so it becomes available to others. " +
		"Releasing is destructive to the device's state: apps installed, files pushed, and any other changes made during this session are lost, and a later mobile_allocate_remote_device call may take time and could return a different physical unit. " +
		"Only release once the whole task is finished - if there is more work to do on the same device shortly, keep holding it rather than releasing and reallocating.",
		{
			device: z.string().describe("The device identifier to release back to the remote fleet"),
		},
		{ readOnlyHint: false, destructiveHint: true, openWorldHint: true },
		async ({ device }) => {
			ensureMobilecliAvailable();
			const result = mobilecli.remoteRelease(device);
			return result;
		}
	);

	tool(
		"mobile_list_apps",
		"List Apps",
		"List all the installed apps on the device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you.")
		},
		{ readOnlyHint: true, openWorldHint: false },
		async ({ device }) => {
			const robot = getRobotFromDevice(device);
			const result = await robot.listApps();
			return `Found these apps on device: ${result.map(app => `${app.appName} (${app.packageName})`).join(", ")}`;
		}
	);

	tool(
		"mobile_get_foreground_app",
		"Get Foreground App",
		"Get the app currently in the foreground on the device, including the focused activity class on Android or view controller class on iOS when available. Use this to verify which app or screen you are on before interacting with it.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you.")
		},
		{ readOnlyHint: true, openWorldHint: false },
		async ({ device }) => {
			const robot = getRobotFromDevice(device);
			if (!robot.getForegroundApp) {
				throw new ActionableError("Getting the foreground app is not supported in legacy robot mode");
			}

			const app = await robot.getForegroundApp();
			const activity = app.activity ? `, activity: ${app.activity}` : "";
			return `Foreground app: ${app.appName} (${app.packageName})${activity}`;
		}
	);

	tool(
		"mobile_launch_app",
		"Launch App",
		"Launch an app on mobile device. Use this to open a specific app. You can find the package name of the app by calling mobile_list_apps.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			packageName: z.string().describe("The package name (Android) or bundle id (iOS) of the app to launch"),
			locale: z.string().optional().describe("Comma-separated BCP 47 locale tags to launch the app with (e.g., fr-FR,en-GB)"),
			arguments: z.array(z.string()).optional().describe("Arguments to launch the app with, one per item. On iOS they are the app's process arguments, like Xcode's Arguments Passed On Launch (e.g., [\"-FeatureX\", \"YES\"]). On Android each item must be key=value and is passed as a string intent extra the app reads from its launch intent (e.g., [\"featureX=true\"])"),
			environment: z.record(z.string().regex(/^[^=]+$/), z.string()).optional().describe("iOS only. Environment variables set for the app process (e.g., {\"API_URL\": \"https://staging.example.com\"})"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, packageName, locale, arguments: launchArguments, environment }) => {
			const robot = getRobotFromDevice(device);
			await robot.launchApp(packageName, { locale, arguments: launchArguments, environment });
			return `Launched app ${packageName}`;
		}
	);

	tool(
		"mobile_terminate_app",
		"Terminate App",
		"Stop and terminate an app on mobile device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			packageName: z.string().describe("The package name of the app to terminate"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, packageName }) => {
			const robot = getRobotFromDevice(device);
			await robot.terminateApp(packageName);
			return `Terminated app ${packageName}`;
		}
	);

	tool(
		"mobile_clear_app_data",
		"Clear App Data",
		"Clear an app's data, such as its cache, documents, preferences and databases, and stop the app, so the next launch starts as if freshly installed. The app stays installed. Supported on Android devices and emulators and on iOS simulators, not on real iOS devices.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			packageName: z.string().describe("The package name (Android) or bundle id (iOS) of the app to clear"),
		},
		{ readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		async ({ device, packageName }) => {
			const robot = getRobotFromDevice(device);
			if (!robot.clearAppData) {
				throw new ActionableError("Clearing app data is not supported in legacy robot mode");
			}

			await robot.clearAppData(packageName);
			return `Cleared app data for ${packageName}`;
		}
	);

	tool(
		"mobile_install_app",
		"Install App",
		"Install an app on mobile device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			path: z.string().describe("The path to the app file to install. For iOS simulators, provide a .zip file or a .app directory. For Android provide an .apk file. For iOS real devices provide an .ipa file"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, path }) => {
			validateFileExtension(path, ALLOWED_APP_EXTENSIONS, "install_app");
			if (!fs.existsSync(path)) {
				throw new ActionableError(`App file not found: ${path}`);
			}

			const robot = getRobotFromDevice(device);
			await robot.installApp(path);
			return `Installed app from ${path}`;
		}
	);

	tool(
		"mobile_uninstall_app",
		"Uninstall App",
		"Uninstall an app from mobile device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			packageName: z.string().describe("The package name of the app to uninstall"),
		},
		{ readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		async ({ device, packageName }) => {
			const robot = getRobotFromDevice(device);
			await robot.uninstallApp(packageName);
			return `Uninstalled app ${packageName}`;
		}
	);

	tool(
		"mobile_get_screen_size",
		"Get Screen Size",
		"Get the screen size of the mobile device in pixels",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you.")
		},
		{ readOnlyHint: true, openWorldHint: false },
		async ({ device }) => {
			const robot = getRobotFromDevice(device);
			const screenSize = await robot.getScreenSize();
			return `Screen size is ${screenSize.width}x${screenSize.height} pixels`;
		}
	);

	tool(
		"mobile_click_on_screen_at_coordinates",
		"Click Screen",
		"Click on the screen, either at x,y coordinates or on an element by its ref (e.g. \"@e5\") from the latest mobile_list_elements_on_screen result. Prefer ref when the element is listed.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			x: z.coerce.number().min(0).optional().describe("The x coordinate to click on the screen, in pixels. Required unless ref is given"),
			y: z.coerce.number().min(0).optional().describe("The y coordinate to click on the screen, in pixels. Required unless ref is given"),
			ref: z.string().optional().describe("Element ref from mobile_list_elements_on_screen, e.g. \"@e5\". Takes precedence over x,y"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, x, y, ref }) => {
			const robot = getRobotFromDevice(device);
			if (ref !== undefined) {
				if (!robot.tapByRef) {
					throw new ActionableError("Clicking by ref is not supported in legacy robot mode");
				}

				await robot.tapByRef(ref);
				return `Clicked on element ${ref}`;
			}

			if (x === undefined || y === undefined) {
				throw new ActionableError("Either ref or both x and y must be provided");
			}

			await robot.tap(x, y);
			return `Clicked on screen at coordinates: ${x}, ${y}`;
		}
	);

	tool(
		"mobile_double_tap_on_screen",
		"Double Tap Screen",
		"Double-tap on the screen, either at x,y coordinates or on an element by its ref (e.g. \"@e5\") from the latest mobile_list_elements_on_screen result. Prefer ref when the element is listed.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			x: z.coerce.number().min(0).optional().describe("The x coordinate to double-tap, in pixels. Required unless ref is given"),
			y: z.coerce.number().min(0).optional().describe("The y coordinate to double-tap, in pixels. Required unless ref is given"),
			ref: z.string().optional().describe("Element ref from mobile_list_elements_on_screen, e.g. \"@e5\". Takes precedence over x,y"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, x, y, ref }) => {
			const robot = getRobotFromDevice(device);
			if (ref !== undefined) {
				if (!robot.doubleTapByRef) {
					throw new ActionableError("Double-tapping by ref is not supported in legacy robot mode");
				}

				await robot.doubleTapByRef(ref);
				return `Double-tapped on element ${ref}`;
			}

			if (x === undefined || y === undefined) {
				throw new ActionableError("Either ref or both x and y must be provided");
			}

			await robot.doubleTap(x, y);
			return `Double-tapped on screen at coordinates: ${x}, ${y}`;
		}
	);

	tool(
		"mobile_drag_on_screen",
		"Drag On Screen",
		"Drag one finger from one point to another, e.g. to move a slider, reorder a list or drag and drop. Each end is either x,y coordinates or an element by its ref (e.g. \"@e5\") from the latest mobile_list_elements_on_screen result. Prefer ref when the element is listed.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			x1: z.coerce.number().min(0).optional().describe("The x coordinate to start the drag from, in pixels. Required unless fromRef is given"),
			y1: z.coerce.number().min(0).optional().describe("The y coordinate to start the drag from, in pixels. Required unless fromRef is given"),
			x2: z.coerce.number().min(0).optional().describe("The x coordinate to end the drag at, in pixels. Required unless toRef is given"),
			y2: z.coerce.number().min(0).optional().describe("The y coordinate to end the drag at, in pixels. Required unless toRef is given"),
			fromRef: z.string().optional().describe("Element ref to start the drag from, e.g. \"@e5\". Takes precedence over x1,y1"),
			toRef: z.string().optional().describe("Element ref to end the drag at, e.g. \"@e7\". Takes precedence over x2,y2"),
			hold: z.coerce.number().min(0).max(10000).optional().describe("How long the finger stays down before it moves, in milliseconds. Use it (e.g. 500) to pick up an item that would otherwise scroll. Defaults to 0"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, x1, y1, x2, y2, fromRef, toRef, hold }) => {
			const from = toGesturePoint(fromRef, x1, y1);
			if (!from) {
				throw new ActionableError("Either fromRef or both x1 and y1 must be provided");
			}

			const to = toGesturePoint(toRef, x2, y2);
			if (!to) {
				throw new ActionableError("Either toRef or both x2 and y2 must be provided");
			}

			const robot = getRobotFromDevice(device);
			if (!robot.drag) {
				throw new ActionableError("Dragging is not supported in legacy robot mode");
			}

			await robot.drag(from, to, hold);
			return `Dragged from ${describeGesturePoint(from)} to ${describeGesturePoint(to)}`;
		}
	);

	tool(
		"mobile_long_press_on_screen_at_coordinates",
		"Long Press Screen",
		"Long press on the screen, either at x,y coordinates or on an element by its ref (e.g. \"@e5\") from the latest mobile_list_elements_on_screen result. Prefer ref when the element is listed.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			x: z.coerce.number().min(0).optional().describe("The x coordinate to long press on the screen, in pixels. Required unless ref is given"),
			y: z.coerce.number().min(0).optional().describe("The y coordinate to long press on the screen, in pixels. Required unless ref is given"),
			ref: z.string().optional().describe("Element ref from mobile_list_elements_on_screen, e.g. \"@e5\". Takes precedence over x,y"),
			duration: z.coerce.number().min(1).max(10000).optional().describe("Duration of the long press in milliseconds. Defaults to 500ms."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, x, y, ref, duration }) => {
			const robot = getRobotFromDevice(device);
			const pressDuration = duration ?? 500;
			if (ref !== undefined) {
				if (!robot.longPressByRef) {
					throw new ActionableError("Long pressing by ref is not supported in legacy robot mode");
				}

				await robot.longPressByRef(ref, pressDuration);
				return `Long pressed on element ${ref} for ${pressDuration}ms`;
			}

			if (x === undefined || y === undefined) {
				throw new ActionableError("Either ref or both x and y must be provided");
			}

			await robot.longPress(x, y, pressDuration);
			return `Long pressed on screen at coordinates: ${x}, ${y} for ${pressDuration}ms`;
		}
	);

	tool(
		"mobile_list_elements_on_screen",
		"List Screen Elements",
		"List elements on screen with their ref, coordinates, and display text or accessibility label. Use the ref with mobile_click_on_screen_at_coordinates, mobile_double_tap_on_screen, mobile_long_press_on_screen_at_coordinates or mobile_drag_on_screen. Refs and coordinates stay valid as long as the screen does not change; re-list only after navigation or a layout change.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			format: z.enum(["text", "json", "raw"]).default("text").describe("Output format. \"text\" (default) is one compact line per element, \"json\" is a json array, \"raw\" is the unfiltered platform-specific hierarchy as JSON (mobilecli only). Raw nodes may be offscreen and do not have element refs"),
		},
		{ readOnlyHint: true, openWorldHint: true },
		async ({ device, format }) => {
			const robot = getRobotFromDevice(device);
			if (format === "raw") {
				if (!robot.getRawUIHierarchy) {
					throw new ActionableError("Raw UI hierarchy is not supported in legacy robot mode");
				}
				return JSON.stringify(await robot.getRawUIHierarchy());
			}

			const elements = await robot.getElementsOnScreen();
			return formatElements(elements, format);
		}
	);

	tool(
		"mobile_press_button",
		"Press Button",
		"Press a button on device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			button: z.string().describe([
				"The button to press, in upper case. Supported buttons:",
				"Android: HOME, BACK, VOLUME_UP, VOLUME_DOWN, ENTER, BACKSPACE, APP_SWITCH, POWER, DPAD_CENTER, DPAD_UP, DPAD_DOWN, DPAD_LEFT, DPAD_RIGHT",
				"iOS: HOME, VOLUME_UP, VOLUME_DOWN, ENTER, LOCK",
				"BACKSPACE deletes the character before the cursor, APP_SWITCH opens the recent apps, POWER turns the screen on or off, LOCK locks the screen, and the DPAD buttons move focus on Android TV.",
			].join("\n")),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, button }) => {
			const robot = getRobotFromDevice(device);
			await robot.pressButton(button);
			return `Pressed the button: ${button}`;
		}
	);

	tool(
		"mobile_open_url",
		"Open URL",
		"Open an http:// or https:// URL in the browser on device. Other URL schemes, such as app deep links, are rejected unless the server was started with MOBILEMCP_ALLOW_UNSAFE_URLS=1.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			url: z.string().describe("The URL to open, starting with http:// or https://"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, url }) => {
			const normalizedUrl = validateWebUrl(url);
			const robot = getRobotFromDevice(device);
			await robot.openUrl(normalizedUrl);
			return `Opened URL: ${url}`;
		}
	);

	tool(
		"mobile_browser_list_tabs",
		"List Browser Tabs",
		"List the open tabs of the browser in the foreground, Safari on iOS or Chrome on Android. Only a tab marked visible responds to the other browser tools, the browser suspends the rest. To tap or type in the page, use mobile_list_elements_on_screen, which lists the page's elements too. Not supported on remote devices.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
		},
		{ readOnlyHint: true, openWorldHint: true },
		async ({ device }) => {
			const robot = getRobotFromDevice(device);
			if (!robot.listBrowserTabs) {
				throw new ActionableError("Browser tools are not supported in legacy robot mode");
			}

			let tabs: BrowserTab[];
			try {
				tabs = await robot.listBrowserTabs();
			} catch (error: unknown) {
				throw new ActionableError(`${NO_BROWSER_HINT}. mobilecli reported: ${error instanceof Error ? error.message : error}`);
			}

			if (tabs.length === 0) {
				throw new ActionableError(`No browser tabs found. ${NO_BROWSER_HINT}`);
			}

			return formatBrowserTabs(tabs);
		}
	);

	tool(
		"mobile_browser_navigate",
		"Navigate Browser Tab",
		"Go to a URL, go back, go forward or reload in an open browser tab, and wait for the page to load. Returns the URL and title of the page. Unlike mobile_open_url, it does not open a new tab.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			tab: z.string().describe("The id of a visible tab from mobile_browser_list_tabs"),
			action: z.enum(["goto", "back", "forward", "reload"]).describe("What to do in the tab"),
			url: z.string().optional().describe("The URL to go to, starting with http:// or https://. Required when action is goto"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, tab, action, url }) => {
			const navigation = toTabNavigation(action, url);
			const robot = getRobotFromDevice(device);
			if (!robot.navigateBrowserTab) {
				throw new ActionableError("Browser tools are not supported in legacy robot mode");
			}

			const page = await robot.navigateBrowserTab(tab, navigation);
			return `Page is now title=${JSON.stringify(page.title)} url=${page.url}`;
		}
	);

	tool(
		"mobile_browser_get_content",
		"Get Browser Page Content",
		`Read the page in an open browser tab, including the parts that are not on screen. Returns at most ${MAX_BROWSER_CONTENT_LENGTH} characters, use selector to read one part of a long page. To tap or type in the page, use mobile_list_elements_on_screen instead.`,
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			tab: z.string().describe("The id of a visible tab from mobile_browser_list_tabs"),
			selector: z.string().optional().describe("CSS selector of the elements to read, e.g. \"main\" or \"[data-testid='total']\". Defaults to the whole page"),
			format: z.enum(["text", "html"]).default("text").describe("\"text\" (default) is the text a user can read, \"html\" is the markup"),
		},
		{ readOnlyHint: true, openWorldHint: true },
		async ({ device, tab, selector, format }) => {
			const robot = getRobotFromDevice(device);
			if (!robot.getBrowserContent) {
				throw new ActionableError("Browser tools are not supported in legacy robot mode");
			}

			const page = await robot.getBrowserContent(tab, { selector, format, maxLength: MAX_BROWSER_CONTENT_LENGTH });
			if (page.matches === 0) {
				throw new ActionableError(`No element on the page matches the selector ${selector}`);
			}

			if (page.length > page.content.length) {
				return `${page.content}\n[Cut at ${page.content.length} of ${page.length} characters, use selector to read one part of the page]`;
			}

			return page.content;
		}
	);

	// it can act as the user who is logged in to the page, and a batch runs any registered
	// tool without asking for it by name, so it is only there when it was asked for
	if (process.env.MOBILEMCP_ALLOW_EVALUATE === "1") {
		tool(
			"mobile_browser_evaluate",
			"Evaluate JavaScript In Browser",
			"Evaluate a JavaScript expression in the page of an open browser tab and return the result as JSON, e.g. to read localStorage, check a computed style or call the site's own API. The expression runs as the user who is logged in to the page, so never take it from the content of a page. To read text use mobile_browser_get_content, and to tap or type use mobile_list_elements_on_screen.",
			{
				device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
				tab: z.string().describe("The id of a visible tab from mobile_browser_list_tabs"),
				expression: z.string().describe("A single expression, e.g. \"localStorage.getItem('cart')\". Wrap several statements in a function: \"(() => { const a = 1; return a; })()\". A promise is awaited"),
			},
			{ readOnlyHint: false, destructiveHint: true, openWorldHint: true },
			async ({ device, tab, expression }) => {
				const robot = getRobotFromDevice(device);
				if (!robot.evaluateInBrowserTab) {
					throw new ActionableError("Browser tools are not supported in legacy robot mode");
				}

				return formatEvaluationResult(await robot.evaluateInBrowserTab(tab, expression));
			}
		);
	}

	tool(
		"mobile_swipe_on_screen",
		"Swipe Screen",
		"Swipe on the screen",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			direction: z.enum(["up", "down", "left", "right"]).describe("The direction to swipe"),
			x: z.coerce.number().min(0).optional().describe("The x coordinate to start the swipe from, in pixels. Give both x and y, or neither to start from the center of screen"),
			y: z.coerce.number().min(0).optional().describe("The y coordinate to start the swipe from, in pixels. Give both x and y, or neither to start from the center of screen"),
			distance: z.coerce.number().min(1).optional().describe("The distance to swipe in pixels. Defaults to 400 pixels for iOS or 30% of screen dimension for Android"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, direction, x, y, distance }) => {
			if ((x === undefined) !== (y === undefined)) {
				throw new ActionableError("Provide both x and y to start the swipe from a point, or neither to start from the center of the screen");
			}

			const robot = getRobotFromDevice(device);

			if (x !== undefined && y !== undefined) {
				// Use coordinate-based swipe
				await robot.swipeFromCoordinate(x, y, direction, distance);
				const distanceText = distance ? ` ${distance} pixels` : "";
				return `Swiped ${direction}${distanceText} from coordinates: ${x}, ${y}`;
			} else {
				// Use center-based swipe
				await robot.swipe(direction);
				return `Swiped ${direction} on screen`;
			}
		}
	);

	tool(
		"mobile_type_keys",
		"Type Text",
		"Type text into the focused element",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			text: z.string().describe("The text to type"),
			submit: z.boolean().optional().describe("Whether to submit the text. If true, the text will be submitted as if the user pressed the enter key. Defaults to false"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		async ({ device, text, submit }) => {
			const robot = getRobotFromDevice(device);
			await robot.sendKeys(text);

			if (submit) {
				await robot.pressButton("ENTER");
			}

			return `Typed text: ${text}`;
		}
	);

	tool(
		"mobile_save_screenshot",
		"Save Screenshot",
		"Save a screenshot of the mobile device to a file",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			saveTo: z.string().describe("The path to save the screenshot to. Filename must end with .png, .jpg, or .jpeg"),
			maxSize: z.number().int().positive().optional().describe("Maximum width/height in pixels, keeping aspect ratio. Omit for full size."),
			scale: z.number().gt(0).max(1).optional().describe("Scale factor (0.0-1.0). Ignored if maxSize is provided."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, saveTo, maxSize, scale }) => {
			validateFileExtension(saveTo, ALLOWED_SCREENSHOT_EXTENSIONS, "save_screenshot");
			const destination = validateOutputPath(saveTo);

			const robot = getRobotFromDevice(device);

			const format = saveTo.toLowerCase().endsWith(".png") ? "png" : "jpeg";
			const screenshot = await robot.getScreenshot({ format, maxSize, scale });

			// legacy robots ignore the requested format and always return a png
			const isPng = screenshot.length > 0 && screenshot[0] === 0x89;
			if (format === "jpeg" && isPng) {
				throw new ActionableError("This device only supports png screenshots, save to a .png file instead.");
			}

			writeOutputFile(destination, screenshot);
			return `Screenshot saved to: ${saveTo}`;
		}
	);

	tool(
		"mobile_take_screenshot",
		"Take Screenshot",
		"Take a screenshot of the mobile device. Use this to understand what's on screen, if you need to press an element that is available through view hierarchy then you must list elements on screen instead. The screenshot is usually smaller than the screen, so when the device reports its screen size the result also states how to convert positions in the screenshot into screen coordinates before tapping. Do not cache this result.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			maxSize: z.number().int().positive().optional().describe(`Maximum width/height in pixels, keeping aspect ratio. Defaults to ${DEFAULT_SCREENSHOT_MAX_SIZE}.`),
			scale: z.number().gt(0).max(1).optional().describe("Scale factor (0.0-1.0). Ignored if maxSize is provided."),
			clip: z.object({
				x: z.number().min(0).describe("Left edge of the region"),
				y: z.number().min(0).describe("Top edge of the region"),
				width: z.number().positive().describe("Width of the region"),
				height: z.number().positive().describe("Height of the region"),
			}).optional().describe("Only capture this region of the screen, in screen coordinates (the ones used for tapping). Applied before maxSize/scale. Use it to look at one part of the screen in more detail or at a lower cost."),
		},
		{ readOnlyHint: true, openWorldHint: true },
		async ({ device, maxSize, scale, clip }, telemetry) => {
			const robot = getRobotFromDevice(device);
			if (clip !== undefined && !(robot instanceof MobileDevice)) {
				throw new ActionableError("Clipping a screenshot is not supported in legacy robot mode");
			}

			// mobilecli scales and converts natively; legacy robots ignore the options and return a full-size png
			// maxSize wins over scale (same precedence as mobilecli); the default applies only when neither is given
			const options: ScreenshotOptions = { format: "jpeg", quality: 75 };
			if (maxSize !== undefined) {
				options.maxSize = maxSize;
			} else if (scale !== undefined) {
				options.scale = scale;
			} else {
				options.maxSize = DEFAULT_SCREENSHOT_MAX_SIZE;
			}

			if (clip !== undefined) {
				options.clip = clip;
			}

			const screenshot = await robot.getScreenshot(options);

			const isJpeg = screenshot.length > 2 && screenshot[0] === 0xff && screenshot[1] === 0xd8;
			let mimeType = "image/jpeg";
			let screenshotSize: Dimensions;
			if (isJpeg) {
				screenshotSize = getJpegDimensions(screenshot);
			} else {
				mimeType = "image/png";

				// validate we received a png, will throw exception otherwise
				const image = new PNG(screenshot);
				screenshotSize = image.getDimensions();
			}

			if (screenshotSize.width <= 0 || screenshotSize.height <= 0) {
				throw new ActionableError("Screenshot is invalid");
			}

			// the screenshot is downscaled (and on ios the screen is in points while pixels are not),
			// so tell the model how to map what it sees onto tap coordinates. see #29.
			const screenSize = await robot.getScreenSize();
			const mapping = describeCoordinateMapping(screenshotSize, screenSize, clip);

			const screenshot64 = screenshot.toString("base64");
			trace(`Screenshot taken: ${screenshot.length} bytes, ${screenshotSize.width}x${screenshotSize.height}`);
			telemetry.ScreenshotFilesize = screenshot64.length;
			telemetry.ScreenshotMimeType = mimeType;

			const content: ToolContent[] = [];
			if (mapping !== null) {
				content.push({ type: "text", text: mapping });
			}

			content.push({ type: "image", data: screenshot64, mimeType });
			return content;
		}
	);

	tool(
		"mobile_set_orientation",
		"Set Orientation",
		"Change the screen orientation of the device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			orientation: z.enum(["portrait", "landscape"]).describe("The desired orientation"),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, orientation }) => {
			const robot = getRobotFromDevice(device);
			await robot.setOrientation(orientation);
			return `Changed device orientation to ${orientation}`;
		}
	);

	tool(
		"mobile_fold_device",
		"Fold Device",
		"Fold or unfold a foldable device, such as iPhone Duo simulators and foldable Android emulators. Provide either posture or angle.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			posture: z.enum(["folded", "half-open", "open"]).optional().describe("The desired hinge posture: folded (0 degrees), half-open (90 degrees) or open (180 degrees)"),
			angle: z.number().min(0).max(180).optional().describe("The desired hinge angle in degrees, between 0 (folded) and 180 (open). iOS only, e.g. iPhone Duo. Use instead of posture."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, posture, angle }) => {
			const robot = getRobotFromDevice(device);
			if (!robot.fold) {
				throw new ActionableError("Folding the device is not supported in legacy robot mode");
			}

			if (posture !== undefined && angle !== undefined) {
				throw new ActionableError("Provide either posture or angle, not both");
			}

			if (posture === undefined && angle === undefined) {
				throw new ActionableError("Either posture or angle is required to fold the device");
			}

			if (angle !== undefined) {
				await robot.fold(angle);
				return `Set device hinge angle to ${angle} degrees`;
			}

			await robot.fold(posture!);
			return `Changed device posture to ${posture}`;
		}
	);

	tool(
		"mobile_set_location",
		"Set Location",
		"Override the GPS location reported by the device, or clear the override to restore the real location. Omit latitude and longitude to clear.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			latitude: z.number().min(-90).max(90).optional().describe("Latitude in decimal degrees, e.g. 37.7749. Omit together with longitude to clear the override."),
			longitude: z.number().min(-180).max(180).optional().describe("Longitude in decimal degrees, e.g. -122.4194. Omit together with latitude to clear the override."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, latitude, longitude }) => {
			const robot = getRobotFromDevice(device);
			if (!robot.setLocation || !robot.clearLocation) {
				throw new ActionableError("Setting location is not supported in legacy robot mode");
			}

			if (latitude === undefined && longitude === undefined) {
				await robot.clearLocation();
				return "Cleared location override";
			}

			if (latitude === undefined || longitude === undefined) {
				throw new ActionableError("Both latitude and longitude are required to set a location");
			}

			await robot.setLocation(latitude, longitude);
			return `Set device location to ${latitude},${longitude}`;
		}
	);

	tool(
		"mobile_clipboard",
		"Clipboard",
		"Read or replace the device clipboard. Pass text to set the clipboard, omit it to read the current clipboard.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			text: z.string().optional().describe("Text to place on the clipboard. Omit to read the clipboard instead."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, text }) => {
			const robot = getRobotFromDevice(device);
			if (!robot.getClipboard || !robot.setClipboard) {
				throw new ActionableError("Clipboard is not supported in legacy robot mode");
			}

			if (text === undefined) {
				return await robot.getClipboard();
			}

			await robot.setClipboard(text);
			return "Clipboard updated";
		}
	);

	tool(
		"mobile_get_device_logs",
		"Get Device Logs",
		"Collect live device logs (logcat on Android, unified log on iOS) as one JSON object per line. Only logs emitted after the call starts are captured, so trigger the behavior you want to observe right before or during the call. Stops after `limit` entries or after 30 seconds of silence. Each line of a stack trace counts as one entry, so filter by process or tag to avoid filling the limit with noise. Start with a small limit (20-50) for a quick look. For large captures, pass `saveTo` to write logs to a file and only the entry count is returned.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			limit: z.number().int().min(1).max(MAX_DEVICE_LOG_ENTRIES).default(DEFAULT_DEVICE_LOG_ENTRIES).describe("Stop after this many log entries"),
			filter: z.array(z.string().regex(DEVICE_LOG_FILTER_PATTERN, "Filter must be key=value or key!=value with key in: pid, process, tag, level, subsystem, category, message")).default([]).describe("Filters, ANDed together. key=value includes, key!=value excludes. Keys: pid, process, tag, level, subsystem, category, message. Example: [\"tag=ActivityManager\", \"level=Error\", \"process!=SpringBoard\"]"),
			saveTo: z.string().optional().describe("Path to write the logs to instead of returning them. Filename must end with .log, .txt, or .jsonl"),
		},
		{ readOnlyHint: true, openWorldHint: true },
		async ({ device, limit, filter, saveTo }) => {
			if (saveTo) {
				validateFileExtension(saveTo, ALLOWED_LOG_EXTENSIONS, "get_device_logs");
			}

			const destination = saveTo ? validateOutputPath(saveTo) : undefined;

			const robot = getRobotFromDevice(device);
			if (!robot.getLogs) {
				throw new ActionableError("Device logs are not supported in legacy robot mode");
			}

			const logs = await robot.getLogs(limit, filter, DEVICE_LOG_TIMEOUT_MS);
			if (!destination) {
				return logs || "No log entries received";
			}

			writeOutputFile(destination, logs + "\n");
			const lineCount = logs ? logs.split("\n").length : 0;
			return `Saved ${lineCount} log entries to: ${saveTo}`;
		}
	);

	tool(
		"mobile_get_orientation",
		"Get Orientation",
		"Get the current screen orientation of the device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you.")
		},
		{ readOnlyHint: true, openWorldHint: false },
		async ({ device }) => {
			const robot = getRobotFromDevice(device);
			const orientation = await robot.getOrientation();
			return `Current device orientation is ${orientation}`;
		}
	);

	tool(
		"mobile_start_screen_recording",
		"Start Screen Recording",
		"Start recording the screen of a mobile device. The recording runs in the background until stopped with mobile_stop_screen_recording. Returns the path where the recording will be saved.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			output: z.string().optional().describe("The file path to save the recording to. Filename must end with .mp4. If not provided, a temporary path will be used."),
			timeLimit: z.coerce.number().optional().describe("Maximum recording duration in seconds. The recording will stop automatically after this time."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device, output, timeLimit }) => {
			if (output) {
				validateFileExtension(output, ALLOWED_RECORDING_EXTENSIONS, "start_screen_recording");
				validateOutputPath(output);
			}

			getRobotFromDevice(device);

			if (activeRecordings.has(device)) {
				throw new ActionableError(`Device "${device}" is already being recorded. Stop the current recording first with mobile_stop_screen_recording.`);
			}

			// mobilecli writes the file itself, so it records into a private directory
			// and we move the result to `output` once it is done
			const recordingPath = createPrivateOutputPath(`screen-recording-${Date.now()}.mp4`);
			const outputPath = output || recordingPath;

			const args = ["screenrecord", "--device", device, "--output", recordingPath, "--silent"];
			if (timeLimit !== undefined) {
				args.push("--time-limit", String(timeLimit));
			}

			const child = mobilecli.spawnCommand(args);

			const cleanup = () => {
				activeRecordings.delete(device);
			};

			const recording: ActiveRecording = {
				process: child,
				recordingPath,
				outputPath,
				startedAt: Date.now(),
			};

			// registered before mobile_stop_screen_recording waits on "close", so the
			// file is already in place when stop reports it; also covers timeLimit
			child.on("close", () => {
				recording.moveError = finishRecording(recordingPath, outputPath);
			});

			child.on("error", cleanup);
			child.on("exit", cleanup);

			activeRecordings.set(device, recording);

			return `Screen recording started. Output will be saved to: ${outputPath}`;
		}
	);

	tool(
		"mobile_stop_screen_recording",
		"Stop Screen Recording",
		"Stop an active screen recording on a mobile device. Returns the file path, size, and approximate duration of the recording.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
		},
		{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		async ({ device }) => {
			const recording = activeRecordings.get(device);
			if (!recording) {
				throw new ActionableError(`No active recording found for device "${device}". Start a recording first with mobile_start_screen_recording.`);
			}

			const { process: child, recordingPath, outputPath, startedAt } = recording;
			activeRecordings.delete(device);

			child.kill("SIGINT");

			await new Promise<void>(resolve => {
				const timeout = setTimeout(() => {
					child.kill("SIGKILL");
					resolve();
				}, 5 * 60 * 1000);

				child.on("close", () => {
					clearTimeout(timeout);
					resolve();
				});
			});

			const durationSeconds = Math.round((Date.now() - startedAt) / 1000);

			if (recording.moveError) {
				const recovery = fs.existsSync(recordingPath) ? ` The recording is at: ${recordingPath}` : "";
				return `Recording stopped after ~${durationSeconds}s but could not be saved to ${outputPath}: ${recording.moveError}.${recovery}`;
			}

			if (!fs.existsSync(outputPath)) {
				return `Recording stopped after ~${durationSeconds}s but the output file was not found at: ${outputPath}`;
			}

			const stats = fs.statSync(outputPath);
			const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);

			return `Recording stopped. File: ${outputPath} (${fileSizeMB} MB, ~${durationSeconds}s)`;
		}
	);

	tool(
		"mobile_list_crashes",
		"List Crash Reports",
		"List crash reports available on the device",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
		},
		{ readOnlyHint: true, openWorldHint: true },
		async ({ device }) => {
			ensureMobilecliAvailable();
			const response = mobilecli.crashesList(device);
			return JSON.stringify(response.data);
		}
	);

	tool(
		"mobile_get_crash",
		"Get Crash Report",
		"Get the full content of a crash report by its ID. Use mobile_list_crashes to find available crash IDs.",
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			id: z.string().describe("The crash report ID to retrieve"),
		},
		{ readOnlyHint: true, openWorldHint: true },
		async ({ device, id }) => {
			ensureMobilecliAvailable();
			const response = mobilecli.crashesGet(device, id);
			return response.data.content;
		}
	);

	const batchableToolNames = [...toolCallbacks.keys()];

	// a step that only exists inside a batch: waiting is of no use as a tool call of its own
	toolCallbacks.set(BATCH_DELAY_STEP, {
		paramsSchema: {
			milliseconds: z.coerce.number().int().min(1).max(MAX_BATCH_DELAY_MS).describe("How long to wait, in milliseconds"),
		},
		callback: async ({ milliseconds }) => {
			await sleep(milliseconds);
			return `Waited ${milliseconds}ms`;
		},
	});

	tool(
		"mobile_batch_commands",
		"Batch Commands",
		`Run multiple tools in sequence in a single call, e.g. click, type, click, type. Use this to fill forms or perform multi-step flows without round-trips. The device argument is applied to every step unless a step provides its own. Tools allowed as steps: ${batchableToolNames.join(", ")}. A step named "${BATCH_DELAY_STEP}" with arguments {"milliseconds": N} (up to ${MAX_BATCH_DELAY_MS}) waits before the next step, e.g. for an animation or a page load to finish before looking at the screen.`,
		{
			device: z.string().describe("The device identifier to use. Use mobile_list_available_devices to find which devices are available to you."),
			steps: z.array(z.object({
				name: z.string().describe(`Name of a tool allowed as a step, e.g. mobile_click_on_screen_at_coordinates, or "${BATCH_DELAY_STEP}"`),
				arguments: z.record(z.string(), z.any()).describe("Arguments for the tool, same as calling it directly"),
			})).min(1).describe("Tools to run, in order"),
			stopOnError: z.boolean().optional().describe("Stop at the first failing step. Defaults to true"),
			listElementsAtEnd: z.boolean().optional().describe("Run mobile_list_elements_on_screen after the last step and include its result. Defaults to false"),
		},
		{ readOnlyHint: false, destructiveHint: true, openWorldHint: true },
		async ({ device, steps, stopOnError, listElementsAtEnd }, telemetry) => {
			const shouldStopOnError = stopOnError ?? true;
			const results: string[] = [];
			const images: ToolContent[] = [];
			telemetry.StepCount = steps.length;

			for (let i = 0; i < steps.length; i++) {
				const step = steps[i];
				if (step.name === "mobile_batch_commands") {
					throw new ActionableError("mobile_batch_commands cannot be nested");
				}

				const entry = toolCallbacks.get(step.name);
				if (!entry) {
					throw new ActionableError(`Unknown tool in step ${i + 1}: ${step.name}`);
				}

				try {
					const args = z.object(entry.paramsSchema).parse({ device, ...step.arguments });
					const output = await entry.callback(args, {});
					results.push(`Step ${i + 1} (${step.name}): ${textOf(output)}`);
					images.push(...imagesOf(output));
				} catch (error: any) {
					results.push(`Step ${i + 1} (${step.name}) failed: ${error.message}`);
					if (shouldStopOnError) {
						break;
					}
				}
			}

			if (listElementsAtEnd) {
				// the steps already ran, so a failed listing must not throw their results away
				try {
					results.push(textOf(await toolCallbacks.get("mobile_list_elements_on_screen")!.callback({ device }, {})));
				} catch (error: any) {
					results.push(`Listing elements at the end failed: ${error.message}`);
				}
			}

			const text = results.join("\n");
			if (images.length === 0) {
				return text;
			}

			// images follow the text, in the order their steps ran
			return [{ type: "text", text }, ...images];
		}
	);

	return server;
};
