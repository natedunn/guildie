import { ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { ConvexReactClient } from "convex/react";
import { ErrorPage, NotFoundPage, PageLoading, reloadOnceForStaleChunk } from "@/components/status-pages";
import { routeTree } from "./routeTree.gen";

/**
 * After a new deploy replaces hashed route chunks on Cloudflare Workers, an
 * already-open browser tab or desktop window navigating to an unvisited page
 * can fail to load the old chunk. Reload once into the new build.
 */
function installChunkReloadHandler() {
	if (typeof window === "undefined") return;
	const win = window as Window & { __guildieChunkReloadInstalled?: boolean };
	if (win.__guildieChunkReloadInstalled) return;
	win.__guildieChunkReloadInstalled = true;
	window.addEventListener("vite:preloadError", (event) => {
		if (reloadOnceForStaleChunk()) event.preventDefault();
	});
}

export function getRouter() {
	const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;
	if (!convexUrl) throw new Error("Missing VITE_CONVEX_URL");

	// Created per router (i.e. per SSR request) so server-side auth never leaks
	// between requests.
	const convex = new ConvexReactClient(convexUrl, {
		unsavedChangesWarning: false,
		// Keep the token the page starts with (fresh from the server render or a
		// sign-in) until near its expiry, rather than refreshing it at once. That
		// refresh used to be in flight when /sign-in left for the claim hop, which
		// cut it off and could leave the next page signed out.
		initialAuthTokenReuse: true,
		// In the browser, hold queries until auth is settled. Otherwise the
		// cache the server rendered with (signed in) gets the socket's first,
		// signed-out answers before React hydrates ("only for members" instead
		// of the page: a hydration mismatch). Signed-out visitors are let
		// through by the auth provider (convex-auth-start/provider.tsx).
		expectAuth: typeof window !== "undefined",
	});
	const convexQueryClient = new ConvexQueryClient(convex);
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: {
				queryKeyHashFn: convexQueryClient.hashFn(),
				queryFn: convexQueryClient.queryFn(),
			},
		},
	});
	convexQueryClient.connect(queryClient);

	installChunkReloadHandler();

	const clientAuth: { read: (() => string | null) | null } = { read: null };
	const router = createRouter({
		routeTree,
		context: { convex, queryClient, convexQueryClient, token: null, clientAuth },
		defaultPreload: "intent",
		defaultPendingComponent: PageLoading,
		defaultPendingMs: 150,
		defaultPendingMinMs: 250,
		scrollRestoration: true,
		// Restore the content pane on desktop; the window also restores normally
		// when phone browsers use document scrolling.
		scrollToTopSelectors: ["#content"],
		defaultErrorComponent: ErrorPage,
		defaultNotFoundComponent: NotFoundPage,
	});
	setupRouterSsrQueryIntegration({ router, queryClient });
	return router;
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
