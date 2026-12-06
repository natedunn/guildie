import { api } from "@convex/_generated/api";
import { ROSTER_MIN_LEVEL } from "@convex/shared/characters";
import { ARMOR_SUBCLASS, CLASS_RULES, type ProficiencyType, proficienciesOf } from "@convex/shared/proficiencies";
import { PRIORITY_STATS } from "@convex/shared/statPriority";
import { canPrefer, typesOf } from "@convex/shared/upgrades";
import { CLASSES, className, type Region, raceName } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import {
	ArrowDown01Icon,
	ArrowUp01Icon,
	CheckmarkBadge01Icon,
	FilterHorizontalIcon,
	GameController03Icon,
	HourglassIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { type ReactNode, useMemo } from "react";
import { UNFETCHED_NOTE } from "@/components/character-avatar";
import { ClassText } from "@/components/class-name";
import { AUTO, nameOf, strictness } from "@/components/gear-preference";
import { GROUPS } from "@/components/proficiencies";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SearchInput } from "@/components/ui/search-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ago } from "@/lib/format";
import { useSearchText } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import { useRememberedSearch } from "@/lib/view-prefs";

// The roster has more to show than fits in one table, so it has views:
// Name and Level always, then each view's columns. What you're looking at
// lives in the URL so a link opens on it: the view (?view=stats), the search
// (?q=), the class (?class=druid), the sort (?sort=ilvl&dir=asc) and the
// Filter menu (?max=true&low=true&unclaimed=false). Sort and filters are also
// remembered for signed-in players (lib/view-prefs.ts).
const VIEWS = [
	{ key: "overview", label: "Overview" },
	{ key: "stats", label: "Stat priority" },
	{ key: "gear", label: "Gear" },
	{ key: "professions", label: "Professions" },
] as const;
type View = (typeof VIEWS)[number]["key"];

type SortKey = "name" | "level" | "class" | "ilvl" | "seen" | "profession";
const SORT_KEYS: SortKey[] = ["name", "level", "class", "ilvl", "seen", "profession"];
/** Numbers and dates sort highest first when you pick them; text A to Z. */
const startsDesc = (key: SortKey) => key === "level" || key === "ilvl" || key === "seen";

/** ?class= is the class's name: "druid". */
const classSlug = (id: number) => className(id).toLowerCase().replace(/\s+/g, "");
const CLASS_BY_SLUG = new Map(Object.keys(CLASSES).map((id) => [classSlug(Number(id)), Number(id)]));

/**
 * Only what differs from the default is in the URL: sort by level (highest
 * first), under level 10 and level 60-only off, unclaimed characters shown.
 * `dir` only when it's the other way from how that column starts.
 */
type Search = {
	view?: Exclude<View, "overview">;
	q?: string;
	class?: string;
	sort?: Exclude<SortKey, "level">;
	dir?: "asc" | "desc";
	max?: true;
	low?: true;
	unclaimed?: false;
};
const REMEMBERED = ["sort", "dir", "max", "low", "unclaimed"] as const;

const parseSearch = (search: Record<string, unknown>): Search => {
	const out: Search = {};
	if (search.view === "stats" || search.view === "gear" || search.view === "professions") out.view = search.view;
	// The router parses "?q=60" as a number; take it back as text.
	if ((typeof search.q === "string" && search.q) || typeof search.q === "number") out.q = String(search.q);
	if (typeof search.class === "string" && CLASS_BY_SLUG.has(search.class)) out.class = search.class;
	if (SORT_KEYS.includes(search.sort as SortKey) && search.sort !== "level") out.sort = search.sort as Search["sort"];
	if (search.dir === "asc" || search.dir === "desc") out.dir = search.dir;
	if (search.max === true) out.max = true;
	if (search.low === true) out.low = true;
	if (search.unclaimed === false) out.unclaimed = false;
	return out;
};

export const Route = createFileRoute("/g/$region/$slug/")({
	// The layout ($slug.tsx) loads the guild and draws its header.
	validateSearch: parseSearch,
	component: GuildPage,
});

/** Who the Filter menu leaves out; by default only characters under level 10. */
type Filters = { maxOnly: boolean; underMin: boolean; unclaimed: boolean };
const NO_FILTERS: Filters = { maxOnly: false, underMin: false, unclaimed: true };

