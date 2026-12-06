import { api } from "@convex/_generated/api";
import { ROSTER_MIN_LEVEL } from "@convex/shared/characters";
import { PRIORITY_STATS } from "@convex/shared/statPriority";
import { CLASSES, className, type Region, raceName } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import {
	ArrowDown01Icon,
	ArrowUp01Icon,
	CheckmarkBadge01Icon,
	FilterHorizontalIcon,
	HourglassIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, type ReactNode, useMemo } from "react";
import { UNFETCHED_NOTE } from "@/components/character-avatar";
import { ClassText } from "@/components/class-name";
import { AUTO, nameOf, strictness } from "@/components/gear-preference";
import { MemberPanel } from "@/components/roster/member-panel";
import { RosterViews } from "@/components/roster/roster-views";
import {
	CanUseList,
	gearOf,
	LastSynced,
	type Member,
	preferredTypes,
	primaryProfessions,
	professionList,
} from "@/components/roster/shared";
import { SpecIcon, topTree } from "@/components/spec-icon";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SearchInput } from "@/components/ui/search-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSearchText } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import { useRememberedSearch, viewPrefsQuery } from "@/lib/view-prefs";

// The roster: one table whose columns come from a view. Name and Level
// always, then the view's columns: a preset (Overview, Specs, Gear, Crafting),
// the player's own pick from Columns, or one they saved (per player,
// convex/viewPrefs.ts rosterViews). Clicking a member opens their panel on
// the right (?member=slug, member-panel.tsx) with everything else about them;
// their page is a click further. While it's open the table keeps the view's
// first columns and says which it hid.
//
// What you're looking at lives in the URL so a link opens on it: the view
// (?view=specs), its columns if changed (?cols=spec,stats), the member, the
// search (?q=), the class (?class=druid), the sort (?sort=ilvl&dir=asc) and
// the Filter menu (?max=true&low=true&unclaimed=false). Sort and filters are
// also remembered for signed-in players (lib/view-prefs.ts).

type SortKey = "name" | "level" | "class" | "ilvl" | "seen" | "profession";
const SORT_KEYS: SortKey[] = ["name", "level", "class", "ilvl", "seen", "profession"];
/** Numbers and dates sort highest first when you pick them; text A to Z. */
const startsDesc = (key: SortKey) => key === "level" || key === "ilvl" || key === "seen";

type Column = {
	label: string;
	/** In the Columns menu, when the header alone doesn't say it. */
	menu?: string;
	sort?: SortKey;
	align?: "right";
	cell: (m: Member) => ReactNode;
};

/** Every column the roster can show, in the order they appear. */
const COLUMNS = {
	race: {
		label: "Race and class",
		sort: "class",
		cell: (m) => (
			<TableCell>
				<span className="text-muted-foreground">{raceName(m.raceId)} </span>
				<ClassText classId={m.classId}>{className(m.classId)}</ClassText>
			</TableCell>
		),
	},
	spec: { label: "Spec", menu: "Spec (main / off)", cell: (m) => <SpecCell member={m} /> },
	wears: { label: "Wears", cell: (m) => <WearsCell member={m} /> },
	wields: { label: "Wields", cell: (m) => <WieldsCell member={m} /> },
	armorPref: { label: "Prefers armor", cell: (m) => <PreferenceCell member={m} kind="armor" /> },
	weaponPref: { label: "Prefers weapons", cell: (m) => <PreferenceCell member={m} kind="weapon" /> },
	stats: { label: "Stats to look for", cell: (m) => <StatsCell member={m} /> },
	setBy: { label: "Set by", menu: "Set by (player or talents)", cell: (m) => <SetByCell member={m} /> },
	professions: {
		label: "Professions",
		sort: "profession",
		cell: (m) => (
			<TableCell className="num">{professionList(primaryProfessions(m)) || (m.profileMissing ? "–" : "")}</TableCell>
		),
	},
	secondary: {
		label: "Secondary",
		menu: "Secondary professions",
		cell: (m) => (
			<TableCell className="num text-muted-foreground">
				{professionList((m.professions ?? []).filter((p) => p.secondary))}
			</TableCell>
		),
	},
	ilvl: {
		label: "Item level",
		sort: "ilvl",
		align: "right",
		cell: (m) => <TableCell className="num text-right">{m.averageItemLevel ?? ""}</TableCell>,
	},
	seen: {
		label: "Last synced",
		sort: "seen",
		align: "right",
		cell: (m) => (
			<TableCell className="num text-right text-muted-foreground">
				<LastSynced synced={m.synced} />
			</TableCell>
		),
	},
} satisfies Record<string, Column>;
type ColumnKey = keyof typeof COLUMNS;
const COLUMN_KEYS = Object.keys(COLUMNS) as ColumnKey[];
/** Valid keys, each once, in table order. */
const cleanColumns = (keys: string[]) => COLUMN_KEYS.filter((k) => keys.includes(k));

