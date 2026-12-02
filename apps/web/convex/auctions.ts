import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	action,
	internalAction,
	internalMutation,
	internalQuery,
	type QueryCtx,
	query,
} from "./_generated/server";
import { ownCharacters } from "./mcp";
import { vRegion } from "./schema";
import {
	HOUSE_IDS,
	type Home,
	homesOf,
	isStale,
	MAX_IDS,
	type MarketRow,
	type Price,
	priceFromRow,
} from "./shared/auctions";
import type { Region } from "./shared/wow";

// Auction house prices (docs/auction-house.md). They come from Forever AH
// (forever-ah.com), which reads every house from Blizzard's API each hour and
// answers per item, so Guildie never downloads a whole house. Prices are
// cached here per item and house (auctionPrices) and fetched again only when
// a page or AI tool asks for an item whose row is older than PRICE_TTL_MS.
// Pages read the cache with `view` and ask for missing or old rows with
// `refresh`; the AI tools (mcpAuctions.ts) use `ensurePrices` directly.
// Credit "Forever AH" and Blizzard's Battle.net API wherever prices show.

const SOURCE = "https://forever-ah.com/v1";
const HOUSE_LIST_TTL_MS = 24 * 3600_000;

/**
 * One GET from Forever AH; ConvexErrors the player can read when it fails.
 * It's free and asks for about one request a second, so this never piles on:
 * an answer can take 10s or more when it isn't in Forever AH's own cache, so
 * it gets 30s, and a request that timed out isn't sent again (Forever AH
 * would still be working on the first). Only a 502-504, which it answers for
 * a few seconds now and then, is tried once more, after two seconds.
 */
