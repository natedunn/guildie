// What the Guildie addon uploads (apps/addon, through the desktop app):
// parsing and strict validation, one character at a time, so one bad
// character doesn't sink the rest of an upload. Payload versions 1 (talents
// and level), 2 (plus guild, XP, gear, professions and known recipes; from
// addon 0.7.0 also weapon and armor skills), 3 (addon 0.8.0: plus bags and
// the last bank read, for guild requests) and 4 (addon 0.10.0: plus the quest
// log), 5 (retained quest completion IDs), 6 (request deliveries) and 7 (the
// addons running) are accepted. Kept free of
// Convex and value imports so `node --test` can run it (addonPayload.test.ts).

import type { Keybind } from "./shared/keybinds";

export const PAYLOAD_VERSIONS = [1, 2, 3, 4, 5, 6, 7] as const;

/**
 * Past this, an unclaimed character the addon still uploads isn't named back
 * as "not claimed yet" (the fallback in noticeUnclaimed).
 */
export const UNCLAIMED_NOTICE_MS = 14 * 24 * 60 * 60_000;

/**
 * Whether an upload should tell the player an unclaimed character is "not
 * claimed yet". The addon keeps every character it ever saw, so a deleted one
 * rides along in every upload, its last capture frozen. Claiming reads the
 * whole Battle.net account (claims.save), so a character last played before
 * the latest claim yet missing from it has left the account: deleted, or on
 * another account, and claiming again wouldn't help. Without a claim since,
 * one not played for a while is most likely deleted too.
 */
export const noticeUnclaimed = (capturedAt: number, lastClaimAt: number | undefined, now: number) =>
	(lastClaimAt === undefined || capturedAt > lastClaimAt) && now - capturedAt <= UNCLAIMED_NOTICE_MS;

/** When the account's character list was last read: each claim rewrites every claimed row (claims.save). */
export const lastClaimAt = (owned: { claimedAt: number }[]) =>
	owned.length ? Math.max(...owned.map((o) => o.claimedAt)) : undefined;

/** In-game GUID "Player-1234-0ABC" -> Blizzard's character id. */
export function blizzardIdFromGuid(guid: string) {
	const hex = guid.match(/^Player-\d+-([0-9A-Fa-f]+)$/)?.[1];
	return hex ? Number.parseInt(hex, 16) : undefined;
}

export const LIMITS = {
	characters: 50,
	talents: 120,
	items: 19,
	tooltipLines: 40,
	tooltipText: 400,
	skills: 20,
	combatSkills: 40,
	recipeProfessions: 15,
	recipesPerProfession: 1500,
	/** Different items in bags, or in the bank (each stack summed by the addon). */
	inventoryItems: 600,
	/** Quests in the log (the game allows 25), objectives per quest. */
	quests: 60,
	completedQuests: 20000,
	objectives: 12,
	/** Addons running (the addon sends at most 200). */
	addons: 200,
	/** Bound keys (the addon sends at most 400). */
	keybinds: 400,
	name: 120,
} as const;

/** Inventory slot ids (INVSLOT_*) to Blizzard's slot types. */
export const SLOTS: Record<number, string> = {
	1: "HEAD",
	2: "NECK",
	3: "SHOULDER",
	4: "SHIRT",
	5: "CHEST",
	6: "WAIST",
	7: "LEGS",
	8: "FEET",
	9: "WRIST",
	10: "HANDS",
	11: "FINGER_1",
	12: "FINGER_2",
	13: "TRINKET_1",
	14: "TRINKET_2",
	15: "BACK",
	16: "MAIN_HAND",
	17: "OFF_HAND",
	18: "RANGED",
	19: "TABARD",
};

/** The game's quality index (Enum.ItemQuality) to Blizzard's quality types. */
export const QUALITIES = ["POOR", "COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY", "ARTIFACT", "HEIRLOOM"];

/**
 * Profession names as the (English) game shows them, to Blizzard's skill
 * line ids, the ids its profile API and recipe catalog use.
 */
export const PROFESSIONS: Record<string, { id: number; secondary: boolean }> = {
	Alchemy: { id: 171, secondary: false },
	Blacksmithing: { id: 164, secondary: false },
	Enchanting: { id: 333, secondary: false },
	Engineering: { id: 202, secondary: false },
	Herbalism: { id: 182, secondary: false },
	Leatherworking: { id: 165, secondary: false },
	Mining: { id: 186, secondary: false },
	Skinning: { id: 393, secondary: false },
	Tailoring: { id: 197, secondary: false },
	Jewelcrafting: { id: 755, secondary: false },
	Inscription: { id: 773, secondary: false },
	Cooking: { id: 185, secondary: true },
	"First Aid": { id: 129, secondary: true },
	Fishing: { id: 356, secondary: true },
};
const PROFESSION_BY_ID = new Map(Object.entries(PROFESSIONS).map(([name, p]) => [p.id, { name, ...p }]));

