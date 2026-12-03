import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DownloadAppButton } from "@/components/download-app";
import { HelperTokens } from "@/components/helper-tokens";
import { OpenSourceNote } from "@/components/open-source-note";
import { SectionTitle } from "@/components/page-header";
import { SettingsKVList, SettingsKVRow, SettingsSection } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { AllReleasesLink, WhatsNew } from "@/components/whats-new";
import { desktop, type UpdateState, useDesktopStatus, useInDesktopApp } from "@/lib/desktop";
import { ago } from "@/lib/format";
import { markSeen } from "@/lib/release-notes";

// Settings → Windows app: app version & updates (or download on web),
// connected computers, and the latest release notes (with link to All releases).
// Experimental desktop features live under Settings → Experimental.
export const Route = createFileRoute("/settings/app")({
	head: () => ({ meta: [{ title: "Windows app · Settings · Guildie" }] }),
	component: AppSettings,
});

function AppSettings() {
	const inApp = useInDesktopApp();
	// Opening this page counts as having seen the notes for this version.
	useEffect(() => {
		const version = desktop()?.version;
		if (version) markSeen(version);
	}, []);
	return (
		<div>
			{inApp ? <ThisApp /> : <GetTheApp />}
			<SettingsSection
				id="computers"
				title="Connected computers"
				description="Computers signed in with the Guildie app that upload your addon data."
			>
				<HelperTokens />
			</SettingsSection>
			<SettingsSection id="whats-new" title="What's new" action={<AllReleasesLink />}>
				<WhatsNew upTo={inApp ? desktop()?.version : undefined} count={1} />
			</SettingsSection>
			<OpenSourceNote part="app" />
		</div>
	);
}

function ThisApp() {
	const status = useDesktopStatus();
	const app = desktop();
	const [checking, setChecking] = useState(false);
	const update = status?.update;
	const ready = update?.state === "ready" ? update.version : status?.updateReady;
	const action =
		ready && app?.restartToUpdate ? (
			<Button size="sm" onClick={() => void app.restartToUpdate?.()}>
				Restart to update
			</Button>
		) : app?.checkForUpdates && update?.state !== "off" ? (
			<Button
				variant="outline"
				size="sm"
				disabled={checking || update?.state === "checking" || update?.state === "downloading"}
				onClick={async () => {
					setChecking(true);
					await app.checkForUpdates?.().catch(() => undefined);
					setChecking(false);
				}}
			>
				Check for updates
			</Button>
		) : null;

	return (
		<SettingsSection title="Guildie for Windows" action={action}>
			<SettingsKVList>
				<SettingsKVRow label="Version">
					<span className="num">{app?.version ?? "Unknown"}</span>
				</SettingsKVRow>
				<SettingsKVRow label="Updates">
					<UpdateLine update={update} ready={ready} />
				</SettingsKVRow>
			</SettingsKVList>
		</SettingsSection>
	);
}

function UpdateLine({ update, ready }: { update?: UpdateState; ready?: string }) {
	if (ready) return <span>Version {ready} is downloaded and ready</span>;
	switch (update?.state) {
		case "checking":
			return <span>Checking…</span>;
		case "downloading":
			return (
				<span>
					Downloading {update.version}
					{update.percent !== undefined ? ` (${update.percent}%)` : ""}…
				</span>
			);
		case "current":
			return <span>Up to date. Checked {ago(update.checkedAt)}</span>;
		case "failed":
			return (
				<span className="text-muted-foreground">Couldn't check {ago(update.checkedAt)}. Retries automatically.</span>
			);
		case "off":
			return (
				<span className="text-muted-foreground">
					Off — install Guildie from the Windows app page on guildie.club for automatic updates.
				</span>
			);
		default:
			return <span className="text-muted-foreground">Checked automatically every hour</span>;
	}
}

function GetTheApp() {
	return (
		<section className="surface-card p-5 text-[0.8125rem]">
			<span aria-hidden className="streak" />
			<SectionTitle>Guildie for Windows</SectionTitle>
			<p className="mt-1 text-muted-foreground">
				Runs Guildie in its own window, installs and updates the WoW addon, and keeps your characters synced as you
				play.
			</p>
			<DownloadAppButton className="mt-4">Get Guildie for Windows</DownloadAppButton>
			<p className="mt-3 text-xs text-muted-foreground">
				Run <span className="text-foreground">Guildie-Setup.exe</span> from the latest release. If Windows SmartScreen
				warns about an unknown publisher, choose More info → Run anyway.
			</p>
		</section>
	);
}
