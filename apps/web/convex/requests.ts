import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server";
import type { Delivery } from "./addonPayload";
import { noteDelivery, noteRequest } from "./feed";
import { itemRow } from "./guilds";
import { pickProfile } from "./helper";
import { notify, notifyMailed, notifyRequester } from "./notifications";
import { vRegion } from "./schema";
import { untradeable } from "./shared/itemInfo";
import {
	ACTIVE,
	type Action,
	ASK_MS,
	canChange,
	canHelpFromInventory,
	check,
	deliveredQuantity,
	deliveryName,
	deliveryOutcome,
	deliveryParticipants,
	deliveryProgress,
	EXPIRE_MS,
	isStale,
	mailNews,
	matsAdd,
	matsCheck,
	matsProgress,
	matsState,
	nextStatus,
	ongoingUntil,
	remainingQuantity,
	rosterCharacters,
	sameCharacter,
	shouldExpire,
	sumInventory,
	validateNew,
} from "./shared/requests";

// Guild requests (rules: shared/requests.ts). Only signed-in members of the
// guild (a claimed character in its roster) see or act on them, whatever the
// guild's visibility. The inventory scan behind the mats check is private:
// only the requester ever sees counts, and only for their own requests.

/** The requester's closed requests stay in "Mine" this long. */
const RECENT_CLOSED_MS = 14 * 86_400_000;

type Ctx = QueryCtx | MutationCtx;

async function guildByKey(ctx: Ctx, region: Doc<"guilds">["region"], slug: string) {
	return await ctx.db
		.query("guilds")
		.withIndex("by_key", (q) => q.eq("flavor", "forever").eq("region", region).eq("slug", slug))
		.unique();
}

async function recipeRow(ctx: Ctx, recipeId: number) {
	return await ctx.db
		.query("recipes")
		.withIndex("by_recipeId", (q) => q.eq("recipeId", recipeId))
		.unique();
}

/** The user's claimed characters that are in this guild's roster now. */
export async function charactersIn(ctx: Ctx, userId: Id<"users">, guildId: Id<"guilds">) {
	const owned = await ctx.db
		.query("ownedCharacters")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.collect();
	const rows = await Promise.all(
		owned.map((c) =>
			ctx.db
				.query("characters")
				.withIndex("by_slug", (q) => q.eq("flavor", c.flavor).eq("region", c.region).eq("slug", c.slug))
				.first(),
		),
	);
	return rosterCharacters(rows, guildId).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
}

/** The signed-in viewer as a member of this guild, or null (signed out, or no character in it). */
export async function membership(ctx: Ctx, guild: Doc<"guilds">) {
	const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
	if (!userId) return null;
	const characters = await charactersIn(ctx, userId, guild._id);
	return characters.length ? { userId, characters } : null;
}

/** `userId` as a member of this guild (a claimed character in its roster), or the player-facing reason not. */
async function requireMember(ctx: Ctx, guild: Doc<"guilds">, userId: Id<"users"> | null) {
	const characters = userId ? await charactersIn(ctx, userId, guild._id) : [];
	if (!userId || !characters.length)
		throw new ConvexError("Only this guild's members can do that. Claim your character first.");
	return { userId, characters };
}

/** Requests are for things a guildmate can hand over: not "Binds when picked up", "Soulbound" or "Quest Item". */
async function requireTradeable(ctx: Ctx, itemId: number, why: string) {
	const item = await itemRow(ctx, itemId);
	const line = untradeable(item?.tooltip);
	if (item && line) throw new ConvexError(`${item.name}: ${line}, so ${why}.`);
}

/** Recipe ids each of these characters knows (with the addon's newer reads). */
async function knownRecipes(ctx: Ctx, characters: Doc<"characters">[]) {
	const out = new Map<Id<"characters">, Set<number>>();
	for (const c of characters) {
		const profile = await pickProfile(ctx, c);
		out.set(c._id, new Set(profile.professions.flatMap((p) => p.knownRecipes ?? [])));
	}
	return out;
}

/** Profession ids any of these characters has. */
async function professionIds(ctx: Ctx, characters: Doc<"characters">[]) {
	const out = new Set<number>();
	for (const c of characters) for (const p of (await pickProfile(ctx, c)).professions) out.add(p.id);
	return out;
}

/**
 * The guildmate asked to craft: a character in this guild's roster (not one
 * of the requester's) who knows the recipe, and the user who claimed it.
 * Throws the player-facing reason.
 */
async function crafterFor(ctx: Ctx, guildId: Id<"guilds">, slug: string, recipeId: number, requester: Id<"users">) {
	const row = (
		await ctx.db
			.query("characters")
			.withIndex("by_guild", (q) => q.eq("guildId", guildId).eq("inRoster", true))
			.collect()
	).find((m) => m.slug === slug);
	if (!row) throw new ConvexError("That crafter isn't in the guild.");
	const owner = await ctx.db
		.query("ownedCharacters")
		.withIndex("by_slug", (q) => q.eq("flavor", row.flavor).eq("region", row.region).eq("slug", row.slug))
		.first();
	if (!owner) throw new ConvexError(`${row.name} isn't on Guildie yet, so they couldn't answer. Ask someone else.`);
	if (owner.userId === requester) throw new ConvexError("That's one of your own characters.");
	const profile = await pickProfile(ctx, row);
	if (!profile.professions.some((p) => p.knownRecipes?.includes(recipeId)))
		throw new ConvexError(`${row.name} doesn't know this recipe (as far as Guildie knows).`);
	return { userId: owner.userId, character: brief(row) };
}

/** Guildmates (not `except`'s characters) who know a recipe, highest level first. */
export async function craftersOf(ctx: Ctx, guildId: Id<"guilds">, recipeId: number, except: Id<"users">) {
	const roster = await ctx.db
		.query("characters")
		.withIndex("by_guild", (q) => q.eq("guildId", guildId).eq("inRoster", true))
		.collect();
	const own = new Set(
		(
			await ctx.db
				.query("ownedCharacters")
				.withIndex("by_user", (q) => q.eq("userId", except))
				.collect()
		).map((c) => c.slug),
	);
	const out = [];
	for (const m of roster) {
		if (own.has(m.slug)) continue;
		const profile = await pickProfile(ctx, m);
		if (!profile.professions.some((p) => p.knownRecipes?.includes(recipeId))) continue;
		// Only players on Guildie can answer an ask.
		const owner = await ctx.db
			.query("ownedCharacters")
			.withIndex("by_slug", (q) => q.eq("flavor", m.flavor).eq("region", m.region).eq("slug", m.slug))
			.first();
		out.push({ ...brief(m), onGuildie: !!owner, level: m.level });
	}
	return out
		.sort((a, b) => Number(b.onGuildie) - Number(a.onGuildie) || b.level - a.level || a.name.localeCompare(b.name))
		.map(({ level: _, ...c }) => c);
}

