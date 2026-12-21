import { FOREVER_TALENT_TREES, TALENT_TREE_BY_ID } from "./foreverTalents.ts";
import { type ItemInfo, WEAPON_INV_TYPES } from "./itemInfo.ts";
import { CLASS_RULES, type ClassRules } from "./proficiencies.ts";
import { CLASS_TOKENS, DEFAULT_TREE, SPECS, STAT_POINTS, THRESHOLDS, type Weights } from "./weights.ts";

// Gear-upgrade suggestions: would this item help a guildmate? A best guess
// from stat weights (weights.ts), not a sim.
//
// For each guildmate:
// 1. Skip if they can't use it: class restriction, armor or weapon type at
//    their level, required level more than `levelsAhead` above theirs, or
//    they already wear it and it's Unique. (Activity and "is it me" are the
//    callers' part.)
// 2. Spec: the tree with the most points (ties and characters with fewer than
//    `minSpecPoints`: the class's DEFAULT_TREE) of their main build; the
//    second spec is their other build's (dual spec, `buildsOf`), or without
//    one another tree of the main build with `minSpecPoints` or more. Score = Σ weight × stat + armor and weapon
//    DPS terms. An item whose stats are of little use to a spec doesn't suit it.
// 3. Compared with what they wear where it would go: the weaker ring or
//    trinket, main hand plus off hand for a two-hander, and so on.
// 4. Upgrade: gain of `upgrade` or more, usable now, main spec and an armor
//    type they want. Anything else that gains at least `maybe` is a
//    "possible upgrade" (kind "maybe"): a smaller gain, only the second
//    spec, usable within `levelsAhead` levels ("at 24"), or armor of a type
//    they don't want (`offTypeFactors`). The player decides those. Every one
//    adds at least `minGain` points. Giving up some of a priority stat
//    (`stats`, the first five) doesn't change the verdict (the weights
//    already count it, like Pawn's), but the verdict says what's lost
//    (`lost`: "upgrade (-3 Int)").
// 5. Plain armor (armor and no stats: white and grey items) only for an empty
//    slot, as "empty slot": anything worn there has stats it would lose.
//
// The player's choices steer it: their stat priority picks the spec
// (specsFor), and preferred armor and weapon types make other types count
// less (`offTypeFactors` for armor, `preferBestFactor` for weapons) or,
// strict, not at all (`preferred`). Weapon types a class can equip but
// shouldn't use (a hunter's thrown weapons) only count when they choose them
// (`unlessChosen`).
//
// The addon runs the same rules in Lua (apps/addon/Guildie/Upgrades.lua) with
// what helper.ts puts in GuildieData.lua: `upgradeRules()` once and each
// member's `UpgradeMember` (scores of what they wear, worked out here). The
// cases in apps/addon/tests/upgrade_vectors.json are run by both test suites
// so the two can't drift; change both together.
//
// Kept free of Convex imports so `node --test` can run it.

export type Rules = {
	upgrade: number;
	maybe: number;
	levelsAhead: number;
	activeDays: number;
	minFit: number;
	preferBestFrom: number;
	preferBestFactor: number;
	/**
	 * Each step down a player's list of preferred types counts this much less
	 * (the second of two 0.95), never less than another type (preferBestFactor).
	 * Missing (older GuildieData.lua): 0.
	 */
	preferStep?: number;
	minBase: number;
	/** Least gain over what they wear, in main-stat points. Missing (older GuildieData.lua): 0. */
	minGain?: number;
	/**
	 * [from level, factor], lowest level first: what armor of a type they
	 * don't want counts (THRESHOLDS.offTypeFactors). Missing: preferBestFactor.
	 */
	offTypeFactors?: readonly (readonly [number, number])[];
	/** Stat -> plain stat points per point, for the raw total (missing: 1). */
	points: Record<string, number>;
	/**
	 * "DRUID:1" (class token, tree index) -> name, weights and its priority
	 * stats, first to last (the first five of a player's own: what an item gives up of them is noted, `lost`).
	 * `fit`: every stat a player's own list names (missing: `stats`); those
	 * always count as suiting the spec (fitOf).
	 */
	specs: Record<string, { name: string; w: Weights; stats?: string[]; fit?: string[] }>;
	classes: Record<number, ClassRules>;
};

/** Everything the decision needs about a guildmate. Compact: it goes into GuildieData.lua. */
export type UpgradeMember = {
	name: string;
	classId: number;
	level: number;
	/** Spec keys ("DRUID:1"). */
	spec: string;
	spec2?: string;
	/** Last seen (last logout, or the addon's newest read), Unix seconds. */
	seen: number;
	/** Inventory slot (1 head ... 18 ranged) -> score of what they wear there, main spec. Empty slots left out. */
	slots: Record<number, number>;
	/** The same for the second spec. */
	slots2?: Record<number, number>;
	/** The second spec is their other talent build (dual spec), not another tree of this one. */
	offSpec?: true;
	/**
	 * Inventory slot -> the main spec's priority stats on what they wear there
	 * (keyValue; zeros and unknown items left out): an item with less of one
	 * is a possible upgrade at most.
	 */
	keys?: Record<number, Record<string, number>>;
	/** Wears a two-hander. */
	th?: boolean;
	/**
	 * Item ids they wear: never suggested to them again (a second ring,
	 * trinket or one-hander aside), and Unique items can't be worn twice.
	 * Older GuildieData.lua files: rings, trinkets and weapons only.
	 */
	worn?: number[];
	/**
	 * Unique-Equipped category (ItemInfo.limit) -> the slot with the one they
	 * wear: another of it means giving that one up.
	 */
	limits?: Record<string, number>;
	/**
	 * The player's preferred body armor type (armor subclass, cloth 1 ... plate 4):
	 * other types count less, or (strict) aren't suggested. Replaces "the best
	 * they can wear from `preferBestFrom`".
	 */
	armorPref?: number;
	/**
	 * Several preferred types, first to last (armorPref is the first, for addons
	 * from before lists): each step down counts `preferStep` less. Only set
	 * when there's more than one.
	 */
	armorPrefs?: number[];
	armorStrict?: true;
	/** The same for weapon types (weapon subclass), each within its group: melee, or ranged (bows to wands). */
	weaponPref?: number;
	weaponPrefs?: number[];
	weaponStrict?: true;
	/** Item ids the player removed from their suggestions ("Remove" on Upgrades for me): never suggested for them. */
	dismissed?: number[];
};

