import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { vViewPrefPages } from "./schema";
import { requireUserId } from "./users";

// How a player likes to look at pages (sort, filters, list or grid), kept on
// the server so the first render already shows it, in the browser and the
// Windows app alike. The URL wins over these: a shared link opens as sent
// (src/lib/view-prefs.ts).

/** Most roster views a player can save. */
const MAX_VIEWS = 12;

/** Their saved settings by page, or null when signed out. */
export const mine = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		if (userId === null) return null;
		const row = await ctx.db
			.query("viewPrefs")
			.withIndex("by_user", (q) => q.eq("userId", userId as Id<"users">))
			.unique();
		if (!row) return {};
		const { _id, _creationTime, userId: _user, ...pages } = row;
		return pages;
	},
});

/** Replace the settings of the pages given; other pages keep theirs. */
export const set = mutation({
	args: vViewPrefPages,
	handler: async (ctx, pages) => {
		const userId = await requireUserId(ctx);
		// Short values only: these are option names, not text.
		for (const page of Object.values(pages)) {
			if (Array.isArray(page)) continue;
			for (const value of Object.values(page ?? {})) {
				if (typeof value === "string" && value.length > 32) throw new ConvexError("Setting too long");
			}
		}
		const views = pages.rosterViews;
		if (views) {
			if (views.length > MAX_VIEWS) throw new ConvexError(`At most ${MAX_VIEWS} saved views.`);
			for (const view of views) {
				if (!view.name.trim() || view.name.length > 32) throw new ConvexError("Name a view in 1 to 32 characters.");
				if (!view.cols.length || view.cols.length > 16 || view.cols.some((c) => c.length > 32)) {
					throw new ConvexError("A view has 1 to 16 columns.");
				}
			}
		}
		const row = await ctx.db
			.query("viewPrefs")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.unique();
		if (row) await ctx.db.patch(row._id, pages);
		else await ctx.db.insert("viewPrefs", { userId, ...pages });
	},
});