const brief = (c: Pick<Doc<"characters">, "slug" | "name" | "classId">) => ({
	slug: c.slug,
	name: c.name,
	classId: c.classId,
});

/** The player's inventory scans, every claimed character. Private. */
async function scansOf(ctx: Ctx, userId: Id<"users">) {
	return await ctx.db
		.query("inventories")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.collect();
}

/** Ongoing requests past their end date count as closed before the daily cron gets to them. */
const live = (r: Doc<"requests">, now: number) => !(r.ongoing && r.until !== undefined && r.until <= now);

export async function activeIn(ctx: Ctx, guildId: Id<"guilds">) {
	const now = Date.now();
	const lists = await Promise.all(
		ACTIVE.map((status) =>
			ctx.db
				.query("requests")
				.withIndex("by_guild_status", (q) => q.eq("guildId", guildId).eq("status", status))
				.collect(),
		),
	);
	return lists.flat().filter((r) => live(r, now));
}

export async function activeOf(ctx: Ctx, userId: Id<"users">) {
	const now = Date.now();
	const lists = await Promise.all(
		ACTIVE.map((status) =>
			ctx.db
				.query("requests")
				.withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", status))
				.collect(),
		),
	);
	return lists.flat().filter((r) => live(r, now));
}

type ItemCache = Map<number, Promise<Doc<"items"> | null>>;
function cachedItem(ctx: Ctx, items: ItemCache, itemId: number) {
	let pending = items.get(itemId);
	if (!pending) {
		pending = itemRow(ctx, itemId);
		items.set(itemId, pending);
	}
	return pending;
}

/** A request as the page shows it to `viewer`. */
async function view(
	ctx: QueryCtx,
	r: Doc<"requests">,
	viewer: { userId: Id<"users">; known: Set<number>; professions?: Set<number> },
	items: ItemCache,
	scans: () => Promise<Doc<"inventories">[]>,
	now: number,
) {
	const item = r.itemId !== undefined ? await cachedItem(ctx, items, r.itemId) : null;
	const recipe = r.recipeId !== undefined ? await recipeRow(ctx, r.recipeId) : null;
	const mine = r.userId === viewer.userId;
	const reagents = recipe
		? await Promise.all(
				recipe.reagents.map(async (x) => {
					const known = await cachedItem(ctx, items, x.itemId);
					return { ...x, icon: known?.icon, quality: known?.quality };
				}),
			)
		: [];
	const active = r.status === "open" || r.status === "claimed";
	// Have/need per reagent: the requester only, while it's open.
	const check =
		mine && r.kind === "craft" && recipe && r.status === "open"
			? matsCheck(recipe.reagents, r.quantity, await scans())
			: undefined;
	const ongoing = !!r.ongoing;
	// Crafts the viewer knows, then crafts in a profession they have: first in the list.
	const fit =
		r.kind === "craft" && !mine && recipe
			? viewer.known.has(recipe.recipeId)
				? 2
				: viewer.professions?.has(recipe.professionId)
					? 1
					: 0
			: 0;
	// Ongoing, someone else's: how many the viewer has (their own scans; only they see it).
	const have =
		ongoing && active && !mine && r.itemId !== undefined
			? (sumInventory(await scans()).counts.get(r.itemId) ?? 0)
			: undefined;
	return {
		_id: r._id,
		kind: r.kind,
		status: r.status,
		quantity: r.quantity,
		receivedQuantity: r.receivedQuantity ?? 0,
		sentQuantity: r.sentQuantity ?? 0,
		deliveredQuantity: deliveredQuantity(r),
		/** Reported sent but not yet reported collected by the requester. */
		uncollectedQuantity: (r.senders ?? []).reduce((n, x) => n + Math.max(0, x.sent - x.received), 0),
		ongoing,
		until: r.until,
		have,
		note: r.note,
		item: item
			? { itemId: item.itemId, name: item.name, quality: item.quality, icon: item.icon, tooltip: item.tooltip }
			: r.itemId !== undefined
				? { itemId: r.itemId, name: `Item ${r.itemId}`, quality: "COMMON", icon: undefined, tooltip: [] }
				: null,
		recipe: recipe ? { recipeId: recipe.recipeId, name: recipe.name, profession: recipe.profession, reagents } : null,
		requester: r.character,
		mine,
		claim: r.claim
			? {
					character: r.claim.character,
					claimedAt: r.claim.claimedAt,
					sentAt: r.claim.sentAt,
					mine: r.claim.userId === viewer.userId,
				}
			: null,
		/** Crafts: who was asked, until they answer; `mine`: the viewer was. */
		ask: r.ask ? { character: r.ask.character, askedAt: r.ask.askedAt, mine: r.ask.userId === viewer.userId } : null,
		lastAsk: r.lastAsk ?? null,
		/** The requester's own craft with nobody asked (declined, lapsed): who else could make it. */
		crafters:
			mine && r.kind === "craft" && r.status === "open" && !r.ask && recipe
				? await craftersOf(ctx, r.guildId, recipe.recipeId, viewer.userId)
				: null,
		/** Accepted crafts: mats delivered per reagent (the requester and the crafter see it). */
		matsProgress:
			r.kind === "craft" && recipe && r.claim && (mine || r.claim.userId === viewer.userId)
				? matsProgress(recipe.reagents, r.quantity, r.matsSent, r.matsReceived)
				: null,
		mats: r.mats ? { state: r.mats.state, declared: r.mats.declared } : null,
		matsCheck: check && {
			reagents: check.reagents,
			scanned: check.scanned,
			bagsAt: check.bagsAt,
			bankAt: check.bankAt,
			covered: check.covered,
		},
		createdAt: r.createdAt,
		lastActivityAt: r.lastActivityAt,
		closedAt: r.closedAt,
		stale: isStale(r, now),
		fit,
		// Crafts: an ask to the viewer, and crafts they're making. Items: what their bags cover.
		canHelp:
			r.kind === "craft"
				? active && (r.ask?.userId === viewer.userId || r.claim?.userId === viewer.userId)
				: canHelpFromInventory(r, mine, viewer.known, active && !mine ? await scans() : [], recipe?.reagents),
	};
}

/**
 * The Requests page: the guild's open and claimed requests, plus the
 * viewer's own recently closed ones. Null for anyone who isn't a member.
 */
