import assert from "node:assert/strict";
import { test } from "node:test";
import {
	buyPrice,
	factionHouse,
	HOUSES,
	homesOf,
	housesToMirror,
	money,
	nameMatch,
	neutralHouse,
	parseRuleset,
	pickHouses,
	pickItem,
	priceFromRow,
	rankByName,
	samePrice,
} from "./shared/auctions.ts";

test("every ruleset has an Alliance, a Horde and a Blackwater house, each house in one ruleset", () => {
	assert.equal(HOUSES.length, 12);
	assert.equal(new Set(HOUSES.map((h) => h.id)).size, 12);
	// Checked in game by other Forever tools: Normal Horde 114, Normal Alliance 111, PvP 110/113, Blackwater 116/117.
	assert.equal(factionHouse("Normal", "horde").id, 114);
	assert.equal(factionHouse("Normal", "alliance").id, 111);
	assert.equal(factionHouse("PvP", "alliance").id, 110);
	assert.equal(factionHouse("PvP", "horde").id, 113);
	assert.equal(neutralHouse("PvP").id, 116);
	assert.equal(neutralHouse("Normal").id, 117);
	// The always-empty houses aren't anyone's.
	for (const id of [112, 115, 118]) assert.ok(!HOUSES.some((h) => h.id === id));
});

test("rulesets as the guild API names them", () => {
	assert.equal(parseRuleset("Normal"), "Normal");
	assert.equal(parseRuleset("PvP"), "PvP");
	assert.equal(parseRuleset("Roleplay PvP"), "Roleplay PvP");
	assert.equal(parseRuleset("Roleplay"), "Roleplay");
	assert.equal(parseRuleset("Hardcore"), undefined);
	assert.equal(parseRuleset(undefined), undefined);
});

test("homes: the most common region, ruleset and faction first; incomplete characters skipped", () => {
	const homes = homesOf([
		{ region: "us", ruleset: "Normal", faction: "HORDE" },
		{ region: "us", ruleset: "PvP", faction: "ALLIANCE" },
		{ region: "us", ruleset: "Normal", faction: "HORDE" },
		{ region: "us", faction: "HORDE" },
		{ region: "eu", ruleset: "Normal" },
	]);
	assert.deepEqual(homes, [
		{ region: "us", ruleset: "Normal", faction: "horde" },
		{ region: "us", ruleset: "PvP", faction: "alliance" },
	]);
});

test("pickHouses: the player's own by default, places and rulesets by name", () => {
	const home = { region: "us" as const, ruleset: "Normal" as const, faction: "horde" as const };
	const ids = (x: ReturnType<typeof pickHouses>) => (typeof x === "string" ? x : x.map((h) => h.id));
	assert.deepEqual(ids(pickHouses(undefined, home)), [114, 117]);
	assert.deepEqual(ids(pickHouses("Booty Bay", home)), [117]);
	assert.deepEqual(ids(pickHouses("Orgrimmar", home)), [114]);
	assert.deepEqual(ids(pickHouses("Orgrimmar vs Booty Bay", home)), [114, 117]);
	assert.deepEqual(ids(pickHouses("PvP Alliance", home)), [110]);
	assert.deepEqual(ids(pickHouses("roleplay pvp horde", home)), [124]);
	assert.deepEqual(ids(pickHouses("Roleplay Stormwind", home)), [119]);
	// Another ruleset with no place named: all three of its houses.
	assert.deepEqual(ids(pickHouses("PvP", home)), [110, 113, 116]);
	// Nothing known about the player and no ruleset given: ask.
	assert.equal(typeof pickHouses("Booty Bay", undefined), "string");
	// "if" in a sentence isn't Ironforge.
	assert.deepEqual(ids(pickHouses("what if blackwater", home)), [117]);
});

test("a market row becomes a price; empty or broken rows don't", () => {
	const price = priceFromRow({
		item: { item_id: 2589, name: "Linen Cloth" },
		current: {
			ts: "2026-12-02T17:42:49.319743Z",
			min_unit: 23,
			p10_unit: 26,
			median_unit: 26.4,
			quantity: 6746,
			listings: 98,
		},
		median_change_pct: -13.3,
		stats: { market_value: 25, sold_per_day: 17655.6 },
	});
	assert.equal(price?.itemId, 2589);
	assert.equal(price?.minUnit, 23);
	assert.equal(price?.medianUnit, 26);
	assert.equal(price?.quantity, 6746);
	assert.equal(price?.asOf, Date.parse("2026-12-02T17:42:49.319743Z"));
	assert.equal(priceFromRow({ item: { item_id: 1 }, current: { min_unit: 5, quantity: 0 } }), undefined);
	assert.equal(priceFromRow({ item: { item_id: 1 } }), undefined);
	assert.equal(priceFromRow({ item: { item_id: 1 }, current: { quantity: 3 } }), undefined);
});

