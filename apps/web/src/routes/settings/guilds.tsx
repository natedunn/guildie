import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { convexQuery } from "@convex-dev/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useState } from "react";
import { SettingsEmpty, SettingsGroup, SettingsSection } from "@/components/settings-ui";
import { Switch } from "@/components/ui/switch";

// Settings → Guilds: the guilds your characters are in. The owner (the
// player who claimed the guild master's character) decides who can see it.
export const Route = createFileRoute("/settings/guilds")({
	head: () => ({ meta: [{ title: "Guilds · Settings · Guildie" }] }),
	component: GuildSettings,
});

function GuildSettings() {
	const { data: viewer } = useSuspenseQuery(convexQuery(api.users.viewer, {}));
	if (!viewer) return null;
	return (
		<SettingsSection
			title="Your guilds"
			description="Found from your claimed characters. The guild master's player controls visibility."
		>
			{viewer.guilds.length === 0 ? (
				<SettingsEmpty>No guilds yet. Guilds appear here once Guildie finds them from your characters.</SettingsEmpty>
			) : (
				<SettingsGroup>
					{viewer.guilds.map((g) => (
						<div key={g._id} className="px-3.5 py-3">
							<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
								<Link
									to="/g/$region/$slug"
									params={{ region: g.region, slug: g.slug }}
									className="font-medium underline-offset-4 hover:underline"
								>
									{g.name}
								</Link>
								<span className="num flex items-center gap-2 text-xs text-muted-foreground">
									{g.region.toUpperCase()} · {g.memberCount} members
									{g.isOwner && <span className="pill px-2 py-0">Owner</span>}
								</span>
							</div>
							{g.isOwner ? (
								<MembersOnly guildId={g._id} on={g.visibility === "members"} />
							) : (
								<p className="mt-1 text-muted-foreground">
									{g.visibility === "members"
										? "Members only — hidden from search and non-members."
										: "Public — anyone with the link can view."}
								</p>
							)}
						</div>
					))}
				</SettingsGroup>
			)}
		</SettingsSection>
	);
}

function MembersOnly({ guildId, on }: { guildId: Id<"guilds">; on: boolean }) {
	const setVisibility = useMutation(api.guilds.setVisibility);
	const [error, setError] = useState<string | null>(null);
	return (
		<label className="mt-3 flex items-start justify-between gap-4 border-t border-border/70 pt-3">
			<span className="min-w-0 flex-1">
				<span className="block font-medium text-foreground">Members only</span>
				<span className="mt-0.5 block text-muted-foreground">
					Restrict roster, crafting, and characters to guild members and hide from search.
				</span>
				{error && <span className="mt-1 block text-xs text-destructive">{error}</span>}
			</span>
			<Switch
				className="mt-0.5 flex-none"
				checked={on}
				onCheckedChange={async (checked) => {
					setError(null);
					try {
						await setVisibility({ guildId, visibility: checked ? "members" : "public" });
					} catch (err) {
						setError(err instanceof ConvexError ? String(err.data) : "Couldn't change it.");
					}
				}}
			/>
		</label>
	);
}