function GuildPage() {
	const params = Route.useParams();
	const { data } = useSuspenseQuery(
		convexQuery(api.guilds.get, { region: params.region as Region, slug: params.slug }),
	);
	if (!data || data.hidden) return null;
	return <Roster members={data.members} />;
}

type GuildData = NonNullable<FunctionReturnType<typeof api.guilds.get>>;
type Member = Extract<GuildData, { hidden: false }>["members"][number];

function Roster({ members }: { members: Member[] }) {
	const { values, set } = useRememberedSearch({
		page: "roster",
		search: Route.useSearch(),
		remembered: REMEMBERED,
		parse: parseSearch,
	});
	const view: View = values.view ?? "overview";
	const setView = (v: View) => set({ view: v === "overview" ? undefined : v });
	const [search, setSearch] = useSearchText(values.q, (q) => set({ q }));
	const classFilter = (values.class && CLASS_BY_SLUG.get(values.class)) ?? null;
	const setClassFilter = (id: number | null) => set({ class: id === null ? undefined : classSlug(id) });
	const filters: Filters = {
		maxOnly: values.max === true,
		underMin: values.low === true,
		unclaimed: values.unclaimed !== false,
	};
	const setFilters = (f: Filters) =>
		set({ max: f.maxOnly || undefined, low: f.underMin || undefined, unclaimed: f.unclaimed ? undefined : false });
	const sortKey: SortKey = values.sort ?? "level";
	const sort = { key: sortKey, desc: values.dir ? values.dir === "desc" : startsDesc(sortKey) };
	const setSort = (key: SortKey) => {
		const desc = sort.key === key ? !sort.desc : startsDesc(key);
		set({
			sort: key === "level" ? undefined : key,
			dir: desc === startsDesc(key) ? undefined : desc ? "desc" : "asc",
		});
	};

	const rows = useMemo(() => {
		// Every word must match somewhere: "night elf druid", "tailoring 60".
		const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
		const haystack = (m: Member) =>
			[
				m.name,
				m.surname,
				raceName(m.raceId),
				className(m.classId),
				...(m.professions ?? []).map((p) => p.name),
				...(m.talentTrees ?? []).map((t) => t.name),
				// Either spec: "holy" finds a priest who heals in their off spec.
				...(m.offTalentTrees ?? []).map((t) => t.name),
				// "who wants intellect"
				...(m.statPriority?.stats ?? []).slice(0, 3).map((s) => PRIORITY_STATS[s]),
				// "prefers mail"
				...preferredTypes(m, "armor").map((t) => nameOf("armor", t)),
				...preferredTypes(m, "weapon").map((t) => nameOf("weapon", t)),
			]
				.filter(Boolean)
				.join(" ")
				.toLowerCase();
		const filtered = members.filter(
			(m) =>
				(words.length === 0 || ((text) => words.every((w) => text.includes(w)))(haystack(m))) &&
				(classFilter === null || m.classId === classFilter) &&
				(!filters.maxOnly || m.level === 60) &&
				(filters.underMin || m.level >= ROSTER_MIN_LEVEL) &&
				(filters.unclaimed || m.claimed),
		);
		const value = (m: Member): string | number => {
			switch (sort.key) {
				case "name":
					return m.name.toLowerCase();
				case "level":
					return m.level;
				case "class":
					return className(m.classId);
				case "ilvl":
					return m.averageItemLevel ?? -1;
				case "seen":
					return m.synced?.at ?? 0;
				case "profession":
					return primaryProfessions(m)[0]?.name ?? "~";
			}
		};
		return filtered.sort((a, b) => {
			const [x, y] = [value(a), value(b)];
			const cmp = x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name);
			return sort.desc ? -cmp : cmp;
		});
	}, [members, search, classFilter, filters.maxOnly, filters.underMin, filters.unclaimed, sort.key, sort.desc]);

	// Under level 10 are hidden by default; say how many next to Filter.
	const hiddenLow = filters.underMin ? 0 : members.filter((m) => m.level < ROSTER_MIN_LEVEL).length;

	const classCounts = useMemo(() => {
		const counts = new Map<number, number>();
		for (const m of members) counts.set(m.classId, (counts.get(m.classId) ?? 0) + 1);
		return counts;
	}, [members]);

	const header = (key: SortKey, label: ReactNode, align?: "right", className?: string) => (
		<TableHead
			className={cn(align === "right" && "text-right", className)}
			aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : undefined}
		>
			<button
				type="button"
				className={cn(
					"inline-flex items-center gap-1 hover:text-foreground",
					align === "right" && "flex-row-reverse",
					sort.key === key && "text-foreground",
				)}
				onClick={() => setSort(key)}
			>
				{label}
				<HugeiconsIcon
					icon={sort.key === key && sort.desc ? ArrowDown01Icon : ArrowUp01Icon}
					size={12}
					strokeWidth={2}
					className={cn(sort.key !== key && "invisible")}
				/>
			</button>
		</TableHead>
	);

	return (
		<section className="@container pb-10">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
				<SearchInput
					value={search}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search"
					wrapperClassName="w-full sm:w-64"
				/>
				<div className="flex flex-wrap gap-1">
					<button
						type="button"
						className="chip"
						data-active={classFilter === null}
						onClick={() => setClassFilter(null)}
					>
						All <span className="num text-muted-foreground">{members.length}</span>
					</button>
					{Object.entries(CLASSES)
						.filter(([id]) => classCounts.has(Number(id)))
						.map(([id, c]) => (
							<button
								key={id}
								type="button"
								onClick={() => setClassFilter(classFilter === Number(id) ? null : Number(id))}
								className="chip"
								data-active={classFilter === Number(id)}
							>
								<ClassText classId={Number(id)}>{c.name}</ClassText>
								<span className="num text-muted-foreground">{classCounts.get(Number(id))}</span>
							</button>
						))}
				</div>
				<div className="ml-auto flex items-center gap-2">
					{hiddenLow > 0 && (
						<button
							type="button"
							className="text-xs text-muted-foreground hover:text-foreground"
							title="Show them"
							onClick={() => setFilters({ ...filters, underMin: true })}
						>
							<span className="num">{hiddenLow}</span> under level {ROSTER_MIN_LEVEL} hidden
						</button>
					)}
					<FilterMenu filters={filters} onChange={setFilters} />
				</div>
			</div>

			<Tabs value={view} onValueChange={(v) => setView(v as View)}>
				<TabsList>
					{VIEWS.map((v) => (
						<TabsTrigger key={v.key} value={v.key}>
							{v.label}
						</TabsTrigger>
					))}
				</TabsList>
			</Tabs>

			<Table className="table-sticky roster-table w-max min-w-full">
				<TableHeader>
					<TableRow>
						{header("name", "Name")}
						{header("level", "Level", "right")}
						{/* Every column at every width: a narrow pane scrolls the table
						    sideways (.roster-table in app.css). */}
						{view === "overview" && (
							<>
								{header("class", "Race and class")}
								<TableHead>Talents</TableHead>
								{header("ilvl", "Item level", "right")}
								{header("seen", "Last synced", "right")}
							</>
						)}
						{view === "stats" && (
							<>
								<TableHead>Talents</TableHead>
								<TableHead>1st</TableHead>
								<TableHead>2nd</TableHead>
								<TableHead>3rd</TableHead>
							</>
						)}
						{view === "gear" && (
							<>
								<TableHead>Wears</TableHead>
								<TableHead>Wields</TableHead>
								<TableHead>Prefers armor</TableHead>
								<TableHead>Prefers weapons</TableHead>
								<TableHead>Stats</TableHead>
								<TableHead>Set by</TableHead>
							</>
						)}
						{view === "professions" && (
							<>
								{header("profession", "Professions")}
								<TableHead>Secondary</TableHead>
							</>
						)}
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((m) => (
						<TableRow key={m._id}>
							<TableCell>
								<Link
									to="/c/$region/$slug"
									params={(p) => ({ region: p.region ?? "us", slug: m.slug })}
									className="hover:underline underline-offset-4"
								>
									<ClassText classId={m.classId} className="font-medium">
										{m.name}
									</ClassText>{" "}
									<span className="text-muted-foreground">{m.surname}</span>
								</Link>
								{!m.synced && (
									<Tooltip>
										<TooltipTrigger
											render={
												<span
													className="ml-1.5 inline-flex translate-y-[2px] text-muted-foreground/60"
													role="img"
													aria-label="Not published by Blizzard yet"
												/>
											}
										>
											<HugeiconsIcon icon={HourglassIcon} size={13} strokeWidth={1.75} />
										</TooltipTrigger>
										<TooltipContent side="right" className="block max-w-72">
											{UNFETCHED_NOTE}
										</TooltipContent>
									</Tooltip>
								)}
								{m.claimed && (
									<Tooltip>
										<TooltipTrigger
											render={
												<span
													className="ml-1.5 inline-flex translate-y-[2px] text-muted-foreground/70 hover:text-foreground"
													role="img"
													aria-label={m.battletag ? `Claimed by ${m.battletag}` : "Claimed on Guildie"}
												/>
											}
										>
											<HugeiconsIcon icon={CheckmarkBadge01Icon} size={14} strokeWidth={1.75} />
										</TooltipTrigger>
										{/* Only guild members get BattleTags (guilds.get), and only from players who haven't hidden theirs. */}
										<TooltipContent side="right" className="block max-w-72 space-y-0.5">
											{m.battletag && <p className="font-medium">{m.battletag}</p>}
											<p className={m.battletag ? "text-muted-foreground" : undefined}>Claimed on Guildie</p>
										</TooltipContent>
									</Tooltip>
								)}
								{m.main && (
									<span className="pill ml-1.5 px-1.5 py-0 text-[0.6875rem]" title="Their main">
										Main
									</span>
								)}
							</TableCell>
							<TableCell className="num text-right">{m.level}</TableCell>
							{view === "overview" && (
								<>
									<TableCell>
										<span className="text-muted-foreground">{raceName(m.raceId)} </span>
										<ClassText classId={m.classId}>{className(m.classId)}</ClassText>
									</TableCell>
									<TalentsCell member={m} />
									<TableCell className="num text-right">{m.averageItemLevel ?? ""}</TableCell>
									<TableCell className="num text-right text-muted-foreground">
										<LastSynced synced={m.synced} />
									</TableCell>
								</>
							)}
							{view === "stats" && <StatCells member={m} />}
							{view === "gear" && <GearCells member={m} />}
							{view === "professions" && (
								<>
									<TableCell className="num">
										{professionList(primaryProfessions(m)) || (m.profileMissing ? "–" : "")}
									</TableCell>
									<TableCell className="num text-muted-foreground">
										{professionList((m.professions ?? []).filter((p) => p.secondary))}
									</TableCell>
								</>
							)}
						</TableRow>
					))}
				</TableBody>
			</Table>
			{rows.length === 0 && <p className="py-6 text-center text-muted-foreground">Nobody matches.</p>}
			<p className="mt-4 text-xs text-muted-foreground">
				{view === "stats"
					? "What each character looks for on gear, from their main talent tree. A general guide; players can change their own on their character's page."
					: view === "gear"
						? "What each character can wear and wield at their level, and what they look for on gear. From their talents unless the player set it on their character's Preferences."
						: "Talents, professions, gear and last synced fill in once a character is level 10 and has logged out. Blizzard's API doesn't say who's online right now."}
			</p>
		</section>
	);
}