/** A profession by the game's name or skill line id; undefined when we don't know it. */
export function professionOf(name: string, id?: number) {
	const byId = id !== undefined ? PROFESSION_BY_ID.get(id) : undefined;
	if (byId) return byId;
	const byName = PROFESSIONS[name];
	return byName ? { name, ...byName } : undefined;
}

export type TooltipLine = { left: string; right?: string; color?: string };

export type AddonItem = {
	slot: string;
	itemId: number;
	name: string;
	quality: string;
	itemLevel?: number;
	tooltip: TooltipLine[];
	enchantId?: number;
	suffixId?: number;
};

export type AddonCharacter = {
	guid: string;
	name: string;
	level?: number;
	xp?: number;
	xpMax?: number;
	/** Copper on hand, only when sent with `moneyAt`: older addons read it at logout, where the game always says 0. */
	money?: number;
	/** ms: when `money` was read. */
	moneyAt?: number;
	classToken?: string;
	raceToken?: string;
	/** ms (the addon sends game server time in seconds). */
	capturedAt: number;
	/** ms: when the addon saw `level` reached (addon 0.13+); absent if it never saw a level-up. */
	levelAt?: number;
	/** ms: when `talents` were last read successfully (addon 0.19+); a failed read keeps the last ones. */
	talentsAt?: number;
	/** The talent group (dual spec) `talents` are from, 1 or 2 (addon 0.30+). */
	talentGroup?: number;
	guild?: { name: string; rank?: string; rankIndex?: number };
	talents: { id: number; rank: number; name?: string }[];
	equipment?: { capturedAt: number; averageItemLevel?: number; items: AddonItem[] };
	/** Only professions we know; `dropped` counts the rest. */
	professions?: {
		capturedAt: number;
		list: { id: number; name: string; skill: number; maxSkill: number; secondary: boolean }[];
		dropped: number;
	};
	recipes: {
		professionId: number;
		profession: string;
		capturedAt: number;
		known: { name: string; itemId?: number }[];
	}[];
	/**
	 * Weapon and armor skills as the game's skill list names them (English),
	 * read at `level`; `dualWield`: CanDualWield(). Checked against the rules
	 * by `proficiencies:audit`.
	 */
	proficiencies?: { capturedAt: number; level?: number; skills: string[]; dualWield?: boolean };
	/**
	 * Bags and the bank (as of when it was last open), item id → count
	 * (payload 3, addon 0.8.0). Private: only used for the player's own craft
	 * requests (convex/requests.ts).
	 */
	inventory?: { bags?: InventoryPart; bank?: InventoryPart };
	/** The quest log (payload 4, addon 0.10.0). Public like Blizzard's quest list, to guildmates. */
	quests?: { capturedAt: number; list: QuestEntry[] };
	/**
	 * The addons running (payload 7), account-wide: only the character read
	 * last carries a list. Kept only if the player shares it (convex/addons.ts).
	 */
	addons?: { capturedAt: number; list: AddonEntry[] };
	/**
	 * Keybinds (optional within payload 7): every bound key and what action
	 * bar keys cast; `set` 1 is account-wide, 2 this character's. Private
	 * unless the player makes them public (convex/keybinds.ts).
	 */
	keybinds?: { capturedAt: number; set?: 1 | 2; list: Keybind[] };
	/** Retained positive completion confirmations; absence is not a deletion. */
	completedQuestIds?: number[];
	deliveries?: Delivery[];
};

/**
 * One addon running in game (payload 7): its folder name, title and version
 * as the addon's .toc gives them; from addon 0.20 also its description
 * (`## Notes`) and CurseForge project ID (`## X-Curse-Project-ID`).
 */
export type AddonEntry = { name: string; title?: string; version?: string; notes?: string; curseId?: number };

export type Delivery = {
	id: string;
	reporterName?: string;
	requestId: string;
	/**
	 * enchantReceived: a trade that put the requested enchant on the requester's item (addon 0.21.0).
	 * mailReturned: the sender collected their own mail back, unopened (`other` is who it was for; addon 0.22.0).
	 */
	kind: "mailSent" | "mailReceived" | "mailReturned" | "tradeSent" | "tradeReceived" | "enchantReceived";
	other: string;
	itemId: number;
	quantity: number;
	at: number;
};

