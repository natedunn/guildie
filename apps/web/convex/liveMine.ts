import { gathering } from "./shared/gathering.ts";
import { recipeSkill } from "./shared/recipeSkills.ts";
import { GENERATED_WAYLAID, type GeneratedWaylaid } from "./shared/waylaid.generated.ts";
import { VENDOR_REAGENTS } from "./shared/wow.ts";

// What the addon needs to work out the "You" rows on reagent and Waylaid
// tooltips itself, from the game, for the character being played
// (GuildieData.lua `liveMine`, addon 0.27.0; Live.lua). `reagentUseMine` and
// `waylaidMine` are worked out here from the skill and recipes Guildie last
// saw, so they lag a skill-up or a recipe learned this session until the
// next /reload. With this the addon redoes them with the live skill and the
// recipes it has seen, by the same rules (reagentProgress.ts, waylaidUse.ts).
// Kept free of Convex imports so `node --test` can run it (liveMine.test.ts).

export type LiveMember = {
	name: string;
	classId: number;
	professions: { name: string; skill?: number; knownRecipes: number[] }[];
};
export type LiveCatalogRecipe = {
	recipeId: number;
	profession: string;
	name: string;
	craftedItemId?: number;
	reagents: { itemId: number; quantity: number }[];
};

/**
 * A recipe of one of the player's professions. `yellow`/`green`/`grey`: its
 * colors (absent for one the game's data lacks, which only Waylaid uses).
 * `learn`: the skill a trainer was seen asking for it, when one teaches it
 * (counts unlearned from there). `reagents`: item id, quantity, item id, ...
 * (vendor reagents left out).
 */
export type LiveRecipe = {
	id: number;
	name: string;
	item?: number;
	yellow?: number;
	green?: number;
	grey?: number;
	learn?: number;
	reagents: number[];
};
export type LiveWaylaidSource = {
	name: string;
	how: "makes" | "gathers";
	of: number;
	/** Per bundle: the skill it's gathered from, or the recipes that make it. */
	items: { itemId: number; skill?: number; recipes?: number[] }[];
};
export type LiveMine = {
	version: 1;
	/** Per profession one of the player's characters has: the recipes that can still matter. */
	professions: { name: string; recipes: LiveRecipe[] }[];
	/** Each of the player's characters: the recipes Guildie knows they know, by profession. */
	characters: { name: string; classId: number; professions: { name: string; known: number[] }[] }[];
	/** Waylaid items with a source in one of the player's professions, as pairs (the route makes an object). */
	waylaid: [number, LiveWaylaidSource[]][];
};

/**
 * `members`: the player's own characters. `catalog`: every recipe (name,
 * crafted item, reagents). A recipe is listed when it can still give one of
 * them skill-ups (grey only gets further away as skill rises, so a recipe
 * grey for all of them at Guildie's skill stays out), or when it makes
 * something a Waylaid item of theirs takes.
 */
export function liveMine(
	members: LiveMember[],
	catalog: LiveCatalogRecipe[],
	trainerLearn: Map<number, number>,
	list: GeneratedWaylaid[] = GENERATED_WAYLAID,
): LiveMine {
	/** profession -> the lowest skill among the player's characters with it (undefined: one has it unread). */
	const lowest = new Map<string, number | undefined>();
	for (const m of members) {
		for (const p of m.professions) {
			const before = lowest.get(p.name);
			if (!lowest.has(p.name)) lowest.set(p.name, p.skill);
			else if (before !== undefined) lowest.set(p.name, p.skill === undefined ? undefined : Math.min(before, p.skill));
		}
	}
	const byItem = new Map<number, LiveCatalogRecipe[]>();
	for (const r of catalog) {
		if (r.craftedItemId && lowest.has(r.profession))
			byItem.set(r.craftedItemId, [...(byItem.get(r.craftedItemId) ?? []), r]);
	}
	const waylaid: LiveMine["waylaid"] = [];
	const makers = new Set<number>();
	for (const w of list) {
		const groups = new Map<string, LiveWaylaidSource>();
		const group = (name: string, how: "makes" | "gathers") => {
			const key = `${how}:${name}`;
			let g = groups.get(key);
			if (!g) groups.set(key, (g = { name, how, of: 0, items: [] }));
			return g;
		};
		for (const t of w.takes) {
			const byProfession = new Map<string, number[]>();
			for (const r of byItem.get(t.itemId) ?? []) {
				byProfession.set(r.profession, [...(byProfession.get(r.profession) ?? []), r.recipeId]);
				makers.add(r.recipeId);
			}
			for (const [profession, recipes] of byProfession)
				group(profession, "makes").items.push({ itemId: t.itemId, recipes });
			const g = gathering(t.itemId);
			if (g && lowest.has(g.profession))
				group(g.profession, "gathers").items.push({ itemId: t.itemId, skill: g.skill });
		}
		const sources = [...groups.values()];
		for (const s of sources) s.of = new Set(s.items.map((i) => i.itemId)).size;
		if (sources.length) waylaid.push([w.id, sources]);
	}
	const professions = new Map<string, LiveRecipe[]>();
	for (const r of catalog) {
		if (!lowest.has(r.profession)) continue;
		const levels = recipeSkill(r.recipeId);
		const skill = lowest.get(r.profession);
		const useful = levels && (skill === undefined || skill < levels.grey);
		if (!useful && !makers.has(r.recipeId)) continue;
		const reagents = r.reagents.filter((x) => !VENDOR_REAGENTS[x.itemId]).flatMap((x) => [x.itemId, x.quantity]);
		const learn = trainerLearn.get(r.recipeId);
		const recipe: LiveRecipe = {
			id: r.recipeId,
			name: r.name,
			...(r.craftedItemId ? { item: r.craftedItemId } : {}),
			...(levels ? { yellow: levels.yellow, green: levels.green, grey: levels.grey } : {}),
			...(learn !== undefined ? { learn } : {}),
			reagents: useful ? reagents : [],
		};
		professions.set(r.profession, [...(professions.get(r.profession) ?? []), recipe]);
	}
	const listed = new Set([...professions.values()].flatMap((l) => l.map((r) => r.id)));
	return {
		version: 1,
		professions: [...professions].map(([name, recipes]) => ({
			name,
			recipes: recipes.sort((a, b) => a.id - b.id),
		})),
		characters: members.map((m) => ({
			name: m.name,
			classId: m.classId,
			professions: m.professions.map((p) => ({ name: p.name, known: p.knownRecipes.filter((id) => listed.has(id)) })),
		})),
		waylaid,
	};
}