/** The Filter menu next to the class chips: who to leave out of the table. */
function FilterMenu({ filters, onChange }: { filters: Filters; onChange: (next: Filters) => void }) {
	const active = (Object.keys(NO_FILTERS) as (keyof Filters)[]).filter((k) => filters[k] !== NO_FILTERS[k]).length;
	const toggle = (key: keyof Filters) => (checked: boolean) => onChange({ ...filters, [key]: checked });
	return (
		<DropdownMenu>
			<DropdownMenuTrigger className="chip" data-active={active > 0}>
				<HugeiconsIcon icon={FilterHorizontalIcon} size={13} strokeWidth={1.75} />
				Filter
				{active > 0 && <span className="num text-muted-foreground">{active}</span>}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-56">
				<DropdownMenuCheckboxItem checked={filters.maxOnly} onCheckedChange={toggle("maxOnly")}>
					Level 60 only
				</DropdownMenuCheckboxItem>
				<DropdownMenuCheckboxItem checked={filters.underMin} onCheckedChange={toggle("underMin")}>
					Show under level {ROSTER_MIN_LEVEL}
				</DropdownMenuCheckboxItem>
				<DropdownMenuCheckboxItem checked={filters.unclaimed} onCheckedChange={toggle("unclaimed")}>
					Show unclaimed characters
				</DropdownMenuCheckboxItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

const primaryProfessions = (m: Member) => (m.professions ?? []).filter((p) => !p.secondary);
const professionList = (list: Member["professions"]) =>
	(list ?? []).map((p) => `${p.name}${p.skill ? ` ${p.skill}` : ""}`).join(", ");

/**
 * Points per tree, main tree first: "Feral 21 · Restoration 5". With dual
 * spec, the main spec's build and the off spec's tree after a slash
 * ("Holy 31 · Discipline 20 / Shadow"), its points on hover.
 */
function TalentsCell({ member: m }: { member: Member }) {
	const off = m.offTalentTrees?.[0];
	return (
		<TableCell className="num">
			{m.talentTrees?.map((t, i) => (
				<span key={t.id} className={cn(i > 0 && "text-muted-foreground")}>
					{i > 0 && " · "}
					{t.name} {t.points}
				</span>
			))}
			{off && (
				<Tooltip>
					<TooltipTrigger render={<span className="text-muted-foreground" />}> / {off.name}</TooltipTrigger>
					<TooltipContent side="left">
						Off spec: {m.offTalentTrees?.map((t) => `${t.name} ${t.points}`).join(" · ")}
					</TooltipContent>
				</Tooltip>
			)}
		</TableCell>
	);
}

/**
 * The stat priority view's cells: their talents, then first to third. A
 * player's own choice is marked, since it no longer follows the talents.
 */
function StatCells({ member: m }: { member: Member }) {
	const p = m.statPriority;
	return (
		<>
			<TalentsCell member={m} />
			{[0, 1, 2].map((i) => (
				<TableCell key={i} className={cn(i > 0 && "text-muted-foreground")}>
					{p ? PRIORITY_STATS[p.stats[i]] : ""}
					{i === 2 && p?.chosen && (
						<Tooltip>
							<TooltipTrigger render={<span className="ml-1.5 text-muted-foreground/70" />}>set</TooltipTrigger>
							<TooltipContent side="left">
								{p.tree ? `Chosen by the player: ${p.tree}'s priority` : "Chosen by the player"}, not from their talents
							</TooltipContent>
						</Tooltip>
					)}
				</TableCell>
			))}
		</>
	);
}

type Synced = { kind: "app"; at?: number } | { kind: "blizzard"; at: number; checkedAt?: number } | undefined;

const fullTime = (at: number) =>
	new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * How current a character's data is. A small controller icon when it came
 * from the game itself (the player's Guildie app synced it); otherwise
 * Blizzard's, as of their last logout. Hover says which.
 */
function LastSynced({ synced }: { synced: Synced }) {
	if (!synced?.at) return null;
	return (
		<Tooltip>
			<TooltipTrigger render={<span className="inline-flex items-center justify-end gap-1.5" />}>
				{synced.kind === "app" && (
					<HugeiconsIcon
						icon={GameController03Icon}
						size={14}
						strokeWidth={1.75}
						className="text-foreground/80"
						aria-label="Synced in game"
					/>
				)}
				{ago(synced.at)}
			</TooltipTrigger>
			<TooltipContent side="left">
				{synced.kind === "app" ? (
					<>Synced from the game with the Guildie app, {fullTime(synced.at)}</>
				) : (
					<>
						From Blizzard, as of their last logout ({fullTime(synced.at)})
						{synced.checkedAt ? `. Checked ${ago(synced.checkedAt)}.` : ""}
					</>
				)}
			</TooltipContent>
		</Tooltip>
	);
}

/** The armor or weapon types a member's player prefers, first to last; ones their class can't use are left out (as gearPrefs does). */
const preferredTypes = (m: Member, kind: "armor" | "weapon") =>
	typesOf(m.gearPreference?.[kind]).filter((t) => canPrefer(CLASS_RULES[m.classId], kind, t));

const isShield = (t: ProficiencyType) => t.key === `armor:${ARMOR_SUBCLASS.SHIELD}`;

/**
 * The Gear view's cells: what the class can use at their level (the heaviest
 * body armor and shields; weapons, hover for everything with the levels later
 * ones come at), the armor and weapon types and stats they look for, and
 * whether the player set those or they follow the talents.
 */
function GearCells({ member: m }: { member: Member }) {
	const all = proficienciesOf(m.classId);
	const now = all.filter((p) => p.from <= m.level);
	const body = all.filter((p) => p.type.group === "armor");
	const best = body.filter((p) => p.from <= m.level).at(-1);
	const next = body.find((p) => p.from > m.level);
	const shield = now.find((p) => isShield(p.type));
	const weapons = now.filter(
		(p) => p.type.group === "melee" || p.type.group === "ranged" || p.type.kind === "dualWield",
	);
	const p = m.statPriority;
	const gearSet = preferredTypes(m, "armor").length > 0 || preferredTypes(m, "weapon").length > 0;

	return (
		<>
			<TableCell>
				{best?.type.name}
				{shield && <span className="text-muted-foreground">, {shield.type.name}</span>}
				{next && (
					<span className="text-muted-foreground">
						{best ? " · " : ""}
						{next.type.name} at <span className="num">{next.from}</span>
					</span>
				)}
			</TableCell>
			<TableCell>
				{all.length > 0 && (
					<Tooltip>
						<TooltipTrigger render={<span className="block max-w-64 truncate" />}>
							{weapons.map((w) => w.type.name).join(", ")}
						</TooltipTrigger>
						<TooltipContent side="bottom" className="block max-w-80">
							<CanUseList all={all} level={m.level} />
						</TooltipContent>
					</Tooltip>
				)}
			</TableCell>
			<PreferenceCell member={m} kind="armor" />
			<PreferenceCell member={m} kind="weapon" />
			<TableCell>
				{p?.stats.slice(0, 3).map((s, i) => (
					<span key={s} className={cn(i > 0 && "text-muted-foreground")}>
						{i > 0 && ", "}
						{PRIORITY_STATS[s]}
					</span>
				))}
			</TableCell>
			<TableCell className="text-muted-foreground">
				{(p || gearSet) && (
					<Tooltip>
						<TooltipTrigger render={<span className={cn(p?.chosen || gearSet ? "text-foreground" : undefined)} />}>
							{p?.chosen || gearSet ? "Player" : "Talents"}
						</TooltipTrigger>
						<TooltipContent side="left" className="block max-w-72 space-y-1">
							<p>
								Stats:{" "}
								{!p
									? "none for this class yet"
									: p.chosen
										? p.tree
											? `chosen by the player (${p.tree}'s priority)`
											: "the player's own"
										: `from their talents (${p.tree})`}
							</p>
							<p>Armor and weapon types: {gearSet ? "chosen by the player" : "not set, any they can use"}</p>
						</TooltipContent>
					</Tooltip>
				)}
			</TableCell>
		</>
	);
}

/** Preferred types first to last and how strictly, or what no preference means (muted). */
function PreferenceCell({ member: m, kind }: { member: Member; kind: "armor" | "weapon" }) {
	const types = preferredTypes(m, kind);
	if (!types.length) return <TableCell className="text-muted-foreground/60">{AUTO[kind]}</TableCell>;
	return (
		<TableCell>
			{types.map((t) => nameOf(kind, t)).join(", ")}
			<span className="text-muted-foreground">, {strictness(types.length, !!m.gearPreference?.[kind]?.strict)}</span>
		</TableCell>
	);
}

/** Everything a class can use, by group, later ones muted with their level (like a character's "Can use"). */
function CanUseList({ all, level }: { all: ReturnType<typeof proficienciesOf>; level: number }) {
	return (
		<dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
			{GROUPS.map((g) => {
				const list = all.filter((p) => p.type.group === g.key);
				if (!list.length) return null;
				return (
					<div key={g.key} className="contents">
						<dt className="text-muted-foreground">{g.label}</dt>
						<dd>
							{list.map((p, i) => (
								<span key={p.type.key} className={cn(p.from > level && "text-muted-foreground")}>
									{i > 0 && ", "}
									{p.type.name}
									{p.from > level && <span className="num"> at {p.from}</span>}
								</span>
							))}
						</dd>
					</div>
				);
			})}
		</dl>
	);
}
