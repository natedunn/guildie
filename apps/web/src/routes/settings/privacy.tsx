import { api } from "@convex/_generated/api";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { AddonShareControl } from "@/components/addon-list";
import { SettingsGroup, SettingsRow, SettingsSection, SettingsSwitchRow } from "@/components/settings-ui";
import { ago } from "@/lib/format";

// Settings → Privacy: what guildmates and visitors see about you.
export const Route = createFileRoute("/settings/privacy")({
	head: () => ({ meta: [{ title: "Privacy · Settings · Guildie" }] }),
	component: PrivacySettings,
});

function PrivacySettings() {
	const { data: viewer } = useSuspenseQuery(convexQuery(api.users.viewer, {}));
	const setHideBattletag = useMutation(api.users.setHideBattletag);
	const setHideLocation = useMutation(api.locations.setHidden);
	const { data: addons } = useQuery(convexQuery(api.addons.mine, {}));
	if (!viewer) return null;

	return (
		<SettingsSection title="Privacy" description="Control what guildmates and visitors see on Guildie.">
			<SettingsGroup>
				<SettingsSwitchRow
					title="Hide BattleTag from guildmates"
					description="Guildmates see your BattleTag on the roster unless hidden. People outside your guilds never see it."
					checked={!!viewer.hideBattletag}
					onCheckedChange={(hide) => void setHideBattletag({ hide })}
				/>
				<SettingsSwitchRow
					title="Hide location on the guild map"
					description="Stops showing your characters' zone and position from live sync, and clears your last seen spot."
					checked={!!viewer.hideLocation}
					onCheckedChange={(hide) => void setHideLocation({ hide })}
				/>
				{addons && (
					<SettingsRow
						title="Share running addons"
						description={
							<>
								Show active addons on your character pages and your guild's Addons page. Disabled addons are never sent.
								{addons.count !== undefined && (
									<>
										{" "}
										<span className="num text-foreground/80">{addons.count} addons</span> synced{" "}
										{ago(addons.capturedAt) ?? "recently"}.
									</>
								)}
							</>
						}
						footer={<AddonShareControl share={addons.share} />}
					/>
				)}
			</SettingsGroup>
		</SettingsSection>
	);
}
