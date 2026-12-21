import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { removeAllForUser as removeAllBackupsForUser } from "./backups";
import { itemRow } from "./guilds";
import { allForUser as allPreferencesForUser, deleteForUser as deletePreferencesForUser } from "./preferences";
import { buildAccountExport, type ExportCharacterProfile } from "./shared/account";
import { requireUserId } from "./users";

// Account export and deletion (Settings → Account → Your data).
//
// Scope is strictly the player's own account and characters: nothing
// guild-related (guilds, guild rosters, feeds, requests, reactions) is
// exported or modified. Blizzard's roster rows stay intact; private data and
// everything keyed to the player's account are removed.

const NOTIFICATION_BATCH = 500;

/**
 * Everything Guildie holds for the signed-in player's account and characters,
 * formatted for JSON download (shared/account.ts). Called on demand from
 * Settings → Account.
 */
export const exportData = query({
	args: {},
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const user = await ctx.db.get(userId);
		if (!user) throw new ConvexError("Account not found.");

		const [
			viewPrefRow,
			ownedCharacters,
			preferences,
			addonSnapshots,
			inventories,
			keybinds,
			locations,
			unclaimedCharacters,
			trackedCrafts,
			addons,
			addonReads,
			connectedComputers,
			connectedAiApps,
			uiBackups,
		] = await Promise.all([
			ctx.db
				.query("viewPrefs")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.unique(),
			ctx.db
				.query("ownedCharacters")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			allPreferencesForUser(ctx, userId),
			ctx.db
				.query("addonSnapshots")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("inventories")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("characterKeybinds")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("characterLocations")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("unclaimedCharacters")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("trackedCrafts")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("playerAddons")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.unique(),
			ctx.db
				.query("playerAddonReads")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("helperTokens")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("aiConnections")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("uiBackups")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
		]);

		// Character profiles from Blizzard for currently claimed characters (deduped by key).
		const uniqueOwned = new Map<string, (typeof ownedCharacters)[number]>();
		for (const c of ownedCharacters) {
			const key = `${c.flavor}:${c.region}:${c.slug}`;
			if (!uniqueOwned.has(key)) uniqueOwned.set(key, c);
		}
		const profiles: ExportCharacterProfile[] = (
			await Promise.all(
				[...uniqueOwned.values()].map(async (c): Promise<ExportCharacterProfile | null> => {
					const row = await ctx.db
						.query("characters")
						.withIndex("by_slug", (q) => q.eq("flavor", c.flavor).eq("region", c.region).eq("slug", c.slug))
						.first();
					if (!row) return null;
					const completed = await ctx.db
						.query("completedQuests")
						.withIndex("by_character", (q) => q.eq("characterId", row._id))
						.unique();
					return {
						flavor: row.flavor,
						region: row.region,
						slug: row.slug,
						blizzardId: row.blizzardId,
						name: row.name,
						surname: row.surname,
						level: row.level,
						classId: row.classId,
						raceId: row.raceId,
						faction: row.faction,
						gender: row.gender,
						lastLoginAt: row.lastLoginAt,
						averageItemLevel: row.averageItemLevel,
						equipment: row.equipment,
						professions: row.professions,
						talentTrees: row.talentTrees,
						talentGroups: row.talentGroups,
						quests: row.quests,
						profileSyncedAt: row.profileSyncedAt,
						hidden: row.hidden,
						clearedDungeons: row.clearedDungeons,
						completedQuestIds: completed?.ids,
					};
				}),
			)
		).filter((p) => p !== null);

		// Enrich tracked crafts with recipe name and profession.
		const enrichedTracked = await Promise.all(
			trackedCrafts.map(async (t) => {
				const recipe = await ctx.db
					.query("recipes")
					.withIndex("by_recipeId", (q) => q.eq("recipeId", t.recipeId))
					.unique();
				return {
					recipeId: t.recipeId,
					name: recipe?.name,
					profession: recipe?.profession,
					quantity: t.quantity,
					addedAt: t.addedAt,
				};
			}),
		);

		// Fill in names for inventory items saved by older addon versions without them.
		const missingNameIds = new Set<number>();
		for (const inv of inventories) {
			for (const part of [inv.bags, inv.bank]) {
				for (const item of part?.items ?? []) {
					if (!item.name) missingNameIds.add(item.id);
				}
			}
		}
		const itemNames = new Map<number, string>();
		if (missingNameIds.size > 0) {
			const ids = [...missingNameIds];
			const rows = await Promise.all(ids.map((id) => itemRow(ctx, id)));
			for (let i = 0; i < ids.length; i++) {
				const name = rows[i]?.name;
				if (name) itemNames.set(ids[i], name);
			}
		}

		const viewPreferences = viewPrefRow
			? (({ _id, _creationTime, userId: _user, ...pages }) => pages)(viewPrefRow)
			: undefined;

		return buildAccountExport({
			exportedAt: Date.now(),
			user,
			viewPreferences,
			ownedCharacters,
			preferences,
			profiles,
			addonSnapshots,
			inventories,
			keybinds,
			locations,
			unclaimedCharacters,
			trackedCrafts: enrichedTracked,
			addons,
			addonReads,
			connectedComputers,
			connectedAiApps,
			uiBackups,
			itemNames,
		});
	},
});