export const list = query({
	args: { region: vRegion, slug: v.string() },
	handler: async (ctx, { region, slug }) => {
		const guild = await guildByKey(ctx, region, slug);
		if (!guild) return null;
		const member = await membership(ctx, guild);
		if (!member) return { member: false as const };
		const now = Date.now();
		const [knownMap, professions, activeRows, closedLists] = await Promise.all([
			knownRecipes(ctx, member.characters),
			professionIds(ctx, member.characters),
			activeIn(ctx, guild._id),
			Promise.all(
				(["done", "cancelled", "expired"] as const).map((status) =>
					ctx.db
						.query("requests")
						.withIndex("by_user_status", (q) => q.eq("userId", member.userId).eq("status", status))
						.order("desc")
						.take(50),
				),
			),
		]);
		const known = new Set([...knownMap.values()].flatMap((s) => [...s]));
		const rows = [
			...activeRows,
			...closedLists.flat().filter((r) => r.guildId === guild._id && now - (r.closedAt ?? 0) < RECENT_CLOSED_MS),
		];
		const items: ItemCache = new Map();
		let scansPromise: Promise<Doc<"inventories">[]> | undefined;
		const lazyScans = () => (scansPromise ??= scansOf(ctx, member.userId));
		const out = await Promise.all(
			rows.map((r) => view(ctx, r, { userId: member.userId, known, professions }, items, lazyScans, now)),
		);
		out.sort((a, b) => b.fit - a.fit || b.lastActivityAt - a.lastActivityAt);
		return {
			member: true as const,
			characters: member.characters.map(brief),
			requests: out,
		};
	},
});

/** The craft form: guildmates who know a recipe, and which of them are on Guildie (only they can be asked). */
export const crafters = query({
	args: { region: vRegion, slug: v.string(), recipeId: v.number() },
	handler: async (ctx, { region, slug, recipeId }) => {
		const guild = await guildByKey(ctx, region, slug);
		const member = guild && (await membership(ctx, guild));
		if (!guild || !member) return null;
		return await craftersOf(ctx, guild._id, recipeId, member.userId);
	},
});

/** The viewer's characters in this guild, to request as; null for non-members. */
export const me = query({
	args: { region: vRegion, slug: v.string() },
	handler: async (ctx, { region, slug }) => {
		const guild = await guildByKey(ctx, region, slug);
		const member = guild && (await membership(ctx, guild));
		return member ? { characters: member.characters.map(brief) } : null;
	},
});

/** The item panel: this guild's open requests for an item, and whether the viewer may add one. */
export const forItem = query({
	args: { region: vRegion, slug: v.string(), itemId: v.number() },
	handler: async (ctx, { region, slug, itemId }) => {
		const guild = await guildByKey(ctx, region, slug);
		if (!guild) return null;
		const member = await membership(ctx, guild);
		if (!member) return null;
		const known = new Set([...(await knownRecipes(ctx, member.characters)).values()].flatMap((s) => [...s]));
		const now = Date.now();
		const items: ItemCache = new Map();
		const rows = (await activeIn(ctx, guild._id)).filter((r) => r.itemId === itemId);
		const requests = [];
		for (const r of rows)
			requests.push(
				await view(ctx, r, { userId: member.userId, known }, items, () => scansOf(ctx, member.userId), now),
			);
		return { guild: { name: guild.name }, characters: member.characters.map(brief), requests };
	},
});

/**
 * The sidebar: per guild of the viewer's, how many open requests they could
 * fill, and their own requests that have gone quiet ("Still need this?").
 */
export const sidebar = query({
	args: {},
	handler: async (ctx) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) return null;
		const now = Date.now();
		const [mine, owned, scans] = await Promise.all([
			activeOf(ctx, userId),
			ctx.db
				.query("ownedCharacters")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			scansOf(ctx, userId),
		]);
		const charRows = await Promise.all(
			owned.map((c) =>
				ctx.db
					.query("characters")
					.withIndex("by_slug", (q) => q.eq("flavor", c.flavor).eq("region", c.region).eq("slug", c.slug))
					.first(),
			),
		);
		const byGuild = new Map<Id<"guilds">, Doc<"characters">[]>();
		for (const row of charRows) {
			if (row?.inRoster) byGuild.set(row.guildId, [...(byGuild.get(row.guildId) ?? []), row]);
		}
		const guilds = (
			await Promise.all(
				[...byGuild.entries()].map(async ([guildId, characters]) => {
					const [guild, knownMap, active] = await Promise.all([
						ctx.db.get(guildId),
						knownRecipes(ctx, characters),
						activeIn(ctx, guildId),
					]);
					if (!guild) return null;
					const known = new Set([...knownMap.values()].flatMap((s) => [...s]));
					const candidates = active.filter(
						(r) => r.kind !== "craft" && r.status === "open" && r.userId !== userId && !r.ongoing,
					);
					const recipeIds = [...new Set(candidates.flatMap((r) => (r.recipeId !== undefined ? [r.recipeId] : [])))];
					const recipeDocs = await Promise.all(recipeIds.map((id) => recipeRow(ctx, id)));
					const recipeMap = new Map(recipeIds.map((id, i) => [id, recipeDocs[i]]));
					let canHelp = 0;
					for (const r of active) {
						// Crafts asked of you, waiting for an answer.
						if (r.kind === "craft") {
							if (r.ask?.userId === userId) canHelp++;
							continue;
						}
						// Fixed amounts only: any Silk in your bags would light this up for weeks.
						if (r.status !== "open" || r.userId === userId || r.ongoing) continue;
						const recipe = r.recipeId !== undefined ? (recipeMap.get(r.recipeId) ?? null) : null;
						if (canHelpFromInventory(r, false, known, scans, recipe?.reagents)) canHelp++;
					}
					const stale = mine.filter((r) => r.guildId === guildId && isStale(r, now)).length;
					return { region: guild.region, slug: guild.slug, name: guild.name, canHelp, stale };
				}),
			)
		).filter((g) => g !== null);
		return { guilds };
	},
});

/**
 * The craft request form: do my bags and bank (as of my last /reload or
 * logout with the Guildie app running) cover the reagents for `quantity`?
 * Only the signed-in player's own scans.
 */
export const matsPreview = query({
	args: { recipeId: v.number(), quantity: v.number() },
	handler: async (ctx, { recipeId, quantity }) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) return null;
		const recipe = await recipeRow(ctx, recipeId);
		if (!recipe) return null;
		const q = Math.min(Math.max(1, Math.floor(quantity) || 1), 1000);
		return matsCheck(recipe.reagents, q, await scansOf(ctx, userId));
	},
});

