import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { REACTIONS } from "./shared/reactions";

/**
 * Which game a guild plays. Forever is the only one implemented; the field
 * exists so realm-based flavors (Classic Era, Anniversary) can be added
 * without reshaping data. See convex/wow/flavors.ts.
 */
export const vFlavor = v.literal("forever");
export const vRegion = v.union(v.literal("us"), v.literal("eu"), v.literal("kr"), v.literal("tw"));
export const vVisibility = v.union(v.literal("public"), v.literal("members"));
/** Who sees a player's addons: nobody (and nothing's kept), their guildmates, or anyone. */
/** One running addon of a player's (playerAddons, playerAddonReads). */
export const vAddonEntry = v.object({
	name: v.string(),
	title: v.optional(v.string()),
	version: v.optional(v.string()),
	notes: v.optional(v.string()),
	curseId: v.optional(v.number()),
});

export const vAddonShare = v.union(v.literal("none"), v.literal("guild"), v.literal("public"));

/**
 * One line of an in-game item tooltip, built from Blizzard's display strings
 * (convex/items.ts). `color` is a CSS hex color from Blizzard; white when
 * absent.
 */
export const vTooltipLine = v.object({
	left: v.string(),
	right: v.optional(v.string()),
	color: v.optional(v.string()),
});

export const vEquippedItem = v.object({
	slot: v.string(),
	itemId: v.number(),
	name: v.string(),
	quality: v.string(),
	itemLevel: v.optional(v.number()),
	/** The tooltip as worn (enchants included), name line excluded. */
	tooltip: v.optional(v.array(vTooltipLine)),
	/** From the addon: the enchant and random suffix ids in the item's link. */
	enchantId: v.optional(v.number()),
	suffixId: v.optional(v.number()),
});

/** A talent tree with points in it, from the active talent group. */
export const vTalentTree = v.object({
	id: v.number(),
	name: v.string(),
	points: v.number(),
	/** `id` is the TraitDefinition ID (same in Blizzard's API and in game). */
	talents: v.array(v.object({ id: v.optional(v.number()), name: v.string(), rank: v.number() })),
});

/**
 * One of a character's talent builds (dual spec): the game's talent group
 * (1 or 2), whether it's the one in use, and its trees with points, most
 * points first.
 */
export const vTalentGroup = v.object({
	group: v.number(),
	active: v.boolean(),
	trees: v.array(vTalentTree),
});

export const vProfession = v.object({
	id: v.number(),
	name: v.string(),
	skill: v.optional(v.number()),
	maxSkill: v.optional(v.number()),
	secondary: v.boolean(),
	/** Recipe ids this character knows (see the recipes table). */
	knownRecipes: v.optional(v.array(v.number())),
});

/** An item id and how many (inventory scans). */
/** An item and how many, from the addon's bag/bank read; name and quality (0-7) as the game shows them (addon 0.9+). */
export const vItemCount = v.object({
	id: v.number(),
	count: v.number(),
	name: v.optional(v.string()),
	quality: v.optional(v.number()),
});

/**
 * A quest in a character's log as the Guildie addon read it in game (payload
 * version 4, addon 0.10.0): the game's title, level, tag ("Dungeon",
 * "Elite", "Raid"...) and the quest log header it was under (a zone or
 * dungeon), whether it's complete (or failed), and each objective's text
 * ("Defias Pillager slain: 3/8") as the game shows it.
 */
export const vQuestLogEntry = v.object({
	id: v.number(),
	title: v.optional(v.string()),
	level: v.optional(v.number()),
	tag: v.optional(v.string()),
	zone: v.optional(v.string()),
	complete: v.optional(v.boolean()),
	failed: v.optional(v.boolean()),
	objectives: v.optional(v.array(v.object({ text: v.string(), done: v.boolean() }))),
});

/**
 * Preferred armor or weapon types, first to last (`types`), and whether other
 * types are left out (`strict`). `type` is the one-type shape from before
 * lists, still on older rows; shared/upgrades.ts typesOf reads either.
 */
export const vTypeChoice = v.object({
	types: v.optional(v.array(v.number())),
	type: v.optional(v.number()),
	strict: v.boolean(),
});

/** A character as a request shows it. */
const vStatPriority = v.object({
	tree: v.optional(v.number()),
	stats: v.optional(v.array(v.string())),
	tiers: v.optional(v.array(v.number())),
});

const vGearPreference = v.object({
	armor: v.optional(vTypeChoice),
	weapon: v.optional(vTypeChoice),
});

const vDeliveryParticipant = v.object({
	name: v.string(),
	characterId: v.optional(v.id("characters")),
	slug: v.optional(v.string()),
	classId: v.optional(v.number()),
});

export const vRequestCharacter = v.object({ slug: v.string(), name: v.string(), classId: v.number() });

/**
 * The settings each page remembers, by page. Loose on purpose (strings, not
 * unions): the page checks a saved value with the same function as its URL
 * params, so renaming an option never breaks a deploy over old rows.
 */
export const vViewPrefPages = {
	roster: v.optional(
		v.object({
			sort: v.optional(v.string()),
			dir: v.optional(v.string()),
			max: v.optional(v.boolean()),
			low: v.optional(v.boolean()),
			unclaimed: v.optional(v.boolean()),
		}),
	),
	/**
	 * The roster views the player saved: a name and its columns (the column
	 * keys in src/routes/g/$region/$slug/index.tsx). Their own, nobody else's.
	 */
	rosterViews: v.optional(v.array(v.object({ name: v.string(), cols: v.array(v.string()) }))),
};

