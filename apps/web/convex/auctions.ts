import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server";
import { ownCharacters } from "./mcp";
import { vRegion } from "./schema";
import { HOUSE_IDS, type Home, homesOf, rankByName, WANTED_MS } from "./shared/auctions";
import type { Region } from "./shared/wow";

// Auction house prices (docs/auction-house.md). They come from Forever AH
// (forever-ah.com), which reads every house from Blizzard's API each hour.
// Guildie keeps its own copy of the houses players use (auctionMirror.ts,
// the only code that calls Forever AH); everything here reads that copy, so
// prices show at once and players' visits never reach Forever AH.
// Credit "Forever AH" and Blizzard's Battle.net API wherever prices show.

const SOURCE = "https://forever-ah.com/v1";

/**
 * One GET from Forever AH (the mirror's, auctionMirror.ts); ConvexErrors
 * when it fails. An answer can take 10s or more when it isn't in Forever
 * AH's own cache, so it gets 30s, and nothing is retried here: the mirror
 * picks up where it stopped on its next run.
 */
export async function sourceGet<T>(path: string): Promise<T> {
	const started = Date.now();
	let res: Response;
	try {
		res = await fetch(`${SOURCE}${path}`, {
			headers: { Accept: "application/json", "User-Agent": "Guildie" },
			signal: AbortSignal.timeout(30_000),
		});
	} catch (err) {
		console.error("forever-ah", path, `failed after ${Date.now() - started}ms`, String(err));
		throw new ConvexError("Forever AH didn't answer.");
	}
	if (!res.ok) {
		console.error("forever-ah", path, res.status, await res.text().catch(() => ""));
		throw new ConvexError(`Forever AH answered ${res.status}.`);
	}
	return (await res.json()) as T;
}

const vHouseIds = v.array(v.number());

function checkHouses(houseIds: number[]) {
	if (houseIds.length > 4 || houseIds.some((id) => !HOUSE_IDS.has(id))) throw new ConvexError("Unknown auction house.");
}

function checkItems(itemIds: number[], max: number) {
	if (itemIds.length > max) throw new ConvexError(`At most ${max} items at a time.`);
}

async function houseRow(ctx: QueryCtx, region: Region, houseId: number) {
	return await ctx.db
		.query("auctionHouses")
		.withIndex("by_house", (q) => q.eq("region", region).eq("houseId", houseId))
		.unique();
}

/** Whether Guildie has a whole copy of a house yet, and of when. */
export type HouseState = { houseId: number; ready: boolean; asOf?: number };

async function houseStates(ctx: QueryCtx, region: Region, houseIds: number[]): Promise<HouseState[]> {
	const out: HouseState[] = [];
	for (const houseId of houseIds) {
		const row = await houseRow(ctx, region, houseId);
		out.push({ houseId, ready: row?.mirroredSnapshot !== undefined, asOf: row?.mirroredSnapshot });
	}
	return out;
}

async function priceRows(ctx: QueryCtx, region: Region, houseIds: number[], itemIds: number[]) {
	const out: Doc<"auctionPrices">[] = [];
	for (const houseId of houseIds)
		for (const itemId of new Set(itemIds)) {
			const row = await ctx.db
				.query("auctionPrices")
				.withIndex("by_house_item", (q) => q.eq("region", region).eq("houseId", houseId).eq("itemId", itemId))
				.unique();
			if (row) out.push(row);
		}
	return out;
}

/** Prices and house states, for the AI tools (mcpAuctions.ts). */
export const cached = internalQuery({
	args: { region: vRegion, houseIds: vHouseIds, itemIds: v.array(v.number()) },
	handler: async (ctx, { region, houseIds, itemIds }) => ({
		rows: await priceRows(ctx, region, houseIds, itemIds),
		houses: await houseStates(ctx, region, houseIds),
	}),
});

/** Items up at a region's houses whose name matches, for naming items (AI tools). */
export const namesLike = internalQuery({
	args: { region: vRegion, text: v.string() },
	handler: async (ctx, { region, text }) => {
		const rows = await ctx.db
			.query("auctionPrices")
			.withSearchIndex("search_name", (q) => q.search("name", text).eq("region", region))
			.take(40);
		const seen = new Map<number, string>();
		for (const r of rankByName(text, rows, () => 0)) if (r.name && !seen.has(r.itemId)) seen.set(r.itemId, r.name);
		return [...seen].slice(0, 20).map(([itemId, name]) => ({ itemId, name }));
	},
});

/** Mark houses as wanted (copied for WANTED_MS) and start the mirror; writes at most once a day per house. */
export async function wantHouses(ctx: MutationCtx, region: Region, houseIds: number[]) {
	const now = Date.now();
	let changed = false;
	for (const houseId of houseIds) {
		const row = await houseRow(ctx, region, houseId);
		if (row?.wantedAt !== undefined && now - row.wantedAt < WANTED_MS / 3) continue;
		if (row) await ctx.db.patch(row._id, { wantedAt: now });
		// Not in Forever AH's list yet: the mirror's next house-list read adds it as wanted.
		else await ctx.db.insert("auctionHouses", { region, houseId, houseKey: -1, checkedAt: 0, wantedAt: now });
		changed = true;
	}
	if (changed) await ctx.scheduler.runAfter(0, internal.auctionMirror.tick, {});
}

export const want = internalMutation({
	args: { region: vRegion, houseIds: vHouseIds },
	handler: async (ctx, { region, houseIds }) => {
		checkHouses(houseIds);
		await wantHouses(ctx, region, houseIds);
	},
});

// ---- What pages call -----------------------------------------------------------------

