import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { ActionableError, LaunchAppOptions } from "./robot";

export function validatePackageName(packageName: string): void {
	// iOS bundle identifiers (which flow through this same "packageName" parameter
	// for launch/terminate) are allowed to contain hyphens per Apple's CFBundleIdentifier
	// format, e.g. "com.some-company.app".
	if (!/^[a-zA-Z0-9._-]+$/.test(packageName)) {
		throw new ActionableError(`Invalid package name: "${packageName}"`);
	}
}

// the legacy robots don't pass anything to the app process, only mobilecli does
export function rejectLaunchArgumentsAndEnvironment(options: LaunchAppOptions): void {
	const hasArguments = (options.arguments ?? []).length > 0;
	const hasEnvironment = Object.keys(options.environment ?? {}).length > 0;
	if (hasArguments || hasEnvironment) {
		throw new ActionableError("Launch arguments and environment are not supported with MOBILEMCP_LEGACY_ROBOT=1");
	}
}

export function validateLocale(locale: string): void {
	if (!/^[a-zA-Z0-9,\- ]+$/.test(locale)) {
		throw new ActionableError(`Invalid locale: "${locale}"`);
	}
}

// a url scheme per RFC 3986 section 3.1: a letter, then letters, digits, "+", "-" or "."
const URL_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

// url schemes are case-insensitive, but android matches an intent's scheme
// case-sensitively, so HTTPS://example.com would find no browser
export function withLowercaseScheme(url: string): string {
	return url.replace(URL_SCHEME, scheme => scheme.toLowerCase());
}

function resolveRoot(root: string): string {
	const resolved = path.resolve(root);

	try {
		return fs.realpathSync(resolved);
	} catch {
		return resolved;
	}
}

// the filesystem root, the home directory, or anything above it would make
// almost every file the user owns writable, so it is never an implicit root
function isTooBroadToAllow(dir: string): boolean {
	const resolvedDir = resolveRoot(dir);
	const home = resolveRoot(os.homedir());
	return resolvedDir === home || isPathUnderRoot(home, resolvedDir);
}

function getAllowedRoots(): string[] {
	const roots = [os.tmpdir()];

	if (!isTooBroadToAllow(process.cwd())) {
		roots.push(process.cwd());
	}


	// macOS /tmp is a symlink to /private/tmp, add both to be safe
	if (process.platform === "darwin") {
		roots.push("/tmp");
		roots.push("/private/tmp");
	}

	// Resolve symlinks so roots line up with resolveWithSymlinks() below. On macOS,
	// os.tmpdir() itself lives under /var/folders/..., and /var is a symlink to
	// /private/var, so without this the real temp directory never matches here.
	return roots.map(resolveRoot);
}

function isPathUnderRoot(filePath: string, root: string): boolean {
	const relative = path.relative(root, filePath);
	if (relative === "") {
		return false;
	}

	if (path.isAbsolute(relative)) {
		return false;
	}

	if (relative === ".." || relative.startsWith(`..${path.sep}`)) {
		return false;
	}

	return true;
}

export function validateFileExtension(filePath: string, allowedExtensions: string[], toolName: string): void {
	const ext = path.extname(filePath).toLowerCase();
	if (!allowedExtensions.includes(ext)) {
		throw new ActionableError(`${toolName} requires a ${allowedExtensions.join(", ")} file extension, got: "${ext || "(none)"}"`);
	}
}

// Ask the OS where the parent directory really is, instead of predicting it:
// realpathSync.native follows every symlink and `..` exactly as the write will
// (plain realpathSync collapses `..` lexically first, which a symlink can abuse).
// The final component is kept as-is - writeOutputFile and moveOutputFile rename
// over it, so a link there is replaced rather than followed.
function resolveOutputPath(filePath: string): string {
	const dir = path.dirname(filePath);
	let realDir: string;
	try {
		realDir = fs.realpathSync.native(dir);
	} catch (error: any) {
		if (error.code === "ELOOP") {
			throw new ActionableError(`"${filePath}" has too many levels of symbolic links.`);
		}

		throw new ActionableError(`"${dir}" does not exist or is not a directory.`);
	}

	return path.join(realDir, path.basename(filePath));
}

