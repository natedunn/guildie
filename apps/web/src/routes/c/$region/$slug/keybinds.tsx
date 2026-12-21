import { api } from "@convex/_generated/api";
import type { Region } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useState } from "react";
import { useCharacter } from "@/components/character-data";
import { KeybindKeyboard, KeybindList } from "@/components/keybinds";
import { Switch } from "@/components/ui/switch";
import { ago } from "@/lib/format";

// Keybinds: what the Guildie addon read of this character's bound keys, as a
// keyboard (one modifier layer at a time) and a list. Only the player sees
// them unless they make them public (convex/keybinds.ts). The tab shows
// only to those who may see it (guilds.character `keybinds`).
const keybindsQuery = (region: string, slug: string) =>
	convexQuery(api.keybinds.character, { region: region as Region, slug });

export const Route = createFileRoute("/c/$region/$slug/keybinds")({
	loader: async ({ context, params }) => {
		await context.queryClient.ensureQueryData(keybindsQuery(params.region, params.slug));
	},
	component: KeybindsPage,
});

function KeybindsPage() {
	const params = Route.useParams();
	const character = useCharacter();
	const { data } = useSuspenseQuery(keybindsQuery(params.region, params.slug));
	if (!character) return null;
	if (!data) {
		return (
			<p className="surface-card px-5 py-10 text-center text-[0.8125rem] text-muted-foreground">
				Only {character.character.name}'s player can see these keybinds.
			</p>
		);
	}
	const asOf = ago(data.capturedAt);
	return (
		<div className="space-y-6">
			{data.mine && <VisibilityCard isPublic={data.public} region={params.region} slug={params.slug} />}
			{data.list.length > 0 ? (
				<>
					<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
						<span className="text-sm font-semibold">
							<span className="num">{data.list.length}</span> bound keys
						</span>
						<span className="text-xs text-muted-foreground">
							{data.set === 2 ? "This character's own binds" : data.set === 1 ? "Account-wide binds" : "Binds"}
							{asOf && `, from the game ${asOf}`}
						</span>
					</div>
					<KeybindKeyboard list={data.list} />
					<KeybindList list={data.list} />
				</>
			) : (
				data.mine && (
					<p className="text-[0.8125rem] text-muted-foreground">
						Your keybinds show up here after the Guildie app's next sync:{" "}
						<span className="text-foreground">/reload</span> or log out in game. It needs the{" "}
						<Link to="/settings/addon" className="text-foreground underline-offset-4 hover:underline">
							Guildie addon
						</Link>
						.
					</p>
				)
			)}
		</div>
	);
}

function VisibilityCard({ isPublic, region, slug }: { isPublic: boolean; region: string; slug: string }) {
	const setPublic = useMutation(api.keybinds.setPublic);
	const [error, setError] = useState<string | null>(null);
	return (
		<section className="surface-card flex max-w-3xl items-start gap-3 p-4 text-[0.8125rem]">
			<div className="min-w-0 flex-1">
				<p className="font-medium">Public keybinds</p>
				<p className="mt-0.5 text-muted-foreground">
					{isPublic
						? "Anyone who can see this character sees these keybinds."
						: "Only you see these keybinds. Your AI apps connected to Guildie can read them too."}
				</p>
				{error && <p className="mt-1 text-destructive">{error}</p>}
			</div>
			<Switch
				className="mt-0.5"
				checked={isPublic}
				aria-label="Public keybinds"
				onCheckedChange={async (checked) => {
					setError(null);
					try {
						await setPublic({ region: region as Region, slug, public: checked });
					} catch (err) {
						setError(err instanceof ConvexError ? String(err.data) : "Couldn't change it. Try again.");
					}
				}}
			/>
		</section>
	);
}
