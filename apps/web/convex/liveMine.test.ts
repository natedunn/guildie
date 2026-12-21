import assert from "node:assert/strict";
import { test } from "node:test";
import { type LiveCatalogRecipe, type LiveMember, liveMine } from "./liveMine.ts";
import type { GeneratedWaylaid } from "./shared/waylaid.generated.ts";

// Real recipe ids, so their levels come from the game's data (recipeSkills.generated.ts):
// Bolt of Linen Cloth 2359 (yellow 25, grey 50), Brown Linen Vest 2361 (45, 70),
// Bolt of Silk Cloth 2376 (110, 120).
const LINEN = 2589;
const SILK = 4306;
const THREAD = 2320; // Coarse Thread: vendor-sold, left out
const catalog: LiveCatalogRecipe[] = [
	{
		recipeId: 2359,
		profession: "Tailoring",
		name: "Bolt of Linen Cloth",
		craftedItemId: 2996,
		reagents: [{ itemId: LINEN, quantity: 2 }],
	},
	{
		recipeId: 2361,
		profession: "Tailoring",
		name: "Brown Linen Vest",
		craftedItemId: 2568,
		reagents: [
			{ itemId: 2996, quantity: 1 },
			{ itemId: THREAD, quantity: 1 },
		],
	},
	{
		recipeId: 2376,
		profession: "Tailoring",
		name: "Bolt of Silk Cloth",
		craftedItemId: 4305,
		reagents: [{ itemId: SILK, quantity: 4 }],
	},
	{ recipeId: 9999, profession: "Alchemy", name: "Not theirs", reagents: [{ itemId: 1, quantity: 1 }] },
];
const lich: LiveMember = {
	name: "Lich",
	classId: 5,
	professions: [
		{ name: "Tailoring", skill: 60, knownRecipes: [2359, 2361] },
		{ name: "Herbalism", skill: 100, knownRecipes: [] },
	],
};
const crate: GeneratedWaylaid = {
	id: 1,
	name: "Waylaid Crate: test",
	kind: "crate",
	level: 10,
	takes: [
		{ itemId: 3356, name: "Kingsblood", count: 10 },
		{ itemId: 2996, name: "Bolt of Linen Cloth", count: 10 },
	],
};

test("recipes that can still give skill-ups, with levels, trainer skill and non-vendor reagents", () => {
	const out = liveMine([lich], catalog, new Map([[2376, 100]]), [crate]);
	const tailoring = out.professions.find((p) => p.name === "Tailoring");
	assert.ok(tailoring);
	// Bolt of Linen is grey at 60 for everyone, but makes what the crate takes: listed without reagents.
	assert.deepEqual(tailoring.recipes, [
		{ id: 2359, name: "Bolt of Linen Cloth", item: 2996, yellow: 25, green: 37, grey: 50, reagents: [] },
		{ id: 2361, name: "Brown Linen Vest", item: 2568, yellow: 45, green: 57, grey: 70, reagents: [2996, 1] },
		{
			id: 2376,
			name: "Bolt of Silk Cloth",
			item: 4305,
			yellow: 110,
			green: 115,
			grey: 120,
			learn: 100,
			reagents: [SILK, 4],
		},
	]);
	assert.equal(
		out.professions.some((p) => p.name === "Alchemy"),
		false,
		"only their professions",
	);
	assert.deepEqual(out.characters, [
		{
			name: "Lich",
			classId: 5,
			professions: [
				{ name: "Tailoring", known: [2359, 2361] },
				{ name: "Herbalism", known: [] },
			],
		},
	]);
});

test("a recipe grey for every character stays out; the lowest skill decides", () => {
	const high: LiveMember = {
		name: "Ivar",
		classId: 1,
		professions: [{ name: "Tailoring", skill: 75, knownRecipes: [2361] }],
	};
	assert.equal(
		liveMine([high], catalog, new Map(), []).professions[0].recipes.some((r) => r.id === 2361),
		false,
	);
	assert.equal(
		liveMine([high, lich], catalog, new Map(), []).professions[0].recipes.some((r) => r.id === 2361),
		true,
	);
	assert.deepEqual(
		liveMine([high], catalog, new Map(), []).characters[0].professions[0].known,
		[],
		"known lists only what's listed",
	);
});

test("Waylaid: who gathers at what skill, which recipes make it", () => {
	const out = liveMine([lich], catalog, new Map(), [crate]);
	assert.deepEqual(out.waylaid, [
		[
			1,
			[
				{ name: "Herbalism", how: "gathers", of: 1, items: [{ itemId: 3356, skill: 125 }] },
				{ name: "Tailoring", how: "makes", of: 1, items: [{ itemId: 2996, recipes: [2359] }] },
			],
		],
	]);
});