/** The viewer's own active item request, as the request form needs it to change it. */
function myRequest(r: Doc<"requests"> | undefined) {
	return r
		? {
				requestId: r._id,
				status: r.status,
				ongoing: !!r.ongoing,
				quantity: r.quantity,
				until: r.until,
				note: r.note,
			}
		: undefined;
}

/** The character to act as: the one asked for (if it's theirs), else the first that fits. */
function pickCharacter(
	characters: Doc<"characters">[],
	slug: string | undefined,
	fits = (_: Doc<"characters">) => true,
) {
	const chosen = slug ? characters.find((c) => c.slug === slug) : undefined;
	if (slug && !chosen) throw new ConvexError("That isn't one of your characters in this guild.");
	if (chosen) return fits(chosen) ? chosen : undefined;
	return characters.find(fits);
}

const vNewRequest = {
	kind: v.union(v.literal("item"), v.literal("craft")),
	itemId: v.optional(v.number()),
	recipeId: v.optional(v.number()),
	quantity: v.number(),
	note: v.optional(v.string()),
	/** The character asking (one of theirs in the guild); default: their highest level. */
	character: v.optional(v.string()),
	/** Crafts: "I have the mats". */
	declared: v.optional(v.boolean()),
	/** Crafts: the guildmate asked to craft it (a character slug in the guild who knows the recipe). */
	crafter: v.optional(v.string()),
	/** Items: "send me any you have", for `days` (14, 30 or 90). `quantity` is ignored. */
	ongoing: v.optional(v.boolean()),
	days: v.optional(v.number()),
};

const vNewRequestObject = v.object(vNewRequest);
export type NewRequest = Infer<typeof vNewRequestObject>;

export const create = mutation({
	args: { region: vRegion, slug: v.string(), ...vNewRequest },
	handler: async (ctx, { region, slug, ...args }) => {
		const guild = await guildByKey(ctx, region, slug);
		if (!guild) throw new ConvexError("No such guild");
		return await createRequest(ctx, (await getAuthUserId(ctx)) as Id<"users"> | null, guild, args);
	},
});

/** A new request in `guild`, as `userId` (the site, and AI apps: mcpWrite.ts). Returns its id. */
export async function createRequest(
	ctx: MutationCtx,
	userId: Id<"users"> | null,
	guild: Doc<"guilds">,
	args: NewRequest,
) {
	const member = await requireMember(ctx, guild, userId);
	const character = pickCharacter(member.characters, args.character)!;
	const ongoing = !!args.ongoing;
	if (ongoing && args.kind !== "item") throw new ConvexError("Only items can be ongoing requests.");
	const now = Date.now();
	const active = (await activeOf(ctx, member.userId)).filter((r) => r.guildId === guild._id);
	let fields: { quantity: number; note?: string; until?: number };
	try {
		fields = validateNew({
			ongoing,
			quantity: args.quantity,
			note: args.note,
			openCount: active.filter((r) => !!r.ongoing === ongoing).length,
		});
		if (ongoing) fields.until = ongoingUntil(args.days ?? 0, now);
	} catch (error) {
		throw new ConvexError((error as Error).message);
	}

	let itemId = args.itemId;
	let recipeId: number | undefined;
	let mats: Doc<"requests">["mats"];
	let ask: Doc<"requests">["ask"];
	if (args.kind === "item") {
		if (itemId === undefined || !Number.isInteger(itemId) || itemId < 1) throw new ConvexError("Which item?");
		await requireTradeable(ctx, itemId, "nobody can send it to you");
	} else {
		if (args.recipeId === undefined) throw new ConvexError("Which recipe?");
		const recipe = await recipeRow(ctx, args.recipeId);
		if (!recipe) throw new ConvexError("Guildie doesn't know that recipe.");
		recipeId = recipe.recipeId;
		itemId = recipe.craftedItemId;
		if (itemId !== undefined) await requireTradeable(ctx, itemId, "only whoever crafts it can have it");
		if (!args.crafter) throw new ConvexError("Who should craft it?");
		ask = { ...(await crafterFor(ctx, guild._id, args.crafter, recipe.recipeId, member.userId)), askedAt: now };
		const checked = matsCheck(recipe.reagents, fields.quantity, await scansOf(ctx, member.userId));
		const declared = !!args.declared;
		mats = { state: matsState(checked.covered, declared), declared, checkedAt: checked.checkedAt };
	}
	// One item request per item, fixed or ongoing (change that one instead).
	if (args.kind === "item" && active.some((r) => r.kind === "item" && r.itemId === itemId))
		throw new ConvexError("You already have a request for this item. Change that one instead.");
	if (active.some((r) => r.kind === args.kind && r.itemId === itemId && r.recipeId === recipeId))
		throw new ConvexError("You already have an open request for this.");

	const request = {
		guildId: guild._id,
		userId: member.userId,
		character: brief(character),
		kind: args.kind,
		itemId,
		recipeId,
		...fields,
		...(ongoing ? { ongoing: true } : {}),
		status: "open" as const,
		mats,
		...(ask ? { ask } : {}),
		createdAt: now,
		lastActivityAt: now,
	};
	const id = await ctx.db.insert("requests", request);
	await noteRequest(ctx, "request", { ...request, _id: id });
	if (ask) {
		const created = await ctx.db.get(id);
		if (created) await notify(ctx, ask.userId, created, "craftAsked", request.character);
	}
	return id;
}

/**
 * Everything else that happens to a request. Crafts: ask a crafter (again,
 * after a decline), accept or decline (the crafter), back out (the crafter)
 * or take it back (the requester). Any request: mark done, cancel, keep
 * ("still need this"). Old claims can still be released, and old item claims
 * marked sent. Each counts as activity, and the other side hears about it.
 */
export const act = mutation({
	args: {
		requestId: v.id("requests"),
		action: v.union(
			v.literal("claim"),
			v.literal("ask"),
			v.literal("accept"),
			v.literal("decline"),
			v.literal("unclaim"),
			v.literal("markSent"),
			v.literal("complete"),
			v.literal("cancel"),
			v.literal("keep"),
		),
		/** Asks: the crafter's character slug. */
		character: v.optional(v.string()),
	},
	handler: async (ctx, { requestId, action, character }) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) throw new ConvexError("Not signed in");
		await actOnRequest(ctx, userId, requestId, action, character);
	},
});

export type RequestAction = Exclude<Action, "setMats">;

