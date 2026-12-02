import type { VerdictKind } from "@convex/shared/upgrades";

// How a gear suggestion's verdict reads (shared/upgrades.ts judge): an
// upgrade (a clear gain by their stat weights), a possible
// upgrade (the player decides), or plain armor for an empty slot.

export function verdictLabel(kind: VerdictKind, at?: number, level?: number) {
	if (kind === "upgrade") return "Upgrade";
	const later = at ? `, ${levelsAway(at, level)}` : "";
	return `${kind === "empty" ? "Empty slot" : "Possible upgrade"}${later}`;
}

/** How far off an item they can't wear yet is: "in 1 level", "in 4 levels" (else "at lvl 29"). */
export function levelsAway(at: number, level?: number) {
	const n = at - (level ?? at);
	if (n <= 0) return `at lvl ${at}`;
	return `in ${n} ${n === 1 ? "level" : "levels"}`;
}

/** What each verdict means, for a tooltip. */
export const VERDICT_HINTS: Record<VerdictKind, string> = {
	upgrade: "A clear gain by their stat weights, what they give up counted",
	maybe: "A small gain, their second spec, a few levels from now, or an armor type they don't want",
	empty: "Plain armor with no stats, for a slot they have nothing in",
};
