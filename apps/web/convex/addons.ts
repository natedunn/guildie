import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server";
import { catalogFor, foldersFor } from "./addonCatalog";
import { access } from "./guilds";
import { vAddonShare, vRegion } from "./schema";
import {
	type AddonEntry,
	type AddonRead,
	type AddonRow,
	addRead,
	canSeeAddons,
	combineReads,
	computerName,
	countedReads,
	sameComputer,
	summarizeAddons,
} from "./shared/addons";
import { requireUserId } from "./users";

// The addons players run in game (playerAddons in schema.ts). Opt in: the
// addon reads the list every time, but uploads keep it only while the player
// shares it (helper.ts storeAddons). Shown on each of the player's characters
// (Addons tab, guilds.character) and summed up per guild (the guild's Addons
// page). "Guild" means members of the guild being looked at.

/** Addons summed up, with what CurseForge says about them. */
export async function summarize(ctx: QueryCtx, people: { list: AddonEntry[] }[]) {
	const folders = await foldersFor(
		ctx,
		people.flatMap((p) => p.list.filter((a) => !a.curseId).map((a) => a.name)),
	);
	const ids = [...people.flatMap((p) => p.list.flatMap((a) => (a.curseId ? [a.curseId] : []))), ...folders.values()];
	return summarizeAddons(people, await catalogFor(ctx, ids), folders);
}

export async function addonRow(ctx: QueryCtx, userId: Id<"users">) {
	return await ctx.db
		.query("playerAddons")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.unique();
}

const readsOf = (ctx: QueryCtx, userId: Id<"users">) =>
	ctx.db
		.query("playerAddonReads")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.collect();

const forMerge = (r: Doc<"playerAddonReads">) => ({
	_id: r._id,
	computer: r.tokenId as string | undefined,
	character: r.character,
	capturedAt: r.capturedAt,
	list: r.list,
});

/**
 * An upload's addons, from one character on one computer: its read there, and
 * the player's list worked out again. Kept only while the player shares.
 * Returns the combined list if it changed, else null.
 */
export async function storeRead(
	ctx: MutationCtx,
	token: Doc<"helperTokens">,
	character: string,
	addons: { capturedAt: number; list: AddonEntry[] },
	now: number,
): Promise<AddonEntry[] | null> {
	const { userId } = token;
	const row = await addonRow(ctx, userId);
	if (!row || row.share === "none") return null;
	let docs = await readsOf(ctx, userId);
	// The list from before computers were told apart (it may be newer than this).
	if (!docs.length && row.list && row.capturedAt !== undefined) {
		const { list, capturedAt } = row;
		await ctx.db.insert("playerAddonReads", { userId, capturedAt, receivedAt: row.receivedAt ?? now, list });
		docs = await readsOf(ctx, userId);
	}
	// Signing in again gives the same computer a new token: its reads move
	// over. One of the same name that's still in use is another computer.
	const others = new Map(docs.flatMap((d) => (d.tokenId && d.tokenId !== token._id ? [[d.tokenId, d.label]] : [])));
	for (const [tokenId, label] of others) {
		if (!sameComputer(token, label, await ctx.db.get(tokenId))) continue;
		for (const d of docs) {
			if (d.tokenId !== tokenId) continue;
			d.tokenId = token._id;
			await ctx.db.patch(d._id, { tokenId: token._id });
		}
	}
	const reads = docs.map(forMerge);
	const next = addRead<(typeof reads)[number]>(reads, { computer: token._id, character, ...addons });
	if (next === reads) return null;
	const kept = new Map(next.flatMap((r) => ("_id" in r ? [[r._id, r] as const] : [])));
	for (const r of reads) {
		const after = kept.get(r._id);
		if (!after) await ctx.db.delete(r._id);
		else if (after !== r) await ctx.db.patch(r._id, { list: after.list });
	}
	await ctx.db.insert("playerAddonReads", {
		userId,
		tokenId: token._id,
		label: token.label,
		character,
		receivedAt: now,
		...addons,
	});
	return await saveCombined(ctx, row, next, now);
}

async function saveCombined(ctx: MutationCtx, row: Doc<"playerAddons">, reads: AddonRead[], now: number) {
	const list = combineReads(reads);
	await ctx.db.patch(row._id, { list, capturedAt: Math.max(...reads.map((r) => r.capturedAt)), receivedAt: now });
	return list;
}

/** The player disconnected a computer: its addons go from their list. */
export async function forgetComputer(ctx: MutationCtx, userId: Id<"users">, tokenId: Id<"helperTokens">) {
	const reads = await readsOf(ctx, userId);
	const theirs = reads.filter((r) => r.tokenId === tokenId);
	if (!theirs.length) return;
	for (const r of theirs) await ctx.db.delete(r._id);
	const row = await addonRow(ctx, userId);
	if (!row) return;
	const left = reads.filter((r) => r.tokenId !== tokenId);
	if (left.length) await saveCombined(ctx, row, left.map(forMerge), row.receivedAt ?? Date.now());
	else await ctx.db.patch(row._id, { list: undefined, capturedAt: undefined, receivedAt: undefined });
}

/**
 * For the player only: the computers their list comes from (when there are
 * several), with each addon that isn't on all of them marked with where it is.
 */
