import { Dialog } from "@base-ui/react/dialog";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { OpenSourceNote } from "@/components/open-source-note";
import { SectionTitle } from "@/components/page-header";
import { SettingsKVList, SettingsKVRow, SettingsSection } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
	type AddonInfo,
	type DesktopPlatform,
	type DesktopStatus,
	desktop,
	RELEASES,
	useDesktopPlatform,
	useInDesktopApp,
} from "@/lib/desktop";
import { ago } from "@/lib/format";
import { compareVersions } from "@/lib/versions";

// Settings → Addon: the Guildie addon, managed by the desktop app. Status,
// install/update/uninstall, WoW folder, and sync. Experimental live sync lives
// under Settings → Experimental.

export const Route = createFileRoute("/settings/addon")({
	head: () => ({ meta: [{ title: "Addon · Settings · Guildie" }] }),
	component: AddonPage,
});

function AddonPage() {
	const inApp = useInDesktopApp();
	return (
		<div>
			{!inApp ? <GetTheApp /> : !desktop()?.addon ? <UpdateTheApp /> : <ManageAddon />}
			<OpenSourceNote part="addon" />
		</div>
	);
}

function GetTheApp() {
	return (
		<section className="surface-card p-5 text-[0.8125rem]">
			<span aria-hidden className="streak" />
			<SectionTitle>The Guildie addon</SectionTitle>
			<p className="mt-1 text-muted-foreground">
				Shows who in your guild needs an item right in its tooltip, and keeps your character synced as you play.
				Installed and updated through the Guildie app for Windows, macOS or Linux.
			</p>
			<Button className="mt-4" render={<Link to="/settings/app" />}>
				Get the Guildie app
			</Button>
		</section>
	);
}

function UpdateTheApp() {
	return (
		<section className="surface-card p-5 text-[0.8125rem]">
			<SectionTitle>Update the Guildie app</SectionTitle>
			<p className="mt-1 text-muted-foreground">
				This version of the Guildie app can't manage the addon here yet. Install the latest version once; it updates
				itself from then on.
			</p>
			<Button className="mt-4" render={<a href={RELEASES} target="_blank" rel="noreferrer" />}>
				Get the latest Guildie app
			</Button>
		</section>
	);
}

function useAddon() {
	const [info, setInfo] = useState<AddonInfo | null>(null);
	const [status, setStatus] = useState<DesktopStatus | null>(null);
	const refresh = useCallback(() => {
		void desktop()?.addon?.info().then(setInfo);
	}, []);
	useEffect(() => {
		const app = desktop();
		refresh();
		void app?.getStatus?.().then(setStatus);
		const off = app?.onStatus?.((s) => {
			setStatus(s);
			refresh();
		});
		const onFocus = () => refresh();
		window.addEventListener("focus", onFocus);
		return () => {
			off?.();
			window.removeEventListener("focus", onFocus);
		};
	}, [refresh]);
	return { info, setInfo, status };
}

