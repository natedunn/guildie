import { coins } from "@convex/shared/auctions";
import { cn } from "@/lib/utils";

// Money as the game shows it: "12g 3s 40c", each letter in its coin's color
// (--coin-* in app.css). `short` keeps the two biggest parts ("12g 3s").

export function Money({ copper, short, className }: { copper: number; short?: boolean; className?: string }) {
	const { gold, silver, copper: c } = coins(copper);
	const parts: [number, string, string][] = [];
	if (gold) parts.push([gold, "g", "text-(--coin-gold)"]);
	if (silver) parts.push([silver, "s", "text-(--coin-silver)"]);
	if (c || !parts.length) parts.push([c, "c", "text-(--coin-copper)"]);
	const shown = short ? parts.slice(0, 2) : parts;
	return (
		<span className={cn("num whitespace-nowrap", className)}>
			{shown.map(([n, unit, color], i) => (
				<span key={unit}>
					{i > 0 ? " " : null}
					{unit === "g" ? n.toLocaleString("en-US") : n}
					<span className={color}>{unit}</span>
				</span>
			))}
		</span>
	);
}
