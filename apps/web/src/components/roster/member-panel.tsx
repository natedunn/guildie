import { PRIORITY_STATS, type StatPriority } from "@convex/shared/statPriority";
import { className, raceName, SLOT_ORDER } from "@convex/shared/wow";
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { CharacterAvatar } from "@/components/character-avatar";
import { characterQuery } from "@/components/character-data";
import { ClassText } from "@/components/class-name";
import { nameOf, strictness } from "@/components/gear-preference";
import { ItemHover, ItemIcon } from "@/components/item";
import { SpecIcon, topTree } from "@/components/spec-icon";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { rankLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CanUseList, gearOf, LastSynced, type Member, preferredTypes } from "./shared";

// Everything about one roster member, beside the table: their specs and what
// stats each looks for, the gear they wear, what they can use and prefer, and
// their professions. Opened by clicking a row (?member=slug). Full height on
// the right of the pane (the pane makes room: .app-content:has(.member-panel)
// in app.css); a sheet from the bottom on phones.

export function MemberPanel({
	member: m,
	region,
	onClose,
	onPrev,
	onNext,
}: {
	member: Member;
	region: string;
	onClose: () => void;
	onPrev?: () => void;
	onNext?: () => void;
}) {
	// Esc closes; the arrow keys step through the table, when nothing else wants them.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
			const target = e.target as HTMLElement;
			if (target.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog], [role=listbox]"))
				return;
			if (document.querySelector("[role=dialog][data-open]")) return;
			if (e.key === "Escape") onClose();
			else if (e.key === "ArrowUp" && onPrev) onPrev();
			else if (e.key === "ArrowDown" && onNext) onNext();
			else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose, onPrev, onNext]);

	const iconButton =
		"grid size-7 place-items-center rounded-md text-muted-foreground pointer-coarse:size-9 hover:bg-hover hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent";

	return (
		<>
			{/* Phones: dim the page behind the sheet; a tap closes it. */}
			<button
				type="button"
				aria-label="Close"
				tabIndex={-1}
				className="fixed inset-0 z-30 bg-black/40 md:hidden"
				onClick={onClose}
			/>
			<aside
				aria-label={`${m.name} ${m.surname}`}
				className="member-panel fixed inset-x-0 bottom-0 z-30 flex max-h-[80dvh] flex-col rounded-t-xl border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:inset-x-auto md:top-0 md:right-0 md:max-h-none md:w-[360px] md:rounded-none md:border-t-0 md:border-l md:pr-[env(safe-area-inset-right)] desktop:top-10"
			>
				<header className="flex-none border-b border-border p-4">
					<div className="mb-3 flex items-center justify-end gap-0.5">
						<button type="button" className={iconButton} disabled={!onPrev} onClick={onPrev} title="Previous (↑)">
							<HugeiconsIcon icon={ArrowUp01Icon} size={15} strokeWidth={1.75} />
						</button>
						<button type="button" className={iconButton} disabled={!onNext} onClick={onNext} title="Next (↓)">
							<HugeiconsIcon icon={ArrowDown01Icon} size={15} strokeWidth={1.75} />
						</button>
						<button type="button" className={iconButton} onClick={onClose} title="Close (Esc)">
							<HugeiconsIcon icon={Cancel01Icon} size={15} strokeWidth={1.75} />
						</button>
					</div>
					<div className="flex items-center gap-3">
						<CharacterAvatar url={m.avatarUrl} size={52} className="rounded-lg" />
						<div className="min-w-0">
							<h2 className="truncate text-[15px] font-semibold leading-snug">
								<ClassText classId={m.classId}>{m.name}</ClassText>{" "}
								<span className="font-normal text-muted-foreground">{m.surname}</span>
							</h2>
							<p className="text-xs text-muted-foreground">
								Level <span className="num">{m.level}</span> {raceName(m.raceId)} {className(m.classId)} ·{" "}
								{rankLabel(m.rank)}
							</p>
							<div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
								{m.synced?.at && (
									<span className="pill num">
										<LastSynced synced={m.synced} />
									</span>
								)}
								{m.averageItemLevel !== undefined && <span className="pill num">Item level {m.averageItemLevel}</span>}
								{m.main && <span className="pill">Main</span>}
							</div>
						</div>
					</div>
				</header>

				<div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-4">
					<Specs member={m} />
					<Gear member={m} region={region} />
					<Professions member={m} />
				</div>

				<footer className="flex-none border-t border-border p-3">
					<Link
						to="/c/$region/$slug"
						params={{ region, slug: m.slug }}
						className={cn(buttonVariants({ variant: "secondary" }), "w-full")}
					>
						Open character
					</Link>
				</footer>
			</aside>
		</>
	);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section>
			<h3 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h3>
			{children}
		</section>
	);
}

/** Main and off spec (dual spec), each with its points and the stats it looks for. */
function Specs({ member: m }: { member: Member }) {
	if (!m.talentTrees?.length && !m.statPriority) return null;
	return (
		<Section title={m.offTalentTrees ? "Specs" : "Spec"}>
			<div className="space-y-2">
				<SpecCard
					classId={m.classId}
					trees={m.talentTrees}
					stats={m.statPriority}
					label={m.offTalentTrees ? "Main" : undefined}
				/>
				{m.offTalentTrees && (
					<SpecCard classId={m.classId} trees={m.offTalentTrees} stats={m.offStatPriority} label="Off spec" />
				)}
			</div>
		</Section>
	);
}

type Tree = NonNullable<Member["talentTrees"]>[number];

