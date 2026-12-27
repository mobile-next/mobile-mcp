import { readFileSync, writeFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

import { AndroidDeviceManager } from "../src/android";

for (const method of ["getConnectedDevices", "getConnectedDevicesWithDetails"] as const) {
	test(`${method} logs a missing adb without failing device discovery`, ({}, testInfo) => {
		const log = testInfo.outputPath("server.log");
		const sdk = testInfo.outputPath("missing-sdk");
		writeFileSync(log, "");
		const env = process.env;
		process.env = { ...env, ANDROID_HOME: sdk, LOG_FILE: log };
		try {
			expect(new AndroidDeviceManager()[method]()).toEqual([]);
			const message = readFileSync(log, "utf8");
			expect(message).toContain("adb devices");
			expect(message).toContain("ENOENT");
			expect(message).toContain("ANDROID_HOME");
			expect(message).not.toContain(sdk);
		} finally {
			process.env = env;
		}
	});
}
