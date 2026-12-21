import {
	bindName,
	iconUrl,
	type Keybind,
	keyLabel,
	layerOf,
	type Modifier,
	modLabel,
	sortBinds,
	splitKey,
} from "@convex/shared/keybinds";
import { useMemo, useState } from "react";
import { SearchInput } from "@/components/ui/search-input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// A character's keybinds (the Keybinds tab): a keyboard showing one modifier
// layer at a time, each key's every layer in its tooltip (hover or tap), and
// a list.

type Cap = { base: string; w: number; label?: string; mod?: Modifier };

const k = (base: string, w = 1, label?: string): Cap => ({ base, w, label });
const mod = (m: Modifier, w: number): Cap => ({ base: m, w, mod: m });
const gap = (w: number): Cap => ({ base: "", w });

/** A US keyboard's main block, 15 units wide per row. */
const ROWS: Cap[][] = [
	[
		k("ESCAPE"),
		gap(1),
		...[1, 2, 3, 4].map((n) => k(`F${n}`)),
		gap(0.5),
		...[5, 6, 7, 8].map((n) => k(`F${n}`)),
		gap(0.5),
		...[9, 10, 11, 12].map((n) => k(`F${n}`)),
	],
	[k("BACKQUOTE"), ..."1234567890".split("").map((c) => k(c)), k("MINUS"), k("EQUALS"), k("BACKSPACE", 2)],
	[k("TAB", 1.5), ..."QWERTYUIOP".split("").map((c) => k(c)), k("LEFTBRACKET"), k("RIGHTBRACKET"), k("BACKSLASH", 1.5)],
	[k("CAPSLOCK", 1.75), ..."ASDFGHJKL".split("").map((c) => k(c)), k("SEMICOLON"), k("APOSTROPHE"), k("ENTER", 2.25)],
	[
		mod("SHIFT", 2.25),
		..."ZXCVBNM".split("").map((c) => k(c)),
		k("COMMA"),
		k("PERIOD"),
		k("SLASH"),
		mod("SHIFT", 2.75),
	],
	[mod("CTRL", 1.5), mod("ALT", 1.5), k("SPACE", 9), mod("ALT", 1.5), mod("CTRL", 1.5)],
];
const ON_KEYBOARD = new Set(ROWS.flat().map((c) => c.base));

/** Keys off the main block, in a sensible order: mouse, wheel, then the rest. */
function offKeyboardOrder(a: string, b: string) {
	const rank = (s: string) =>
		s.startsWith("BUTTON") ? 0 : s.startsWith("MOUSEWHEEL") ? 1 : s.startsWith("NUMPAD") ? 2 : 3;
	return rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true });
}

function useByBase(list: Keybind[]) {
	return useMemo(() => {
		const map = new Map<string, Keybind[]>();
		for (const b of list) {
			const { base } = splitKey(b.key);
			map.set(base, [...(map.get(base) ?? []), b]);
		}
		for (const binds of map.values()) {
			binds.sort((x, y) => splitKey(x.key).mods.length - splitKey(y.key).mods.length || x.key.localeCompare(y.key));
		}
		return map;
	}, [list]);
}

/** What a bind looks like small: its icon, or nothing. */
function BindIcon({ bind, className }: { bind: Keybind; className?: string }) {
	const src = iconUrl(bind.action?.icon);
	if (!src) return null;
	return (
		<span className={cn("block shrink-0 overflow-hidden rounded-[4px] border border-white/10 bg-black/40", className)}>
			{/* Blizzard's icons carry a dark 1px frame; crop it. */}
			<img src={src} alt="" loading="lazy" draggable={false} className="size-full scale-[1.08] object-cover" />
		</span>
	);
}

