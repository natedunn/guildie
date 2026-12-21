import assert from "node:assert/strict";
import { test } from "node:test";
import { iconUrl, keepExistingKeybinds, keyLabel, layerOf, sortBinds, splitKey } from "./shared/keybinds.ts";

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

test("keepExistingKeybinds: keeps last read when action bar slots vanish on logout", () => {
	const withBars = [
		{ key: "W", command: "MOVEFORWARD" },
		{ key: "1", command: "ACTIONBUTTON1", action: { type: "spell", id: 585, name: "Smite" } },
		{ key: "ALT-1", command: "SHAPESHIFTBUTTON1", action: { type: "stance", id: 1234, name: "Shadowform" } },
	];
	const noActions = [
		{ key: "W", command: "MOVEFORWARD" },
		{ key: "1", command: "ACTIONBUTTON1" },
		{ key: "ALT-1", command: "SHAPESHIFTBUTTON1" },
	];
	const onlyStanceSurvived = [
		{ key: "W", command: "MOVEFORWARD" },
		{ key: "1", command: "ACTIONBUTTON1" },
		{ key: "ALT-1", command: "SHAPESHIFTBUTTON1", action: { type: "stance", id: 1234, name: "Shadowform" } },
	];
	const onlyDirectSpellSurvived = [
		{ key: "1", command: "ACTIONBUTTON1" },
		{ key: "2", command: "SPELL Smite", action: { type: "spell", name: "Smite" } },
	];
	const movedToClickBar = [
		{ key: "W", command: "MOVEFORWARD" },
		{ key: "1", command: "CLICK BT4Button1:LeftButton", action: { type: "spell", id: 585, name: "Smite" } },
	];
	const unboundBarsDirectOnly = [
		{ key: "W", command: "MOVEFORWARD" },
		{ key: "1", command: "SPELL Smite", action: { type: "spell", name: "Smite" } },
	];

	assert.equal(keepExistingKeybinds([], noActions), false, "first read with no actions is accepted");
	assert.equal(keepExistingKeybinds(withBars, []), true, "empty list never replaces non-empty");
	assert.equal(keepExistingKeybinds(withBars, noActions), true, "0 actions never replaces a read with actions");
	assert.equal(
		keepExistingKeybinds(withBars, onlyStanceSurvived),
		true,
		"0 bar actions never replaces bar actions even if a stance bind survived",
	);
	assert.equal(
		keepExistingKeybinds(withBars, onlyDirectSpellSurvived),
		true,
		"0 bar actions never replaces bar actions even if a direct SPELL bind survived",
	);
	assert.equal(keepExistingKeybinds(withBars, movedToClickBar), false, "switching to an action bar addon updates");
	assert.equal(
		keepExistingKeybinds(withBars, unboundBarsDirectOnly),
		false,
		"unbinding all bar keys for direct spell binds updates",
	);
	assert.equal(keepExistingKeybinds(noActions, withBars), false, "gaining actions updates");
});
