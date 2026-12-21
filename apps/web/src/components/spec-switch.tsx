import type { SpecBuild } from "@/components/character-data";
import { cn } from "@/lib/utils";

// Dual spec: which of a character's two talent builds a section shows. Chips
// like the app's other filters: the build's main tree, "Main" or "Off spec",
// and a dot on the one in use in game. Only shown with two builds.

export function SpecSwitch({
	builds,
	value,
	onChange,
	className,
}: {
	builds: SpecBuild[];
	/** The talent group shown. */
	value: number;
	onChange: (group: number) => void;
	className?: string;
}) {
	if (builds.length < 2) return null;
	return (
		<div role="radiogroup" aria-label="Spec" className={cn("flex flex-wrap gap-1.5", className)}>
			{builds.map((b) => (
				<button
					key={b.group}
					type="button"
					role="radio"
					aria-checked={value === b.group}
					data-active={value === b.group}
					className="chip"
					onClick={() => onChange(b.group)}
					title={b.active ? "The spec in use in game" : undefined}
				>
					{b.name}
					<span className="text-muted-foreground">{b.role === "main" ? "Main" : "Off spec"}</span>
					{b.active && (
						<>
							<span aria-hidden className="size-1.5 flex-none rounded-full bg-foreground/60" />
							<span className="sr-only">(in use)</span>
						</>
					)}
				</button>
			))}
		</div>
	);
}
