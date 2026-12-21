import assert from "node:assert/strict";
import { test } from "node:test";
import {
	addonText,
	blizzardIdFromGuid,
	curseProjectId,
	lastClaimAt,
	matchRecipes,
	matchTrainer,
	noticeUnclaimed,
	parseCharacter,
	parseTrainers,
	UNCLAIMED_NOTICE_MS,
} from "./addonPayload.ts";

const NOW = 1_794_300_000_000;
const T = NOW / 1000 - 60;

const v1 = {
	guid: "Player-4904-004E2B22",
	name: "Lich",
	level: 22,
	classToken: "PRIEST",
	capturedAt: T,
	talents: [{ id: 134214, rank: 5, name: "Wand Specialization" }],
};

const v2 = {
	...v1,
	level: 23,
	xp: 1200,
	xpMax: 15000,
	raceToken: "NightElf",
	guild: { name: "Unbound", rank: "Member", rankIndex: 5 },
	equipment: {
		capturedAt: T,
		averageItemLevel: 21.47,
		items: [
			{
				slot: 16,
				id: 2520,
				name: "Broadsword of the Eagle",
				quality: 2,
				enchant: 241,
				suffix: 852,
				tooltip: [
					{ left: "Two-Hand", right: "Sword" },
					{ left: "Crusader", color: "#00FF00" },
					{ left: "Item Level 24", color: "#ffd100" },
					{ left: "Sell Price: 1 2 3" },
				],
			},
		],
	},
	professions: {
		capturedAt: T,
		skills: [
			{ name: "Tailoring", rank: 120, max: 150 },
			{ name: "Riding", rank: 75, max: 75 },
			{ name: "Kochkunst", id: 185, rank: 60, max: 75 },
		],
	},
	recipes: [
		{
			profession: "Tailoring",
			capturedAt: T - 30,
			known: [{ name: "Bolt of Linen Cloth", item: 2996 }, { name: "Odd" }],
		},
		{ profession: "Basket Weaving", capturedAt: T, known: [] },
	],
};

test("version 1 still parses", () => {
	const r = parseCharacter(v1, NOW);
	assert.ok(r.ok);
	assert.equal(r.character.capturedAt, T * 1000);
	assert.equal(r.character.level, 22);
	assert.equal(r.character.equipment, undefined);
	assert.deepEqual(r.character.recipes, []);
});

test("when the level was reached (levelAt), optional", () => {
	const r = parseCharacter({ ...v1, levelAt: T - 600 }, NOW);
	assert.ok(r.ok);
	assert.equal(r.character.levelAt, (T - 600) * 1000);
	const none = parseCharacter(v1, NOW);
	assert.ok(none.ok);
	assert.equal(none.character.levelAt, undefined);
	assert.equal(parseCharacter({ ...v1, levelAt: NOW / 1000 + 3600 }, NOW).ok, false);
});

test("gold on hand, optional, whole copper, with when it was read", () => {
	const r = parseCharacter({ ...v1, money: 123456, moneyAt: T - 60 }, NOW);
	assert.ok(r.ok);
	assert.equal(r.character.money, 123456);
	assert.equal(r.character.moneyAt, (T - 60) * 1000);
	// A real 0 counts; an older addon's (no read time, always logout's 0) doesn't.
	const broke = parseCharacter({ ...v1, money: 0, moneyAt: T }, NOW);
	assert.ok(broke.ok);
	assert.equal(broke.character.money, 0);
	const old = parseCharacter({ ...v1, money: 0 }, NOW);
	assert.ok(old.ok);
	assert.equal(old.character.money, undefined);
	const none = parseCharacter(v1, NOW);
	assert.ok(none.ok);
	assert.equal(none.character.money, undefined);
	assert.equal(parseCharacter({ ...v1, money: -1, moneyAt: T }, NOW).ok, false);
	assert.equal(parseCharacter({ ...v1, money: 1.5, moneyAt: T }, NOW).ok, false);
});

