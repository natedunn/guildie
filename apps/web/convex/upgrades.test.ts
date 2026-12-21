import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { itemInfoFromTooltip, untradeable } from "./shared/itemInfo.ts";
import { CLASS_RULES } from "./shared/proficiencies.ts";
import {
	buildsOf,
	explain,
	judge,
	type Rules,
	scoreItem,
	specsFor,
	specsOf,
	suggest,
	upgradeMember,
	upgradeRules,
	usableAt,
} from "./shared/upgrades.ts";
import { SPECS } from "./shared/weights.ts";

// The shared cases: the addon's Lua port runs the same file
// (apps/addon/tests/upgrades_test.lua).
const vectors = JSON.parse(readFileSync(new URL("../../addon/tests/upgrade_vectors.json", import.meta.url), "utf8"));
const rules = vectors.rules as Rules;

const close = (actual: number, expected: number, what: string) =>
	assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} vs ${expected}`);

test("shared vectors: judge", () => {
	for (const c of vectors.judge) {
		const v = judge(vectors.items[c.item], vectors.members[c.member], rules, c.itemId);
		if (c.expect === null) {
			assert.equal(v, undefined, c.name);
			continue;
		}
		assert.ok(v, c.name);
		assert.equal(v.kind, c.expect.kind, c.name);
		close(v.gain, c.expect.gain, c.name);
		assert.equal(v.spec, c.expect.spec, c.name);
		assert.equal(v.at ?? null, c.expect.at, c.name);
		assert.equal(v.second ?? false, c.expect.second, c.name);
		assert.deepEqual(v.against, c.expect.against, c.name);
		assert.equal(v.off ?? null, c.expect.off, c.name);
		const lost = (v.lost ?? []).map((l) => `${l.stat}:${l.by}`).join(",");
		assert.equal(lost, c.expect.lost, `${c.name} lost`);
	}
});

test("shared vectors: scores, usable levels, suggestions", () => {
	for (const c of vectors.scores) {
		const s = scoreItem(
			vectors.items[c.item],
			rules.specs[c.spec].w,
			c.level,
			rules.classes[c.classId],
			rules,
			c.offHand,
		);
		close(s.score, c.expect.score, `${c.item} score`);
		close(s.stat, c.expect.stat, `${c.item} stat`);
		assert.equal(s.total, c.expect.total, `${c.item} total`);
		assert.equal(s.off, c.expect.off, `${c.item} off`);
	}
	for (const c of vectors.usable) {
		assert.equal(
			usableAt(vectors.items[c.item], vectors.members[c.member], rules) ?? null,
			c.expect,
			`${c.item} for ${c.member}`,
		);
	}
	for (const c of vectors.suggest) {
		const picks = suggest(
			vectors.items[c.item],
			(vectors.suggestMembers as string[]).map((n) => vectors.members[n]),
			rules,
			{
				now: c.now,
				skip: c.skip,
				max: c.max,
			},
		);
		assert.deepEqual(
			picks.map((p) => `${p.member.name}:${p.verdict.kind}`),
			c.expect,
			c.name,
		);
	}
});

test("weights table: every class has three trees and rules", () => {
	for (const classId of [1, 2, 3, 4, 5, 7, 8, 9, 11]) assert.ok(CLASS_RULES[classId], `class ${classId}`);
	for (const [token, trees] of Object.entries(SPECS)) {
		assert.equal(trees.length, 3, token);
		for (const t of trees)
			for (const [k, v] of Object.entries(t.w)) assert.ok(v >= 0 && v <= 10, `${token} ${t.name} ${k}`);
	}
	const real = upgradeRules();
	assert.equal(Object.keys(real.specs).length, 27);
	assert.equal(real.specs["DRUID:1"].name, "Feral");
});

test("item info from Blizzard's tooltip lines", () => {
	const staff = itemInfoFromTooltip([
		{ left: "Binds when equipped" },
		{ left: "Two-Hand", right: "Staff" },
		{ left: "65 - 99 Damage", right: "Speed 3.20" },
		{ left: "(25.6 damage per second)" },
		{ left: "+6 Stamina" },
		{ left: "+15 Spirit", color: "#00ff00" } as { left: string },
		{ left: "Durability 96 / 100" },
		{ left: "Requires Level 26" },
	]);
	assert.deepEqual(staff, {
		invType: "2HWEAPON",
		cls: 2,
		subclass: 10,
		stats: { STAMINA: 6, SPIRIT: 15 },
		dps: 25.6,
		reqLevel: 26,
	});

	const ring = itemInfoFromTooltip([
		{ left: "Binds when picked up" },
		{ left: "Unique-Equipped" },
		{ left: "Finger" },
		{ left: "+4 Intellect" },
		{ left: "-2 Spirit" },
	]);
	assert.deepEqual(ring, { invType: "FINGER", cls: 4, subclass: 0, stats: { INTELLECT: 4, SPIRIT: -2 }, unique: true });

	const head = itemInfoFromTooltip([
		{ left: "Head", right: "Cloth" },
		{ left: "43 Armor" },
		{ left: "Equip: Increases damage and healing done by magical spells and effects by up to 8." },
		{ left: "Classes: Priest, Mage" },
	]);
	assert.deepEqual(head, {
		invType: "HEAD",
		cls: 4,
		subclass: 1,
		stats: { SPELL_POWER: 8 },
		armor: 43,
		classes: [5, 8],
	});

	assert.equal(
		itemInfoFromTooltip([{ left: "Kopf", right: "Stoff" }, { left: "+5 Ausdauer" }]),
		undefined,
		"not English: unknown",
	);
	assert.equal(itemInfoFromTooltip([{ left: "Ammo", right: "Arrow" }]), undefined, "ammo isn't compared");
	assert.equal(itemInfoFromTooltip([{ left: "Off Hand", right: "Shield" }])?.invType, "SHIELD");
	assert.equal(itemInfoFromTooltip([{ left: "Ranged", right: "Bow" }])?.invType, "RANGED");
	assert.equal(itemInfoFromTooltip([{ left: "One-Hand", right: "Axe" }])?.subclass, 0);
	assert.equal(itemInfoFromTooltip([{ left: "Two-Hand", right: "Axe" }])?.subclass, 1);
});

test("specs: most points, a second tree with 10+, the class default below 10", () => {
	const tree = (name: string, points: number) => ({ name, points, talents: [] });
	assert.deepEqual(specsOf(11, [tree("Feral Combat", 15), tree("Restoration", 5)]), {
		spec: "DRUID:1",
		spec2: undefined,
		talented: true,
	});
	assert.deepEqual(specsOf(11, [tree("Restoration", 12), tree("Balance", 10)]), {
		spec: "DRUID:2",
		spec2: "DRUID:0",
		talented: true,
	});
	assert.deepEqual(specsOf(5, [tree("Shadow Magic", 7), tree("Discipline", 2)]), {
		spec: "PRIEST:2",
		spec2: undefined,
		talented: false,
	});
	assert.deepEqual(
		specsOf(5, [tree("Discipline", 9)]),
		{ spec: "PRIEST:2", spec2: undefined, talented: false },
		"under 10: class default (Shadow)",
	);
	assert.deepEqual(
		specsOf(1, [tree("Arms", 10), tree("Protection", 10)]),
		{ spec: "WARRIOR:0", spec2: "WARRIOR:2", talented: true },
		"tie: the default wins",
	);
	assert.deepEqual(specsOf(1, undefined), { spec: "WARRIOR:0", spec2: undefined, talented: false });
	// Talent ids place a tree whatever its name.
	assert.equal(specsOf(11, [{ name: "Whatever", points: 12, talents: [{ id: 134399 }] }])?.spec, "DRUID:1");
});

test("dual spec: main build (the player's, else group 1), the other filled one as off", () => {
	const tree = (name: string, points: number) => ({ name, points, talents: [] });
	const holy = { group: 1, active: false, trees: [tree("Holy", 31)] };
	const shadow = { group: 2, active: true, trees: [tree("Shadow Magic", 31)] };
	const empty = { group: 2, active: false, trees: [] };
	assert.deepEqual(buildsOf([holy, shadow], undefined), { main: holy, off: shadow }, "group 1, not the active one");
	assert.deepEqual(buildsOf([holy, shadow], 2), { main: shadow, off: holy });
	assert.deepEqual(buildsOf([holy, empty], 2), { main: holy }, "an empty build isn't a spec");
	assert.deepEqual(buildsOf([{ ...holy, trees: [] }], undefined), { main: { ...holy, trees: [] } });
	assert.deepEqual(buildsOf(undefined, 1), {});
});

test("dual spec: the off build's spec is the second spec, with its own choice", () => {
	const r = upgradeRules();
	const tree = (name: string, points: number) => ({ name, points, talents: [] });
	const holy = [tree("Holy", 31), tree("Discipline", 20)];
	const shadow = [tree("Shadow Magic", 31), tree("Discipline", 20)];
	// Without an off build: Discipline (20) is the second spec, as before.
	assert.deepEqual(specsFor(5, holy, undefined, r), { spec: "PRIEST:1", spec2: "PRIEST:0", talented: true });
	// With one: Shadow instead.
	assert.deepEqual(specsFor(5, holy, undefined, r, { trees: shadow }), {
		spec: "PRIEST:1",
		spec2: "PRIEST:2",
		offBuild: true,
	});
	// Without one, a second tree of the build is the second spec but not an off spec.
	assert.ok(!("offBuild" in (specsFor(5, holy, undefined, r) ?? {})));
	// The off spec's own stats make a custom spec of its tree.
	const own = specsFor(5, holy, undefined, r, {
		trees: shadow,
		choice: { stats: ["SPELL_DAMAGE_DONE", "HIT_RATING", "INTELLECT"] },
	});
	assert.equal(own?.spec2, "PRIEST:2:SPELL_DAMAGE_DONE,HIT_RATING,INTELLECT");
	assert.ok(r.specs[own?.spec2 ?? ""], "added to the rules for the addon");
	// Two builds of the same tree: one spec.
	assert.deepEqual(specsFor(5, holy, undefined, r, { trees: holy }), { spec: "PRIEST:1", spec2: undefined });
	// The same tree with the player's own stats for the main spec: still one spec, theirs.
	const mine = { stats: ["SPELL_HEALING_DONE", "SPIRIT", "INTELLECT"] };
	assert.equal(specsFor(5, holy, mine, r, { trees: holy })?.spec2, undefined);
	// An off build without the points (a low level second spec): none.
	assert.deepEqual(specsFor(5, holy, undefined, r, { trees: [tree("Shadow Magic", 5)] }), {
		spec: "PRIEST:1",
		spec2: "PRIEST:0",
		talented: true,
	});
});

test("real weights: plausible picks", () => {
	const r = upgradeRules();
	const worn = (slot: string, lines: { left: string; right?: string }[], name = "Old") => ({
		slot,
		itemId: 1,
		name,
		quality: "UNCOMMON",
		itemLevel: 20,
		info: itemInfoFromTooltip(lines),
	});
	const member = (
		name: string,
		classId: number,
		level: number,
		trees: { name: string; points: number }[],
		equipment: ReturnType<typeof worn>[],
	) =>
		upgradeMember(
			{ name, classId, level, seenMs: 0, talentTrees: trees.map((t) => ({ ...t, talents: [] })), equipment },
			r,
		)!;
	const gloves = [
		worn(
			"HANDS",
			[{ left: "Hands", right: "Leather" }, { left: "40 Armor" }, { left: "+2 Agility" }],
			"Embossed Leather Gloves",
		),
	];
	const feral = member("Brisket", 11, 24, [{ name: "Feral Combat", points: 15 }], gloves);
	const rogue = member("Tir", 4, 24, [{ name: "Combat", points: 15 }], gloves);
	const mage = member(
		"Frosty",
		8,
		24,
		[{ name: "Frost", points: 15 }],
		[worn("HANDS", [{ left: "Hands", right: "Cloth" }, { left: "10 Armor" }])],
	);
	const warrior = member("Thalon", 1, 24, [{ name: "Fury", points: 15 }], gloves);
	const agiGloves = itemInfoFromTooltip([
		{ left: "Hands", right: "Leather" },
		{ left: "55 Armor" },
		{ left: "+6 Agility" },
		{ left: "+4 Stamina" },
	])!;
	const picks = suggest(agiGloves, [feral, rogue, mage, warrior], r, { now: 0 });
	// Biggest gain first; leather on a warrior who wears mail is a maybe at most.
	assert.deepEqual(
		picks.map((p) => `${p.member.name}:${p.verdict.kind}`),
		["Tir:upgrade", "Brisket:upgrade", "Thalon:maybe"],
	);
	assert.equal(picks[2].verdict.off, 2, "leather");
	const brisket = picks.find((p) => p.member.name === "Brisket")!;
	assert.equal(
		explain(agiGloves, brisket.verdict, [gloves[0]], r),
		"+4 Agility, +4 Stamina, +15 Armor over Embossed Leather Gloves", // Feral values armor
	);

	const intHead = itemInfoFromTooltip([
		{ left: "Head", right: "Cloth" },
		{ left: "30 Armor" },
		{ left: "+7 Intellect" },
		{ left: "+3 Spirit" },
	])!;
	const v = judge(intHead, mage, r);
	assert.equal(v?.kind, "upgrade", "empty head slot");
	assert.equal(judge(intHead, rogue, r), undefined, "intellect doesn't suit a rogue");
	assert.match(explain(intHead, v!, [], r), /^\+7 Intellect, \+3 Spirit \(nothing worn there\)$/);
	// Armor when it's a good part of why.
	const mail = itemInfoFromTooltip([{ left: "Hands", right: "Mail" }, { left: "140 Armor" }, { left: "+2 Agility" }])!;
	const why = explain(mail, { kind: "upgrade", gain: 1, spec: warrior.spec, against: [10] }, [gloves[0]], r);
	assert.equal(why, "+100 Armor over Embossed Leather Gloves");
});

test("real weights: a stat on the player's own list never counts against an item", () => {
	const r = upgradeRules();
	// An Enhancement shaman's own list, Spirit last at a tenth; leather then mail.
	const shaman = upgradeMember(
		{
			name: "Todd",
			classId: 7,
			level: 27,
			seenMs: 0,
			talentTrees: [{ name: "Enhancement", points: 18, talents: [] }],
			statPriority: {
				stats: ["STRENGTH", "ATTACK_POWER", "INTELLECT", "AGILITY", "CRIT_RATING", "STAMINA", "SPIRIT"],
				tiers: [1, 1, 0.5, 0.25, 0.25, 0.1, 0.1],
			},
			gearPreference: { armor: { types: [2, 3], strict: false } },
			equipment: [
				{
					slot: "WRIST",
					itemId: 1,
					name: "Featherbead Bracers",
					quality: "UNCOMMON",
					itemLevel: 18,
					info: itemInfoFromTooltip([
						{ left: "Wrist", right: "Cloth" },
						{ left: "14 Armor" },
						{ left: "+3 Intellect" },
					]),
				},
			],
		},
		r,
	)!;
	const dokebi = itemInfoFromTooltip([
		{ left: "Wrist", right: "Leather" },
		{ left: "39 Armor" },
		{ left: "+3 Intellect" },
		{ left: "+4 Spirit" },
	])!;
	assert.equal(judge(dokebi, shaman, r)?.kind, "upgrade", "more of everything, in their first armor type");
	// The same shaman without a list: Spirit isn't Enhancement's, the bracers don't suit.
	const plain = { ...shaman, spec: "SHAMAN:1" };
	assert.equal(judge(dokebi, plain, r), undefined);
});

test("real weights: white and grey armor, armor types, a hunter's thrown weapons", () => {
	const r = upgradeRules();
	const item = (lines: { left: string; right?: string }[]) => itemInfoFromTooltip(lines)!;
	const worn = (slot: string, itemId: number, lines: { left: string; right?: string }[]) => ({
		slot,
		itemId,
		name: `Worn ${itemId}`,
		quality: "UNCOMMON",
		info: itemInfoFromTooltip(lines),
	});
	const member = (
		classId: number,
		level: number,
		tree: string,
		equipment: ReturnType<typeof worn>[],
		gearPreference?: Parameters<typeof upgradeMember>[0]["gearPreference"],
	) =>
		upgradeMember(
			{
				name: "X",
				classId,
				level,
				seenMs: 0,
				talentTrees: [{ name: tree, points: 15, talents: [] }],
				equipment,
				gearPreference,
			},
			r,
		)!;

	// Canvas Shoulderpads (grey, 23 armor): only for an empty slot, and labeled so.
	const canvas = item([{ left: "Shoulder", right: "Cloth" }, { left: "23 Armor" }]);
	const bareHunter = member(3, 16, "Beast Mastery", []);
	assert.equal(judge(canvas, bareHunter, r)?.kind, "empty");
	const shoulders = worn("SHOULDER", 7, [
		{ left: "Shoulder", right: "Leather" },
		{ left: "40 Armor" },
		{ left: "+1 Agility" },
	]);
	assert.equal(judge(canvas, member(3, 16, "Beast Mastery", [shoulders]), r), undefined, "over anything worn: no");

	// Barbaric Cloth Gloves on a level 16 Arms warrior: cloth is three types below plate.
	const barbaric = item([
		{ left: "Hands", right: "Cloth" },
		{ left: "17 Armor" },
		{ left: "+1 Strength" },
		{ left: "+1 Stamina" },
		{ left: "+2 Spirit" },
	]);
	const v = judge(barbaric, member(1, 16, "Arms", []), r);
	assert.equal(v?.kind, "maybe");
	assert.equal(v?.off, 1);

	// Todd: Enhancement at 26, leather then mail (loose). Caster cloth no longer passes as an upgrade.
	const todd = member(
		7,
		26,
		"Enhancement",
		[
			worn("SHOULDER", 10657, [
				{ left: "Shoulder", right: "Cloth" },
				{ left: "30 Armor" },
				{ left: "+4 Intellect" },
				{ left: "+2 Stamina" },
			]),
			worn("HEAD", 279391, [{ left: "Head", right: "Cloth" }, { left: "28 Armor" }]),
		],
		{ armor: { types: [2, 3], strict: false } },
	);
	const invokers = item([
		{ left: "Shoulder", right: "Cloth" },
		{ left: "33 Armor" },
		{ left: "+5 Intellect" },
		{ left: "Equip: Increases damage and healing done by magical spells and effects by up to 7." },
	]);
	assert.notEqual(judge(invokers, todd, r)?.kind, "upgrade");
	// His own white headband isn't suggested back to him.
	assert.equal(judge(item([{ left: "Head", right: "Cloth" }, { left: "28 Armor" }]), todd, r, 279391), undefined);
	// A leather helm with his stats: an upgrade.
	const helm = item([
		{ left: "Head", right: "Leather" },
		{ left: "70 Armor" },
		{ left: "+8 Strength" },
		{ left: "+10 Stamina" },
	]);
	assert.equal(judge(helm, todd, r)?.kind, "upgrade");

	// Keller's Girdle (cloth, +8 Int) over Scouting Belt of the Owl (leather,
	// +3 Int +3 Spi) for Todd with his own Int-heavy priority: worth wearing,
	// so a possible upgrade (cloth), not hidden by the off-type factor.
	const owlBelt = worn("WAIST", 9, [
		{ left: "Waist", right: "Leather" },
		{ left: "45 Armor" },
		{ left: "+3 Intellect" },
		{ left: "+3 Spirit" },
	]);
	const intTodd = upgradeMember(
		{
			name: "Todd",
			classId: 7,
			level: 26,
			seenMs: 0,
			talentTrees: [{ name: "Enhancement", points: 17, talents: [] }],
			equipment: [owlBelt],
			gearPreference: { armor: { types: [2, 3], strict: false } },
			statPriority: {
				stats: ["STRENGTH", "ATTACK_POWER", "INTELLECT", "AGILITY", "CRIT_RATING", "STAMINA", "SPIRIT"],
				tiers: [1, 1, 0.5, 0.25, 0.25, 0.1, 0.1],
			},
		},
		r,
	)!;
	const keller = item([
		{ left: "Waist", right: "Cloth" },
		{ left: "23 Armor" },
		{ left: "+3 Stamina" },
		{ left: "+8 Intellect" },
	]);
	const kv = judge(keller, intTodd, r);
	assert.equal(kv?.kind, "maybe");
	assert.equal(kv?.off, 1);

	// Hunters: thrown weapons only when they choose them.
	const knife = item([{ left: "Thrown", right: "Thrown" }, { left: "(6.3 damage per second)" }]);
	const hunter = member(3, 16, "Beast Mastery", []);
	assert.equal(judge(knife, hunter, r), undefined);
	const thrower = member(3, 16, "Beast Mastery", [], { weapon: { types: [2, 16], strict: false } });
	assert.ok(judge(knife, thrower, r), "listed: judged like any ranged weapon");
	// Warriors pull with them.
	assert.equal(judge(knife, member(1, 16, "Arms", []), r)?.kind, "upgrade");
});

test("Unique-Equipped categories: read from the tooltip, and where one is worn", () => {
	const ring = (line: string) => itemInfoFromTooltip([{ left: line }, { left: "Finger" }, { left: "+10 Stamina" }]);
	const don = ring("Unique-Equipped: Band of Don (1)");
	assert.equal(don?.limit, "Band of Don");
	assert.equal(don?.unique, true);
	const pair = ring("Unique-Equipped: Pair (2)");
	assert.equal(pair?.limit, undefined, "two may be worn: no limit");
	assert.equal(pair?.unique, undefined);
	const m = upgradeMember(
		{
			name: "Don",
			classId: 5,
			level: 60,
			seenMs: 0,
			talentTrees: [],
			equipment: [
				{ slot: "FINGER_1", itemId: 1, name: "Plain", quality: "RARE", info: ring("Unique") },
				{ slot: "FINGER_2", itemId: 19325, name: "Don Julio's Band", quality: "EPIC", info: don },
			],
		},
		upgradeRules(),
	)!;
	assert.deepEqual(m.limits, { "Band of Don": 12 });
});

test("worn gear: two-hander flag, unique ids, estimates for unknown items", () => {
	const r = upgradeRules();
	const m = upgradeMember(
		{
			name: "Lich",
			classId: 5,
			level: 35,
			seenMs: 1_794_000_000_500,
			talentTrees: [{ name: "Discipline", points: 18, talents: [] }],
			equipment: [
				{
					slot: "MAIN_HAND",
					itemId: 10,
					name: "Staff",
					quality: "UNCOMMON",
					info: itemInfoFromTooltip([{ left: "Two-Hand", right: "Staff" }, { left: "+10 Intellect" }]),
				},
				{ slot: "FINGER_1", itemId: 11, name: "Ring", quality: "RARE", itemLevel: 30 },
				{ slot: "SHIRT", itemId: 12, name: "Shirt", quality: "COMMON" },
			],
		},
		r,
	)!;
	assert.equal(m.seen, 1_794_000_000);
	assert.equal(m.th, true);
	assert.deepEqual(m.worn, [10, 11, 12], "everything worn: never suggested again");
	assert.equal(m.slots[16], 10);
	assert.ok(m.slots[11] > 0, "unknown ring estimated from item level");
	assert.equal(m.slots[4], undefined, "shirts don't count");
	assert.equal(
		upgradeMember({ name: "X", classId: 5, level: 9, seenMs: 0, talentTrees: [], equipment: undefined }, r),
		undefined,
		"nothing known",
	);
});

test("untradeable: Binds when picked up, Soulbound, Quest Item; not Binds when equipped or used", () => {
	assert.equal(
		untradeable([{ left: "Binds when picked up" }, { left: "Head", right: "Cloth" }]),
		"Binds when picked up",
	);
	assert.equal(untradeable([{ left: "Soulbound" }]), "Soulbound");
	assert.equal(untradeable([{ left: "Quest Item" }]), "Quest Item");
	assert.equal(untradeable([{ left: "Binds when equipped" }, { left: "Hands" }]), undefined);
	assert.equal(untradeable([{ left: "Binds when used" }]), undefined);
	assert.equal(untradeable(undefined), undefined);
});
