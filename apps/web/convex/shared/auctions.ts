// Auction houses in WoW: Forever, and the prices Guildie shows from them
// (docs/auction-house.md). Shared by the site and the backend; no Convex
// imports, so `node --test` runs it.
//
// Forever has no realms. Each ruleset (PvP, Normal, Roleplay, Roleplay PvP)
// has three auction houses of its own: Alliance (Stormwind, Ironforge,
// Darnassus), Horde (Orgrimmar, Undercity, Thunder Bluff) and Blackwater, the
// neutral one Booty Bay, Gadgetzan and Everlook share. Blizzard numbers the
// houses (110-125) and lists all of them under every ruleset; which belongs to
// which ruleset isn't in the API. PvP and Normal were checked in game by other
// Forever tools; the two Roleplay groups are the two left over, which of them is
// which is a guess (`confirmed: false`). 112, 115 and 118 are always empty.

import { fold } from "./mcpText.ts";
import type { Region } from "./wow.ts";

export type HouseKind = "alliance" | "horde" | "neutral";
export type Ruleset = "PvP" | "Normal" | "Roleplay" | "Roleplay PvP";

export type House = {
	/** Blizzard's auction house id. */
	id: number;
	ruleset: Ruleset;
	kind: HouseKind;
	/** Whether a player has checked in game that this house is this ruleset's. */
	confirmed: boolean;
};

export const RULESETS: Ruleset[] = ["PvP", "Normal", "Roleplay", "Roleplay PvP"];

const GROUPS: [Ruleset, number, number, number, boolean][] = [
	["PvP", 110, 113, 116, true],
	["Normal", 111, 114, 117, true],
	["Roleplay", 119, 120, 121, false],
	["Roleplay PvP", 123, 124, 125, false],
];

export const HOUSES: House[] = GROUPS.flatMap(([ruleset, alliance, horde, neutral, confirmed]) => [
	{ id: alliance, ruleset, kind: "alliance" as const, confirmed },
	{ id: horde, ruleset, kind: "horde" as const, confirmed },
	{ id: neutral, ruleset, kind: "neutral" as const, confirmed },
]);

export const HOUSE_IDS = new Set(HOUSES.map((h) => h.id));

export function house(id: number): House | undefined {
	return HOUSES.find((h) => h.id === id);
}

/** "Horde", "Alliance", "Blackwater". */
export function houseName(kind: HouseKind) {
	return kind === "alliance" ? "Alliance" : kind === "horde" ? "Horde" : "Blackwater";
}

/** Where players reach it: "Orgrimmar, Undercity, Thunder Bluff". */
export function houseCities(kind: HouseKind) {
	if (kind === "alliance") return "Stormwind, Ironforge, Darnassus";
	if (kind === "horde") return "Orgrimmar, Undercity, Thunder Bluff";
	return "Booty Bay, Gadgetzan, Everlook";
}

/** "Normal · Horde". */
export function houseLabel(h: House) {
	return `${h.ruleset} · ${houseName(h.kind)}`;
}

/** Blizzard's ruleset name as the guild API gives it ("Normal", "PvP", ...), loosely. */
export function parseRuleset(name: string | undefined): Ruleset | undefined {
	const n = name?.toLowerCase().replace(/[^a-z]/g, "");
	if (!n) return undefined;
	if (n === "pvp") return "PvP";
	if (n === "normal" || n === "pve") return "Normal";
	if (n === "roleplay" || n === "rp") return "Roleplay";
	if (n === "roleplaypvp" || n === "rppvp") return "Roleplay PvP";
	return undefined;
}

/** "HORDE"/"Horde" → "horde"; anything else undefined. */
export function parseFaction(faction: string | undefined): "alliance" | "horde" | undefined {
	const f = faction?.toLowerCase();
	return f === "horde" || f === "alliance" ? f : undefined;
}

/** A ruleset's three houses, the faction's own first when known, Blackwater last. */
export function housesFor(ruleset: Ruleset, faction?: "alliance" | "horde"): House[] {
	const all = HOUSES.filter((h) => h.ruleset === ruleset);
	const order = (h: House) => (h.kind === faction ? 0 : h.kind === "neutral" ? 2 : 1);
	return all.sort((a, b) => order(a) - order(b));
}

/** The house a player of this ruleset and faction walks up to in their capital. */
export function factionHouse(ruleset: Ruleset, faction: "alliance" | "horde"): House {
	return HOUSES.find((h) => h.ruleset === ruleset && h.kind === faction) as House;
}

export function neutralHouse(ruleset: Ruleset): House {
	return HOUSES.find((h) => h.ruleset === ruleset && h.kind === "neutral") as House;
}

export type Home = { region: Region; ruleset: Ruleset; faction: "alliance" | "horde" };

/**
 * Where someone trades, from their characters (region, and their guild's
 * ruleset and faction), the most common first. Characters without a ruleset
 * or faction are skipped.
 */