test("version 2: gear, professions, recipes", () => {
	const r = parseCharacter(v2, NOW);
	assert.ok(r.ok, !r.ok ? r.error : "");
	const c = r.character;
	assert.deepEqual(c.guild, { name: "Unbound", rank: "Member", rankIndex: 5 });
	assert.equal(c.equipment?.averageItemLevel, 21.47);
	assert.deepEqual(c.equipment?.items[0], {
		slot: "MAIN_HAND",
		itemId: 2520,
		name: "Broadsword of the Eagle",
		quality: "UNCOMMON",
		// From the tooltip's line, which is then dropped (the site shows it itself).
		itemLevel: 24,
		tooltip: [
			{ left: "Two-Hand", right: "Sword" },
			{ left: "Crusader", color: "#00ff00" },
		],
		enchantId: 241,
		suffixId: 852,
	});
	// Riding isn't a profession; a skill line id names Cooking in any language.
	assert.deepEqual(c.professions?.list, [
		{ id: 197, name: "Tailoring", skill: 120, maxSkill: 150, secondary: false },
		{ id: 185, name: "Cooking", skill: 60, maxSkill: 75, secondary: true },
	]);
	assert.equal(c.professions?.dropped, 1);
	assert.deepEqual(c.recipes, [
		{
			professionId: 197,
			profession: "Tailoring",
			capturedAt: (T - 30) * 1000,
			known: [{ name: "Bolt of Linen Cloth", itemId: 2996 }, { name: "Odd" }],
		},
	]);
});

test("professions in a language we can't read fall back to Blizzard's", () => {
	const r = parseCharacter(
		{ ...v2, professions: { capturedAt: T, skills: [{ name: "Schneiderei", rank: 1, max: 75 }] } },
		NOW,
	);
	assert.ok(r.ok);
	assert.equal(r.character.professions, undefined);
	const none = parseCharacter({ ...v2, professions: { capturedAt: T, skills: [] } }, NOW);
	assert.ok(none.ok);
	assert.deepEqual(none.character.professions?.list, [], "no professions at all is a real answer");
});

test("weapon and armor skills (addon 0.7.0)", () => {
	const r = parseCharacter(
		{
			...v2,
			proficiencies: { capturedAt: T, level: 23, skills: ["Staves", "Cloth", "Daggers", "Cloth"], dualWield: false },
		},
		NOW,
	);
	assert.ok(r.ok);
	assert.deepEqual(r.character.proficiencies, {
		capturedAt: T * 1000,
		level: 23,
		skills: ["Cloth", "Daggers", "Staves"],
		dualWield: false,
	});
	const older = parseCharacter(v2, NOW);
	assert.ok(older.ok);
	assert.equal(older.character.proficiencies, undefined, "older addons don't send them");
	const bad = parseCharacter({ ...v2, proficiencies: { capturedAt: T, skills: ["Axes"], dualWield: "yes" } }, NOW);
	assert.ok(!bad.ok);
	assert.match(bad.error, /proficiencies.dualWield/);
});

test("rejects bad shapes, sizes and clocks, naming the field", () => {
	const bad: [unknown, RegExp][] = [
		[{ ...v1, capturedAt: NOW / 1000 + 3600 }, /capturedAt: in the future/],
		[{ ...v1, level: 1.5 }, /level: expected a whole number/],
		[{ ...v1, name: "" }, /name: empty/],
		[{ ...v1, talents: Array.from({ length: 121 }, () => ({ id: 1, rank: 1 })) }, /talents: more than 120/],
		[{ ...v2, equipment: { ...v2.equipment, items: [{ ...v2.equipment.items[0], slot: 20 }] } }, /slot: out of range/],
		[{ ...v2, equipment: { ...v2.equipment, items: [v2.equipment.items[0], v2.equipment.items[0]] } }, /slot: twice/],
		[
			{
				...v2,
				equipment: { ...v2.equipment, items: [{ ...v2.equipment.items[0], tooltip: [{ left: "x".repeat(401) }] }] },
			},
			/left: longer than 400/,
		],
		[
			{
				...v2,
				equipment: { ...v2.equipment, items: [{ ...v2.equipment.items[0], tooltip: [{ left: "a", color: "red" }] }] },
			},
			/color: expected #rrggbb/,
		],
		[
			{
				...v2,
				recipes: [
					{ profession: "Tailoring", capturedAt: T, known: Array.from({ length: 1501 }, () => ({ name: "a" })) },
				],
			},
			/known: more than 1500/,
		],
		[{ ...v2, guild: "Unbound" }, /guild: expected an object/],
		["nope", /character: expected an object/],
	];
	for (const [raw, error] of bad) {
		const r = parseCharacter(raw, NOW);
		assert.equal(r.ok, false, `accepted ${JSON.stringify(raw).slice(0, 80)}`);
		if (!r.ok) assert.match(r.error, error);
	}
});

