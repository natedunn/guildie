import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server";
import {
	CHANNELS,
	GAME_WINDOW_MS,
	isRosterKind,
	KEEP_MS,
	type NotificationKind,
	notificationSince,
	notificationText,
	TOAST_WINDOW_MS,
} from "./shared/notifications";

// Notifications: things that happened to a player's requests, for the site's
// inbox, the Windows app (a system notification, helper.takeToasts) and the
// addon (a chat line at login, GuildieData.notifications). Each is written
// once, with its text, when it happens.

type Actor = { name: string; slug: string; classId: number };

/** "Silk Bandage ×2", "20 Silk Cloth": what a request is for, in a sentence. */
async function requestName(ctx: QueryCtx, r: Doc<"requests">) {
	const item =
		r.itemId === undefined
			? null
			: await ctx.db
					.query("items")
					.withIndex("by_itemId", (q) => q.eq("itemId", r.itemId as number))
					.first();
	const recipe =
		item || r.recipeId === undefined
			? null
			: await ctx.db
					.query("recipes")
					.withIndex("by_recipeId", (q) => q.eq("recipeId", r.recipeId as number))
					.first();
	const name = item?.name ?? recipe?.name ?? (r.itemId ? `item ${r.itemId}` : "a craft");
	return { name, quantity: r.ongoing || r.quantity <= 1 ? undefined : r.quantity };
}

/** Tell a request's requester something happened to it. */
export async function notifyRequester(ctx: MutationCtx, r: Doc<"requests">, kind: NotificationKind, actor?: Actor) {
	await notify(ctx, r.userId, r, kind, actor);
}

/** Tell a requester a guildmate mailed them something for it: "Brenna mailed you 7 Silk Cloth". */
export async function notifyMailed(
	ctx: MutationCtx,
	r: Doc<"requests">,
	mailed: { itemId: number; quantity: number },
	actor: Actor,
) {
	const item = await ctx.db
		.query("items")
		.withIndex("by_itemId", (q) => q.eq("itemId", mailed.itemId))
		.first();
	const name = item?.name ?? (await requestName(ctx, r)).name;
	await notify(ctx, r.userId, r, "itemsMailed", actor, {
		name,
		quantity: mailed.quantity > 1 ? mailed.quantity : undefined,
	});
}

/** Tell someone (the requester, or the crafter asked) something happened to a request. */
export async function notify(
	ctx: MutationCtx,
	userId: Id<"users">,
	r: Doc<"requests">,
	kind: NotificationKind,
	actor?: Actor,
	what?: { name: string; quantity?: number },
) {
	const [guild, recipient] = await Promise.all([ctx.db.get(r.guildId), ctx.db.get(userId)]);
	if (!guild || !recipient) return;
	// The crafter's link opens their "I can help" view; the requester's their own.
	const view = userId === r.userId ? "mine" : "help";
	await ctx.db.insert("notifications", {
		userId,
		guildId: r.guildId,
		kind,
		requestId: r._id,
		...(actor ? { actor: { name: actor.name, slug: actor.slug, classId: actor.classId } } : {}),
		text: notificationText(kind, what ?? (await requestName(ctx, r)), actor),
		link: `/g/${guild.region}/${guild.slug}/requests?view=${view}`,
		at: Date.now(),
	});
}

const recent = (ctx: QueryCtx, userId: Id<"users">) =>
	ctx.db
		.query("notifications")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.order("desc");

/**
 * Tell a player about their own character and Blizzard's guild roster
 * (pending.ts). "Pending" once per character and guild; "joined" only after a
 * "pending", so adding a guild doesn't announce every claimed member.
 */
export async function notifyRoster(
	ctx: MutationCtx,
	userId: Id<"users">,
	guild: Doc<"guilds">,
	kind: "rosterPending" | "rosterJoined",
	character: Actor,
) {
	const earlier = await recent(ctx, userId)
		.filter((q) => q.eq(q.field("guildId"), guild._id))
		.take(200);
	const sent = (k: NotificationKind) => earlier.some((n) => n.kind === k && n.actor?.slug === character.slug);
	if (sent(kind)) return;
	if (kind === "rosterJoined" && !sent("rosterPending")) return;
	await ctx.db.insert("notifications", {
		userId,
		guildId: guild._id,
		kind,
		actor: { name: character.name, slug: character.slug, classId: character.classId },
		text: notificationText(kind, { name: guild.name }, character),
		link: `/c/${guild.region}/${encodeURIComponent(character.slug)}`,
		at: Date.now(),
	});
}

