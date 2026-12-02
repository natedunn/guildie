import { api } from "@convex/_generated/api";
import { factionHouse, isStale, PRICE_TTL_MS } from "@convex/shared/auctions";
import type { Region } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useState } from "react";

// Auction prices on a page (convex/auctions.ts). Reads Guildie's cache live
// and, when some of the asked-for prices are missing or older than
// PRICE_TTL_MS, asks the server once to fetch them; the cache updates and
// the query brings them in.

// Which prices were asked for and when ("us:114:14047"), shared by every
// hook on the page, so a tooltip doesn't ask again for what the page just did.
const asked = new Map<string, number>();

export type CachedPrice = NonNullable<ReturnType<typeof useAuctionPrices>["data"]>["prices"][number];

export function useAuctionPrices(region: Region, houseIds: number[], itemIds: number[], enabled = true) {
	const args = { region, houseIds, itemIds: [...new Set(itemIds)].slice(0, 200) };
	const query = useQuery({ ...convexQuery(api.auctions.view, args), enabled: enabled && args.itemIds.length > 0 });
	const refresh = useAction(api.auctions.refresh);
	const [error, setError] = useState<string | null>(null);
	const data = query.data;
	// The lists as strings, so a new array with the same ids doesn't run the effect again.
	const houseKey = args.houseIds.join(",");
	const itemKey = args.itemIds.join(",");
	useEffect(() => {
		if (!enabled || !data || !houseKey || !itemKey) return;
		const houses = houseKey.split(",").map(Number);
		const items = itemKey.split(",").map(Number);
		const now = Date.now();
		const have = new Map(data.prices.map((p) => [`${p.houseId}:${p.itemId}`, p.fetchedAt]));
		const due = items.filter((id) =>
			houses.some((h) => {
				const key = `${region}:${h}:${id}`;
				return isStale(have.get(`${h}:${id}`), now) && now - (asked.get(key) ?? 0) > PRICE_TTL_MS;
			}),
		);
		if (!due.length) return;
		for (const id of due) for (const h of houses) asked.set(`${region}:${h}:${id}`, now);
		setError(null);
		refresh({ region, houseIds: houses, itemIds: due }).catch((err: unknown) => {
			setError(err instanceof ConvexError ? String(err.data) : "Prices didn't load. Try again in a minute.");
		});
	}, [enabled, data, region, houseKey, itemKey, refresh]);
	return { data, error, isPending: query.isPending };
}

/** Where the player trades: their most common region, ruleset and faction (none when signed out or unknown). */
export function useHome() {
	const { data: homes } = useQuery(convexQuery(api.auctions.homes, {}));
	return homes?.[0];
}

/**
 * Fetch, in the background, the prices a page is about to show (the
 * inventory's items at the player's faction house), so hovering one shows
 * its price at once. Only the missing or stale ones reach Forever AH.
 */
export function useWarmAuctionPrices(itemIds: number[]) {
	const home = useHome();
	const refresh = useAction(api.auctions.refresh);
	const region = home?.region;
	const houseId = home ? factionHouse(home.ruleset, home.faction).id : undefined;
	const itemKey = [...new Set(itemIds)].sort((a, b) => a - b).join(",");
	useEffect(() => {
		if (!region || !houseId || !itemKey) return;
		const now = Date.now();
		const due = itemKey
			.split(",")
			.map(Number)
			.filter((id) => now - (asked.get(`${region}:${houseId}:${id}`) ?? 0) > PRICE_TTL_MS);
		if (!due.length) return;
		for (const id of due) asked.set(`${region}:${houseId}:${id}`, now);
		// The server takes 200 at a time; one after another, to go easy on Forever AH.
		(async () => {
			for (let i = 0; i < due.length; i += 200) {
				await refresh({ region, houseIds: [houseId], itemIds: due.slice(i, i + 200) });
			}
		})().catch(() => {
			// A tooltip asks again and says why if it still fails.
			for (const id of due) asked.delete(`${region}:${houseId}:${id}`);
		});
	}, [region, houseId, itemKey, refresh]);
}
