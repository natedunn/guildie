import { api } from "@convex/_generated/api";
import { buyPrice, factionHouse, houseName } from "@convex/shared/auctions";
import { untradeable } from "@convex/shared/itemInfo";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { CSSProperties, ReactNode } from "react";
import { Money } from "@/components/money";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { houseReady, useAuctionPrices, useHome } from "@/lib/auctions";
import { cn } from "@/lib/utils";

// Items as the game shows them: a square icon with a quality-colored edge,
// and a tooltip built from Blizzard's display strings (convex/items.ts).

export type TooltipLine = { left: string; right?: string; color?: string };

export type ItemLike = {
	itemId: number;
	name: string;
	quality?: string;
	icon?: string;
	tooltip?: TooltipLine[];
	/** Shown at the top right of the tooltip ("Item Level 37"). */
	itemLevel?: number;
};

export const QUALITY_COLORS: Record<string, string> = {
	POOR: "#9d9d9d",
	COMMON: "#ffffff",
	UNCOMMON: "#1eff00",
	RARE: "#0070dd",
	EPIC: "#a335ee",
	LEGENDARY: "#ff8000",
	ARTIFACT: "#e6cc80",
	HEIRLOOM: "#00ccff",
};

export const wowheadItemUrl = (itemId: number) => `https://www.wowhead.com/forever/item=${itemId}`;

/** A square item icon. Common and poor items get a neutral edge, like the game. */
/**
 * Enchants make no item, so they have no icon of their own here: they get
 * the Enchanting profession's (trade_engraving), a Blizzard render.
 */
export const ENCHANT_ICON = "https://render.worldofwarcraft.com/forever-us/icons/56/136244.jpg";
/** A craft with no item: an enchant, by profession or name. */
export const isEnchant = (craft: { profession?: string; name?: string }) =>
	craft.profession === "Enchanting" || !!craft.name?.startsWith("Enchant ");

export function ItemIcon({
	icon,
	quality,
	size = 40,
	className,
	empty,
}: {
	icon?: string;
	quality?: string;
	size?: number;
	className?: string;
	/** Render an empty slot (no item). */
	empty?: boolean;
}) {
	const edge = quality && quality !== "COMMON" && quality !== "POOR" ? QUALITY_COLORS[quality] : undefined;
	// An empty slot: a plain square (the paper doll dashes its edge).
	if (empty) {
		return (
			<span
				className={cn("relative inline-block shrink-0 rounded-[4px] border border-white/10 bg-black/40", className)}
				style={{ width: size, height: size }}
			/>
		);
	}
	// The edge is the 1px padding showing the lit gradient behind the icon (app.css .item-icon).
	return (
		<span
			data-edge={edge ? "" : undefined}
			className={cn("item-icon relative inline-block shrink-0 rounded-[4px] p-px", className)}
			style={{ width: size, height: size, "--edge": edge } as CSSProperties}
		>
			<span className="block size-full overflow-hidden rounded-[3px] bg-black/60">
				{icon ? (
					// Blizzard's icons have a dark 1px frame baked in; crop it.
					<img src={icon} alt="" loading="lazy" draggable={false} className="size-full scale-[1.08] object-cover" />
				) : null}
			</span>
		</span>
	);
}

/**
 * The tooltip body: the name in its quality color, then Blizzard's lines.
 * The lines are all white: easier to read on the navy than the game's
 * greens and yellows.
 */
export function ItemTooltipBody({ item }: { item: ItemLike }) {
	return (
		<div className="min-w-56 max-w-80 space-y-0.5 text-[13px] leading-snug text-white">
			<div className="flex items-baseline justify-between gap-4">
				<span className="font-semibold" style={{ color: QUALITY_COLORS[item.quality ?? "COMMON"] }}>
					{item.name}
				</span>
			</div>
			{item.itemLevel ? <div>Item Level {item.itemLevel}</div> : null}
			{(item.tooltip ?? []).map((line, i) => (
				<div key={i} className="flex justify-between gap-4">
					<span>{line.left}</span>
					{line.right ? <span>{line.right}</span> : null}
				</div>
			))}
		</div>
	);
}

/**
 * The body for a hover whose page passed no lines (bags, reagents): loads
 * the item's own while the tooltip is open, showing the name meanwhile.
 */
function HoverBody({ item, auction }: { item: ItemLike; auction?: { count: number } }) {
	const { data } = useQuery({ ...convexQuery(api.items.tooltip, { itemId: item.itemId }), enabled: !item.tooltip });
	const lines = item.tooltip ?? data?.tooltip;
	return (
		<>
			<ItemTooltipBody item={lines ? { ...item, tooltip: lines } : item} />
			{/* Nobody can buy what can't be traded: no price for Soulbound, Binds when picked up or quest items. */}
			{auction && lines && !untradeable(lines) ? <HoverPrice itemId={item.itemId} count={auction.count} /> : null}
		</>
	);
}

/**
 * The price at the player's faction house, under the tooltip like the
 * game's auction addons: each, and for the whole stack when there's more
 * than one.
 */
function HoverPrice({ itemId, count }: { itemId: number; count: number }) {
	const home = useHome();
	const house = home ? factionHouse(home.ruleset, home.faction) : undefined;
	const { data } = useAuctionPrices(home?.region ?? "us", house ? [house.id] : [], [itemId], !!house);
	if (!house) return null;
	const ready = houseReady(data, house.id);
	const price = data?.prices.find((p) => p.houseId === house.id);
	const each =
		price?.listed && price.minUnit !== undefined
			? buyPrice({ minUnit: price.minUnit, p10Unit: price.p10Unit })
			: undefined;
	const label = `Auction (${houseName(house.kind)})`;
	return (
		<div className="mt-1.5 space-y-0.5 border-t border-white/10 pt-1.5 text-[13px] leading-snug text-white">
			<div className="flex justify-between gap-4">
				<span>{label}</span>
				{each !== undefined ? (
					<Money copper={each} />
				) : (
					<span className="text-white/60">{!data ? "Loading…" : ready ? "None up" : "Not yet"}</span>
				)}
			</div>
			{each !== undefined && count > 1 ? (
				<div className="flex justify-between gap-4">
					<span>
						{label} <span className="num">×{count}</span>
					</span>
					<Money copper={each * count} />
				</div>
			) : null}
		</div>
	);
}

/**
 * Hover (or focus) an item to see its tooltip. Wraps `children` (an icon, a
 * name, a row) in a trigger; clicking opens the item panel (`?item=`), which
 * links on to Wowhead's Forever page.
 */
export function ItemHover({
	item,
	children,
	className,
	side = "top",
	auction,
}: {
	item: ItemLike;
	children: ReactNode;
	className?: string;
	side?: "top" | "right" | "bottom" | "left";
	/** Add the price at the player's faction house, for one and for `count`. */
	auction?: { count: number };
}) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Link
						to="."
						search={(prev: Record<string, unknown>) => ({ ...prev, item: item.itemId })}
						className={className}
					/>
				}
			>
				{children}
			</TooltipTrigger>
			<TooltipContent side={side} sideOffset={8} className="item-tooltip block max-w-none px-3 py-2">
				<HoverBody item={item} auction={auction} />
			</TooltipContent>
		</Tooltip>
	);
}
