import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	action,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	query,
} from "./_generated/server";
import { tokenOwner } from "./helper";
import { backupsToPrune, isCharacterFolder, isSha256, isWowAccountName, MAX_BACKUP_BYTES } from "./shared/backups";
import { presign } from "./shared/r2Sign";
import { requireUserId } from "./users";

// UI backups: the Windows app backs up a player's WoW: Forever UI and addon
// settings (packages/sync/src/backup.ts) after the game closes, and restores
// one on another computer. The files live in R2 (private bucket
// `guildie-backups`, under R2_BACKUPS_PREFIX); Convex keeps the list
// (`uiBackups`) and hands the app short-lived signed URLs, so the files never
// pass through here. The app reaches these through /api/helper/backup/*.
//
// Env (per deployment): R2_BACKUPS_ENDPOINT, R2_BACKUPS_BUCKET,
// R2_BACKUPS_ACCESS_KEY_ID, R2_BACKUPS_SECRET_ACCESS_KEY, R2_BACKUPS_PREFIX.
// Without them, backups are off and the app says so.

/** Signed URLs live this long. */
const URL_SECONDS = 10 * 60;
/** An upload not confirmed in this long is dropped. */
const PENDING_MS = 30 * 60 * 1000;
/** One backup per WoW account per computer per this long. */
const MIN_INTERVAL_MS = 60 * 1000;

function r2() {
	const endpoint = process.env.R2_BACKUPS_ENDPOINT;
	const bucket = process.env.R2_BACKUPS_BUCKET;
	const accessKeyId = process.env.R2_BACKUPS_ACCESS_KEY_ID;
	const secretAccessKey = process.env.R2_BACKUPS_SECRET_ACCESS_KEY;
	if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
	const prefix = process.env.R2_BACKUPS_PREFIX || "default";
	return {
		creds: { accessKeyId, secretAccessKey },
		prefix,
		url: (key: string) => `${endpoint.replace(/\/$/, "")}/${bucket}/${key}`,
	};
}

function requireR2() {
	const store = r2();
	if (!store) throw new ConvexError("Backups aren't available on this Guildie yet.");
	return store;
}

// ---- The app (by its token) ----

export const ownerOf = internalQuery({
	args: { token: v.string() },
	handler: async (ctx, { token }) => {
		const row = await tokenOwner(ctx, token);
		return row ? { userId: row.userId, tokenId: row._id, label: row.label } : null;
	},
});

/** The newest ready backup of this account (any computer), to skip uploading the same thing again. */
export const latest = internalQuery({
	args: { userId: v.id("users"), wowAccount: v.string() },
	handler: async (ctx, { userId, wowAccount }) =>
		await ctx.db
			.query("uiBackups")
			.withIndex("by_user_account", (q) => q.eq("userId", userId).eq("wowAccount", wowAccount))
			.order("desc")
			.filter((q) => q.eq(q.field("status"), "ready"))
			.first(),
});

export const insertPending = internalMutation({
	args: {
		userId: v.id("users"),
		tokenId: v.id("helperTokens"),
		computer: v.string(),
		wowAccount: v.string(),
		key: v.string(),
		size: v.number(),
		sha256: v.string(),
		fileCount: v.number(),
		characters: v.array(v.string()),
		skipped: v.array(v.string()),
	},
	handler: async (ctx, args) => {
		const now = Date.now();
		const recent = await ctx.db
			.query("uiBackups")
			.withIndex("by_user", (q) => q.eq("userId", args.userId).gt("createdAt", now - MIN_INTERVAL_MS))
			.collect();
		if (recent.some((r) => r.tokenId === args.tokenId && r.wowAccount === args.wowAccount))
			throw new ConvexError("Backed up a moment ago. Try again in a minute.");
		const id = await ctx.db.insert("uiBackups", { ...args, status: "pending", createdAt: now });
		await ctx.scheduler.runAfter(PENDING_MS, internal.backups.expire, { id });
		return id;
	},
});