/** One of `act`'s actions on a request, as `userId` (the site, and AI apps: mcpWrite.ts). */
export async function actOnRequest(
	ctx: MutationCtx,
	userId: Id<"users">,
	requestId: Id<"requests">,
	action: RequestAction,
	characterSlug?: string,
) {
	const r = await ctx.db.get(requestId);
	if (!r) throw new ConvexError("That request is gone.");
	const guild = await ctx.db.get(r.guildId);
	if (!guild) throw new ConvexError("That request is gone.");
	// The requester can always close their own; everyone else must be in the guild now.
	const characters = await charactersIn(ctx, userId, guild._id);
	if (r.userId !== userId && characters.length === 0) throw new ConvexError("Only this guild's members can do that.");
	const verdict = check(action as Action, ruleView(r), { userId });
	if (!verdict.ok) throw new ConvexError(verdict.error);

	const now = Date.now();
	const status = nextStatus(action as Action, r.status);
	const patch: Partial<Doc<"requests">> = { status, lastActivityAt: now };
	let asked: Doc<"requests">["ask"];
	if (action === "ask") {
		if (!characterSlug || r.recipeId === undefined) throw new ConvexError("Who should craft it?");
		asked = { ...(await crafterFor(ctx, guild._id, characterSlug, r.recipeId, userId)), askedAt: now };
		patch.ask = asked;
	}
	if (action === "accept" && r.ask) {
		patch.claim = { userId, character: r.ask.character, claimedAt: now };
		patch.ask = undefined;
	}
	if (action === "decline" && r.ask) {
		patch.ask = undefined;
		patch.lastAsk = { character: r.ask.character, outcome: "declined", at: now };
	}
	if (action === "unclaim") {
		patch.claim = undefined;
		if (r.kind === "craft" && r.claim) patch.lastAsk = { character: r.claim.character, outcome: "backedOut", at: now };
	}
	if (action === "markSent" && r.claim) patch.claim = { ...r.claim, sentAt: now };
	if (status === "done" || status === "cancelled") {
		patch.closedAt = now;
		patch.ask = undefined;
	}
	await ctx.db.patch(requestId, patch);

	// The guild's feed: a crafter taking it on, and fulfilled (done).
	if (action === "accept" && r.ask) await noteRequest(ctx, "claim", r, r.ask.character);
	if (status === "done" && r.status !== "done")
		await noteRequest(ctx, "fulfilled", r, patch.claim?.character ?? r.claim?.character);
	// The other side hears about it.
	if (asked) await notify(ctx, asked.userId, r, "craftAsked", r.character);
	if (action === "accept" && r.ask) await notifyRequester(ctx, r, "craftAccepted", r.ask.character);
	if (action === "decline" && r.ask) await notifyRequester(ctx, r, "craftDeclined", r.ask.character);
	if (action === "markSent" && r.claim) await notifyRequester(ctx, r, "craftSent", r.claim.character);
	if (action === "unclaim" && r.kind === "craft" && r.claim) {
		if (r.claim.userId === userId) await notifyRequester(ctx, r, "craftBackedOut", r.claim.character);
		else await notify(ctx, r.claim.userId, r, "craftWithdrawn", r.character);
	}
	if (action === "cancel" && r.kind === "craft") {
		const crafter = r.claim?.userId ?? r.ask?.userId;
		if (crafter) await notify(ctx, crafter, r, "craftWithdrawn", r.character);
	}
}

/** Crafts, while open: tick or untick "I have the mats". */
export const setDeclared = mutation({
	args: { requestId: v.id("requests"), declared: v.boolean() },
	handler: async (ctx, { requestId, declared }) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) throw new ConvexError("Not signed in");
		await setMatsDeclared(ctx, userId, requestId, declared);
	},
});

export async function setMatsDeclared(
	ctx: MutationCtx,
	userId: Id<"users">,
	requestId: Id<"requests">,
	declared: boolean,
) {
	const r = await ctx.db.get(requestId);
	if (!r) throw new ConvexError("That request is gone.");
	const verdict = check("setMats", ruleView(r), { userId });
	if (!verdict.ok) throw new ConvexError(verdict.error);
	const covered = r.mats?.state === "inventory";
	await ctx.db.patch(requestId, {
		mats: { state: matsState(covered, declared), declared, checkedAt: r.mats?.checkedAt },
		lastActivityAt: Date.now(),
	});
}

/**
 * The requester changes their own ongoing request: how long (from now), the
 * note. Fixed amounts aren't changed, only cancelled (canChange).
 */
export const update = mutation({
	args: {
		requestId: v.id("requests"),
		/** 14, 30 or 90 days from now; left out keeps the end date it has. */
		days: v.optional(v.number()),
		note: v.optional(v.string()),
	},
	handler: async (ctx, { requestId, ...change }) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) throw new ConvexError("Not signed in");
		await updateOngoing(ctx, userId, requestId, change);
	},
});

/** `update`, as `userId`: an ongoing request's end date (days from now) and note. */
export async function updateOngoing(
	ctx: MutationCtx,
	userId: Id<"users">,
	requestId: Id<"requests">,
	args: { days?: number; note?: string },
) {
	const r = await ctx.db.get(requestId);
	if (!r || !live(r, Date.now())) throw new ConvexError("That request is gone.");
	const verdict = canChange(ruleView(r), userId);
	if (!verdict.ok) throw new ConvexError(verdict.error);
	const now = Date.now();
	let note: string | undefined;
	let until = r.until;
	try {
		// openCount 0: it's already one of theirs, so the cap doesn't apply.
		({ note } = validateNew({ ongoing: true, quantity: 0, note: args.note, openCount: 0 }));
		if (args.days !== undefined || until === undefined) until = ongoingUntil(args.days ?? 0, now);
	} catch (error) {
		throw new ConvexError((error as Error).message);
	}
	await ctx.db.patch(r._id, { note, until, lastActivityAt: now });
}

const ruleView = (r: Doc<"requests">) => ({
	kind: r.kind,
	status: r.status,
	ongoing: r.ongoing,
	until: r.until,
	requester: r.userId as string,
	ask: r.ask && { userId: r.ask.userId as string },
	claim: r.claim && { userId: r.claim.userId as string, sentAt: r.claim.sentAt },
	lastActivityAt: r.lastActivityAt,
});

/**
 * After an upload brings a newer bag or bank read: re-check the player's
 * open craft requests. Claimed ones keep their state (the mats may well be
 * in the mail to the crafter by now).
 */