test("buy price is the 10th percentile when there is one", () => {
	assert.equal(buyPrice({ minUnit: 10, p10Unit: 26 }), 26);
	assert.equal(buyPrice({ minUnit: 10 }), 10);
});

test("money reads like the game's", () => {
	assert.equal(money(0), "0c");
	assert.equal(money(30), "30c");
	assert.equal(money(209), "2s 9c");
	assert.equal(money(114_000), "11g 40s");
	assert.equal(money(1_234_567), "123g 45s 67c");
	assert.equal(money(1_234_567, true), "123g 45s");
	assert.equal(money(123_456_789), "12,345g 67s 89c");
});

test("houses to copy: each guild's faction house and its Blackwater, and what players looked at", () => {
	const keys = housesToMirror(
		[
			{ region: "us", ruleset: "Normal", faction: "HORDE" },
			{ region: "us", ruleset: "Normal", faction: "Horde" },
			{ region: "eu", ruleset: "PvP" },
			{ region: "us", faction: "ALLIANCE" },
		],
		["us:110"],
	);
	assert.deepEqual([...keys].sort(), ["eu:116", "us:110", "us:114", "us:117"]);
});

test("an unchanged price isn't written again; any change or a row that said none up is", () => {
	const price = priceFromRow({
		item: { item_id: 2589, name: "Linen Cloth", quality: "COMMON" },
		current: { ts: "2026-12-02T19:00:00Z", min_unit: 10, p10_unit: 12, quantity: 400, listings: 30 },
	});
	assert.ok(price);
	const row = { ...price, listed: true, asOf: 0 };
	assert.ok(samePrice(row, price));
	assert.ok(!samePrice({ ...row, quantity: 399 }, price));
	assert.ok(!samePrice({ ...row, listed: false }, price));
	assert.ok(!samePrice({ ...row, name: undefined }, price));
});

test("pickItem: an exact name wins over a lone loose match", () => {
	const bolt = { itemId: 4305, name: "Bolt of Silk Cloth" };
	const silk = { itemId: 4306, name: "Silk Cloth" };
	// Guildie's items only had the bolt; Forever AH's catalog has the cloth itself.
	assert.equal(pickItem("Silk Cloth", [bolt], [bolt, silk]).itemId, 4306);
	assert.equal(pickItem("silk cloth", [silk, bolt], []).itemId, 4306);
	assert.equal(pickItem("Bolt of Silk", [bolt], []).itemId, 4305);
	assert.match(pickItem("silk", [bolt, silk], [bolt, silk]).error ?? "", /several items match/);
	assert.match(pickItem("zzz", [], []).error ?? "", /no item called/);
	assert.deepEqual(pickItem("14047", [], [{ itemId: 14047, name: "Runecloth" }]), {
		text: "14047",
		itemId: 14047,
		name: "Runecloth",
	});
});

test("a name search keeps items with every word, the exact name first", () => {
	const hits = [
		{ name: "White Spider Meat", listings: 717 },
		{ name: "Craftsman's Writ: White Bandit Mask", listings: 55 },
		{ name: "Bandit Boots", listings: 52 },
		{ name: "White Bandit Mask", listings: 12 },
		{ name: "Pattern: White Bandit Mask", listings: 9 },
	];
	const ranked = rankByName("white bandit mask", hits, (a, b) => b.listings - a.listings).map((h) => h.name);
	assert.deepEqual(ranked, ["White Bandit Mask", "Craftsman's Writ: White Bandit Mask", "Pattern: White Bandit Mask"]);
	// The last word may be half typed, and case and punctuation don't matter.
	assert.equal(nameMatch("white band", "White Bandit Mask"), 1);
	assert.equal(nameMatch("craftsman's writ", "Craftsman's Writ: White Bandit Mask"), 1);
	assert.equal(nameMatch("craftsman writ", "Craftsman's Writ: White Bandit Mask"), 1);
	assert.equal(nameMatch("WHITE bandit MASK", "White Bandit Mask"), 0);
	// Nothing has every word: every hit, in order.
	assert.deepEqual(
		rankByName("white bandit gloves", hits.slice(0, 3), (a, b) => b.listings - a.listings).map((h) => h.name),
		["White Spider Meat", "Craftsman's Writ: White Bandit Mask", "Bandit Boots"],
	);
});
