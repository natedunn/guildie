import assert from "node:assert/strict";
import { test } from "node:test";
import { asNew, newerHint } from "./shared/itemHints.ts";

test("a worn item as new: no enchants, full durability", () => {
	const bow = asNew({
		name: "Crystalstring Hornbow",
		enchantments: [{ display_string: "Enchanted: Scope (+7 Damage)" }],
		durability: { display_string: "Durability 25 / 90" },
	});
	assert.equal(bow.name, "Crystalstring Hornbow");
	assert.equal(bow.enchantments, undefined);
	assert.equal(bow.durability?.display_string, "Durability 90 / 90");
	assert.equal(asNew({ durability: undefined }).durability, undefined);
});

test("worn gear updates items Blizzard doesn't list, only with newer and different lines", () => {
	const row = { name: "Bow", tooltip: [{ left: "+10 Hit" }], _creationTime: 100 };
	const hint = { name: "Bow", tooltip: [{ left: "+11 Hit" }], at: 200 };
	assert.equal(newerHint(row, hint), true);
	assert.equal(newerHint({ ...row, unlisted: true, tooltipAt: 150 }, hint), true);
	assert.equal(newerHint(row, { ...hint, at: 50 }), false, "a logout before we saved it");
	assert.equal(newerHint({ ...row, tooltipAt: 300 }, hint), false, "we have a newer read");
	assert.equal(newerHint({ ...row, unlisted: false }, hint), false, "Blizzard's own answer wins");
	assert.equal(newerHint(row, { ...hint, tooltip: row.tooltip }), false, "nothing changed");
	assert.equal(newerHint(row, { ...hint, name: "Bow of the Eagle" }), false, "a random suffix");
	assert.equal(newerHint(row, { ...hint, at: undefined }), false, "no read time");
	assert.equal(newerHint(row, undefined), false);
});
