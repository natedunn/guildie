import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { CLASS_TOKENS } from "./shared/weights";
import { guildSlug, raceIdOfToken } from "./shared/wow";

// Characters claimed and seen in game that Blizzard's guild roster doesn't
// list yet. Shown to their player only (the character page, the addon's
// Status) and never written as roster rows: the roster stays Blizzard's.

/** A character as its page shows it: the row without its ids. */
export type CharacterFields = Omit<Doc<"characters">, "_id" | "_creationTime" | "guildId">;

/**
 * A claimed character that Blizzard's guild roster doesn't list yet (new, or
 * new to the guild: the roster lags), built from the claim and the Guildie
 * app's upload, with the guild the game says it's in if Guildie has it. The
 * roster sync's row replaces it once Blizzard lists the character.
 */
export async function pendingFromClaim(ctx: QueryCtx, claim: Doc<"ownedCharacters">) {
	const snapshot = await ctx.db
		.query("addonSnapshots")
		.withIndex("by_slug", (q) => q.eq("flavor", claim.flavor).eq("region", claim.region).eq("slug", claim.slug))
		.unique();
	const guildName = snapshot?.guild?.name;
	const guild = guildName
		? await ctx.db
				.query("guilds")
				.withIndex("by_key", (q) =>
					q.eq("flavor", claim.flavor).eq("region", claim.region).eq("slug", guildSlug(guildName)),
				)
				.unique()
		: null;
	// The slug is `{name}-{surname}` in lowercase; the game shows surnames capitalized.
	const dash = claim.slug.indexOf("-");
	const rest = dash < 0 ? "" : claim.slug.slice(dash + 1);
	const classId =
		claim.classId ?? Number(Object.entries(CLASS_TOKENS).find(([, token]) => token === snapshot?.classToken)?.[0] ?? 0);
	const character: CharacterFields = {
		flavor: claim.flavor,
		region: claim.region,
		slug: claim.slug,
		blizzardId: claim.blizzardId,
		name: claim.name,
		surname: rest ? rest.charAt(0).toLocaleUpperCase() + rest.slice(1) : undefined,
		level: snapshot?.level ?? claim.level ?? 1,
		classId,
		// 0: unknown (the page leaves it out).
		raceId: raceIdOfToken(snapshot?.raceToken, guild?.faction) ?? 0,
		rank: snapshot?.guild?.rankIndex ?? 0,
		inRoster: false,
		profileMissing: true,
	};
	return { character, snapshot, guild, guildName, rankName: snapshot?.guild?.rank };
}
