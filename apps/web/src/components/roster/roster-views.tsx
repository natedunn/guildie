import { api } from "@convex/_generated/api";
import { Add01Icon, LayoutTable01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { type ReactNode, useState } from "react";
import { PageTabButton, PageTabs } from "@/components/page-tabs";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

// Above the roster table: the views as tabs (built-in, then the player's
// saved ones, like Crafting's), Save view to keep a pick, and under them the
// search and class chips, Filter and Columns. Saved views
// are the player's alone (convex/viewPrefs.ts rosterViews).

export type SavedView = { name: string; cols: string[] };

export function RosterViews({
	presets,
	activePreset,
	saved,
	activeSaved,
	options,
	columns,
	changed,
	canSave,
	onPreset,
	onSaved,
	onColumns,
	actions,
	children,
}: {
	presets: readonly { key: string; label: string }[];
	activePreset: string | undefined;
	saved: SavedView[];
	activeSaved: string | undefined;
	/** Every column there is, in table order. */
	options: { key: string; label: string }[];
	/** The ones shown. */
	columns: string[];
	/** Columns picked by hand that no view has. */
	changed: boolean;
	/** Signed in, so views can be saved. */
	canSave: boolean;
	onPreset: (key: string) => void;
	onSaved: (view: SavedView) => void;
	onColumns: (cols: string[]) => void;
	/** Controls on the right, before Columns (the Filter menu). */
	actions?: ReactNode;
	/** The search and class chips, on the left under the tabs. */
	children?: ReactNode;
}) {
	const save = useMutation(api.viewPrefs.set).withOptimisticUpdate((store, args) => {
		const current = store.getQuery(api.viewPrefs.mine, {});
		if (current) store.setQuery(api.viewPrefs.mine, {}, { ...current, ...args });
	});
	const [naming, setNaming] = useState(false);
	const [name, setName] = useState("");
	const [error, setError] = useState<string>();

	const write = (rosterViews: SavedView[]) =>
		save({ rosterViews }).catch((e) => {
			setError(e instanceof ConvexError ? String(e.data) : "Couldn't save the view. Try again.");
			throw e;
		});
	const add = async () => {
		const trimmed = name.trim();
		if (!trimmed) return;
		// Saving under a name you already have replaces that view.
		const rest = saved.filter((v) => v.name.toLowerCase() !== trimmed.toLowerCase());
		try {
			await write([...rest, { name: trimmed, cols: columns }]);
			setNaming(false);
			setName("");
			setError(undefined);
		} catch {
			// Shown below.
		}
	};
	const toggle = (key: string) => (checked: boolean) => {
		const next = checked ? [...columns, key] : columns.filter((c) => c !== key);
		// Keep at least one column besides Name and Level.
		if (next.length) onColumns(next);
	};
	const active = saved.find((v) => v.name === activeSaved);

	return (
		<>
			<div className="flex items-end gap-3 border-b border-border">
				<PageTabs className="-mb-px min-w-0 overflow-x-auto border-b-0 [scrollbar-width:none]">
					{presets.map((p) => (
						<PageTabButton key={p.key} active={activePreset === p.key} onClick={() => onPreset(p.key)}>
							{p.label}
						</PageTabButton>
					))}
					{saved.map((v) => (
						<PageTabButton key={v.name} active={activeSaved === v.name} onClick={() => onSaved(v)}>
							{v.name}
						</PageTabButton>
					))}
					{changed && (
						<PageTabButton active onClick={() => {}}>
							Custom
						</PageTabButton>
					)}
				</PageTabs>
				{canSave && (
					<div className="ml-auto flex flex-none items-center gap-2 pb-1.5">
						{error && <span className="text-xs text-destructive">{error}</span>}
						{naming ? (
							<form
								onSubmit={(e) => {
									e.preventDefault();
									void add();
								}}
							>
								<Input
									autoFocus
									value={name}
									maxLength={32}
									placeholder="Name this view"
									className="h-7 w-40"
									onChange={(e) => setName(e.target.value)}
									onKeyDown={(e) => {
										if (e.key === "Escape") {
											setNaming(false);
											setError(undefined);
										}
									}}
									onBlur={() => {
										if (!name.trim()) setNaming(false);
									}}
								/>
							</form>
						) : (
							changed && (
								<button
									type="button"
									className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
									onClick={() => setNaming(true)}
								>
									<HugeiconsIcon icon={Add01Icon} size={12} strokeWidth={2} />
									Save view
								</button>
							)
						)}
					</div>
				)}
			</div>

			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
				{children}
				<div className="ml-auto flex items-center gap-2">
					{actions}
					<DropdownMenu>
						<DropdownMenuTrigger className="chip">
							<HugeiconsIcon icon={LayoutTable01Icon} size={13} strokeWidth={1.75} />
							Columns
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-60">
							<DropdownMenuGroup>
								<DropdownMenuLabel>Show</DropdownMenuLabel>
								{options.map((o) => (
									<DropdownMenuCheckboxItem
										key={o.key}
										checked={columns.includes(o.key)}
										onCheckedChange={toggle(o.key)}
										closeOnClick={false}
									>
										{o.label}
									</DropdownMenuCheckboxItem>
								))}
							</DropdownMenuGroup>
							{canSave && (changed || active) && (
								<>
									<DropdownMenuSeparator />
									{changed && <DropdownMenuItem onClick={() => setNaming(true)}>Save as a view…</DropdownMenuItem>}
									{active && (
										<DropdownMenuItem
											onClick={() => void write(saved.filter((v) => v.name !== active.name)).catch(() => {})}
										>
											Delete “{active.name}”
										</DropdownMenuItem>
									)}
								</>
							)}
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</div>
		</>
	);
}
