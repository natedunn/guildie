import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { access, pendingCharacter } from "./guilds";
import { preferencesOf, updatePreferences } from "./preferences";
import { vRegion } from "./schema";
import { myClaim, requireUserId } from "./users";

// Keybinds (characterKeybinds in schema.ts): what the addon read of each
// character's bound keys. Only the player who claimed the character sees
// them, unless they make them public (characterPreferences.keybindsPublic);
// then anyone who can see the character does. Read only: nothing here
// changes a binding in game.

type Claim = Doc<"ownedCharacters">;

/** A character's keybinds row, if its claimant uploaded it (not a former owner's). */
export async function keybindsRow(ctx: QueryCtx, claim: Claim | undefined) {
	if (!claim) return null;
	const row = await ctx.db
		.query("characterKeybinds")
		.withIndex("by_slug", (q) => q.eq("flavor", claim.flavor).eq("region", claim.region).eq("slug", claim.slug))
		.unique();
	return row?.userId === claim.userId ? row : null;
}

/**
 * For the character page's tabs: whether the viewer gets a Keybinds tab.
 * The player always does (to see theirs, or how to get them); anyone else
 * only when they're public and there are some. Null: no tab.
 */
export async function keybindsTab(ctx: QueryCtx, claim: Claim | undefined, isOwner: boolean) {
	if (!claim) return null;
	const { keybindsPublic } = await preferencesOf(ctx, claim);
	if (!isOwner && !keybindsPublic) return null;
	const row = await keybindsRow(ctx, claim);
	if (!isOwner && !row?.list.length) return null;
	return { mine: isOwner, public: keybindsPublic === true };
}

/** The character's Keybinds tab: its binds if the viewer may see them, else null. */
export const character = query({
	args: { region: vRegion, slug: v.string() },
	handler: async (ctx, { region, slug }) => {
		// The same page guilds.character shows: a roster character the viewer
		// may see, or one not on Blizzard's roster yet (guilds.ts pendingCharacter).
		const character = await ctx.db
			.query("characters")
			.withIndex("by_slug", (q) => q.eq("flavor", "forever").eq("region", region).eq("slug", slug))
			.first();
		if (character) {
			if (character.hidden) return null;
			const guild = await ctx.db.get(character.guildId);
			if (!guild || !(await access(ctx, guild)).canView) return null;
		} else if (!(await pendingCharacter(ctx, region, slug))) {
			return null;
		}
		const claims = await ctx.db
			.query("ownedCharacters")
			.withIndex("by_slug", (q) => q.eq("flavor", "forever").eq("region", region).eq("slug", slug))
			.collect();
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		const mine = userId ? claims.find((c) => c.userId === userId) : undefined;
		const claim = mine ?? claims[0];
		const tab = await keybindsTab(ctx, claim, mine !== undefined);
		if (!tab) return null;
		const row = await keybindsRow(ctx, claim);
		return {
			...tab,
			capturedAt: row?.capturedAt,
			/** 1: account-wide, 2: this character's own. */
			set: row?.set,
			list: row?.list ?? [],
		};
	},
});

/** The player makes one of their characters' keybinds public, or private again. */
export const setPublic = mutation({
	args: { region: vRegion, slug: v.string(), public: v.boolean() },
	handler: async (ctx, { region, slug, public: shown }) => {
		const userId = await requireUserId(ctx);
		await updatePreferences(ctx, await myClaim(ctx, userId, region, slug), {
			keybindsPublic: shown ? true : undefined,
		});
	},
});