// returns the resolved path; write to it, not to `filePath`, so the file lands
// exactly where it was checked
export function validateOutputPath(filePath: string): string {
	const resolved = resolveOutputPath(filePath);
	const allowedRoots = getAllowedRoots();
	const isWindows = process.platform === "win32";

	const isAllowed = allowedRoots.some(root => {
		if (isWindows) {
			return isPathUnderRoot(resolved.toLowerCase(), root.toLowerCase());
		}

		return isPathUnderRoot(resolved, root);
	});

	if (!isAllowed) {
		const dir = path.dirname(resolved);
		throw new ActionableError(
			`"${dir}" is not in the list of allowed directories. Allowed directories: ${allowedRoots.join(", ")}.`
		);
	}

	return resolved;
}

// a sibling of `to` with an unguessable name, created with O_EXCL ("wx"), so a
// file or link planted there makes the write fail instead of redirecting it
function partialPathFor(to: string): string {
	return path.join(path.dirname(to), `.${path.basename(to)}.${randomBytes(8).toString("hex")}.partial`);
}

// write next to `filePath` and rename over it: rename replaces whatever sits at
// `filePath` (a symlink, a hard link, a regular file) instead of writing through
// it, so a link can never point the write at another file
export function writeOutputFile(filePath: string, data: string | Buffer): void {
	const partial = partialPathFor(filePath);
	const existing = fs.lstatSync(filePath, { throwIfNoEntry: false });
	try {
		// 0600 while half-written; a link at `filePath` is replaced, so only a
		// regular file there passes its mode on to the new file
		fs.writeFileSync(partial, data, { flag: "wx", mode: 0o600 });
		if (existing?.isFile()) {
			fs.chmodSync(partial, existing.mode & 0o777);
		}

		fs.renameSync(partial, filePath);
	} catch (error) {
		fs.rmSync(partial, { force: true });
		throw error;
	}
}

// a fresh 0700 directory nobody else can plant a symlink in, for files written
// by mobilecli rather than by us
export function createPrivateOutputPath(filename: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-mcp-"));
	return path.join(dir, filename);
}

// Windows can deny replacement while another process still has the previous
// video open. Retry only the rename, so a cross-volume copy runs just once.
async function renameRecording(from: string, to: string): Promise<void> {
	for (let attempt = 0; ; attempt++) {
		try {
			fs.renameSync(from, to);
			return;
		} catch (error: any) {
			const busy = error.code === "EBUSY" || error.code === "EPERM";
			if (process.platform !== "win32" || !busy || attempt >= 10 || !fs.lstatSync(to, { throwIfNoEntry: false })?.isFile()) {
				throw error;
			}
			await sleep(100);
		}
	}
}

// rename replaces a symlink at `to` instead of following it. Across filesystems
// rename fails with EXDEV, so copy next to `to` first (COPYFILE_EXCL refuses an
// existing path) and rename that over `to`, keeping `to` intact if the copy fails
export async function moveOutputFile(from: string, to: string): Promise<void> {
	try {
		await renameRecording(from, to);
		return;
	} catch (error: any) {
		if (error.code !== "EXDEV") {
			throw error;
		}
	}

	const partial = partialPathFor(to);
	try {
		await fs.promises.copyFile(from, partial, fs.constants.COPYFILE_EXCL);
		await renameRecording(partial, to);
	} catch (error) {
		fs.rmSync(partial, { force: true });
		throw error;
	}

	// The destination has already been replaced. A busy temporary copy
	// must not turn a successful save into a failed recording step.
	try {
		fs.rmSync(from, { force: true });
	} catch (error) {
		console.warn(`Recording saved to "${to}", but could not remove the temporary copy at "${from}": ${error}`);
	}
}

