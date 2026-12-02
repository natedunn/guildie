// UI backups (Settings → App → UI backups): after WoW closes, back up the
// player's WoW: Forever UI and addon settings to their Guildie account, and
// restore one here. What's in a backup: packages/sync/src/backup.ts. The
// site lists them (convex/backups.ts); files go to and from storage through
// short-lived signed URLs the site hands out.

import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import {
	type Api,
	backupAccounts,
	canUndoRestore,
	collectBackup,
	type Log,
	MAX_BACKUP_BYTES,
	packBackup,
	restoreBackup,
	undoRestore,
	unpackBackup,
} from "@guildie/sync";
import { settings } from "./settings.ts";

export type BackupStatus = {
	/** Backing up after WoW closes is on (off until the player turns it on). */
	enabled: boolean;
	busy?: "backup" | "restore";
	lastAt?: number;
	lastResult?: "uploaded" | "unchanged" | "restored" | "undone";
	error?: string;
	/** A restore on this computer can be undone. */
	undoAvailable: boolean;
};

/** Backup ids are Convex ids. */
const isBackupId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{16,64}$/.test(id);

export class Backups {
	private busy: BackupStatus["busy"];
	private lastAt: number | undefined;
	private lastResult: BackupStatus["lastResult"];
	private error: string | undefined;
	private timer: NodeJS.Timeout | undefined;

	constructor(
		private readonly api: Api,
		private readonly log: Log,
		private readonly undoDir: string,
		private readonly wow: () => string | undefined,
		/** True when WoW is open; undefined where the app can't tell. */
		private readonly wowRunning: () => Promise<boolean | undefined>,
		private readonly onChange: () => void,
	) {}

	get status(): BackupStatus {
		return {
			enabled: settings.backupsEnabled,
			busy: this.busy,
			lastAt: this.lastAt,
			lastResult: this.lastResult,
			error: this.error,
			undoAvailable: canUndoRestore(this.undoDir),
		};
	}

	setEnabled(enabled: unknown) {
		if (typeof enabled !== "boolean") throw new Error("Expected a boolean");
		settings.backupsEnabled = enabled;
		this.log(`UI backups: ${enabled ? "on" : "off"}`);
		if (enabled) this.soon(5_000);
		this.onChange();
	}

	/** Back up in a little while, if it's on (after WoW closes: it saves its files on the way out). */
	soon(delayMs: number) {
		if (!settings.backupsEnabled) return;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			void this.wowRunning().then((open) => {
				if (open) return;
				return this.backup().catch(() => undefined);
			});
		}, delayMs);
		this.timer.unref?.();
	}

	stop() {
		clearTimeout(this.timer);
	}

	/** Back up every WoW: Forever account folder now. Throws why not (also shown in the status). */
	async backup() {
		if (this.busy) throw new Error("Already working on a backup.");
		const accounts = backupAccounts(this.wow());
		if (!accounts.length) return this.fail(new Error("No WoW: Forever settings found. Log in to WoW once first."));
		this.set("backup");
		try {
			let uploaded = false;
			for (const { wowAccount, dir } of accounts) {
				const packed = packBackup(collectBackup(dir, wowAccount));
				if (!packed.fileCount) continue;
				const start = await this.api.backupStart({
					computer: hostname().slice(0, 60) || "This computer",
					wowAccount,
					size: packed.body.length,
					sha256: packed.sha256,
					fileCount: packed.fileCount,
					characters: packed.characters,
					skipped: packed.skipped,
				});
				if (!start) throw new Error("Sign in to Guildie to back up.");
				if (start.unchanged) {
					this.log(`UI backup of ${wowAccount}: unchanged`);
					continue;
				}
				await this.api.putSigned(start.uploadUrl, new Uint8Array(packed.body));
				if (!(await this.api.backupFinish(start.id))) throw new Error("Sign in to Guildie to back up.");
				uploaded = true;
				this.log(
					`UI backup of ${wowAccount}: ${packed.fileCount} files, ${Math.round(packed.body.length / 1024)} KB` +
						(packed.skipped.length ? `; left out ${packed.skipped.join(", ")}` : ""),
				);
			}
			this.done(uploaded ? "uploaded" : "unchanged");
		} catch (e) {
			this.fail(e);
		}
	}

	/** Restore a backup here: everything in it, or one character's ("<realm>/<name>"). WoW must be closed. */
	async restore(id: unknown, character: unknown) {
		if (!isBackupId(id)) throw new Error("Unknown backup.");
		if (character !== undefined && (typeof character !== "string" || character.length > 100))
			throw new Error("Unknown character.");
		if (this.busy) throw new Error("Already working on a backup.");
		const wow = this.wow();
		if (!wow || !existsSync(join(wow, "_forever_")))
			throw new Error("WoW: Forever wasn't found. Choose your World of Warcraft folder first.");
		if (await this.wowRunning()) throw new Error("Close WoW first: it rewrites these files when you log out.");
		this.set("restore");
		try {
			const info = await this.api.backupDownload(id);
			if (!info) throw new Error("Sign in to Guildie to restore.");
			if (character !== undefined && !info.characters.includes(character as string))
				throw new Error("That character isn't in this backup.");
			const archive = unpackBackup(
				Buffer.from(await this.api.getSigned(info.url, MAX_BACKUP_BYTES + 1024)),
				info.sha256,
			);
			if (archive.wowAccount !== info.wowAccount) throw new Error("Not the backup that was asked for.");
			const dir = join(wow, "_forever_", "WTF", "Account", archive.wowAccount);
			const { written } = restoreBackup(dir, archive, this.undoDir, character as string | undefined);
			this.log(`Restored UI backup ${id} into ${dir}${character ? ` (${character})` : ""}: ${written} files`);
			this.done("restored");
		} catch (e) {
			this.fail(e);
		}
	}

	/** Put back what the last restore replaced. WoW must be closed. */
	async undo() {
		if (this.busy) throw new Error("Already working on a backup.");
		if (!canUndoRestore(this.undoDir)) throw new Error("Nothing to undo.");
		if (await this.wowRunning()) throw new Error("Close WoW first: it rewrites these files when you log out.");
		try {
			undoRestore(this.undoDir);
			this.log("Undid the last UI backup restore");
			this.done("undone");
		} catch (e) {
			this.fail(e);
		}
	}

	private set(busy: BackupStatus["busy"]) {
		this.busy = busy;
		this.error = undefined;
		this.onChange();
	}

	private done(result: BackupStatus["lastResult"]) {
		this.busy = undefined;
		this.lastAt = Date.now();
		this.lastResult = result;
		this.error = undefined;
		this.onChange();
	}

	private fail(e: unknown): never {
		const message = (e as Error)?.message || "Something went wrong.";
		this.log(`UI backups: ${message}`);
		this.busy = undefined;
		this.error = message;
		this.onChange();
		throw e;
	}
}