export default defineSchema({
	users: defineTable({
		battletag: v.optional(v.string()),
		/** Battle.net account id (the OIDC `sub`). */
		battlenetId: v.optional(v.string()),
		name: v.optional(v.string()),
		/** Don't show my BattleTag to guildmates on the roster (Account page). */
		hideBattletag: v.optional(v.boolean()),
		/** Don't show where my characters are on the guild map (Account page; locations.ts). */
		hideLocation: v.optional(v.boolean()),
		/**
		 * The character the player marked as their main (Account page), if
		 * any. Counts only while they still claim it; the roster marks it.
		 */
		mainCharacter: v.optional(v.object({ region: vRegion, slug: v.string() })),
		/** Set when a person links Discord for notifications (not built yet). */
		discordId: v.optional(v.string()),
	}).index("by_battlenetId", ["battlenetId"]),

	/**
	 * How a player likes to look at pages: sort orders, filters, list or grid
	 * (viewPrefs.ts). One row per player, loaded with every page so the server
	 * render already shows their view. Only viewPrefs.set writes it.
	 */
	viewPrefs: defineTable({
		userId: v.id("users"),
		...vViewPrefPages,
	}).index("by_user", ["userId"]),

	guilds: defineTable({
		flavor: vFlavor,
		region: vRegion,
		/** The API slug: the guild name in lowercase, spaces as hyphens. Unique per flavor + region. */
		slug: v.string(),
		name: v.string(),
		faction: v.optional(v.string()),
		ruleset: v.optional(v.string()),
		visibility: vVisibility,
		/**
		 * The player who claimed the guild master's character (rank 0), set by
		 * roster syncs and claims. Can change visibility. Guilds added before
		 * this rule keep whoever added them until the guild master claims.
		 */
		ownerId: v.optional(v.id("users")),
		memberCount: v.number(),
		rosterSyncedAt: v.optional(v.number()),
		/** When someone pressed "Sync now"; syncing until rosterSyncedAt passes it. */
		syncRequestedAt: v.optional(v.number()),
		lastSyncError: v.optional(v.string()),
	})
		.index("by_key", ["flavor", "region", "slug"])
		.searchIndex("search_name", { searchField: "name", filterFields: ["visibility"] }),

	/** One row per guild member, from the roster plus each character's profile. */
	characters: defineTable({
		guildId: v.id("guilds"),
		flavor: vFlavor,
		region: vRegion,
		/** `{name}-{surname}`, lowercase; unique per flavor + region. */
		slug: v.string(),
		/** Blizzard's character id; also the number in the in-game GUID. */
		blizzardId: v.optional(v.number()),
		name: v.string(),
		surname: v.optional(v.string()),
		level: v.number(),
		classId: v.number(),
		raceId: v.number(),
		faction: v.optional(v.string()),
		gender: v.optional(v.string()),
		rank: v.number(),
		/** Profile details: only for level 10+ characters that have logged out since. */
		lastLoginAt: v.optional(v.number()),
		averageItemLevel: v.optional(v.number()),
		equipment: v.optional(v.array(vEquippedItem)),
		professions: v.optional(v.array(vProfession)),
		/** Trees with points spent, most points first: the active talent group's. */
		talentTrees: v.optional(v.array(vTalentTree)),
		/**
		 * Every talent group (dual spec), from the same fetch as `talentTrees`.
		 * Unset until the character's next sync after dual spec support.
		 */
		talentGroups: v.optional(v.array(vTalentGroup)),
		/** When we first saw Blizzard's current builds change (a swap alone doesn't count). */
		talentsChangedAt: v.optional(v.number()),
		/**
		 * Per part, the `lastLoginAt` of the sync that last fetched it. A part
		 * whose fetch failed keeps its older time, so it doesn't look newer than
		 * it is (profile.ts compares these with the addon's reads).
		 */
		blizzardAt: v.optional(
			v.object({
				equipment: v.optional(v.number()),
				professions: v.optional(v.number()),
				talentTrees: v.optional(v.number()),
				quests: v.optional(v.number()),
			}),
		),
		avatarUrl: v.optional(v.string()),
		/** Full-body render on a transparent background ("main-raw"). */
		renderUrl: v.optional(v.string()),
		/**
		 * Quests in progress (ids), from Blizzard's profile: as of the
		 * character's last logout, like the rest of it; `syncedAt` is when we
		 * fetched it. Titles and types are in the quests table.
		 */
		quests: v.optional(v.object({ syncedAt: v.number(), ids: v.array(v.number()) })),
		profileSyncedAt: v.optional(v.number()),
		/** 404 from the profile endpoint: under level 10 or not logged out yet. */
		profileMissing: v.optional(v.boolean()),
		/**
		 * Still in the guild as of the last roster sync, and not hidden: listed
		 * as a member. Everything that lists a guild's members goes by this.
		 */
		inRoster: v.boolean(),
		/**
		 * Its player took it off Guildie (Settings → Your characters,
		 * users.setHidden): while set, inRoster stays false, so no roster, feed,
		 * menu or search lists it, and it has no page (for the player too).
		 * Syncs still update it in the background.
		 * `inGuild` is what the roster says meanwhile, so showing it again puts
		 * it back where it belongs. Only the player changes it; syncs keep it.
		 */
		hidden: v.optional(v.object({ at: v.number(), inGuild: v.boolean() })),
		/** The highest level the guild's feed has seen (feed.ts); unset until first seen, so history isn't replayed. */
		feedLevel: v.optional(v.number()),
		/** Dungeons (shared/dungeons.ts keys) whose final boss they've killed, from Blizzard's statistics; unset until first read. */
		clearedDungeons: v.optional(v.array(v.string())),
	})
		.index("by_guild", ["guildId", "inRoster"])
		.index("by_slug", ["flavor", "region", "slug"])
		.index("by_profileSyncedAt", ["inRoster", "profileSyncedAt"]),

	/**
	 * Crafts a player is gathering reagents for (Inventory's "Tracked crafts",
	 * and "You | need 6 more" on reagent tooltips in game): the recipe and how
	 * many to make. Per player, not per character: reagents count across all
	 * their characters' bags and banks. tracking.ts.
	 */
	trackedCrafts: defineTable({
		userId: v.id("users"),
		recipeId: v.number(),
		quantity: v.number(),
		addedAt: v.number(),
	}).index("by_user", ["userId", "recipeId"]),

	/**
	 * Characters the addon uploads that the player hasn't claimed, while
	 * they're worth asking about (unclaimed.ts): Settings → Account lists them
	 * to refresh or forget. `forgotten`: the player said it's gone (deleted, or
	 * not theirs); uploads skip it quietly, and a claim still wins.
	 */
	/**
	 * Where a character was last seen in game, for the guild map
	 * (locations.ts): one row per character, rewritten every couple of
	 * minutes while its player has live sync on in the desktop app. `map`,
	 * `x`, `y`: the position on a world map (shared/worldMap.ts); unset in
	 * dungeons. `guildId`: the character's guild when it was written.
	 */
	characterLocations: defineTable({
		flavor: vFlavor,
		region: vRegion,
		slug: v.string(),
		userId: v.id("users"),
		guildId: v.optional(v.id("guilds")),
		zone: v.optional(v.string()),
		subzone: v.optional(v.string()),
		map: v.optional(v.number()),
		x: v.optional(v.number()),
		y: v.optional(v.number()),
		/** ms, server time. */
		at: v.number(),
	})
		.index("by_slug", ["flavor", "region", "slug"])
		.index("by_guild", ["guildId", "at"])
		.index("by_user", ["userId"]),

	unclaimedCharacters: defineTable({
		userId: v.id("users"),
		/** From the in-game GUID; the same id Battle.net's account list has. */
		blizzardId: v.number(),
		name: v.string(),
		classId: v.optional(v.number()),
		level: v.optional(v.number()),
		/** ms: the addon's last capture of it, i.e. when it was last played. */
		lastPlayedAt: v.number(),
		forgotten: v.optional(v.boolean()),
	}).index("by_user", ["userId", "blizzardId"]),

	/** Characters a person proved they own, via Battle.net's account profile. */
	ownedCharacters: defineTable({
		userId: v.id("users"),
		flavor: vFlavor,
		region: vRegion,
		slug: v.string(),
		blizzardId: v.optional(v.number()),
		name: v.string(),
		level: v.optional(v.number()),
		classId: v.optional(v.number()),
		claimedAt: v.number(),
		/**
		 * Legacy: preferences used to live here, and claims.save rewrote the row
		 * on every sign-in, wiping them. They're in characterPreferences now;
		 * preferences:backfill moves these over and clears them. Read only as a
		 * fallback (preferences.ts preferencesOf); remove once backfilled.
		 */
		statPriority: v.optional(vStatPriority),
		gearPreference: v.optional(vGearPreference),
		dismissedItems: v.optional(v.array(v.number())),
	})
		.index("by_user", ["userId"])
		.index("by_slug", ["flavor", "region", "slug"]),

	/**
	 * What a player chose for one of their characters (preferences.ts). The
	 * player's own: claims come and go with Battle.net (sign-in, someone else
	 * claiming, a character leaving the account) and never touch these, so a
	 * re-claim gets them back. Only the player changes them; nothing deletes
	 * them.
	 */
	characterPreferences: defineTable({
		userId: v.id("users"),
		flavor: vFlavor,
		region: vRegion,
		slug: v.string(),
		/**
		 * The stats this character looks for on gear, if the player chose:
		 * another talent tree's (index in the class), or their own three to
		 * ten with how much each counts next to the first (`tiers`, unset:
		 * Balanced) (shared/statPriority.ts). Unset: from their talents.
		 */
		statPriority: v.optional(vStatPriority),
		/**
		 * Dual spec: which talent group (1 or 2) is the main spec, if the
		 * player chose (unset: group 1, the game's primary). `statPriority`
		 * is the main spec's; `offStatPriority` the other build's, the same
		 * kind of choice. Changing the main spec swaps them, so each stays
		 * with its build.
		 */
		mainSpec: v.optional(v.number()),
		offStatPriority: v.optional(vStatPriority),
		/**
		 * The armor and weapon types this character prefers, if the player
		 * chose (armor and weapon subclass ids): others count less in gear
		 * suggestions, or (strict) aren't suggested (shared/upgrades.ts).
		 */
		gearPreference: v.optional(vGearPreference),
		/**
		 * Items (ids) the player removed from this character's gear
		 * suggestions ("Remove" on Upgrades for me): never suggested for it
		 * again, on the site or in anyone's addon tooltips.
		 */
		dismissedItems: v.optional(v.array(v.number())),
		/**
		 * Shown in the player's sidebar (true) or not (false), if they chose
		 * with the pin on the Account page. Unset: shown from level 5
		 * (shared/characters.ts).
		 */
		sidebar: v.optional(v.boolean()),
		/**
		 * Anyone who can see the character sees its keybinds (true), or only
		 * its player (unset) (convex/keybinds.ts).
		 */
		keybindsPublic: v.optional(v.boolean()),
		updatedAt: v.number(),
	}).index("by_user_slug", ["userId", "flavor", "region", "slug"]),

	/** In-flight "claim my characters" OAuth flows (every region at once). */
	claimRequests: defineTable({
		userId: v.id("users"),
		stateHash: v.string(),
		/** Unused: claims used to be per region. Left optional for rows in flight at deploy. */
		region: v.optional(vRegion),
		/** The app origin that started the flow; the callback returns there. */
		origin: v.string(),
		/** The redirect_uri sent to Battle.net (the gateway's or ours), reused for the code exchange. */
		callbackUrl: v.string(),
		expiresAt: v.number(),
	})
		.index("by_stateHash", ["stateHash"])
		.index("by_user", ["userId"]),

	/** Tokens the desktop app (and the retired helper) uploads addon data with. Only the hash is stored. */
	helperTokens: defineTable({
		userId: v.id("users"),
		tokenHash: v.string(),
		label: v.string(),
		createdAt: v.number(),
		lastUsedAt: v.optional(v.number()),
		/**
		 * The desktop app version on this device and when it last checked in
		 * (helper.takeToasts, about every minute; written at most hourly).
		 * Apps up to 0.4.7 don't say: no version. `liveSync`: its live sync
		 * state then ("receiving", "searching", "stale", "off", ...).
		 */
		appVersion: v.optional(v.string()),
		appSeenAt: v.optional(v.number()),
		liveSync: v.optional(v.string()),
		/**
		 * When this computer last backed up or restored the player's UI
		 * (backups.ts): a newer backup from another computer is mentioned in game.
		 */
		backupSeenAt: v.optional(v.number()),
	})
		.index("by_tokenHash", ["tokenHash"])
		.index("by_user", ["userId"]),

	/**
	 * "Connect the helper" in the browser: the helper shows a short code, the
	 * signed-in player approves it at /helper/connect, and the helper picks up
	 * its token by polling with a secret only it has. Single use, 10 minutes.
	 */
	helperPairings: defineTable({
		code: v.string(),
		pollSecretHash: v.string(),
		/** A name for the device, from the helper (e.g. the PC's name). */
		label: v.string(),
		expiresAt: v.number(),
		/** Set when approved; handed to the helper once, then the row is deleted. */
		token: v.optional(v.string()),
		userId: v.optional(v.id("users")),
		/** The desktop app also wants a signed-in session for its window. */
		wantsSession: v.optional(v.boolean()),
		/** Set when approved (if wanted): a one-time code for desktopSessionCodes. */
		sessionCode: v.optional(v.string()),
		/**
		 * When the app picked up its token. The token and session code are
		 * cleared then, but the row stays until it expires so the Connect page
		 * still says "Connected" instead of "expired".
		 */
		collectedAt: v.optional(v.number()),
	})
		.index("by_code", ["code"])
		.index("by_user", ["userId"]),

	/**
	 * One-time codes the desktop app swaps for a signed-in session in its own
	 * window (auth:signInWithDesktopCode), issued when the player approves the
	 * app in their browser. Five minutes, single use; only the hash is stored.
	 */
	desktopSessionCodes: defineTable({
		codeHash: v.string(),
		userId: v.id("users"),
		expiresAt: v.number(),
	})
		.index("by_codeHash", ["codeHash"])
		.index("by_user", ["userId"]),

	/**
	 * The latest in-game snapshot per character, uploaded by the helper from
	 * the Guildie addon. Each part is shown instead of Blizzard's only while
	 * it's newer (convex/profile.ts). Parts the addon reads separately carry
	 * their own capturedAt; the rest share the snapshot's.
	 */
	addonSnapshots: defineTable({
		userId: v.id("users"),
		flavor: vFlavor,
		region: vRegion,
		slug: v.string(),
		/** Game server time of the snapshot (level, XP, guild, talents), ms. */
		capturedAt: v.number(),
		receivedAt: v.number(),
		/** The payload version it came in (1: level and talents only). */
		version: v.optional(v.number()),
		level: v.optional(v.number()),
		xp: v.optional(v.number()),
		xpMax: v.optional(v.number()),
		/** Gold on hand, in copper. Private: only the character's own player sees it. */
		money: v.optional(v.number()),
		/** When `money` was read, ms. Without it `money` is an older addon's logout read, always 0: ignore it. */
		moneyAt: v.optional(v.number()),
		classToken: v.optional(v.string()),
		raceToken: v.optional(v.string()),
		guild: v.optional(v.object({ name: v.string(), rank: v.optional(v.string()), rankIndex: v.optional(v.number()) })),
		talentTrees: v.array(vTalentTree),
		/** The talent group (1 or 2) `talentTrees` were read from (addon 0.30+); older addons don't say. */
		talentGroup: v.optional(v.number()),
		/**
		 * When the talents were last read successfully (addon 0.19+). A failed
		 * read keeps the last talents and this time; older addons don't send it,
		 * and `capturedAt` stands in.
		 */
		talentsCapturedAt: v.optional(v.number()),
		/** Worn gear with each item's tooltip as the game showed it. */
		equipment: v.optional(
			v.object({ capturedAt: v.number(), averageItemLevel: v.optional(v.number()), items: v.array(vEquippedItem) }),
		),
		/** Professions with skill (Blizzard's skill line ids). */
		professions: v.optional(v.object({ capturedAt: v.number(), list: v.array(vProfession) })),
		/**
		 * Known recipes per profession, as of when its window was last open in
		 * game, matched to the recipes table. `unmatched`: names the catalog
		 * doesn't have; `count`: how many the game listed.
		 */
		recipes: v.optional(
			v.array(
				v.object({
					professionId: v.number(),
					profession: v.string(),
					capturedAt: v.number(),
					recipeIds: v.array(v.number()),
					count: v.number(),
					unmatched: v.number(),
				}),
			),
		),
		/**
		 * Weapon and armor skills the game listed (English names), with the
		 * level they were read at; `proficiencies:audit` checks them against
		 * shared/proficiencies.ts.
		 */
		proficiencies: v.optional(
			v.object({
				capturedAt: v.number(),
				level: v.optional(v.number()),
				skills: v.array(v.string()),
				dualWield: v.optional(v.boolean()),
			}),
		),
		/** The quest log (payload 4): shown instead of Blizzard's quest list while newer (convex/profile.ts). */
		quests: v.optional(v.object({ capturedAt: v.number(), list: v.array(vQuestLogEntry) })),
		/** Additive completion confirmations from the addon; never removed by an older upload. */
		completedQuestIds: v.optional(v.array(v.number())),
		deliveryIds: v.optional(v.array(v.string())),
	})
		.index("by_slug", ["flavor", "region", "slug"])
		.index("by_user", ["userId"]),

	/**
	 * Blizzard's id and name for each class's talent trees, learned from synced
	 * characters (convex/shared/foreverTalents.ts maps talents to trees). Lets
	 * addon uploads use the same tree names as Blizzard's data.
	 */
	talentTreeInfo: defineTable({
		classToken: v.string(),
		treeIndex: v.number(),
		blizzardId: v.number(),
		name: v.string(),
	}).index("by_class_tree", ["classToken", "treeIndex"]),

	/**
	 * Forever's recipes and their reagents, from Blizzard's static data
	 * (recipes.ts). Plus Guildie's own entries for recipes a recipe item
	 * teaches that Blizzard's catalog lacks (`fromItem`: that item; negative
	 * `recipeId`, shared/recipeResearch.ts), until Blizzard adds them.
	 */
	recipes: defineTable({
		recipeId: v.number(),
		fromItem: v.optional(v.number()),
		professionId: v.number(),
		profession: v.string(),
		name: v.string(),
		craftedItemId: v.optional(v.number()),
		reagents: v.array(v.object({ itemId: v.number(), name: v.string(), quantity: v.number() })),
		syncedAt: v.number(),
	})
		.index("by_recipeId", ["recipeId"])
		.index("by_craftedItemId", ["craftedItemId"])
		.index("by_professionId", ["professionId"])
		// Omni search (search.ts).
		.searchIndex("search_name", { searchField: "name" }),

	/**
	 * The skill a trainer asks for to learn a recipe, as the addon read it in
	 * trainer windows (learnLevels.ts; docs/game-data.md, "Learn levels").
	 * The game's files don't have it. One row per recipe, the newest read
	 * wins. `yellow`/`grey`: the recipe's levels (shared/recipeSkills.ts) when
	 * it was read; if a game update changes them, the row is ignored until a
	 * trainer is read again. `seenAt`: game time of the read.
	 */
	recipeLearnLevels: defineTable({
		recipeId: v.number(),
		professionId: v.number(),
		skill: v.number(),
		yellow: v.number(),
		grey: v.number(),
		seenAt: v.number(),
		build: v.optional(v.string()),
		receivedAt: v.number(),
	})
		.index("by_recipeId", ["recipeId"])
		.index("by_professionId", ["professionId"]),

	/** The last trainer read each player's addon sent per profession, so an unchanged one isn't matched again (learnLevels.ts). */
	trainerReads: defineTable({
		userId: v.id("users"),
		professionId: v.number(),
		capturedAt: v.number(),
		build: v.optional(v.string()),
		unavailableShown: v.optional(v.boolean()),
		services: v.number(),
		matched: v.number(),
		receivedAt: v.number(),
	}).index("by_user_profession", ["userId", "professionId"]),

	/**
	 * Recipe items (patterns, plans, formulas...) and what they teach, from
	 * Blizzard's static data (recipeItems.ts, weekly after the recipes).
	 * `recipeId`: the recipe in `recipes` it teaches, unset when we couldn't
	 * match it; `recipeIds`: all of them, when it teaches several (a
	 * cookbook). `rank`: for a rank book (Expert Cookbook), the max skill it
	 * unlocks instead. `skill`: the profession skill it needs to learn.
	 */
	recipeItems: defineTable({
		itemId: v.number(),
		name: v.string(),
		/** Blizzard's quality type ("UNCOMMON") and icon URL, so lists need no items lookups. */
		quality: v.string(),
		icon: v.optional(v.string()),
		professionId: v.number(),
		profession: v.string(),
		skill: v.optional(v.number()),
		recipeId: v.optional(v.number()),
		recipeIds: v.optional(v.array(v.number())),
		rank: v.optional(v.number()),
		syncedAt: v.number(),
	})
		.index("by_itemId", ["itemId"])
		.index("by_recipeId", ["recipeId"])
		.index("by_professionId", ["professionId"]),

	/**
	 * Forever AH's number for each auction house (its house URLs use it
	 * instead of Blizzard's `houseId`, shared/auctions.ts HOUSES), refreshed
	 * from its house list, and how far Guildie's copy of the house has got
	 * (auctionMirror.ts).
	 */
	auctionHouses: defineTable({
		region: vRegion,
		houseId: v.number(),
		houseKey: v.number(),
		/** When Forever AH last read this house from Blizzard (ms). */
		lastSnapshot: v.optional(v.number()),
		checkedAt: v.number(),
		/** The snapshot Guildie's copy is of, once a whole copy is done (ms). */
		mirroredSnapshot: v.optional(v.number()),
		/** Items up for sale in that copy. */
		listedCount: v.optional(v.number()),
		/** Last time a player asked for this house when it isn't one of their guilds' (WANTED_MS). */
		wantedAt: v.optional(v.number()),
	}).index("by_house", ["region", "houseId"]),

	/**
	 * Guildie's copy of the auction houses players use: one row per item per
	 * house, written by the mirror (auctionMirror.ts) only when the item's
	 * numbers change. `listed: false` once it's no longer up. Prices are
	 * copper per unit. Pages read only this.
	 */
	auctionPrices: defineTable({
		region: vRegion,
		houseId: v.number(),
		itemId: v.number(),
		listed: v.boolean(),
		/** The item's name and quality as Forever AH gives them (for search and the list). */
		name: v.optional(v.string()),
		quality: v.optional(v.string()),
		minUnit: v.optional(v.number()),
		p10Unit: v.optional(v.number()),
		medianUnit: v.optional(v.number()),
		quantity: v.optional(v.number()),
		listings: v.optional(v.number()),
		marketValue: v.optional(v.number()),
		changePct: v.optional(v.number()),
		soldPerDay: v.optional(v.number()),
		/** The house snapshot's time (ms) when these numbers last changed. */
		asOf: v.optional(v.number()),
		fetchedAt: v.number(),
	})
		.index("by_house_item", ["region", "houseId", "itemId"])
		.index("by_house_listings", ["region", "houseId", "listed", "listings"])
		.index("by_house_median", ["region", "houseId", "listed", "medianUnit"])
		.index("by_house_change", ["region", "houseId", "listed", "changePct"])
		.index("by_house_name", ["region", "houseId", "listed", "name"])
		.searchIndex("search_name", { searchField: "name", filterFields: ["region", "houseId", "listed"] }),

	/** A copy of one house in progress: the snapshot, how far it's got, and which items were up. */
	auctionRuns: defineTable({
		region: vRegion,
		houseId: v.number(),
		snapshot: v.number(),
		offset: v.number(),
		/** Done reading: the items not seen are being marked as no longer up. */
		sweeping: v.boolean(),
		startedAt: v.number(),
		/** Which chain is copying it (auctionMirror.ts CHAINS); unset is 0. */
		slot: v.optional(v.number()),
	}).index("by_house", ["region", "houseId"]),

	/** The items up for sale in one page of a run (auctionRuns), up to MARKET_PAGE. */
	auctionRunPages: defineTable({
		runId: v.id("auctionRuns"),
		itemIds: v.array(v.number()),
	}).index("by_run", ["runId"]),

	/** One row per chain of the mirror (`slot`, unset is 0): until when it holds the right to call Forever AH. */
	auctionMirror: defineTable({
		slot: v.optional(v.number()),
		leaseUntil: v.number(),
		/** Forever AH failures in a row; the chain waits RETRY_MS after each, and stops after MAX_FAILURES. */
		failures: v.optional(v.number()),
	}),

	/**
	 * Forever items we show: equipped gear, crafted items and reagents. Name,
	 * quality, icon and tooltip from Blizzard's static data (items.ts).
	 */
	items: defineTable({
		itemId: v.number(),
		name: v.string(),
		quality: v.string(),
		/** Icon URL on render.worldofwarcraft.com (56px). */
		icon: v.optional(v.string()),
		/** "Bag", "Cloth", "Two-Hand"...: item subclass, for search. */
		kind: v.optional(v.string()),
		tooltip: v.array(vTooltipLine),
		/**
		 * What it does, from the tooltip ("Use:", "Equip:", set, flavor
		 * text), for omni search (shared/search.ts `itemDescription`).
		 * Optional: items saved before it get it from `items.backfillDescriptions`.
		 */
		description: v.optional(v.string()),
		/** Last looked up, whether or not anything new came back. */
		syncedAt: v.number(),
		/** When `tooltip` was read: from Blizzard's item data, or the logout of the character wearing it. */
		tooltipAt: v.optional(v.number()),
		/** Blizzard's item endpoint 404s on it, so worn gear keeps it current (shared/itemHints.ts). Absent: not known yet. */
		unlisted: v.optional(v.boolean()),
	})
		.index("by_itemId", ["itemId"])
		// The daily refresh, oldest first (items.refreshStale).
		.index("by_syncedAt", ["syncedAt"])
		// Requests → "what do you need?" search.
		.searchIndex("search_name", { searchField: "name" })
		// Omni search (search.ts).
		.searchIndex("search_description", { searchField: "description" }),

	/**
	 * Forever's quests that characters have in progress: title, type
	 * ("Dungeon", "Raid"; most quests have none) and area (a zone, or the
	 * dungeon) from Blizzard's static data (quests.ts). `level` is the quest's
	 * level as the game shows it (Blizzard's API has none; learned from addon
	 * uploads). `partial`: Blizzard's quest endpoint 404'd, so title (and
	 * type, area) are what the game or Blizzard's in-progress list called it.
	 */
	quests: defineTable({
		questId: v.number(),
		title: v.string(),
		type: v.optional(v.string()),
		area: v.optional(v.string()),
		level: v.optional(v.number()),
		minLevel: v.optional(v.number()),
		/** Only these classes can take it (Blizzard's `requirements.classes`). */
		classes: v.optional(v.array(v.number())),
		/** One side only, worked out from the reputations it rewards (dungeons.ts). */
		faction: v.optional(v.union(v.literal("alliance"), v.literal("horde"))),
		/** Items it rewards (all of them, or the ones to choose from). */
		rewardItems: v.optional(v.array(v.number())),
		partial: v.optional(v.boolean()),
		syncedAt: v.number(),
	})
		.index("by_questId", ["questId"])
		// Omni search (search.ts).
		.searchIndex("search_title", { searchField: "title" }),

	/**
	 * A guild's feed (feed.ts): level-ups, first dungeon clears, dungeon
	 * quests turned in, and requests made, claimed and fulfilled. Written as
	 * they're noticed (roster and profile syncs, addon uploads, requests).
	 */
	feedEvents: defineTable({
		guildId: v.id("guilds"),
		at: v.number(),
		kind: v.union(
			v.literal("level"),
			v.literal("dungeon"),
			v.literal("quests"),
			v.literal("request"),
			v.literal("claim"),
			v.literal("fulfilled"),
			v.literal("delivery"),
			v.literal("joined"),
		),
		/** Who it's about (the requester for requests). */
		character: vRequestCharacter,
		/** level: the new level, and the one before. joined: their level on arrival. */
		level: v.optional(v.number()),
		fromLevel: v.optional(v.number()),
		/** dungeon, quests: the dungeon's key. */
		dungeon: v.optional(v.string()),
		questIds: v.optional(v.array(v.number())),
		/** Requests. `other`: who claimed or fulfilled it. */
		requestId: v.optional(v.id("requests")),
		requestKind: v.optional(v.union(v.literal("item"), v.literal("craft"))),
		itemId: v.optional(v.number()),
		quantity: v.optional(v.number()),
		/** An ongoing request ("is collecting Silk Cloth"). */
		ongoing: v.optional(v.boolean()),
		other: v.optional(vRequestCharacter),
		otherName: v.optional(v.string()),
		deliveryMethod: v.optional(v.union(v.literal("mail"), v.literal("trade"))),
		requestCompleted: v.optional(v.boolean()),
	}).index("by_guild", ["guildId", "at"]),

	/**
	 * How many quests a guild member turned in, per profile sync: the newly
	 * completed ids in Blizzard's list (any quest, not only dungeons'), dated
	 * at the character's last logout like the feed's other Blizzard events.
	 * The feed's daily summary sums them (feed.summary).
	 */
	questTurnIns: defineTable({
		guildId: v.id("guilds"),
		characterId: v.id("characters"),
		at: v.number(),
		count: v.number(),
	}).index("by_guild", ["guildId", "at"]),

	/**
	 * Reactions to feed events (feedReactions.ts), by a guild member: one row
	 * per player, event and reaction. A grouped row on the page ("14 members
	 * cleared Wailing Caverns") is many events; reacting to it adds a row on
	 * one of them, and the page counts each player once per reaction across
	 * the group. `eventAt` copies the event's time so the feed reads a page's
	 * reactions with one range.
	 */
	feedReactions: defineTable({
		guildId: v.id("guilds"),
		eventId: v.id("feedEvents"),
		eventAt: v.number(),
		userId: v.id("users"),
		/** Who they reacted as: their highest-level character in the guild then. */
		character: vRequestCharacter,
		reaction: v.union(...REACTIONS.map((r) => v.literal(r))),
		at: v.number(),
	})
		.index("by_guild", ["guildId", "eventAt"])
		.index("by_user_event", ["userId", "eventId"]),

	/**
	 * Each dungeon's quests (shared/dungeons.ts), from Blizzard's quest areas:
	 * the ones Blizzard types "Dungeon". Weekly (dungeons.ts).
	 */
	dungeonQuests: defineTable({
		key: v.string(),
		questIds: v.array(v.number()),
		syncedAt: v.number(),
	}).index("by_key", ["key"]),

	/**
	 * Quests a character has turned in, from Blizzard's profile (as of its last
	 * logout), with the profile sync. Its own table: the list runs to
	 * thousands, and most reads of characters don't need it.
	 */
	completedQuests: defineTable({
		characterId: v.id("characters"),
		ids: v.array(v.number()),
		syncedAt: v.number(),
	}).index("by_character", ["characterId"]),

	/**
	 * Each talent tree's layout, from Blizzard's talent-tree data (talents.ts).
	 * `specId` is the id characters' talentTrees use.
	 */
	talentLayouts: defineTable({
		specId: v.number(),
		classId: v.number(),
		name: v.string(),
		nodes: v.array(
			v.object({
				/** TraitDefinition id: matches characters' talents[].id. */
				talentId: v.number(),
				name: v.string(),
				row: v.number(),
				col: v.number(),
				maxRank: v.number(),
				icon: v.optional(v.string()),
				/** Talents that need this one (arrows point to them). */
				unlocks: v.array(v.number()),
				/** Description per rank. */
				ranks: v.array(v.string()),
			}),
		),
		syncedAt: v.number(),
	})
		.index("by_specId", ["specId"])
		.index("by_classId", ["classId"]),

	/**
	 * Each character's bags and last bank read, from the Guildie addon (payload
	 * version 3). Private: only its own player sees it (Inventory,
	 * convex/inventory.ts), and it tells them, for their own craft requests,
	 * whether they have the reagents (convex/requests.ts). The one thing
	 * guildmates see: recipe items held unlearned for a profession the
	 * character has (recipeItems.ts heldUnlearned). Item id → count.
	 */
	inventories: defineTable({
		userId: v.id("users"),
		flavor: vFlavor,
		region: vRegion,
		slug: v.string(),
		bags: v.optional(v.object({ capturedAt: v.number(), items: v.array(vItemCount) })),
		/** The bank as of the last time it was open in game. */
		bank: v.optional(v.object({ capturedAt: v.number(), items: v.array(vItemCount) })),
		receivedAt: v.number(),
	})
		.index("by_slug", ["flavor", "region", "slug"])
		.index("by_user", ["userId"]),

	/**
	 * Each character's keybinds from the Guildie addon: every bound key and,
	 * for action bar keys, what they cast (shared/keybinds.ts). Only its
	 * player sees them unless they make them public
	 * (characterPreferences.keybindsPublic, convex/keybinds.ts).
	 */
	characterKeybinds: defineTable({
		userId: v.id("users"),
		flavor: vFlavor,
		region: vRegion,
		slug: v.string(),
		capturedAt: v.number(),
		/** The game's binding set: 1 account-wide, 2 this character's own. */
		set: v.optional(v.number()),
		list: v.array(
			v.object({
				key: v.string(),
				command: v.string(),
				label: v.optional(v.string()),
				category: v.optional(v.string()),
				action: v.optional(
					v.object({
						type: v.string(),
						id: v.optional(v.number()),
						name: v.optional(v.string()),
						icon: v.optional(v.string()),
					}),
				),
			}),
		),
		receivedAt: v.number(),
	})
		.index("by_slug", ["flavor", "region", "slug"])
		.index("by_user", ["userId"]),

	/**
	 * Guild requests: a member asks for an item or a craft, a guildmate claims
	 * it, the requester marks it done. Only the guild's signed-in members see
	 * them. Rules: convex/shared/requests.ts.
	 */
	/**
	 * What happened to a player's requests, for the site's inbox, the Windows
	 * app and the addon (convex/notifications.ts). Pruned after 60 days.
	 */
	notifications: defineTable({
		userId: v.id("users"),
		guildId: v.id("guilds"),
		kind: v.union(
			v.literal("craftClaimed"),
			v.literal("craftSent"),
			v.literal("requestDone"),
			v.literal("requestExpired"),
			v.literal("craftAsked"),
			v.literal("craftAccepted"),
			v.literal("craftDeclined"),
			v.literal("askLapsed"),
			v.literal("craftWithdrawn"),
			v.literal("craftBackedOut"),
			v.literal("itemsMailed"),
			v.literal("rosterPending"),
			v.literal("rosterJoined"),
		),
		requestId: v.optional(v.id("requests")),
		/** Who did it, when someone did; for roster kinds, the player's own character. */
		actor: v.optional(vRequestCharacter),
		/** Written once, when it happened: "Miller will craft your Silk Bandage ×2". */
		text: v.string(),
		/** Where it leads on the site: a path. */
		link: v.string(),
		at: v.number(),
		readAt: v.optional(v.number()),
		/** A desktop app showed it (or skipped it: not a desktop kind). */
		toastedAt: v.optional(v.number()),
	})
		.index("by_user", ["userId", "at"])
		.index("by_user_read", ["userId", "readAt", "at"])
		.index("by_user_toast", ["userId", "toastedAt", "at"])
		.index("by_at", ["at"]),

	requestDeliveryEvents: defineTable({
		// Optional for compatibility with receipts stored before participant snapshots.
		guildId: v.optional(v.id("guilds")),
		reporterGuid: v.optional(v.string()),
		itemId: v.optional(v.number()),
		method: v.optional(v.union(v.literal("mail"), v.literal("trade"))),
		sender: v.optional(vDeliveryParticipant),
		recipient: v.optional(vDeliveryParticipant),
		characterId: v.id("characters"),
		eventId: v.string(),
		requestId: v.id("requests"),
		kind: v.string(),
		quantity: v.number(),
		at: v.number(),
		/** Why the report didn't count (shared/requests.ts, DeliveryRejection); none when it did. */
		rejected: v.optional(v.string()),
	}).index("by_character_event", ["characterId", "eventId"]),

	requests: defineTable({
		guildId: v.id("guilds"),
		/** The requester, and the character they asked as. */
		userId: v.id("users"),
		character: vRequestCharacter,
		kind: v.union(v.literal("item"), v.literal("craft")),
		/** The item wanted, or the crafted item (none for enchants). */
		itemId: v.optional(v.number()),
		recipeId: v.optional(v.number()),
		/** 0 for ongoing requests (no amount). */
		quantity: v.number(),
		receivedQuantity: v.optional(v.number()),
		sentQuantity: v.optional(v.number()),
		/** What counts toward `quantity`: per sender, the larger of what they sent and what arrived from them (shared/requests.ts, deliveryProgress). */
		deliveredQuantity: v.optional(v.number()),
		/** Closed because deliveries filled it (not marked done), so a return can reopen it. */
		doneByDeliveries: v.optional(v.boolean()),
		senders: v.optional(
			v.array(v.object({ name: v.string(), slug: v.optional(v.string()), sent: v.number(), received: v.number() })),
		),
		note: v.optional(v.string()),
		/**
		 * Ongoing ("send me any you have"): items only, never claimed, closes
		 * as expired at `until` (2 weeks to 3 months after it was set).
		 */
		ongoing: v.optional(v.boolean()),
		until: v.optional(v.number()),
		status: v.union(
			v.literal("open"),
			v.literal("claimed"),
			v.literal("done"),
			v.literal("cancelled"),
			v.literal("expired"),
		),
		/** Crafts: the guildmate asked to craft it, until they accept or decline (or it lapses after 7 days). */
		ask: v.optional(
			v.object({
				userId: v.id("users"),
				character: vRequestCharacter,
				askedAt: v.number(),
			}),
		),
		/** Crafts: how the last ask ended when it didn't end in a craft ("Miller declined"). */
		lastAsk: v.optional(
			v.object({
				character: vRequestCharacter,
				outcome: v.union(v.literal("declined"), v.literal("lapsed"), v.literal("backedOut")),
				at: v.number(),
			}),
		),
		/** The crafter who accepted (crafts), or an item claim from before claims ended. */
		claim: v.optional(
			v.object({
				userId: v.id("users"),
				character: vRequestCharacter,
				claimedAt: v.number(),
				/** The claimant says it's in the mail (or traded); the requester confirms with done. */
				sentAt: v.optional(v.number()),
			}),
		),
		/**
		 * Crafts: mats delivered to the crafter per reagent, as the requester's
		 * addon saw them sent and as the crafter's saw them arrive. Progress is
		 * the larger (shared/requests.ts matsProgress).
		 */
		matsSent: v.optional(v.array(v.object({ itemId: v.number(), quantity: v.number() }))),
		matsReceived: v.optional(v.array(v.object({ itemId: v.number(), quantity: v.number() }))),
		/** Crafts: how we know the requester has the reagents (shared/requests.ts, MatsState). */
		mats: v.optional(
			v.object({
				state: v.union(v.literal("inventory"), v.literal("declared"), v.literal("missing")),
				/** "I have the mats" ticked. */
				declared: v.boolean(),
				/** The scan the inventory check used. */
				checkedAt: v.optional(v.number()),
			}),
		),
		createdAt: v.number(),
		lastActivityAt: v.number(),
		closedAt: v.optional(v.number()),
	})
		.index("by_guild_status", ["guildId", "status"])
		.index("by_user_status", ["userId", "status"])
		.index("by_status_activity", ["status", "lastActivityAt"])
		.index("by_status_until", ["status", "until"])
		// Crafts asked of a player, and crafts they accepted.
		.index("by_asked", ["ask.userId", "status"])
		.index("by_claimant", ["claim.userId", "status"]),

	/** Cached client-credentials tokens for the Blizzard API. */
	apiTokens: defineTable({
		region: vRegion,
		token: v.string(),
		expiresAt: v.number(),
	}).index("by_region", ["region"]),

	/**
	 * AI apps (Claude, ChatGPT...) connected through the MCP server (apps/mcp,
	 * docs/mcp.md). The Worker holds the OAuth tokens; every tool call names
	 * one of these, so deleting it (Settings → Account) cuts the app off at once.
	 */
	aiConnections: defineTable({
		userId: v.id("users"),
		/** The app's name as it registered itself (not verified), and where its tokens go. */
		client: v.string(),
		redirectHost: v.string(),
		createdAt: v.number(),
		lastUsedAt: v.optional(v.number()),
		/**
		 * The player let it change their characters' stat priority and gear
		 * preferences (OAuth scope guildie:write). Unset: read only, like every
		 * connection made before writing existed.
		 */
		canWrite: v.optional(v.boolean()),
		/**
		 * The player let it act for them in their guilds: make, answer and
		 * close requests, track crafts, mark notifications read (OAuth scope
		 * guildie:act). Unset for connections made before that existed.
		 */
		canAct: v.optional(v.boolean()),
	}).index("by_user", ["userId"]),

	/**
	 * One-time codes for the hop back from the site to the MCP Worker after the
	 * player confirms who they are (mcp.ts). Five minutes, single use, bound to
	 * the Worker's state; only hashes are stored.
	 */
	aiConnectCodes: defineTable({
		codeHash: v.string(),
		stateHash: v.string(),
		userId: v.id("users"),
		client: v.string(),
		redirectHost: v.string(),
		expiresAt: v.number(),
	})
		.index("by_codeHash", ["codeHash"])
		.index("by_user", ["userId"]),

	/**
	 * The addons a player runs in game, account-wide, and who may see them
	 * (convex/addons.ts). Opt in: `share` is the player's own choice and only
	 * they change it (Settings → Account); uploads only ever write the list,
	 * and only while `share` isn't "none". Choosing "none" deletes the list.
	 * The list is every addon in the player's reads that count
	 * (playerAddonReads), worked out again whenever those change.
	 */
	playerAddons: defineTable({
		userId: v.id("users"),
		share: vAddonShare,
		/** Game time (ms) of the newest read in it. */
		capturedAt: v.optional(v.number()),
		receivedAt: v.optional(v.number()),
		/**
		 * Running addons only: folder name, the .toc title when it differs,
		 * version, and from addon 0.20 its description (`## Notes`) and
		 * CurseForge project (`## X-Curse-Project-ID`).
		 */
		list: v.optional(v.array(vAddonEntry)),
	}).index("by_user", ["userId"]),

	/**
	 * What playerAddons.list is made of: the addons each character had running
	 * on each computer, so a second computer adds to the list instead of
	 * replacing it. Kept like it: only while the player shares, deleted with
	 * it, and a computer's go when it's disconnected. Only the player sees
	 * which computer an addon is on.
	 */
	playerAddonReads: defineTable({
		userId: v.id("users"),
		/** The computer. Neither is set on the list from before computers were told apart. */
		tokenId: v.optional(v.id("helperTokens")),
		/** Its name then (helperTokens.label), to know it again after signing in anew. */
		label: v.optional(v.string()),
		/** The character, "region/slug". */
		character: v.optional(v.string()),
		capturedAt: v.number(),
		receivedAt: v.number(),
		list: v.array(vAddonEntry),
	}).index("by_user", ["userId"]),

	/**
	 * CurseForge projects of the addons players run (convex/addonCatalog.ts):
	 * name, summary, logo, link and categories, looked up by the project ID an
	 * addon's .toc carries. Public data, refreshed weekly. `missing` when
	 * CurseForge doesn't have the ID (asked again after a while).
	 */
	addonCatalog: defineTable({
		curseId: v.number(),
		name: v.optional(v.string()),
		summary: v.optional(v.string()),
		logo: v.optional(v.string()),
		url: v.optional(v.string()),
		categories: v.optional(v.array(v.string())),
		missing: v.optional(v.boolean()),
		fetchedAt: v.number(),
	}).index("by_curseId", ["curseId"]),

	/**
	 * Which CurseForge project an addon folder belongs to, from the folders in
	 * the latest files of CurseForge's popular WoW projects (addonCatalog.ts
	 * syncPopular, weekly). For addons whose .toc carries no project ID; an ID
	 * in the .toc wins. `folder` is lowercase.
	 */
	addonFolders: defineTable({
		folder: v.string(),
		curseId: v.number(),
		fetchedAt: v.number(),
	}).index("by_folder", ["folder"]),

	/**
	 * UI backups (backups.ts): a player's WoW: Forever UI and addon settings
	 * from one WoW account folder on one computer, uploaded by the Windows
	 * app. The file itself is in R2 (`guildie-backups`, private) at `key`;
	 * this is the list. `pending` until the upload is confirmed. Private to
	 * the player; never shown to anyone else.
	 */
	uiBackups: defineTable({
		userId: v.id("users"),
		/** The computer (its app token; the token may be gone since) and its label then. */
		tokenId: v.id("helperTokens"),
		computer: v.string(),
		/** The WoW account folder (WTF/Account/<this>). */
		wowAccount: v.string(),
		key: v.string(),
		status: v.union(v.literal("pending"), v.literal("ready")),
		size: v.number(),
		sha256: v.string(),
		fileCount: v.number(),
		/** Character folders inside ("<realm>/<name>"), for restoring one character. */
		characters: v.array(v.string()),
		/** What was left out ("Auctionator: AUCTIONATOR_PRICE_DATABASE"), so the page can say. */
		skipped: v.array(v.string()),
		createdAt: v.number(),
	})
		.index("by_user", ["userId", "createdAt"])
		.index("by_user_account", ["userId", "wowAccount", "createdAt"]),
});