/** Prices of some items at some houses, the items' names and icons, and whether each house is copied yet. */
export const view = query({
	args: { region: vRegion, houseIds: vHouseIds, itemIds: v.array(v.number()) },
	handler: async (ctx, { region, houseIds, itemIds }) => {
		checkHouses(houseIds);
		checkItems(itemIds, 200);
		const rows = await priceRows(ctx, region, houseIds, itemIds);
		const items = [];
		for (const itemId of new Set(itemIds)) {
			const row = await ctx.db
				.query("items")
				.withIndex("by_itemId", (q) => q.eq("itemId", itemId))
				.unique();
			if (row) items.push({ itemId, name: row.name, quality: row.quality, icon: row.icon });
		}
		return {
			items,
			houses: await houseStates(ctx, region, houseIds),
			prices: rows.map(({ _id, _creationTime, region: _r, ...r }) => r),
		};
	},
});

/** The auction house page's sorts, all biggest first: most listings, priciest (median), biggest 24h change, or A to Z. */
export const SORTS = ["listings", "median", "change", "name"] as const;
const MARKET_PAGE_SIZE = 50;
const MAX_OFFSET = 2_000;
const SEARCH_MAX = 200;

/** A page of a house, sorted, or what matches `q` (up to SEARCH_MAX). */
export const market = query({
	args: {
		region: vRegion,
		houseId: v.number(),
		q: v.optional(v.string()),
		sort: v.optional(v.union(...SORTS.map((s) => v.literal(s)))),
		offset: v.optional(v.number()),
	},
	handler: async (ctx, { region, houseId, q, sort = "listings", offset = 0 }) => {
		checkHouses([houseId]);
		const house = await houseRow(ctx, region, houseId);
		const from = Math.min(Math.max(0, Math.floor(offset)), MAX_OFFSET);
		const text = q?.trim().slice(0, 64);
		let rows: Doc<"auctionPrices">[];
		let total: number | undefined;
		if (text) {
			const hits = await ctx.db
				.query("auctionPrices")
				.withSearchIndex("search_name", (s) =>
					s.search("name", text).eq("region", region).eq("houseId", houseId).eq("listed", true),
				)
				.take(SEARCH_MAX);
			const key = (r: Doc<"auctionPrices">) =>
				sort === "median" ? (r.medianUnit ?? 0) : sort === "change" ? (r.changePct ?? 0) : (r.listings ?? 0);
			const ranked = rankByName(text, hits, (a, b) =>
				sort === "name" ? (a.name ?? "").localeCompare(b.name ?? "") : key(b) - key(a),
			);
			total = ranked.length;
			rows = ranked.slice(from, from + MARKET_PAGE_SIZE);
		} else {
			const index = sort === "median" ? "by_house_median" : sort === "change" ? "by_house_change" : "by_house_listings";
			const taken =
				sort === "name"
					? // A to Z leaves out the few items Forever AH has no name for (they'd come first).
						await ctx.db
							.query("auctionPrices")
							.withIndex("by_house_name", (i) =>
								i.eq("region", region).eq("houseId", houseId).eq("listed", true).gt("name", ""),
							)
							.take(from + MARKET_PAGE_SIZE + 1)
					: await ctx.db
							.query("auctionPrices")
							.withIndex(index, (i) => i.eq("region", region).eq("houseId", houseId).eq("listed", true))
							.order("desc")
							.take(from + MARKET_PAGE_SIZE + 1);
			rows = taken.slice(from, from + MARKET_PAGE_SIZE);
			total = house?.listedCount ?? (taken.length > from + MARKET_PAGE_SIZE ? undefined : taken.length);
		}
		const out = [];
		for (const r of rows) {
			const item = await ctx.db
				.query("items")
				.withIndex("by_itemId", (i) => i.eq("itemId", r.itemId))
				.unique();
			const { _id, _creationTime, region: _r, ...price } = r;
			out.push({
				...price,
				name: item?.name ?? r.name ?? `Item ${r.itemId}`,
				quality: item?.quality ?? r.quality ?? "COMMON",
				icon: item?.icon,
			});
		}
		return {
			/** Whether Guildie has a whole copy of this house yet (the first takes a few minutes). */
			ready: house?.mirroredSnapshot !== undefined,
			asOf: house?.mirroredSnapshot,
			total,
			/** Whether there's another page. */
			more: text
				? from + MARKET_PAGE_SIZE < (total ?? 0)
				: rows.length === MARKET_PAGE_SIZE && from + MARKET_PAGE_SIZE <= MAX_OFFSET,
			rows: out,
		};
	},
});

/** Ask for a house that isn't copied yet (one outside the player's guilds'): it's copied within minutes. */
export const wantHouse = mutation({
	args: { region: vRegion, houseId: v.number() },
	handler: async (ctx, { region, houseId }) => {
		checkHouses([houseId]);
		await wantHouses(ctx, region, [houseId]);
	},
});

/** Where a player trades: their characters' regions, guild rulesets and factions, the most common first. */
export async function homesOfUser(ctx: QueryCtx, userId: Id<"users">): Promise<Home[]> {
	const list = [];
	for (const { claim, row } of await ownCharacters(ctx, userId)) {
		const guild = row?.inRoster ? await ctx.db.get(row.guildId) : null;
		list.push({ region: claim.region, ruleset: guild?.ruleset, faction: row?.faction ?? guild?.faction });
	}
	return homesOf(list);
}

/** The signed-in player's auction houses, from their characters' guilds; [] when signed out or unknown. */
export const homes = query({
	args: {},
	handler: async (ctx): Promise<Home[]> => {
		const userId = await getAuthUserId(ctx);
		if (!userId) return [];
		return await homesOfUser(ctx, userId as Id<"users">);
	},
});
