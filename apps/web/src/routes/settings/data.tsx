import { api } from "@convex/_generated/api";
import { useAuthActions } from "@convex-dev/auth/react";
import { convexQuery } from "@convex-dev/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { AccountData } from "@/components/account-data";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { desktop } from "@/lib/desktop";

// Settings → Data & account: your signed-in identity, JSON export, account deletion, sign out.
export const Route = createFileRoute("/settings/data")({
	head: () => ({ meta: [{ title: "Data & account · Settings · Guildie" }] }),
	component: DataSettings,
});

function DataSettings() {
	const { data: viewer } = useSuspenseQuery(convexQuery(api.users.viewer, {}));
	const { signOut } = useAuthActions();
	const router = useRouter();
	const navigate = useNavigate();
	if (!viewer) return null;

	return (
		<div>
			<SettingsSection title="Account">
				<SettingsGroup>
					<SettingsRow
						title={viewer.battletag ?? viewer.name ?? "Signed in"}
						description={
							viewer.battletag
								? "Signed in with Battle.net. Guildie never stores your Battle.net tokens."
								: "Local guest session."
						}
						control={
							<Button
								variant="outline"
								onClick={async () => {
									await signOut();
									await desktop()
										?.signOut()
										.catch(() => {});
									await router.invalidate();
									await navigate({ to: "/" });
								}}
							>
								Sign out
							</Button>
						}
					/>
				</SettingsGroup>
			</SettingsSection>

			<AccountData />

			<p className="mt-8 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
				<Link to="/data" className="hover:text-foreground">
					Where the data comes from
				</Link>
				<a
					href="https://github.com/natedunn/guildie"
					target="_blank"
					rel="noreferrer"
					className="hover:text-foreground"
				>
					Source on GitHub
				</a>
			</p>
		</div>
	);
}