/**
 * Permanently delete the signed-in player's Guildie account and all data tied
 * to it (claims, character preferences, addon uploads, bags/banks, keybinds,
 * locations, UI backups and their R2 files, tracked crafts, connected devices,
 * AI apps, sessions, and Battle.net auth link). Guild rosters, feeds,
 * requests, and reactions are left untouched.
 */
export const deleteAccount = mutation({
	args: {},
	handler: async (ctx): Promise<{ deleted: boolean }> => {
		const userId = await requireUserId(ctx);
		const user = await ctx.db.get(userId);
		if (!user) return { deleted: false };

		const [
			viewPrefs,
			trackedCrafts,
			locations,
			unclaimed,
			owned,
			claimRequests,
			helperTokens,
			helperPairings,
			desktopSessionCodes,
			addonSnapshots,
			trainerReads,
			inventories,
			keybinds,
			aiConnections,
			aiConnectCodes,
			playerAddons,
			playerAddonReads,
			notifications,
		] = await Promise.all([
			ctx.db
				.query("viewPrefs")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("trackedCrafts")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("characterLocations")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("unclaimedCharacters")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("ownedCharacters")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("claimRequests")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("helperTokens")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("helperPairings")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("desktopSessionCodes")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("addonSnapshots")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("trainerReads")
				.withIndex("by_user_profession", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("inventories")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("characterKeybinds")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("aiConnections")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("aiConnectCodes")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("playerAddons")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("playerAddonReads")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("notifications")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.take(NOTIFICATION_BATCH),
		]);

		for (const list of [
			viewPrefs,
			trackedCrafts,
			locations,
			unclaimed,
			owned,
			claimRequests,
			helperTokens,
			helperPairings,
			desktopSessionCodes,
			addonSnapshots,
			trainerReads,
			inventories,
			keybinds,
			aiConnections,
			aiConnectCodes,
			playerAddons,
			playerAddonReads,
			notifications,
		]) {
			for (const row of list) await ctx.db.delete(row._id);
		}
		if (notifications.length === NOTIFICATION_BATCH) {
			await ctx.scheduler.runAfter(0, internal.account.purgeNotifications, { userId });
		}

		// Preferences live behind preferences.ts; UI backups also schedule R2 object cleanup.
		await deletePreferencesForUser(ctx, userId);
		await removeAllBackupsForUser(ctx, userId);

		// End every active session across browsers and desktop apps.
		const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId });
		if (sessions.length) {
			await ctx.runMutation(components.auth.public.revokeSessions, {
				sessionIds: sessions.map((s) => s.sessionId),
			});
		}

		// Remove the Battle.net account link so no provider id stays behind and
		// signing in again later starts a fresh account cleanly.
		if (user.battlenetId) {
			await ctx.runMutation(components.authBattlenet.provider.deleteAccount, {
				providerAccountId: user.battlenetId,
				userId,
			});
		}

		await ctx.db.delete(userId);
		return { deleted: true };
	},
});

/** Drain any remaining notifications for a deleted account in batches. */
export const purgeNotifications = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const batch = await ctx.db
			.query("notifications")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.take(NOTIFICATION_BATCH);
		for (const row of batch) await ctx.db.delete(row._id);
		if (batch.length === NOTIFICATION_BATCH) {
			await ctx.scheduler.runAfter(0, internal.account.purgeNotifications, { userId });
		}
	},
});