export const touchSeen = internalMutation({
	args: { tokenId: v.id("helperTokens") },
	handler: async (ctx, { tokenId }) => {
		if (await ctx.db.get(tokenId)) await ctx.db.patch(tokenId, { backupSeenAt: Date.now() });
	},
});

/**
 * Step 1 of a backup: what the app is about to upload. `unchanged` when the
 * newest backup of this account is the same; otherwise a URL to PUT the file
 * to (exactly `size` bytes) and the id to confirm with `finish`.
 */
export const start = action({
	args: {
		token: v.string(),
		/** The computer's name (its hostname), shown in the list. */
		computer: v.optional(v.string()),
		wowAccount: v.string(),
		size: v.number(),
		sha256: v.string(),
		fileCount: v.number(),
		characters: v.array(v.string()),
		skipped: v.array(v.string()),
	},
	handler: async (
		ctx,
		args,
	): Promise<null | { unchanged: true } | { unchanged: false; id: Id<"uiBackups">; uploadUrl: string }> => {
		const owner = await ctx.runQuery(internal.backups.ownerOf, { token: args.token });
		if (!owner) return null;
		const store = requireR2();
		if (!isWowAccountName(args.wowAccount)) throw new ConvexError("That isn't a WoW account folder.");
		if (!isSha256(args.sha256)) throw new ConvexError("Bad checksum.");
		if (!Number.isInteger(args.size) || args.size <= 0) throw new ConvexError("Empty backup.");
		if (args.size > MAX_BACKUP_BYTES)
			throw new ConvexError(`Backups are limited to ${MAX_BACKUP_BYTES / 1024 / 1024} MB.`);
		if (!Number.isInteger(args.fileCount) || args.fileCount < 1 || args.fileCount > 5000)
			throw new ConvexError("Too many files.");
		if (args.characters.length > 200 || !args.characters.every(isCharacterFolder))
			throw new ConvexError("Bad character list.");
		const skipped = args.skipped.slice(0, 30).map((s) => String(s).slice(0, 120));
		const newest = await ctx.runQuery(internal.backups.latest, {
			userId: owner.userId,
			wowAccount: args.wowAccount,
		});
		if (newest?.sha256 === args.sha256) {
			await ctx.runMutation(internal.backups.touchSeen, { tokenId: owner.tokenId });
			return { unchanged: true };
		}
		const key = `${store.prefix}/${owner.userId}/${crypto.randomUUID()}.json.gz`;
		const id: Id<"uiBackups"> = await ctx.runMutation(internal.backups.insertPending, {
			userId: owner.userId,
			tokenId: owner.tokenId,
			computer: (args.computer?.trim() || owner.label).slice(0, 60),
			wowAccount: args.wowAccount,
			key,
			size: args.size,
			sha256: args.sha256,
			fileCount: args.fileCount,
			characters: args.characters,
			skipped,
		});
		const uploadUrl = await presign(store.creds, "PUT", store.url(key), URL_SECONDS, {
			headers: { "content-length": String(args.size) },
		});
		return { unchanged: false, id, uploadUrl };
	},
});

export const get = internalQuery({
	args: { id: v.string() },
	handler: async (ctx, { id }) => {
		const backupId = ctx.db.normalizeId("uiBackups", id);
		return backupId ? await ctx.db.get(backupId) : null;
	},
});

export const markReady = internalMutation({
	args: { id: v.id("uiBackups") },
	handler: async (ctx, { id }) => {
		const row = await ctx.db.get(id);
		if (!row) return;
		await ctx.db.patch(id, { status: "ready" });
		if (await ctx.db.get(row.tokenId)) await ctx.db.patch(row.tokenId, { backupSeenAt: Date.now() });
		const all = await ctx.db
			.query("uiBackups")
			.withIndex("by_user", (q) => q.eq("userId", row.userId))
			.collect();
		const drop = backupsToPrune(all.map((r) => (r._id === id ? { ...r, status: "ready" as const } : r)));
		await removeRows(
			ctx,
			drop.flatMap((d) => all.filter((r) => r._id === d)),
		);
	},
});

