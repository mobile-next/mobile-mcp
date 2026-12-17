import { defineConfig } from "@playwright/test";
import type { DeviceOptions } from "./fixtures";

// drives the built server (npm run build) against the devices attached to this machine
export default defineConfig<DeviceOptions>({
	testDir: ".",
	testMatch: "*.e2e.ts",
	outputDir: "../test-results",
	workers: 1,
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	timeout: 180_000,
	reporter: "list",
	projects: [
		{ name: "android-real", use: { platform: "android", deviceType: "real" } },
		{ name: "android-emulator", use: { platform: "android", deviceType: "emulator" } },
		{ name: "ios-real", use: { platform: "ios", deviceType: "real" } },
		{ name: "ios-simulator", use: { platform: "ios", deviceType: "simulator" } },
	],
});
