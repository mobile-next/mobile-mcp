import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
	validatePackageName,
	validateLocale,
	validateFileExtension,
	validateOutputPath,
	withLowercaseScheme,
	writeOutputFile,
	moveOutputFile,
	finishRecording,
	finishCliRecording,
	createPrivateOutputPath,
} from "../src/utils";

test.describe("utils", () => {

	// android resolves an intent's scheme case-sensitively, so HTTPS://example.com
	// finds no browser, although url schemes are case-insensitive
	test.describe("withLowercaseScheme", () => {
		test("should lowercase an upper-case scheme", () => {
			expect(withLowercaseScheme("HTTPS://EXAMPLE.COM")).toBe("https://EXAMPLE.COM");
		});

		test("should lowercase a mixed-case scheme and keep the case of the path", () => {
			expect(withLowercaseScheme("Http://example.com/Path?Q=A")).toBe("http://example.com/Path?Q=A");
		});

		test("should lowercase a custom scheme", () => {
			expect(withLowercaseScheme("MyApp://Screen/Two")).toBe("myapp://Screen/Two");
		});

		test("should leave a lower-case url unchanged", () => {
			expect(withLowercaseScheme("https://example.com/A")).toBe("https://example.com/A");
		});

		test("should leave a string without a scheme unchanged", () => {
			expect(withLowercaseScheme("Example.com/Path")).toBe("Example.com/Path");
		});
	});

	test.describe("validatePackageName", () => {
		test("should accept a standard android package name", () => {
			expect(() => validatePackageName("com.example.app")).not.toThrow();
		});

		test("should accept a package name containing an underscore", () => {
			expect(() => validatePackageName("com.example.my_app")).not.toThrow();
		});

		test("should accept an ios bundle id containing a hyphen", () => {
			// CFBundleIdentifier explicitly permits hyphens, e.g. "com.some-company.app"
			expect(() => validatePackageName("com.some-company.app")).not.toThrow();
		});

		test("should reject a package name containing a space", () => {
			expect(() => validatePackageName("com.example app")).toThrow();
		});

		test("should reject a package name containing shell metacharacters", () => {
			expect(() => validatePackageName("com.example.app; rm -rf /")).toThrow();
		});

		test("should reject an empty string", () => {
			expect(() => validatePackageName("")).toThrow();
		});
	});

	test.describe("validateLocale", () => {
		test("should accept a single locale", () => {
			expect(() => validateLocale("en-US")).not.toThrow();
		});

		test("should accept a comma-separated list of locales", () => {
			expect(() => validateLocale("en-US, fr-FR")).not.toThrow();
		});

		test("should reject a locale containing shell metacharacters", () => {
			expect(() => validateLocale("en-US; rm -rf /")).toThrow();
		});
	});

	test.describe("validateFileExtension", () => {
		test("should accept a matching extension", () => {
			expect(() => validateFileExtension("/tmp/screenshot.png", [".png"], "save_screenshot")).not.toThrow();
		});

		test("should be case-insensitive", () => {
			expect(() => validateFileExtension("/tmp/screenshot.PNG", [".png"], "save_screenshot")).not.toThrow();
		});

		test("should reject a non-matching extension", () => {
			expect(() => validateFileExtension("/tmp/screenshot.txt", [".png", ".jpg"], "save_screenshot")).toThrow();
		});

		test("should reject a missing extension", () => {
			expect(() => validateFileExtension("/tmp/screenshot", [".png"], "save_screenshot")).toThrow();
		});
	});

	test.describe("validateOutputPath", () => {
		test("should accept a path under the os temp directory", () => {
			const target = path.join(os.tmpdir(), "mobile-mcp-test-output.png");
			expect(() => validateOutputPath(target)).not.toThrow();
		});

		test("should accept a path under the current working directory", () => {
			const target = path.join(process.cwd(), "mobile-mcp-test-output.png");
			expect(() => validateOutputPath(target)).not.toThrow();
		});

		test("should reject a path outside of the allowed directories", () => {
			const outside = process.platform === "win32"
				? "C:\\Windows\\mobile-mcp-test-output.png"
				: "/etc/mobile-mcp-test-output.png";

			expect(() => validateOutputPath(outside)).toThrow();
		});

		test("should reject a path that escapes cwd via traversal", () => {
			// A single ".." isn't reliably outside every allowed root (cwd can end up
			// nested under os.tmpdir() in some environments). Climbing 32 levels always
			// bottoms out at the filesystem root, which can never be a descendant of cwd,
			// os.tmpdir(), or any other allowed root - regardless of where either lives.
			const escape = new Array(32).fill("..").join(path.sep);
			const target = path.join(process.cwd(), escape, "mobile-mcp-test-output.png");
			expect(() => validateOutputPath(target)).toThrow();
		});

		// some mcp hosts start the server from / or from the home directory, which
		// must not turn the whole disk or the whole home into an allowed root
		const whileRunningFrom = (dir: string, check: () => void) => {
			const original = process.cwd();
			process.chdir(dir);
			try {
				check();
			} finally {
				process.chdir(original);
			}
		};

		test("should reject a path in the home directory when started from the home directory", () => {
			whileRunningFrom(os.homedir(), () => {
				expect(() => validateOutputPath(path.join(os.homedir(), "mobile-mcp-test-output.png"))).toThrow();
			});
		});

		test("should reject a path anywhere on disk when started from the filesystem root", () => {
			const root = path.parse(process.cwd()).root;
			whileRunningFrom(root, () => {
				expect(() => validateOutputPath(path.join(os.homedir(), "mobile-mcp-test-output.png"))).toThrow();
			});
		});

		test("should accept a filename starting with two dots", () => {
			const target = path.join(os.tmpdir(), "..mobile-mcp-test-output.png");
			expect(() => validateOutputPath(target)).not.toThrow();
		});

		test("should reject a path whose parent directory does not exist", () => {
			const target = path.join(os.tmpdir(), `mobile-mcp-missing-${process.pid}`, "out.png");
			expect(() => validateOutputPath(target)).toThrow(/does not exist/);
		});

		test("should still accept the temp directory when started from the home directory", () => {
			whileRunningFrom(os.homedir(), () => {
				expect(() => validateOutputPath(path.join(os.tmpdir(), "mobile-mcp-test-output.png"))).not.toThrow();
			});
		});
	});

	// the output path is checked by the directory the OS really resolves it to, and
	// the write goes to that same resolved path - so nothing the check saw can differ
	// from where the file lands (see #296, #377, #506, #507, #509 and #572)
	test.describe("validateOutputPath symlinks", () => {
		let nameCounter = 0;
		const uniqueName = (suffix: string): string => `mobile-mcp-symlink-${process.pid}-${Date.now()}-${nameCounter++}${suffix}`;

		const createSymlink = (target: string, suffix = ".png"): string => {
			const link = path.join(process.cwd(), uniqueName(suffix));
			fs.rmSync(link, { force: true });
			fs.symlinkSync(target, link);
			return link;
		};

		const createDirectoryOutsideAllowedRoots = (): string => fs.mkdtempSync(path.join(os.homedir(), ".mobile-mcp-outside-"));
		const createDirectoryInsideTemp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "mobile-mcp-inside-"));
		const remove = (...paths: string[]) => paths.forEach(p => fs.rmSync(p, { recursive: true, force: true }));

		// windows needs privileges to create a symlink, so this only runs where the
		// behaviour it guards can be exercised
		test.skip(process.platform === "win32", "creating a symlink needs elevated rights on windows");

		test("should return the real location when the parent directory is a symlink into an allowed directory", () => {
			const inside = createDirectoryInsideTemp();
			const link = createSymlink(inside, "");
			try {
				expect(validateOutputPath(path.join(link, "out.png"))).toBe(path.join(fs.realpathSync(inside), "out.png"));
			} finally {
				remove(link, inside);
			}
		});

		test("should reject a path whose parent directory is a symlink outside the allowed directories", () => {
			const outside = createDirectoryOutsideAllowedRoots();
			const link = createSymlink(outside, "");
			try {
				expect(() => validateOutputPath(path.join(link, "escaped.png"))).toThrow(/not in the list of allowed directories/);
			} finally {
				remove(link, outside);
			}
		});

		test("should reject a new subdirectory under a symlink that points outside the allowed directories", () => {
			const outside = createDirectoryOutsideAllowedRoots();
			const link = createSymlink(outside, "");
			try {
				expect(() => validateOutputPath(path.join(link, "new-subdir", "escaped.png"))).toThrow();
			} finally {
				remove(link, outside);
			}
		});

		test("should reject a path under a dangling directory symlink", () => {
			const link = createSymlink(path.join(path.sep, "mobile-mcp-outside", "missing-dir"), "");
			try {
				expect(() => validateOutputPath(path.join(link, "escaped.png"))).toThrow();
			} finally {
				remove(link);
			}
		});

		test("should reject a symlink cycle in the parent directory", () => {
			const first = path.join(process.cwd(), uniqueName(""));
			const second = createSymlink(path.basename(first), "");
			fs.symlinkSync(path.basename(second), first);
			try {
				expect(() => validateOutputPath(path.join(first, "escaped.png"))).toThrow(/too many levels of symbolic links/);
			} finally {
				remove(first, second);
			}
		});

		// with `pivot` -> <outside>/child, the OS reads `pivot/../exports` as
		// <outside>/exports; collapsing the `..` first wrongly sees <cwd>/exports
		test("should reject a .. that climbs out of a symlink pointing outside the allowed directories", () => {
			const outside = createDirectoryOutsideAllowedRoots();
			fs.mkdirSync(path.join(outside, "child"));
			fs.mkdirSync(path.join(outside, "exports"));
			const pivot = createSymlink(path.join(outside, "child"), "");
			try {
				const throughPivot = [pivot, "..", "exports", "out.png"].join(path.sep);
				expect(() => validateOutputPath(throughPivot)).toThrow(/not in the list of allowed directories/);
			} finally {
				remove(pivot, outside);
			}
		});

		test("should keep a final-component symlink pointing outside as the destination, so the write replaces the link", () => {
			const outside = createDirectoryOutsideAllowedRoots();
			const victim = path.join(outside, "victim.png");
			fs.writeFileSync(victim, "ORIGINAL");
			const link = createSymlink(victim);
			try {
				const destination = validateOutputPath(link);
				writeOutputFile(destination, "SCREENSHOT");

				expect(fs.readFileSync(victim, "utf8")).toBe("ORIGINAL");
				expect(fs.lstatSync(link).isSymbolicLink()).toBe(false);
				expect(fs.readFileSync(link, "utf8")).toBe("SCREENSHOT");
			} finally {
				remove(link, outside);
			}
		});

		test("should accept a path through the /tmp symlink on macOS", () => {
			test.skip(process.platform !== "darwin", "/tmp is a symlink only on macOS");
			expect(validateOutputPath("/tmp/mobile-mcp-test-output.png")).toBe("/private/tmp/mobile-mcp-test-output.png");
		});
	});

	// a link can be planted at the output path, before or after validateOutputPath,
	// so the write must replace whatever is there instead of writing through it
	test.describe("writeOutputFile", () => {
		test.skip(process.platform === "win32", "creating a symlink needs elevated rights on windows");

		const uniqueTempPath = (name: string): string => path.join(os.tmpdir(), `mobile-mcp-${process.pid}-${Date.now()}-${name}`);

		const expectRegularFileWith = (filePath: string, content: string) => {
			expect(fs.lstatSync(filePath).isSymbolicLink()).toBe(false);
			expect(fs.statSync(filePath).nlink).toBe(1);
			expect(fs.readFileSync(filePath, "utf8")).toBe(content);
		};

		test("should not write through a symlink planted after the path was validated", () => {
			const victim = uniqueTempPath("victim.txt");
			const output = uniqueTempPath("output.log");
			fs.writeFileSync(victim, "ORIGINAL");
			try {
				validateOutputPath(output);
				fs.symlinkSync(victim, output);

				writeOutputFile(output, "OVERWRITTEN");

				expect(fs.readFileSync(victim, "utf8")).toBe("ORIGINAL");
				expectRegularFileWith(output, "OVERWRITTEN");
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(victim, { force: true });
			}
		});

		test("should not write through a hard link at the output path", () => {
			const victim = uniqueTempPath("victim.txt");
			const output = uniqueTempPath("shot.png");
			fs.writeFileSync(victim, "ORIGINAL");
			fs.linkSync(victim, output);
			try {
				validateOutputPath(output);

				writeOutputFile(output, "OVERWRITTEN");

				expect(fs.readFileSync(victim, "utf8")).toBe("ORIGINAL");
				expectRegularFileWith(output, "OVERWRITTEN");
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(victim, { force: true });
			}
		});

		test("should replace an existing output file", () => {
			const output = uniqueTempPath("existing.log");
			fs.writeFileSync(output, "OLD CONTENT THAT IS LONGER");
			try {
				writeOutputFile(output, "NEW");
				expectRegularFileWith(output, "NEW");
			} finally {
				fs.rmSync(output, { force: true });
			}
		});

		const permissionsOf = (filePath: string): number => fs.statSync(filePath).mode & 0o777;

		test("should keep the permissions of the file it replaces", () => {
			const output = uniqueTempPath("existing-mode.log");
			fs.writeFileSync(output, "OLD");
			fs.chmodSync(output, 0o640);
			try {
				writeOutputFile(output, "NEW");
				expect(permissionsOf(output)).toBe(0o640);
			} finally {
				fs.rmSync(output, { force: true });
			}
		});

		test("should create a new file readable only by its owner", () => {
			const output = uniqueTempPath("new-mode.log");
			try {
				writeOutputFile(output, "NEW");
				expect(permissionsOf(output)).toBe(0o600);
			} finally {
				fs.rmSync(output, { force: true });
			}
		});

		test("should leave no partial file behind when the write fails", () => {
			const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-mcp-"));
			const output = path.join(dir, "output.log");
			fs.mkdirSync(output);
			try {
				expect(() => writeOutputFile(output, "DATA")).toThrow();
				expect(fs.readdirSync(dir)).toEqual(["output.log"]);
			} finally {
				fs.rmSync(dir, { recursive: true, force: true });
			}
		});

		test("should write a regular file", () => {
			const output = uniqueTempPath("regular.log");
			try {
				writeOutputFile(output, "HELLO");
				expect(fs.readFileSync(output, "utf8")).toBe("HELLO");
			} finally {
				fs.rmSync(output, { force: true });
			}
		});
	});

	// screen recordings are written by mobilecli, so they land in a private
	// directory first and are moved to the requested output afterwards
	test.describe("moveOutputFile", () => {
		test.skip(process.platform === "win32", "creating a symlink needs elevated rights on windows");

		const uniqueTempPath = (name: string): string => path.join(os.tmpdir(), `mobile-mcp-${process.pid}-${Date.now()}-${name}`);

		test("should not move a recording through a symlink planted at the output path", async () => {
			const victim = uniqueTempPath("victim.txt");
			const recording = uniqueTempPath("recording.mp4");
			const output = uniqueTempPath("output.mp4");
			fs.writeFileSync(victim, "ORIGINAL");
			fs.writeFileSync(recording, "VIDEO");
			fs.symlinkSync(victim, output);
			try {
				await moveOutputFile(recording, output);

				expect(fs.readFileSync(victim, "utf8")).toBe("ORIGINAL");
				expect(fs.lstatSync(output).isSymbolicLink()).toBe(false);
				expect(fs.readFileSync(output, "utf8")).toBe("VIDEO");
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(recording, { force: true });
				fs.rmSync(victim, { force: true });
			}
		});

		test("should move a recording to a new output path", async () => {
			const recording = uniqueTempPath("recording.mp4");
			const output = uniqueTempPath("output.mp4");
			fs.writeFileSync(recording, "VIDEO");
			try {
				await moveOutputFile(recording, output);

				expect(fs.readFileSync(output, "utf8")).toBe("VIDEO");
				expect(fs.existsSync(recording)).toBe(false);
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(recording, { force: true });
			}
		});
	});

	test.describe("finishRecording", () => {
		const uniqueTempPath = (name: string): string => path.join(os.tmpdir(), `mobile-mcp-${process.pid}-${Date.now()}-${name}`);

		const box = (type: string, contents: string, size = contents.length + 8): Buffer => {
			const header = Buffer.alloc(8);
			header.writeUInt32BE(size);
			header.write(type, 4);
			return Buffer.concat([header, Buffer.from(contents)]);
		};
		const stopped = { waitForWriter: true, exitCode: null };
		const movie = box("moov", "index");
		const media = box("mdat", "video");

		for (const acrossVolumes of [false, true]) {
			test(`a briefly locked Windows destination can be replaced ${acrossVolumes ? "across volumes" : "on the same volume"}`, async () => {
				test.skip(process.platform !== "win32", "Windows sharing violations");
				const recording = createPrivateOutputPath("recording.mp4");
				const output = uniqueTempPath("existing.mp4");
				const video = Buffer.concat([movie, media]);
				fs.writeFileSync(recording, video);
				fs.writeFileSync(output, "OLD");
				const rename = fs.renameSync;
				const attempts: string[] = [];
				try {
					fs.renameSync = (from, to) => {
						if (to === output) {
							if (acrossVolumes && from === recording) {
								throw Object.assign(new Error("cross-device link"), { code: "EXDEV" });
							}
							attempts.push(String(from));
							expect(fs.readFileSync(output, "utf8")).toBe("OLD");
							if (attempts.length === 1) {
								throw Object.assign(new Error("sharing violation"), { code: acrossVolumes ? "EBUSY" : "EPERM" });
							}
						}
						rename(from, to);
					};
					expect(await finishCliRecording(recording, output, stopped)).toBeUndefined();
					expect(attempts).toHaveLength(2);
					expect(attempts[1]).toBe(attempts[0]);
					expect(fs.readFileSync(output)).toEqual(video);
				} finally {
					fs.renameSync = rename;
					fs.rmSync(output, { force: true });
					fs.rmSync(path.dirname(recording), { recursive: true, force: true });
				}
			});
		}

		test("a time-limited recording only replaces the previous output after a successful exit with a complete file", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const output = uniqueTempPath("previous.mp4");
			const complete = Buffer.concat([movie, media]);
			const exited = { waitForWriter: false, exitCode: 0 };
			try {
				fs.writeFileSync(output, "PREVIOUS");
				fs.writeFileSync(recording, complete);
				expect(await finishCliRecording(recording, output, { waitForWriter: false, exitCode: 1 })).toContain("exit code 1");
				expect(fs.readFileSync(output, "utf8")).toBe("PREVIOUS");
				expect(fs.readFileSync(recording)).toEqual(complete);

				fs.writeFileSync(recording, media);
				expect(await finishCliRecording(recording, output, exited)).toContain("incomplete MP4");
				expect(fs.readFileSync(output, "utf8")).toBe("PREVIOUS");

				fs.writeFileSync(recording, complete);
				expect(await finishCliRecording(recording, output, exited)).toBeUndefined();
				expect(fs.readFileSync(output)).toEqual(complete);
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("leaves incomplete recordings in place without replacing the previous output", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const output = uniqueTempPath("previous.mp4");
			fs.writeFileSync(output, "PREVIOUS");
			try {
				for (const data of [
					movie, media, box("mdat", "contains moov text"),
					Buffer.concat([media, movie.subarray(0, -1)]),
					Buffer.concat([movie, media.subarray(0, -1)]),
					Buffer.concat([movie, box("mdat", "")]),
					Buffer.concat([movie, box("mdat", "", 1)]),
				]) {
					fs.writeFileSync(recording, data);
					const error = await finishCliRecording(recording, output, stopped);
					expect(error).toContain("incomplete MP4");
					expect(error).toContain(recording);
					expect(fs.readFileSync(output, "utf8")).toBe("PREVIOUS");
					expect(fs.readFileSync(recording)).toEqual(data);
					expect(await finishCliRecording(recording, recording, stopped)).toContain("incomplete MP4");
				}
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("accepts a leading index and media with a 64-bit size or extending to EOF", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const extendedSize = Buffer.alloc(8);
			extendedSize.writeBigUInt64BE(21n);
			try {
				for (const data of [box("mdat", "video", 0), Buffer.concat([box("mdat", "", 1), extendedSize, Buffer.from("video")])]) {
					fs.writeFileSync(recording, Buffer.concat([box("free", ""), movie, data]));
					expect(await finishCliRecording(recording, recording, stopped)).toBeUndefined();
				}
			} finally {
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("waits for the daemon to create the recording after the Windows CLI exits", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const output = uniqueTempPath("output.mp4");
			fs.writeFileSync(output, "OLD");
			try {
				const finished = finishCliRecording(recording, output, stopped);
				expect(fs.readFileSync(output, "utf8")).toBe("OLD");
				const video = Buffer.concat([media, movie]);
				fs.writeFileSync(recording, video);
				expect(await finished).toBeUndefined();
				expect(fs.readFileSync(output)).toEqual(video);
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("waits for the writer to release a recording even without a custom output", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			fs.writeFileSync(recording, Buffer.concat([movie, media]));
			const rename = fs.renameSync;
			let attempts = 0;
			fs.renameSync = (from, to) => {
				if (from === recording && ++attempts === 1) {
					throw Object.assign(new Error("sharing violation"), { code: "EBUSY" });
				}
				rename(from, to);
			};
			try {
				expect(await finishCliRecording(recording, recording, stopped)).toBeUndefined();
				expect(attempts).toBe(2);
			} finally {
				fs.renameSync = rename;
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		for (const state of ["missing", "empty"]) {
			test(`reports the private path when the recording is ${state} at timeout`, async () => {
				const recording = createPrivateOutputPath("recording.mp4");
				const output = uniqueTempPath("output.mp4");
				fs.writeFileSync(output, "OLD");
				if (state === "empty") {
					fs.writeFileSync(recording, "");
				}
				try {
					const error = await finishCliRecording(recording, output, stopped, 0);
					expect(error).toContain("timed out");
					expect(error).toContain(recording);
					expect(error).not.toContain("The recording is at");
					fs.writeFileSync(recording, "LATE");
					expect(fs.readFileSync(output, "utf8")).toBe("OLD");
				} finally {
					fs.rmSync(output, { force: true });
					fs.rmSync(path.dirname(recording), { recursive: true, force: true });
				}
			});
		}

		// rename fails with EXDEV when the private directory and the output live on
		// different filesystems; simulate that and a copy that fails halfway
		const whileRenameCrossesFilesystemsAndCopyFails = async (check: () => Promise<void>) => {
			const originalRename = fs.renameSync;
			const originalCopy = fs.copyFileSync;
			fs.renameSync = () => {
				throw Object.assign(new Error("cross-device link not permitted"), { code: "EXDEV" });
			};
			fs.copyFileSync = () => {
				throw new Error("disk full");
			};
			try {
				await check();
			} finally {
				fs.renameSync = originalRename;
				fs.copyFileSync = originalCopy;
			}
		};

		test("should report a failure when mobilecli never created the recording", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const output = uniqueTempPath("previous.mp4");
			fs.writeFileSync(output, "PREVIOUS RECORDING");
			try {
				expect(await finishRecording(recording, output)).toBeDefined();
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("should remove the private directory after moving the recording", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const output = uniqueTempPath("output.mp4");
			fs.writeFileSync(recording, "VIDEO");
			try {
				expect(await finishRecording(recording, output)).toBeUndefined();
				expect(fs.readFileSync(output, "utf8")).toBe("VIDEO");
				expect(fs.existsSync(path.dirname(recording))).toBe(false);
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("a nonempty temporary directory does not invalidate a saved recording", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const sibling = path.join(path.dirname(recording), "other.txt");
			const output = uniqueTempPath("output.mp4");
			try {
				fs.writeFileSync(recording, "VIDEO");
				fs.writeFileSync(sibling, "KEEP");
				expect(await finishRecording(recording, output)).toBeUndefined();
				expect(fs.readFileSync(output, "utf8")).toBe("VIDEO");
				expect(fs.readFileSync(sibling, "utf8")).toBe("KEEP");
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("a busy temporary copy does not invalidate a recording saved across filesystems", async () => {
			const recording = createPrivateOutputPath("recording.mp4");
			const output = uniqueTempPath("existing.mp4");
			fs.writeFileSync(recording, "VIDEO");
			fs.writeFileSync(output, "EXISTING");
			const rename = fs.renameSync;
			const remove = fs.rmSync;
			try {
				fs.renameSync = (from, to) => {
					if (from === recording) {
						throw Object.assign(new Error("cross-device link"), { code: "EXDEV" });
					}
					rename(from, to);
				};
				fs.rmSync = (file, options) => {
					if (file === recording) {
						throw Object.assign(new Error("file busy"), { code: "EBUSY" });
					}
					remove(file, options);
				};
				expect(await finishRecording(recording, output)).toBeUndefined();
				expect(fs.readFileSync(output, "utf8")).toBe("VIDEO");
				expect(fs.readFileSync(recording, "utf8")).toBe("VIDEO");
			} finally {
				fs.renameSync = rename;
				fs.rmSync = remove;
				fs.rmSync(output, { force: true });
				fs.rmSync(path.dirname(recording), { recursive: true, force: true });
			}
		});

		test("should keep the existing output when a cross-filesystem copy fails", async () => {
			const recording = uniqueTempPath("recording.mp4");
			const output = uniqueTempPath("existing.mp4");
			fs.writeFileSync(recording, "VIDEO");
			fs.writeFileSync(output, "EXISTING");
			try {
				await whileRenameCrossesFilesystemsAndCopyFails(async () => {
					await expect(moveOutputFile(recording, output)).rejects.toThrow("disk full");
				});
				expect(fs.readFileSync(output, "utf8")).toBe("EXISTING");
				expect(fs.readFileSync(recording, "utf8")).toBe("VIDEO");
			} finally {
				fs.rmSync(output, { force: true });
				fs.rmSync(recording, { force: true });
			}
		});
	});
});
