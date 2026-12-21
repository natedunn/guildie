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
import { SearchInput } from "@/components/ui/search-input";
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
// if need be) until it's clicked again or dismissed with Escape.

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
	const mapRef = useRef<HTMLElement>(null);

	useEffect(() => {
		if (!picked) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setPicked(null);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [picked]);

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
		if (!p.spot) return;
		if (picked === p.slug) return setPicked(null);
		setPicked(p.slug);
		if (p.spot.key !== on) show(p.spot.key);
		// Phones and tablets: the map is above the list, so bring it into view.
		if (!window.matchMedia("(min-width: 1024px)").matches)
			mapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
	};
	return (
		// Wide screens: fill the rest of the pane so the map stays full height without scrolling the page.
		<div className="flex flex-col gap-3 pb-10 lg:min-h-0 lg:flex-1 lg:pb-4">
			<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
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
				<p className="text-[0.8125rem] text-muted-foreground">
					Live sync from the Guildie app, updated every few minutes.{" "}
					<Link to="/settings/privacy" className="text-foreground underline underline-offset-4">
						Hide yours
					</Link>
				</p>
			</div>

			{data.hint && data.hint !== "hidden" && <NotOnMap hint={data.hint} />}

			{/* Wide screens: .guild-map-stage (app.css) sits abspos inside this flex-1 box so 100cqh is
			    always definite. The map fills the stage height in its own aspect ratio, and the list fills
			    the remaining width beside it. Short windows fall back to min-h-88 and scroll the pane. */}
			<div className="lg:relative lg:min-h-88 lg:flex-1">
				<div
					className="guild-map-stage flex flex-col gap-4"
					style={{ "--ratio": world.width / world.height } as CSSProperties}
				>
					<section
						ref={mapRef}
						aria-label={`Map of ${world.name}`}
						className="guild-map-frame surface-card relative w-full min-w-0 shrink-0 self-start scroll-mt-4 overflow-hidden lg:max-h-full"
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
						{picked && (
							<button
								type="button"
								aria-label="Clear selected character"
								onClick={() => setPicked(null)}
								className="absolute inset-0 z-0 cursor-default"
							/>
						)}
						{dots.map((p) => (
							<Dot
								key={p.slug}
								person={p}
								now={now}
								hovered={hover === p.slug}
								picked={picked === p.slug}
								onHover={(open) => setHover(open ? p.slug : null)}
								onDismiss={() => setPicked(null)}
							/>
						))}
					</section>
					<aside aria-label="Guildmates on the map" className="relative min-w-0 lg:flex-1">
						<People
							people={people}
							now={now}
							hover={hover}
							picked={picked}
							setHover={setHover}
							pick={pick}
							clearPick={() => setPicked(null)}
						/>
					</aside>
				</div>
			</div>

			<p className="px-0.5 text-[0.6875rem] leading-4 text-muted-foreground/70">
				Map art from World of Warcraft, © Blizzard Entertainment.
			</p>
		</div>
	);
}

type Hint = Exclude<
	Extract<NonNullable<FunctionReturnType<typeof api.locations.forGuild>>, { hidden: false }>["hint"],
	null | "hidden"
>;

/** Why you aren't on the map yet, from your Windows app's last check-in (locations.ts whyNotOnMap). */
function NotOnMap({ hint }: { hint: Hint }) {
	const link = "text-foreground underline underline-offset-4";
	return (
		<p className="surface-card px-3.5 py-2.5 text-[0.8125rem] text-muted-foreground">
			<span className="font-medium text-foreground">You're not on the map yet. </span>
			{hint === "app" ? (
				<>
					Players show up while they play with the Guildie app for Windows and live sync on.{" "}
					<Link to="/settings/app" className={link}>
						Get the app
					</Link>
				</>
			) : hint === "unknown" ? (
				<>
					Check that your Guildie app is up to date (quit it from the tray and open it again) and that live sync is on
					under{" "}
					<Link to="/settings/experimental" className={link}>
						Settings → Experimental
					</Link>
					.
				</>
			) : hint === "live-off" ? (
				<>
					Live sync is off. In game, open Guildie's settings, choose{" "}
					<span className="text-foreground">Live, as you play</span> and type /reload; the app's switch is under{" "}
					<Link to="/settings/experimental" className={link}>
						Settings → Experimental
					</Link>
					.
				</>
			) : (
				<>
					Your Guildie app isn't reading the game right now. Keep the Guildie square uncovered and the game in front;{" "}
					<Link to="/settings/experimental" className={link}>
						Settings → Experimental
					</Link>{" "}
					shows what live sync is doing.
				</>
			)}
		</p>
	);
}