test("version 3: bags and the last bank read (addon 0.8.0)", () => {
	const r = parseCharacter(
		{
			...v2,
			inventory: {
				bags: {
					capturedAt: T,
					items: [
						{ id: 2589, count: 20 },
						{ id: 2589, count: 5 },
						{ id: 2320, count: 1 },
					],
				},
				bank: { capturedAt: T - 86_400, items: [] },
			},
		},
		NOW,
	);
	assert.ok(r.ok);
	assert.deepEqual(r.character.inventory, {
		bags: {
			capturedAt: T * 1000,
			items: [
				{ id: 2589, count: 25 },
				{ id: 2320, count: 1 },
			],
		},
		bank: { capturedAt: (T - 86_400) * 1000, items: [] },
	});
	const none = parseCharacter({ ...v2, inventory: {} }, NOW);
	assert.ok(none.ok);
	assert.equal(none.character.inventory, undefined, "nothing read: not sent");
	const bags = parseCharacter({ ...v2, inventory: { bags: { capturedAt: T, items: [] } } }, NOW);
	assert.ok(bags.ok);
	assert.equal(bags.character.inventory?.bank, undefined, "bank never opened");
	const bad: [unknown, RegExp][] = [
		[
			{ ...v2, inventory: { bags: { capturedAt: T, items: [{ id: 1, count: 0 }] } } },
			/bags.items\[0\].count: out of range/,
		],
		[{ ...v2, inventory: { bank: { capturedAt: T, items: [{ id: "x", count: 1 }] } } }, /bank.items\[0\].id/],
		[
			{
				...v2,
				inventory: { bags: { capturedAt: T, items: Array.from({ length: 601 }, (_, i) => ({ id: i + 1, count: 1 })) } },
			},
			/bags.items: more than 600/,
		],
		[{ ...v2, inventory: { bags: { capturedAt: NOW / 1000 + 3600, items: [] } } }, /bags.capturedAt: in the future/],
	];
	for (const [raw, error] of bad) {
		const p = parseCharacter(raw, NOW);
		assert.equal(p.ok, false);
		if (!p.ok) assert.match(p.error, error);
	}
});

test("bag items carry the game's name and quality (addon 0.9.0)", () => {
	const r = parseCharacter(
		{
			...v2,
			inventory: {
				bags: {
					capturedAt: T,
					items: [
						{ id: 15488, count: 1, name: "Bloodbone Band", quality: 2 },
						{ id: 2589, count: 3 },
					],
				},
			},
		},
		NOW,
	);
	assert.equal(r.ok, true);
	if (!r.ok) return;
	assert.deepEqual(r.character.inventory?.bags?.items, [
		{ id: 15488, count: 1, name: "Bloodbone Band", quality: 2 },
		{ id: 2589, count: 3 },
	]);
	for (const [item, error] of [
		[{ id: 1, count: 1, name: "|cff1eff00Evil|r" }, /items\[0\].name: not plain text/],
		[{ id: 1, count: 1, name: "" }, /items\[0\].name/],
		[{ id: 1, count: 1, quality: 9 }, /items\[0\].quality: out of range/],
	] as const) {
		const p = parseCharacter({ ...v2, inventory: { bags: { capturedAt: T, items: [item] } } }, NOW);
		assert.equal(p.ok, false);
		if (!p.ok) assert.match(p.error, error);
	}
});