/** The inbox: the latest 50, newest first, with the guild's name, the item and where the request stands now. */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) return null;
		const rows = await recent(ctx, userId).take(50);
		const guildIds = [...new Set(rows.map((n) => n.guildId))];
		const requestIds = [...new Set(rows.flatMap((n) => (n.requestId ? [n.requestId] : [])))];
		const [guildDocs, requestDocs] = await Promise.all([
			Promise.all(guildIds.map((id) => ctx.db.get(id))),
			Promise.all(requestIds.map((id) => ctx.db.get(id))),
		]);
		const guilds = new Map<Id<"guilds">, Doc<"guilds"> | null>(guildIds.map((id, i) => [id, guildDocs[i]]));
		const requests = new Map<Id<"requests">, Doc<"requests"> | null>(requestIds.map((id, i) => [id, requestDocs[i]]));
		const itemViews = await Promise.all(requestDocs.map((r) => (r ? inboxItem(ctx, r) : Promise.resolve(null))));
		const things = new Map<Id<"requests">, InboxItem | null>(requestIds.map((id, i) => [id, itemViews[i]]));
		return rows.flatMap((n) => {
			const guild = guilds.get(n.guildId);
			if (!guild) return [];
			const r = n.requestId ? requests.get(n.requestId) : null;
			return [
				{
					_id: n._id,
					kind: n.kind,
					text: n.text,
					actor: n.actor,
					guild: { name: guild.name, region: guild.region, slug: guild.slug },
					view: n.link.includes("view=help") ? ("help" as const) : ("mine" as const),
					/** Roster kinds lead to the character, not the requests. */
					character: isRosterKind(n.kind) ? n.actor : undefined,
					at: n.at,
					read: n.readAt !== undefined,
					item: (n.requestId && things.get(n.requestId)) || null,
					since: r ? notificationSince(n.kind, n.at, userId, r) : undefined,
					// Written into the text only ("Brenna mailed you 7 Silk Cloth").
					mailed: n.kind === "itemsMailed" ? Number(/ mailed you (\d+) /.exec(n.text)?.[1]) || undefined : undefined,
				},
			];
		});
	},
});

type InboxItem = {
	name: string;
	quality?: string;
	icon?: string;
	quantity?: number;
	/** The amount goes first ("20 Silk Cloth"), not after ("Silk Bandage ×2"). */
	prefix: boolean;
	/** No item: an enchant, shown with the Enchanting icon. */
	enchant?: boolean;
};

/** What the request is for, as the inbox shows it: the item (or the enchant's recipe), its icon and the amount. */
async function inboxItem(ctx: QueryCtx, r: Doc<"requests">): Promise<InboxItem | null> {
	const quantity = r.ongoing || r.quantity <= 1 ? undefined : r.quantity;
	// "20 Silk Cloth" for items, "Silk Bandage ×2" for crafts.
	const prefix = r.kind === "item";
	if (r.itemId !== undefined) {
		const item = await ctx.db
			.query("items")
			.withIndex("by_itemId", (q) => q.eq("itemId", r.itemId as number))
			.first();
		if (item) return { name: item.name, quality: item.quality, icon: item.icon, quantity, prefix };
	}
	if (r.recipeId === undefined) return null;
	const recipe = await ctx.db
		.query("recipes")
		.withIndex("by_recipeId", (q) => q.eq("recipeId", r.recipeId as number))
		.first();
	return recipe ? { name: recipe.name, quantity, prefix, enchant: true } : null;
}

/** The sidebar's count. */
export const unread = query({
	args: {},
	handler: async (ctx) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (!userId) return 0;
		const rows = await ctx.db
			.query("notifications")
			.withIndex("by_user_read", (q) => q.eq("userId", userId).eq("readAt", undefined))
			.take(100);
		return rows.length;
	},
});

/** Opening the inbox reads everything in it. */
export const markAllRead = mutation({
	args: {},
	handler: async (ctx) => {
		const userId = (await getAuthUserId(ctx)) as Id<"users"> | null;
		if (userId) await markRead(ctx, userId);
	},
});

/** Every unread notification of `userId`'s, read now. How many there were. */
export async function markRead(ctx: MutationCtx, userId: Id<"users">) {
	const now = Date.now();
	const rows = await ctx.db
		.query("notifications")
		.withIndex("by_user_read", (q) => q.eq("userId", userId).eq("readAt", undefined))
		.take(500);
	for (const n of rows) await ctx.db.patch(n._id, { readAt: now });
	return rows.length;
}

/**
 * For the Windows app (helper.takeToasts): recent ones meant for the
 * desktop that no app has shown yet, marked shown. With the app on two
 * computers, whichever asks first shows it. `optIn`: the opt-in kinds this
 * app shows (CHANNELS desktop "optIn"); older apps send none.
 */
export async function takeToasts(ctx: MutationCtx, userId: Id<"users">, optIn: string[] = []) {
	const now = Date.now();
	const rows = await ctx.db
		.query("notifications")
		.withIndex("by_user_toast", (q) =>
			q
				.eq("userId", userId)
				.eq("toastedAt", undefined)
				.gt("at", now - TOAST_WINDOW_MS),
		)
		.take(20);
	const toasts: { id: string; text: string; link: string }[] = [];
	for (const n of rows) {
		await ctx.db.patch(n._id, { toastedAt: now });
		const desktop = CHANNELS[n.kind].desktop;
		if (n.readAt === undefined && (desktop === true || (desktop === "optIn" && optIn.includes(n.kind))))
			toasts.push({ id: n._id, text: n.text, link: n.link });
	}
	return toasts;
}

/** For GuildieData: recent unread ones meant for the game (the addon prints each once). */
export async function forGame(ctx: QueryCtx, userId: Id<"users">) {
	const now = Date.now();
	const rows = await ctx.db
		.query("notifications")
		.withIndex("by_user_read", (q) =>
			q
				.eq("userId", userId)
				.eq("readAt", undefined)
				.gt("at", now - GAME_WINDOW_MS),
		)
		.take(50);
	return rows.filter((n) => CHANNELS[n.kind].game).map((n) => ({ id: n._id as string, text: n.text }));
}

/** Daily: notifications older than 60 days go. */
export const prune = internalMutation({
	args: {},
	handler: async (ctx) => {
		const old = await ctx.db
			.query("notifications")
			.withIndex("by_at", (q) => q.lt("at", Date.now() - KEEP_MS))
			.take(500);
		for (const n of old) await ctx.db.delete(n._id);
	},
});