function Dot({
	person: p,
	now,
	hovered,
	picked,
	onHover,
	onDismiss,
}: {
	person: Located;
	now: number | null;
	hovered: boolean;
	picked: boolean;
	onHover: (open: boolean) => void;
	onDismiss: () => void;
}) {
	const region = Route.useParams().region;
	const online = isOnline(p, now);
	const face = online && !!p.avatarUrl;
	if (!p.spot) return null;
	const where = place(p) || "Unknown location";
	const when = now === null ? "" : online ? ", online now" : `, seen ${ago(p.at, now)}`;
	return (
		<Tooltip
			open={hovered || picked}
			onOpenChange={(open, details) => {
				if (!open && picked && details.reason === "escape-key") onDismiss();
				onHover(open);
			}}
		>
			<TooltipTrigger
				render={
					<Link
						to="/c/$region/$slug"
						params={{ region, slug: p.slug }}
						aria-label={`${p.name}, level ${p.level}, ${where}${when}`}
						className={cn(
							// Generous 24px hit area even for small offline dots so hovering and tapping aren't finicky.
							"group/dot absolute z-10 inline-flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none",
							hovered && "z-20",
							picked && "z-30",
						)}
						style={
							{
								left: `${p.spot.x * 100}%`,
								top: `${p.spot.y * 100}%`,
								"--class": CLASSES[p.classId]?.color,
							} as CSSProperties
						}
					>
						<span
							className={cn(
								"block overflow-hidden rounded-full bg-(--class) transition-[transform,opacity,box-shadow] duration-150",
								// In game now: the headshot in a ring of the class color. Earlier: a small dot.
								face ? "size-6 border-2 border-(--class)" : "size-2.5 border border-black/70",
								!online && "opacity-75",
								(hovered || picked) && "opacity-100 ring-2 ring-white/85",
								hovered && !picked && (face ? "scale-120" : "scale-140"),
								picked && (face ? "scale-130 ring-highlight" : "scale-160 ring-highlight"),
								"group-focus-visible/dot:opacity-100 group-focus-visible/dot:ring-2 group-focus-visible/dot:ring-highlight",
								face ? "group-focus-visible/dot:scale-120" : "group-focus-visible/dot:scale-140",
							)}
						>
							{face && <img src={p.avatarUrl} alt="" className="size-full object-cover" draggable={false} />}
						</span>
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
	clearPick,
}: {
	people: Located[];
	now: number | null;
	hover: string | null;
	picked: string | null;
	setHover: (slug: string | null) => void;
	pick: (p: Located) => void;
	clearPick: () => void;
}) {
	const region = Route.useParams().region;
	const [query, setQuery] = useState("");

	if (!people.length)
		return (
			<div className="surface-card flex flex-col gap-1.5 px-4 py-4 text-[0.8125rem] text-muted-foreground lg:absolute lg:inset-0">
				<p className="font-medium text-foreground">No one on the map yet</p>
				<p>
					Players show up here while they play with live sync on: in game, open Guildie's settings and choose{" "}
					<span className="text-foreground">Live, as you play</span>, with the Guildie app running.
				</p>
			</div>
		);

	const q = query.trim().toLowerCase();
	const visible = q
		? people.filter((p) => `${p.name} ${p.zone ?? ""} ${p.subzone ?? ""}`.toLowerCase().includes(q))
		: people;
	const onlineCount = now === null ? 0 : people.filter((p) => isOnline(p, now)).length;

	return (
		<div className="surface-card card-clip flex flex-col lg:absolute lg:inset-0">
			<div className="flex flex-col gap-2 border-b border-border/60 px-3 py-2">
				<div className="flex items-center justify-between gap-2">
					<span className="num text-xs text-muted-foreground">
						{onlineCount > 0 ? (
							<>
								<span className="font-medium text-foreground">{onlineCount} online</span>
								{" · "}
								{people.length} seen
							</>
						) : (
							`${people.length} seen`
						)}
					</span>
					{picked && (
						<button
							type="button"
							onClick={clearPick}
							className="rounded-sm px-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Clear
						</button>
					)}
				</div>
				{people.length >= 8 && (
					<SearchInput
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Filter by name or zone…"
						aria-label="Filter guildmates on the map"
						className="h-8 text-[0.8125rem]"
					/>
				)}
			</div>

			<div className="@container min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
				{visible.length === 0 ? (
					<div className="flex flex-col items-start gap-2 px-3.5 py-4 text-[0.8125rem] text-muted-foreground">
						<p>No guildmates match "{query.trim()}".</p>
						<button
							type="button"
							onClick={() => setQuery("")}
							className="text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Clear filter
						</button>
					</div>
				) : (
					<ul className="divide-y divide-border/60 py-1 @[40rem]:grid @[40rem]:grid-cols-2 @[40rem]:divide-y-0">
						{visible.map((p) => {
							const online = isOnline(p, now);
							const on = picked === p.slug;
							const timeLabel = now === null ? "" : online ? "Now" : ago(p.at, now)?.replace(/ ago$/, "");
							const rowContent = (
								<>
									<CharacterAvatar url={p.avatarUrl} size={28} className="rounded-[6px]" />
									<span className="min-w-0 flex-1">
										<span className="flex items-center gap-1.5">
											<ClassText classId={p.classId} className="truncate font-medium">
												{p.name}
											</ClassText>
											<span className="num text-xs text-muted-foreground">{p.level}</span>
										</span>
										<span className="flex items-center gap-1 text-muted-foreground">
											<span className="truncate">{place(p) || "Somewhere"}</span>
											{!p.spot && <span className="shrink-0 text-muted-foreground/60">· Instance</span>}
										</span>
									</span>
									<span
										className={cn(
											"num shrink-0 text-xs",
											online ? "font-medium text-foreground" : "text-muted-foreground",
										)}
										title={now !== null ? new Date(p.at).toLocaleString() : undefined}
									>
										{timeLabel}
									</span>
								</>
							);

							return (
								<li
									key={p.slug}
									className={cn(
										"group flex min-w-0 items-center transition-colors hover:bg-hover @[40rem]:border-b @[40rem]:border-border/60 @[40rem]:odd:border-r",
										hover === p.slug && !on && "bg-hover",
										on && "bg-selected shadow-[inset_2px_0_0_var(--highlight)]",
									)}
									onMouseEnter={() => setHover(p.slug)}
									onMouseLeave={() => setHover(null)}
								>
									{p.spot ? (
										<>
											<button
												type="button"
												onClick={() => pick(p)}
												aria-pressed={on}
												title="Show on the map"
												className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left text-[0.8125rem] outline-none focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:py-3"
											>
												{rowContent}
											</button>
											<Link
												to="/c/$region/$slug"
												params={{ region, slug: p.slug }}
												aria-label={`${p.name}'s page`}
												title={`${p.name}'s page`}
												className="flex shrink-0 items-center self-stretch px-2.5 text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:px-3.5"
											>
												<HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={1.75} />
											</Link>
										</>
									) : (
										<Link
											to="/c/$region/$slug"
											params={{ region, slug: p.slug }}
											title="In an instance — open character page"
											className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-2.5 pl-3 text-left text-[0.8125rem] outline-none focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:py-3 pointer-coarse:pr-3.5"
										>
											{rowContent}
											<HugeiconsIcon
												icon={ArrowRight01Icon}
												size={14}
												strokeWidth={1.75}
												className="shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground"
											/>
										</Link>
									)}
								</li>
							);
						})}
					</ul>
				)}
			</div>
		</div>
	);
}