test("null means not sent", () => {
	const r = parseCharacter({ ...v2, xp: null, guild: null, equipment: null }, NOW);
	assert.ok(r.ok);
	assert.equal(r.character.guild, undefined);
	assert.equal(r.character.equipment, undefined);
});

test("recipes match by crafted item, then name; the Blizzard-known duplicate wins", () => {
	const catalog = [
		{ recipeId: 1, name: "Bolt of Linen Cloth", craftedItemId: 2996 },
		{ recipeId: 2, name: "Brown Linen Vest", craftedItemId: 2568 },
		{ recipeId: 3, name: "Enchant Bracer - Minor Health" },
		{ recipeId: 4, name: "Icebane Bracers", craftedItemId: 22671 },
		{ recipeId: 5, name: "Icebane Bracers", craftedItemId: 22671 },
	];
	const known = [
		{ name: "Bolt of Linen Cloth (renamed)", itemId: 2996 },
		{ name: "brown linen vest", itemId: 999 },
		{ name: "Enchant Bracer - Minor Health" },
		{ name: "Icebane Bracers", itemId: 22671 },
		{ name: "Not in the catalog" },
	];
	assert.deepEqual(matchRecipes(known, catalog), { recipeIds: [1, 2, 3, 4], unmatched: 1 });
	assert.deepEqual(matchRecipes(known, catalog, new Set([5])).recipeIds, [1, 2, 3, 5]);
});

test("the quest log (payload 4, addon 0.10.0)", () => {
	const r = parseCharacter(
		{
			...v2,
			quests: {
				capturedAt: T,
				list: [
					{
						id: 166,
						title: "The Defias Brotherhood",
						level: 22,
						tag: "Dungeon",
						zone: "The Deadmines",
						complete: false,
						objectives: [{ text: "Edwin VanCleef's head: 0/1", done: false }],
					},
					{ id: 214, title: "Red Silk Bandanas", level: 17, complete: true, objectives: [] },
					{ id: 214, title: "twice" },
					{ id: 9, level: -1, failed: true },
				],
			},
		},
		NOW,
	);
	assert.ok(r.ok, !r.ok ? r.error : "");
	assert.deepEqual(r.character.quests, {
		capturedAt: T * 1000,
		list: [
			{
				id: 166,
				title: "The Defias Brotherhood",
				level: 22,
				tag: "Dungeon",
				zone: "The Deadmines",
				objectives: [{ text: "Edwin VanCleef's head: 0/1", done: false }],
			},
			{ id: 214, title: "Red Silk Bandanas", level: 17, complete: true },
			{ id: 9, failed: true },
		],
	});
	const older = parseCharacter(v2, NOW);
	assert.ok(older.ok);
	assert.equal(older.character.quests, undefined, "older addons don't send it");
	const empty = parseCharacter({ ...v2, quests: { capturedAt: T, list: [] } }, NOW);
	assert.ok(empty.ok);
	assert.deepEqual(empty.character.quests?.list, [], "an empty quest log is a real answer");
	const colored = parseCharacter(
		{ ...v2, quests: { capturedAt: T, list: [{ id: 1, title: "|cffff0000Red|r" }] } },
		NOW,
	);
	assert.ok(!colored.ok);
	assert.match(colored.error, /quests.list\[0\].title/);
	const tooMany = parseCharacter(
		{ ...v2, quests: { capturedAt: T, list: Array.from({ length: 61 }, (_, i) => ({ id: i + 1 })) } },
		NOW,
	);
	assert.ok(!tooMany.ok);
});

