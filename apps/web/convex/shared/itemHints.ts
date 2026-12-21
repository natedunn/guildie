// Items Blizzard's item endpoint 404s on (many Forever items: raid drops,
// for one): what we know comes from the gear characters wear, so newer reads
// of that gear keep them current (convex/items.ts, sync.ts).

type Line = { left: string; right?: string; color?: string };

/**
 * A worn item as the item itself: without its wearer's enchants, and at full
 * durability ("Durability 25 / 90" → "Durability 90 / 90").
 */
export function asNew<T extends { enchantments?: unknown; durability?: { display_string?: string } }>(worn: T): T {
	const durability = worn.durability?.display_string?.replace(/\d+ \/ (\d+)/, "$1 / $1");
	return { ...worn, enchantments: undefined, durability: durability ? { display_string: durability } : undefined };
}

const sameLines = (a: Line[], b: Line[]) =>
	a.length === b.length && a.every((l, i) => l.left === b[i].left && l.right === b[i].right && l.color === b[i].color);

/**
 * Whether a worn item says something newer than our row: read after the row's
 * tooltip, and different. Not for items Blizzard lists (`unlisted` false: its
 * own answer wins), nor under another name (a random suffix has its own
 * stats). Rows from before `tooltipAt` are at least as new as their creation.
 */
export function newerHint(
	row: { name: string; tooltip: Line[]; tooltipAt?: number; unlisted?: boolean; _creationTime: number },
	hint: { name?: string; tooltip?: Line[]; at?: number } | undefined,
) {
	if (hint?.at === undefined || !hint.tooltip?.length || row.unlisted === false || hint.name !== row.name) return false;
	return hint.at > (row.tooltipAt ?? row._creationTime) && !sameLines(hint.tooltip, row.tooltip);
}
