import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { type ActionCtx, internalAction, internalQuery } from "./_generated/server";
import { ensurePrices, homesOfUser, sourceGet } from "./auctions";
import { pickProfile } from "./helper";
import { ownCharacters, vConnection, viewerOf } from "./mcp";
import { findItems, trainerSkill } from "./mcpGuild";
import {
	buyPrice,
	type Candidate,
	type Home,
	type House,
	houseCities,
	houseLabel,
	money,
	pickHouses,
	pickItem,
} from "./shared/auctions";
import { ago, fold, matches } from "./shared/mcpText";
import { RECIPE_PROFESSIONS, recipeColor, recipesOf } from "./shared/recipeSkills";
import { type Region, VENDOR_REAGENTS } from "./shared/wow";

// MCP tools about the auction house (docs/mcp.md, docs/auction-house.md).
// They're actions, since a price Guildie hasn't cached yet is fetched from
// Forever AH on the spot (auctions.ensurePrices); what they read runs in the
// internal queries below, as the connected player. The player's houses come
// from their characters' guilds, so the app never has to ask for a ruleset
// or faction: their faction's house and Blackwater (Booty Bay) by default.

const CREDIT = "Prices: Forever AH (forever-ah.com), from Blizzard's Battle.net API.";
const STALE =
	"Forever AH didn't answer just now, so these are the prices Guildie had saved (see each one's age); items it never had show no price. Try again in a minute for fresh ones.";

/** Fetch what's missing or old; false when Forever AH didn't answer (the cache is used as it is). */
async function refreshed(ctx: ActionCtx, region: Region, houses: House[], itemIds: number[]) {
	try {
		await ensurePrices(
			ctx,
			region,
			houses.map((h) => h.id),
			itemIds,
		);
		return true;
	} catch (err) {
		if (err instanceof ConvexError) return false;
		throw err;
	}
}

export const priceContext = internalQuery({
	args: { ...vConnection, items: v.array(v.string()) },
	handler: async (ctx, { connectionId, items }): Promise<{ homes: Home[]; local: Candidate[][] }> => {
		const userId = await viewerOf(ctx, connectionId);
		const local: Candidate[][] = [];
		for (const text of items) local.push((await findItems(ctx, text)).map((i) => ({ itemId: i.itemId, name: i.name })));
		return { homes: await homesOfUser(ctx, userId), local };
	},
});

/** Forever AH's own item search, for names Guildie's items don't know exactly. */
async function searchSource(text: string): Promise<Candidate[]> {
	if (/^\d+$/.test(text.trim())) {
		const item = await sourceGet<{ item_id?: number; name?: string }>(`/items/${text.trim()}`).catch(() => null);
		return item?.item_id && item.name ? [{ itemId: item.item_id, name: item.name }] : [];
	}
	const hits = await sourceGet<{ item_id: number; name: string }[]>(
		`/items/search?q=${encodeURIComponent(text)}`,
	).catch(() => []);
	return hits.slice(0, 20).map((h) => ({ itemId: h.item_id, name: h.name }));
}

/** "Horde (Orgrimmar, Undercity, Thunder Bluff), Normal". */
const where = (h: House) => `${houseLabel(h)} (${houseCities(h.kind)})`;

function priceText(row: Doc<"auctionPrices"> | undefined, now: number) {
	if (!row) return "no price yet";
	if (!row.listed) return "none listed";
	const parts = [
		`${money(buyPrice({ minUnit: row.minUnit ?? 0, p10Unit: row.p10Unit }))} each`,
		row.minUnit !== undefined && row.p10Unit !== undefined && row.p10Unit > row.minUnit
			? `lowest ${money(row.minUnit)}`
			: "",
		row.medianUnit !== undefined ? `median ${money(row.medianUnit)}` : "",
		`${row.quantity ?? 0} up in ${row.listings ?? 0} ${row.listings === 1 ? "listing" : "listings"}`,
		row.asOf ? `as of ${ago(row.asOf, now)}` : "",
	];
	return parts.filter(Boolean).join(", ");
}

