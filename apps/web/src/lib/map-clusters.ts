// The guild map's crowds (routes/g/$region/$slug/map.tsx): dots that would
// overlap at the map's drawn size become one marker that fans out on hover.
// Plain functions, so node --test can run them.

export type Spot = { x: number; y: number };
export type Cluster<T> = { id: string; x: number; y: number; members: T[] };

/** Dots closer than this (in pixels on screen) share a marker. A headshot is 24px across. */
export const CLUSTER_PX = 20;
/** Room for each dot around a fanned-out crowd, in pixels along the circle. */
const FAN_SPACING_PX = 30;
const FAN_MIN_RADIUS_PX = 26;

/**
 * Groups items whose spots are within CLUSTER_PX of a group's first member
 * at this map size. The first member (the input's order: put the one to
 * show on top first) anchors the group, so a crowd doesn't drift as people
 * join it. Without a size (before the map is measured), nothing groups.
 */
export function clusterSpots<T>(
	items: T[],
	spot: (item: T) => Spot,
	id: (item: T) => string,
	size: { width: number; height: number } | null,
): Cluster<T>[] {
	const clusters: Cluster<T>[] = [];
	for (const item of items) {
		const at = spot(item);
		const near =
			size && clusters.find((c) => Math.hypot((c.x - at.x) * size.width, (c.y - at.y) * size.height) < CLUSTER_PX);
		if (near) near.members.push(item);
		else clusters.push({ id: "", x: at.x, y: at.y, members: [item] });
	}
	// The same people make the same crowd, whoever anchors it.
	for (const c of clusters) c.id = c.members.map(id).sort().join(" ");
	return clusters;
}

/** Where each of `count` dots sits around a fanned-out crowd's center, in pixels, starting at the top. */
export function fanOffsets(count: number): Spot[] {
	const radius = Math.max(FAN_MIN_RADIUS_PX, (count * FAN_SPACING_PX) / (2 * Math.PI));
	return Array.from({ length: count }, (_, i) => {
		const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
		return { x: Math.round(Math.cos(angle) * radius), y: Math.round(Math.sin(angle) * radius) };
	});
}

/** How far a fanned-out crowd reaches from its center, in pixels: its hover area's radius. */
export const fanReach = (count: number) => Math.max(FAN_MIN_RADIUS_PX, (count * FAN_SPACING_PX) / (2 * Math.PI)) + 20;
