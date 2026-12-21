import { api } from "@convex/_generated/api";
import type { Region } from "@convex/shared/wow";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { type ReactNode, useState } from "react";
import { type SpecBuild, specBuilds, useCharacter } from "@/components/character-data";
import { GearPreferenceEditor } from "@/components/gear-preference";
import { SpecSwitch } from "@/components/spec-switch";
import { OptionCard, StatPriorityEditor } from "@/components/stat-priority";
import { UnsavedChangesGuard } from "@/components/unsaved-changes";

// Preferences: where the player who claimed this character sets what gear
// suggestions look for (stats, and armor and weapon types), and with dual
// spec which build is the main spec and each one's stats. The Gear tab shows
// them in its side column; all editing happens here. The layout route loads
// the character.
export const Route = createFileRoute("/c/$region/$slug/preferences")({
	component: PreferencesPage,
});

function PreferencesPage() {
	const params = Route.useParams();
	const data = useCharacter();
	// Either editor with changes not saved: ask before leaving the page.
	const [statsDirty, setStatsDirty] = useState(false);
	const [offDirty, setOffDirty] = useState(false);
	const [gearDirty, setGearDirty] = useState(false);
	const [editing, setEditing] = useState<"main" | "off">("main");
	if (!data) return null;
	const c = data.character;
	const builds = specBuilds(data);
	const [main, off] = builds;
	// Dual spec: an editor per spec, both kept (the hidden one keeps unsaved changes).
	const editors = [
		{ spec: "main" as const, build: main, priority: data.statPriority, onDirty: setStatsDirty },
		...(off ? [{ spec: "off" as const, build: off, priority: data.specs.offStatPriority, onDirty: setOffDirty }] : []),
	];
	if (!data.canEdit) {
		return (
			<p className="text-sm text-muted-foreground">
				Only the player who claimed {c.name} can change their preferences. They show on the{" "}
				<Link to="/c/$region/$slug" params={params} className="text-foreground underline underline-offset-4">
					Gear
				</Link>{" "}
				tab.
			</p>
		);
	}
	return (
		<div className="@container max-w-4xl space-y-10 pb-12">
			<UnsavedChangesGuard dirty={statsDirty || offDirty || gearDirty} />
			{builds.length === 2 && (
				<Section
					title="Main spec"
					description={
						<>
							Gear suggestions count the main spec's as upgrades and the off spec's as off-spec upgrades, whichever{" "}
							{c.name} is in.
						</>
					}
				>
					<MainSpec region={params.region} slug={params.slug} builds={builds} />
				</Section>
			)}
			<Section
				title="Stats to look for"
				description={
					<>
						What {c.name} wants on gear, most important first. Follow their talents, pick a tree's, or choose your own
						and how much each counts. Pages show the first three.
					</>
				}
			>
				{off && (
					<SpecSwitch
						builds={builds}
						value={editing === "off" ? off.group : main.group}
						onChange={(group) => setEditing(group === off.group ? "off" : "main")}
						className="mb-4"
					/>
				)}
				{data.statPriority ? (
					editors.map(
						(e) =>
							e.priority && (
								<div key={`${e.spec}:${e.build?.group ?? 0}`} hidden={e.spec !== editing}>
									<StatPriorityEditor
										region={params.region}
										slug={params.slug}
										classId={c.classId}
										priority={e.priority}
										talentTrees={e.build ? e.build.trees : c.talentTrees}
										spec={off ? e.spec : undefined}
										onDirtyChange={e.onDirty}
									/>
								</div>
							),
					)
				) : (
					<p className="text-sm text-muted-foreground">No stat priority for this class yet.</p>
				)}
			</Section>
			<Section
				title="Gear types"
				description={
					<>
						The armor and weapon types {c.name} prefers, most preferred first. Others count less in suggestions, or with
						"Only these", don't show at all.
					</>
				}
			>
				<GearPreferenceEditor
					region={params.region}
					slug={params.slug}
					classId={c.classId}
					level={c.level}
					preference={data.gearPreference}
					onDirtyChange={setGearDirty}
				/>
			</Section>
		</div>
	);
}

/** Dual spec: which build is the main spec. Each keeps its own stats. */
function MainSpec({ region, slug, builds }: { region: string; slug: string; builds: SpecBuild[] }) {
	const setMain = useMutation(api.statPriority.setMainSpec);
	const [error, setError] = useState<string>();
	const pick = async (group: number) => {
		if (group === builds[0].group) return;
		setError(undefined);
		try {
			await setMain({ region: region as Region, slug, group });
		} catch (err) {
			setError(err instanceof ConvexError ? String(err.data) : "Couldn't save. Try again.");
		}
	};
	// In talent group order, so a choice doesn't make the cards trade places.
	const ordered = [...builds].sort((a, b) => a.group - b.group);
	return (
		<div>
			<div role="radiogroup" aria-label="Main spec" className="grid gap-2 @xl:grid-cols-2">
				{ordered.map((b) => (
					<OptionCard
						key={b.group}
						active={b.role === "main"}
						onClick={() => pick(b.group)}
						title={b.name}
						detail={`${b.group === 1 ? "Primary" : "Secondary"} talents${b.active ? " · in use" : ""}`}
					/>
				))}
			</div>
			{error && <p className="mt-2 text-xs text-destructive">{error}</p>}
		</div>
	);
}

/** A settings block: title and what it does on the left, the controls on the right (stacked when narrow). */
function Section({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
	return (
		<section className="grid gap-4 border-t border-border pt-6 first:border-t-0 first:pt-0 @3xl:grid-cols-[14rem_minmax(0,1fr)] @3xl:gap-8">
			<div>
				<h2 className="text-sm font-semibold">{title}</h2>
				<p className="mt-1 text-[0.8125rem] text-muted-foreground">{description}</p>
			</div>
			<div className="@container min-w-0">{children}</div>
		</section>
	);
}
