// UI backups: a player's WoW: Forever UI and addon settings, from one WoW
// account folder (<wow>/_forever_/WTF/Account/<account>), so another
// computer can have the same setup. Settings and profiles only: data an addon
// rebuilds by itself (auction prices, item caches) is left out, and so are
// the game's graphics settings (WTF/Config.wtf, outside the account folder)
// and Guildie's own file.
//
// The game reads these files at login and writes them at logout, so a
// restore only happens while WoW is closed (the desktop app checks), and
// what it replaces is copied aside first so it can be undone.
//
// A backup is gzipped JSON: { format: 1, wowAccount, createdAt, files: { path: content } },
// paths relative to the account folder with "/", contents as latin1 strings
// (one char per byte, so any bytes come back exactly).
//
// Files and folders are found whatever their case (wowPath): on Linux a
// backup from another computer must land on the files the game already has,
// not beside them under another spelling.

import { createHash } from "node:crypto";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { wowPath } from "./wowPaths.ts";

export const BACKUP_FORMAT = 1;
/** Largest backup uploaded (gzipped); the site refuses more (convex/shared/backups.ts). */
export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
/** A single saved variable bigger than this is collected data, not settings. */
export const MAX_VARIABLE_BYTES = 256 * 1024;
/** A file bigger than this (after leaving data out) is skipped. */
export const MAX_FILE_BYTES = 1024 * 1024;

/** Account-wide files besides SavedVariables (key bindings, account options, macros). */
const ACCOUNT_FILES = ["bindings-cache.wtf", "config-cache.wtf", "macros-cache.txt"];
/** Per character: enabled addons, bindings, chat windows, options, frame positions, macros. */
const CHARACTER_FILES = [
	"AddOns.txt",
	"bindings-cache.wtf",
	"chat-cache.txt",
	"config-cache.wtf",
	"layout-local.txt",
	"macros-cache.txt",
];
/** Never backed up or restored: Guildie's own (the app uploads and rewrites it). */
const NEVER = new Set(["guildie.lua"]);
/**
 * Saved variables known to be data the addon rebuilds (prices come back with
 * a scan, inventories as you log in). Anything else this big is caught by
 * MAX_VARIABLE_BYTES.
 */
const DATA_VARIABLES = new Set([
	"AUCTIONATOR_PRICE_DATABASE",
	"AUCTIONATOR_POSTING_HISTORY",
	"AUCTIONATOR_VENDOR_PRICE_CACHE",
	"SYNDICATOR_DATA",
]);

const SEGMENT = String.raw`[^/\\:*?"<>|.][^/\\:*?"<>|]*`;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PATH_RULES = [
	new RegExp(`^SavedVariables/${SEGMENT}\\.lua$`),
	new RegExp(`^(${ACCOUNT_FILES.map(escapeRegExp).join("|")})$`),
	new RegExp(`^${SEGMENT}/${SEGMENT}/(${CHARACTER_FILES.map(escapeRegExp).join("|")})$`),
	new RegExp(`^${SEGMENT}/${SEGMENT}/SavedVariables/${SEGMENT}\\.lua$`),
];

/** A path a backup may contain: only the files above, nothing outside the account folder. */
export function isBackupPath(path: string) {
	if (path.length > 300 || path.split("/").some((p) => p === "." || p === "..")) return false;
	if (NEVER.has(path.split("/").pop()!.toLowerCase())) return false;
	return PATH_RULES.some((rule) => rule.test(path));
}