function SpecCard({
	classId,
	trees,
	stats,
	label,
}: {
	classId: number;
	trees?: Tree[];
	stats?: StatPriority;
	label?: string;
}) {
	const top = topTree(trees);
	return (
		<div className="surface-card flex items-start gap-3 px-3 py-2.5">
			<SpecIcon classId={classId} tree={top?.name} size={32} className="rounded-md" />
			<div className="min-w-0 flex-1">
				<div className="flex items-baseline gap-2">
					<span className="font-medium">{top ? top.name : "No talents"}</span>
					{label && <span className="text-xs text-muted-foreground">{label}</span>}
					{trees && trees.length > 0 && (
						<span className="num ml-auto text-xs text-muted-foreground">{trees.map((t) => t.points).join(" / ")}</span>
					)}
				</div>
				{stats && (
					<p className="mt-1 text-xs text-muted-foreground">
						{stats.stats
							.slice(0, 3)
							.map((s) => PRIORITY_STATS[s])
							.join(" › ")}
						{stats.chosen && <span className="text-muted-foreground/70"> · set by the player</span>}
					</p>
				)}
			</div>
		</div>
	);
}

/**
 * What they wear (from their character, loaded when the panel opens), then
 * what they can use and what the player prefers.
 */
function Gear({ member: m, region }: { member: Member; region: string }) {
	const { data, isPending } = useQuery(characterQuery(region, m.slug));
	// Loading: the grid as empty squares. Gone or failed: nothing known.
	const equipment = isPending ? undefined : (data?.character.equipment ?? []);
	// Shirts and tabards are for looks; the rest is what they fight in.
	const items = equipment
		? [...equipment.filter((i) => i.slot !== "SHIRT" && i.slot !== "TABARD")].sort(
				(a, b) =>
					SLOT_ORDER.indexOf(a.slot as (typeof SLOT_ORDER)[number]) -
					SLOT_ORDER.indexOf(b.slot as (typeof SLOT_ORDER)[number]),
			)
		: undefined;
	const { all, best, next, shield, weapons } = gearOf(m);
	const prefs = (kind: "armor" | "weapon") => {
		const types = preferredTypes(m, kind);
		return types.length
			? `${types.map((t) => nameOf(kind, t)).join(", ")}, ${strictness(types.length, !!m.gearPreference?.[kind]?.strict)}`
			: undefined;
	};
	const armorPref = prefs("armor");
	const weaponPref = prefs("weapon");

	return (
		<Section title="Gear">
			{items === undefined ? (
				<div className="grid grid-cols-8 gap-1.5">
					{SLOT_ORDER.slice(0, 16).map((s) => (
						<ItemIcon key={s} empty size={34} className="w-full! h-auto! aspect-square animate-pulse" />
					))}
				</div>
			) : items.length > 0 ? (
				<div className="grid grid-cols-8 gap-1.5">
					{items.map((item) => (
						<ItemHover key={item.slot} item={item} side="left" className="block">
							<ItemIcon icon={item.icon} quality={item.quality} size={34} className="w-full! h-auto! aspect-square" />
						</ItemHover>
					))}
				</div>
			) : (
				<p className="text-xs text-muted-foreground">Nothing known yet.</p>
			)}
			{all.length > 0 && (
				<dl className="mt-3 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
					<dt className="text-muted-foreground">Wears</dt>
					<dd>
						{best?.type.name}
						{shield && <span className="text-muted-foreground">, {shield.type.name}</span>}
						{next && (
							<span className="text-muted-foreground">
								{best ? " · " : ""}
								{next.type.name} at <span className="num">{next.from}</span>
							</span>
						)}
					</dd>
					<dt className="text-muted-foreground">Wields</dt>
					<dd>
						<Tooltip>
							<TooltipTrigger render={<span className="underline decoration-dotted underline-offset-4" />}>
								{weapons.map((w) => w.type.name).join(", ")}
							</TooltipTrigger>
							<TooltipContent side="left" className="block max-w-80">
								<CanUseList all={all} level={m.level} />
							</TooltipContent>
						</Tooltip>
					</dd>
					<dt className="text-muted-foreground">Prefers</dt>
					<dd>
						{armorPref || weaponPref ? (
							<>
								{armorPref && <p>{armorPref}</p>}
								{weaponPref && <p>{weaponPref}</p>}
							</>
						) : (
							<span className="text-muted-foreground/60">Anything they can use</span>
						)}
					</dd>
				</dl>
			)}
		</Section>
	);
}

function Professions({ member: m }: { member: Member }) {
	const list = m.professions ?? [];
	if (!list.length) return null;
	return (
		<Section title="Professions">
			<div className="space-y-2.5">
				{[...list]
					.sort((a, b) => Number(a.secondary) - Number(b.secondary))
					.map((p) => (
						<div key={p.id}>
							<div className="flex items-baseline justify-between text-[13px]">
								<span className={cn(p.secondary && "text-muted-foreground")}>{p.name}</span>
								{p.skill !== undefined && (
									<span className="num text-xs text-muted-foreground">
										{p.skill}
										{p.maxSkill ? ` / ${p.maxSkill}` : ""}
									</span>
								)}
							</div>
							{p.skill !== undefined && (
								<div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.06]">
									<div
										className="h-full rounded-full bg-foreground/45"
										style={{ width: `${Math.min(100, (p.skill / (p.maxSkill || 300)) * 100)}%` }}
									/>
								</div>
							)}
						</div>
					))}
			</div>
		</Section>
	);
}