export function homesOf(list: { region: Region; ruleset?: string; faction?: string }[]): Home[] {
	const counts = new Map<string, Home & { n: number }>();
	for (const c of list) {
		const ruleset = parseRuleset(c.ruleset);
		const faction = parseFaction(c.faction);
		if (!ruleset || !faction) continue;
		const key = `${c.region}/${ruleset}/${faction}`;
		const row = counts.get(key) ?? { region: c.region, ruleset, faction, n: 0 };
		row.n++;
		counts.set(key, row);
	}
	return [...counts.values()].sort((a, b) => b.n - a.n).map(({ n: _n, ...home }) => home);
}

// Most specific first: "roleplay pvp" before "roleplay" and "pvp".
const RULESET_WORDS: [Ruleset, string[]][] = [
	["Roleplay PvP", ["roleplay pvp", "rp pvp", "rppvp"]],
	["Roleplay", ["roleplay", "rp"]],
	["PvP", ["pvp"]],
	["Normal", ["normal", "pve"]],
];

const CITY_WORDS: [HouseKind, string[]][] = [
	["horde", ["horde", "orgrimmar", "org", "undercity", "thunder bluff", "tb"]],
	["alliance", ["alliance", "stormwind", "sw", "ironforge", "darnassus"]],
	["neutral", ["blackwater", "neutral", "booty bay", "bb", "gadgetzan", "everlook", "goblin"]],
];

/**
 * The houses a player means ("Booty Bay", "Normal Horde", "both", nothing),
 * given where they trade: their faction's house and Blackwater by default.
 * Returns a sentence for them instead when it can't tell.
 */
export function pickHouses(text: string | undefined, home: Home | undefined): House[] | string {
	const t = ` ${(text ?? "")
		.toLowerCase()
		.replace(/[^a-z ]/g, " ")
		.replace(/\s+/g, " ")} `;
	const ruleset = RULESET_WORDS.find(([, words]) => words.some((w) => t.includes(` ${w} `)))?.[0] ?? home?.ruleset;
	const kinds = CITY_WORDS.filter(([, words]) => words.some((w) => t.includes(` ${w} `))).map(([k]) => k);
	if (!ruleset)
		return 'Which ruleset do you play on? Say it with the house, like "Normal Horde" or "PvP Booty Bay" (rulesets: PvP, Normal, Roleplay, Roleplay PvP).';
	if (!kinds.length) {
		if (!home || home.ruleset !== ruleset) return HOUSES.filter((h) => h.ruleset === ruleset);
		return [factionHouse(ruleset, home.faction), neutralHouse(ruleset)];
	}
	return HOUSES.filter((h) => h.ruleset === ruleset && kinds.includes(h.kind));
}

// ---- Prices ---------------------------------------------------------------------

// Guildie keeps its own copy of the houses players use (convex/auctionMirror.ts):
// one worker reads each house from Forever AH after it changes, a page of
// MARKET_PAGE items at a time, and pages only ever read that copy.

/** Items per request when copying a house (the most Forever AH's market list gives at once). */
export const MARKET_PAGE = 200;

/** How long a house someone looked at outside their guilds' houses keeps being copied. */
export const WANTED_MS = 3 * 24 * 3600_000;

/**
 * The houses to keep copied: each guild's faction house and its ruleset's
 * Blackwater, plus houses players looked at lately (`wanted`, "region:houseId").
 * Guilds without a known ruleset or faction add nothing. Returns "region:houseId" keys.
 */
export function housesToMirror(
	guilds: { region: Region; ruleset?: string; faction?: string }[],
	wanted: string[] = [],
): Set<string> {
	const keys = new Set(wanted);
	for (const g of guilds) {
		const ruleset = parseRuleset(g.ruleset);
		const faction = parseFaction(g.faction);
		if (!ruleset) continue;
		if (faction) keys.add(`${g.region}:${factionHouse(ruleset, faction).id}`);
		keys.add(`${g.region}:${neutralHouse(ruleset).id}`);
	}
	return keys;
}

/** The numbers a copied price row is compared on, so an unchanged item isn't written again. */
const PRICE_FIELDS = [
	"name",
	"quality",
	"minUnit",
	"p10Unit",
	"medianUnit",
	"quantity",
	"listings",
	"marketValue",
	"changePct",
	"soldPerDay",
] as const;

/** Whether a stored row already says what a fresh price says (its snapshot time aside). */
export function samePrice(row: Partial<Record<(typeof PRICE_FIELDS)[number] | "listed", unknown>>, price: Price) {
	return row.listed === true && PRICE_FIELDS.every((k) => row[k] === price[k]);
}

/** One row of Forever AH's market table, as `GET /v1/houses/{key}/market` returns it. */
export type MarketRow = {
	item: { item_id: number; name?: string; quality?: string; sell_price?: number };
	current?: {
		ts?: string;
		min_unit?: number;
		p10_unit?: number;
		median_unit?: number;
		quantity?: number;
		listings?: number;
	};
	median_change_pct?: number | null;
	stats?: { market_value?: number; historical_value?: number; trend_pct?: number; sold_per_day?: number } | null;
};

