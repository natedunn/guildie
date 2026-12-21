// macOS self-update for the unsigned (ad-hoc signed) app. electron-updater's
// MacUpdater goes through Squirrel.Mac, which only installs updates signed
// with a Developer ID, so until the app is signed it updates itself:
//
// 1. Read latest-mac.yml from the repo's Latest release (electron-builder
//    writes it next to Guildie-mac-universal.zip).
// 2. If it's newer, download the zip into userData/update, check its sha512
//    against the yml, unzip it with ditto and check the app inside (bundle id,
//    version, the bundled addon, that this macOS can run it, its signature).
//    A running app signed with a Developer ID only takes an update signed by
//    the same team; the sha512 comes from the same release as the zip, so for
//    an unsigned app it only catches a broken download.
// 3. When Guildie quits (or "Restart to update"), a detached script swaps the
//    new Guildie.app in and keeps the old one until the new one has started
//    well (src/mac-swap.ts).
//
// It emits electron-updater's events, so src/updater.ts drives both the same
// way. No Electron import here: the tests run it under plain Node, and
// updater.ts hands in what it needs from Electron. Once the app is signed for
// real (README.md, "Signing the macOS app"), electron-updater can take over.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Log } from "@guildie/sync";
import { detached, markInstalling, rejectedVersion, SWAP_SCRIPT } from "./mac-swap.ts";

const run = promisify(execFile);

/** The feed is a small file: no answer by then is a failed check. */
const FEED_TIMEOUT_MS = 30_000;
/** A download that hasn't moved for this long has stalled (the whole of it may take as long as it takes). */
const STALL_TIMEOUT_MS = 60_000;

/** Same release electron-updater reads on Windows and Linux: the repo's Latest one. */
export const MAC_FEED = "https://github.com/natedunn/guildie/releases/latest/download/latest-mac.yml";
export const BUNDLE_ID = "club.guildie.desktop";

export type UpdateFile = { url: string; sha512: string; size?: number };
export type UpdateInfo = { version: string; files: UpdateFile[]; path?: string; sha512?: string };

const unquote = (value: string) => {
	const v = value.trim();
	if (v.length >= 2 && ((v[0] === "'" && v.endsWith("'")) || (v[0] === '"' && v.endsWith('"')))) return v.slice(1, -1);
	return v;
};

/**
 * Reads the few fields of electron-builder's latest-mac.yml the updater uses:
 * `version`, the `files` list (url, sha512, size) and the older top-level
 * `path` / `sha512`. Not a YAML parser: just that file's shape.
 */
