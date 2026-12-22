/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as addonCatalog from "../addonCatalog.js";
import type * as addonPayload from "../addonPayload.js";
import type * as addonView from "../addonView.js";
import type * as addons from "../addons.js";
import type * as auctionMirror from "../auctionMirror.js";
import type * as auctions from "../auctions.js";
import type * as auth from "../auth.js";
import type * as authBattlenet from "../authBattlenet.js";
import type * as authGateway from "../authGateway.js";
import type * as backups from "../backups.js";
import type * as blizzard from "../blizzard.js";
import type * as buildSite from "../buildSite.js";
import type * as claimRegions from "../claimRegions.js";
import type * as claims from "../claims.js";
import type * as crafting from "../crafting.js";
import type * as crons from "../crons.js";
import type * as dev from "../dev.js";
import type * as dungeons from "../dungeons.js";
import type * as feed from "../feed.js";
import type * as feedReactions from "../feedReactions.js";
import type * as guilds from "../guilds.js";
import type * as helper from "../helper.js";
import type * as http from "../http.js";
import type * as inventory from "../inventory.js";
import type * as items from "../items.js";
import type * as keybinds from "../keybinds.js";
import type * as learnLevels from "../learnLevels.js";
import type * as liveMine from "../liveMine.js";
import type * as locations from "../locations.js";
import type * as maintainers from "../maintainers.js";
import type * as mcp from "../mcp.js";
import type * as mcpActions from "../mcpActions.js";
import type * as mcpAuctions from "../mcpAuctions.js";
import type * as mcpGuild from "../mcpGuild.js";
import type * as mcpPlayer from "../mcpPlayer.js";
import type * as notifications from "../notifications.js";
import type * as origins from "../origins.js";
import type * as pending from "../pending.js";
import type * as preferences from "../preferences.js";
import type * as proficiencies from "../proficiencies.js";
import type * as profile from "../profile.js";
import type * as quests from "../quests.js";
import type * as reagentProgress from "../reagentProgress.js";
import type * as reagentSuggestions from "../reagentSuggestions.js";
import type * as recipeItems from "../recipeItems.js";
import type * as recipes from "../recipes.js";
import type * as requests from "../requests.js";
import type * as sample from "../sample.js";
import type * as search from "../search.js";
import type * as shared_account from "../shared/account.js";
import type * as shared_addons from "../shared/addons.js";
import type * as shared_auctions from "../shared/auctions.js";
import type * as shared_backups from "../shared/backups.js";
import type * as shared_characters from "../shared/characters.js";
import type * as shared_craftGroups from "../shared/craftGroups.js";
import type * as shared_dungeonQuests from "../shared/dungeonQuests.js";
import type * as shared_dungeonResources from "../shared/dungeonResources.js";
import type * as shared_dungeons from "../shared/dungeons.js";
import type * as shared_fishing from "../shared/fishing.js";
import type * as shared_foreverTalents from "../shared/foreverTalents.js";
import type * as shared_gathering from "../shared/gathering.js";
import type * as shared_itemCategories from "../shared/itemCategories.js";
import type * as shared_itemHints from "../shared/itemHints.js";
import type * as shared_itemInfo from "../shared/itemInfo.js";
import type * as shared_keybinds from "../shared/keybinds.js";
import type * as shared_mapHint from "../shared/mapHint.js";
import type * as shared_mcpText from "../shared/mcpText.js";
import type * as shared_notifications from "../shared/notifications.js";
import type * as shared_proficiencies from "../shared/proficiencies.js";
import type * as shared_questLevels from "../shared/questLevels.js";
import type * as shared_quests from "../shared/quests.js";
import type * as shared_r2Sign from "../shared/r2Sign.js";
import type * as shared_reactions from "../shared/reactions.js";
import type * as shared_recipeResearch from "../shared/recipeResearch.js";
import type * as shared_recipeSkills from "../shared/recipeSkills.js";
import type * as shared_recipeStatus from "../shared/recipeStatus.js";
import type * as shared_requests from "../shared/requests.js";
import type * as shared_search from "../shared/search.js";
import type * as shared_statPriority from "../shared/statPriority.js";
import type * as shared_upgrades from "../shared/upgrades.js";
import type * as shared_weights from "../shared/weights.js";
import type * as shared_worldMap from "../shared/worldMap.js";
import type * as shared_wow from "../shared/wow.js";
import type * as sources from "../sources.js";
import type * as statPriority from "../statPriority.js";
import type * as sync from "../sync.js";
import type * as talents from "../talents.js";
import type * as tracking from "../tracking.js";
import type * as unclaimed from "../unclaimed.js";
import type * as upgradeProfiles from "../upgradeProfiles.js";
import type * as users from "../users.js";
import type * as viewPrefs from "../viewPrefs.js";
import type * as waylaidUse from "../waylaidUse.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  addonCatalog: typeof addonCatalog;
  addonPayload: typeof addonPayload;
  addonView: typeof addonView;
  addons: typeof addons;
  auctionMirror: typeof auctionMirror;
  auctions: typeof auctions;
  auth: typeof auth;
  authBattlenet: typeof authBattlenet;
  authGateway: typeof authGateway;
  backups: typeof backups;
  blizzard: typeof blizzard;
  buildSite: typeof buildSite;
  claimRegions: typeof claimRegions;
  claims: typeof claims;
  crafting: typeof crafting;
  crons: typeof crons;
  dev: typeof dev;
  dungeons: typeof dungeons;
  feed: typeof feed;
  feedReactions: typeof feedReactions;
  guilds: typeof guilds;
  helper: typeof helper;
  http: typeof http;
  inventory: typeof inventory;
  items: typeof items;
  keybinds: typeof keybinds;
  learnLevels: typeof learnLevels;
  liveMine: typeof liveMine;
  locations: typeof locations;
  maintainers: typeof maintainers;
  mcp: typeof mcp;
  mcpActions: typeof mcpActions;
  mcpAuctions: typeof mcpAuctions;
  mcpGuild: typeof mcpGuild;
  mcpPlayer: typeof mcpPlayer;
  notifications: typeof notifications;
  origins: typeof origins;
  pending: typeof pending;
  preferences: typeof preferences;
  proficiencies: typeof proficiencies;
  profile: typeof profile;
  quests: typeof quests;
  reagentProgress: typeof reagentProgress;
  reagentSuggestions: typeof reagentSuggestions;
  recipeItems: typeof recipeItems;
  recipes: typeof recipes;
  requests: typeof requests;
  sample: typeof sample;
  search: typeof search;
  "shared/account": typeof shared_account;
  "shared/addons": typeof shared_addons;
  "shared/auctions": typeof shared_auctions;
  "shared/backups": typeof shared_backups;
  "shared/characters": typeof shared_characters;
  "shared/craftGroups": typeof shared_craftGroups;
  "shared/dungeonQuests": typeof shared_dungeonQuests;
  "shared/dungeonResources": typeof shared_dungeonResources;
  "shared/dungeons": typeof shared_dungeons;
  "shared/fishing": typeof shared_fishing;
  "shared/foreverTalents": typeof shared_foreverTalents;
  "shared/gathering": typeof shared_gathering;
  "shared/itemCategories": typeof shared_itemCategories;
  "shared/itemHints": typeof shared_itemHints;
  "shared/itemInfo": typeof shared_itemInfo;
  "shared/keybinds": typeof shared_keybinds;
  "shared/mapHint": typeof shared_mapHint;
  "shared/mcpText": typeof shared_mcpText;
  "shared/notifications": typeof shared_notifications;
  "shared/proficiencies": typeof shared_proficiencies;
  "shared/questLevels": typeof shared_questLevels;
  "shared/quests": typeof shared_quests;
  "shared/r2Sign": typeof shared_r2Sign;
  "shared/reactions": typeof shared_reactions;
  "shared/recipeResearch": typeof shared_recipeResearch;
  "shared/recipeSkills": typeof shared_recipeSkills;
  "shared/recipeStatus": typeof shared_recipeStatus;
  "shared/requests": typeof shared_requests;
  "shared/search": typeof shared_search;
  "shared/statPriority": typeof shared_statPriority;
  "shared/upgrades": typeof shared_upgrades;
  "shared/weights": typeof shared_weights;
  "shared/worldMap": typeof shared_worldMap;
  "shared/wow": typeof shared_wow;
  sources: typeof sources;
  statPriority: typeof statPriority;
  sync: typeof sync;
  talents: typeof talents;
  tracking: typeof tracking;
  unclaimed: typeof unclaimed;
  upgradeProfiles: typeof upgradeProfiles;
  users: typeof users;
  viewPrefs: typeof viewPrefs;
  waylaidUse: typeof waylaidUse;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authBattlenet: import("@convex-dev/auth/components/oauth/_generated/component.js").ComponentApi<"authBattlenet">;
  authAnonymous: import("@convex-dev/auth/components/anonymous/_generated/component.js").ComponentApi<"authAnonymous">;
};