export async function refreshMats(ctx: MutationCtx, userId: Id<"users">) {
	const open = await ctx.db
		.query("requests")
		.withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "open"))
		.collect();
	const crafts = open.filter((r) => r.kind === "craft" && r.recipeId !== undefined);
	if (!crafts.length) return;
	const scans = await scansOf(ctx, userId);
	for (const r of crafts) {
		const recipe = await recipeRow(ctx, r.recipeId!);
		if (!recipe) continue;
		const checked = matsCheck(recipe.reagents, r.quantity, scans);
		const declared = r.mats?.declared ?? false;
		const state = matsState(checked.covered, declared);
		// Not activity: the requester didn't do anything.
		if (state !== r.mats?.state || checked.checkedAt !== r.mats?.checkedAt)
			await ctx.db.patch(r._id, { mats: { state, declared, checkedAt: checked.checkedAt } });
	}
}

/**
 * Daily: fixed-amount requests with no activity for 30 days close as
 * expired; so do ongoing ones past their end date, and ongoing ones whose
 * requester has no character left in the guild.
 */
export const expireStale = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const BATCH = 200;
		let closed = 0;
		for (const status of ACTIVE) {
			const rows = await ctx.db
				.query("requests")
				.withIndex("by_status_activity", (q) => q.eq("status", status).lt("lastActivityAt", now - EXPIRE_MS))
				.filter((q) => q.neq(q.field("ongoing"), true))
				.take(BATCH);
			for (const r of rows) {
				if (!shouldExpire(r, now)) continue;
				await ctx.db.patch(r._id, { status: "expired", closedAt: now });
				await notifyRequester(ctx, r, "requestExpired");
				closed++;
			}
		}
		// Ongoing requests are always "open" and always have an end date.
		const ended = await ctx.db
			.query("requests")
			.withIndex("by_status_until", (q) => q.eq("status", "open").gte("until", 0).lt("until", now))
			.take(BATCH);
		for (const r of ended) {
			await ctx.db.patch(r._id, { status: "expired", closedAt: now });
			await notifyRequester(ctx, r, "requestExpired");
			closed++;
		}
		// Asks to a crafter with no answer in 7 days lapse; the request stays open to ask someone else.
		const asks = await ctx.db
			.query("requests")
			.withIndex("by_status_activity", (q) => q.eq("status", "open").lt("lastActivityAt", now - ASK_MS))
			.filter((q) => q.eq(q.field("kind"), "craft"))
			.take(BATCH);
		for (const r of asks) {
			if (!r.ask || now - r.ask.askedAt < ASK_MS) continue;
			await ctx.db.patch(r._id, {
				ask: undefined,
				lastAsk: { character: r.ask.character, outcome: "lapsed", at: now },
			});
			await notifyRequester(ctx, r, "askLapsed", r.ask.character);
		}
		if (closed >= BATCH) await ctx.scheduler.runAfter(1000, internal.requests.expireStale, {});
		else await ctx.scheduler.runAfter(0, internal.requests.closeOngoingOfLeavers, {});
		return { closed };
	},
});

/**
 * One-off, after craft asks shipped: deletes craft requests still open or
 * claimed from before (no ask, the old claim flow), with the guild's OK.
 * `npx convex run requests:dropLegacyCrafts '{"before": <deploy time ms>}'`.
 */
export const dropLegacyCrafts = internalMutation({
	args: { before: v.number(), dryRun: v.optional(v.boolean()) },
	handler: async (ctx, { before, dryRun }) => {
		const dropped: string[] = [];
		for (const status of ACTIVE) {
			const rows = await ctx.db
				.query("requests")
				.withIndex("by_status_activity", (q) => q.eq("status", status))
				.collect();
			for (const r of rows) {
				if (r.kind !== "craft" || r.createdAt >= before || r.ask) continue;
				dropped.push(`${r._id} (${r.status}, ${r.character.name})`);
				if (!dryRun) await ctx.db.delete(r._id);
			}
		}
		return { dropped };
	},
});

/**
 * One-off, after sends started counting: sends turned away only because the
 * item request wasn't claimed are counted now, on requests still open. Run
 * once per deployment: `npx convex run requests:countEarlierSends '{"dryRun":true}'`.
 */
export const countEarlierSends = internalMutation({
	args: { dryRun: v.optional(v.boolean()) },
	handler: async (ctx, { dryRun }) => {
		const counted: string[] = [];
		for (const row of await ctx.db.query("requestDeliveryEvents").collect()) {
			if (row.rejected !== "request not claimed" || !row.sender || !row.recipient) continue;
			const r = await ctx.db.get(row.requestId);
			if (!r || r.kind !== "item" || r.claim || !ACTIVE.includes(r.status) || r.itemId !== row.itemId) continue;
			if (row.at < r.createdAt || row.sender.slug === r.character.slug) continue;
			if (!sameCharacter(row.recipient.name, r.character)) continue;
			counted.push(`${row.sender.name} sent ${row.quantity}× ${row.itemId} to ${r.character.name}`);
			if (dryRun) continue;
			const progress = deliveryProgress(r, { kind: row.kind, quantity: row.quantity }, row.sender);
			await ctx.db.patch(r._id, {
				...progress,
				lastActivityAt: Math.max(r.lastActivityAt, row.at),
				...(progress.status === "done" ? { closedAt: Date.now() } : {}),
			});
			if (progress.status === "done") await notifyRequester(ctx, r, "requestDone");
			await ctx.db.patch(row._id, { rejected: undefined });
		}
		return { counted };
	},
});

/** Ongoing requests whose requester has no character left in that guild close as expired. */
export const closeOngoingOfLeavers = internalMutation({
	args: { cursor: v.optional(v.union(v.string(), v.null())) },
	handler: async (ctx, { cursor }) => {
		const now = Date.now();
		const page = await ctx.db
			.query("requests")
			.withIndex("by_status_until", (q) => q.eq("status", "open").gte("until", now))
			.paginate({ cursor: cursor ?? null, numItems: 200 });
		const member = new Map<string, boolean>();
		let closed = 0;
		for (const r of page.page) {
			const key = `${r.userId}:${r.guildId}`;
			if (!member.has(key)) member.set(key, (await charactersIn(ctx, r.userId, r.guildId)).length > 0);
			if (member.get(key)) continue;
			await ctx.db.patch(r._id, { status: "expired", closedAt: now });
			closed++;
		}
		if (!page.isDone)
			await ctx.scheduler.runAfter(1000, internal.requests.closeOngoingOfLeavers, { cursor: page.continueCursor });
		return { closed };
	},
});

// ---- For the addon (GuildieData.lua) ------------------------------------------

export type AddonRequest = {
	requestId: string;
	kind: "item" | "craft";
	/** Left out for ongoing requests (older addons then show "requesting 1"). */
	quantity?: number;
	/** Ongoing (addons since ongoing requests; older ones ignore it): "wants all you have", and no "might want" row for them. */
	ongoing?: true;
	name: string;
	/** `{name}-{surname}`: Blizzard's `name` is the first name only (delivery matching). */
	slug: string;
	classId: number;
	claimedBy?: { name: string; slug: string; classId: number };
};

