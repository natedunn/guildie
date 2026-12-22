import { api } from "@convex/_generated/api";
import { locate, MAP_NAMES, WORLD_MAPS, type WorldMapKey } from "@convex/shared/worldMap";
import { CLASSES, type Region } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";
import { CharacterAvatar } from "@/components/character-avatar";
import { ClassText } from "@/components/class-name";
import { SearchInput } from "@/components/ui/search-input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ago } from "@/lib/format";
import { type Cluster, clusterSpots, fanOffsets, fanReach } from "@/lib/map-clusters";
import { cn } from "@/lib/utils";

// Map: where the guild's members are in game (convex/locations.ts). One tab
// per world map (shared/worldMap.ts): Azeroth, with every zone's border, and
// Zephras Isle. A dot in the class color per character (their headshot while
// they're in game), and the list of who was seen where and when beside it.
// Positions come from the desktop app's live sync, every couple of minutes,
// so only players who have it on are here. Online dots pulse. Dots that would
// overlap share one marker with a count, which fans out on hover, on tap, or
// when one of its people is hovered or picked in the list. The list groups by
// continent, online first. Hovering a dot or a row marks the other (one
// `hover`, set and cleared by pointer events, so moving fast between dots
// never leaves the wrong one marked); clicking a row picks that character out
// on the map (switching tab if need be) until it's clicked again or dismissed
// with Escape.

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

/** The element's size on screen, once mounted (null in the server render). */
function useSize(ref: RefObject<HTMLElement | null>) {
	const [size, setSize] = useState<{ width: number; height: number } | null>(null);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref]);
	return size;
}

/** One hovered character for the dots and the list: entering sets it; leaving clears it only if it's still that one. */
type HoverSet = { enter: (slug: string) => void; leave: (slug: string) => void };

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
	/** The crowd the pointer or focus opened (crowds holding the hovered or picked character open by themselves). */
	const [openCrowd, setOpenCrowd] = useState<string | null>(null);
	const mapRef = useRef<HTMLElement>(null);
	const size = useSize(mapRef);
	const hovers: HoverSet = {
		enter: (slug) => setHover(slug),
		leave: (slug) => setHover((h) => (h === slug ? null : h)),
	};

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
	// Freshest first, so they anchor their crowds; drawn last (on top).
	const crowds = clusterSpots(
		people.filter((p) => p.spot?.key === on),
		(p) => p.spot ?? { x: 0, y: 0 },
		(p) => p.slug,
		size,
	).reverse();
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
						{crowds.map((c) => (
							<Crowd
								key={c.id}
								crowd={c}
								now={now}
								hover={hover}
								picked={picked}
								hovers={hovers}
								open={
									c.members.length > 1 &&
									(openCrowd === c.id || c.members.some((m) => m.slug === hover || m.slug === picked))
								}
								setOpen={(open) => setOpenCrowd((o) => (open ? c.id : o === c.id ? null : o))}
								onDismiss={() => {
									setPicked(null);
									setHover(null);
								}}
							/>
						))}
					</section>
					<aside aria-label="Guildmates on the map" className="relative min-w-0 lg:flex-1">
						<People
							people={people}
							now={now}
							hover={hover}
							picked={picked}
							hovers={hovers}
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

/** Why you aren't on the map yet, from your desktop app's last check-in (locations.ts whyNotOnMap). */
function NotOnMap({ hint }: { hint: Hint }) {
	const link = "text-foreground underline underline-offset-4";
	return (
		<p className="surface-card px-3.5 py-2.5 text-[0.8125rem] text-muted-foreground">
			<span className="font-medium text-foreground">You're not on the map yet. </span>
			{hint === "app" ? (
				<>
					Players show up while they play with the Guildie desktop app running.{" "}
					<Link to="/settings/app" className={link}>
						Get the app
					</Link>
				</>
			) : hint === "unknown" ? (
				<>
					Check that your Guildie app is up to date: quit it from the tray and open it again. It shows you here while
					you play, unless you chose <span className="text-foreground">When you reload or log out</span> in Guildie's
					settings in game.
				</>
			) : hint === "live-off" ? (
				<>
					Live sync is off. In game, open Guildie's settings (Options → AddOns → Guildie), choose{" "}
					<span className="text-foreground">Live, as you play</span> and type /reload.
				</>
			) : (
				<>
					Your Guildie app can't see the Guildie square. Check that nothing covers it (an overlay like Discord's or
					NVIDIA's), or move it: in game, press Escape, choose Edit Mode and drag the square.{" "}
					<Link to="/settings/experimental" className={link}>
						Settings → Experimental
					</Link>{" "}
					shows what live sync is doing.
				</>
			)}
		</p>
	);
}