function ManageAddon() {
	const { info, setInfo, status } = useAddon();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const app = desktop();
	const platform = useDesktopPlatform() ?? "win";
	const run = async (action: () => Promise<AddonInfo | undefined> | Promise<void> | undefined) => {
		setBusy(true);
		setError(null);
		try {
			const next = await action();
			if (next) setInfo(next);
		} catch (e) {
			setError(
				e instanceof Error
					? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
					: "That didn't work.",
			);
		} finally {
			setBusy(false);
		}
	};
	if (!info) return null;

	const installed = info.installs.find((i) => i.version);
	const broken = info.installs.some((i) => i.broken);
	const state =
		!info.wowFolder || !info.hasForever
			? "no-wow"
			: installed
				? info.bundled && compareVersions(installed.version!, info.bundled) < 0
					? "outdated"
					: "installed"
				: broken
					? "broken"
					: "missing";

	return (
		<div>
			<SettingsSection title="Guildie addon">
				<SettingsKVList>
					<SettingsKVRow label="Status">
						{state === "installed" && <span>Installed, up to date</span>}
						{state === "outdated" && <span>Installed, update available</span>}
						{state === "missing" && (
							<span>{info.managed ? "Not installed" : "Uninstalled. Reinstall manually below."}</span>
						)}
						{state === "broken" && <span className="text-destructive">Damaged (no version found)</span>}
						{state === "no-wow" && (
							<span className="text-muted-foreground">Choose your World of Warcraft folder first</span>
						)}
					</SettingsKVRow>
					<SettingsKVRow label="Installed version">
						<span className="num">{installed?.version ?? "None"}</span>
					</SettingsKVRow>
					<SettingsKVRow label="App version">
						<span className="num">{info.bundled ?? "Unknown"}</span>
					</SettingsKVRow>
					{installed && (
						<SettingsKVRow label="Folder">
							<span className="break-all text-muted-foreground">{installed.folder}</span>
						</SettingsKVRow>
					)}
				</SettingsKVList>
				<div className="mt-3 flex flex-wrap gap-2">
					{state === "missing" && (
						<Button disabled={busy} onClick={() => run(() => app?.addon?.install())}>
							Install addon
						</Button>
					)}
					{(state === "outdated" || state === "broken") && (
						<Button disabled={busy} onClick={() => run(() => app?.addon?.install())}>
							Update to {info.bundled}
						</Button>
					)}
					{state === "installed" && (
						<Button variant="outline" disabled={busy} onClick={() => run(() => app?.addon?.install())}>
							Reinstall
						</Button>
					)}
					{installed && (
						<Button variant="outline" disabled={busy} onClick={() => run(() => app?.addon?.openFolder())}>
							Open folder
						</Button>
					)}
					{(installed || broken) && (
						<UninstallButton
							disabled={busy}
							onUninstall={(savedData) => run(() => app?.addon?.uninstall({ savedData }))}
						/>
					)}
				</div>
				{(state === "installed" || state === "outdated") && (
					<p className="mt-2.5 text-xs text-muted-foreground">
						After an install or update, type <span className="font-mono text-foreground">/reload</span> in WoW (or
						restart if newly installed).
					</p>
				)}
				{error && (
					<p className="mt-2.5 text-xs text-destructive" role="alert">
						{error}
					</p>
				)}
			</SettingsSection>

			<SettingsSection
				id="wow"
				title="World of Warcraft"
				action={
					<Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => app?.chooseWowFolder?.())}>
						Choose folder…
					</Button>
				}
			>
				<SettingsKVList>
					<SettingsKVRow label="Folder">
						<span className="break-all">
							{info.wowFolder ?? <span className="text-muted-foreground">Not found</span>}
						</span>
					</SettingsKVRow>
					{info.wowFolder && !info.hasForever && (
						<SettingsKVRow label="">
							<span className="text-destructive">
								No _forever_ folder here. Choose the folder that contains _forever_.
							</span>
						</SettingsKVRow>
					)}
				</SettingsKVList>
				{(!info.wowFolder || !info.hasForever) && (
					<p className="mt-2.5 text-xs text-pretty text-muted-foreground">{WOW_FOLDER_HINT[platform]}</p>
				)}
			</SettingsSection>

			<SettingsSection
				id="sync"
				title="Sync"
				action={
					<Button
						variant="outline"
						size="sm"
						disabled={busy || !status?.connected}
						onClick={() => run(() => app?.uploadNow?.())}
					>
						Upload now
					</Button>
				}
			>
				<SettingsKVList>
					<SettingsKVRow label="Signed in as">
						{status?.connected ? status.account : <span className="text-muted-foreground">Not signed in</span>}
					</SettingsKVRow>
					{status?.syncIssue && (
						<SettingsKVRow label="Sync issue">
							<span className="text-destructive">{status.syncIssue}</span>
						</SettingsKVRow>
					)}
					<SettingsKVRow label="Last upload">
						{status?.lastUpload ? (
							<span>
								{status.lastUpload.characters.map(displayName).join(", ")}, {ago(status.lastUpload.at)}
							</span>
						) : (
							<span className="text-muted-foreground">Uploads automatically on logout or /reload.</span>
						)}
					</SettingsKVRow>
					<SettingsKVRow label="Guild data">
						{status?.guildDataAt ? (
							<span>Written to the addon {ago(status.guildDataAt)}</span>
						) : (
							<span className="text-muted-foreground">Not yet</span>
						)}
					</SettingsKVRow>
				</SettingsKVList>
			</SettingsSection>
		</div>
	);
}

function UninstallButton({
	disabled,
	onUninstall,
}: {
	disabled: boolean;
	onUninstall: (savedData: boolean) => Promise<void>;
}) {
	const [open, setOpen] = useState(false);
	const [savedData, setSavedData] = useState(false);
	return (
		<Dialog.Root open={open} onOpenChange={setOpen}>
			<Dialog.Trigger render={<Button variant="outline" disabled={disabled} />}>Uninstall…</Dialog.Trigger>
			<Dialog.Portal>
				<Dialog.Backdrop className="fixed inset-0 z-40 bg-black/50 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
				<Dialog.Popup className="surface-card fixed top-1/2 left-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 bg-background p-5 shadow-[var(--popover-shadow)]">
					<Dialog.Title className="text-[15px] font-semibold">Uninstall the Guildie addon?</Dialog.Title>
					<Dialog.Description className="mt-2 text-[0.8125rem] text-muted-foreground">
						Removes the addon from World of Warcraft: Forever. The app won't put it back until you choose Install.
						Restart WoW afterwards if it's running.
					</Dialog.Description>
					<label className="mt-4 flex items-start justify-between gap-4 text-[0.8125rem]">
						<span>
							Also delete its saved data
							<span className="mt-0.5 block text-muted-foreground">
								Snapshots and settings the game saved for Guildie, on every account and character.
							</span>
						</span>
						<Switch className="mt-0.5 flex-none" checked={savedData} onCheckedChange={setSavedData} />
					</label>
					<div className="mt-5 flex justify-end gap-2">
						<Dialog.Close render={<Button variant="outline" />}>Cancel</Dialog.Close>
						<Button
							variant="destructive"
							onClick={async () => {
								setOpen(false);
								await onUninstall(savedData);
							}}
						>
							Uninstall
						</Button>
					</div>
				</Dialog.Popup>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

/** Where World of Warcraft usually is (the folder with _forever_ in it). */
const WOW_FOLDER_HINT: Record<DesktopPlatform, ReactNode> = {
	win: (
		<>
			Usually <span className="font-mono text-foreground">C:\Program Files (x86)\World of Warcraft</span>.
		</>
	),
	mac: (
		<>
			Usually <span className="font-mono text-foreground">/Applications/World of Warcraft</span>.
		</>
	),
	linux: (
		<>
			The World of Warcraft folder inside your Wine, Lutris, Bottles or Steam prefix, usually ending in{" "}
			<span className="font-mono break-all text-foreground">drive_c/Program Files (x86)/World of Warcraft</span>.
		</>
	),
};

/** "brenna-ironfoot" -> "Brenna" (as packages/sync's displayName). */
const displayName = (slug: string) => (slug.split("-")[0] ?? slug).replace(/^./, (c) => c.toUpperCase());
