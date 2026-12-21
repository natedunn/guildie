import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	backupAccounts,
	canUndoRestore,
	collectBackup,
	isBackupPath,
	packBackup,
	restoreBackup,
	stripData,
	undoRestore,
	unpackBackup,
} from "./backup.ts";

function put(file: string, content: string | Buffer) {
	mkdirSync(join(file, ".."), { recursive: true });
	writeFileSync(file, content);
}

function fakeWow() {
	const wow = mkdtempSync(join(tmpdir(), "guildie-backup-"));
	const account = join(wow, "_forever_", "WTF", "Account", "12345#1");
	put(join(account, "SavedVariables", "Leatrix_Plus.lua"), 'LeaPlusDB = {\n\t["AutoRepair"] = "On",\n}\n');
	put(join(account, "SavedVariables", "Guildie.lua"), 'GuildieDB = {\n\t["payload"] = "x",\n}\n');
	put(join(account, "SavedVariables", "Leatrix_Plus.lua.bak"), "old");
	put(
		join(account, "SavedVariables", "Auctionator.lua"),
		'AUCTIONATOR_CONFIG = {\n\t["x"] = 1,\n}\nAUCTIONATOR_PRICE_DATABASE = {\n\t["Item"] = 5,\n}\nAUCTIONATOR_SHOPPING_LISTS = {\n}\n',
	);
	put(join(account, "config-cache.wtf"), 'SET uiScale "0.8"\n');
	put(join(account, "Forever", "Todd", "layout-local.txt"), "frames");
	put(join(account, "Forever", "Todd", "chat-cache.txt"), "chat");
	put(join(account, "Forever", "Todd", "SavedVariables", "MoveAny.lua"), "MoveAnyCharDB = {\n}\n");
	put(join(account, "Forever", "Todd", "SavedVariables", "Guildie.lua"), "GuildieCharDB = {\n}\n");
	put(join(account, "Forever", "Todd", "random.dat"), "nope");
	put(join(wow, "_forever_", "WTF", "Config.wtf"), 'SET gxWindow "1"\n');
	return { wow, account };
}

test("isBackupPath allows settings files only", () => {
	assert.ok(isBackupPath("SavedVariables/Leatrix_Plus.lua"));
	assert.ok(isBackupPath("config-cache.wtf"));
	assert.ok(isBackupPath("Forever/Todd/layout-local.txt"));
	assert.ok(isBackupPath("Forever/Todd/SavedVariables/MoveAny.lua"));
	assert.ok(!isBackupPath("SavedVariables/Guildie.lua"));
	assert.ok(!isBackupPath("Forever/Todd/SavedVariables/guildie.lua"));
	assert.ok(!isBackupPath("../Config.wtf"));
	assert.ok(!isBackupPath("SavedVariables/../../x.lua"));
	assert.ok(!isBackupPath("Forever/../SavedVariables/x.lua"));
	assert.ok(!isBackupPath("Forever/Todd/random.dat"));
	assert.ok(!isBackupPath("C:/Windows/x.lua"));
	assert.ok(!isBackupPath("SavedVariables/x.lua.bak"));
});

test("stripData drops collected data and keeps settings", () => {
	const { content, dropped } = stripData(
		Buffer.from(
			'AUCTIONATOR_CONFIG = {\n\t["x"] = 1,\n}\nAUCTIONATOR_PRICE_DATABASE = {\n\t["Item"] = 5,\n}\nN = 3\n',
			"latin1",
		),
	);
	assert.deepEqual(dropped, ["AUCTIONATOR_PRICE_DATABASE"]);
	assert.equal(content.toString("latin1"), 'AUCTIONATOR_CONFIG = {\n\t["x"] = 1,\n}\nN = 3\n');
});

test("stripData drops any very large variable", () => {
	const big = `Big = {\n${'\t"x",\n'.repeat(60_000)}}\nSmall = {\n}\n`;
	const { content, dropped } = stripData(Buffer.from(big, "latin1"));
	assert.deepEqual(dropped, ["Big"]);
	assert.equal(content.toString("latin1"), "Small = {\n}\n");
});

test("stripData keeps a file it can't split safely", () => {
	const odd = Buffer.from("local x = 1\nFoo = {\n\t1,\n", "latin1");
	assert.equal(stripData(odd).content, odd);
});