export function parseUpdateInfo(text: string): UpdateInfo {
	const info: Partial<UpdateInfo> & { files: UpdateFile[] } = { files: [] };
	let inFiles = false;
	let file: Partial<UpdateFile> | undefined;
	const addFile = () => {
		if (file?.url && file.sha512) info.files.push(file as UpdateFile);
		file = undefined;
	};
	for (const raw of text.split(/\r?\n/)) {
		if (!raw.trim() || raw.trimStart().startsWith("#")) continue;
		const top = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
		if (top) {
			addFile();
			const [, key, value] = top;
			inFiles = key === "files" && value.trim() === "";
			if (key === "version") info.version = unquote(value);
			else if (key === "path") info.path = unquote(value);
			else if (key === "sha512") info.sha512 = unquote(value);
			continue;
		}
		if (!inFiles) continue;
		const item = /^\s+(-\s+)?([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
		if (!item) continue;
		const [, dash, key, value] = item;
		if (dash) {
			addFile();
			file = {};
		}
		if (!file) continue;
		if (key === "url") file.url = unquote(value);
		else if (key === "sha512") file.sha512 = unquote(value);
		else if (key === "size") file.size = Number(unquote(value)) || undefined;
	}
	addFile();
	if (!info.version || !/^\d+\.\d+\.\d+/.test(info.version)) throw new Error("latest-mac.yml has no version");
	return info as UpdateInfo;
}

/** The zip in the release (what the updater installs), or undefined when there's none. */
export function pickZip(info: UpdateInfo): UpdateFile | undefined {
	const zip = info.files.find((f) => f.url.toLowerCase().endsWith(".zip"));
	if (zip) return zip;
	if (info.path?.toLowerCase().endsWith(".zip") && info.sha512) return { url: info.path, sha512: info.sha512 };
	return undefined;
}

/** Semver order of a and b (1.2.3, 1.2.3-beta.1; build metadata ignored): negative, 0 or positive. */
export function compareSemver(a: string, b: string): number {
	const split = (v: string) => {
		const [core, pre] = v.trim().replace(/^v/, "").split("+")[0].split(/-(.*)/s);
		return { core: core.split(".").map((n) => Number.parseInt(n, 10) || 0), pre: pre ? pre.split(".") : [] };
	};
	const x = split(a);
	const y = split(b);
	for (let i = 0; i < 3; i++) {
		const d = (x.core[i] ?? 0) - (y.core[i] ?? 0);
		if (d) return d;
	}
	// A release is newer than its pre-releases.
	if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
	for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
		const p = x.pre[i];
		const q = y.pre[i];
		if (p === undefined) return -1;
		if (q === undefined) return 1;
		if (p === q) continue;
		const pn = /^\d+$/.test(p);
		const qn = /^\d+$/.test(q);
		if (pn && qn) return Number(p) - Number(q);
		if (pn) return -1;
		if (qn) return 1;
		return p < q ? -1 : 1;
	}
	return 0;
}

/** The .app bundle the running executable is in (…/Guildie.app/Contents/MacOS/Guildie), if any. */
export function appBundleOf(execPath: string): string | undefined {
	return /^(\/.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(execPath)?.[1];
}

/**
 * Why this copy can't replace itself, or undefined when it can. `writable`:
 * whether the bundle and the folder it's in can be written.
 */
export function macUpdateBlocker(bundle: string | undefined, writable: boolean): string | undefined {
	if (!bundle) return "not running from an .app bundle";
	// Gatekeeper runs a quarantined app that wasn't moved from where it was
	// opened from a random read-only copy; moving it (to Applications) fixes it.
	if (bundle.includes("/AppTranslocation/"))
		return "macOS is running it from a temporary copy (App Translocation); move Guildie to Applications";
	if (bundle.startsWith("/Volumes/") && !writable)
		return "running from the disk image; drag Guildie to Applications and open it from there";
	if (!writable) return `can't write to ${dirname(bundle)}`;
	return undefined;
}

/** What an app signed by this Developer ID team satisfies (codesign -R). */
export const teamRequirement = (team: string) => `=anchor apple generic and certificate leaf[subject.OU] = "${team}"`;

/** The TeamIdentifier in `codesign -dv`'s output; undefined for an ad-hoc signature ("not set"). */
export function parseTeamId(output: string): string | undefined {
	return /^TeamIdentifier=([A-Z0-9]+)$/m.exec(output)?.[1];
}

/** Who signed an app: its Developer ID team, or undefined when it's ad-hoc signed or not signed. */
export async function codesignTeam(app: string): Promise<string | undefined> {
	try {
		// codesign describes to stderr.
		return parseTeamId((await run("/usr/bin/codesign", ["-dv", app])).stderr);
	} catch (e) {
		if (/not signed at all/.test((e as { stderr?: string }).stderr ?? "")) return undefined;
		throw e;
	}
}

/** Throws unless the app's signature is whole (ad-hoc counts) and, given a requirement, meets it. */
export async function codesignVerify(app: string, requirement?: string) {
	await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", ...(requirement ? ["-R", requirement] : []), app]);
}

export type MacUpdaterOptions = {
	/** The running version (__VERSION__). */
	currentVersion: string;
	/** The running Guildie.app, the one replaced. */
	bundle: string;
	/** Where downloads go (userData/update); emptied at start. */
	workDir: string;
	/** Where the swap keeps its notes (userData/update-state, src/mac-swap.ts). */
	stateDir: string;
	/** This Mac's macOS version (process.getSystemVersion()). */
	systemVersion: string;
	/** guildie.log, for the swap script's lines. */
	logFile: string;
	feedUrl?: string;
	fetch: typeof fetch;
	log: Log;
	/** Registers the install for when the app quits (Electron's will-quit). */
	onQuit: (install: () => void) => void;
	/** Quits the app (app.quit). */
	quit: () => void;
	/** Reads a key from an Info.plist; plutil by default. */
	readPlist?: (plist: string, key: string) => Promise<string>;
	/** Unzips; ditto by default (keeps the bundle's symlinks, permissions and signature). */
	unzip?: (zip: string, into: string) => Promise<void>;
	/** Who signed an app (codesignTeam). */
	teamOf?: (app: string) => Promise<string | undefined>;
	/** Checks an app's signature (codesignVerify). */
	verifySignature?: (app: string, requirement?: string) => Promise<void>;
	/** Starts the swap script; a detached /bin/sh by default. Returns its pid. */
	spawnInstaller?: (script: string, args: string[]) => number | undefined;
	stallTimeoutMs?: number;
	/** The running process, which the script waits on. */
	pid?: number;
};

/**
 * Deletes a folder with an app in it, now. Electron's fs takes app.asar for a
 * folder unless it's told not to (process.noAsar), and would leave it there.
 */
function emptyDir(path: string) {
	const electron = process as NodeJS.Process & { noAsar?: boolean };
	const before = electron.noAsar;
	electron.noAsar = true;
	try {
		rmSync(path, { recursive: true, force: true });
	} finally {
		electron.noAsar = before;
	}
}

const plutil = async (plist: string, key: string) =>
	(await run("plutil", ["-extract", key, "raw", "-o", "-", plist])).stdout.trim();
const ditto = async (zip: string, into: string) => {
	await run("ditto", ["-x", "-k", zip, into]);
};

/**
 * Checks, downloads and installs updates; events as electron-updater's:
 * checking-for-update, update-available, download-progress ({ percent }),
 * update-not-available, update-downloaded, error.
 */
export class MacUpdater extends EventEmitter {
	private readonly o: MacUpdaterOptions;
	private readonly feed: string;
	/** The checked, unzipped update waiting for a quit. */
	private downloaded: { version: string; app: string; requirement?: string } | undefined;
	private downloading: string | undefined;
	/** A version that downloaded fine but can't be installed here, and why: not downloaded again. */
	private refused: { version: string; error: Error } | undefined;
	private relaunch = false;
	private installing = false;

	constructor(options: MacUpdaterOptions) {
		super();
		this.o = options;
		this.feed = options.feedUrl ?? MAC_FEED;
		// What's left from a previous run (a download cut short, an update
		// already installed) is never needed again.
		emptyDir(options.workDir);
		options.onQuit(() => this.install());
	}

	/** Resolves once the check is done; a download carries on in the background. */
	async checkForUpdates(): Promise<void> {
		this.emit("checking-for-update");
		let info: UpdateInfo;
		try {
			const res = await this.o.fetch(this.feed, { cache: "no-store", signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
			if (!res.ok) throw new Error(`latest-mac.yml: HTTP ${res.status}`);
			info = parseUpdateInfo(await res.text());
		} catch (e) {
			this.emit("error", e instanceof Error ? e : new Error(String(e)));
			return;
		}
		if (compareSemver(info.version, this.o.currentVersion) <= 0) {
			this.emit("update-not-available", { version: info.version });
			return;
		}
		// It was installed here once and wouldn't start (src/mac-swap.ts): wait for the next one.
		if (rejectedVersion(this.o.stateDir) === info.version) {
			this.o.log(`Update: ${info.version} didn't start on this Mac before; waiting for a newer version`);
			this.emit("update-not-available", { version: info.version });
			return;
		}
		if (this.refused?.version === info.version) {
			this.emit("error", this.refused.error);
			return;
		}
		if (this.downloaded?.version === info.version) {
			this.emit("update-downloaded", { version: info.version });
			return;
		}
		if (this.downloading === info.version) return;
		this.emit("update-available", { version: info.version });
		this.downloading = info.version;
		void this.download(info)
			.catch((e: unknown) => {
				emptyDir(this.o.workDir);
				this.emit("error", e instanceof Error ? e : new Error(String(e)));
			})
			.finally(() => {
				this.downloading = undefined;
			});
	}

	/** "Restart to update": quit now; the update goes in and Guildie opens again. */
	quitAndInstall() {
		this.relaunch = true;
		this.o.quit();
	}

	private async download(info: UpdateInfo) {
		const zip = pickZip(info);
		if (!zip) throw new Error(`latest-mac.yml for ${info.version} lists no zip`);
		const url = new URL(zip.url, this.feed).toString();
		emptyDir(this.o.workDir);
		const dir = join(this.o.workDir, info.version);
		mkdirSync(dir, { recursive: true });
		const zipPath = join(dir, "update.zip");

		const digest = await this.fetchTo(url, zipPath, zip.size);
		if (digest !== zip.sha512) throw new Error(`${zip.url}: sha512 doesn't match latest-mac.yml`);

		const unzipped = join(dir, "app");
		mkdirSync(unzipped);
		await (this.o.unzip ?? ditto)(zipPath, unzipped);
		rmSync(zipPath, { force: true });
		const apps = readdirSync(unzipped).filter((f) => f.endsWith(".app"));
		if (apps.length !== 1) throw new Error(`the update zip has ${apps.length} apps in it, not 1`);
		const app = join(unzipped, apps[0]);
		let requirement: string | undefined;
		try {
			requirement = await this.verify(app, info.version);
		} catch (e) {
			this.refused = { version: info.version, error: e as Error };
			throw e;
		}

		this.downloaded = { version: info.version, app, requirement };
		this.o.log(`Update: ${info.version} downloaded and checked, installs when Guildie quits`);
		this.emit("update-downloaded", { version: info.version });
	}

	/**
	 * Downloads a file and returns its sha512 (base64). Fails when it stalls
	 * or can't be written (a full disk), rather than waiting forever.
	 */
	private async fetchTo(url: string, path: string, size?: number): Promise<string> {
		const abort = new AbortController();
		const stallMs = this.o.stallTimeoutMs ?? STALL_TIMEOUT_MS;
		/** The next step of the download, or an error if it takes longer than stallMs. */
		const step = async <T>(work: Promise<T>): Promise<T> => {
			let timer: NodeJS.Timeout | undefined;
			const stalled = new Promise<never>((_, reject) => {
				timer = setTimeout(() => {
					reject(new Error(`the download stalled (nothing for ${Math.round(stallMs / 1000)} s)`));
					abort.abort();
				}, stallMs);
			});
			try {
				return await Promise.race([work, stalled]);
			} finally {
				clearTimeout(timer);
			}
		};
		const file = await open(path, "w");
		try {
			const res = await step(this.o.fetch(url, { signal: abort.signal }));
			if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
			const total = Number(res.headers.get("content-length")) || size || 0;
			const hash = createHash("sha512");
			const reader = res.body.getReader();
			let got = 0;
			for (;;) {
				const { done, value } = await step(reader.read());
				if (done) break;
				hash.update(value);
				await file.writeFile(value);
				got += value.length;
				if (total)
					this.emit("download-progress", { percent: Math.min(100, (got / total) * 100), transferred: got, total });
			}
			return hash.digest("base64");
		} catch (e) {
			// Not left downloading in the background.
			abort.abort();
			throw e;
		} finally {
			await file.close();
		}
	}

	/**
	 * The unzipped app is Guildie, the version the yml said, with the addon it
	 * installs, runs on this macOS, and is signed: by the running app's
	 * Developer ID team if it has one. Returns that requirement, which the swap
	 * checks again.
	 */
	private async verify(app: string, version: string): Promise<string | undefined> {
		const plist = join(app, "Contents", "Info.plist");
		const read = this.o.readPlist ?? plutil;
		const id = await read(plist, "CFBundleIdentifier");
		if (id !== BUNDLE_ID) throw new Error(`the update is ${id}, not ${BUNDLE_ID}`);
		const v = await read(plist, "CFBundleShortVersionString");
		if (v !== version) throw new Error(`the update is version ${v}, not ${version}`);
		if (!existsSync(join(app, "Contents", "Resources", "addon", "Guildie", "Guildie.toc")))
			throw new Error("the update has no addon in it");
		const needs = await read(plist, "LSMinimumSystemVersion");
		if (compareSemver(needs, this.o.systemVersion) > 0)
			throw new Error(`the update needs macOS ${needs}; this Mac has ${this.o.systemVersion}`);
		const team = await (this.o.teamOf ?? codesignTeam)(this.o.bundle);
		const requirement = team ? teamRequirement(team) : undefined;
		try {
			await (this.o.verifySignature ?? codesignVerify)(app, requirement);
		} catch (e) {
			throw new Error(
				`the update's signature doesn't check out${team ? ` (it must be signed by team ${team})` : ""}: ${(e as Error).message}`,
			);
		}
		return requirement;
	}

	/** On quit: hand the swap to a script that outlives us. */
	private install() {
		if (!this.downloaded || this.installing) return;
		if (!existsSync(this.downloaded.app)) return;
		this.installing = true;
		const script = join(this.o.workDir, "install.sh");
		writeFileSync(script, SWAP_SCRIPT, { mode: 0o755 });
		const args = [
			String(this.o.pid ?? process.pid),
			this.o.bundle,
			this.downloaded.app,
			this.relaunch ? "1" : "0",
			this.o.logFile,
			this.o.stateDir,
			this.downloaded.version,
			this.downloaded.requirement ?? "",
		];
		this.o.log(
			`Update: installing ${this.downloaded.version} once Guildie has quit${this.relaunch ? ", then reopening" : ""}`,
		);
		const pid = (this.o.spawnInstaller ?? detached)(script, args);
		// From now on, a Guildie that's opened waits for the swap (startGuard).
		if (pid) markInstalling(this.o.stateDir, pid);
	}
}