/** A player's armor and weapon type preference, as members carry it. */
export type GearPrefs = Pick<
	UpgradeMember,
	"armorPref" | "armorPrefs" | "armorStrict" | "weaponPref" | "weaponPrefs" | "weaponStrict"
>;

export type Verdict = {
	/** Upgrade (a clear gain), or a possible upgrade ("maybe"). */
	kind: VerdictKind;
	/** (new - current) / current, current at least `minBase`. */
	gain: number;
	/** The spec it was judged for. */
	spec: string;
	/** Usable only from this level (above theirs). */
	at?: number;
	/** Fits only their second spec. */
	second?: boolean;
	/** Inventory slot(s) compared against. */
	against: number[];
	/** Body armor of a type they don't want (armor subclass, cloth 1 ... plate 4): why it's only a possible upgrade. */
	off?: number;
	/** The main spec's priority stats it has less of than what it replaces, first to last, and how much less. */
	lost?: { stat: string; by: number }[];
};

/** "maybe": a possible upgrade; "empty": plain armor (no stats) for a slot they have nothing in. */
export type VerdictKind = "upgrade" | "maybe" | "empty";

const KIND_RANK: Record<VerdictKind, number> = { upgrade: 0, maybe: 1, empty: 2 };
/** Upgrades, then possible upgrades, then empty slots. */
export const kindRank = (kind: VerdictKind) => KIND_RANK[kind];

/** Armor type names for verdict notes ("possible upgrade (Enhancement, cloth)"). */
export const ARMOR_TYPE_NAMES: Record<number, string> = { 1: "cloth", 2: "leather", 3: "mail", 4: "plate" };

export function upgradeRules(): Rules {
	const specs: Rules["specs"] = {};
	for (const [token, trees] of Object.entries(SPECS)) {
		trees.forEach((s, i) => {
			specs[`${token}:${i}`] = { name: s.name, w: s.w, stats: [...s.stats] };
		});
	}
	return { ...THRESHOLDS, points: STAT_POINTS, specs, classes: CLASS_RULES };
}

// ---- Specs ---------------------------------------------------------------------

type Tree = { name: string; points: number; talents: { id?: number }[] };

/** A talent tree's index in its class (foreverTalents.ts order), from its talents, else its name. */
function treeIndex(token: string, tree: Tree) {
	for (const t of tree.talents) {
		const where = t.id !== undefined ? TALENT_TREE_BY_ID.get(t.id) : undefined;
		if (where?.classToken === token) return where.treeIndex;
	}
	const names = FOREVER_TALENT_TREES[token]?.map((t) => t.name.toLowerCase()) ?? [];
	// Blizzard's names can be longer ("Shadow Magic" for "Shadow").
	const name = tree.name.toLowerCase();
	const i = names.findIndex((n) => name === n || name.startsWith(`${n} `) || n.startsWith(`${name} `));
	return i >= 0 ? i : undefined;
}

/** Main and second spec keys for a character, from their talent trees. */
export function specsOf(classId: number, trees: Tree[] | undefined) {
	const token = CLASS_TOKENS[classId];
	if (!token) return undefined;
	const points = [0, 0, 0];
	for (const tree of trees ?? []) {
		const i = treeIndex(token, tree);
		if (i !== undefined) points[i] += tree.points;
	}
	const fallback = DEFAULT_TREE[token];
	let main = fallback;
	let most = THRESHOLDS.minSpecPoints - 1;
	for (let i = 0; i < 3; i++) {
		if (points[i] > most || (points[i] === most && i === fallback)) {
			main = i;
			most = points[i];
		}
	}
	let second: number | undefined;
	for (let i = 0; i < 3; i++) {
		if (i !== main && points[i] >= THRESHOLDS.minSpecPoints && (second === undefined || points[i] > points[second]))
			second = i;
	}
	return {
		spec: `${token}:${main}`,
		spec2: second !== undefined ? `${token}:${second}` : undefined,
		/** The main spec has the points (not just the class's DEFAULT_TREE for want of talents). */
		talented: most >= THRESHOLDS.minSpecPoints,
	};
}

/** One of a character's talent builds (profile.ts talentGroups). */
export type Build = { group: number; active: boolean; trees: Tree[] };

/**
 * A character's main and off build (dual spec): the player's `mainSpec`
 * (a talent group), else group 1, the game's primary. A build without points
 * doesn't count, so a second group nobody filled in isn't an off spec.
 */
export function buildsOf<B extends Build>(
	groups: B[] | undefined,
	mainSpec: number | undefined,
): { main?: B; off?: B } {
	if (!groups?.length) return {};
	const filled = groups.filter((g) => g.trees.some((t) => t.points > 0));
	if (filled.length < 2) return { main: filled[0] ?? groups.find((g) => g.active) ?? groups[0] };
	const main = filled.find((g) => g.group === mainSpec) ?? filled.find((g) => g.group === 1) ?? filled[0];
	return { main, off: filled.find((g) => g !== main) };
}

// ---- Stat priority (shared/statPriority.ts) ------------------------------------------

/**
 * A player's stat priority choice (characterPreferences.statPriority): another
 * tree, or their own three to ten stats with how much each counts next to
 * the first (`tiers`, first 1; missing: BALANCED).
 */
export type StatChoice = { tree?: number; stats?: string[]; tiers?: number[] };

/**
 * One kind's preferred types (characterPreferences.gearPreference): subclass ids,
 * first to last, and whether others are left out (strict). `type` is the
 * one-type shape from before lists; `typesOf` reads either.
 */
export type TypeChoice = { types?: number[]; type?: number; strict: boolean };
/** A player's preferred armor and weapon types. */
export type GearChoice = { armor?: TypeChoice; weapon?: TypeChoice };

/** The preferred types, first to last, from either shape. */
export function typesOf(choice: TypeChoice | undefined): number[] {
	if (!choice) return [];
	if (choice.types) return choice.types;
	return choice.type !== undefined ? [choice.type] : [];
}

/** The armor types a preference can name: body armor, cloth to plate (ARMOR_SUBCLASS). */
export const PREFERABLE_ARMOR = [1, 2, 3, 4];
/** Weapon types a preference can't name: miscellaneous, fishing poles. */
const NOT_PREFERABLE_WEAPONS = new Set([14, 20]);