/** Requests per item shown on a tooltip, at most. */
const ADDON_PER_ITEM = 5;
/** Items with requests in the file, at most (newest activity first). */
const ADDON_ITEMS = 300;

/** An accepted craft the player is part of, as the addon matches mail and trades to it (Deliveries.lua). */
export type AddonCraft = {
	requestId: string;
	/** The crafted item; none for an enchant (`enchant` is its name, matched on the trade window). */
	itemId?: number;
	enchant?: string;
	reagents: number[];
	requester: { name: string; slug: string };
	crafter: { name: string; slug: string };
};

/** Accepted crafts the player asked for or is making, oldest first (mats go to the oldest that needs them). */
async function addonCrafts(ctx: QueryCtx, userId: Id<"users">): Promise<AddonCraft[]> {
	const rows = [
		...(await ctx.db
			.query("requests")
			.withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "claimed"))
			.collect()),
		...(await ctx.db
			.query("requests")
			.withIndex("by_claimant", (q) => q.eq("claim.userId", userId).eq("status", "claimed"))
			.collect()),
	].filter((r) => r.kind === "craft" && r.claim && r.recipeId !== undefined);
	rows.sort((a, b) => (a.claim?.claimedAt ?? 0) - (b.claim?.claimedAt ?? 0));
	const out: AddonCraft[] = [];
	const seen = new Set<string>();
	for (const r of rows.slice(0, 100)) {
		if (seen.has(r._id) || !r.claim) continue;
		seen.add(r._id);
		const recipe = await recipeRow(ctx, r.recipeId as number);
		if (!recipe) continue;
		out.push({
			requestId: r._id,
			...(r.itemId !== undefined ? { itemId: r.itemId } : { enchant: recipe.name }),
			reagents: recipe.reagents.map((x) => x.itemId),
			requester: { name: r.character.name, slug: r.character.slug },
			crafter: { name: r.claim.character.name, slug: r.claim.character.slug },
		});
	}
	return out;
}

/**
 * Compact requests for the addon's tooltips: by item id, each guild's active
 * requests (enchants, with no item, are left out), and the player's own
 * counts for its window.
 */
export async function addonRequests(ctx: QueryCtx, guildIds: Id<"guilds">[], userId: Id<"users">) {
	const now = Date.now();
	const rows = (await Promise.all(guildIds.map((id) => activeIn(ctx, id)))).flat();
	// Ongoing first (they lead each tooltip), then newest activity.
	rows.sort((a, b) => Number(!!b.ongoing) - Number(!!a.ongoing) || b.lastActivityAt - a.lastActivityAt);
	const byItem: Record<string, AddonRequest[]> = {};
	let items = 0;
	for (const r of rows) {
		if (r.itemId === undefined) continue;
		const key = String(r.itemId);
		if (!byItem[key]) {
			if (items >= ADDON_ITEMS) continue;
			byItem[key] = [];
			items++;
		}
		if (byItem[key].length >= ADDON_PER_ITEM) continue;
		byItem[key].push({
			requestId: r._id,
			kind: r.kind,
			...(r.ongoing ? { ongoing: true as const } : { quantity: remainingQuantity(r) }),
			name: r.character.name,
			slug: r.character.slug,
			classId: r.character.classId,
			...(r.claim
				? {
						claimedBy: {
							name: r.claim.character.name,
							slug: r.claim.character.slug,
							classId: r.claim.character.classId,
						},
					}
				: {}),
		});
	}
	const mine = await activeOf(ctx, userId);
	return {
		byItem,
		mine: { open: mine.length, stale: mine.filter((r) => isStale(r, now)).length },
		crafts: await addonCrafts(ctx, userId),
	};
}

/**
 * Requests → "What do you need?": items by name, and for those someone else in
 * the guild can craft, the recipe and who knows it. Members only (null else).
 */
export const search = query({
	args: { region: vRegion, slug: v.string(), q: v.string() },
	handler: async (ctx, { region, slug, q }) => {
		const text = q.trim().slice(0, 64);
		const guild = await guildByKey(ctx, region, slug);
		const member = guild && (await membership(ctx, guild));
		if (!guild || !member) return null;
		if (text.length < 2) return [];
		const items = await ctx.db
			.query("items")
			.withSearchIndex("search_name", (s) => s.search("name", text))
			.take(12);
		// Recipes that make these items; crafters only when there are any.
		const recipesByItem = new Map<number, Doc<"recipes">[]>();
		for (const item of items) {
			const made = await ctx.db
				.query("recipes")
				.withIndex("by_craftedItemId", (r) => r.eq("craftedItemId", item.itemId))
				.collect();
			if (made.length) recipesByItem.set(item.itemId, made);
		}
		const mine = new Set(member.characters.map((c) => c.slug));
		// The viewer's own item requests here, so the page offers "Change request" (one per item).
		const myItemRequests = new Map(
			(await activeOf(ctx, member.userId))
				.filter((r) => r.guildId === guild._id && r.kind === "item" && r.itemId !== undefined)
				.map((r) => [r.itemId as number, r]),
		);
		let known = new Map<Id<"characters">, Set<number>>();
		let roster: Doc<"characters">[] = [];
		if (recipesByItem.size) {
			roster = (
				await ctx.db
					.query("characters")
					.withIndex("by_guild", (r) => r.eq("guildId", guild._id).eq("inRoster", true))
					.collect()
			).filter((c) => !mine.has(c.slug));
			known = await knownRecipes(ctx, roster);
		}
		return items.map((item) => {
			const craft = (recipesByItem.get(item.itemId) ?? [])
				.map((recipe) => ({
					recipeId: recipe.recipeId,
					name: recipe.name,
					profession: recipe.profession,
					crafters: roster.filter((c) => known.get(c._id)?.has(recipe.recipeId)).map(brief),
				}))
				.find((r) => r.crafters.length > 0);
			return {
				itemId: item.itemId,
				name: item.name,
				quality: item.quality,
				icon: item.icon,
				kind: item.kind,
				craft,
				untradeable: untradeable(item.tooltip),
				mine: myRequest(myItemRequests.get(item.itemId)),
			};
		});
	},
});

/**
 * Which craft a reagent counts toward: of the crafts this crafter accepted
 * from this requester, the oldest that still needs it (as this side counts),
 * else the one the addon named.
 */
