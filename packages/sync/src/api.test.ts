import assert from "node:assert/strict";
import { test } from "node:test";
import { toLocation } from "./api.ts";

test("a live record becomes a location with only what the map needs", () => {
	const live = {
		guid: "Player-5826-0A1B2C3D",
		health: 120,
		zone: "Elwynn Forest",
		subzone: "Goldshire",
		mapId: 1429,
		x: 0.42,
		y: 0.65,
		worldMap: 1415,
		wx: 0.4512,
		wy: 0.7811,
	};
	assert.deepEqual(toLocation(live), {
		guid: "Player-5826-0A1B2C3D",
		zone: "Elwynn Forest",
		subzone: "Goldshire",
		map: 1415,
		x: 0.4512,
		y: 0.7811,
	});
	// In a dungeon: the zone only.
	assert.deepEqual(toLocation({ guid: "Player-5826-0A1B2C3D", zone: "The Deadmines", subzone: "" }), {
		guid: "Player-5826-0A1B2C3D",
		zone: "The Deadmines",
	});
	// Off the map or broken: no position.
	assert.deepEqual(toLocation({ guid: "Player-1-AB", worldMap: 1415, wx: 1.5, wy: 0.2 }), { guid: "Player-1-AB" });
	assert.equal(toLocation({ zone: "Durotar" }), null);
	assert.equal(toLocation({ guid: "Creature-0-1" }), null);
});