export type QuestEntry = {
	id: number;
	title?: string;
	level?: number;
	/** "Dungeon", "Elite", "Raid", "Group", "PvP"... as the game tags it. */
	tag?: string;
	/** The quest log header it's under: a zone, a dungeon or a category. */
	zone?: string;
	complete?: boolean;
	failed?: boolean;
	objectives?: { text: string; done: boolean }[];
};

export type InventoryPart = {
	capturedAt: number;
	/** `name`/`quality` (0-7) from the game (addon 0.9+): only to label items Blizzard's API doesn't list. */
	items: { id: number; count: number; name?: string; quality?: number }[];
};

class Invalid extends Error {}

const fail = (path: string, what: string): never => {
	throw new Invalid(`${path}: ${what}`);
};

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

function obj(x: unknown, path: string) {
	return isObject(x) ? x : fail(path, "expected an object");
}

function arr(x: unknown, path: string, max: number) {
	if (!Array.isArray(x)) return fail(path, "expected a list");
	if (x.length > max) fail(path, `more than ${max}`);
	return x as unknown[];
}

function str(x: unknown, path: string, max: number, min = 0) {
	if (typeof x !== "string") return fail(path, "expected text");
	if (x.length > max) fail(path, `longer than ${max}`);
	if (x.length < min) fail(path, "empty");
	return x;
}

/** Text from the game shown as-is: plain text only (no color codes or control characters). */
function plain(x: unknown, path: string, max: number) {
	const text = str(x, path, max, 1);
	for (const ch of text) {
		if (ch === "|" || ch.charCodeAt(0) < 32) fail(path, "not plain text");
	}
	return text;
}

/** An item's name from the game. */
const itemName = (x: unknown, path: string) => plain(x, path, 100);

function int(x: unknown, path: string, min: number, max: number) {
	if (typeof x !== "number" || !Number.isInteger(x)) return fail(path, "expected a whole number");
	if (x < min || x > max) fail(path, `out of range (${min}–${max})`);
	return x;
}

function num(x: unknown, path: string, min: number, max: number) {
	if (typeof x !== "number" || !Number.isFinite(x)) return fail(path, "expected a number");
	if (x < min || x > max) fail(path, `out of range (${min}–${max})`);
	return x;
}

/** Optional: absent and null are both "not sent" (the addon's encoder writes nil as null). */
const opt = <T>(x: unknown, parse: (x: unknown) => T) => (x === undefined || x === null ? undefined : parse(x));

/** Game server time (seconds) to ms, refusing clocks far in the future. */
function time(x: unknown, path: string, now: number) {
	const ms = num(x, path, 1_000_000_000, 10_000_000_000) * 1000;
	if (ms > now + 10 * 60_000) fail(path, "in the future");
	return Math.round(ms);
}

/**
 * Text from another addon's .toc, cleaned rather than refused: color codes,
 * textures and control characters out, trimmed and cut to `max`. Undefined
 * when nothing's left.
 */
