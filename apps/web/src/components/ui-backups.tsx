import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { SettingsEmpty, SettingsGroup, SettingsSwitchRow } from "@/components/settings-ui";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type BackupStatus, desktop, useDesktopStatus } from "@/lib/desktop";
import { ago } from "@/lib/format";

// Settings → Experimental: UI backups. The Windows app backs up the player's
// WoW: Forever UI and addon settings after the game closes and restores them
// on another computer. On the web, the list only (restoring needs the app).

type Pending = { id: Id<"uiBackups">; character?: string; label: string; computer: string };

export function UiBackups({ inApp }: { inApp: boolean }) {
	const backups = useQuery(api.backups.mine);
	const remove = useMutation(api.backups.remove);
	const status = useDesktopStatus();
	const bridge = inApp ? desktop()?.backups : undefined;
	const state = status?.backups;
	const [pending, setPending] = useState<Pending | null>(null);
	const [error, setError] = useState<string | null>(null);
	const run = async (work: () => Promise<void>) => {
		setError(null);
		try {
			await work();
		} catch (e) {
			// Electron prefixes IPC errors; the message after it is meant for the player.
			setError(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
		}
	};
	const accounts = new Set(backups?.map((b) => b.wowAccount));
	return (
		<div className="space-y-3">
			{inApp && !bridge && (
				<p className="text-[0.8125rem] text-muted-foreground">Update the Guildie app to back up and restore.</p>
			)}
			{bridge && state && (
				<SettingsGroup>
					<SettingsSwitchRow
						title="Back up after WoW closes"
						description="Saves addon profiles, frames, chat, keybinds, and macros when changed. Keeps the last 3 per computer; excludes rebuildable data and graphics."
						checked={state.enabled}
						onCheckedChange={(on) => void run(() => bridge.setEnabled(on))}
					/>
					<div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
						<span className="text-muted-foreground">
							<StatusLine state={state} />
						</span>
						<span className="flex shrink-0 gap-2">
							{state.undoAvailable && (
								<Button variant="ghost" size="xs" disabled={!!state.busy} onClick={() => void run(bridge.undo)}>
									Undo last restore
								</Button>
							)}
							<Button variant="outline" size="xs" disabled={!!state.busy} onClick={() => void run(bridge.backupNow)}>
								{state.busy === "backup" ? "Backing up…" : "Back up now"}
							</Button>
						</span>
					</div>
				</SettingsGroup>
			)}
			{backups && backups.length === 0 && (
				<SettingsEmpty>
					No backups yet.{" "}
					{inApp
						? "Turn on backups above, then log out of WoW."
						: "Turn them on in the Guildie Windows app under Settings → Experimental."}
				</SettingsEmpty>
			)}
			{backups && backups.length > 0 && (
				<ul className="surface-card divide-y divide-border text-[0.8125rem]">
					{backups.map((b) => (
						<li key={b._id} className="py-1.5 pr-1.5 pl-3.5">
							<div className="flex min-h-8 items-center justify-between gap-4">
								<span className="min-w-0">
									<span className="block truncate font-medium">
										{b.computer}
										{accounts.size > 1 && <span className="font-normal text-muted-foreground"> · {b.wowAccount}</span>}
									</span>
									<span
										className="num block truncate text-xs text-muted-foreground"
										title={b.skipped.length ? `Left out: ${b.skipped.join(", ")}` : undefined}
									>
										{ago(b.createdAt)} · {characterCount(b.characters.length)} · {kb(b.size)}
										{b.skipped.length > 0 && ` · ${b.skipped.length} left out`}
									</span>
								</span>
								<span className="flex shrink-0 items-center gap-1">
									{bridge && (
										<DropdownMenu>
											<DropdownMenuTrigger
												className={buttonVariants({ variant: "ghost", size: "xs" })}
												disabled={!!state?.busy}
											>
												Restore
											</DropdownMenuTrigger>
											<DropdownMenuContent align="end" className="w-56">
												<DropdownMenuItem
													onClick={() => setPending({ id: b._id, label: "everything", computer: b.computer })}
												>
													Everything
												</DropdownMenuItem>
												{b.characters.length > 0 && (
													<>
														<DropdownMenuSeparator />
														<DropdownMenuLabel>One character</DropdownMenuLabel>
														{b.characters.map((c) => (
															<DropdownMenuItem
																key={c}
																onClick={() =>
																	setPending({ id: b._id, character: c, label: characterName(c), computer: b.computer })
																}
															>
																{characterName(c)}
															</DropdownMenuItem>
														))}
													</>
												)}
											</DropdownMenuContent>
										</DropdownMenu>
									)}
									<Button
										variant="ghost"
										size="xs"
										className="hover:text-destructive"
										onClick={() => void remove({ id: b._id })}
									>
										Delete
									</Button>
								</span>
							</div>
							{pending?.id === b._id && bridge && (
								<div className="mt-2 mr-2 mb-1 rounded-md border border-border p-3">
									<p>
										Restore {pending.character ? `${pending.label}'s settings` : "everything"} from {pending.computer}{" "}
										on this computer?
									</p>
									<p className="mt-1 text-xs text-muted-foreground">
										Close WoW first. Replaces matching settings here; you can undo until the next restore.
									</p>
									<div className="mt-3 flex gap-2">
										<Button
											size="sm"
											disabled={!!state?.busy}
											onClick={() =>
												void run(async () => {
													await bridge.restore(pending.id, pending.character);
													setPending(null);
												})
											}
										>
											{state?.busy === "restore" ? "Restoring…" : "Restore"}
										</Button>
										<Button variant="ghost" size="sm" onClick={() => setPending(null)}>
											Cancel
										</Button>
									</div>
								</div>
							)}
						</li>
					))}
				</ul>
			)}
			{backups && backups.length > 0 && !inApp && (
				<p className="text-xs text-muted-foreground">
					Private to you. Open the Guildie Windows app on the computer you're setting up to restore.
				</p>
			)}
			{error && (
				<p className="text-xs text-destructive" role="alert">
					{error}
				</p>
			)}
		</div>
	);
}

function StatusLine({ state }: { state: BackupStatus }) {
	if (state.busy === "backup") return <>Backing up…</>;
	if (state.busy === "restore") return <>Restoring…</>;
	if (state.error) return <span className="text-destructive">{state.error}</span>;
	switch (state.lastResult) {
		case "uploaded":
			return <>Backed up {ago(state.lastAt)}</>;
		case "unchanged":
			return <>Nothing changed since the last backup ({ago(state.lastAt)})</>;
		case "restored":
			return <>Restored {ago(state.lastAt)}. Start WoW to use it.</>;
		case "undone":
			return <>Restore undone {ago(state.lastAt)}</>;
		default:
			return <>{state.enabled ? "Backs up the next time WoW closes" : "Off"}</>;
	}
}

/** "Forever/Todd" -> "Todd". */
const characterName = (folder: string) => folder.split("/").pop() ?? folder;
const characterCount = (n: number) => (n === 1 ? "1 character" : `${n} characters`);
const kb = (bytes: number) =>
	bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