/** Prices of a few items at the player's houses (or the ones named). */
export const priceTool = internalAction({
	args: { ...vConnection, items: v.array(v.string()), house: v.optional(v.string()) },
	handler: async (ctx, { connectionId, items, house }): Promise<string> => {
		const asked = [...new Set(items.map((i) => i.trim()).filter(Boolean))].slice(0, 25);
		if (!asked.length) throw new ConvexError("Name at least one item.");
		const { homes, local } = await ctx.runQuery(internal.mcpAuctions.priceContext, { connectionId, items: asked });
		const houses = pickHouses(house, homes[0]);
		if (typeof houses === "string") return houses;
		const resolved = await Promise.all(
			asked.map(async (text, i) => {
				const mine = local[i] ?? [];
				const exactHere =
					mine.filter((c) => fold(c.name) === fold(text) || String(c.itemId) === text.trim()).length === 1;
				return pickItem(text, mine, exactHere ? [] : await searchSource(text));
			}),
		);
		const ids = resolved.flatMap((f) => (f.itemId ? [f.itemId] : []));
		const region = homes[0]?.region ?? "us";
		const fresh = await refreshed(ctx, region, houses, ids);
		const rows: Doc<"auctionPrices">[] = await ctx.runQuery(internal.auctions.cached, {
			region,
			houseIds: houses.map((h) => h.id),
			itemIds: ids,
		});
		const now = Date.now();
		const lines = [
			`Auction prices (${region.toUpperCase()}), per unit. "Each" is what buying a few would cost (the 10th percentile, so one cheap listing doesn't count).`,
		];
		for (const f of resolved) {
			if (!f.itemId) {
				lines.push(`- ${f.text}: ${f.error ?? "not found"}`);
				continue;
			}
			lines.push(`- ${f.name} (item id ${f.itemId})${f.itemId in VENDOR_REAGENTS ? ", also sold by vendors" : ""}:`);
			for (const h of houses) {
				const row = rows.find((r) => r.houseId === h.id && r.itemId === f.itemId);
				lines.push(`  ${where(h)}: ${priceText(row, now)}`);
			}
		}
		if (!homes.length && !house)
			lines.push("(Guildie doesn't know the player's ruleset and faction; their characters' guilds give it.)");
		if (!fresh) lines.push(STALE);
		lines.push(CREDIT);
		return lines.join("\n");
	},
});

type RecipeRow = {
	recipeId: number;
	name: string;
	yellow: number;
	green: number;
	grey: number;
	learn?: number;
	taughtBy?: string;
	reagents: { itemId: number; name: string; quantity: number }[];
};

export const costContext = internalQuery({
	args: {
		...vConnection,
		profession: v.string(),
		from: v.optional(v.number()),
		to: v.optional(v.number()),
	},
	handler: async (
		ctx,
		{ connectionId, profession, from, to },
	): Promise<
		| { error: string }
		| {
				homes: Home[];
				profession: string;
				skill?: number;
				who?: string;
				from: number;
				to: number;
				recipes: RecipeRow[];
		  }
	> => {
		const userId = await viewerOf(ctx, connectionId);
		const name = RECIPE_PROFESSIONS.find((p) => matches(profession, p));
		if (!name) return { error: `No profession called "${profession}". Try one of: ${RECIPE_PROFESSIONS.join(", ")}.` };
		// The player's skill in it, on whichever of their characters has the most.
		let skill: number | undefined;
		let who: string | undefined;
		for (const c of await ownCharacters(ctx, userId)) {
			if (!c.row) continue;
			const p = await pickProfile(ctx, c.row);
			const prof = p.professions.find((x) => x.name === name);
			if (prof?.skill !== undefined && (skill === undefined || prof.skill > skill)) {
				skill = prof.skill;
				who = c.name;
			}
		}
		const start = Math.max(1, Math.floor(from ?? skill ?? 1));
		const end = Math.min(300, Math.max(start + 1, Math.floor(to ?? start + 25)));
		const recipes: RecipeRow[] = [];
		for (const s of recipesOf(name)) {
			// Gives skill somewhere in [start, end): not grey at start, and learnable before end.
			if (s.grey <= start || s.yellow >= end + 25) continue;
			const row = await ctx.db
				.query("recipes")
				.withIndex("by_recipeId", (q) => q.eq("recipeId", s.id))
				.unique();
			if (!row?.reagents.length) continue;
			const item = await ctx.db
				.query("recipeItems")
				.withIndex("by_recipeId", (q) => q.eq("recipeId", s.id))
				.first();
			const learn = item?.skill ?? (await trainerSkill(ctx, s.id));
			if (learn !== undefined && learn >= end) continue;
			recipes.push({
				recipeId: s.id,
				name: row.name,
				yellow: s.yellow,
				green: s.green,
				grey: s.grey,
				learn,
				taughtBy: item ? item.name : undefined,
				reagents: row.reagents,
			});
		}
		recipes.sort((a, b) => (a.learn ?? a.yellow) - (b.learn ?? b.yellow) || a.yellow - b.yellow);
		return { homes: await homesOfUser(ctx, userId), profession: name, skill, who, from: start, to: end, recipes };
	},
});