/** Waits this long before closing a crowd the pointer left, so crossing the gap between its dots doesn't. */
const CROWD_CLOSE_MS = 150;

/**
 * Where the dots of one spot are: one dot, or a crowd. A crowd is a marker
 * with a count; open, its dots fan out around it and the marker fades. Its
 * dots stay mounted while it's closed (stacked on the marker, hidden), so
 * opening is a transition rather than a jump. The box itself has no size;
 * its hover area (open crowds only) keeps the pointer inside while it moves
 * between the dots.
 */
function Crowd({
	crowd,
	now,
	hover,
	picked,
	hovers,
	open,
	setOpen,
	onDismiss,
}: {
	crowd: Cluster<Located>;
	now: number | null;
	hover: string | null;
	picked: string | null;
	hovers: HoverSet;
	open: boolean;
	setOpen: (open: boolean) => void;
	onDismiss: () => void;
}) {
	const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(closing.current), []);
	const many = crowd.members.length > 1;
	const offsets = many ? fanOffsets(crowd.members.length) : [{ x: 0, y: 0 }];
	const anyOnline = crowd.members.some((p) => isOnline(p, now));
	const reach = fanReach(crowd.members.length);
	const keep = () => clearTimeout(closing.current);
	const close = () => {
		clearTimeout(closing.current);
		closing.current = setTimeout(() => setOpen(false), CROWD_CLOSE_MS);
	};
	return (
		<div
			role="group"
			aria-label={many ? `${crowd.members.length} guildmates` : undefined}
			className={cn(
				"absolute z-10 size-0",
				crowd.members.some((m) => m.slug === hover) && "z-20",
				crowd.members.some((m) => m.slug === picked) && "z-30",
				open && "z-40",
			)}
			style={{ left: `${crowd.x * 100}%`, top: `${crowd.y * 100}%` }}
			onPointerEnter={(e) => {
				keep();
				// Touch opens on tap (the marker's click), not on the pointer arriving.
				if (many && e.pointerType === "mouse") setOpen(true);
			}}
			onPointerLeave={() => many && close()}
			onFocus={() => {
				keep();
				if (many) setOpen(true);
			}}
			onBlur={(e) => {
				if (many && !e.currentTarget.contains(e.relatedTarget as Node | null)) close();
			}}
		>
			{many && open && (
				<div
					aria-hidden
					className="absolute flex items-center justify-center rounded-full"
					style={{ width: reach * 2, height: reach * 2, left: -reach, top: -reach }}
				>
					{/* Sets the crowd off from the map art; the hover area reaches a little further. */}
					<span
						className="block rounded-full bg-black/35 ring-1 ring-white/15"
						style={{ width: reach * 2 - 16, height: reach * 2 - 16 }}
					/>
				</div>
			)}
			{many && (
				<button
					type="button"
					aria-expanded={open}
					aria-label={`${crowd.members.length} guildmates here: ${crowd.members.map((m) => m.name).join(", ")}`}
					onClick={() => setOpen(!open)}
					className={cn(
						"absolute top-0 left-0 inline-flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none transition-[opacity,transform] duration-150",
						open && "pointer-events-none scale-75 opacity-0",
					)}
				>
					{anyOnline && !open && <Pulse className="bg-foreground/70" />}
					<span className="num relative inline-flex size-6 items-center justify-center rounded-full border border-foreground/70 bg-background/90 text-[0.6875rem] font-semibold text-foreground">
						{crowd.members.length}
					</span>
				</button>
			)}
			{crowd.members.map((p, i) => (
				<Dot
					key={p.slug}
					person={p}
					now={now}
					offset={open ? (offsets[i] ?? { x: 0, y: 0 }) : { x: 0, y: 0 }}
					hidden={many && !open}
					hovered={hover === p.slug}
					picked={picked === p.slug}
					hovers={hovers}
					onDismiss={onDismiss}
				/>
			))}
		</div>
	);
}