/** Whether a class can ever use a type a preference names. */
export function canPrefer(cls: ClassRules | undefined, kind: "armor" | "weapon", type: number) {
	if (!cls) return false;
	if (kind === "armor") return PREFERABLE_ARMOR.includes(type) && cls.armor[type] !== undefined;
	return !NOT_PREFERABLE_WEAPONS.has(type) && cls.weapons[type] !== undefined;
}

/** A member's preference fields from the player's choice; types the class can't use are left out. */
export function gearPrefs(classId: number, choice: GearChoice | undefined, rules: Rules): GearPrefs {
	const cls = rules.classes[classId];
	const out: GearPrefs = {};
	const armor = typesOf(choice?.armor).filter((t) => canPrefer(cls, "armor", t));
	if (armor.length) {
		out.armorPref = armor[0];
		if (armor.length > 1) out.armorPrefs = armor;
		if (choice?.armor?.strict) out.armorStrict = true;
	}
	const weapon = typesOf(choice?.weapon).filter((t) => canPrefer(cls, "weapon", t));
	if (weapon.length) {
		out.weaponPref = weapon[0];
		if (weapon.length > 1) out.weaponPrefs = weapon;
		if (choice?.weapon?.strict) out.weaponStrict = true;
	}
	return out;
}

/** Short names of the stats a priority can name (statPriority.ts PRIORITY_STATS), for a custom spec's name. */
export const STAT_SHORT: Record<string, string> = {
	STRENGTH: "Str",
	AGILITY: "Agi",
	STAMINA: "Sta",
	INTELLECT: "Int",
	SPIRIT: "Spi",
	ATTACK_POWER: "AP",
	SPELL_DAMAGE_DONE: "Spell dmg",
	SPELL_HEALING_DONE: "Healing",
	CRIT_RATING: "Crit",
	HIT_RATING: "Hit",
	DEFENSE_SKILL_RATING: "Def",
	MANA_REGENERATION: "MP5",
	ARMOR: "Armor",
};

/**
 * How much each of a player's own stats counts next to the first (per plain
 * stat point), first to fifth. Balanced is the default; the player can pick
 * another or set their own (validTiers).
 */
export const TIER_PRESETS = {
	even: [1, 0.9, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45],
	balanced: [1, 0.8, 0.6, 0.5, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15],
	steep: [1, 0.55, 0.35, 0.25, 0.2, 0.17, 0.14, 0.12, 0.1, 0.1],
} as const;
export type Steepness = keyof typeof TIER_PRESETS | "custom";
/** Smallest share a stat can be set to. */
export const MIN_TIER = 0.1;
/** Stats left out of the player's own: at most this share of their last. */
const PRIORITY_OTHERS = 0.9;
/** Armor named in the stats: its weight times this, first to fifth (armor is per point of armor, not a stat). */
const ARMOR_TIERS = [2, 1.6, 1.3, 1.15, 1.05, 1, 1, 1, 1, 1];

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A player's shares for `n` stats: their own if valid (the first 1, then
 * never more than the one before, from MIN_TIER, two decimals), else
 * Balanced's.
 */
export function validTiers(tiers: unknown, n: number): number[] {
	const fallback = TIER_PRESETS.balanced.slice(0, n);
	if (!Array.isArray(tiers) || tiers.length !== n) return fallback;
	if (!tiers.every((t) => typeof t === "number" && Number.isFinite(t))) return fallback;
	if (tiers[0] !== 1) return fallback;
	for (let i = 1; i < n; i++) {
		if (tiers[i] < MIN_TIER || tiers[i] > tiers[i - 1] || round2(tiers[i]) !== tiers[i]) return fallback;
	}
	return tiers as number[];
}

/** Which preset the shares are, or "custom". */
export function steepnessOf(tiers: number[]): Steepness {
	for (const [name, preset] of Object.entries(TIER_PRESETS)) {
		if (tiers.every((t, i) => t === preset[i])) return name as Steepness;
	}
	return "custom";
}

/**
 * A spec's weights bent to a player's own stats ("Strength, Intellect,
 * Agility" for an Enhancement shaman): the first is worth as much as the
 * spec's best stat, each next one its share (`tiers`) of that (never more
 * than the one before), and other stats count less than the last. Per plain
 * stat point (`points`: Attack Power is half a point), so "Attack Power"
 * means the same as "Strength". Weapon DPS, armor (unless named) and school
 * damage stay.
 */
export function customWeights(
	base: Weights,
	stats: string[],
	points: Record<string, number>,
	tiers: number[] = validTiers(undefined, stats.length),
): Weights {
	const per = (k: string) => (base[k] ?? 0) / (points[k] ?? 1);
	const named = Object.keys(STAT_SHORT).filter((k) => k !== "ARMOR");
	const top = Math.max(...named.map(per));
	const w: Weights = { ...base };
	let prev = Number.POSITIVE_INFINITY;
	stats.forEach((k, i) => {
		if (k === "ARMOR") {
			w.ARMOR = round3((base.ARMOR ?? 0) * ARMOR_TIERS[i]);
			return;
		}
		const value = Math.min(tiers[i] * top, prev);
		prev = value;
		w[k] = round3(value * (points[k] ?? 1));
	});
	for (const k of named) {
		if (stats.includes(k) || base[k] === undefined) continue;
		w[k] = round3(Math.min(base[k], PRIORITY_OTHERS * prev * (points[k] ?? 1)));
	}
	// Spell power items ("damage and healing") count as whichever of the two matters more.
	if (stats.includes("SPELL_DAMAGE_DONE") || stats.includes("SPELL_HEALING_DONE")) {
		w.SPELL_POWER = round3(Math.max(w.SPELL_DAMAGE_DONE ?? 0, w.SPELL_HEALING_DONE ?? 0));
	}
	return w;
}

/** Fewest and most stats a player's own priority names. */
export const MIN_STATS = 3;
export const MAX_STATS = 10;
/** Of these first this many, what an item gives up is noted on its verdict (`lost`). */
export const KEPT_STATS = 5;

/** Three to ten distinct stats a priority can name, or undefined. */
export function validStats(stats: unknown): string[] | undefined {
	if (!Array.isArray(stats) || stats.length < MIN_STATS || stats.length > MAX_STATS) return undefined;
	if (!stats.every((s) => typeof s === "string" && s in STAT_SHORT)) return undefined;
	return new Set(stats).size === stats.length ? (stats as string[]) : undefined;
}