export type Price = {
	itemId: number;
	name?: string;
	/** "COMMON", "RARE"... as Forever AH gives it. */
	quality?: string;
	minUnit: number;
	p10Unit?: number;
	medianUnit?: number;
	quantity: number;
	listings: number;
	marketValue?: number;
	changePct?: number;
	soldPerDay?: number;
	/** When the house snapshot these numbers come from was taken (ms). */
	asOf: number;
};

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);

/** A market row as Guildie keeps it; undefined when it has no current listings. */
export function priceFromRow(row: MarketRow): Price | undefined {
	const c = row.current;
	const itemId = num(row.item?.item_id);
	const min = num(c?.min_unit);
	if (itemId === undefined || !c || min === undefined || !num(c.quantity)) return undefined;
	const asOf = c.ts ? Date.parse(c.ts) : Number.NaN;
	return {
		itemId,
		name: typeof row.item.name === "string" ? row.item.name : undefined,
		quality: typeof row.item.quality === "string" ? row.item.quality : undefined,
		minUnit: Math.round(min),
		p10Unit: round(num(c.p10_unit)),
		medianUnit: round(num(c.median_unit)),
		quantity: Math.round(num(c.quantity) ?? 0),
		listings: Math.round(num(c.listings) ?? 0),
		marketValue: round(num(row.stats?.market_value)),
		changePct: num(row.median_change_pct ?? undefined),
		soldPerDay: num(row.stats?.sold_per_day),
		asOf: Number.isFinite(asOf) ? asOf : 0,
	};
}

const round = (x: number | undefined) => (x === undefined ? undefined : Math.round(x));

/** What a buyer would pay per unit: the 10th percentile when there's one (a few cheap listings don't last), else the lowest. */
export function buyPrice(p: Pick<Price, "minUnit" | "p10Unit">) {
	return p.p10Unit ?? p.minUnit;
}

/** Copper split the way the game shows it. */
export function coins(copper: number) {
	const c = Math.max(0, Math.round(copper));
	return { gold: Math.floor(c / 10_000), silver: Math.floor((c % 10_000) / 100), copper: c % 100 };
}

/** "12g 3s 40c", "45s", "0c"; with `short`, just the two biggest parts ("12g 3s"). */
export function money(copper: number, short = false) {
	const { gold, silver, copper: c } = coins(copper);
	const parts: string[] = [];
	if (gold) parts.push(`${gold.toLocaleString("en-US")}g`);
	if (silver) parts.push(`${silver}s`);
	if (c || !parts.length) parts.push(`${c}c`);
	return (short ? parts.slice(0, 2) : parts).join(" ");
}

// ---- Searching by name -----------------------------------------------------------------

const words = (text: string) =>
	fold(text)
		.replace(/['’]/g, "")
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

/**
 * How well a name matches a search: 0 the exact name, 1 every word of the search
 * (each the start of a word in the name), 2 only some. Convex's search index
 * matches any word, so "white bandit mask" also finds White Spider Meat.
 */
export function nameMatch(text: string, name: string | undefined): 0 | 1 | 2 {
	const want = words(text);
	const have = words(name ?? "");
	if (want.length && want.join(" ") === have.join(" ")) return 0;
	return want.length && want.every((w) => have.some((h) => h.startsWith(w))) ? 1 : 2;
}

/**
 * Search hits that match every word, the exact name first, each group in `order`;
 * only when none match every word, all of them in `order`.
 */
export function rankByName<T extends { name?: string }>(text: string, hits: T[], order: (a: T, b: T) => number): T[] {
	const scored = hits.map((hit) => ({ hit, match: nameMatch(text, hit.name) }));
	const best = scored.some((s) => s.match < 2) ? scored.filter((s) => s.match < 2) : scored;
	return best.sort((a, b) => a.match - b.match || order(a.hit, b.hit)).map((s) => s.hit);
}

// ---- Naming items ---------------------------------------------------------------------

export type Candidate = { itemId: number; name: string };
export type Found = { text: string; itemId?: number; name?: string; error?: string };

/** One name, given what Guildie's items and Forever AH's catalog call it: an exact name wins, then a lone match. */
export function pickItem(text: string, local: Candidate[], source: Candidate[]): Found {
	if (/^\d+$/.test(text.trim())) {
		const id = Number(text.trim());
		const named = [...local, ...source].find((c) => c.itemId === id);
		return { text, itemId: id, name: named?.name ?? `Item ${id}` };
	}
	const exact = (list: Candidate[]) => list.filter((c) => fold(c.name) === fold(text));
	const one = (list: Candidate[]) => (list.length === 1 ? list[0] : undefined);
	const pick = one(exact(local)) ?? one(exact(source)) ?? (source.length ? one(source) : one(local));
	if (pick) return { text, itemId: pick.itemId, name: pick.name };
	const all = [...exact(local), ...exact(source)];
	const list = (all.length ? all : [...local, ...source]).filter(
		(c, i, arr) => arr.findIndex((x) => x.itemId === c.itemId) === i,
	);
	if (!list.length) return { text, error: `no item called "${text}"` };
	return {
		text,
		error: `several items match "${text}": ${list
			.slice(0, 6)
			.map((c) => `${c.name} (item id ${c.itemId})`)
			.join("; ")}`,
	};
}