test("payload 7: addons, cleaned rather than refused, deduplicated and sorted by title", () => {
	const parsed = parseCharacter(
		{
			...v2,
			addons: {
				capturedAt: T,
				list: [
					{ name: "Questie", title: "|cff00ff00Questie|r", version: "9.1.0" },
					{ name: "Details", title: "|TInterface\\Icon:16|t Details! Damage Meter", version: "|cffffffffv1.2|r" },
					{ name: "questie", title: "Duplicate" },
					{ name: "Bagnon", title: "Bagnon" },
					{ name: "|r", title: "Nothing left" },
					"not an addon",
				],
			},
		},
		NOW,
	);
	assert.ok(parsed.ok);
	assert.equal(parsed.character.addons?.capturedAt, T * 1000);
	assert.deepEqual(parsed.character.addons?.list, [
		{ name: "Bagnon" },
		{ name: "Details", title: "Details! Damage Meter", version: "v1.2" },
		{ name: "Questie", version: "9.1.0" },
	]);
	assert.equal(addonText("a".repeat(300), 64)?.length, 64);
	const older = parseCharacter(v2, NOW);
	assert.ok(older.ok);
	assert.equal(older.character.addons, undefined, "older addons don't send it");
	const tooMany = parseCharacter(
		{ ...v2, addons: { capturedAt: T, list: Array.from({ length: 201 }, (_, i) => ({ name: `A${i}` })) } },
		NOW,
	);
	assert.ok(!tooMany.ok);
});

test("payload 7 from addon 0.20: descriptions and CurseForge project IDs", () => {
	const parsed = parseCharacter(
		{
			...v2,
			addons: {
				capturedAt: T,
				list: [
					{ name: "DBM-Core", title: "Deadly Boss Mods", notes: "|cffffd200Boss|r timers", curse: "3358" },
					{ name: "Odd", curse: "12a" },
					{ name: "Zero", curse: "0", notes: "   " },
				],
			},
		},
		NOW,
	);
	assert.ok(parsed.ok);
	assert.deepEqual(parsed.character.addons?.list, [
		{ name: "DBM-Core", title: "Deadly Boss Mods", notes: "Boss timers", curseId: 3358 },
		{ name: "Odd" },
		{ name: "Zero" },
	]);
	assert.equal(curseProjectId(" 42 "), 42);
	assert.equal(curseProjectId(-1), undefined);
	assert.equal(curseProjectId("1".repeat(12)), undefined);
});

test("unclaimed characters are named only while claiming could still help", () => {
	const day = 24 * 60 * 60_000;
	// Never claimed: a recent character is named, a long-unplayed one isn't.
	assert.equal(noticeUnclaimed(NOW - day, undefined, NOW), true);
	assert.equal(noticeUnclaimed(NOW - UNCLAIMED_NOTICE_MS - 1, undefined, NOW), false);
	// Played after the last claim: new to the account, so named.
	assert.equal(noticeUnclaimed(NOW - day, NOW - 2 * day, NOW), true);
	// Played before the last claim yet not on it: deleted (or another account).
	assert.equal(noticeUnclaimed(NOW - 3 * day, NOW - 2 * day, NOW), false);
});

test("the Blizzard id is the GUID's trailing hex number", () => {
	assert.equal(blizzardIdFromGuid("Player-4395-0AB12C3D"), 0x0ab12c3d);
	assert.equal(blizzardIdFromGuid("Creature-0-1"), undefined);
});

test("the last claim is the newest claimed row", () => {
	assert.equal(lastClaimAt([]), undefined);
	assert.equal(lastClaimAt([{ claimedAt: 5 }, { claimedAt: 9 }, { claimedAt: 7 }]), 9);
});

test("trainers: checked, known professions only, one read each", () => {
	const at = Math.floor(NOW / 1000) - 60;
	const reads = parseTrainers(
		[
			{
				profession: "Tailoring",
				capturedAt: at,
				build: "1.60.1.70959",
				unavailableShown: true,
				services: [
					{ name: "Bolt of Silk Cloth", item: 4305, skill: 100 },
					{ name: "Journeyman Tailoring", skill: 50 },
					{ name: "Linen Cloak" },
				],
			},
			{ profession: "Tailoring", capturedAt: at, services: [] },
			{ profession: "Schneiderei", capturedAt: at, services: [] },
		],
		NOW,
	);
	assert.equal(reads.length, 1);
	assert.equal(reads[0].professionId, 197);
	assert.equal(reads[0].capturedAt, at * 1000);
	assert.equal(reads[0].build, "1.60.1.70959");
	assert.deepEqual(reads[0].services, [
		{ name: "Bolt of Silk Cloth", itemId: 4305, skill: 100 },
		{ name: "Journeyman Tailoring", skill: 50 },
		{ name: "Linen Cloak", skill: 0 },
	]);
	assert.throws(() => parseTrainers([{ profession: "Tailoring", capturedAt: at, services: [{ skill: 5 }] }], NOW));
	assert.throws(() => parseTrainers([{ profession: "Tailoring", capturedAt: at + 3600, services: [] }], NOW));
});