/**
 * Main and second spec keys with the player's stat priority choice applied,
 * the same choice the roster and character page show (statPriority.ts):
 *
 * - their own stats: a custom spec ("SHAMAN:1:STRENGTH,INTELLECT,AGILITY",
 *   named after the first three, "Str/Int/Agi"; shares other than
 *   Balanced's are added to the key, ":1,0.55,0.35"), their talents' tree
 *   with customWeights; it's added to `rules.specs` (and so reaches the
 *   addon with the rules);
 * - another tree: that tree, with the talents' tree as the second spec when
 *   it has the points;
 * - nothing: their talents (specsOf).
 *
 * `off`: their other build (dual spec, buildsOf) with its own choice. When it
 * has the points, its spec is the second spec instead of another tree of
 * the main build (none when both come out the same).
 */
export function specsFor(
	classId: number,
	trees: Tree[] | undefined,
	choice: StatChoice | undefined,
	rules: Rules,
	off?: { trees: Tree[]; choice?: StatChoice },
) {
	const main = oneBuild(classId, trees, choice, rules);
	if (!main || !off) return main;
	const other = specsOf(classId, off.trees);
	if (!other?.talented) return main;
	// The same tree without stats of its own: the main spec's choice covers it.
	if (other.spec === specsOf(classId, trees)?.spec && !validStats(off.choice?.stats)) {
		return { spec: main.spec, spec2: undefined };
	}
	const spec2 = oneBuild(classId, off.trees, off.choice, rules)?.spec;
	if (!spec2 || spec2 === main.spec) return { spec: main.spec, spec2: undefined };
	return { spec: main.spec, spec2, offBuild: true as const };
}

/** specsFor for one build. */
function oneBuild(classId: number, trees: Tree[] | undefined, choice: StatChoice | undefined, rules: Rules) {
	const talents = specsOf(classId, trees);
	if (!talents) return undefined;
	const own = validStats(choice?.stats);
	if (own) {
		const tiers = validTiers(choice?.tiers, own.length);
		const balanced = steepnessOf(tiers) === "balanced";
		const spec = `${talents.spec}:${own.join(",")}${balanced ? "" : `:${tiers.join(",")}`}`;
		const base = rules.specs[talents.spec];
		if (!base) return talents;
		rules.specs[spec] ??= {
			name: own
				.slice(0, 3)
				.map((s) => STAT_SHORT[s])
				.join("/"),
			w: customWeights(base.w, own, rules.points, tiers),
			stats: own.slice(0, KEPT_STATS),
			fit: own,
		};
		return { spec, spec2: talents.spec2 };
	}
	const token = CLASS_TOKENS[classId];
	const tree = choice?.tree;
	if (tree !== undefined && rules.specs[`${token}:${tree}`]) {
		const spec = `${token}:${tree}`;
		const spec2 = talents.talented && talents.spec !== spec ? talents.spec : talents.spec2;
		return { spec, spec2: spec2 !== spec ? spec2 : undefined };
	}
	return talents;
}

// ---- Scoring --------------------------------------------------------------------

/** Where an equip location goes (inventory slots), for comparing. */
export const SLOTS_BY_INV_TYPE: Record<string, number[]> = {
	HEAD: [1],
	NECK: [2],
	SHOULDER: [3],
	CHEST: [5],
	ROBE: [5],
	WAIST: [6],
	LEGS: [7],
	FEET: [8],
	WRIST: [9],
	HAND: [10],
	FINGER: [11, 12],
	TRINKET: [13, 14],
	CLOAK: [15],
	WEAPON: [16],
	"2HWEAPON": [16, 17],
	WEAPONMAINHAND: [16],
	WEAPONOFFHAND: [17],
	SHIELD: [17],
	HOLDABLE: [17],
	RANGED: [18],
	RANGEDRIGHT: [18],
	THROWN: [18],
	RELIC: [18],
};

/** Blizzard's equipment slot types to inventory slots. */
export const SLOT_NUMBERS: Record<string, number> = {
	HEAD: 1,
	NECK: 2,
	SHOULDER: 3,
	SHIRT: 4,
	CHEST: 5,
	WAIST: 6,
	LEGS: 7,
	FEET: 8,
	WRIST: 9,
	HANDS: 10,
	FINGER_1: 11,
	FINGER_2: 12,
	TRINKET_1: 13,
	TRINKET_2: 14,
	BACK: 15,
	MAIN_HAND: 16,
	OFF_HAND: 17,
	RANGED: 18,
	TABARD: 19,
};

const RANGED_TYPES = new Set(["RANGED", "RANGEDRIGHT", "THROWN"]);
const BODY_ARMOR = [1, 2, 3, 4];

/** The best body armor type (cloth 1 ... plate 4) a class wears at a level. */
function bestArmor(rules: ClassRules, level: number) {
	let best = 1;
	for (const sub of BODY_ARMOR) if ((rules.armor[sub] ?? Infinity) <= level) best = sub;
	return best;
}

/** The best body armor type a class ever wears (plate for warriors, mail for shamans). */
function topArmor(rules: ClassRules) {
	let top = 1;
	for (const sub of BODY_ARMOR) if (rules.armor[sub] !== undefined) top = sub;
	return top;
}

/** What armor of a type they don't want counts at a level (offTypeFactors). */
export function offTypeFactor(rules: Pick<Rules, "offTypeFactors" | "preferBestFactor">, level: number) {
	let factor = rules.preferBestFactor;
	for (const [from, f] of rules.offTypeFactors ?? []) if (level >= from) factor = f;
	return factor;
}

/** True when it's body armor (cloth to plate) other than a cloak. */
const isBodyArmor = (item: ItemInfo) =>
	item.cls === 4 && item.invType !== "CLOAK" && BODY_ARMOR.includes(item.subclass ?? 0);

/** Weapon subclasses for the ranged slot (bow, gun, thrown, crossbow, wand): a weapon preference counts within its group. */
const RANGED_WEAPONS = new Set([2, 3, 16, 18, 19]);

/**
 * Whether the player's preference covers the item: its place among the
 * preferred types (0 for the first), false for another type of the same kind
 * (body armor; melee or ranged weapons, each ranked among its own group),
 * undefined when no preference covers it.
 */
