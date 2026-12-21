import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { SettingsGroup, SettingsRow, SettingsSection, SettingsSwitchRow } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { UiBackups } from "@/components/ui-backups";
import {
	type DesktopPlatform,
	DOWNLOADS,
	desktop,
	type NotifyOption,
	useDesktopPlatform,
	useDesktopStatus,
	useInDesktopApp,
} from "@/lib/desktop";

// Settings → Experimental: opt-in features still taking shape (UI backups,
// live sync without reloading, and system notifications while playing).
export const Route = createFileRoute("/settings/experimental")({
	head: () => ({ meta: [{ title: "Experimental · Settings · Guildie" }] }),
	component: ExperimentalSettings,
});

function ExperimentalSettings() {
	const inApp = useInDesktopApp();
	return (
		<div>
			<SettingsSection
				id="backups"
				title="UI backups"
				badge="Experimental"
				description="Save your WoW: Forever UI and addon settings to your Guildie account to restore on another computer."
			>
				<UiBackups inApp={inApp} />
			</SettingsSection>

			{inApp ? (
				<>
					<LiveSyncSection />
					<NotifyWhilePlayingSection />
				</>
			) : (
				<SettingsSection title="Desktop-only experiments">
					<SettingsGroup>
						<SettingsRow
							title="Live sync & in-game notifications"
							description="Sync without /reload and get notifications while playing in the Guildie desktop app."
							control={
								<Button variant="outline" nativeButton={false} render={<Link to="/settings/app" />}>
									Desktop app
								</Button>
							}
						/>
					</SettingsGroup>
				</SettingsSection>
			)}
		</div>
	);
}

function LiveSyncSection() {
	const status = useDesktopStatus();
	const app = desktop();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	if (!app?.setLivePixels) return null;

	const statusText = !status?.livePixelsAvailable
		? "Requires a build of the app with live capture installed. Normal sync works."
		: !status.livePixelsEnabled
			? "Capture off. Normal sync on /reload and logout still works."
			: !status.connected
				? "Sign in to start capture."
				: {
						waiting: "Starting capture…",
						"waiting-game": "Waiting for WoW to be in the foreground.",
						searching: "Looking for the sync square. Enable it in WoW's addon settings.",
						calibrating: "Checking the square's alignment…",
						receiving: "Receiving data. Snapshots upload automatically.",
						stale: "No recent data. Keep the square visible.",
						stopped: "Capture stopped. Enable experimental sync in WoW and /reload to start.",
						failed: "Capture failed. Turn it off and on to retry.",
						permission:
							"Allow Guildie in System Settings → Privacy & Security → Screen Recording, then reopen it. After an app update you may need to turn it off and on there.",
						unsupported:
							"This desktop doesn't let apps capture WoW's window (Wayland). Run WoW under X11 or XWayland for live sync. Normal sync works.",
					}[status.livePixels ?? "waiting"];

	return (
		<SettingsSection
			id="live-sync"
			title="Live sync without reloading"
			badge="Experimental"
			description="Reads the Guildie sync square while WoW is in the foreground. Images stay in memory; your guild sees where you are on its map (Settings → Privacy hides it)."
		>
			<SettingsGroup>
				<SettingsSwitchRow
					title="Capture the Guildie sync square"
					description="Enable export in WoW (Options → AddOns → Guildie), move it in Edit Mode, then /reload once."
					checked={status?.livePixelsEnabled ?? false}
					disabled={busy || !status?.livePixelsAvailable}
					onCheckedChange={async (on) => {
						setBusy(true);
						setError(null);
						try {
							await app.setLivePixels?.(on);
						} catch {
							setError("Couldn't change live sync. Try again.");
						} finally {
							setBusy(false);
						}
					}}
				/>
				<div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
					<span className="text-muted-foreground">Status</span>
					<span role="status" className="text-right text-foreground/90">
						{statusText}
					</span>
				</div>
			</SettingsGroup>
			{error && (
				<p className="mt-2 text-xs text-destructive" role="alert">
					{error}
				</p>
			)}
		</SettingsSection>
	);
}

/** Where each system holds notifications back. */
const NOTIFY_HINT: Record<DesktopPlatform, string> = {
	win: "Windows notifications while WoW is open. Fullscreen games may pause them unless using windowed fullscreen.",
	mac: "macOS notifications while WoW is open. Allow them for Guildie in System Settings; a Focus or a fullscreen game may hold them.",
	linux: "Desktop notifications while WoW is open. Do not disturb or a fullscreen game may hold them.",
};

function NotifyWhilePlayingSection() {
	const status = useDesktopStatus();
	const app = desktop();
	const platform = useDesktopPlatform() ?? "win";
	const [error, setError] = useState<string | null>(null);
	const notify = status?.notify;
	if (!app?.setNotifyOption || !notify) return null;

	const set = async (option: NotifyOption, on: boolean) => {
		setError(null);
		try {
			await app.setNotifyOption?.(option, on);
		} catch {
			setError("That didn't work. Try again.");
		}
	};

	return (
		<SettingsSection
			id="notifications"
			title="Notifications while you play"
			badge="Experimental"
			description={NOTIFY_HINT[platform]}
		>
			<SettingsGroup>
				<SettingsSwitchRow
					title="Items mailed for your requests"
					description="Notifies you when a guildmate's app uploads mail they sent for your request."
					checked={notify.itemsMailed}
					onCheckedChange={(on) => void set("itemsMailed", on)}
				/>
				<SettingsSwitchRow
					title="Reload reminders"
					description={
						<>
							Suggests a /reload at most once an hour when guild gear, levels, requests, or recipes have changed.
							{!notify.reloadRemindersAvailable && ` Not available on ${DOWNLOADS[platform].name} yet.`}
						</>
					}
					checked={notify.reloadReminders}
					disabled={!notify.reloadRemindersAvailable}
					onCheckedChange={(on) => void set("reloadReminders", on)}
				/>
			</SettingsGroup>
			{error && (
				<p className="mt-2 text-xs text-destructive" role="alert">
					{error}
				</p>
			)}
		</SettingsSection>
	);
}
