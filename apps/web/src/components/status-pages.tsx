import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * A small hero inside the content pane, for pages that are a single message
 * (404, an error, no guild yet): a pill, a faded title, a line, and actions,
 * centered over a faint map and glow (stronger than the pane's own backdrop).
 */
export function PaneHero({
	pill,
	title,
	description,
	children,
}: {
	pill?: ReactNode;
	title: ReactNode;
	description?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<div className="relative isolate flex flex-col items-center px-2 pt-[max(2.5rem,10vh)] pb-12 text-center">
			<div
				aria-hidden
				className="map-backdrop pointer-events-none absolute inset-x-0 -top-6 -z-10 h-[34rem] [--map-opacity:0.1] [--map-size:min(1100px,140%)] [--map-y:0px]"
			/>
			<div
				aria-hidden
				className="glow pointer-events-none absolute top-6 left-1/2 -z-10 h-56 w-[min(30rem,90%)] -translate-x-1/2 opacity-30"
			/>
			{pill && <span className="pill">{pill}</span>}
			<h1 className="heading-display text-fade mt-4 text-3xl sm:text-4xl">{title}</h1>
			{description && <div className="mt-3 max-w-md text-sm text-muted-foreground">{description}</div>}
			{children}
		</div>
	);
}

export function PageLoading({ label = "Loading…" }: { label?: string } = {}) {
	return (
		<div
			role="status"
			aria-live="polite"
			className="flex min-h-[14rem] flex-col items-center justify-center gap-3 px-4 py-12 text-center"
		>
			<span
				aria-hidden
				className="size-5 rounded-full border-2 border-border-strong border-t-highlight/85 motion-safe:animate-spin"
			/>
			<p className="text-[0.8125rem] text-muted-foreground">{label}</p>
		</div>
	);
}

export function NotFoundPage() {
	return (
		<PaneHero pill="404" title="Nothing here" description="That page doesn't exist, or it moved.">
			<Button size="lg" className="mt-6" render={<Link to="/" />}>
				Back to Guildie
			</Button>
		</PaneHero>
	);
}

const CHUNK_RELOAD_KEY = "guildie:chunk-reload";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

/** True when a dynamic route chunk failed to fetch (usually right after a new deploy). */
function isChunkLoadError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return (
		(error instanceof Error && error.name === "ChunkLoadError") ||
		/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
			message,
		)
	);
}

/** Reload once after a stale-deploy chunk failure; returns true if a reload was triggered. */
export function reloadOnceForStaleChunk(): boolean {
	if (typeof window === "undefined") return false;
	try {
		const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? "0");
		if (Date.now() - last < CHUNK_RELOAD_COOLDOWN_MS) return false;
		sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
		window.location.reload();
		return true;
	} catch {
		return false;
	}
}

export function ErrorPage({ error }: ErrorComponentProps) {
	const staleChunk = isChunkLoadError(error);
	useEffect(() => {
		if (staleChunk) reloadOnceForStaleChunk();
	}, [staleChunk]);
	if (staleChunk) {
		return (
			<PaneHero
				pill="Updated"
				title="Guildie was updated"
				description="Reload to pick up the latest version and open this page."
			>
				<div className="mt-6 flex gap-2">
					<Button size="lg" onClick={() => window.location.reload()}>
						Reload
					</Button>
					<Button size="lg" variant="outline" render={<Link to="/" />}>
						Back to Guildie
					</Button>
				</div>
			</PaneHero>
		);
	}
	return (
		<PaneHero pill="Error" title="Something broke" description="Guildie hit a problem loading this page.">
			<p className="mt-4 max-w-md rounded-md border border-border bg-well px-3 py-2 text-left font-mono text-xs break-words text-muted-foreground">
				{error instanceof Error ? error.message : String(error)}
			</p>
			<div className="mt-6 flex gap-2">
				<Button size="lg" onClick={() => window.location.reload()}>
					Try again
				</Button>
				<Button size="lg" variant="outline" render={<Link to="/" />}>
					Back to Guildie
				</Button>
			</div>
		</PaneHero>
	);
}

/** When each page last retried by itself (RetryingErrorPage), so it never loops. */
const retriedAt = new Map<string, number>();

/**
 * For pages whose data can fail for a moment (a heavy query while the
 * connection or sign-in settles): retry once by itself, showing `loading`,
 * and only show the error if that fails too.
 */
export function RetryingErrorPage(props: ErrorComponentProps & { loading: ReactNode }) {
	const router = useRouter();
	const [gaveUp, setGaveUp] = useState(false);
	useEffect(() => {
		const key = router.state.location.pathname;
		const last = retriedAt.get(key) ?? 0;
		if (Date.now() - last < 15_000) {
			setGaveUp(true);
			return;
		}
		retriedAt.set(key, Date.now());
		const t = setTimeout(() => {
			props.reset();
			void router.invalidate();
		}, 400);
		return () => clearTimeout(t);
	}, [router, props.reset]);
	return gaveUp ? <ErrorPage {...props} /> : props.loading;
}