export function preferred(item: ItemInfo, p: GearPrefs | undefined): number | false | undefined {
	if (p?.armorPref !== undefined && isBodyArmor(item)) {
		const i = (p.armorPrefs ?? [p.armorPref]).indexOf(item.subclass ?? -1);
		return i >= 0 ? i : false;
	}
	if (p?.weaponPref !== undefined && item.cls === 2 && item.subclass !== undefined) {
		const ranged = RANGED_WEAPONS.has(item.subclass);
		const group = (p.weaponPrefs ?? [p.weaponPref]).filter((t) => RANGED_WEAPONS.has(t) === ranged);
		if (!group.length) return undefined;
		const i = group.indexOf(item.subclass);
		return i >= 0 ? i : false;
	}
	return undefined;
}

/** Another type than the player's strict preference: not suggested at all. */
function excluded(item: ItemInfo, p: GearPrefs | undefined) {
	if (preferred(item, p) !== false) return false;
	return isBodyArmor(item) ? !!p?.armorStrict : !!p?.weaponStrict;
}

/**
 * An item's worth to a spec. `stat`: the stats' part alone (before any
 * armor or weapon type discount); `total`: the
 * item's raw stat points (what `minFit` compares with; `points` scales Attack
 * Power and the like down to plain stat points). `offHand`: as a
 * weapon in the off hand (OFFHAND_DPS instead of DPS). `prefs`: the player's
 * preferred armor and weapon types; other types count less. `off`: body
 * armor of a type they don't want (its subclass): a "maybe" at most.
 */
export function scoreItem(
	item: ItemInfo,
	w: Weights,
	level: number,
	classRules: ClassRules,
	rules: Pick<Rules, "preferBestFrom" | "preferBestFactor" | "preferStep" | "offTypeFactors" | "points">,
	offHand = false,
	prefs?: GearPrefs,
) {
	let stat = 0;
	let total = 0;
	for (const key of Object.keys(item.stats).sort()) {
		const value = item.stats[key];
		stat += (w[key] ?? 0) * value;
		total += Math.abs(value) * (rules.points?.[key] ?? 1);
	}
	let score = stat + (w.ARMOR ?? 0) * (item.armor ?? 0);
	if (item.dps) {
		const dpsKey = RANGED_TYPES.has(item.invType)
			? "RANGED_DPS"
			: offHand || item.invType === "WEAPONOFFHAND"
				? "OFFHAND_DPS"
				: "DPS";
		score += (w[dpsKey] ?? 0) * item.dps;
	}
	const pref = preferred(item, prefs);
	const armor = isBodyArmor(item);
	const sub = item.subclass ?? 0;
	let factor = 1;
	let off: number | undefined;
	if (pref === false) {
		// Not on their list: armor by level (offTypeFactors), weapons a fixed share.
		if (armor) {
			factor = offTypeFactor(rules, level);
			off = sub;
		} else factor = rules.preferBestFactor;
	} else if (pref !== undefined && pref > 0) {
		// Further down their list: a little less, never below another type.
		factor = 1 - (rules.preferStep ?? 0) * pref;
		if (factor < rules.preferBestFactor) factor = rules.preferBestFactor;
	} else if (pref === undefined && armor && sub < bestArmor(classRules, level)) {
		// No list: below the best they can wear. Two or more types below the
		// class's best (cloth on a shaman) as if not on a list; one below
		// (leather on a level 45 shaman) a little less, from preferBestFrom.
		if (topArmor(classRules) - sub >= 2) {
			factor = offTypeFactor(rules, level);
			off = sub;
		} else if (level >= rules.preferBestFrom) factor = rules.preferBestFactor;
	}
	// The score only: whether the stats suit the spec (`stat`, minFit) doesn't depend on the type.
	if (factor !== 1) score *= factor;
	return off !== undefined ? { score, stat, total, off } : { score, stat, total };
}

/**
 * The stats' part (`stat` from scoreItem) as `minFit` sees it: a stat the
 * spec names (`fit`, else `stats`; spell power when spell damage or healing
 * is named) counts as a full stat point however low its weight, so a stat on
 * a player's list never makes an item look unsuited (Spirit last on an
 * Enhancement shaman's list).
 */
export function fitOf(
	item: ItemInfo,
	spec: { w: Weights; stats?: string[]; fit?: string[] },
	rules: Pick<Rules, "points">,
	stat: number,
) {
	const named = spec.fit ?? spec.stats ?? [];
	let fit = stat;
	for (const key of Object.keys(item.stats).sort()) {
		const value = item.stats[key];
		const listed =
			named.includes(key) ||
			(key === "SPELL_POWER" && (named.includes("SPELL_DAMAGE_DONE") || named.includes("SPELL_HEALING_DONE")));
		if (!listed || value <= 0) continue;
		const full = value * (rules.points?.[key] ?? 1);
		const counted = (spec.w[key] ?? 0) * value;
		if (full > counted) fit += full - counted;
	}
	return fit;
}

/** Whether a spec has a use for the item at all (`stat`: fitOf's). */
export function suits(s: { score: number; stat: number; total: number }, rules: Pick<Rules, "minFit">) {
	return s.total > 0 ? s.stat >= rules.minFit * s.total : s.score > 0;
}

/**
 * The level from which a member can use the item (theirs or a few above), or
 * undefined when they can't (or not within `levelsAhead`).
 */
export function usableAt(
	item: ItemInfo,
	m: Pick<UpgradeMember, "classId" | "level" | "worn">,
	rules: Rules,
	itemId?: number,
) {
	const cls = rules.classes[m.classId];
	if (!cls || !SLOTS_BY_INV_TYPE[item.invType]) return undefined;
	if (item.classes && !item.classes.includes(m.classId)) return undefined;
	if (item.unique && itemId !== undefined && m.worn?.includes(itemId)) return undefined;
	let at = item.reqLevel ?? 1;
	if (item.cls === 2) {
		const from = item.subclass !== undefined ? cls.weapons[item.subclass] : undefined;
		if (from === undefined) return undefined;
		at = Math.max(at, from);
		if (item.invType === "WEAPONOFFHAND") {
			if (cls.dualWield === undefined) return undefined;
			at = Math.max(at, cls.dualWield);
		}
	} else if (item.invType !== "CLOAK" && (item.subclass ?? 0) !== 0) {
		const from = cls.armor[item.subclass ?? 0];
		if (from === undefined) return undefined;
		at = Math.max(at, from);
	}
	return at <= m.level + rules.levelsAhead ? Math.max(at, 1) : undefined;
}

