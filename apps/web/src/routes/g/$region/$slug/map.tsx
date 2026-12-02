import { api } from "@convex/_generated/api";
import { locate, WORLD_MAPS, type WorldMapKey } from "@convex/shared/worldMap";
import { CLASSES, type Region } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { CharacterAvatar } from "@/components/character-avatar";
import { ClassText } from "@/components/class-name";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";

// Map: where the guild's members are in game (convex/locations.ts). One tab
// per world map (shared/worldMap.ts): Azeroth, with every zone's border, and
// Zephras Isle. A dot in the class color per character (their headshot while
// they're in game), and the list of who was seen where and when beside it.
// Positions come from the Windows app's live sync, every couple of minutes,
// so only players who have it on are here. Hovering a dot or a row marks the
// other; clicking a row picks that character out on the map (switching tab
// if need be) until it's clicked again.

/** Seen this recently: in game now. */
const ONLINE_MS = 10 * 60_000;
/** Older than this: off the map and out of the list. */
const SHOWN_MS = 14 * 24 * 3600_000;

type Person = Extract<
	NonNullable<FunctionReturnType<typeof api.locations.forGuild>>,
	{ hidden: false }
>["people"][number];
type Located = Person & { spot: ReturnType<typeof locate> };
type Search = { on?: WorldMapKey };

export const Route = createFileRoute("/g/$region/$slug/map")({
	validateSearch: (search: Record<string, unknown>): Search =>
		WORLD_MAPS.some((m) => m.key === search.on) && search.on !== WORLD_MAPS[0].key
			? { on: search.on as WorldMapKey }
			: {},
	loader: async ({ context, params }) => {
		await context.queryClient.ensureQueryData(
			convexQuery(api.locations.forGuild, { region: params.region as Region, slug: params.slug }),
		);
	},
	head: () => ({ meta: [{ title: "Map · Guildie" }] }),
	component: MapPage,
});

