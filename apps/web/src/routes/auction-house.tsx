import { api } from "@convex/_generated/api";
import {
	buyPrice,
	factionHouse,
	type HouseKind,
	houseCities,
	houseName,
	neutralHouse,
	RULESETS,
	type Ruleset,
} from "@convex/shared/auctions";
import { REGIONS, type Region } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useConvex } from "convex/react";
import { ConvexError } from "convex/values";
import { FilterMenu } from "@/components/filter-menu";
import { ItemHover, ItemIcon, QUALITY_COLORS } from "@/components/item";
import { Money } from "@/components/money";
import { Page, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { useAuctionPrices } from "@/lib/auctions";
import { ago } from "@/lib/format";
import { useSearchText } from "@/lib/search-text";

// The auction house: what's up at one house and for how much, searched by
// name. Prices come from Forever AH (forever-ah.com), which reads every house
// from Blizzard's API each hour (convex/auctions.ts, docs/auction-house.md).
// The house defaults to the player's own: their characters' guilds' ruleset
// and faction (auctions.homes); Blackwater is Booty Bay, Gadgetzan and
// Everlook. Signed out, or with no guild yet, it starts on PvP Alliance.

const SORTS = [
	{ value: "listings", label: "Most listed" },
	{ value: "median", label: "Priciest" },
	{ value: "change", label: "Biggest change" },
	{ value: "name", label: "Name" },
] as const;
type Sort = (typeof SORTS)[number]["value"];
const KINDS: HouseKind[] = ["horde", "alliance", "neutral"];
const PAGE = 50;

type Search = { q?: string; region?: Region; ruleset?: Ruleset; house?: HouseKind; sort?: Sort; page?: number };

export const Route = createFileRoute("/auction-house")({
	validateSearch: (search: Record<string, unknown>): Search => {
		const out: Search = {};
		if (typeof search.q === "string" && search.q) out.q = search.q.slice(0, 64);
		if (REGIONS.includes(search.region as Region)) out.region = search.region as Region;
		if (RULESETS.includes(search.ruleset as Ruleset)) out.ruleset = search.ruleset as Ruleset;
		if (KINDS.includes(search.house as HouseKind)) out.house = search.house as HouseKind;
		if (SORTS.some((s) => s.value === search.sort)) out.sort = search.sort as Sort;
		const page = Number(search.page);
		if (Number.isInteger(page) && page > 1) out.page = page;
		return out;
	},
	loader: async ({ context }) => {
		await context.queryClient.ensureQueryData(convexQuery(api.auctions.homes, {}));
	},
	head: () => ({ meta: [{ title: "Auction house · Guildie" }] }),
	component: AuctionHousePage,
});

function AuctionHousePage() {
	const { data: homes } = useSuspenseQuery(convexQuery(api.auctions.homes, {}));
	const search = Route.useSearch();
	const navigate = useNavigate({ from: Route.fullPath });
	const set = (next: Partial<Search>) =>
		navigate({ search: (prev) => ({ ...prev, page: undefined, ...next }), replace: true, resetScroll: false });
	const [text, setText] = useSearchText(search.q, (q) => set({ q }));

	const home = homes[0];
	const region = search.region ?? home?.region ?? "us";
	const ruleset = search.ruleset ?? home?.ruleset ?? "PvP";
	const kind = search.house ?? home?.faction ?? "alliance";
	const house = kind === "neutral" ? neutralHouse(ruleset) : factionHouse(ruleset, kind);
	const sort = search.sort ?? "listings";
	const page = search.page ?? 1;

	const convex = useConvex();
	const browse = useQuery({
		queryKey: ["auctions.browse", region, house.id, search.q ?? "", sort, page],
		queryFn: () =>
			convex.action(api.auctions.browse, {
				region,
				houseId: house.id,
				q: search.q,
				sort,
				offset: (page - 1) * PAGE,
			}),
		staleTime: 5 * 60_000,
		placeholderData: keepPreviousData,
		retry: false,
	});
	const rows = browse.data?.rows ?? [];
	const prices = useAuctionPrices(
		region,
		[house.id],
		rows.map((r) => r.itemId),
	);
	const priceOf = new Map((prices.data?.prices ?? []).map((p) => [p.itemId, p]));
	const itemOf = new Map((prices.data?.items ?? []).map((i) => [i.itemId, i]));
	const total = browse.data?.total ?? 0;
	const error =
		browse.error instanceof ConvexError
			? String(browse.error.data)
			: browse.error
				? "Prices didn't load. Try again in a minute."
				: prices.error;

	return (
		<>
			<PageHeader
				title="Auction house"
				description="What's up for sale and for how much, about an hour behind the game."
			/>
			<Page className="max-w-4xl space-y-4">
				<div className="flex flex-wrap items-center gap-2">
					<SearchInput
						large
						value={text}
						onChange={(e) => setText(e.target.value)}
						placeholder="Search items"
						aria-label="Search items"
						wrapperClassName="w-full sm:w-64"
					/>
					<div role="radiogroup" aria-label="Auction house" className="flex flex-wrap gap-1.5">
						{KINDS.map((k) => (
							<button
								key={k}
								type="button"
								role="radio"
								aria-checked={kind === k}
								data-active={kind === k}
								title={houseCities(k)}
								className="chip"
								onClick={() => set({ house: k })}
							>
								{houseName(k)}
							</button>
						))}
					</div>
					<FilterMenu
						value={ruleset}
						options={RULESETS.map((r) => ({ value: r, label: r }))}
						onChange={(r) => set({ ruleset: r as Ruleset })}
						className="h-9"
					/>
					<FilterMenu
						label="Sort"
						value={sort}
						options={SORTS.map((s) => ({ value: s.value, label: s.label }))}
						onChange={(s) => set({ sort: s as Sort })}
						className="h-9 sm:ml-auto"
					/>
				</div>

				<p className="text-xs text-muted-foreground">
					{houseName(kind)} auction house, {ruleset}
					{region !== "us" ? ` (${region.toUpperCase()})` : ""}: {houseCities(kind)}.
					{browse.data?.asOf ? ` Prices as of ${ago(browse.data.asOf)}.` : ""}
				</p>

				{error ? <p className="text-[0.8125rem] text-destructive">{error}</p> : null}

				{browse.isPending ? (
					<p className="text-[0.8125rem] text-muted-foreground">Loading prices…</p>
				) : rows.length === 0 && !error ? (
					<p className="text-[0.8125rem] text-muted-foreground">
						{search.q ? `Nothing called "${search.q}" is up for sale here.` : "Nothing is up for sale here."}
					</p>
				) : rows.length ? (
					<ul className="surface-card card-clip" aria-busy={browse.isFetching}>
						{rows.map((r) => {
							const item = itemOf.get(r.itemId);
							const price = priceOf.get(r.itemId);
							const quality = item?.quality ?? r.quality ?? "COMMON";
							const name = item?.name ?? r.name;
							return (
								<li key={r.itemId} className="border-b border-border last:border-b-0">
									<ItemHover
										item={{ itemId: r.itemId, name, quality, icon: item?.icon }}
										className="flex items-center gap-2.5 px-3 py-1.5 text-[0.8125rem] transition-colors hover:bg-(--row-hover)"
									>
										<ItemIcon icon={item?.icon} quality={quality} size={28} />
										<span className="min-w-0 flex-1">
											<span className="block truncate" style={{ color: QUALITY_COLORS[quality] }}>
												{name}
											</span>
											{price?.listed ? (
												<span className="block truncate text-xs text-muted-foreground">
													<span className="num">{(price.quantity ?? 0).toLocaleString("en-US")}</span> up
													{price.listings && price.listings !== price.quantity ? (
														<>
															{" in "}
															<span className="num">{price.listings.toLocaleString("en-US")}</span>{" "}
															{price.listings === 1 ? "listing" : "listings"}
														</>
													) : null}
												</span>
											) : null}
										</span>
										{price?.listed && price.minUnit !== undefined ? (
											<span className="flex-none text-right">
												<Money
													copper={buyPrice({ minUnit: price.minUnit, p10Unit: price.p10Unit })}
													className="block"
												/>
												{price.p10Unit !== undefined && price.p10Unit > price.minUnit ? (
													<span className="block text-xs text-muted-foreground">
														lowest <Money copper={price.minUnit} short />
													</span>
												) : null}
											</span>
										) : (
											<span className="flex-none text-xs text-muted-foreground">
												{price && !price.listed ? "None up" : ""}
											</span>
										)}
									</ItemHover>
								</li>
							);
						})}
					</ul>
				) : null}

				{total > PAGE ? (
					<div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
						<span className="num">
							{((page - 1) * PAGE + 1).toLocaleString("en-US")}–{Math.min(page * PAGE, total).toLocaleString("en-US")}{" "}
							of {total.toLocaleString("en-US")}
						</span>
						<span className="flex gap-2">
							<Button variant="outline" size="sm" disabled={page <= 1} onClick={() => set({ page: page - 1 })}>
								Previous
							</Button>
							<Button
								variant="outline"
								size="sm"
								disabled={page * PAGE >= total}
								onClick={() => set({ page: page + 1 })}
							>
								Next
							</Button>
						</span>
					</div>
				) : null}

				<p className="text-xs text-muted-foreground">
					Each price is what buying a few would cost (the 10th percentile), so one cheap listing doesn't set it. Prices
					from{" "}
					<a
						href="https://forever-ah.com"
						target="_blank"
						rel="noreferrer"
						className="text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground"
					>
						Forever AH
					</a>
					, using Blizzard's Battle.net API.
				</p>
			</Page>
		</>
	);
}
