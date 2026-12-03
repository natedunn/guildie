import { Dialog } from "@base-ui/react/dialog";
import { api } from "@convex/_generated/api";
import { exportFilename } from "@convex/shared/account";
import { useAuthActions } from "@convex-dev/auth/react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useConvex, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useState } from "react";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { desktop } from "@/lib/desktop";

const CONFIRM_WORD = "DELETE";

function downloadJson(data: unknown, filename: string) {
	const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: "application/json;charset=utf-8" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Settings → Data & account: download a JSON copy of your account and
 * character data, or permanently delete your Guildie account.
 */
export function AccountData() {
	const convex = useConvex();
	const deleteAccount = useMutation(api.account.deleteAccount);
	const { signOut } = useAuthActions();
	const router = useRouter();
	const navigate = useNavigate();

	const [exporting, setExporting] = useState(false);
	const [exportedFile, setExportedFile] = useState<string | null>(null);
	const [exportError, setExportError] = useState<string | null>(null);

	const [open, setOpen] = useState(false);
	const [confirm, setConfirm] = useState("");
	const [deleting, setDeleting] = useState(false);
	const [deleteError, setDeleteError] = useState<string | null>(null);

	const runExport = async () => {
		if (exporting) return;
		setExportError(null);
		setExporting(true);
		try {
			const data = await convex.query(api.account.exportData, {});
			const filename = exportFilename(data.exportedAt);
			downloadJson(data, filename);
			setExportedFile(filename);
		} catch (err) {
			setExportError(err instanceof ConvexError ? String(err.data) : "Couldn't export your data. Try again.");
		} finally {
			setExporting(false);
		}
	};

	const runDelete = async () => {
		if (deleting || confirm.trim() !== CONFIRM_WORD) return;
		setDeleteError(null);
		setDeleting(true);
		try {
			await deleteAccount({});
			// Clear cookies, desktop app token, and local search recents after deletion.
			await signOut().catch(() => {});
			await desktop()
				?.signOut()
				.catch(() => {});
			try {
				window.localStorage.removeItem("guildie:omni-recents");
			} catch {}
			await router.invalidate();
			await navigate({ to: "/" });
		} catch (err) {
			setDeleting(false);
			setDeleteError(err instanceof ConvexError ? String(err.data) : "Couldn't delete your account. Try again.");
		}
	};

	return (
		<SettingsSection id="data" title="Your data">
			<SettingsGroup>
				<SettingsRow
					title="Export your data"
					description="Download a JSON copy of your account, characters, preferences, bags, keybinds, and settings. Guild data isn't included."
					control={
						<Button variant="outline" disabled={exporting || deleting} onClick={() => void runExport()}>
							{exporting ? "Exporting…" : "Export JSON"}
						</Button>
					}
					footer={
						exportedFile || exportError ? (
							<>
								{exportedFile && <p className="text-xs text-muted-foreground">Downloaded {exportedFile}.</p>}
								{exportError && (
									<p className="text-xs text-destructive" role="alert">
										{exportError}
									</p>
								)}
							</>
						) : undefined
					}
				/>
				<SettingsRow
					title="Delete your account"
					description="Permanently delete your account, character claims, preferences, addon uploads, UI backups, and connected apps. Guild rosters and history aren't affected."
					control={
						<Button
							variant="destructive"
							disabled={deleting}
							onClick={() => {
								setConfirm("");
								setDeleteError(null);
								setOpen(true);
							}}
						>
							Delete account
						</Button>
					}
				/>
			</SettingsGroup>

			<Dialog.Root open={open} onOpenChange={(next) => !deleting && setOpen(next)}>
				<Dialog.Portal>
					<Dialog.Backdrop className="fixed inset-0 z-40 bg-black/50 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
					<Dialog.Popup className="surface-card fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto bg-background p-5 text-[0.8125rem] shadow-[var(--popover-shadow)] transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0">
						<Dialog.Title className="text-[15px] font-semibold">Delete your account?</Dialog.Title>
						<Dialog.Description className="mt-2 text-pretty text-muted-foreground">
							This permanently removes your Guildie account, character claims, preferences, addon uploads (bags, banks,
							keybinds, location, addon list), UI backups, tracked crafts, connected computers, and AI apps. You'll be
							signed out everywhere.
						</Dialog.Description>
						<p className="mt-2 text-pretty text-muted-foreground">
							Guild rosters, feeds, and requests aren't touched. If you sign in with Battle.net again later, you'll
							start with a blank account.
						</p>
						<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-well px-3 py-2">
							<span className="text-xs text-muted-foreground">
								{exportedFile ? `Saved ${exportedFile}.` : "Want a copy of your data first?"}
							</span>
							<Button variant="ghost" size="xs" disabled={exporting || deleting} onClick={() => void runExport()}>
								{exporting ? "Exporting…" : "Export JSON"}
							</Button>
						</div>
						<form
							className="mt-4"
							onSubmit={(e) => {
								e.preventDefault();
								void runDelete();
							}}
						>
							<label htmlFor="delete-account-confirm" className="block text-xs text-muted-foreground">
								Type <span className="font-medium text-foreground">{CONFIRM_WORD}</span> to confirm
							</label>
							<Input
								id="delete-account-confirm"
								value={confirm}
								onChange={(e) => setConfirm(e.target.value)}
								placeholder={CONFIRM_WORD}
								autoComplete="off"
								spellCheck={false}
								disabled={deleting}
								className="mt-1.5 pointer-coarse:text-base"
							/>
							{deleteError && (
								<p className="mt-3 text-destructive" role="alert">
									{deleteError}
								</p>
							)}
							<div className="mt-5 flex justify-end gap-2">
								<Button type="button" variant="outline" disabled={deleting} onClick={() => setOpen(false)}>
									Cancel
								</Button>
								<Button type="submit" variant="destructive" disabled={deleting || confirm.trim() !== CONFIRM_WORD}>
									{deleting ? "Deleting…" : "Delete account"}
								</Button>
							</div>
						</form>
					</Dialog.Popup>
				</Dialog.Portal>
			</Dialog.Root>
		</SettingsSection>
	);
}
