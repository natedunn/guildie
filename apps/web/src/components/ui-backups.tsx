import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { type BackupStatus, desktop, useDesktopStatus } from "@/lib/desktop";
import { ago } from "@/lib/format";

// Settings → App: UI backups. The Windows app backs up the player's WoW:
// Forever UI and addon settings after the game closes and restores them on
// another computer (apps/desktop/src/backups.ts, convex/backups.ts). On the
// web, the list only (restoring needs the app: it writes the game's files).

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
		<div>
			<p className="mt-1 text-[0.8125rem] text-muted-foreground">
				Your WoW: Forever UI and addon settings (addon profiles, frame positions, chat windows, key bindings, macros),
				saved to your Guildie account so another computer can get the same setup. Data addons rebuild by themselves,
				like auction prices, is left out, and so are graphics settings. Only you can see your backups.
			</p>
			{inApp && !bridge && (
				<p className="mt-3 text-[0.8125rem] text-muted-foreground">Update the Guildie app to back up and restore.</p>
			)}
			{bridge && state && (
				<div className="surface-card mt-3 space-y-3 p-4 text-[0.8125rem]">
					<label className="flex items-start gap-3">
						<Switch
							className="mt-0.5"
							checked={state.enabled}
							onCheckedChange={(on) => void run(() => bridge.setEnabled(on))}
						/>
						<span>
							Back up after WoW closes
							<span className="mt-1 block text-muted-foreground">
								Only when something changed. The last 3 backups from each computer are kept.
							</span>
						</span>
					</label>
					<div className="flex items-center justify-between gap-3">
						<span className="text-muted-foreground">
							<StatusLine state={state} />
						</span>
						<span className="flex shrink-0 gap-2">
							{state.undoAvailable && (
								<Button variant="ghost" size="sm" disabled={!!state.busy} onClick={() => void run(bridge.undo)}>
									Undo last restore
								</Button>
							)}
							<Button variant="outline" size="sm" disabled={!!state.busy} onClick={() => void run(bridge.backupNow)}>
								{state.busy === "backup" ? "Backing up…" : "Back up now"}
							</Button>
						</span>
					</div>
				</div>
			)}
			{backups && backups.length === 0 && (
				<p className="mt-3 rounded-[var(--card-radius)] border border-dashed border-border px-3.5 py-3 text-[0.8125rem] text-muted-foreground">
					No backups yet.{" "}
					{inApp ? "Turn on backups above, then log out of WoW." : "Turn them on in the Guildie app, Settings → App."}
				</p>
			)}
			{backups && backups.length > 0 && (
				<ul className="surface-card mt-3 divide-y divide-border text-[0.8125rem]">
					{backups.map((b) => (
						<li key={b._id} className="py-1.5 pr-1.5 pl-3.5">
							<div className="flex min-h-8 items-center justify-between gap-4">
								<span className="min-w-0">
									<span className="block truncate">
										{b.computer}
										{accounts.size > 1 && <span className="text-muted-foreground"> · {b.wowAccount}</span>}
									</span>
									<span
										className="num block truncate text-muted-foreground"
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
								<div className="mt-2 mb-1 mr-2 rounded-md border border-border p-3">
									<p>
										Restore {pending.character ? `${pending.label}'s settings` : "everything"} from {pending.computer}{" "}
										on this computer?
									</p>
									<p className="mt-1 text-muted-foreground">
										Close WoW first. This replaces the matching settings here; you can undo it until the next restore.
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
				<p className="mt-2 text-[0.8125rem] text-muted-foreground">
					To restore one, open the Guildie app on the computer you're setting up.
				</p>
			)}
			{error && (
				<p className="mt-2 text-[0.8125rem] text-destructive" role="alert">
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