export function KeybindKeyboard({ list }: { list: Keybind[] }) {
	const byBase = useByBase(list);
	const [mods, setMods] = useState<Modifier[]>([]);
	const layer = layerOf(mods);
	const toggle = (m: Modifier) => setMods((now) => (now.includes(m) ? now.filter((x) => x !== m) : [...now, m]));

	// Each modifier combination that has binds, with how many.
	const layers = useMemo(() => {
		const counts = new Map<string, number>();
		for (const b of list) {
			const id = layerOf(splitKey(b.key).mods);
			counts.set(id, (counts.get(id) ?? 0) + 1);
		}
		return [...counts.entries()].sort(
			(a, b) => (a[0] ? a[0].split("-").length : 0) - (b[0] ? b[0].split("-").length : 0) || a[0].localeCompare(b[0]),
		);
	}, [list]);
	const others = [...byBase.keys()].filter((base) => !ON_KEYBOARD.has(base)).sort(offKeyboardOrder);
	const cap = (c: Cap, i: number, wide = false) => {
		const span = { gridColumn: `span ${c.w * 4}` };
		if (!c.base) return <span key={`gap${i}`} style={span} aria-hidden />;
		if (c.mod) {
			const active = mods.includes(c.mod);
			return (
				<button
					key={`${c.mod}${i}`}
					type="button"
					style={span}
					aria-pressed={active}
					onClick={() => toggle(c.mod as Modifier)}
					className={cn(
						"flex h-12 items-end rounded-[6px] border px-1.5 pb-1 text-left text-[11px] transition-colors",
						active
							? "border-highlight/60 bg-highlight/10 text-foreground"
							: "border-border text-muted-foreground hover:bg-hover hover:text-foreground",
					)}
				>
					{modLabel(c.mod)}
				</button>
			);
		}
		return (
			<BindKey
				key={c.base}
				base={c.base}
				label={c.label}
				binds={byBase.get(c.base)}
				layer={layer}
				style={wide ? undefined : span}
				wide={wide}
			/>
		);
	};

	return (
		<section>
			<div role="radiogroup" aria-label="Modifier keys" className="mb-3 flex flex-wrap gap-1">
				{layers.map(([id, count]) => (
					<button
						key={id || "none"}
						type="button"
						role="radio"
						aria-checked={layer === id}
						data-active={layer === id}
						className="chip"
						onClick={() => setMods(id ? (id.split("-") as Modifier[]) : [])}
					>
						{id
							? id
									.split("-")
									.map((m) => modLabel(m as Modifier))
									.join(" ")
							: "No modifier"}
						<span className="num text-muted-foreground">{count}</span>
					</button>
				))}
			</div>
			<div className="relative overflow-x-auto pb-1">
				<div
					className="grid min-w-[720px] max-w-4xl gap-1"
					style={{ gridTemplateColumns: "repeat(60, minmax(0, 1fr))" }}
				>
					{ROWS.map((row, r) => (
						<div
							key={r}
							className={cn("col-span-full grid gap-1", r === 0 && "mb-1.5")}
							style={{ gridTemplateColumns: "subgrid" }}
						>
							{row.map((c, i) => cap(c, i))}
						</div>
					))}
				</div>
			</div>
			{others.length > 0 && (
				<div className="mt-3">
					<p className="mb-1.5 text-xs text-muted-foreground">Mouse and other keys</p>
					<div className="flex flex-wrap gap-1">{others.map((base, i) => cap({ base, w: 1 }, i, true))}</div>
				</div>
			)}
			<p className="mt-3 text-xs text-muted-foreground">
				Hover or tap a key to see everything on it, with every modifier.
			</p>
		</section>
	);
}

const KEY_CLASS = "relative flex h-12 min-w-0 flex-col justify-between rounded-[6px] border p-1 text-left";

/**
 * One key on the keyboard: what it does on the layer shown, and in its
 * tooltip everything on it, every modifier. Hover shows the tooltip; a tap
 * (phones have no hover) or click does too, and a tap anywhere else closes it.
 */
