import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { blizzardIdFromGuid } from "./addonPayload";
import { access } from "./guilds";
import { tokenOwner } from "./helper";
import { vRegion } from "./schema";
import { POSITION_MAPS } from "./shared/worldMap";
import { requireUserId } from "./users";

// The guild map: where guildmates are in game. The Windows app sends the
// player's position every couple of minutes while live sync reads the game
// (apps/desktop connection.ts sendLocation, from the addon's live record);
// guildmates see it on the guild's Map page. On unless the player hides it
// (Settings → Account → Privacy, users.hideLocation). Players without live
// sync aren't on the map; the page tells the viewer why they aren't (whyNotOnMap).

/** One write per character per this long, whatever the app sends. */
const MIN_INTERVAL_MS = 30_000;

const text = (value: string | undefined) => value?.trim().slice(0, 64) || undefined;

/** POST /api/helper/location: where the token owner's character is now. */
export const report = mutation({
	args: {
		token: v.string(),
		guid: v.string(),
		zone: v.optional(v.string()),
		subzone: v.optional(v.string()),
		map: v.optional(v.number()),
		x: v.optional(v.number()),
		y: v.optional(v.number()),
	},
	handler: async (ctx, args) => {
		const owner = await tokenOwner(ctx, args.token);
		if (!owner) throw new ConvexError("Unknown or revoked token");
		const user = await ctx.db.get(owner.userId);
		if (!user || user.hideLocation) return { saved: false };
		const blizzardId = blizzardIdFromGuid(args.guid);
		if (blizzardId === undefined) return { saved: false };
		const owned = (
			await ctx.db
				.query("ownedCharacters")
				.withIndex("by_user", (q) => q.eq("userId", owner.userId))
				.collect()
		).find((o) => o.blizzardId === blizzardId);
		if (!owned) return { saved: false };

		const now = Date.now();
		const key = { flavor: owned.flavor, region: owned.region, slug: owned.slug };
		const existing = await ctx.db
			.query("characterLocations")
			.withIndex("by_slug", (q) => q.eq("flavor", key.flavor).eq("region", key.region).eq("slug", key.slug))
			.unique();
		if (existing && now - existing.at < MIN_INTERVAL_MS) return { saved: false };
		const character = await ctx.db
			.query("characters")
			.withIndex("by_slug", (q) => q.eq("flavor", key.flavor).eq("region", key.region).eq("slug", key.slug))
			.first();
		const onMap =
			args.map !== undefined &&
			POSITION_MAPS.has(args.map) &&
			args.x !== undefined &&
			args.y !== undefined &&
			args.x >= 0 &&
			args.x <= 1 &&
			args.y >= 0 &&
			args.y <= 1;
		const row = {
			...key,
			userId: owner.userId,
			guildId: character?.guildId,
			zone: text(args.zone),
			subzone: text(args.subzone),
			map: onMap ? args.map : undefined,
			x: onMap ? args.x : undefined,
			y: onMap ? args.y : undefined,
			at: now,
		};
		if (existing) await ctx.db.replace(existing._id, row);
		else await ctx.db.insert("characterLocations", row);
		return { saved: true };
	},
});

/**
 * The guild's members where they were last seen, newest first: members only.
 * Characters out of the roster (left, hidden from Guildie) and players who
 * hide their location are left out. The page decides what's too old to show.
 */
export const forGuild = query({
	args: { region: vRegion, slug: v.string() },
	handler: async (ctx, { region, slug }) => {
		const guild = await ctx.db
			.query("guilds")
			.withIndex("by_key", (q) => q.eq("flavor", "forever").eq("region", region).eq("slug", slug))
			.unique();
		if (!guild) return null;
		if (!(await access(ctx, guild)).isMember) return { hidden: true as const };
		const viewerId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		const rows = await ctx.db
			.query("characterLocations")
			.withIndex("by_guild", (q) => q.eq("guildId", guild._id))
			.order("desc")
			.take(500);
		const userIds = [...new Set(rows.map((r) => r.userId))];
		const [userDocs, charDocs] = await Promise.all([
			Promise.all(userIds.map((id) => ctx.db.get(id))),
			Promise.all(
				rows.map((row) =>
					ctx.db
						.query("characters")
						.withIndex("by_slug", (q) => q.eq("flavor", row.flavor).eq("region", row.region).eq("slug", row.slug))
						.first(),
				),
			),
		]);
		const now = Date.now();
		const users = new Map<Id<"users">, Doc<"users"> | null>(userIds.map((id, i) => [id, userDocs[i]]));
		const people = [];
		for (const [i, row] of rows.entries()) {
			if (users.get(row.userId)?.hideLocation) continue;
			const c = charDocs[i];
			if (!c?.inRoster || c.guildId !== guild._id) continue;
			people.push({
				slug: c.slug,
				name: c.name,
				surname: c.surname,
				classId: c.classId,
				level: c.level,
				avatarUrl: c.avatarUrl,
				zone: row.zone,
				subzone: row.subzone,
				map: row.map,
				x: row.x,
				y: row.y,
				at: row.at,
			});
		}
		const mine = viewerId !== null && rows.some((r) => r.userId === viewerId && now - r.at < HINT_SEEN_MS);
		return { hidden: false as const, people, hint: mine || !viewerId ? null : await whyNotOnMap(ctx, viewerId) };
	},
});

/** Seen on the map within this long: no hint for the viewer. */
const HINT_SEEN_MS = 24 * 3600_000;
/** Live sync states (desktop live-pixels.ts PixelStatus) that need nothing from the player. */
const LIVE_READY = new Set(["receiving", "waiting", "waiting-game", "calibrating"]);
/** A device counts as in use if it checked in or uploaded this recently. */
const DEVICE_RECENT_MS = 14 * 24 * 3600_000;

/**
 * Why the viewer isn't on the guild map, from their Windows app devices
 * (helperTokens: version and live sync state, helper.takeToasts):
 * - "hidden": they hide their location.
 * - "app": no app in use.
 * - "restart": an app older than 0.4.4, which may be holding an update until it restarts.
 * - "live-off": live sync is off, in the app or the addon.
 * - "live-stuck": live sync is on but can't find or read the square.
 * null when an app reads the game, or will once it's in front: they'll show up as they play.
 */
async function whyNotOnMap(ctx: QueryCtx, userId: Id<"users">) {
	const user = await ctx.db.get(userId);
	if (user?.hideLocation) return "hidden" as const;
	const now = Date.now();
	const devices = (
		await ctx.db
			.query("helperTokens")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.collect()
	).filter((t) => now - Math.max(t.appSeenAt ?? 0, t.lastUsedAt ?? 0) < DEVICE_RECENT_MS);
	if (!devices.length) return "app" as const;
	const current = devices.filter((t) => t.appVersion);
	if (current.some((t) => LIVE_READY.has(t.liveSync ?? ""))) return null;
	if (!current.length) return "restart" as const;
	// "stopped": capture waits for the addon's live setting, saved at /reload.
	if (current.every((t) => t.liveSync === "off" || t.liveSync === "stopped")) return "live-off" as const;
	return "live-stuck" as const;
}

/** Account page: show or hide where my characters are on the guild map. Hiding forgets where they were. */
export const setHidden = mutation({
	args: { hide: v.boolean() },
	handler: async (ctx, { hide }) => {
		const userId = await requireUserId(ctx);
		await ctx.db.patch(userId, { hideLocation: hide || undefined });
		if (!hide) return;
		const rows = await ctx.db
			.query("characterLocations")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.collect();
		for (const row of rows) await ctx.db.delete(row._id);
	},
});