/**
 * What each recipe that gives skill in a range costs to craft at the player's
 * houses: reagents at auction prices, vendor reagents left out of the price.
 */
export const professionCostTool = internalAction({
	args: {
		...vConnection,
		profession: v.string(),
		from: v.optional(v.number()),
		to: v.optional(v.number()),
		house: v.optional(v.string()),
	},
	handler: async (ctx, { connectionId, profession, from, to, house }): Promise<string> => {
		const data = await ctx.runQuery(internal.mcpAuctions.costContext, { connectionId, profession, from, to });
		if ("error" in data) return data.error;
		const houses = pickHouses(house, data.homes[0]);
		if (typeof houses === "string") return houses;
		const region = data.homes[0]?.region ?? "us";
		const recipes = data.recipes.slice(0, 40);
		const reagentIds = [
			...new Set(recipes.flatMap((r) => r.reagents.map((x) => x.itemId)).filter((id) => !(id in VENDOR_REAGENTS))),
		];
		const fresh = await refreshed(ctx, region, houses, reagentIds);
		const rows: Doc<"auctionPrices">[] = await ctx.runQuery(internal.auctions.cached, {
			region,
			houseIds: houses.map((h) => h.id),
			itemIds: reagentIds,
		});
		/** Copper each, "none" when nothing was up, undefined when Guildie has no price at all. */
		const unit = (houseId: number, itemId: number) => {
			const row = rows.find((r) => r.houseId === houseId && r.itemId === itemId);
			if (!row) return undefined;
			if (!row.listed || row.minUnit === undefined) return "none" as const;
			return buyPrice({ minUnit: row.minUnit, p10Unit: row.p10Unit });
		};
		const lines = [
			`${data.profession} from ${data.from} to ${data.to}${
				data.skill !== undefined ? ` (${data.who} is at ${data.skill})` : ""
			}, ${region.toUpperCase()}. Recipes that give skill in that range, with the cost of one craft's reagents at each house (10th-percentile prices).`,
			"Colors: orange always gives a point, yellow usually, green sometimes, grey never. Orange starts where the recipe is learned.",
			"Reagents marked (vendor) are sold by trade suppliers and left out of the cost.",
			`Houses: ${houses.map(where).join("; ")}.`,
		];
		if (!recipes.length) lines.push("No recipe with known reagents gives skill in that range.");
		for (const r of recipes) {
			const color = recipeColor(r, data.from);
			// Orange starts where it's learned; when Guildie hasn't seen that, it may not be learnable yet.
			const now =
				color === "orange" && r.learn === undefined
					? `orange or not learnable yet at ${data.from}`
					: `${color} at ${data.from}`;
			const costs = houses.map((h) => {
				let total = 0;
				const unlisted: string[] = [];
				const unknown: string[] = [];
				for (const x of r.reagents) {
					if (x.itemId in VENDOR_REAGENTS) continue;
					const p = unit(h.id, x.itemId);
					if (p === undefined) unknown.push(x.name);
					else if (p === "none") unlisted.push(x.name);
					else total += p * x.quantity;
				}
				return [
					`${houseLabel(h)} ${money(total)}`,
					unlisted.length ? ` + ${unlisted.join(", ")} (none up)` : "",
					unknown.length ? ` + ${unknown.join(", ")} (no price yet)` : "",
				].join("");
			});
			lines.push(
				[
					`- ${r.name}`,
					`${r.learn !== undefined ? `learned at ${r.learn}${r.taughtBy ? ` from ${r.taughtBy}` : ""}, ` : r.taughtBy ? `from ${r.taughtBy}, ` : ""}yellow ${r.yellow}, green ${r.green}, grey ${r.grey}; ${now}`,
					`needs ${r.reagents.map((x) => `${x.quantity}× ${x.name}${x.itemId in VENDOR_REAGENTS ? " (vendor)" : ""}`).join(", ")}`,
					`per craft: ${costs.join("; ")}`,
				].join("; "),
			);
		}
		if (data.recipes.length > recipes.length)
			lines.push(`…and ${data.recipes.length - recipes.length} more. Ask for a narrower range.`);
		if (!fresh) lines.push(STALE);
		lines.push(CREDIT);
		return lines.join("\n");
	},
});