test("collect, pack, unpack round trip", () => {
	const { wow, account } = fakeWow();
	assert.deepEqual(
		backupAccounts(wow).map((a) => a.wowAccount),
		["12345#1"],
	);
	const collected = collectBackup(account, "12345#1");
	assert.deepEqual([...collected.files.keys()].sort(), [
		"Forever/Todd/SavedVariables/MoveAny.lua",
		"Forever/Todd/chat-cache.txt",
		"Forever/Todd/layout-local.txt",
		"SavedVariables/Auctionator.lua",
		"SavedVariables/Leatrix_Plus.lua",
		"config-cache.wtf",
	]);
	assert.deepEqual(collected.characters, ["Forever/Todd"]);
	assert.deepEqual(collected.skipped, ["Auctionator: AUCTIONATOR_PRICE_DATABASE"]);
	const packed = packBackup(collected, 1);
	assert.equal(packed.fileCount, 6);
	// Same files, same hash, whenever it's packed.
	assert.equal(packBackup(collected, 2).sha256, packed.sha256);
	const archive = unpackBackup(packed.body, packed.sha256);
	assert.equal(archive.wowAccount, "12345#1");
	assert.equal(archive.files.get("config-cache.wtf")?.toString(), 'SET uiScale "0.8"\n');
	assert.throws(() => unpackBackup(packed.body, "0".repeat(64)), /didn't download correctly/);
});

test("pack leaves out the biggest files to fit", () => {
	const { account } = fakeWow();
	const collected = collectBackup(account, "12345#1");
	collected.files.set("SavedVariables/Huge.lua", Buffer.from(crypto.getRandomValues(new Uint8Array(4000))));
	const packed = packBackup(collected, 1, 2000);
	assert.ok(packed.body.length <= 2000);
	assert.ok(packed.skipped.includes("Huge (too big)"));
});

test("restore writes files, keeps others, and undoes", () => {
	const { account } = fakeWow();
	const archive = unpackBackup(packBackup(collectBackup(account, "12345#1")).body);
	// Another computer: different settings, one file missing, Guildie's own file there.
	const other = mkdtempSync(join(tmpdir(), "guildie-restore-"));
	put(join(other, "SavedVariables", "Leatrix_Plus.lua"), "LeaPlusDB = {\n}\n");
	put(join(other, "SavedVariables", "Guildie.lua"), "mine");
	const undo = join(other, "..", `${Date.now()}-undo`);
	restoreBackup(other, archive, undo);
	assert.match(readFileSync(join(other, "SavedVariables", "Leatrix_Plus.lua"), "utf8"), /AutoRepair/);
	assert.equal(readFileSync(join(other, "Forever", "Todd", "layout-local.txt"), "utf8"), "frames");
	assert.equal(readFileSync(join(other, "SavedVariables", "Guildie.lua"), "utf8"), "mine");
	assert.ok(canUndoRestore(undo));
	undoRestore(undo);
	assert.equal(readFileSync(join(other, "SavedVariables", "Leatrix_Plus.lua"), "utf8"), "LeaPlusDB = {\n}\n");
	assert.ok(!existsSync(join(other, "Forever", "Todd", "layout-local.txt")));
	assert.ok(!canUndoRestore(undo));
});

test("restore one character only", () => {
	const { account } = fakeWow();
	const archive = unpackBackup(packBackup(collectBackup(account, "12345#1")).body);
	const other = mkdtempSync(join(tmpdir(), "guildie-restore-"));
	restoreBackup(other, archive, join(other, "..", `${Date.now()}-undo1`), "Forever/Todd");
	assert.ok(existsSync(join(other, "Forever", "Todd", "chat-cache.txt")));
	assert.ok(!existsSync(join(other, "SavedVariables", "Leatrix_Plus.lua")));
	assert.throws(() => restoreBackup(other, archive, join(other, "..", "u2"), "Forever/Nobody"), /Nothing to restore/);
});

test("folders and files in another case are found and restored in place", () => {
	const wow = mkdtempSync(join(tmpdir(), "guildie-backup-case-"));
	const account = join(wow, "_Forever_", "wtf", "account", "ME");
	put(join(account, "savedvariables", "Leatrix_Plus.lua"), 'LeaPlusDB = {\n\t["AutoRepair"] = "On",\n}\n');
	put(join(account, "Config-Cache.wtf"), "mine");
	put(join(account, "Forever", "Todd", "Chat-Cache.txt"), "chat");
	const [found] = backupAccounts(wow);
	assert.equal(found.wowAccount, "ME");
	const collected = collectBackup(found.dir, "ME");
	// The backup spells them the game's way, wherever it came from.
	assert.deepEqual([...collected.files.keys()].sort(), [
		"Forever/Todd/chat-cache.txt",
		"SavedVariables/Leatrix_Plus.lua",
		"config-cache.wtf",
	]);

	const undo = join(wow, "undo");
	put(join(account, "Config-Cache.wtf"), "changed since");
	restoreBackup(found.dir, unpackBackup(packBackup(collected).body), undo);
	assert.equal(readFileSync(join(account, "Config-Cache.wtf"), "utf8"), "mine");
	// Replaced, not written beside it under another spelling (Windows renames it to the backup's).
	assert.deepEqual(
		readdirSync(account)
			.map((name) => name.toLowerCase())
			.sort(),
		["config-cache.wtf", "forever", "savedvariables"],
	);
	undoRestore(undo);
	assert.equal(readFileSync(join(account, "Config-Cache.wtf"), "utf8"), "changed since");
});
