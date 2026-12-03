import type { ReactNode } from "react";
import { SectionTitle } from "@/components/page-header";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

// Shared layout primitives for every Settings sub-page: consistent section
// headers, hairline grouped cards (.surface-card divide-y), right-aligned
// controls, and key-value status rows.

/** One titled group on a Settings page, with optional badge, right-side action and 1-line intro. */
export function SettingsSection({
	id,
	title,
	badge,
	description,
	action,
	className,
	children,
}: {
	id?: string;
	title: string;
	badge?: string;
	description?: ReactNode;
	action?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	return (
		<section id={id} className={cn("scroll-mt-4 [&+&]:mt-8", className)}>
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<div className="min-w-0">
					<div className="flex items-center gap-2">
						<SectionTitle>{title}</SectionTitle>
						{badge && <span className="pill px-2 py-0 font-normal">{badge}</span>}
					</div>
					{description && <p className="mt-1 text-[0.8125rem] text-muted-foreground">{description}</p>}
				</div>
				{action && <div className="flex flex-none items-center gap-2">{action}</div>}
			</div>
			<div className="mt-3">{children}</div>
		</section>
	);
}

/** A hairline card grouping related settings rows. */
export function SettingsGroup({ children, className }: { children: ReactNode; className?: string }) {
	return <div className={cn("surface-card divide-y divide-border text-[0.8125rem]", className)}>{children}</div>;
}

/**
 * One setting row: title + description on the left, control on the right.
 * Stacks on narrow screens so buttons and multi-option controls stay readable.
 */
export function SettingsRow({
	title,
	description,
	control,
	footer,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	control?: ReactNode;
	footer?: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("px-3.5 py-3", className)}>
			<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
				<div className="min-w-0 flex-1">
					<div className="font-medium text-foreground">{title}</div>
					{description && <p className="mt-0.5 text-muted-foreground">{description}</p>}
				</div>
				{control && <div className="flex flex-none items-center gap-2 self-start">{control}</div>}
			</div>
			{footer && <div className="mt-2.5">{footer}</div>}
		</div>
	);
}

/** A whole-row clickable switch setting with the switch on the right. */
export function SettingsSwitchRow({
	title,
	description,
	checked,
	disabled,
	onCheckedChange,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	checked: boolean;
	disabled?: boolean;
	onCheckedChange: (checked: boolean) => void;
	className?: string;
}) {
	return (
		<label
			className={cn(
				"flex items-start justify-between gap-4 px-3.5 py-3 transition-colors hover:bg-hover/40",
				disabled && "opacity-60",
				className,
			)}
		>
			<span className="min-w-0 flex-1">
				<span className="block font-medium text-foreground">{title}</span>
				{description && <span className="mt-0.5 block text-muted-foreground">{description}</span>}
			</span>
			<Switch className="mt-0.5 flex-none" checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
		</label>
	);
}

/** Key-value status list inside a surface card (versions, folders, last sync). */
export function SettingsKVList({ children, className }: { children: ReactNode; className?: string }) {
	return <dl className={cn("surface-card divide-y divide-border text-[0.8125rem]", className)}>{children}</dl>;
}

export function SettingsKVRow({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="grid grid-cols-[7.5rem_1fr] gap-3 px-3.5 py-2.5 sm:grid-cols-[10rem_1fr]">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="min-w-0">{children}</dd>
		</div>
	);
}

/** Quiet dashed empty state matching the rest of Guildie. */
export function SettingsEmpty({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<p
			className={cn(
				"rounded-[var(--card-radius)] border border-dashed border-border px-3.5 py-3 text-[0.8125rem] text-muted-foreground",
				className,
			)}
		>
			{children}
		</p>
	);
}