/** Now, every half minute (client only: the server render has none, so nothing reads as stale there). */
function useNow() {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

const place = (p: Person) =>
	[p.subzone && p.subzone !== p.zone ? p.subzone : undefined, p.zone].filter(Boolean).join(", ");

const isOnline = (p: Person, now: number | null) => now !== null && now - p.at < ONLINE_MS;

function MapPage() {
	const params = Route.useParams();
	const search = Route.useSearch();
	const navigate = useNavigate({ from: Route.fullPath });
	const { data } = useSuspenseQuery(
		convexQuery(api.locations.forGuild, { region: params.region as Region, slug: params.slug }),
	);
	const now = useNow();
	const [hover, setHover] = useState<string | null>(null);
	const [picked, setPicked] = useState<string | null>(null);
	const mapRef = useRef<HTMLDivElement>(null);
	if (!data) return null;
	if (data.hidden)
		return (
			<p className="surface-card max-w-xl px-4 py-6 text-[0.8125rem] text-muted-foreground">
				Only the guild's members see where everyone is.{" "}
				<Link to="/settings" className="text-foreground underline underline-offset-4">
					Claim your characters
				</Link>{" "}
				if you're one of them.
			</p>
		);
	const on = search.on ?? WORLD_MAPS[0].key;
	const world = WORLD_MAPS.find((m) => m.key === on) ?? WORLD_MAPS[0];
	const people: Located[] = data.people
		.filter((p) => now === null || now - p.at < SHOWN_MS)
		.map((p) => ({
			...p,
			spot: p.map !== undefined && p.x !== undefined && p.y !== undefined ? locate(p.map, p.x, p.y) : null,
		}));
	// Oldest first, so the freshest dots are drawn on top.
	const dots = people.filter((p) => p.spot?.key === on).reverse();
	const show = (key: WorldMapKey) =>
		void navigate({ search: key === WORLD_MAPS[0].key ? {} : { on: key }, replace: true });
	const pick = (p: Located) => {
		if (picked === p.slug) return setPicked(null);
		setPicked(p.slug);
		if (p.spot && p.spot.key !== on) show(p.spot.key);
		// Phones: the map is above the list, so bring it into view.
		if (p.spot && !window.matchMedia("(min-width: 1024px)").matches)
			mapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
	};
	return (
		// Wide screens: the page fills the pane and the map fits in what's left, so the pane doesn't scroll.
		<div className="space-y-4 pb-12 lg:flex lg:flex-1 lg:flex-col lg:pb-6">
			<p className="max-w-2xl text-[0.8125rem] text-muted-foreground">
				Where everyone is in game, from players with live sync on in the Guildie app: it updates every couple of minutes
				while they play.{" "}
				<Link to="/settings" hash="privacy" className="text-foreground underline underline-offset-4">
					Hide yours
				</Link>
			</p>
			<Tabs value={on} onValueChange={(key) => show(key as WorldMapKey)}>
				<TabsList className="max-sm:w-full">
					{WORLD_MAPS.map((m) => (
						<TabsTrigger key={m.key} value={m.key}>
							{m.name}{" "}
							<span className="num text-xs text-muted-foreground">
								{people.filter((p) => p.spot?.key === m.key).length}
							</span>
						</TabsTrigger>
					))}
				</TabsList>
			</Tabs>
			{/* Wide screens: this box is what's left of the pane. The map column is as wide as the map can be
			    at this height (less the credit line), and the list takes the rest of the width. */}
			<div
				className="lg:min-h-80 lg:flex-1 lg:[container-type:size]"
				style={{ "--ratio": world.width / world.height } as CSSProperties}
			>
				<div className="grid items-start gap-4 lg:h-full lg:grid-cols-[min(calc(100cqw-18rem),calc((100cqh-1.75rem)*var(--ratio)))_minmax(17rem,1fr)] lg:items-stretch">
					<div ref={mapRef} className="scroll-mt-4 space-y-2">
						<div
							className="surface-card relative w-full overflow-hidden"
							style={{ aspectRatio: `${world.width} / ${world.height}` }}
						>
							<img
								src={world.art}
								alt={`Map of ${world.name}`}
								width={world.width}
								height={world.height}
								className="absolute inset-0 size-full select-none"
								draggable={false}
							/>
							{dots.map((p) => (
								<Dot
									key={p.slug}
									person={p}
									now={now}
									hovered={hover === p.slug}
									picked={picked === p.slug}
									onHover={(open) => setHover(open ? p.slug : null)}
								/>
							))}
						</div>
						<p className="px-1 text-[0.6875rem] text-muted-foreground/70">
							Map art from World of Warcraft, © Blizzard Entertainment.
						</p>
					</div>
					{/* Wide screens: the list is as tall as the map and scrolls inside it. */}
					<div className="relative">
						<People people={people} now={now} hover={hover} picked={picked} setHover={setHover} pick={pick} />
					</div>
				</div>
			</div>
		</div>
	);
}

function Dot({
	person: p,
	now,
	hovered,
	picked,
	onHover,
}: {
	person: Located;
	now: number | null;
	hovered: boolean;
	picked: boolean;
	onHover: (open: boolean) => void;
}) {
	const region = Route.useParams().region;
	const online = isOnline(p, now);
	const face = online && !!p.avatarUrl;
	if (!p.spot) return null;
	return (
		<Tooltip open={hovered || picked} onOpenChange={onHover}>
			<TooltipTrigger
				render={
					<Link
						to="/c/$region/$slug"
						params={{ region, slug: p.slug }}
						aria-label={`${p.name}: ${place(p)}`}
						className={cn(
							"absolute -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-(--class) transition-[transform,opacity] duration-150 outline-none",
							// In game now: the headshot in a ring of the class color. Earlier: a small dot.
							face ? "size-6 border-2 border-(--class)" : "size-2.5 border border-black/70",
							!online && "opacity-70",
							(hovered || picked) && "z-10 scale-125 opacity-100 ring-2 ring-white/80",
							picked && "z-20 scale-150",
						)}
						style={
							{
								left: `${p.spot.x * 100}%`,
								top: `${p.spot.y * 100}%`,
								"--class": CLASSES[p.classId]?.color,
							} as CSSProperties
						}
					>
						{face && <img src={p.avatarUrl} alt="" className="size-full object-cover" draggable={false} />}
					</Link>
				}
			/>
			<TooltipContent>
				<CharacterAvatar url={p.avatarUrl} size={32} className="rounded-[6px]" />
				<span>
					<ClassText classId={p.classId} className="font-medium">
						{p.name}
					</ClassText>
					<span className="block text-muted-foreground">{place(p)}</span>
					{now !== null && (
						<span className="block text-xs text-muted-foreground">
							{online ? "Here now" : `Seen ${ago(p.at, now)}`}
						</span>
					)}
				</span>
			</TooltipContent>
		</Tooltip>
	);
}

function People({
	people,
	now,
	hover,
	picked,
	setHover,
	pick,
}: {
	people: Located[];
	now: number | null;
	hover: string | null;
	picked: string | null;
	setHover: (slug: string | null) => void;
	pick: (p: Located) => void;
}) {
	const region = Route.useParams().region;
	if (!people.length)
		return (
			<p className="surface-card px-3.5 py-3 text-[0.8125rem] text-muted-foreground">
				No one's on the map yet. Players show up here while they play with live sync on: in game, open Guildie's
				settings and choose <span className="text-foreground">Live, as you play</span>, with the Guildie app running.
			</p>
		);
	return (
		<ul className="surface-card divide-y divide-border/60 py-1 lg:absolute lg:inset-0 lg:overflow-x-hidden lg:overflow-y-auto">
			{people.map((p) => {
				const online = isOnline(p, now);
				const on = picked === p.slug;
				return (
					<li
						key={p.slug}
						className={cn(
							"group flex items-center transition-colors hover:bg-muted/50",
							(on || hover === p.slug) && "bg-muted/50",
							on && "bg-muted",
						)}
						onMouseEnter={() => setHover(p.slug)}
						onMouseLeave={() => setHover(null)}
					>
						<button
							type="button"
							onClick={() => pick(p)}
							aria-pressed={on}
							title={p.spot ? "Show on the map" : "Not on a map (in a dungeon?)"}
							className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left text-[0.8125rem] outline-none focus-visible:bg-muted/50"
						>
							<CharacterAvatar url={p.avatarUrl} size={28} className="rounded-[6px]" />
							<span className="min-w-0 flex-1">
								<span className="flex items-center gap-1.5">
									<ClassText classId={p.classId} className="truncate font-medium">
										{p.name}
									</ClassText>
									<span className="num text-xs text-muted-foreground">{p.level}</span>
								</span>
								<span className="block truncate text-muted-foreground">{place(p) || "Somewhere"}</span>
							</span>
							<span
								className={cn("shrink-0 text-xs", online ? "text-foreground" : "text-muted-foreground")}
								title={now !== null ? new Date(p.at).toLocaleString() : undefined}
							>
								{now === null ? "" : online ? "Now" : ago(p.at, now)?.replace(/ ago$/, "")}
							</span>
						</button>
						<Link
							to="/c/$region/$slug"
							params={{ region, slug: p.slug }}
							aria-label={`${p.name}'s page`}
							title={`${p.name}'s page`}
							className="flex shrink-0 items-center self-stretch px-2.5 text-muted-foreground/60 hover:text-foreground"
						>
							<HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={1.75} />
						</Link>
					</li>
				);
			})}
		</ul>
	);
}