// A stopped writer can leave a nonempty file without its movie index. Walk
// only top-level MP4 box headers so the media payload never enters memory.
function hasMp4RecordingBoxes(file: string): boolean {
	const fd = fs.openSync(file, "r");
	try {
		const { size } = fs.fstatSync(fd);
		const header = Buffer.alloc(8);
		let movie = false;
		let media = false;
		for (let offset = 0; offset < size;) {
			if (fs.readSync(fd, header, 0, 8, offset) !== 8) {
				return false;
			}
			const type = header.toString("latin1", 4, 8);
			let length = header.readUInt32BE(0);
			let headerSize = 8;
			// 1 introduces a 64-bit size. 0 extends the box to the end of the file.
			if (length === 1) {
				if (fs.readSync(fd, header, 0, 8, offset + 8) !== 8) {
					return false;
				}
				headerSize = 16;
				length = Number(header.readBigUInt64BE());
			} else if (length === 0) {
				length = size - offset;
			}
			if (length < headerSize || length > size - offset) {
				return false;
			}
			if (length > headerSize) {
				movie ||= type === "moov";
				media ||= type === "mdat";
			}
			offset += length;
		}
		return movie && media;
	} finally {
		fs.closeSync(fd);
	}
}

// On Windows SIGINT terminates the CLI client immediately. The daemon then
// finishes muxing the video or pulling it from the emulator. Both writers
// deny rename while open, so probe the private file without moving it.
export async function finishCliRecording(
	recordingPath: string,
	outputPath: string,
	{ exitCode, waitForWriter }: { exitCode: number | null; waitForWriter: boolean },
	timeoutMs = 30000,
): Promise<string | undefined> {
	// On Unix even a manual stop reports the daemon's result through the CLI.
	// Even a complete-looking file must not replace the destination on failure.
	if (!waitForWriter && exitCode !== 0) {
		const reason = exitCode === null ? "terminated unexpectedly" : `returned exit code ${exitCode}`;
		return `mobilecli ${reason}` + (fs.existsSync(recordingPath) ? `. Check the recording at "${recordingPath}"` : "");
	}

	const deadline = Date.now() + timeoutMs;
	for (;;) {
		try {
			if (waitForWriter) {
				fs.renameSync(recordingPath, recordingPath);
			}
			if (!waitForWriter || fs.statSync(recordingPath).size > 0) {
				if (!hasMp4RecordingBoxes(recordingPath)) {
					return `mobilecli left an incomplete MP4 at "${recordingPath}"`;
				}
				break;
			}
		} catch (error: any) {
			if (!waitForWriter || (error.code !== "ENOENT" && error.code !== "EBUSY")) {
				return error.message;
			}
		}

		if (Date.now() >= deadline) {
			// The daemon may create this file after we stop waiting. It will no
			// longer be moved to the requested output.
			return `timed out waiting for mobilecli to finish writing the recording. Check later for a complete file at "${recordingPath}"`;
		}
		await sleep(100);
	}

	return finishRecording(recordingPath, outputPath);
}

// moves a finished recording from its private directory to the requested
// output; returns an error message when that fails, so stop can report it
export async function finishRecording(recordingPath: string, outputPath: string): Promise<string | undefined> {
	if (!fs.existsSync(recordingPath)) {
		return "mobilecli did not produce a recording";
	}

	if (recordingPath === outputPath) {
		return undefined;
	}

	try {
		await moveOutputFile(recordingPath, validateOutputPath(outputPath));
	} catch (error: any) {
		// Only report a saved recording once the writer has finished.
		return fs.existsSync(recordingPath) ? `${error.message}. The recording is at "${recordingPath}"` : error.message;
	}

	try {
		fs.rmdirSync(path.dirname(recordingPath));
	} catch {
		// The video is already saved. Leave a busy or nonempty directory alone.
	}
	return undefined;
}