/** Step 2: the upload is done. Checked against R2 before it's listed. */
export const finish = action({
	args: { token: v.string(), id: v.string() },
	handler: async (ctx, { token, id }): Promise<boolean | null> => {
		const owner = await ctx.runQuery(internal.backups.ownerOf, { token });
		if (!owner) return null;
		const store = requireR2();
		const row: Doc<"uiBackups"> | null = await ctx.runQuery(internal.backups.get, { id });
		if (!row || row.userId !== owner.userId || row.status !== "pending") throw new ConvexError("Unknown backup.");
		const head = await fetch(await presign(store.creds, "HEAD", store.url(row.key), 60), { method: "HEAD" });
		if (!head.ok || Number(head.headers.get("content-length")) !== row.size)
			throw new ConvexError("The backup didn't upload completely. It'll try again.");
		await ctx.runMutation(internal.backups.markReady, { id: row._id });
		return true;
	},
});

/** For restoring: a URL to download a backup, and what to check it against. */
export const download = action({
	args: { token: v.string(), id: v.string() },
	handler: async (
		ctx,
		{ token, id },
	): Promise<null | { url: string; sha256: string; size: number; wowAccount: string; characters: string[] }> => {
		const owner = await ctx.runQuery(internal.backups.ownerOf, { token });
		if (!owner) return null;
		const store = requireR2();
		const row: Doc<"uiBackups"> | null = await ctx.runQuery(internal.backups.get, { id });
		if (!row || row.userId !== owner.userId || row.status !== "ready") throw new ConvexError("That backup is gone.");
		await ctx.runMutation(internal.backups.touchSeen, { tokenId: owner.tokenId });
		return {
			url: await presign(store.creds, "GET", store.url(row.key), URL_SECONDS),
			sha256: row.sha256,
			size: row.size,
			wowAccount: row.wowAccount,
			characters: row.characters,
		};
	},
});

// ---- Cleanup ----

async function removeRows(ctx: MutationCtx, rows: Doc<"uiBackups">[]) {
	for (const r of rows) await ctx.db.delete(r._id);
	if (rows.length) await ctx.scheduler.runAfter(0, internal.backups.deleteObjects, { keys: rows.map((r) => r.key) });
}

/** Account deletion: remove every UI backup row for this user and schedule R2 cleanup. */
export async function removeAllForUser(ctx: MutationCtx, userId: Id<"users">) {
	const rows = await ctx.db
		.query("uiBackups")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.collect();
	await removeRows(ctx, rows);
	return rows.length;
}

export const expire = internalMutation({
	args: { id: v.id("uiBackups") },
	handler: async (ctx, { id }) => {
		const row = await ctx.db.get(id);
		if (row?.status === "pending") await removeRows(ctx, [row]);
	},
});

export const deleteObjects = internalAction({
	args: { keys: v.array(v.string()) },
	handler: async (_ctx, { keys }) => {
		const store = r2();
		if (!store) return;
		for (const key of keys) {
			const res = await fetch(await presign(store.creds, "DELETE", store.url(key), 60), { method: "DELETE" });
			if (!res.ok && res.status !== 404) console.error(`R2 delete ${key}: ${res.status}`);
		}
	},
});

// ---- The site (signed in) ----

/** The player's backups, newest first (Settings → App). */
export const mine = query({
	args: {},
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const rows = await ctx.db
			.query("uiBackups")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.order("desc")
			.collect();
		return rows
			.filter((r) => r.status === "ready")
			.map(({ _id, computer, wowAccount, size, fileCount, characters, skipped, createdAt }) => ({
				_id,
				computer,
				wowAccount,
				size,
				fileCount,
				characters,
				skipped,
				createdAt,
			}));
	},
});

export const remove = mutation({
	args: { id: v.id("uiBackups") },
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		const row = await ctx.db.get(id);
		if (row?.userId === userId) await removeRows(ctx, [row]);
	},
});
