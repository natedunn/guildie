import assert from "node:assert/strict";
import { test } from "node:test";
import { locate, MAP_NAMES, POSITION_MAPS } from "./shared/worldMap.ts";

test("positions land on their tab's image", () => {
	// The middle of Kalimdor's map is left of Azeroth's middle.
	const kalimdor = locate(1414, 0.5, 0.5);
	assert.equal(kalimdor?.key, "azeroth");
	assert.ok(kalimdor && Math.abs(kalimdor.x - 0.2241) < 0.001 && Math.abs(kalimdor.y - 0.4777) < 0.001);
	// The Eastern Kingdoms are right of it.
	const ek = locate(1415, 0.5, 0.5);
	assert.ok(ek && ek.key === "azeroth" && ek.x > 0.7);
	// Zephras Isle is its own tab, as in game.
	assert.deepEqual(locate(2521, 0.25, 0.75), { key: "zephras-isle", x: 0.25, y: 0.75 });
	// Off the image or an unknown map: nowhere.
	assert.equal(locate(1414, 0.1, 0.5), null);
	assert.equal(locate(1429, 0.5, 0.5), null);
	assert.deepEqual([...POSITION_MAPS].sort(), [1414, 1415, 2521]);
	assert.deepEqual(Object.keys(MAP_NAMES).map(Number).sort(), [...POSITION_MAPS].sort(), "every map has a name");
});
