import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import { sourceGet } from "./auctions";
import { vRegion } from "./schema";
import {
	HOUSE_IDS,
	housesToMirror,
	MARKET_PAGE,
	type MarketRow,
	type Price,
	priceFromRow,
	samePrice,
	WANTED_MS,
} from "./shared/auctions";
import { REGIONS, type Region } from "./shared/wow";

// Guildie's copy of the auction houses players use (docs/auction-house.md).
// This is the only code that calls Forever AH. Every few minutes `tick` reads
// Forever AH's house list (one request), and when a house players use has a
// newer snapshot than Guildie's copy, a chain of `step`s reads it a page of
// MARKET_PAGE items at a time, one request every STEP_MS after the last
// answer. CHAINS chains run side by side, each on its own house. Only items
// whose numbers changed are written; once a house is read, the items not
// seen are marked as no longer up (`sweep`). Forever AH takes 10-15s a page,
// so it sees about one request every 5-8 seconds while houses change, and
// nothing at all from players' visits, however many there are.
//
// Each chain holds a lease (an auctionMirror row per `slot`) it renews each step.
// If a request fails (Forever AH down, slow), the step is tried again a
// minute later; after MAX_FAILURES in a row the chain stops and the next
// tick starts it again. Either way the copy carries on from where it got to.

/** Houses copied at once. Each is one slow request at a time, so this is how many Forever AH serves for us at once. */
const CHAINS = 2;
const STEP_MS = 2_000;
const LEASE_MS = 3 * 60_000;
/** A run older than this is started over (its snapshot is long gone). */
const RUN_MAX_MS = 2 * 3600_000;
const SWEEP_BATCH = 1_000;
const RETRY_MS = 60_000;
const MAX_FAILURES = 3;

type SourceHouse = { house_key: number; region: string; house_id: number; last_snapshot?: string; house_type?: string };

const vSlot = { slot: v.optional(v.number()) };

/** A chain's lease row (rows from before chains had slots are slot 0). */
async function lease(ctx: MutationCtx, slot = 0) {
	return (await ctx.db.query("auctionMirror").collect()).find((r) => (r.slot ?? 0) === slot) ?? null;
}

/** Take the lease of every chain that isn't running; the slots taken. */
export const claim = internalMutation({
	args: {},
	handler: async (ctx): Promise<number[]> => {
		const now = Date.now();
		const taken: number[] = [];
		for (let slot = 0; slot < CHAINS; slot++) {
			const row = await lease(ctx, slot);
			if (row && row.leaseUntil > now) continue;
			if (row) await ctx.db.patch(row._id, { leaseUntil: now + LEASE_MS, failures: 0 });
			else await ctx.db.insert("auctionMirror", { slot, leaseUntil: now + LEASE_MS });
			taken.push(slot);
		}
		return taken;
	},
});

export const release = internalMutation({
	args: { slots: v.array(v.number()) },
	handler: async (ctx, { slots }) => {
		for (const slot of slots) {
			const row = await lease(ctx, slot);
			if (row) await ctx.db.patch(row._id, { leaseUntil: 0, failures: 0 });
		}
	},
});

/** A request failed: true to try again in RETRY_MS (lease kept), false to stop (lease let go). */
export const failed = internalMutation({
	args: vSlot,
	handler: async (ctx, { slot }): Promise<boolean> => {
		const row = await lease(ctx, slot);
		if (!row) return false;
		const failures = (row.failures ?? 0) + 1;
		if (failures >= MAX_FAILURES) {
			await ctx.db.patch(row._id, { leaseUntil: 0, failures: 0 });
			return false;
		}
		await ctx.db.patch(row._id, { leaseUntil: Date.now() + RETRY_MS + LEASE_MS, failures });
		return true;
	},
});

/** Forever AH's house list: its key for each house and when it last read it from Blizzard. */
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

/** Every few minutes (crons.ts), and when a player asks for a house: read the house list and start the chains that aren't running. */
export const tick = internalAction({
	args: {},
	handler: async (ctx): Promise<null> => {
		const slots: number[] = await ctx.runMutation(internal.auctionMirror.claim, {});
		if (!slots.length) return null;
		try {
			const list = await sourceGet<SourceHouse[]>("/houses");
			const houses = list
				.filter((h) => h.house_type === "real" && HOUSE_IDS.has(h.house_id))
				.filter((h) => REGIONS.includes(h.region as Region))
				.map((h) => ({
					region: h.region as Region,
					houseId: h.house_id,
					houseKey: h.house_key,
					lastSnapshot: h.last_snapshot ? Date.parse(h.last_snapshot) || undefined : undefined,
				}));
			await ctx.runMutation(internal.auctionMirror.saveHouses, { houses });
		} catch {
			// Forever AH is down: try again next tick.
			await ctx.runMutation(internal.auctionMirror.release, { slots });
			return null;
		}
		// One after another, so two chains don't pick a house at the same moment.
		for (const [i, slot] of slots.entries())
			await ctx.scheduler.runAfter(i * STEP_MS, internal.auctionMirror.step, { slot });
		return null;
	},
});