function BindKey({
	base,
	label,
	binds,
	layer,
	style,
	wide,
}: {
	base: string;
	label?: string;
	binds: Keybind[] | undefined;
	layer: string;
	style?: React.CSSProperties;
	wide?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const bind = binds?.find((b) => layerOf(splitKey(b.key).mods) === layer);
	const icon = bind && iconUrl(bind.action?.icon);
	const cap = (
		<span className={cn("truncate text-[10px] leading-none", bind ? "text-muted-foreground" : "")}>
			{label ?? keyLabel(base)}
		</span>
	);
	if (!binds?.length) {
		// Nothing on any layer: just the key, nothing to show.
		return (
			<span style={style} className={cn(KEY_CLASS, wide && "w-[4.5rem]", "border-border text-muted-foreground/60")}>
				{cap}
			</span>
		);
	}
	return (
		<Tooltip open={open} onOpenChange={setOpen}>
			<TooltipTrigger
				render={<button type="button" />}
				closeOnClick={false}
				onClick={() => setOpen(true)}
				style={style}
				aria-label={`${keyLabel(base)}${bind ? `: ${bindName(bind)}` : ""}`}
				className={cn(
					KEY_CLASS,
					"transition-colors outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring",
					wide && "w-[4.5rem]",
					bind ? "border-border-strong bg-surface" : "border-border text-muted-foreground/60",
					open && "border-foreground/40",
				)}
			>
				{cap}
				{bind &&
					(icon ? (
						<BindIcon bind={bind} className="absolute right-1 bottom-1 size-6" />
					) : (
						<span className="truncate text-[10px] leading-tight text-foreground">{bindName(bind)}</span>
					))}
				{!bind && (
					// Bound on another layer only.
					<span className="absolute top-1 right-1 size-1 rounded-full bg-muted-foreground/60" aria-hidden />
				)}
			</TooltipTrigger>
			<TooltipContent side="top" sideOffset={8} className="block w-72 max-w-[calc(100vw-2rem)] p-0">
				<ul className="space-y-1 p-2">
					{binds.map((b) => {
						const current = layerOf(splitKey(b.key).mods) === layer;
						return (
							<li
								key={b.key}
								className={cn("flex min-w-0 items-center gap-2 rounded-[4px] px-1 py-0.5", current && "bg-hover")}
							>
								<kbd className="w-20 shrink-0 truncate font-sans text-xs text-muted-foreground">{keyLabel(b.key)}</kbd>
								{iconUrl(b.action?.icon) ? (
									<BindIcon bind={b} className="size-5" />
								) : (
									<span className="size-5 shrink-0" aria-hidden />
								)}
								<span className="min-w-0 flex-1 truncate">
									{bindName(b)}
									{b.action?.type === "macro" && <span className="text-muted-foreground"> (macro)</span>}
								</span>
							</li>
						);
					})}
				</ul>
			</TooltipContent>
		</Tooltip>
	);
}

function BindRow({ bind }: { bind: Keybind }) {
	const icon = iconUrl(bind.action?.icon);
	return (
		<li className="flex min-w-0 items-center gap-3">
			<kbd className="num w-28 shrink-0 truncate font-sans text-xs text-muted-foreground">{keyLabel(bind.key)}</kbd>
			{icon ? <BindIcon bind={bind} className="size-6" /> : <span className="size-6 shrink-0" aria-hidden />}
			<span className="min-w-0 flex-1 truncate">
				{bindName(bind)}
				{bind.action?.type === "macro" && <span className="text-muted-foreground"> (macro)</span>}
			</span>
			{bind.category && !bind.action && (
				<span className="hidden shrink-0 truncate text-xs text-muted-foreground @md:block">{bind.category}</span>
			)}
		</li>
	);
}

export function KeybindList({ list }: { list: Keybind[] }) {
	const [all, setAll] = useState(false);
	const [search, setSearch] = useState("");
	const abilities = list.filter((b) => b.action).length;
	const shown = useMemo(() => {
		const q = search.trim().toLowerCase();
		return sortBinds(list).filter(
			(b) =>
				(all || b.action) &&
				(!q || [bindName(b), b.label, b.category, keyLabel(b.key), b.key].some((s) => s?.toLowerCase().includes(q))),
		);
	}, [list, all, search]);
	return (
		<section className="@container max-w-4xl">
			<div className="mb-2 flex flex-wrap items-center gap-2">
				<div role="radiogroup" aria-label="Which binds" className="flex gap-1">
					<button
						type="button"
						role="radio"
						aria-checked={!all}
						data-active={!all}
						className="chip"
						onClick={() => setAll(false)}
					>
						Abilities <span className="num text-muted-foreground">{abilities}</span>
					</button>
					<button
						type="button"
						role="radio"
						aria-checked={all}
						data-active={all}
						className="chip"
						onClick={() => setAll(true)}
					>
						Everything <span className="num text-muted-foreground">{list.length}</span>
					</button>
				</div>
				<SearchInput
					value={search}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search keys or abilities"
					wrapperClassName="ml-auto w-full @md:w-64"
				/>
			</div>
			<div className="surface-card p-3">
				{shown.length ? (
					<ul className="space-y-1.5">
						{shown.map((b) => (
							<BindRow key={b.key} bind={b} />
						))}
					</ul>
				) : (
					<p className="text-[0.8125rem] text-muted-foreground">
						{search ? "Nothing matches." : "No abilities on bound keys. Choose Everything to see all binds."}
					</p>
				)}
			</div>
		</section>
	);
}
