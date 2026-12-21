// Keybinds as the Guildie addon reads them (Capture.lua readKeybinds): every
// key bound to something, and for action bar buttons what the button holds.
// Only the player sees them unless they make them public (convex/keybinds.ts).
// Pure, so `node --test` runs it (convex/keybinds.test.ts).

export type KeybindAction = {
	/** "spell", "item", "macro", "stance", "pet", or whatever else the game calls it. */
	type: string;
	/** Spell or item id, for spells, items and stances. */
	id?: number;
	name?: string;
	/** A Blizzard icon: a file id ("136243") or a texture name ("spell_fire_fireball"). */
	icon?: string;
};

export type Keybind = {
	/** The game's key string: "SHIFT-F", "CTRL-SHIFT-1", "BUTTON4", "MOUSEWHEELUP". */
	key: string;
	/** The binding command: "ACTIONBUTTON1", "MOVEFORWARD", "CLICK BT4Button1:LeftButton". */
	command: string;
	/** The game's name for the command ("Move Forward"). */
	label?: string;
	/** Its section in the game's Key Bindings window ("Movement Keys"). */
	category?: string;
	/** What the key casts, for action bar buttons, stances, pet actions and keys bound to a spell. */
	action?: KeybindAction;
};

export const MODIFIERS = ["ALT", "CTRL", "SHIFT", "META"] as const;
export type Modifier = (typeof MODIFIERS)[number];

/** "CTRL-SHIFT-F" → { mods: ["CTRL", "SHIFT"], base: "F" } (the game writes ALT, CTRL, SHIFT in that order). */
export function splitKey(key: string): { mods: Modifier[]; base: string } {
	const parts = key.split("-");
	const mods: Modifier[] = [];
	while (parts.length > 1 && (MODIFIERS as readonly string[]).includes(parts[0])) {
		mods.push(parts.shift() as Modifier);
	}
	// A "-" key on its own would split into empty parts.
	const base = parts.join("-") || "-";
	return { mods: MODIFIERS.filter((m) => mods.includes(m)), base };
}

const MOD_LABELS: Record<Modifier, string> = { ALT: "Alt", CTRL: "Ctrl", SHIFT: "Shift", META: "Cmd" };

const BASE_LABELS: Record<string, string> = {
	ESCAPE: "Esc",
	SPACE: "Space",
	TAB: "Tab",
	ENTER: "Enter",
	BACKSPACE: "Backspace",
	CAPSLOCK: "Caps",
	INSERT: "Ins",
	DELETE: "Del",
	HOME: "Home",
	END: "End",
	PAGEUP: "PgUp",
	PAGEDOWN: "PgDn",
	PRINTSCREEN: "PrtSc",
	UP: "Up",
	DOWN: "Down",
	LEFT: "Left",
	RIGHT: "Right",
	MINUS: "-",
	EQUALS: "=",
	BACKQUOTE: "`",
	LEFTBRACKET: "[",
	RIGHTBRACKET: "]",
	BACKSLASH: "\\",
	SEMICOLON: ";",
	APOSTROPHE: "'",
	COMMA: ",",
	PERIOD: ".",
	SLASH: "/",
	MOUSEWHEELUP: "Wheel up",
	MOUSEWHEELDOWN: "Wheel down",
	LeftButton: "Left click",
	RightButton: "Right click",
	MiddleButton: "Middle click",
	NUMPADDIVIDE: "Num /",
	NUMPADMULTIPLY: "Num *",
	NUMPADMINUS: "Num -",
	NUMPADPLUS: "Num +",
	NUMPADDECIMAL: "Num .",
	NUMPADENTER: "Num Enter",
	NUMLOCK: "NumLk",
};