type Job = {
	runId: Id<"auctionRuns">;
	region: Region;
	houseId: number;
	houseKey: number;
	snapshot: number;
	offset: number;
};

/**
 * The page to read next: the run in progress, or a new run for a house
 * players use whose snapshot is newer than Guildie's copy. Renews the lease;
 * with nothing to do, lets it go and returns null.
 */
export const next = internalMutation({
	args: vSlot,
	handler: async (ctx, { slot = 0 }): Promise<Job | null> => {
		const now = Date.now();
		const held = await lease(ctx, slot);
		if (held) await ctx.db.patch(held._id, { leaseUntil: now + LEASE_MS });
		const house = async (region: Region, houseId: number) =>
			await ctx.db
				.query("auctionHouses")
				.withIndex("by_house", (q) => q.eq("region", region).eq("houseId", houseId))
				.unique();

		const runs = await ctx.db.query("auctionRuns").collect();
		// This chain's run in progress (or one left by a chain that no longer exists).
		const mine = (r: Doc<"auctionRuns">) => (r.slot ?? 0) === slot || (r.slot ?? 0) >= CHAINS;
		for (const run of runs.filter((r) => !r.sweeping && mine(r)).sort((a, b) => a.startedAt - b.startedAt)) {
			const row = await house(run.region, run.houseId);
			if (!row || row.houseKey < 0 || now - run.startedAt > RUN_MAX_MS) {
				await dropRun(ctx, run._id);
				continue;
			}
			return {
				runId: run._id,
				region: run.region,
				houseId: run.houseId,
				houseKey: row.houseKey,
				snapshot: run.snapshot,
				offset: run.offset,
			};
		}

		const guilds = await ctx.db.query("guilds").collect();
		const rows = await ctx.db.query("auctionHouses").collect();
		const keys = housesToMirror(
			guilds,
			rows
				.filter((r) => r.wantedAt !== undefined && now - r.wantedAt < WANTED_MS)
				.map((r) => `${r.region}:${r.houseId}`),
		);
		const busy = new Set(runs.map((r) => `${r.region}:${r.houseId}`));
		const due = rows
			.filter((r) => keys.has(`${r.region}:${r.houseId}`) && !busy.has(`${r.region}:${r.houseId}`))
			.filter((r) => r.houseKey >= 0 && r.lastSnapshot !== undefined && r.lastSnapshot > (r.mirroredSnapshot ?? 0))
			// Never copied first, then the longest out of date.
			.sort((a, b) => (a.mirroredSnapshot ?? 0) - (b.mirroredSnapshot ?? 0));
		const pick = due[0];
		if (!pick?.lastSnapshot) {
			if (held) await ctx.db.patch(held._id, { leaseUntil: 0 });
			return null;
		}
		const runId = await ctx.db.insert("auctionRuns", {
			region: pick.region,
			houseId: pick.houseId,
			snapshot: pick.lastSnapshot,
			offset: 0,
			sweeping: false,
			startedAt: now,
			slot,
		});
		return {
			runId,
			region: pick.region,
			houseId: pick.houseId,
			houseKey: pick.houseKey,
			snapshot: pick.lastSnapshot,
			offset: 0,
		};
	},
});

async function dropRun(ctx: MutationCtx, runId: Id<"auctionRuns">) {
	for (const page of await ctx.db
		.query("auctionRunPages")
		.withIndex("by_run", (q) => q.eq("runId", runId))
		.collect())
		await ctx.db.delete(page._id);
	await ctx.db.delete(runId);
}

/** One request: the next page of the house being copied; then the next step, STEP_MS later. */
export const step = internalAction({
	args: vSlot,
	handler: async (ctx, { slot = 0 }): Promise<null> => {
		const job: Job | null = await ctx.runMutation(internal.auctionMirror.next, { slot });
		if (!job) return null;
		let body: { total?: number; as_of?: string; rows?: MarketRow[] };
		try {
			body = await sourceGet(`/houses/${job.houseKey}/market?sort=name&limit=${MARKET_PAGE}&offset=${job.offset}`);
		} catch {
			// Try this page again in a minute, or stop and let the next tick carry on from it.
			if (await ctx.runMutation(internal.auctionMirror.failed, { slot }))
				await ctx.scheduler.runAfter(RETRY_MS, internal.auctionMirror.step, { slot });
			return null;
		}
		const rows = body.rows ?? [];
		const asOf = body.as_of ? Date.parse(body.as_of) : Number.NaN;
		const prices = rows.map(priceFromRow).filter((p): p is Price => !!p);
		await ctx.runMutation(internal.auctionMirror.savePage, {
			runId: job.runId,
			snapshot: Number.isFinite(asOf) ? asOf : job.snapshot,
			prices,
			read: rows.length,
			done: rows.length < MARKET_PAGE || (body.total !== undefined && job.offset + rows.length >= body.total),
		});
		// Names and icons for items Guildie hasn't seen (from Blizzard, items.ts); after the first copy, none.
		const hints = rows
			.filter((r) => typeof r.item?.item_id === "number")
			.map((r) => ({ itemId: r.item.item_id, name: r.item.name, quality: r.item.quality }));
		if (hints.length)
			await ctx.scheduler.runAfter(0, internal.items.ensure, { itemIds: hints.map((h) => h.itemId), hints });
		await ctx.scheduler.runAfter(STEP_MS, internal.auctionMirror.step, { slot });
		return null;
	},
});

