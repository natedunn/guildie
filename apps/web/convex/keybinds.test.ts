import assert from "node:assert/strict";
import { test } from "node:test";
import { iconUrl, keyLabel, layerOf, sortBinds, splitKey } from "./shared/keybinds.ts";

test("keys split into modifiers and the key", () => {
	assert.deepEqual(splitKey("F"), { mods: [], base: "F" });
	assert.deepEqual(splitKey("SHIFT-CTRL-1"), { mods: ["CTRL", "SHIFT"], base: "1" });
	assert.deepEqual(splitKey("ALT-MOUSEWHEELUP"), { mods: ["ALT"], base: "MOUSEWHEELUP" });
	assert.equal(layerOf(splitKey("SHIFT-CTRL-1").mods), "CTRL-SHIFT");
	assert.equal(layerOf([]), "");
});

test("keys read the way people say them", () => {
	assert.equal(keyLabel("CTRL-SHIFT-F"), "Ctrl Shift F");
	assert.equal(keyLabel("BUTTON4"), "Mouse 4");
	assert.equal(keyLabel("NUMPAD1"), "Num 1");
	assert.equal(keyLabel("ALT-MOUSEWHEELDOWN"), "Alt Wheel down");
	assert.equal(keyLabel("F11"), "F11");
	assert.equal(keyLabel("MINUS"), "-");
});

test("icons: only plain tokens become URLs", () => {
	assert.equal(iconUrl("135924"), "https://render.worldofwarcraft.com/forever-us/icons/56/135924.jpg");
	assert.equal(iconUrl("../x"), undefined);
	assert.equal(iconUrl(undefined), undefined);
});

test("abilities sort first, then by key", () => {
	const sorted = sortBinds([
		{ key: "W", command: "MOVEFORWARD" },
		{ key: "SHIFT-F", command: "ACTIONBUTTON2", action: { type: "spell" } },
		{ key: "F", command: "ACTIONBUTTON1", action: { type: "spell" } },
		{ key: "BUTTON4", command: "ACTIONBUTTON3", action: { type: "spell" } },
		{ key: "10", command: "X" },
		{ key: "2", command: "ACTIONBUTTON4", action: { type: "spell" } },
	]);
	assert.deepEqual(
		sorted.map((b) => b.key),
		["2", "F", "SHIFT-F", "BUTTON4", "W", "10"],
	);
});