test("matchTrainer: only certain matches, at least skill 1", () => {
	const catalog = [
		{ recipeId: 2376, name: "Bolt of Silk Cloth", craftedItemId: 4305 },
		{ recipeId: 10, name: "Basic Campfire", craftedItemId: 1 },
		{ recipeId: 11, name: "Basic Campfire", craftedItemId: 1 },
		{ recipeId: 20, name: "Brown Linen Shirt", craftedItemId: 2 },
		{ recipeId: 21, name: "Brown Linen Shirt", craftedItemId: 3 },
		{ recipeId: 30, name: "Linen Cloak", craftedItemId: 4 },
		{ recipeId: 1848, name: "Smelt Tin", craftedItemId: 3576 },
		{ recipeId: 40, name: "Wool Bandage", craftedItemId: 5 },
		{ recipeId: 41, name: "Wool Bandage (old)", craftedItemId: 5 },
	];
	const out = matchTrainer(
		[
			{ name: "Bolt of Silk Cloth", skill: 100 },
			{ name: "Basic Campfire", itemId: 1, skill: 1 }, // two recipes make the same thing: skipped
			{ name: "Brown Linen Shirt", itemId: 3, skill: 10 }, // the item tells them apart
			{ name: "Brown Linen Shirt", skill: 10 }, // no item: can't tell
			{ name: "Linen Cloak", skill: 0 },
			{ name: "Journeyman Tailoring", skill: 50 }, // a rank, not a recipe
			{ name: "Tin Bar", itemId: 3576, skill: 65 }, // smelting: named for the bar, matched by it
			{ name: "Heavy Wool Bandage", itemId: 5, skill: 80 }, // the item fits two recipes: skipped
		],
		catalog,
	);
	assert.deepEqual(out.levels, [
		{ recipeId: 2376, skill: 100 },
		{ recipeId: 21, skill: 10 },
		{ recipeId: 30, skill: 1 },
		{ recipeId: 1848, skill: 65 },
	]);
	assert.equal(out.ambiguous, 3);
	assert.equal(out.unmatched, 1);
});

test("keybinds: cleaned rather than refused, one command per key", () => {
	const parsed = parseCharacter(
		{
			...v2,
			keybinds: {
				capturedAt: T,
				set: 2,
				list: [
					{ key: "W", command: "MOVEFORWARD", label: "Move Forward", category: "Movement Keys" },
					{
						key: "SHIFT-F",
						command: "ACTIONBUTTON2",
						action: { type: "spell", id: 585, name: "Smite", icon: "135924" },
					},
					{ key: "SHIFT-F", command: "ACTIONBUTTON3" },
					{ key: "1", command: "ACTIONBUTTON1", action: { type: "macro", name: "|cffffffffHeal|r", icon: "../x" } },
					{ key: "", command: "JUMP" },
					"not a bind",
				],
			},
		},
		NOW,
	);
	assert.ok(parsed.ok);
	assert.equal(parsed.character.keybinds?.capturedAt, T * 1000);
	assert.equal(parsed.character.keybinds?.set, 2);
	assert.deepEqual(parsed.character.keybinds?.list, [
		{ key: "W", command: "MOVEFORWARD", label: "Move Forward", category: "Movement Keys" },
		{ key: "SHIFT-F", command: "ACTIONBUTTON2", action: { type: "spell", id: 585, name: "Smite", icon: "135924" } },
		{ key: "1", command: "ACTIONBUTTON1", action: { type: "macro", name: "Heal" } },
	]);
	const older = parseCharacter(v2, NOW);
	assert.ok(older.ok);
	assert.equal(older.character.keybinds, undefined, "older addons don't send them");
});