const vPrice = v.object({
	itemId: v.number(),
	name: v.optional(v.string()),
	quality: v.optional(v.string()),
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

/**
 * Store one page: write the items whose numbers changed and remember which
 * were up. When Forever AH took a newer snapshot partway through, the
 * house is read again from the start; when the page was the last, the sweep
 * starts.
 */
export const savePage = internalMutation({
	args: {
		runId: v.id("auctionRuns"),
		snapshot: v.number(),
		prices: v.array(vPrice),
		read: v.number(),
		done: v.boolean(),
	},
	handler: async (ctx, { runId, snapshot, prices, read, done }) => {
		const run = await ctx.db.get(runId);
		const held = await lease(ctx, run?.slot ?? 0);
		if (held?.failures) await ctx.db.patch(held._id, { failures: 0 });
		if (!run || run.sweeping) return;
		if (snapshot > run.snapshot) {
			// The pages so far are of an older snapshot, and paging may have shifted: start over.
			for (const page of await ctx.db
				.query("auctionRunPages")
				.withIndex("by_run", (q) => q.eq("runId", runId))
				.collect())
				await ctx.db.delete(page._id);
			await ctx.db.patch(runId, { snapshot, offset: 0 });
			return;
		}
		const fetchedAt = Date.now();
		for (const price of prices) {
			const row = await ctx.db
				.query("auctionPrices")
				.withIndex("by_house_item", (q) =>
					q.eq("region", run.region).eq("houseId", run.houseId).eq("itemId", price.itemId),
				)
				.unique();
			if (row && samePrice(row, price)) continue;
			const doc = { region: run.region, houseId: run.houseId, listed: true, ...emptyPrice, ...price, fetchedAt };
			if (row) await ctx.db.replace(row._id, doc);
			else await ctx.db.insert("auctionPrices", doc);
		}
		await ctx.db.insert("auctionRunPages", { runId, itemIds: prices.map((p) => p.itemId) });
		if (!done) {
			await ctx.db.patch(runId, { offset: run.offset + read });
			return;
		}
		await ctx.db.patch(runId, { sweeping: true });
		await ctx.scheduler.runAfter(0, internal.auctionMirror.sweep, { runId });
	},
});

/** Every price field unset, so a replaced row keeps nothing from before. */
const emptyPrice = {
	name: undefined,
	quality: undefined,
	p10Unit: undefined,
	medianUnit: undefined,
	marketValue: undefined,
	changePct: undefined,
	soldPerDay: undefined,
} satisfies Partial<Doc<"auctionPrices">>;

/**
 * After a house is read: items that were up but weren't in this copy are no
 * longer up. A batch of SWEEP_BATCH rows at a time; the last batch marks the
 * house's copy done and drops the run.
 */
export const sweep = internalMutation({
	args: { runId: v.id("auctionRuns"), cursor: v.optional(v.string()) },
	handler: async (ctx, { runId, cursor }) => {
		const run = await ctx.db.get(runId);
		if (!run) return;
		const pages = await ctx.db
			.query("auctionRunPages")
			.withIndex("by_run", (q) => q.eq("runId", runId))
			.collect();
		const seen = new Set(pages.flatMap((p) => p.itemIds));
		const batch = await ctx.db
			.query("auctionPrices")
			.withIndex("by_house_listings", (q) => q.eq("region", run.region).eq("houseId", run.houseId).eq("listed", true))
			.paginate({ numItems: SWEEP_BATCH, cursor: cursor ?? null });
		const fetchedAt = Date.now();
		for (const row of batch.page)
			if (!seen.has(row.itemId))
				await ctx.db.replace(row._id, {
					region: row.region,
					houseId: row.houseId,
					itemId: row.itemId,
					name: row.name,
					quality: row.quality,
					listed: false,
					fetchedAt,
				});
		if (!batch.isDone) {
			await ctx.scheduler.runAfter(0, internal.auctionMirror.sweep, { runId, cursor: batch.continueCursor });
			return;
		}
		const house = await ctx.db
			.query("auctionHouses")
			.withIndex("by_house", (q) => q.eq("region", run.region).eq("houseId", run.houseId))
			.unique();
		if (house) await ctx.db.patch(house._id, { mirroredSnapshot: run.snapshot, listedCount: seen.size });
		await dropRun(ctx, runId);
	},
});