/** A key without modifiers as people say it: "F", "Mouse 4", "Num 1", "Wheel up". */
export function baseLabel(base: string) {
	if (BASE_LABELS[base]) return BASE_LABELS[base];
	const mouse = base.match(/^BUTTON(\d+)$/);
	if (mouse) return `Mouse ${mouse[1]}`;
	const numpad = base.match(/^NUMPAD(\d)$/);
	if (numpad) return `Num ${numpad[1]}`;
	return base.length > 1 ? base[0] + base.slice(1).toLowerCase() : base;
}

/** "CTRL-SHIFT-F" → "Ctrl Shift F". */
export function keyLabel(key: string) {
	const { mods, base } = splitKey(key);
	return [...mods.map((m) => MOD_LABELS[m]), baseLabel(base)].join(" ");
}

export const modLabel = (m: Modifier) => MOD_LABELS[m];

/** "Fireball", "Move Forward", or the command itself. */
export function bindName(b: Keybind) {
	return b.action?.name ?? b.label ?? b.command;
}

/** A Blizzard icon's URL, or undefined. */
export function iconUrl(icon: string | undefined) {
	if (!icon || !/^[a-z0-9_-]{1,80}$/.test(icon)) return undefined;
	return `https://render.worldofwarcraft.com/forever-us/icons/56/${icon}.jpg`;
}

/**
 * A modifier set as a stable id ("" for none, "SHIFT", "CTRL-SHIFT"), so
 * binds can be grouped by layer.
 */
export const layerOf = (mods: Modifier[]) => MODIFIERS.filter((m) => mods.includes(m)).join("-");

/** Where a key sorts: digits, letters, F-keys, other named keys, then mouse and wheel. */
function keyRank(base: string) {
	if (/^\d$/.test(base)) return 0;
	if (/^[A-Z]$/.test(base)) return 1;
	if (/^F\d+$/.test(base)) return 2;
	if (/^(BUTTON|MOUSEWHEEL)/.test(base)) return 4;
	return 3;
}

/**
 * Commands whose action comes from WoW's action bar slots (GetActionInfo):
 * Blizzard's bars and action bar addon buttons ("CLICK BT4Button1:LeftButton").
 */
export function isBarCommand(command: string) {
	return /^(?:ACTIONBUTTON|MULTIACTIONBAR[1-7]BUTTON)\d+$/.test(command) || command.startsWith("CLICK ");
}

/**
 * Whether an incoming keybinds read looks like a logout / early-login read
 * where action bar slots weren't loaded yet, so the existing read should stay.
 * Keeps `existing` when `incoming` is empty, loses every action, or keeps bar
 * bindings while losing every action on them (even if a stance or direct SPELL
 * bind survived).
 */
export function keepExistingKeybinds(existing: readonly Keybind[], incoming: readonly Keybind[]) {
	if (!existing.length) return false;
	if (!incoming.length) return true;
	const existingHasAction = existing.some((b) => b.action !== undefined);
	if (existingHasAction && !incoming.some((b) => b.action !== undefined)) return true;
	const existingHasBarAction = existing.some((b) => b.action !== undefined && isBarCommand(b.command));
	if (
		existingHasBarAction &&
		incoming.some((b) => isBarCommand(b.command)) &&
		!incoming.some((b) => b.action !== undefined && isBarCommand(b.command))
	) {
		return true;
	}
	return false;
}

/**
 * Binds sorted the way the list shows them: abilities (anything with an
 * action) first, by key; then the rest by section and key. On the same key,
 * no modifier before modifiers.
 */
export function sortBinds(list: Keybind[]) {
	return [...list].sort((a, b) => {
		if (!!a.action !== !!b.action) return a.action ? -1 : 1;
		const sa = splitKey(a.key);
		const sb = splitKey(b.key);
		return (
			(a.action ? 0 : (a.category ?? "").localeCompare(b.category ?? "")) ||
			keyRank(sa.base) - keyRank(sb.base) ||
			sa.base.localeCompare(sb.base, undefined, { numeric: true }) ||
			sa.mods.length - sb.mods.length ||
			a.key.localeCompare(b.key)
		);
	});
}
