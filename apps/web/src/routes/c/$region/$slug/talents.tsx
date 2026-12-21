import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { sourceNote, specBuilds, useCharacter } from "@/components/character-data";
import { SpecSwitch } from "@/components/spec-switch";
import { TalentList, TalentTree } from "@/components/talent-tree";

// Talents: the class's three trees side by side, as in the game. With dual
// spec, a switch picks the build (?build=2), the main spec's first.
type Search = { build?: number };

export const Route = createFileRoute("/c/$region/$slug/talents")({
	validateSearch: (search: Record<string, unknown>): Search => {
		const build = Number(search.build);
		return build === 1 || build === 2 ? { build } : {};
	},
	component: TalentsPage,
});

function TalentsPage() {
	const data = useCharacter();
	const { build } = Route.useSearch();
	const navigate = useNavigate({ from: Route.fullPath });
	if (!data) return null;
	const { character: c, talentLayouts, talentSource } = data;
	const builds = specBuilds(data);
	const shown = builds.find((b) => b.group === build) ?? builds[0];
	const trees = shown ? shown.trees : (c.talentTrees ?? []);
	const treeFor = (specId: number) => trees.find((t) => t.id === specId);
	// Layouts carry every tree (empty ones too) in game order; without them,
	// all we know is the trees with points in them.
	const summary = talentLayouts.length
		? talentLayouts.map((l) => treeFor(l.specId)?.points ?? 0)
		: trees.map((t) => t.points);
	// The game reads only the build in use; the other is Blizzard's.
	const source = shown && !shown.active ? "From Blizzard, as of the last logout." : sourceNote(talentSource);

	if (!talentLayouts.length && !trees.length) {
		return (
			<p className="surface-card px-5 py-10 text-center text-[0.8125rem] text-muted-foreground">
				No talent points spent yet.
			</p>
		);
	}
	return (
		<div className="@container w-full">
			{shown && (
				<SpecSwitch
					builds={builds}
					value={shown.group}
					onChange={(group) =>
						navigate({ search: group === builds[0].group ? {} : { build: group }, replace: true, resetScroll: false })
					}
					className="mb-4"
				/>
			)}
			<div className="mb-3 flex items-baseline justify-between gap-4">
				<span className="num text-sm font-semibold">{summary.join(" / ")}</span>
				<span className="num text-xs text-muted-foreground">{summary.reduce((a, b) => a + b, 0)} points</span>
			</div>
			{/* Three 224px trees side by side need 688px; below that they stack. */}
			<div className="grid gap-2 @[43rem]:grid-cols-3">
				{talentLayouts.length
					? talentLayouts.map((layout) => (
							<TalentTree key={layout.specId} layout={layout} tree={treeFor(layout.specId)} />
						))
					: trees.map((tree) => <TalentList key={tree.id} tree={tree} />)}
			</div>
			<p className="mt-3 text-xs text-muted-foreground">{source}</p>
		</div>
	);
}
