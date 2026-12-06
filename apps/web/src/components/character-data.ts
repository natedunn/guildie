import { api } from "@convex/_generated/api";
import type { Region } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { ago } from "@/lib/format";

// One query feeds every character tab: the layout route's loader fills the
// cache, and each tab reads the same entry, so switching tabs costs nothing.

export type CharacterData = NonNullable<FunctionReturnType<typeof api.guilds.character>>;
export type Character = CharacterData["character"];
export type TalentLayout = CharacterData["talentLayouts"][number];
export type TalentNode = TalentLayout["nodes"][number];
export type CharacterTree = NonNullable<Character["talentTrees"]>[number];

export const characterQuery = (region: string, slug: string) =>
	convexQuery(api.guilds.character, { region: region as Region, slug });

/** The current character. Null only if it vanished after the page loaded (the loader 404s otherwise). */
export function useCharacter(): CharacterData | null {
	const { region, slug } = useParams({ from: "/c/$region/$slug" });
	return useSuspenseQuery(characterQuery(region, slug)).data;
}

export type DataSource = CharacterData["sources"]["gear"];

/**
 * Where a part of the character came from, for the small note under it: the
 * game (the player's Guildie app uploaded it) or Blizzard's profile.
 */
export function sourceNote(source: DataSource, what = "From") {
	return source.kind === "addon"
		? `${what} the game, ${ago(source.at) ?? "just now"}.`
		: `${what} Blizzard, as of the last logout.`;
}

/** One of a character's talent builds as pages show it (dual spec). */
export type SpecBuild = {
	group: number;
	role: "main" | "off";
	/** The tree with the most points ("Holy"), or "No talents". */
	name: string;
	/** The build in use in game. */
	active: boolean;
	trees: CharacterTree[];
};

/**
 * The main and off builds, main first (convex/upgradeProfiles.ts specInputs
 * picks them). Empty without dual spec: one build, no switch.
 */
export function specBuilds(data: CharacterData): SpecBuild[] {
	const groups = data.character.talentGroups ?? [];
	const { main, off } = data.specs;
	if (main === undefined || off === undefined) return [];
	return [main, off].flatMap((group, i) => {
		const g = groups.find((x) => x.group === group);
		if (!g) return [];
		const top = [...g.trees].sort((a, b) => b.points - a.points)[0];
		return [
			{
				group,
				role: i === 0 ? ("main" as const) : ("off" as const),
				name: top && top.points > 0 ? top.name : "No talents",
				active: g.active,
				trees: g.trees,
			},
		];
	});
}