/** A slow ring in the dot's color for someone in game now; still for those who'd rather (reduced motion). */
function Pulse({ className }: { className?: string }) {
	return <span aria-hidden className={cn("map-pulse absolute inset-0 rounded-full", className)} />;
}

function Dot({
	person: p,
	now,
	offset,
	hidden,
	hovered,
	picked,
	hovers,
	onDismiss,
}: {
	person: Located;
	now: number | null;
	/** From its crowd's center, in pixels. */
	offset: { x: number; y: number };
	/** Stacked in a closed crowd: not drawn, not reachable. */
	hidden: boolean;
	hovered: boolean;
	picked: boolean;
	hovers: HoverSet;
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
			open={!hidden && (hovered || picked)}
			onOpenChange={(open, details) => {
				// The page owns hover; the tooltip only reports Escape.
				if (!open && details.reason === "escape-key") onDismiss();
			}}
		>
			<TooltipTrigger
				render={
					<Link
						to="/c/$region/$slug"
						params={{ region, slug: p.slug }}
						aria-label={`${p.name}, level ${p.level}, ${where}${when}`}
						aria-hidden={hidden || undefined}
						tabIndex={hidden ? -1 : undefined}
						onPointerEnter={() => hovers.enter(p.slug)}
						onPointerLeave={() => hovers.leave(p.slug)}
						onFocus={() => hovers.enter(p.slug)}
						onBlur={() => hovers.leave(p.slug)}
						className={cn(
							// Generous 24px hit area even for small offline dots so hovering and tapping aren't finicky.
							"group/dot absolute top-0 left-0 inline-flex size-6 items-center justify-center rounded-full outline-none transition-[transform,opacity] duration-200 ease-out",
							hovered && "z-10",
							picked && "z-20",
							hidden && "pointer-events-none opacity-0",
						)}
						style={
							{
								transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
								"--class": CLASSES[p.classId]?.color,
							} as CSSProperties
						}
					>
						<span
							className={cn(
								"relative block rounded-full transition-[transform,opacity] duration-150",
								face ? "size-6" : "size-2.5",
								!online && "opacity-75",
								(hovered || picked) && "opacity-100",
								hovered && !picked && (face ? "scale-120" : "scale-140"),
								picked && (face ? "scale-130" : "scale-160"),
								"group-focus-visible/dot:opacity-100",
								face ? "group-focus-visible/dot:scale-120" : "group-focus-visible/dot:scale-140",
							)}
						>
							{online && !hidden && <Pulse className="bg-(--class)" />}
							<span
								className={cn(
									"relative block size-full overflow-hidden rounded-full bg-(--class) transition-shadow duration-150",
									// In game now: the headshot in a ring of the class color. Earlier: a small dot.
									face ? "border-2 border-(--class)" : "border border-black/70",
									hovered && !picked && "ring-2 ring-white/85",
									picked && "ring-2 ring-highlight",
									"group-focus-visible/dot:ring-2 group-focus-visible/dot:ring-highlight",
								)}
							>
								{face && <img src={p.avatarUrl} alt="" className="size-full object-cover" draggable={false} />}
							</span>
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

/** The list's groups, in order: each map a position can be on (MAP_NAMES), then everyone in an instance. */
const INSTANCE_GROUP = "In an instance";
function groupsOf(people: Located[], now: number | null) {
	const groups = new Map<string, Located[]>([...Object.values(MAP_NAMES), INSTANCE_GROUP].map((n) => [n, []]));
	for (const p of people) {
		const name = (p.spot && p.map !== undefined && MAP_NAMES[p.map]) || INSTANCE_GROUP;
		groups.get(name)?.push(p);
	}
	return [...groups]
		.filter(([, list]) => list.length)
		.map(([name, list]) => ({
			name,
			// In game now first, then the most recently seen.
			people: list.sort((a, b) => Number(isOnline(b, now)) - Number(isOnline(a, now)) || b.at - a.at),
			online: list.filter((p) => isOnline(p, now)).length,
		}));
}

function People({
	people,
	now,
	hover,
	picked,
	hovers,
	pick,
	clearPick,
}: {
	people: Located[];
	now: number | null;
	hover: string | null;
	picked: string | null;
	hovers: HoverSet;
	pick: (p: Located) => void;
	clearPick: () => void;
}) {
	const region = Route.useParams().region;
	const [query, setQuery] = useState("");

	if (!people.length)
		return (
			<div className="surface-card flex flex-col gap-1.5 px-4 py-4 text-[0.8125rem] text-muted-foreground lg:absolute lg:inset-0">
				<p className="font-medium text-foreground">No one on the map yet</p>
				<p>Players show up here while they play with the Guildie app running.</p>
			</div>
		);

	const q = query.trim().toLowerCase();
	const visible = q
		? people.filter((p) => `${p.name} ${p.zone ?? ""} ${p.subzone ?? ""}`.toLowerCase().includes(q))
		: people;
	const onlineCount = now === null ? 0 : people.filter((p) => isOnline(p, now)).length;

	const row = (p: Located) => {
		const online = isOnline(p, now);
		const on = picked === p.slug;
		const timeLabel = now === null ? "" : online ? "Now" : ago(p.at, now)?.replace(/ ago$/, "");
		const rowContent = (
			<>
				<span className="relative shrink-0">
					<CharacterAvatar url={p.avatarUrl} size={28} className="rounded-[6px]" />
					{online && (
						<span
							aria-hidden
							className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface bg-(--class)"
							style={{ "--class": CLASSES[p.classId]?.color } as CSSProperties}
						/>
					)}
				</span>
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
					className={cn("num shrink-0 text-xs", online ? "font-medium text-foreground" : "text-muted-foreground")}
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
					"group flex min-w-0 items-center transition-colors @[40rem]:border-b @[40rem]:border-border/60 @[40rem]:odd:border-r",
					hover === p.slug && !on && "bg-hover",
					on && "bg-selected shadow-[inset_2px_0_0_var(--highlight)]",
				)}
				onPointerEnter={() => hovers.enter(p.slug)}
				onPointerLeave={() => hovers.leave(p.slug)}
			>
				{p.spot ? (
					<>
						<button
							type="button"
							onClick={() => pick(p)}
							onFocus={() => hovers.enter(p.slug)}
							onBlur={() => hovers.leave(p.slug)}
							aria-pressed={on}
							title="Show on the map"
							className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left text-[0.8125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:py-3"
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
						className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-2.5 pl-3 text-left text-[0.8125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:py-3 pointer-coarse:pr-3.5"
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
	};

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
					groupsOf(visible, now).map((g) => (
						<section key={g.name} aria-label={g.name}>
							<h3 className="sticky top-0 z-10 flex items-baseline justify-between gap-2 border-b border-border/60 bg-surface px-3 pt-2.5 pb-1.5 text-xs font-semibold text-muted-foreground">
								{g.name}
								<span className="num font-normal">
									{g.online > 0 && <span className="text-foreground">{g.online} online · </span>}
									{g.people.length}
								</span>
							</h3>
							<ul className="divide-y divide-border/60 py-1 @[40rem]:grid @[40rem]:grid-cols-2 @[40rem]:divide-y-0">
								{g.people.map(row)}
							</ul>
						</section>
					))
				)}
			</div>
		</div>
	);
}