/**
 * What the item would replace: its score and which slots. With one of its
 * Unique-Equipped category worn (`limits`), that one has to go: in a slot the
 * item can take, it's what the item replaces; elsewhere, it goes too.
 */
export function baseline(
	item: ItemInfo,
	slots: Record<number, number>,
	th: boolean | undefined,
	offHand: boolean,
	limits?: Record<string, number>,
) {
	const shared = item.limit !== undefined ? limits?.[item.limit] : undefined;
	if (shared === undefined) return ownBaseline(item, slots, th, offHand);
	if (SLOTS_BY_INV_TYPE[item.invType].includes(shared) && item.invType !== "2HWEAPON")
		return { base: slots[shared] ?? 0, against: [shared] };
	const own = ownBaseline(item, slots, th, offHand);
	if (own.against.includes(shared)) return own;
	return { base: own.base + (slots[shared] ?? 0), against: [...own.against, shared] };
}

function ownBaseline(item: ItemInfo, slots: Record<number, number>, th: boolean | undefined, offHand: boolean) {
	const at = (s: number) => slots[s] ?? 0;
	switch (item.invType) {
		case "FINGER":
			return at(11) <= at(12) ? { base: at(11), against: [11] } : { base: at(12), against: [12] };
		case "TRINKET":
			return at(13) <= at(14) ? { base: at(13), against: [13] } : { base: at(14), against: [14] };
		case "2HWEAPON":
			return { base: at(16) + at(17), against: [16, 17] };
		case "WEAPONOFFHAND":
		case "SHIELD":
		case "HOLDABLE":
			// With a two-hander, an off hand means giving it up.
			return th ? { base: at(16), against: [16] } : { base: at(17), against: [17] };
		case "WEAPON":
			return offHand ? { base: at(17), against: [17] } : { base: at(16), against: [16] };
		default: {
			const slot = SLOTS_BY_INV_TYPE[item.invType][0];
			return { base: at(slot), against: [slot] };
		}
	}
}

/** The best gain for one spec, or undefined when it doesn't suit that spec. */
function gainFor(item: ItemInfo, m: UpgradeMember, specKey: string, slots: Record<number, number>, rules: Rules) {
	const spec = rules.specs[specKey];
	const cls = rules.classes[m.classId];
	if (!spec || !cls) return undefined;
	const options = [false];
	// A one-hander can go in the off hand for those who dual wield.
	if (item.invType === "WEAPON" && cls.dualWield !== undefined && cls.dualWield <= m.level && !m.th) options.push(true);
	let best: { gain: number; net: number; against: number[]; off?: number; empty: boolean } | undefined;
	for (const offHand of options) {
		const s = scoreItem(item, spec.w, m.level, cls, rules, offHand, m);
		if (!suits({ ...s, stat: fitOf(item, spec, rules, s.stat) }, rules)) continue;
		const { base, against } = baseline(item, slots, m.th, offHand, m.limits);
		const gain = (s.score - base) / Math.max(base, rules.minBase);
		const empty = against.every((slot) => slots[slot] === undefined);
		if (!best || gain > best.gain) best = { gain, net: s.score - base, against, off: s.off, empty };
	}
	return best;
}

/** Armor with no stats at all (white and grey items): only for an empty slot. */
const plainArmor = (item: ItemInfo) => item.cls === 4 && Object.keys(item.stats).length === 0;

/** Where a second copy can go next to a worn one: rings, trinkets, one-handers. */
const PAIRED = new Set(["FINGER", "TRINKET", "WEAPON"]);

/** A weapon type the class only uses when the player chooses it (ClassRules.unlessChosen). */
function unchosen(item: ItemInfo, m: UpgradeMember, cls: ClassRules | undefined) {
	if (item.cls !== 2 || item.subclass === undefined || !cls?.unlessChosen?.includes(item.subclass)) return false;
	const chosen = m.weaponPrefs ?? (m.weaponPref !== undefined ? [m.weaponPref] : []);
	return !chosen.includes(item.subclass);
}

/**
 * A priority stat's amount on an item: armor for ARMOR, and spell power
 * ("damage and healing") counts toward spell damage and healing.
 */
export function keyValue(item: ItemInfo, stat: string) {
	if (stat === "ARMOR") return item.armor ?? 0;
	const own = item.stats[stat] ?? 0;
	if (stat === "SPELL_DAMAGE_DONE" || stat === "SPELL_HEALING_DONE") return own + (item.stats.SPELL_POWER ?? 0);
	return own;
}

/**
 * The spec's priority stats the item has less of than what it replaces
 * (`against`), in the spec's order, and how much less. Unknown worn items
 * count as none.
 */
export function lostStats(item: ItemInfo, m: UpgradeMember, stats: string[] | undefined, against: number[]) {
	const lost: { stat: string; by: number }[] = [];
	if (!stats) return lost;
	for (const k of stats) {
		let worn = 0;
		for (const slot of against) worn += m.keys?.[slot]?.[k] ?? 0;
		const v = keyValue(item, k);
		if (v < worn) lost.push({ stat: k, by: worn - v });
	}
	return lost;
}

/** Upgrade, possible upgrade ("maybe"), empty slot, or nothing, for one guildmate. */
export function judge(item: ItemInfo, m: UpgradeMember, rules: Rules, itemId?: number): Verdict | undefined {
	if (itemId !== undefined && m.dismissed?.includes(itemId)) return undefined;
	if (itemId !== undefined && !PAIRED.has(item.invType) && m.worn?.includes(itemId)) return undefined;
	const at = usableAt(item, m, rules, itemId);
	if (at === undefined || excluded(item, m) || unchosen(item, m, rules.classes[m.classId])) return undefined;
	const later = at > m.level ? at : undefined;
	const extra = { ...(later ? { at: later } : {}) };
	const main = gainFor(item, m, m.spec, m.slots, rules);
	if (plainArmor(item)) {
		// Whatever they wear there has stats this would lose: only for nothing at all.
		if (!main?.empty || main.net <= 0) return undefined;
		const off = main.off !== undefined ? { off: main.off } : {};
		return { kind: "empty", gain: main.gain, spec: m.spec, against: main.against, ...extra, ...off };
	}
	const minGain = rules.minGain ?? 0;
	if (main && main.gain >= rules.maybe && main.net >= minGain) {
		const kind = main.gain >= rules.upgrade && !later && main.off === undefined ? "upgrade" : "maybe";
		const off = main.off !== undefined ? { off: main.off } : {};
		const lost = lostStats(item, m, rules.specs[m.spec]?.stats, main.against);
		return {
			kind,
			gain: main.gain,
			spec: m.spec,
			against: main.against,
			...extra,
			...off,
			...(lost.length ? { lost } : {}),
		};
	}
	if (m.spec2 && m.slots2) {
		const second = gainFor(item, m, m.spec2, m.slots2, rules);
		if (second && second.gain >= rules.maybe && second.net >= minGain) {
			return {
				kind: "maybe",
				gain: second.gain,
				spec: m.spec2,
				second: true,
				against: second.against,
				...extra,
				...(second.off !== undefined ? { off: second.off } : {}),
			};
		}
	}
	return undefined;
}

