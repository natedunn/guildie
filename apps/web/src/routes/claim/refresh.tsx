import { api } from "@convex/_generated/api";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useRef, useState } from "react";
import { OnboardingCard, stepsOf } from "@/components/onboarding";
import { Button } from "@/components/ui/button";
import { startClaim } from "@/lib/claim";

// "Refresh my characters" from the Windows app (bridge refreshCharacters):
// the app opens this page in the player's browser, because the Battle.net
// hop can't run in the app's window. Signed in: straight to Battle.net and
// back to Settings. Signed out: sign-in, which re-reads the characters anyway.
// The claim lands on the account, so the app's window updates by itself.

export const Route = createFileRoute("/claim/refresh")({
	beforeLoad: ({ context }) => {
		if (!context.token) throw redirect({ to: "/sign-in", search: { next: "/settings" } });
	},
	head: () => ({ meta: [{ title: "Refreshing your characters · Guildie" }] }),
	staticData: { shell: "onboarding" },
	component: RefreshCharacters,
});

function RefreshCharacters() {
	const start = useMutation(api.claims.start);
	const started = useRef(false);
	const [error, setError] = useState<string | null>(null);
	const go = () => {
		setError(null);
		startClaim(start, "/settings").catch((err) =>
			setError(err instanceof ConvexError ? String(err.data) : "Couldn't reach Battle.net. Try again."),
		);
	};
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		go();
	});
	return (
		<OnboardingCard
			title="Refreshing your characters"
			description="Reading your character list from Battle.net. When it's done, go back to the Guildie app: your characters update there by themselves."
			steps={stepsOf("web", 1, { error: !!error, details: { 0: "Signed in" } })}
		>
			{error && (
				<>
					<p className="mb-4 text-[0.8125rem] text-destructive">{error}</p>
					<Button size="lg" className="w-full" onClick={go}>
						Try again
					</Button>
				</>
			)}
		</OnboardingCard>
	);
}