/** The WoW: Forever account folders: [{ wowAccount, dir }]. */
export function backupAccounts(wow: string | undefined) {
	if (!wow) return [];
	const accounts = wowPath(wow, "_forever_", "WTF", "Account");
	return list(accounts)
		.filter((name) => /^[A-Za-z0-9#_-]{1,64}$/.test(name) && isDir(join(accounts, name)))
		.map((wowAccount) => ({ wowAccount, dir: join(accounts, wowAccount) }));
}

function list(dir: string) {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}

function isDir(path: string) {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function isFile(path: string) {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

/**
 * A SavedVariables file without its collected data. The game writes one
 * top-level assignment per variable, starting at the line's first column
 * (`Name = {` ... `}`); a file that doesn't look like that is kept whole.
 */
export function stripData(content: Buffer): { content: Buffer; dropped: string[] } {
	const text = content.toString("latin1");
	const starts = [...text.matchAll(/^([A-Za-z_][A-Za-z0-9_]*) = /gm)];
	if (!starts.length) return { content, dropped: [] };
	const head = text.slice(0, starts[0].index);
	const blocks = starts.map((m, i) => ({
		name: m[1],
		text: text.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : text.length),
	}));
	// Each block must end where its value ends: a closing brace, or a one-line value.
	const whole = blocks.every((b) => {
		const t = b.text.trimEnd();
		return t.endsWith("}") || !t.includes("\n");
	});
	if (!whole || /\S/.test(head.replace(/^--.*$/gm, ""))) return { content, dropped: [] };
	const dropped: string[] = [];
	let out = head;
	for (const b of blocks) {
		if (DATA_VARIABLES.has(b.name) || b.text.length > MAX_VARIABLE_BYTES) dropped.push(b.name);
		else out += b.text;
	}
	return dropped.length ? { content: Buffer.from(out, "latin1"), dropped } : { content, dropped };
}

export type Collected = {
	wowAccount: string;
	files: Map<string, Buffer>;
	/** Character folders, "<realm>/<name>". */
	characters: string[];
	/** What was left out, for the player: "Auctionator: AUCTIONATOR_PRICE_DATABASE". */
	skipped: string[];
};

/** Everything a backup of this account folder holds. */
export function collectBackup(dir: string, wowAccount: string): Collected {
	const files = new Map<string, Buffer>();
	const skipped: string[] = [];
	const add = (path: string, file: string) => {
		if (!isBackupPath(path) || !isFile(file)) return;
		let content: Buffer = readFileSync(file);
		const label = path
			.split("/")
			.pop()!
			.replace(/\.lua$/, "");
		if (path.endsWith(".lua")) {
			const stripped = stripData(content);
			content = stripped.content;
			for (const name of stripped.dropped)
				if (!skipped.includes(`${label}: ${name}`)) skipped.push(`${label}: ${name}`);
		}
		if (content.length > MAX_FILE_BYTES) {
			if (!skipped.includes(`${label} (too big)`)) skipped.push(`${label} (too big)`);
			return;
		}
		files.set(path, content);
	};
	const savedVariables = (prefix: string, folder: string) => {
		for (const name of list(folder))
			if (name.endsWith(".lua")) add(`${prefix}SavedVariables/${name}`, join(folder, name));
	};
	savedVariables("", wowPath(dir, "SavedVariables"));
	for (const name of ACCOUNT_FILES) add(name, wowPath(dir, name));
	const characters: string[] = [];
	for (const realm of list(dir)) {
		if (realm.toLowerCase() === "savedvariables" || !isDir(join(dir, realm))) continue;
		for (const character of list(join(dir, realm))) {
			const folder = join(dir, realm, character);
			if (!isDir(folder)) continue;
			const before = files.size;
			for (const name of CHARACTER_FILES) add(`${realm}/${character}/${name}`, wowPath(folder, name));
			savedVariables(`${realm}/${character}/`, wowPath(folder, "SavedVariables"));
			if (files.size > before) characters.push(`${realm}/${character}`);
		}
	}
	return { wowAccount, files, characters, skipped };
}

/** Same files, same hash: what the site compares to skip uploading an unchanged backup. */
function hashOf(wowAccount: string, files: Map<string, Buffer>) {
	const hash = createHash("sha256").update(`guildie-backup-${BACKUP_FORMAT}\n${wowAccount}\n`);
	for (const path of [...files.keys()].sort()) {
		const content = files.get(path)!;
		hash.update(`${path}\n${content.length}\n`).update(content);
	}
	return hash.digest("hex");
}

export type Packed = {
	body: Buffer;
	/** Of the files, not the gzip (which has the time in it). */
	sha256: string;
	fileCount: number;
	characters: string[];
	skipped: string[];
};

/** The file to upload, under MAX_BACKUP_BYTES: the biggest files go first if it's over. */
export function packBackup(collected: Collected, createdAt = Date.now(), max = MAX_BACKUP_BYTES): Packed {
	const files = new Map(collected.files);
	const skipped = [...collected.skipped];
	for (;;) {
		const sorted = [...files.keys()].sort();
		const json = JSON.stringify({
			format: BACKUP_FORMAT,
			wowAccount: collected.wowAccount,
			createdAt,
			files: Object.fromEntries(sorted.map((p) => [p, files.get(p)!.toString("latin1")])),
		});
		const body = gzipSync(json, { level: 9 });
		if (body.length <= max || files.size <= 1) {
			const characters = collected.characters.filter((c) => sorted.some((p) => p.startsWith(`${c}/`)));
			return { body, sha256: hashOf(collected.wowAccount, files), fileCount: files.size, characters, skipped };
		}
		const biggest = sorted.reduce((a, b) => (files.get(b)!.length > files.get(a)!.length ? b : a));
		files.delete(biggest);
		skipped.push(
			`${biggest
				.split("/")
				.pop()!
				.replace(/\.lua$/, "")} (too big)`,
		);
	}
}

export type Archive = { wowAccount: string; createdAt: number; files: Map<string, Buffer> };

/** Reads a downloaded backup, refusing anything but the files a backup may hold. */
export function unpackBackup(body: Buffer, expectedSha256?: string): Archive {
	const raw = JSON.parse(gunzipSync(body, { maxOutputLength: 64 * 1024 * 1024 }).toString("utf8")) as {
		format?: unknown;
		wowAccount?: unknown;
		createdAt?: unknown;
		files?: unknown;
	};
	if (raw.format !== BACKUP_FORMAT) throw new Error("This backup is from a newer Guildie. Update the app first.");
	if (typeof raw.wowAccount !== "string" || !/^[A-Za-z0-9#_-]{1,64}$/.test(raw.wowAccount))
		throw new Error("Not a Guildie backup.");
	if (!raw.files || typeof raw.files !== "object") throw new Error("Not a Guildie backup.");
	const files = new Map<string, Buffer>();
	for (const [path, content] of Object.entries(raw.files as Record<string, unknown>)) {
		if (!isBackupPath(path) || typeof content !== "string") throw new Error(`Unexpected file in backup: ${path}`);
		files.set(path, Buffer.from(content, "latin1"));
	}
	if (expectedSha256 && hashOf(raw.wowAccount, files) !== expectedSha256)
		throw new Error("The backup didn't download correctly. Try again.");
	return { wowAccount: raw.wowAccount, createdAt: Number(raw.createdAt) || 0, files };
}

type UndoManifest = { accountDir: string; at: number; entries: { path: string; existed: boolean }[] };

/**
 * Writes a backup's files into an account folder (all of them, or one
 * character's, "<realm>/<name>"). What it replaces is copied to `undoDir`
 * first (undoRestore puts it back). WoW must be closed.
 */
export function restoreBackup(accountDir: string, archive: Archive, undoDir: string, character?: string) {
	const root = resolve(accountDir);
	const paths = [...archive.files.keys()].filter((p) => !character || p.startsWith(`${character}/`));
	if (!paths.length) throw new Error("Nothing to restore for that character.");
	rmSync(undoDir, { recursive: true, force: true });
	mkdirSync(join(undoDir, "files"), { recursive: true });
	const manifest: UndoManifest = { accountDir: root, at: Date.now(), entries: [] };
	const target = (path: string) => {
		const file = resolve(wowPath(root, ...path.split("/")));
		if (!file.startsWith(root + sep)) throw new Error(`Refusing to write outside the account folder: ${path}`);
		return file;
	};
	for (const path of paths) {
		const file = target(path);
		const existed = isFile(file);
		if (existed) {
			const copy = join(undoDir, "files", ...path.split("/"));
			mkdirSync(dirname(copy), { recursive: true });
			copyFileSync(file, copy);
		}
		manifest.entries.push({ path, existed });
	}
	writeFileSync(join(undoDir, "undo.json"), JSON.stringify(manifest));
	for (const path of paths) {
		const file = target(path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(`${file}.guildie-tmp`, archive.files.get(path)!);
		renameSync(`${file}.guildie-tmp`, file);
	}
	return { written: paths.length };
}

/** Whether there's a restore to undo in `undoDir`. */
export function canUndoRestore(undoDir: string) {
	return existsSync(join(undoDir, "undo.json"));
}

/** Puts back what the last restore replaced (and removes what it added). WoW must be closed. */
export function undoRestore(undoDir: string) {
	const manifest = JSON.parse(readFileSync(join(undoDir, "undo.json"), "utf8")) as UndoManifest;
	const root = resolve(manifest.accountDir);
	for (const { path, existed } of manifest.entries) {
		if (!isBackupPath(path)) continue;
		const file = resolve(wowPath(root, ...path.split("/")));
		if (!file.startsWith(root + sep)) continue;
		if (existed) copyFileSync(join(undoDir, "files", ...path.split("/")), file);
		else if (isFile(file)) unlinkSync(file);
	}
	rmSync(undoDir, { recursive: true, force: true });
	return { restored: manifest.entries.length };
}