async function matsTarget(ctx: MutationCtx, r: Doc<"requests">, itemId: number, side: "matsSent" | "matsReceived") {
	const claim = r.claim;
	if (!claim) return r;
	const crafts = (
		await ctx.db
			.query("requests")
			.withIndex("by_claimant", (q) => q.eq("claim.userId", claim.userId).eq("status", "claimed"))
			.collect()
	)
		.filter((x) => x.userId === r.userId && x.kind === "craft" && x.recipeId !== undefined)
		.sort((a, b) => (a.claim?.claimedAt ?? 0) - (b.claim?.claimedAt ?? 0));
	for (const x of crafts) {
		const recipe = await recipeRow(ctx, x.recipeId as number);
		const need = (recipe?.reagents.find((g) => g.itemId === itemId)?.quantity ?? 0) * x.quantity;
		const got = x[side]?.find((m) => m.itemId === itemId)?.quantity ?? 0;
		if (need > 0 && got < need) return x;
	}
	return r;
}

/**
 * Called only after helper ingestion verifies ownership of the reporting
 * character. Each report is settled once (counted, or kept with why it
 * didn't count) and only then acknowledged to the addon through the
 * snapshot's `deliveryIds`, so a report that fails here is sent again.
 */
export async function recordDeliveries(
	ctx: MutationCtx,
	userId: Id<"users">,
	character: Doc<"characters">,
	events: Delivery[],
	reporterName = character.name,
	reporterGuid?: string,
) {
	// Not in a guild's roster yet (it can lag): leave the reports unacknowledged for later.
	if (!character.inRoster || !character.guildId) return;
	const settled: string[] = [];
	for (const event of events) {
		settled.push(event.id);
		const requestId = ctx.db.normalizeId("requests", event.requestId);
		if (!requestId) continue;
		const seen = await ctx.db
			.query("requestDeliveryEvents")
			.withIndex("by_character_event", (q) => q.eq("characterId", character._id).eq("eventId", event.id))
			.unique();
		if (seen) continue;
		const r = await ctx.db.get(requestId);
		const observedReporterName = event.reporterName ?? reporterName;
		const reporter = {
			name: observedReporterName,
			characterId: character._id,
			slug: character.slug,
			classId: character.classId,
		};
		const row = {
			guildId: r?.guildId ?? character.guildId,
			reporterGuid,
			itemId: event.itemId,
			characterId: character._id,
			eventId: event.id,
			requestId,
			kind: event.kind,
			quantity: event.quantity,
			at: event.at,
		};
		const recipe = r?.kind === "craft" && r.recipeId !== undefined ? await recipeRow(ctx, r.recipeId) : null;
		const outcome = r
			? deliveryOutcome(
					r,
					event,
					{ userId, slug: character.slug, name: character.name, guildId: character.guildId },
					Date.now(),
					recipe?.reagents.map((x) => x.itemId),
				)
			: { rejected: "request gone" as const };
		if (!r || "rejected" in outcome) {
			const rejected = "rejected" in outcome ? outcome.rejected : undefined;
			const { sender, recipient, method } = deliveryParticipants(event, reporter);
			await ctx.db.insert("requestDeliveryEvents", { ...row, method, sender, recipient, rejected });
			continue;
		}
		// The other side is whoever the request says it should be, when the
		// observed name fits them (a first name alone has no slug to look up).
		const expected = [r.claim?.character, r.character].find((c) => c && sameCharacter(event.other, c));
		const otherSlug = expected ? expected.slug : deliveryName(event.other);
		const knownOther = await ctx.db
			.query("characters")
			.withIndex("by_slug", (q) =>
				q.eq("flavor", character.flavor).eq("region", character.region).eq("slug", otherSlug),
			)
			.first();
		const participants = deliveryParticipants(
			event,
			reporter,
			knownOther
				? { name: knownOther.name, characterId: knownOther._id, slug: knownOther.slug, classId: knownOther.classId }
				: undefined,
		);
		await ctx.db.insert("requestDeliveryEvents", {
			...row,
			method: participants.method,
			sender: participants.sender,
			recipient: participants.recipient,
		});
		// Mats: progress on the oldest craft between these two that still needs them.
		if (outcome.use === "matsSent" || outcome.use === "matsReceived") {
			const side = outcome.use;
			const target = await matsTarget(ctx, r, event.itemId, side);
			await ctx.db.patch(target._id, {
				[side]: matsAdd(target[side], event.itemId, event.quantity),
				lastActivityAt: Math.max(target.lastActivityAt, event.at),
			});
			continue;
		}
		const progress = deliveryProgress(r, event, participants.sender);
		const patch: Partial<Doc<"requests">> = { ...progress, lastActivityAt: Math.max(r.lastActivityAt, event.at) };
		if (event.kind.endsWith("Sent") && r.claim) patch.claim = { ...r.claim, sentAt: r.claim.sentAt ?? event.at };
		if (progress.status === "done" && r.status !== "done") patch.closedAt = Date.now();
		// Mail came back and the request is short again.
		if (progress.status !== "done" && r.status === "done") patch.closedAt = undefined;
		await ctx.db.patch(r._id, patch);
		if (progress.status === "done" && r.status !== "done") await notifyRequester(ctx, r, "requestDone");
		// Mailed by a guildmate (not one of the requester's own characters) and not collected yet.
		if (userId !== r.userId && mailNews(r, event, participants.sender))
			await notifyMailed(ctx, r, event, { name: character.name, slug: character.slug, classId: character.classId });
		if (participants.received) {
			await noteDelivery(
				ctx,
				r,
				event,
				{ ...brief(character), name: observedReporterName },
				participants.sender,
				progress.status === "done",
			);
		}
	}
	const snapshot = await ctx.db
		.query("addonSnapshots")
		.withIndex("by_slug", (q) =>
			q.eq("flavor", character.flavor).eq("region", character.region).eq("slug", character.slug),
		)
		.unique();
	if (snapshot && settled.length) {
		const deliveryIds = [...new Set([...(snapshot.deliveryIds ?? []), ...settled])].slice(-200);
		await ctx.db.patch(snapshot._id, { deliveryIds });
	}
}

/** Internal batches contain only payloads already validated and ownership-checked by helper.ingest. */
export const applyDeliveries = internalMutation({
	args: {
		userId: v.id("users"),
		characterId: v.id("characters"),
		events: v.array(v.any()),
		reporterName: v.optional(v.string()),
		reporterGuid: v.optional(v.string()),
	},
	handler: async (ctx, { userId, characterId, events, reporterName, reporterGuid }): Promise<void> => {
		const character = await ctx.db.get(characterId);
		if (character) await recordDeliveries(ctx, userId, character, events, reporterName, reporterGuid);
	},
});
