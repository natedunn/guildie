// The guild map (routes/g/$region/$slug/map.tsx): one tab per world the
// game has a map of. The addon reads a player's position on their
// continent's map, or on an island zone's own map when it hangs off the
// world directly (LivePixels.lua worldPosition): x and y from 0 to 1 over
// that map. Each tab's `places` says where those maps sit on its image.
// The images come from scripts/world-map-art.py: Azeroth is the game's own
// map with the continents' maps (which have the zone borders) laid over it.

export type WorldMapKey = "azeroth" | "zephras-isle";

export type WorldMap = {
	key: WorldMapKey;
	name: string;
	art: string;
	width: number;
	height: number;
	/** By UiMap id: where that map's 0-1 square is on this image, as [left, top, right, bottom] from 0 to 1. */
	places: Record<number, [number, number, number, number]>;
};

/** In tab order. Azeroth's places: as scripts/world-map-art.py prints them (from the game's UiMapAssignment). */
export const WORLD_MAPS: WorldMap[] = [
	{
		key: "azeroth",
		name: "Azeroth",
		art: "https://assets.guildie.club/maps/azeroth.webp?v=2",
		width: 1503,
		height: 1002,
		places: {
			1414: [-0.18589, 0.06768, 0.63409, 0.88774], // Kalimdor
			1415: [0.37148, 0.0815, 1.15916, 0.8691], // Eastern Kingdoms
		},
	},
	{
		key: "zephras-isle",
		name: "Zephras Isle",
		art: "https://assets.guildie.club/maps/zephras-isle.webp?v=2",
		width: 1002,
		height: 668,
		places: { 2521: [0, 0, 1, 1] },
	},
];

/** What each map a position can be on is called: the guild map's list groups by it. In list order. */
export const MAP_NAMES: Record<number, string> = {
	1414: "Kalimdor",
	1415: "Eastern Kingdoms",
	2521: "Zephras Isle",
};

/** The maps a position can be on (the addon's `worldMap`). */
export const POSITION_MAPS = new Set(WORLD_MAPS.flatMap((m) => Object.keys(m.places).map(Number)));

/** Which tab a position is on, and where on its image (0 to 1); null when it's on none. */
export function locate(map: number, x: number, y: number) {
	for (const world of WORLD_MAPS) {
		const place = world.places[map];
		if (!place) continue;
		const [left, top, right, bottom] = place;
		const at = { key: world.key, x: left + x * (right - left), y: top + y * (bottom - top) };
		return at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1 ? at : null;
	}
	return null;
}
