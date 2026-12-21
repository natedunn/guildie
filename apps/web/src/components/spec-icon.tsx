import { FOREVER_TALENT_TREES } from "@convex/shared/foreverTalents";
import { CLASS_TOKENS } from "@convex/shared/weights";
import { cn } from "@/lib/utils";

// A talent tree's icon, the one on its tab in the game's talent window.
// Blizzard serves icons by name (render.worldofwarcraft.com).

/** Per class, in the game's tree order (shared/foreverTalents.ts). */
const ICONS: Record<string, [string, string, string]> = {
	WARRIOR: ["ability_rogue_eviscerate", "ability_warrior_innerrage", "inv_shield_06"],
	PALADIN: ["spell_holy_holybolt", "spell_holy_devotionaura", "spell_holy_auraoflight"],
	HUNTER: ["ability_hunter_beasttaming", "ability_marksmanship", "ability_hunter_swiftstrike"],
	ROGUE: ["ability_rogue_eviscerate", "ability_backstab", "ability_stealth"],
	PRIEST: ["spell_holy_wordfortitude", "spell_holy_holybolt", "spell_shadow_shadowwordpain"],
	SHAMAN: ["spell_nature_lightning", "spell_nature_lightningshield", "spell_nature_magicimmunity"],
	MAGE: ["spell_holy_magicalsentry", "spell_fire_firebolt02", "spell_frost_frostbolt02"],
	WARLOCK: ["spell_shadow_deathcoil", "spell_shadow_metamorphosis", "spell_shadow_rainoffire"],
	DRUID: ["spell_nature_starfall", "ability_racial_bearform", "spell_nature_healingtouch"],
};

/** The tree's icon URL, matching Blizzard's longer names too ("Shadow Magic", "Feral Combat"). */
export function specIconUrl(classId: number, treeName: string) {
	const token = CLASS_TOKENS[classId];
	const icons = token ? ICONS[token] : undefined;
	if (!token || !icons) return undefined;
	const name = treeName.toLowerCase();
	const i = (FOREVER_TALENT_TREES[token] ?? []).findIndex((t) => {
		const n = t.name.toLowerCase();
		return name === n || name.startsWith(`${n} `) || n.startsWith(`${name} `);
	});
	return i >= 0 && icons[i] ? `https://render.worldofwarcraft.com/us/icons/56/${icons[i]}.jpg` : undefined;
}

/** The tree with the most points, or undefined without talents. */
export function topTree<T extends { name: string; points: number }>(trees: T[] | undefined) {
	const top = [...(trees ?? [])].sort((a, b) => b.points - a.points)[0];
	return top && top.points > 0 ? top : undefined;
}

/** A spec's icon, small and square like an item icon; an empty square when unknown. */
export function SpecIcon({
	classId,
	tree,
	size = 18,
	className,
}: {
	classId: number;
	tree?: string;
	size?: number;
	className?: string;
}) {
	const url = tree ? specIconUrl(classId, tree) : undefined;
	const box = cn("inline-block shrink-0 rounded-[4px] border border-white/10 align-middle", className);
	if (!url) return <span aria-hidden className={cn(box, "bg-white/[0.03]")} style={{ width: size, height: size }} />;
	return <img src={url} alt="" width={size} height={size} className={cn(box, "object-cover")} />;
}
