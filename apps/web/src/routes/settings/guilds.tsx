import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { MANUAL_SYNC_COOLDOWN_MS } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useState } from "react";
import { SettingsEmpty, SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

// Settings → Guilds: the guilds your characters are in. The owner (the
// player who claimed the guild master's character) decides who can see it,
// and any member can trigger a manual refresh from Blizzard.
export const Route = createFileRoute("/settings/guilds")({
	head: () => ({ meta: [{ title: "Guilds · Settings · Guildie" }] }),
	component: GuildSettings,
});

/** Re-renders every 30 seconds after mount, for "5 min ago" and cooldowns. */
function useNow() {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const t = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(t);
	}, []);
	return now;
}

function minutes(ms: number) {
	const m = Math.max(1, Math.ceil(ms / 60_000));
	return `${m} minute${m === 1 ? "" : "s"}`;
}

function shortAgo(at: number, now: number) {
	const m = Math.floor((now - at) / 60_000);
	if (m < 1) return "just now";
	if (m < 60) return `${m} min ago`;
	const h = Math.floor(m / 60);
	if (h < 24) return `${h} hr ago`;
	const d = Math.floor(h / 24);
	return `${d} day${d === 1 ? "" : "s"} ago`;
}

function GuildSettings() {
	const { data: viewer } = useSuspenseQuery(convexQuery(api.users.viewer, {}));
	const now = useNow();
	if (!viewer) return null;
	return (
		<SettingsSection
			title="Your guilds"
			description="Found from your claimed characters. The guild master's player controls visibility."
		>
			{viewer.guilds.length === 0 ? (
				<SettingsEmpty>No guilds yet. Guilds appear here once Guildie finds them from your characters.</SettingsEmpty>
			) : (
				<div className="space-y-4">
					{viewer.guilds.map((g) => (
						<SettingsGroup key={g._id}>
							<div className="px-3.5 py-3">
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
								{!g.isOwner && (
									<p className="mt-1 text-muted-foreground">
										{g.visibility === "members"
											? "Members only — hidden from search and non-members."
											: "Public — anyone with the link can view."}
									</p>
								)}
							</div>
							{g.isOwner && <MembersOnly guildId={g._id} on={g.visibility === "members"} />}
							<GuildRefreshRow guild={g} now={now} />
						</SettingsGroup>
					))}
				</div>
			)}
		</SettingsSection>
	);
}

function MembersOnly({ guildId, on }: { guildId: Id<"guilds">; on: boolean }) {
	const setVisibility = useMutation(api.guilds.setVisibility);
	const [error, setError] = useState<string | null>(null);
	return (
		<label className="flex items-start justify-between gap-4 px-3.5 py-3 transition-colors hover:bg-hover/40">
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

function GuildRefreshRow({
	guild,
	now,
}: {
	guild: {
		_id: Id<"guilds">;
		rosterSyncedAt?: number;
		syncRequestedAt?: number;
		lastSyncError?: string;
	};
	now: number | null;
}) {
	const requestSync = useMutation(api.guilds.requestSync);
	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const { rosterSyncedAt: syncedAt, syncRequestedAt: requestedAt, lastSyncError } = guild;
	const syncing =
		submitting || (now !== null && !!requestedAt && requestedAt > (syncedAt ?? 0) && now - requestedAt < 2 * 60_000);
	const cooldownLeft = now !== null && syncedAt ? syncedAt + MANUAL_SYNC_COOLDOWN_MS - now : 0;
	const canSync = now !== null && !syncing && cooldownLeft <= 0;

	const description = syncing
		? "Syncing with Blizzard… Roster updates first, then member details."
		: now === null
			? "Syncs automatically every hour."
			: syncedAt
				? cooldownLeft > 0
					? `Synced ${shortAgo(syncedAt, now)}. Syncs hourly; manual refresh available in ${minutes(cooldownLeft)}.`
					: `Synced ${shortAgo(syncedAt, now)}. Syncs automatically every hour.`
				: "Not synced yet. Syncs automatically every hour.";

	return (
		<SettingsRow
			title="Refresh data"
			description={
				<>
					<span className="num block">{description}</span>
					{error && <span className="mt-1 block text-xs text-destructive">{error}</span>}
					{!syncing && lastSyncError && (
						<span className="mt-1 block text-xs text-destructive">Last sync failed: {lastSyncError}</span>
					)}
				</>
			}
			control={
				<Button
					variant="outline"
					size="sm"
					disabled={!canSync}
					onClick={async () => {
						if (!canSync) return;
						setError(null);
						setSubmitting(true);
						try {
							await requestSync({ guildId: guild._id });
						} catch (err) {
							setError(err instanceof ConvexError ? String(err.data) : "Couldn't start a sync.");
						} finally {
							setSubmitting(false);
						}
					}}
				>
					<HugeiconsIcon
						icon={RefreshIcon}
						size={14}
						strokeWidth={1.75}
						className={syncing ? "animate-spin" : undefined}
					/>
					{syncing ? "Refreshing…" : "Refresh data"}
				</Button>
			}
		/>
	);
}