export function addonText(x: unknown, max: number) {
	if (typeof x !== "string") return undefined;
	const text = x
		.replace(/\|c[0-9a-f]{8}/gi, "")
		.replace(/\|r/g, "")
		.replace(/\|T.*?\|t/g, "")
		.split("")
		.filter((ch) => ch !== "|" && ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
		.join("")
		.trim()
		.slice(0, max)
		.trim();
	return text || undefined;
}

/** A CurseForge project ID from a .toc (text there; a positive integer or nothing). */
export function curseProjectId(x: unknown) {
	const text = typeof x === "number" ? String(x) : typeof x === "string" ? x.trim() : "";
	if (!/^\d{1,9}$/.test(text)) return undefined;
	const id = Number(text);
	return id > 0 ? id : undefined;
}

function addons(x: unknown, now: number) {
	const o = obj(x, "addons");
	const seen = new Set<string>();
	const list: AddonEntry[] = [];
	for (const raw of arr(o.list ?? [], "addons.list", LIMITS.addons)) {
		if (!isObject(raw)) continue;
		const name = addonText(raw.name, 64);
		if (!name || seen.has(name.toLowerCase())) continue;
		seen.add(name.toLowerCase());
		const title = addonText(raw.title, 100);
		const version = addonText(raw.version, 40);
		const notes = addonText(raw.notes, 120);
		const curseId = curseProjectId(raw.curse);
		list.push({
			name,
			...(title && title !== name ? { title } : {}),
			...(version ? { version } : {}),
			...(notes ? { notes } : {}),
			...(curseId ? { curseId } : {}),
		});
	}
	list.sort((a, b) => (a.title ?? a.name).localeCompare(b.title ?? b.name));
	return { capturedAt: time(o.capturedAt, "addons.capturedAt", now), list };
}

/** Keybinds, cleaned rather than refused: a bad entry is dropped, not the character. */
function keybinds(x: unknown, now: number): AddonCharacter["keybinds"] {
	const o = obj(x, "keybinds");
	const seen = new Set<string>();
	const list: Keybind[] = [];
	for (const raw of arr(o.list ?? [], "keybinds.list", LIMITS.keybinds)) {
		if (!isObject(raw)) continue;
		const key = addonText(raw.key, 40);
		const command = addonText(raw.command, 80);
		// A key does one thing: the first one listed wins, like the game.
		if (!key || !command || seen.has(key)) continue;
		seen.add(key);
		const label = addonText(raw.label, 100);
		const category = addonText(raw.category, 60);
		const action = isObject(raw.action) ? keybindAction(raw.action) : undefined;
		list.push({
			key,
			command,
			...(label ? { label } : {}),
			...(category ? { category } : {}),
			...(action ? { action } : {}),
		});
	}
	return {
		capturedAt: time(o.capturedAt, "keybinds.capturedAt", now),
		...(o.set === 1 || o.set === 2 ? { set: o.set } : {}),
		list,
	};
}

function keybindAction(a: Record<string, unknown>) {
	const type = addonText(a.type, 24);
	if (!type) return undefined;
	const id = typeof a.id === "number" && Number.isInteger(a.id) && a.id > 0 && a.id < 1e9 ? a.id : undefined;
	const name = addonText(a.name, 100);
	const icon = typeof a.icon === "string" && /^[a-z0-9_-]{1,80}$/i.test(a.icon) ? a.icon.toLowerCase() : undefined;
	return {
		type,
		...(id !== undefined ? { id } : {}),
		...(name ? { name } : {}),
		...(icon ? { icon } : {}),
	};
}

const ITEM_LEVEL_LINE = /^Item Level (\d+)$/;
const SELL_PRICE_LINE = /^Sell Price:/;

function tooltip(x: unknown, path: string) {
	const lines: TooltipLine[] = [];
	let itemLevel: number | undefined;
	for (const [i, raw] of arr(x, path, LIMITS.tooltipLines).entries()) {
		const p = `${path}[${i}]`;
		const line = obj(raw, p);
		const left = str(line.left, `${p}.left`, LIMITS.tooltipText);
		const right = opt(line.right, (r) => str(r, `${p}.right`, LIMITS.tooltipText));
		const color = opt(line.color, (c) => {
			const s = str(c, `${p}.color`, 7);
			return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : fail(`${p}.color`, "expected #rrggbb");
		});
		// The site shows the item level itself; the game's line also tells it when the API didn't.
		const level = left.match(ITEM_LEVEL_LINE);
		if (level) {
			itemLevel = Number(level[1]);
			continue;
		}
		if (SELL_PRICE_LINE.test(left)) continue;
		lines.push({ left, ...(right ? { right } : {}), ...(color ? { color } : {}) });
	}
	return { lines, itemLevel };
}

function equipment(x: unknown, now: number) {
	const e = obj(x, "equipment");
	const capturedAt = time(e.capturedAt, "equipment.capturedAt", now);
	const averageItemLevel = opt(e.averageItemLevel, (a) => num(a, "equipment.averageItemLevel", 0, 1000));
	const slots = new Set<number>();
	const items: AddonItem[] = arr(e.items, "equipment.items", LIMITS.items).map((raw, i) => {
		const p = `equipment.items[${i}]`;
		const item = obj(raw, p);
		const slot = int(item.slot, `${p}.slot`, 1, 19);
		if (slots.has(slot)) fail(`${p}.slot`, "twice");
		slots.add(slot);
		const quality = opt(item.quality, (q) => int(q, `${p}.quality`, 0, QUALITIES.length - 1));
		const tip = opt(item.tooltip, (t) => tooltip(t, `${p}.tooltip`));
		const itemLevel = opt(item.itemLevel, (l) => num(l, `${p}.itemLevel`, 0, 1000)) ?? tip?.itemLevel;
		const enchantId = opt(item.enchant, (n) => int(n, `${p}.enchant`, 0, 10_000_000)) || undefined;
		const suffixId = opt(item.suffix, (n) => int(n, `${p}.suffix`, -100_000, 100_000)) || undefined;
		return {
			slot: SLOTS[slot],
			itemId: int(item.id, `${p}.id`, 1, 100_000_000),
			name: str(item.name, `${p}.name`, LIMITS.name, 1),
			quality: QUALITIES[quality ?? 1],
			...(itemLevel ? { itemLevel: Math.round(itemLevel) } : {}),
			tooltip: tip?.lines ?? [],
			...(enchantId ? { enchantId } : {}),
			...(suffixId ? { suffixId } : {}),
		};
	});
	return { capturedAt, ...(averageItemLevel ? { averageItemLevel } : {}), items };
}

function professions(x: unknown, now: number): AddonCharacter["professions"] {
	const e = obj(x, "professions");
	const capturedAt = time(e.capturedAt, "professions.capturedAt", now);
	const raw = arr(e.skills, "professions.skills", LIMITS.skills);
	const list: NonNullable<AddonCharacter["professions"]>["list"] = [];
	for (const [i, s] of raw.entries()) {
		const p = `professions.skills[${i}]`;
		const skill = obj(s, p);
		const name = str(skill.name, `${p}.name`, 48, 1);
		const id = opt(skill.id, (n) => int(n, `${p}.id`, 0, 100_000));
		const rank = int(skill.rank ?? 0, `${p}.rank`, 0, 1000);
		const max = int(skill.max ?? 0, `${p}.max`, 0, 1000);
		const known = professionOf(name, id);
		if (!known || list.some((l) => l.id === known.id)) continue;
		list.push({ id: known.id, name: known.name, skill: rank, maxSkill: max, secondary: known.secondary });
	}
	// None recognised (a client in another language): not worth showing over
	// Blizzard's, which has them.
	if (raw.length > 0 && list.length === 0) return undefined;
	return { capturedAt, list, dropped: raw.length - list.length };
}

function recipes(x: unknown, now: number): AddonCharacter["recipes"] {
	const out: AddonCharacter["recipes"] = [];
	for (const [i, s] of arr(x, "recipes", LIMITS.recipeProfessions).entries()) {
		const p = `recipes[${i}]`;
		const section = obj(s, p);
		const name = str(section.profession, `${p}.profession`, 48, 1);
		const capturedAt = time(section.capturedAt, `${p}.capturedAt`, now);
		const known = arr(section.known, `${p}.known`, LIMITS.recipesPerProfession).map((r, j) => {
			const recipe = obj(r, `${p}.known[${j}]`);
			const itemId = opt(recipe.item, (n) => int(n, `${p}.known[${j}].item`, 1, 100_000_000));
			return { name: str(recipe.name, `${p}.known[${j}].name`, LIMITS.name, 1), ...(itemId ? { itemId } : {}) };
		});
		const profession = professionOf(name);
		if (!profession || out.some((o) => o.professionId === profession.id)) continue;
		out.push({ professionId: profession.id, profession: profession.name, capturedAt, known });
	}
	return out;
}

function proficiencies(x: unknown, now: number): AddonCharacter["proficiencies"] {
	const e = obj(x, "proficiencies");
	const capturedAt = time(e.capturedAt, "proficiencies.capturedAt", now);
	const level = opt(e.level, (l) => int(l, "proficiencies.level", 1, 100));
	const skills = [
		...new Set(
			arr(e.skills, "proficiencies.skills", LIMITS.combatSkills).map((s, i) =>
				str(s, `proficiencies.skills[${i}]`, 48, 1),
			),
		),
	].sort();
	const dualWield = opt(e.dualWield, (d) =>
		typeof d === "boolean" ? d : fail("proficiencies.dualWield", "expected true or false"),
	);
	return { capturedAt, ...(level ? { level } : {}), skills, ...(dualWield !== undefined ? { dualWield } : {}) };
}

function inventoryPart(x: unknown, path: string, now: number): InventoryPart {
	const e = obj(x, path);
	const capturedAt = time(e.capturedAt, `${path}.capturedAt`, now);
	const counts = new Map<number, number>();
	const labels = new Map<number, { name?: string; quality?: number }>();
	for (const [i, raw] of arr(e.items, `${path}.items`, LIMITS.inventoryItems).entries()) {
		const p = `${path}.items[${i}]`;
		const item = obj(raw, p);
		const id = int(item.id, `${p}.id`, 1, 100_000_000);
		const count = int(item.count, `${p}.count`, 1, 1_000_000);
		counts.set(id, (counts.get(id) ?? 0) + count);
		const name = opt(item.name, (n) => itemName(n, `${p}.name`));
		const quality = opt(item.quality, (q) => int(q, `${p}.quality`, 0, 7));
		if (name !== undefined || quality !== undefined) labels.set(id, { name, quality });
	}
	return {
		capturedAt,
		items: [...counts].map(([id, count]) => {
			const label = labels.get(id);
			return {
				id,
				count,
				...(label?.name !== undefined ? { name: label.name } : {}),
				...(label?.quality !== undefined ? { quality: label.quality } : {}),
			};
		}),
	};
}

function inventory(x: unknown, now: number): AddonCharacter["inventory"] {
	const e = obj(x, "inventory");
	const bags = opt(e.bags, (b) => inventoryPart(b, "inventory.bags", now));
	const bank = opt(e.bank, (b) => inventoryPart(b, "inventory.bank", now));
	return bags || bank ? { ...(bags ? { bags } : {}), ...(bank ? { bank } : {}) } : undefined;
}

function bool(x: unknown, path: string) {
	return typeof x === "boolean" ? x : fail(path, "expected true or false");
}

function quests(x: unknown, now: number): AddonCharacter["quests"] {
	const e = obj(x, "quests");
	const capturedAt = time(e.capturedAt, "quests.capturedAt", now);
	const list: QuestEntry[] = [];
	for (const [i, raw] of arr(e.list, "quests.list", LIMITS.quests).entries()) {
		const p = `quests.list[${i}]`;
		const q = obj(raw, p);
		const id = int(q.id, `${p}.id`, 1, 10_000_000);
		if (list.some((l) => l.id === id)) continue;
		const title = opt(q.title, (t) => plain(t, `${p}.title`, LIMITS.name));
		const level = opt(q.level, (l) => int(l, `${p}.level`, -1, 100));
		const tag = opt(q.tag, (t) => plain(t, `${p}.tag`, 32));
		const zone = opt(q.zone, (z) => plain(z, `${p}.zone`, 64));
		const complete = opt(q.complete, (c) => bool(c, `${p}.complete`));
		const failed = opt(q.failed, (f) => bool(f, `${p}.failed`));
		const objectives = opt(q.objectives, (o) =>
			arr(o, `${p}.objectives`, LIMITS.objectives).map((raw, j) => {
				const op = `${p}.objectives[${j}]`;
				const ob = obj(raw, op);
				return { text: plain(ob.text, `${op}.text`, 200), done: bool(ob.done ?? false, `${op}.done`) };
			}),
		);
		list.push({
			id,
			...(title !== undefined ? { title } : {}),
			// Level 0 or -1: scaling quests, which the game shows without a level.
			...(level !== undefined && level > 0 ? { level } : {}),
			...(tag !== undefined ? { tag } : {}),
			...(zone !== undefined ? { zone } : {}),
			...(complete ? { complete } : {}),
			...(failed ? { failed } : {}),
			...(objectives?.length ? { objectives } : {}),
		});
	}
	return { capturedAt, list };
}

export type Parsed = { ok: true; character: AddonCharacter } | { ok: false; name: string; error: string };

/** One uploaded character, checked field by field. `now`: the server's clock (ms). */
export function parseCharacter(raw: unknown, now: number): Parsed {
	const name = isObject(raw) && typeof raw.name === "string" ? raw.name.slice(0, 48) : "?";
	try {
		const c = obj(raw, "character");
		const guild = opt(c.guild, (g) => {
			const o = obj(g, "guild");
			return {
				name: str(o.name, "guild.name", 48, 1),
				...(o.rank != null ? { rank: str(o.rank, "guild.rank", 48) } : {}),
				...(o.rankIndex != null ? { rankIndex: int(o.rankIndex, "guild.rankIndex", 0, 20) } : {}),
			};
		});
		const character: AddonCharacter = {
			guid: str(c.guid, "guid", 64, 1),
			name: str(c.name, "name", 48, 1),
			level: opt(c.level, (l) => int(l, "level", 1, 100)),
			xp: opt(c.xp, (n) => int(n, "xp", 0, 1_000_000_000)),
			xpMax: opt(c.xpMax, (n) => int(n, "xpMax", 0, 1_000_000_000)),
			...(c.moneyAt != null && c.money != null
				? { money: int(c.money, "money", 0, 100_000_000_000), moneyAt: time(c.moneyAt, "moneyAt", now) }
				: {}),
			classToken: opt(c.classToken, (s) => str(s, "classToken", 24)),
			raceToken: opt(c.raceToken, (s) => str(s, "raceToken", 32)),
			capturedAt: time(c.capturedAt, "capturedAt", now),
			levelAt: opt(c.levelAt, (t) => time(t, "levelAt", now)),
			talentsAt: opt(c.talentsAt, (t) => time(t, "talentsAt", now)),
			talentGroup: opt(c.talentGroup, (g) => int(g, "talentGroup", 1, 2)),
			guild,
			talents: arr(c.talents ?? [], "talents", LIMITS.talents).map((t, i) => {
				const o = obj(t, `talents[${i}]`);
				return {
					id: int(o.id, `talents[${i}].id`, 1, 100_000_000),
					rank: int(o.rank, `talents[${i}].rank`, 0, 10),
					...(o.name != null ? { name: str(o.name, `talents[${i}].name`, LIMITS.name) } : {}),
				};
			}),
			equipment: opt(c.equipment, (e) => equipment(e, now)),
			professions: opt(c.professions, (p) => professions(p, now)),
			recipes: opt(c.recipes, (r) => recipes(r, now)) ?? [],
			proficiencies: opt(c.proficiencies, (p) => proficiencies(p, now)),
			inventory: opt(c.inventory, (i) => inventory(i, now)),
			quests: opt(c.quests, (q) => quests(q, now)),
			addons: opt(c.addons, (a) => addons(a, now)),
			keybinds: opt(c.keybinds, (k) => keybinds(k, now)),
			deliveries: opt(c.deliveries, (events) =>
				arr(events, "deliveries", 200).map((raw) => {
					const e = obj(raw, "delivery");
					const kind = str(e.kind, "delivery.kind", 20);
					if (
						!["mailSent", "mailReceived", "mailReturned", "tradeSent", "tradeReceived", "enchantReceived"].includes(
							kind,
						)
					)
						fail("delivery.kind", "unknown kind");
					return {
						id: plain(e.id, "delivery.id", 160),
						requestId: plain(e.requestId, "delivery.requestId", 64),
						reporterName: opt(e.reporterName, (name) => plain(name, "delivery.reporterName", 120)),
						kind: kind as Delivery["kind"],
						other: plain(e.other, "delivery.other", 120),
						itemId: int(e.itemId, "delivery.itemId", 1, 10000000),
						quantity: int(e.quantity, "delivery.quantity", 1, 100000),
						at: time(e.at, "delivery.at", now),
					};
				}),
			),
			completedQuestIds: opt(c.completedQuestIds, (ids) =>
				[
					...new Set(
						arr(ids, "completedQuestIds", LIMITS.completedQuests).map((id, i) =>
							int(id, `completedQuestIds[${i}]`, 1, 10_000_000),
						),
					),
				].sort((a, b) => a - b),
			),
		};
		return { ok: true, character };
	} catch (error) {
		if (error instanceof Invalid) return { ok: false, name, error: error.message };
		throw error;
	}
}

/**
 * Match recipes the game named to the catalog's recipe ids, within one
 * profession: by the item it makes, then by name. Several catalog rows can
 * share an item or name; the one the character already knows per Blizzard
 * wins, else the first. Returns the ids and how many found no match.
 */
export function matchRecipes(
	known: { name: string; itemId?: number }[],
	catalog: { recipeId: number; name: string; craftedItemId?: number }[],
	alreadyKnown: Set<number> = new Set(),
) {
	const byItem = new Map<number, number[]>();
	const byName = new Map<string, number[]>();
	for (const r of catalog) {
		if (r.craftedItemId) byItem.set(r.craftedItemId, [...(byItem.get(r.craftedItemId) ?? []), r.recipeId]);
		const key = r.name.toLowerCase();
		byName.set(key, [...(byName.get(key) ?? []), r.recipeId]);
	}
	const pick = (ids: number[] | undefined) => (ids ? (ids.find((id) => alreadyKnown.has(id)) ?? ids[0]) : undefined);
	const ids = new Set<number>();
	let unmatched = 0;
	for (const k of known) {
		const id =
			(k.itemId !== undefined ? pick(byItem.get(k.itemId)) : undefined) ?? pick(byName.get(k.name.toLowerCase()));
		if (id === undefined) unmatched++;
		else ids.add(id);
	}
	return { recipeIds: [...ids], unmatched };
}

// ---- Trainer reads ----------------------------------------------------------

/**
 * What a profession trainer's window listed (`trainers`, top level, addon
 * 0.x with payload 7): each recipe with the skill the trainer asks for to
 * learn it (0: none). Account-wide game facts, not a character's, so they sit
 * beside `characters`. docs/game-data.md, "Learn levels".
 */
export type TrainerRead = {
	profession: string;
	professionId: number;
	capturedAt: number;
	/** The game build it was read on ("1.60.1.70959"). */
	build?: string;
	/** Whether the window listed recipes the character can't learn yet (the "Unavailable" filter). */
	unavailableShown?: boolean;
	services: { name: string; itemId?: number; skill: number }[];
};

export const TRAINER_LIMITS = { professions: 15, services: 1000 } as const;

/** The upload's `trainers`, checked; a bad one throws (the caller drops trainers, not characters). */
export function parseTrainers(x: unknown, now: number): TrainerRead[] {
	const out: TrainerRead[] = [];
	for (const [i, raw] of arr(x, "trainers", TRAINER_LIMITS.professions).entries()) {
		const p = `trainers[${i}]`;
		const t = obj(raw, p);
		const profession = professionOf(str(t.profession, `${p}.profession`, 48, 1));
		const capturedAt = time(t.capturedAt, `${p}.capturedAt`, now);
		const build = opt(t.build, (b) => str(b, `${p}.build`, 32));
		const unavailableShown = opt(t.unavailableShown, (b) => bool(b, `${p}.unavailableShown`));
		const services = arr(t.services, `${p}.services`, TRAINER_LIMITS.services).map((s, j) => {
			const o = obj(s, `${p}.services[${j}]`);
			const itemId = opt(o.item, (n) => int(n, `${p}.services[${j}].item`, 1, 100_000_000));
			return {
				name: str(o.name, `${p}.services[${j}].name`, LIMITS.name, 1),
				...(itemId ? { itemId } : {}),
				skill: int(o.skill ?? 0, `${p}.services[${j}].skill`, 0, 1000),
			};
		});
		// Another language, or not a profession we know: nothing to match against.
		if (!profession || out.some((o) => o.professionId === profession.id)) continue;
		out.push({
			profession: profession.name,
			professionId: profession.id,
			capturedAt,
			...(build ? { build } : {}),
			...(unavailableShown !== undefined ? { unavailableShown } : {}),
			services,
		});
	}
	return out;
}

/**
 * A trainer's recipes matched to the catalog's recipe ids, within one
 * profession, with the skill each needs (at least 1). A recipe is matched
 * only when it's certain: its name (and the item it makes, when the game
 * said) fits exactly one catalog recipe. Services that aren't recipes (the
 * profession's ranks) find no match. Returns the levels and how many were
 * left out as ambiguous or unmatched.
 */
export function matchTrainer(
	services: TrainerRead["services"],
	catalog: { recipeId: number; name: string; craftedItemId?: number }[],
) {
	const byName = new Map<string, { recipeId: number; craftedItemId?: number }[]>();
	const byItem = new Map<number, { recipeId: number; craftedItemId?: number }[]>();
	for (const r of catalog) {
		const key = r.name.toLowerCase();
		byName.set(key, [...(byName.get(key) ?? []), r]);
		if (r.craftedItemId !== undefined) byItem.set(r.craftedItemId, [...(byItem.get(r.craftedItemId) ?? []), r]);
	}
	const levels: { recipeId: number; skill: number }[] = [];
	let ambiguous = 0;
	let unmatched = 0;
	const seen = new Set<number>();
	for (const s of services) {
		let fits = byName.get(s.name.toLowerCase()) ?? [];
		if (s.itemId !== undefined && fits.length > 1) fits = fits.filter((r) => r.craftedItemId === s.itemId);
		// Smelting's trainer lists the bar ("Tin Bar"), the recipe is "Smelt Tin": the item it makes.
		else if (s.itemId !== undefined && fits.length === 0) fits = byItem.get(s.itemId) ?? [];
		if (fits.length === 0) unmatched++;
		else if (fits.length > 1) ambiguous++;
		else if (!seen.has(fits[0].recipeId)) {
			seen.add(fits[0].recipeId);
			levels.push({ recipeId: fits[0].recipeId, skill: Math.max(1, s.skill) });
		}
	}
	return { levels, ambiguous, unmatched };
}