/** The built-in views (the roster's tabs before). */
const PRESETS = [
	{ key: "overview", label: "Overview", cols: ["race", "spec", "ilvl", "seen"] },
	{ key: "specs", label: "Specs", cols: ["spec", "stats", "ilvl", "seen"] },
	{ key: "gear", label: "Gear", cols: ["wears", "wields", "armorPref", "weaponPref", "stats", "setBy"] },
	{ key: "crafting", label: "Crafting", cols: ["professions", "secondary"] },
] as const satisfies { key: string; label: string; cols: ColumnKey[] }[];
type PresetKey = (typeof PRESETS)[number]["key"];
const presetOf = (key: PresetKey | undefined) => PRESETS.find((p) => p.key === (key ?? "overview")) ?? PRESETS[0];
/** With the member panel open: the view's first columns only. */
const COLUMNS_BESIDE_PANEL = 3;

/** ?class= is the class's name: "druid". */
const classSlug = (id: number) => className(id).toLowerCase().replace(/\s+/g, "");
const CLASS_BY_SLUG = new Map(Object.keys(CLASSES).map((id) => [classSlug(Number(id)), Number(id)]));

/**
 * Only what differs from the default is in the URL: the Overview view, sort
 * by level (highest first), under level 10 and level 60-only off, unclaimed
 * characters shown. `dir` only when it's the other way from how that column
 * starts. `cols` only when the columns differ from the view's.
 */
