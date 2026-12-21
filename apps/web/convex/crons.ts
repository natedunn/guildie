import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("sync guild rosters", { hours: 1 }, internal.sync.syncAll, {});

// Guildie's copy of the auction houses players use, from Forever AH (auctionMirror.ts).
crons.interval("mirror auction houses", { minutes: 10 }, internal.auctionMirror.tick, {});
crons.weekly(
	"sync recipe catalog",
	{ dayOfWeek: "tuesday", hourUTC: 9, minuteUTC: 0 },
	internal.recipes.syncCatalog,
	{},
);

// Guild requests with no activity for 30 days close as expired (requests.ts).
crons.daily("expire stale requests", { hourUTC: 8, minuteUTC: 30 }, internal.requests.expireStale, {});

// Notifications older than 60 days go (notifications.ts).
crons.daily("prune notifications", { hourUTC: 8, minuteUTC: 45 }, internal.notifications.prune, {});

crons.daily("backfill item names and icons", { hourUTC: 10, minuteUTC: 30 }, internal.items.backfill, {});

// Items saved over a month ago, looked up again so hotfixes reach them (items.ts).
crons.daily("refresh old items", { hourUTC: 10, minuteUTC: 45 }, internal.items.refreshStale, {});

crons.daily("backfill quest titles", { hourUTC: 11, minuteUTC: 0 }, internal.quests.backfill, {});

crons.weekly(
	"sync dungeon quests",
	{ dayOfWeek: "tuesday", hourUTC: 10, minuteUTC: 0 },
	internal.dungeons.syncQuests,
	{},
);

// CurseForge names, icons and links for the addons players run (addonCatalog.ts).
crons.daily("refresh addon catalog", { hourUTC: 11, minuteUTC: 30 }, internal.addonCatalog.refresh, {});

// Which CurseForge project each addon folder is, for addons without an ID in their .toc.
crons.weekly(
	"sync popular addons",
	{ dayOfWeek: "wednesday", hourUTC: 11, minuteUTC: 15 },
	internal.addonCatalog.syncPopular,
	{},
);

export default crons;
