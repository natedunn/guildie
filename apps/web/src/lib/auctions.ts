import { api } from "@convex/_generated/api";
import type { Region } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";

// Auction prices on a page (convex/auctions.ts). They're read from Guildie's
// own copy of the auction houses, kept up to date on the server
// (convex/auctionMirror.ts), so they show at once and a page never asks
// Forever AH for anything. Live: when the copy changes, the page does too.

export type AuctionView = NonNullable<ReturnType<typeof useAuctionPrices>["data"]>;
export type CachedPrice = AuctionView["prices"][number];

export function useAuctionPrices(region: Region, houseIds: number[], itemIds: number[], enabled = true) {
	const args = { region, houseIds, itemIds: [...new Set(itemIds)].slice(0, 200) };
	const query = useQuery({ ...convexQuery(api.auctions.view, args), enabled: enabled && args.itemIds.length > 0 });
	return { data: query.data, isPending: query.isPending };
}

/** Whether Guildie has a copy of a house yet (houses outside players' guilds' take a few minutes the first time). */
export function houseReady(data: AuctionView | undefined, houseId: number) {
	return !!data?.houses.find((h) => h.houseId === houseId)?.ready;
}

/** Where the player trades: their most common region, ruleset and faction (none when signed out or unknown). */
export function useHome() {
	const { data: homes } = useQuery(convexQuery(api.auctions.homes, {}));
	return homes?.[0];
}