async function byComputer(ctx: QueryCtx, userId: Id<"users">, addons: AddonRow[]) {
	const reads = (await readsOf(ctx, userId)).filter((r) => r.tokenId);
	const counted = new Set(reads.length ? countedReads(reads) : []);
	const computers = new Map<string, { name: string; capturedAt: number; counted: boolean; folders: Set<string> }>();
	for (const r of reads.sort((a, b) => b.capturedAt - a.capturedAt)) {
		const id = r.tokenId as string;
		// Newest read first, so a computer's date and whether it counts are that one's.
		const c = computers.get(id) ?? {
			name: computerName(r.label),
			capturedAt: r.capturedAt,
			counted: counted.has(r),
			folders: new Set<string>(),
		};
		if (counted.has(r)) for (const a of r.list) c.folders.add(a.name.toLowerCase());
		computers.set(id, c);
	}
	if (computers.size < 2) return { addons, computers: [] };
	const inUse = [...computers.values()].filter((c) => c.counted);
	return {
		addons: addons.map((a) => {
			const on = inUse.filter((c) => a.folders.some((f) => c.folders.has(f.toLowerCase())));
			return on.length && on.length < inUse.length ? { ...a, computers: on.map((c) => c.name) } : a;
		}),
		computers: [...computers.values()].map(({ folders: _folders, ...c }) => c),
	};
}

/**
 * A character's Addons tab: its player's list if the viewer may see it, null
 * otherwise. The player always gets an answer, with their choice, so the tab
 * can ask them to share.
 */
export async function characterAddons(
	ctx: QueryCtx,
	ownerId: Id<"users"> | undefined,
	viewer: { isOwner: boolean; isMember: boolean },
) {
	if (!ownerId) return null;
	const row = await addonRow(ctx, ownerId);
	const share = row?.share ?? "none";
	if (!canSeeAddons(share, viewer)) return null;
	if (!viewer.isOwner && !row?.list) return null;
	const list = row?.list ?? [];
	const addons: (AddonRow & { computers?: string[] })[] = await summarize(ctx, [{ list }]);
	return {
		share,
		mine: viewer.isOwner,
		capturedAt: row?.capturedAt,
		...(viewer.isOwner ? await byComputer(ctx, ownerId, addons) : { addons, computers: [] }),
	};
}

/** Settings → Account: my choice, and what's kept. */
export const mine = query({
	args: {},
	handler: async (ctx) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) return null;
		const row = await addonRow(ctx, userId);
		return { share: row?.share ?? "none", count: row?.list?.length, capturedAt: row?.capturedAt };
	},
});

/** Choose who sees my addons. "none" deletes the lists we kept. */
export const setShare = mutation({
	args: { share: vAddonShare },
	handler: async (ctx, { share }) => {
		const userId = await requireUserId(ctx);
		const row = await addonRow(ctx, userId);
		if (!row) {
			if (share !== "none") await ctx.db.insert("playerAddons", { userId, share });
			return;
		}
		if (share === "none") {
			for (const read of await readsOf(ctx, userId)) await ctx.db.delete(read._id);
			await ctx.db.patch(row._id, { share, list: undefined, capturedAt: undefined, receivedAt: undefined });
		} else {
			await ctx.db.patch(row._id, { share });
		}
	},
});

/**
 * A guild's Addons page: what its members who share run, most used first.
 * Members see lists shared with the guild or publicly; anyone else who can
 * see the guild, public ones only. Each player shows as their highest-level
 * character in this guild.
 */
export const guild = query({
	args: { region: vRegion, slug: v.string() },
	handler: async (ctx, { region, slug }) => {
		const guild = await ctx.db
			.query("guilds")
			.withIndex("by_key", (q) => q.eq("flavor", "forever").eq("region", region).eq("slug", slug))
			.unique();
		if (!guild) return null;
		const { canView, isMember } = await access(ctx, guild);
		if (!canView) return null;
		const viewerId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		const characters = await ctx.db
			.query("characters")
			.withIndex("by_guild", (q) => q.eq("guildId", guild._id).eq("inRoster", true))
			.collect();
		// Each player's characters in this guild.
		const claims = await Promise.all(
			characters.map((c) =>
				ctx.db
					.query("ownedCharacters")
					.withIndex("by_slug", (q) => q.eq("flavor", c.flavor).eq("region", c.region).eq("slug", c.slug))
					.first(),
			),
		);
		const byUser = new Map<Id<"users">, Doc<"characters">[]>();
		for (const [i, c] of characters.entries()) {
			const claim = claims[i];
			if (!claim) continue;
			byUser.set(claim.userId, [...(byUser.get(claim.userId) ?? []), c]);
		}
		const userEntries = [...byUser.entries()];
		const [addonRows, viewerRow] = await Promise.all([
			Promise.all(userEntries.map(([userId]) => addonRow(ctx, userId))),
			viewerId ? addonRow(ctx, viewerId) : Promise.resolve(null),
		]);
		const people = [];
		for (const [i, [userId, theirs]] of userEntries.entries()) {
			const row = addonRows[i];
			if (!row?.list) continue;
			if (!canSeeAddons(row.share, { isOwner: userId === viewerId, isMember })) continue;
			const main = [...theirs].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))[0];
			people.push({
				character: { slug: main.slug, name: main.name, classId: main.classId, level: main.level },
				alts: theirs.length - 1,
				capturedAt: row.capturedAt,
				count: row.list.length,
				list: row.list,
			});
		}
		people.sort((a, b) => a.character.name.localeCompare(b.character.name));
		const addons = await summarize(ctx, people);
		return {
			isMember,
			/** Whether the viewer shares theirs (to point them at the setting). */
			viewerShares: viewerId ? (viewerRow?.share ?? "none") : null,
			people: people.map(({ list: _list, ...p }) => p),
			addons,
		};
	},
});