type Search = {
	view?: Exclude<PresetKey, "overview">;
	cols?: string;
	member?: string;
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
	if (PRESETS.some((p) => p.key !== "overview" && p.key === search.view)) out.view = search.view as Search["view"];
	// Older links: the Stat priority and Professions tabs, and Raid (now Specs).
	if (search.view === "stats" || search.view === "raid") out.view = "specs";
	if (search.view === "professions") out.view = "crafting";
	if (typeof search.cols === "string") {
		const cols = cleanColumns(search.cols.split(","));
		if (cols.length) out.cols = cols.join(",");
	}
	if (typeof search.member === "string" && /^[\p{L}\p{N}-]{1,64}$/u.test(search.member)) out.member = search.member;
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

function Roster({ members }: { members: Member[] }) {
	const params = Route.useParams();
	const { values, set } = useRememberedSearch({
		page: "roster",
		search: Route.useSearch(),
		remembered: REMEMBERED,
		parse: parseSearch,
	});
	const preset = presetOf(values.view);
	const columns: ColumnKey[] = values.cols ? cleanColumns(values.cols.split(",")) : [...preset.cols];
	const { data: prefs } = useSuspenseQuery(viewPrefsQuery);
	const saved = prefs?.rosterViews ?? [];
	// A saved view is active when its columns are the ones shown.
	const activeSaved = values.cols ? saved.find((v) => cleanColumns(v.cols).join(",") === columns.join(",")) : undefined;
	const setColumns = (cols: ColumnKey[]) => {
		const clean = cleanColumns(cols);
		set({ cols: clean.join(",") === preset.cols.join(",") ? undefined : clean.join(",") });
	};
	const selected = values.member ? members.find((m) => m.slug === values.member) : undefined;
	const select = (slug: string | undefined) => set({ member: slug });
	const shown = selected ? columns.slice(0, COLUMNS_BESIDE_PANEL) : columns;
	const hidden = columns.slice(shown.length);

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
			</div>

			<RosterViews
				presets={PRESETS}
				activePreset={values.cols ? undefined : preset.key}
				saved={saved}
				activeSaved={activeSaved?.name}
				options={COLUMN_KEYS.map((key) => ({ key, label: (COLUMNS[key] as Column).menu ?? COLUMNS[key].label }))}
				columns={columns}
				changed={!!values.cols && !activeSaved}
				canSave={prefs !== null}
				onPreset={(key) => set({ view: key === "overview" ? undefined : (key as Search["view"]), cols: undefined })}
				onSaved={(view) => setColumns(cleanColumns(view.cols))}
				onColumns={(cols) => setColumns(cleanColumns(cols))}
			>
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
			</RosterViews>

			<div className="surface-card roster-card">
				<Table className="table-sticky roster-table w-max min-w-full">
					<TableHeader>
						<TableRow>
							{header("name", "Name")}
							{header("level", "Level", "right")}
							{/* Every column at every width: a narrow pane scrolls the table
						    sideways (.roster-table in app.css). */}
							{shown.map((key) => {
								const c: Column = COLUMNS[key];
								return c.sort ? (
									<Fragment key={key}>{header(c.sort, c.label, c.align)}</Fragment>
								) : (
									<TableHead key={key} className={cn(c.align === "right" && "text-right")}>
										{c.label}
									</TableHead>
								);
							})}
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map((m) => (
							<TableRow
								key={m._id}
								data-selected={m.slug === selected?.slug || undefined}
								className="cursor-pointer data-selected:bg-selected data-selected:hover:bg-selected"
								onClick={(e) => {
									// Links and buttons inside the row do their own thing.
									if ((e.target as HTMLElement).closest("a, button")) return;
									select(m.slug === selected?.slug ? undefined : m.slug);
								}}
							>
								<TableCell className={cn(m.slug === selected?.slug && "shadow-[inset_2px_0_0_var(--highlight)]")}>
									<Link
										to="."
										search={(prev: Record<string, unknown>) => ({ ...prev, member: m.slug })}
										replace
										resetScroll={false}
										className="hover:underline underline-offset-4"
									>
										<ClassText classId={m.classId} className="font-medium">
											{m.name}
										</ClassText>{" "}
										<span className="text-muted-foreground">{m.surname}</span>
									</Link>
									<MemberMarks member={m} />
								</TableCell>
								<TableCell className="num text-right">{m.level}</TableCell>
								{shown.map((key) => (
									<Fragment key={key}>{COLUMNS[key].cell(m)}</Fragment>
								))}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
			{rows.length === 0 && <p className="py-6 text-center text-muted-foreground">Nobody matches.</p>}
			<p className="mt-4 text-xs text-muted-foreground">
				{hidden.length > 0 && (
					<>
						Hidden while {selected?.name}'s panel is open: {hidden.map((k) => COLUMNS[k].label).join(", ")}.{" "}
					</>
				)}
				{columns.includes("stats")
					? "Stats to look for: from their main talent tree unless the player set their own on their character's Preferences. A general guide. "
					: ""}
				{columns.some((c) => c === "wears" || c === "wields" || c === "armorPref" || c === "weaponPref")
					? "Wears and wields: what their class can use at their level. "
					: ""}
				Click a member for everything about them. Talents, professions, gear and last synced fill in once a character is
				level 10 and has logged out.
			</p>
			{selected && (
				<MemberPanel
					member={selected}
					region={params.region}
					onClose={() => select(undefined)}
					onPrev={neighbour(-1)}
					onNext={neighbour(1)}
				/>
			)}
		</section>
	);

	/** The member above or below the open one, for the panel's arrows and keys. */
	function neighbour(step: -1 | 1) {
		const i = rows.findIndex((m) => m.slug === selected?.slug);
		const next = i >= 0 ? rows[i + step] : undefined;
		return next ? () => select(next.slug) : undefined;
	}
}

/** The marks after a name: not published yet, claimed (with the BattleTag), their main. */
function MemberMarks({ member: m }: { member: Member }) {
	return (
		<>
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
		</>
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

/** Points per tree, in the game's order: "Holy 34 · Discipline 17". */
const pointsLine = (trees: Member["talentTrees"]) => (trees ?? []).map((t) => `${t.name} ${t.points}`).join(" · ");

/**
 * Their spec: the main tree's icon and name, and with dual spec the off
 * spec's after a slash ("Holy / Shadow"). Points on hover.
 */
function SpecCell({ member: m }: { member: Member }) {
	const main = topTree(m.talentTrees);
	const off = topTree(m.offTalentTrees);
	if (!main) return <TableCell />;
	return (
		<TableCell>
			<Tooltip>
				<TooltipTrigger render={<span className="inline-flex items-center gap-2 align-middle" />}>
					<SpecIcon classId={m.classId} tree={main.name} />
					<span>
						{main.name}
						{off && <span className="text-muted-foreground"> / {off.name}</span>}
					</span>
				</TooltipTrigger>
				<TooltipContent side="bottom" className="block space-y-0.5">
					<p className="num">{pointsLine(m.talentTrees)}</p>
					{off && <p className="num text-muted-foreground">Off spec: {pointsLine(m.offTalentTrees)}</p>}
				</TooltipContent>
			</Tooltip>
		</TableCell>
	);
}

/**
 * First to third stat, the first brighter. A player's own choice is marked,
 * since it no longer follows the talents.
 */
function StatsCell({ member: m }: { member: Member }) {
	const p = m.statPriority;
	return (
		<TableCell>
			{p?.stats.slice(0, 3).map((s, i) => (
				<span key={s} className={cn(i > 0 && "text-muted-foreground")}>
					{i > 0 && <span className="text-muted-foreground/60"> › </span>}
					{PRIORITY_STATS[s]}
				</span>
			))}
			{p?.chosen && (
				<Tooltip>
					<TooltipTrigger render={<span className="ml-1.5 text-muted-foreground/70" />}>set</TooltipTrigger>
					<TooltipContent side="left">
						{p.tree ? `Chosen by the player: ${p.tree}'s priority` : "Chosen by the player"}, not from their talents
					</TooltipContent>
				</Tooltip>
			)}
		</TableCell>
	);
}

/** The heaviest body armor they can wear and shields, then the next armor and its level. */
function WearsCell({ member: m }: { member: Member }) {
	const { best, next, shield } = gearOf(m);
	return (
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
	);
}

/** The weapons they can use now; hover for everything, later ones with their level. */
function WieldsCell({ member: m }: { member: Member }) {
	const { all, weapons } = gearOf(m);
	return (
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
	);
}

/** Whether the player set their stats and gear types or they follow the talents. */
function SetByCell({ member: m }: { member: Member }) {
	const p = m.statPriority;
	const gearSet = preferredTypes(m, "armor").length > 0 || preferredTypes(m, "weapon").length > 0;
	return (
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
