import { api } from "@convex/_generated/api";
import { Add01Icon, LayoutTable01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { type ReactNode, useState } from "react";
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

// The bar above the roster table: the built-in views, the player's saved
// ones, Columns to pick their own, and Save view to keep a pick. Saved views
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
	/** More controls on the right, before Columns (the Filter menu). */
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
		<div className="flex flex-wrap items-center gap-1 pb-3">
			{presets.map((p) => (
				<button
					key={p.key}
					type="button"
					className="chip"
					data-active={activePreset === p.key}
					onClick={() => onPreset(p.key)}
				>
					{p.label}
				</button>
			))}
			{saved.length > 0 && <span aria-hidden className="mx-1.5 h-4 w-px bg-border" />}
			{saved.map((v) => (
				<button
					key={v.name}
					type="button"
					className="chip"
					data-active={activeSaved === v.name}
					onClick={() => onSaved(v)}
				>
					{v.name}
				</button>
			))}
			{changed && (
				<span className="chip" data-active title="Columns you picked">
					Custom
				</span>
			)}
			{canSave &&
				(naming ? (
					<form
						className="flex items-center gap-1"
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
						<button type="button" className="chip" onClick={() => setNaming(true)}>
							<HugeiconsIcon icon={Add01Icon} size={12} strokeWidth={2} />
							Save view
						</button>
					)
				))}
			{error && <span className="text-xs text-destructive">{error}</span>}

			<div className="ml-auto flex items-center gap-2">
				{children}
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
	);
}