/**
 * Who the item would help: upgrades first, then possible upgrades, then by gain, at most `max`.
 * `skip`: names to leave out (the viewer's own characters). `now` in seconds.
 */
export function suggest(
	item: ItemInfo,
	members: UpgradeMember[],
	rules: Rules,
	opts: { now: number; skip?: string[]; itemId?: number; max?: number },
) {
	const out: { member: UpgradeMember; verdict: Verdict }[] = [];
	for (const m of members) {
		if (opts.skip?.includes(m.name)) continue;
		if (opts.now - m.seen > rules.activeDays * 86400) continue;
		const verdict = judge(item, m, rules, opts.itemId);
		if (verdict) out.push({ member: m, verdict });
	}
	out.sort(
		(a, b) =>
			kindRank(a.verdict.kind) - kindRank(b.verdict.kind) ||
			b.verdict.gain - a.verdict.gain ||
			a.member.name.localeCompare(b.member.name),
	);
	return out.slice(0, opts.max ?? 3);
}

// ---- What they wear --------------------------------------------------------------

/** A worn item as the profile has it, with what's known about it. */
export type WornItem = {
	slot: string;
	itemId: number;
	name: string;
	quality: string;
	itemLevel?: number;
	info?: ItemInfo;
};

// Unknown items (no English tooltip, no item data) are estimated from item
// level: roughly the stat points Blizzard budgets per item level for each
// quality and slot, as if all of it suited them (they chose to wear it), and
// a weapon's DPS likewise. Rough on purpose; better than counting the slot as
// empty, which would make anything look like an upgrade.
const QUALITY_BUDGET: Record<string, number> = {
	POOR: 0.05,
	COMMON: 0.15,
	UNCOMMON: 0.45,
	RARE: 0.6,
	EPIC: 0.75,
	LEGENDARY: 0.9,
};
const SLOT_BUDGET: Record<number, number> = {
	1: 1,
	2: 0.6,
	3: 0.75,
	5: 1,
	6: 0.75,
	7: 1,
	8: 0.75,
	9: 0.55,
	10: 0.75,
	11: 0.6,
	12: 0.6,
	13: 0.6,
	14: 0.6,
	15: 0.55,
	16: 0.45,
	17: 0.45,
	18: 0.3,
};

