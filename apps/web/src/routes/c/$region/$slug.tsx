import { className, FLAVORS, RACES, raceName } from "@convex/shared/wow";
import { createFileRoute, Link, notFound, Outlet } from "@tanstack/react-router";
import { CharacterAvatar, UNFETCHED_NOTE } from "@/components/character-avatar";
import { characterQuery, sourceNote, useCharacter } from "@/components/character-data";
import { ClassText } from "@/components/class-name";
import { PageTab, PageTabs } from "@/components/page-tabs";
import { SourcesDebug } from "@/components/sources-debug";
import { ago, rankLabel } from "@/lib/format";
import { shareMeta } from "@/lib/share";

// A character's pages: gear (index), talents, professions, the player's addons
// (if shared with the viewer), keybinds (the player's own, or public ones)
// and, for the player who claimed them, preferences. The header and
// tabs live here so they stay put while the tabs switch.
export const Route = createFileRoute("/c/$region/$slug")({
	loader: async ({ context, params }) => {
		const data = await context.queryClient.ensureQueryData(characterQuery(params.region, params.slug));
		if (!data) throw notFound();
		const c = data.character;
		const name = `${c.name} ${c.surname ?? ""}`.trim();
		// What a shared link's preview says.
		const where = data.guild ? ` in ${data.guild.name}` : "";
		const description = `Level ${c.level} ${raceName(c.raceId)} ${className(c.classId)}${where}: gear, talents and professions on Guildie.`;
		return { name, guild: data.guild, description };
	},
	head: ({ loaderData }) => ({
		meta: [
			{ title: `${loaderData?.name ?? "Character"} · Guildie` },
			...(loaderData ? shareMeta(loaderData.name, loaderData.description) : []),
		],
	}),
	component: CharacterLayout,
});

function CharacterLayout() {
	const params = Route.useParams();
	const data = useCharacter();
	if (!data) return null;
	const { character: c, guild, pending } = data;
	// Last synced: an in-game sync by the Guildie app when any of it is newer, else Blizzard's last logout.
	const seen = ago(data.synced?.at);
	const inGame = data.synced?.kind === "app";
	// Never published by Blizzard, and nothing from the game either.
	const unfetched = !data.synced;
	const ilvl = c.averageItemLevel;
	return (
		<div className="@container w-full max-w-5xl pb-5">
			{/* The character's own hero: their portrait in a lit frame, a faded
			    title, and the facts (and item level) beside it. */}
			<header className="flex items-center gap-4 pt-6 pb-1 @lg:gap-5">
				<div className="surface-card shrink-0 rounded-[10px] p-1">
					<CharacterAvatar url={c.avatarUrl} size={56} className="rounded-[6px] border-white/[0.06] @lg:hidden" />
					<CharacterAvatar url={c.avatarUrl} size={76} className="hidden rounded-[6px] border-white/[0.06] @lg:block" />
				</div>
				<div className="min-w-0 flex-1">
					<h1 className="heading-display text-fade truncate pb-0.5 text-[1.375rem] @lg:text-[1.75rem]">
						<ClassText classId={c.classId}>{c.name}</ClassText>
						{c.surname && <span className="font-medium"> {c.surname}</span>}
					</h1>
					<p className="mt-1 text-[0.8125rem] text-muted-foreground">
						<span className="num" title={sourceNote(data.sources.level)}>
							Level {c.level} {RACES[c.raceId] && `${raceName(c.raceId)} `}
							{className(c.classId)}
						</span>
						{guild ? (
							<>
								{" · "}
								<Link
									to="/g/$region/$slug"
									params={{ region: guild.region, slug: guild.slug }}
									className="text-foreground underline-offset-4 hover:underline"
								>
									{guild.name}
								</Link>
								{pending ? pending.rankName && `, ${pending.rankName}` : `, ${rankLabel(c.rank)}`}
							</>
						) : (
							pending?.guildName && ` · ${pending.guildName}${pending.rankName ? `, ${pending.rankName}` : ""}`
						)}
					</p>
					{c.level < FLAVORS.forever.minProfileLevel && (
						<p className="mt-2 max-w-xl text-xs text-muted-foreground">
							Blizzard doesn't publish characters under level {FLAVORS.forever.minProfileLevel}, so everything here
							comes from the Guildie app in game and may be incomplete or out of date.
						</p>
					)}
					{(seen || ilvl !== undefined) && (
						<div className="mt-2 flex flex-wrap gap-1.5">
							{ilvl !== undefined && (
								<span className="pill num py-0.5 @xl:hidden" title={sourceNote(data.sources.gear)}>
									Item level <span className="text-foreground">{ilvl}</span>
								</span>
							)}
							{seen && (
								<span className="pill py-0.5">
									Synced {seen}
									{inGame ? " in game" : ""}
								</span>
							)}
						</div>
					)}
				</div>
				{ilvl !== undefined && (
					<div className="hidden shrink-0 self-start pt-1 text-right @xl:block">
						<div
							className="num heading-display text-fade text-[1.75rem] leading-none"
							title={sourceNote(data.sources.gear)}
						>
							{ilvl}
						</div>
						<div className="mt-1.5 text-xs text-muted-foreground">Item level</div>
					</div>
				)}
			</header>

			{pending && <PendingNotice guildName={pending.guildName} />}

			{unfetched ? (
				// Nothing to show yet: no tabs, no gear, just why.
				<div className="surface-card mt-8 flex flex-col items-center px-6 py-14 text-center select-none">
					<CharacterAvatar size={64} className="rounded-full" />
					<p className="mt-4 font-medium">No details yet</p>
					<p className="mt-1 max-w-md text-[0.8125rem] text-muted-foreground">{UNFETCHED_NOTE}</p>
				</div>
			) : (
				<>
					<PageTabs className="mt-5">
						<PageTab to="/c/$region/$slug" params={params}>
							Gear
						</PageTab>
						<PageTab to="/c/$region/$slug/talents" params={params}>
							Talents
						</PageTab>
						<PageTab to="/c/$region/$slug/professions" params={params}>
							Professions
						</PageTab>
						{data.addons && (
							<PageTab to="/c/$region/$slug/addons" params={params}>
								Addons
							</PageTab>
						)}
						{data.keybinds && (
							<PageTab to="/c/$region/$slug/keybinds" params={params}>
								Keybinds
							</PageTab>
						)}
						{data.canEdit && (
							<PageTab to="/c/$region/$slug/preferences" params={params}>
								Preferences
							</PageTab>
						)}
					</PageTabs>

					<div className="pt-5">
						<Outlet />
					</div>
					<SourcesDebug region={params.region} slug={params.slug} />
				</>
			)}
		</div>
	);
}

/**
 * Claimed and synced, but not on Blizzard's guild roster yet (convex/pending.ts):
 * only its player sees this page until then.
 */
function PendingNotice({ guildName }: { guildName?: string }) {
	const roster = guildName ? `${guildName}'s roster` : "a guild roster";
	return (
		<div role="status" className="surface-card mt-5 flex gap-3 px-4 py-3">
			<span aria-hidden className="mt-[7px] size-1.5 flex-none rounded-full bg-highlight" />
			<div className="min-w-0">
				<p className="text-sm font-medium">Waiting for Blizzard</p>
				<p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
					This character shows up on {roster} once Blizzard's API lists them in the guild. That can take a while after
					joining or making a new character. Until then only you can see this page, with what the Guildie app sent from
					the game.
				</p>
			</div>
		</div>
	);
}