export async function sourceGet<T>(path: string, retry = true): Promise<T> {
	const started = Date.now();
	let res: Response;
	try {
		res = await fetch(`${SOURCE}${path}`, {
			headers: { Accept: "application/json", "User-Agent": "Guildie" },
			signal: AbortSignal.timeout(30_000),
		});
	} catch (err) {
		console.error("forever-ah", path, `failed after ${Date.now() - started}ms`, String(err));
		throw new ConvexError("Auction prices are unreachable right now. Try again in a minute.");
	}
	if (res.status === 429) {
		console.error("forever-ah", path, 429);
		throw new ConvexError("Auction prices are busy right now. Try again in a minute.");
	}
	if (res.status >= 502 && res.status <= 504 && retry) {
		await new Promise((resolve) => setTimeout(resolve, 2000));
		return await sourceGet<T>(path, false);
	}
	if (!res.ok) {
		console.error("forever-ah", path, res.status, await res.text().catch(() => ""));
		throw new ConvexError("Auction prices are unavailable right now. Try again in a minute.");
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

// ---- House keys --------------------------------------------------------------------

export const houseRows = internalQuery({
	args: { region: vRegion },
	handler: async (ctx, { region }) =>
		await ctx.db
			.query("auctionHouses")
			.withIndex("by_house", (q) => q.eq("region", region))
			.collect(),
});

export const saveHouses = internalMutation({
	args: {
		houses: v.array(
			v.object({ region: vRegion, houseId: v.number(), houseKey: v.number(), lastSnapshot: v.optional(v.number()) }),
		),
	},
	handler: async (ctx, { houses }) => {
		const now = Date.now();
		for (const h of houses) {
			const row = await ctx.db
				.query("auctionHouses")
				.withIndex("by_house", (q) => q.eq("region", h.region).eq("houseId", h.houseId))
				.unique();
			if (row) await ctx.db.patch(row._id, { ...h, checkedAt: now });
			else await ctx.db.insert("auctionHouses", { ...h, checkedAt: now });
		}
	},
});

type SourceHouse = { house_key: number; region: string; house_id: number; last_snapshot?: string; house_type?: string };

/** Blizzard house id → Forever AH's key, for one region; the list is read again once a day. */
async function houseKeys(ctx: ActionCtx, region: Region): Promise<Map<number, number>> {
	let rows: Doc<"auctionHouses">[] = await ctx.runQuery(internal.auctions.houseRows, { region });
	if (!rows.length || rows.some((r) => Date.now() - r.checkedAt > HOUSE_LIST_TTL_MS)) {
		const list = await sourceGet<SourceHouse[]>("/houses");
		const houses = list
			.filter((h) => h.house_type === "real" && HOUSE_IDS.has(h.house_id))
			.filter((h) => h.region === "us" || h.region === "eu" || h.region === "kr" || h.region === "tw")
			.map((h) => ({
				region: h.region as Region,
				houseId: h.house_id,
				houseKey: h.house_key,
				lastSnapshot: h.last_snapshot ? Date.parse(h.last_snapshot) || undefined : undefined,
			}));
		await ctx.runMutation(internal.auctions.saveHouses, { houses });
		rows = await ctx.runQuery(internal.auctions.houseRows, { region });
	}
	return new Map(rows.map((r) => [r.houseId, r.houseKey]));
}

async function keyOf(ctx: ActionCtx, region: Region, houseId: number) {
	const key = (await houseKeys(ctx, region)).get(houseId);
	if (key === undefined) throw new ConvexError("Prices for that auction house aren't available.");
	return key;
}

// ---- The price cache ---------------------------------------------------------------

async function cachedRows(ctx: QueryCtx, region: Region, houseIds: number[], itemIds: number[]) {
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

export const cached = internalQuery({
	args: { region: vRegion, houseIds: vHouseIds, itemIds: v.array(v.number()) },
	handler: async (ctx, { region, houseIds, itemIds }) => await cachedRows(ctx, region, houseIds, itemIds),
});

const vPrice = v.object({
	itemId: v.number(),
	minUnit: v.number(),
	p10Unit: v.optional(v.number()),
	medianUnit: v.optional(v.number()),
	quantity: v.number(),
	listings: v.number(),
	marketValue: v.optional(v.number()),
	changePct: v.optional(v.number()),
	soldPerDay: v.optional(v.number()),
	asOf: v.number(),
});

export const store = internalMutation({
	args: {
		region: vRegion,
		houseId: v.number(),
		prices: v.array(vPrice),
		/** Items asked for that had nothing listed. */
		unlisted: v.array(v.number()),
	},
	handler: async (ctx, { region, houseId, prices, unlisted }) => {
		const fetchedAt = Date.now();
		const put = async (itemId: number, fields: Partial<Doc<"auctionPrices">> & { listed: boolean }) => {
			const row = await ctx.db
				.query("auctionPrices")
				.withIndex("by_house_item", (q) => q.eq("region", region).eq("houseId", houseId).eq("itemId", itemId))
				.unique();
			const doc = {
				region,
				houseId,
				itemId,
				minUnit: undefined,
				p10Unit: undefined,
				medianUnit: undefined,
				quantity: undefined,
				listings: undefined,
				marketValue: undefined,
				changePct: undefined,
				soldPerDay: undefined,
				asOf: undefined,
				...fields,
				fetchedAt,
			};
			if (row) await ctx.db.replace(row._id, doc);
			else await ctx.db.insert("auctionPrices", doc);
		};
		for (const p of prices) await put(p.itemId, { ...p, listed: true });
		for (const itemId of unlisted) await put(itemId, { listed: false });
	},
});

/** A price as `store` takes it (no name). */
const stored = ({ name: _name, ...p }: Price) => p;

/** Fetch every asked-for item whose cached price is missing or old, for each house. */
export async function ensurePrices(ctx: ActionCtx, region: Region, houseIds: number[], itemIds: number[]) {
	const ids = [...new Set(itemIds)];
	if (!ids.length || !houseIds.length) return;
	const rows: Doc<"auctionPrices">[] = await ctx.runQuery(internal.auctions.cached, { region, houseIds, itemIds: ids });
	const fresh = new Set(rows.filter((r) => !isStale(r.fetchedAt, Date.now())).map((r) => `${r.houseId}:${r.itemId}`));
	// One request at a time, to go easy on Forever AH.
	for (const houseId of houseIds) {
		const due = ids.filter((id) => !fresh.has(`${houseId}:${id}`));
		if (!due.length) continue;
		const key = await keyOf(ctx, region, houseId);
		for (let i = 0; i < due.length; i += MAX_IDS) {
			const chunk = due.slice(i, i + MAX_IDS);
			const body = await sourceGet<{ rows?: MarketRow[] }>(
				`/houses/${key}/market?ids=${chunk.join(",")}&limit=${MAX_IDS}`,
			);
			const prices = (body.rows ?? []).map(priceFromRow).filter((p): p is Price => !!p);
			const got = new Set(prices.map((p) => p.itemId));
			await ctx.runMutation(internal.auctions.store, {
				region,
				houseId,
				prices: prices.filter((p) => chunk.includes(p.itemId)).map(stored),
				unlisted: chunk.filter((id) => !got.has(id)),
			});
		}
	}
}

export const ensure = internalAction({
	args: { region: vRegion, houseIds: vHouseIds, itemIds: v.array(v.number()) },
	handler: async (ctx, { region, houseIds, itemIds }): Promise<null> => {
		await ensurePrices(ctx, region, houseIds, itemIds);
		return null;
	},
});

// ---- What pages call -----------------------------------------------------------------

/** Cached prices and the items' names and icons. Live: rows appear as `refresh` stores them. */
export const view = query({
	args: { region: vRegion, houseIds: vHouseIds, itemIds: v.array(v.number()) },
	handler: async (ctx, { region, houseIds, itemIds }) => {
		checkHouses(houseIds);
		checkItems(itemIds, 200);
		const rows = await cachedRows(ctx, region, houseIds, itemIds);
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
			prices: rows.map(({ _id, _creationTime, region: _r, ...r }) => r),
		};
	},
});

/** Ask Forever AH for the items whose cached prices are missing or older than PRICE_TTL_MS. */
export const refresh = action({
	args: { region: vRegion, houseIds: vHouseIds, itemIds: v.array(v.number()) },
	handler: async (ctx, { region, houseIds, itemIds }): Promise<null> => {
		checkHouses(houseIds);
		checkItems(itemIds, 200);
		await ensurePrices(ctx, region, houseIds, itemIds);
		return null;
	},
});

/** Forever AH's sorts, all biggest first: most listings, priciest (median), biggest 24h change, or A to Z. */
export const SORTS = ["listings", "median", "change", "name"] as const;

/**
 * One page of a house's market: everything listed, or what matches `q`. The
 * prices it brings are stored, and items Guildie hasn't seen are fetched
 * from Blizzard (icons) in the background.
 */
export const browse = action({
	args: {
		region: vRegion,
		houseId: v.number(),
		q: v.optional(v.string()),
		sort: v.optional(v.union(...SORTS.map((s) => v.literal(s)))),
		offset: v.optional(v.number()),
	},
	handler: async (
		ctx,
		{ region, houseId, q, sort, offset },
	): Promise<{ total: number; asOf?: number; rows: { itemId: number; name: string; quality?: string }[] }> => {
		checkHouses([houseId]);
		const key = await keyOf(ctx, region, houseId);
		const params = new URLSearchParams({ limit: "50", offset: String(Math.max(0, Math.floor(offset ?? 0))) });
		const text = q?.trim().slice(0, 64);
		if (text) params.set("q", text);
		params.set("sort", sort ?? "listings");
		const body = await sourceGet<{ total?: number; as_of?: string; rows?: MarketRow[] }>(
			`/houses/${key}/market?${params}`,
		);
		const rows = body.rows ?? [];
		const prices = rows.map(priceFromRow).filter((p): p is Price => !!p);
		if (prices.length)
			await ctx.runMutation(internal.auctions.store, { region, houseId, prices: prices.map(stored), unlisted: [] });
		const hints = rows
			.filter((r) => typeof r.item?.item_id === "number")
			.map((r) => ({ itemId: r.item.item_id, name: r.item.name, quality: r.item.quality }));
		if (hints.length)
			await ctx.scheduler.runAfter(0, internal.items.ensure, { itemIds: hints.map((h) => h.itemId), hints });
		return {
			total: body.total ?? rows.length,
			asOf: body.as_of ? Date.parse(body.as_of) || undefined : undefined,
			rows: hints.map((h) => ({ itemId: h.itemId, name: h.name ?? `Item ${h.itemId}`, quality: h.quality })),
		};
	},
});

/** An item's price over time at one house: a point per day (or per hour for `days: 2`). */
export const history = action({
	args: { region: vRegion, houseId: v.number(), itemId: v.number(), days: v.number() },
	handler: async (
		ctx,
		{ region, houseId, itemId, days },
	): Promise<{ at: number; min: number; median?: number; quantity: number }[]> => {
		checkHouses([houseId]);
		const span = Math.min(Math.max(Math.floor(days), 2), 180);
		const key = await keyOf(ctx, region, houseId);
		const from = new Date(Date.now() - span * 24 * 3600_000).toISOString();
		const body = await sourceGet<{ points?: NonNullable<MarketRow["current"]>[] }>(
			`/houses/${key}/items/${itemId}/history?from=${encodeURIComponent(from)}&resolution=${span <= 2 ? "hour" : "day"}`,
		);
		return (body.points ?? [])
			.filter((p) => typeof p.min_unit === "number" && p.ts)
			.map((p) => ({
				at: Date.parse(p.ts as string),
				min: Math.round(p.min_unit as number),
				median: typeof p.median_unit === "number" ? Math.round(p.median_unit) : undefined,
				quantity: Math.round(p.quantity ?? 0),
			}));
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
