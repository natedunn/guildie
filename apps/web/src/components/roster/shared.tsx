import type { api } from "@convex/_generated/api";
import { ARMOR_SUBCLASS, CLASS_RULES, type ProficiencyType, proficienciesOf } from "@convex/shared/proficiencies";
import { canPrefer, typesOf } from "@convex/shared/upgrades";
import { GameController03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { FunctionReturnType } from "convex/server";
import { GROUPS } from "@/components/proficiencies";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";

// What the roster table (routes/g/$region/$slug/index.tsx) and its member
// panel (member-panel.tsx) both show.

type GuildData = NonNullable<FunctionReturnType<typeof api.guilds.get>>;
/** One row of a guild's roster (guilds.get). */
export type Member = Extract<GuildData, { hidden: false }>["members"][number];

export const primaryProfessions = (m: Member) => (m.professions ?? []).filter((p) => !p.secondary);
export const professionList = (list: Member["professions"]) =>
	(list ?? []).map((p) => `${p.name}${p.skill ? ` ${p.skill}` : ""}`).join(", ");

type Synced = { kind: "app"; at?: number } | { kind: "blizzard"; at: number; checkedAt?: number } | undefined;

const fullTime = (at: number) =>
	new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * How current a character's data is. A small controller icon when it came
 * from the game itself (the player's Guildie app synced it); otherwise
 * Blizzard's, as of their last logout. Hover says which.
 */
export function LastSynced({ synced }: { synced: Synced }) {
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
export const preferredTypes = (m: Member, kind: "armor" | "weapon") =>
	typesOf(m.gearPreference?.[kind]).filter((t) => canPrefer(CLASS_RULES[m.classId], kind, t));

const isShield = (t: ProficiencyType) => t.key === `armor:${ARMOR_SUBCLASS.SHIELD}`;

/** What a member's class can use now, and what comes later (shared with the member panel). */
export function gearOf(m: Pick<Member, "classId" | "level">) {
	const all = proficienciesOf(m.classId);
	const now = all.filter((p) => p.from <= m.level);
	const body = all.filter((p) => p.type.group === "armor");
	return {
		all,
		best: body.filter((p) => p.from <= m.level).at(-1),
		next: body.find((p) => p.from > m.level),
		shield: now.find((p) => isShield(p.type)),
		weapons: now.filter((p) => p.type.group === "melee" || p.type.group === "ranged" || p.type.kind === "dualWield"),
	};
}

/** Everything a class can use, by group, later ones muted with their level (like a character's "Can use"). */
export function CanUseList({ all, level }: { all: ReturnType<typeof proficienciesOf>; level: number }) {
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