export function estimateScore(slot: number, itemLevel: number | undefined, quality: string, w: Weights) {
	if (!itemLevel) return 0;
	const points = itemLevel * (QUALITY_BUDGET[quality] ?? 0.3) * (SLOT_BUDGET[slot] ?? 0.5);
	// What a point of their two best stats is worth.
	const top = Object.entries(w)
		.filter(([k]) => ["STRENGTH", "AGILITY", "STAMINA", "INTELLECT", "SPIRIT"].includes(k))
		.map(([, v]) => v)
		.sort((a, b) => b - a);
	let score = points * (((top[0] ?? 0) + (top[1] ?? 0)) / 2);
	// About 0.5 DPS per item level for a one-hander at these levels.
	if (slot === 16) score += (w.DPS ?? 0) * itemLevel * 0.5;
	if (slot === 17) score += (w.OFFHAND_DPS ?? 0) * itemLevel * 0.5 * 0.5;
	if (slot === 18) score += (w.RANGED_DPS ?? 0) * itemLevel * 0.5;
	return score;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Scores of what a member wears, per inventory slot, for one spec. */
export function wornScores(
	items: WornItem[],
	level: number,
	classId: number,
	specKey: string,
	rules: Rules,
	prefs?: GearPrefs,
) {
	const spec = rules.specs[specKey];
	const cls = rules.classes[classId];
	const slots: Record<number, number> = {};
	if (!spec || !cls) return slots;
	for (const item of items) {
		const slot = SLOT_NUMBERS[item.slot];
		if (!slot || slot === 4 || slot === 19) continue;
		const score = item.info
			? scoreItem(item.info, spec.w, level, cls, rules, slot === 17 && item.info.cls === 2, prefs).score
			: estimateScore(slot, item.itemLevel, item.quality, spec.w);
		slots[slot] = round1(score);
	}
	return slots;
}

/** The spec's priority stats on what a member wears, per inventory slot (UpgradeMember.keys). */
export function wornKeys(items: WornItem[], stats: string[] | undefined) {
	const keys: Record<number, Record<string, number>> = {};
	if (!stats) return keys;
	for (const item of items) {
		const slot = SLOT_NUMBERS[item.slot];
		if (!slot || slot === 4 || slot === 19 || !item.info) continue;
		const values: Record<string, number> = {};
		for (const k of stats) {
			const v = keyValue(item.info, k);
			if (v !== 0) values[k] = v;
		}
		if (Object.keys(values).length) keys[slot] = values;
	}
	return keys;
}

/** Where the items of a Unique-Equipped category they wear are (UpgradeMember.limits). */
export function wornLimits(items: WornItem[]) {
	const limits: Record<string, number> = {};
	for (const { slot, info } of items) {
		const n = SLOT_NUMBERS[slot];
		if (info?.limit && n) limits[info.limit] = n;
	}
	return limits;
}

/** A guild member's compact profile for upgrade checks, or undefined if nothing's known (no gear read). */
export function upgradeMember(
	c: {
		name: string;
		classId: number;
		level: number;
		seenMs: number;
		/** The main build's trees (buildsOf). */
		talentTrees: Tree[] | undefined;
		equipment: WornItem[] | undefined;
		/** The player's stat priority choice, if any (specsFor). */
		statPriority?: StatChoice;
		/** Their other build (dual spec) and its stat priority choice, if any. */
		offTalentTrees?: Tree[];
		offStatPriority?: StatChoice;
		/** The player's preferred armor and weapon types, if any (gearPrefs). */
		gearPreference?: GearChoice;
		/** Item ids the player removed from their suggestions. */
		dismissed?: number[];
	},
	rules: Rules,
): UpgradeMember | undefined {
	if (!c.equipment) return undefined;
	const specs = specsFor(
		c.classId,
		c.talentTrees,
		c.statPriority,
		rules,
		c.offTalentTrees && { trees: c.offTalentTrees, choice: c.offStatPriority },
	);
	const prefs = gearPrefs(c.classId, c.gearPreference, rules);
	if (!specs) return undefined;
	const main = c.equipment.find((i) => i.slot === "MAIN_HAND");
	const worn = [...new Set(c.equipment.filter((i) => SLOT_NUMBERS[i.slot]).map((i) => i.itemId))];
	const keys = wornKeys(c.equipment, rules.specs[specs.spec]?.stats);
	const limits = wornLimits(c.equipment);
	return {
		name: c.name,
		classId: c.classId,
		level: c.level,
		spec: specs.spec,
		...(specs.spec2 ? { spec2: specs.spec2 } : {}),
		...(specs.spec2 && "offBuild" in specs ? { offSpec: true as const } : {}),
		seen: Math.floor(c.seenMs / 1000),
		...prefs,
		slots: wornScores(c.equipment, c.level, c.classId, specs.spec, rules, prefs),
		...(specs.spec2 ? { slots2: wornScores(c.equipment, c.level, c.classId, specs.spec2, rules, prefs) } : {}),
		...(main?.info?.invType === "2HWEAPON" ? { th: true } : {}),
		...(worn.length ? { worn } : {}),
		...(Object.keys(limits).length ? { limits } : {}),
		...(Object.keys(keys).length ? { keys } : {}),
		...(c.dismissed?.length ? { dismissed: c.dismissed } : {}),
	};
}

// ---- Why (the site's item panel) -------------------------------------------------

const STAT_LABELS: Record<string, string> = {
	STRENGTH: "Strength",
	AGILITY: "Agility",
	STAMINA: "Stamina",
	INTELLECT: "Intellect",
	SPIRIT: "Spirit",
	ATTACK_POWER: "Attack Power",
	SPELL_POWER: "Spell Power",
	SPELL_DAMAGE_DONE: "Spell Damage",
	SPELL_HEALING_DONE: "Spell Healing",
	DEFENSE_SKILL_RATING: "Defense",
	BLOCK_RATING: "Block",
	EXTRA_ARMOR: "Bonus Armor",
	HEALTH_REGEN: "Health per 5",
	MANA_REGENERATION: "Mana per 5",
	CRIT_RATING: "Crit",
	HIT_RATING: "Hit",
	ARMOR: "Armor",
	BONUS_STAT_ARCANE_DAMAGE_DONE: "Arcane Damage",
	BONUS_STAT_FIRE_DAMAGE_DONE: "Fire Damage",
	BONUS_STAT_FROST_DAMAGE_DONE: "Frost Damage",
	BONUS_STAT_NATURE_DAMAGE_DONE: "Nature Damage",
	BONUS_STAT_SHADOW_DAMAGE_DONE: "Shadow Damage",
	BONUS_STAT_HOLY_DAMAGE_DONE: "Holy Damage",
};

const signed = (n: number) => `${n > 0 ? "+" : ""}${Number.isInteger(n) ? n : n.toFixed(1)}`;

/**
 * A short why: "+6 Agility, +4 Stamina over Embossed Leather Gloves" — the
 * stat differences that matter most to the spec (up to three), against what
 * they wear in the compared slots.
 */
export function explain(item: ItemInfo, verdict: Verdict, worn: WornItem[], rules: Rules) {
	const w = rules.specs[verdict.spec]?.w ?? {};
	const replaced = worn.filter((i) => verdict.against.includes(SLOT_NUMBERS[i.slot] ?? 0));
	const diff: Record<string, number> = { ...item.stats, ARMOR: item.armor ?? 0 };
	let dps = item.dps ?? 0;
	let unknown = false;
	for (const old of replaced) {
		if (!old.info) unknown = true;
		for (const [k, v] of Object.entries(old.info?.stats ?? {})) diff[k] = (diff[k] ?? 0) - v;
		diff.ARMOR -= old.info?.armor ?? 0;
		if (old.info?.cls === 2 && old.info.dps) dps -= old.info.dps;
	}
	const worth = ([k, v]: [string, number]) => Math.abs(v * (w[k] ?? 0));
	const sorted = Object.entries(diff)
		.filter(([k, v]) => v !== 0 && (w[k] ?? 0) > 0 && STAT_LABELS[k])
		.sort((a, b) => worth(b) - worth(a));
	// Armor only when it counts for a good part of the difference (every armor piece has some).
	const biggest = sorted[0] ? worth(sorted[0]) : 0;
	const parts = sorted
		.filter((e) => e[0] !== "ARMOR" || worth(e) >= 0.25 * biggest)
		.slice(0, 3)
		.map(([k, v]) => `${signed(v)} ${STAT_LABELS[k]}`);
	const dpsKey = RANGED_TYPES.has(item.invType) ? "RANGED_DPS" : "DPS";
	if (WEAPON_INV_TYPES.has(item.invType) && Math.abs(dps) >= 0.1 && (w[dpsKey] ?? 0) > 0)
		parts.unshift(`${signed(Math.round(dps * 10) / 10)} DPS`);
	const what = parts.join(", ") || "about the same stats";
	const over = replaced.length
		? ` over ${replaced.map((i) => i.name).join(" and ")}${unknown ? " (estimated)" : ""}`
		: " (nothing worn there)";
	// The spec (and "off spec") is the callers' label (crafting.ts specLabel).
	const notes = [
		verdict.off !== undefined ? `${ARMOR_TYPE_NAMES[verdict.off] ?? "armor"} isn't their armor type` : undefined,
	].filter(Boolean);
	return `${what}${over}${notes.length ? `; ${notes.join(", ")}` : ""}`;
}
