import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { SettingsEmpty } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { ago } from "@/lib/format";

/** Settings → Windows app: computers signed in with the Guildie app. */
export function HelperTokens() {
	const tokens = useQuery(api.helper.listTokens);
	const revoke = useMutation(api.helper.revokeToken);
	if (!tokens) return null;
	if (tokens.length === 0) {
		return <SettingsEmpty>No computers connected yet. Sign in inside the Guildie app to connect one.</SettingsEmpty>;
	}
	return (
		<ul className="surface-card divide-y divide-border text-[0.8125rem]">
			{tokens.map((t) => (
				<li key={t._id} className="flex min-h-10 items-center justify-between gap-4 py-1.5 pr-1.5 pl-3.5">
					<span className="min-w-0 truncate font-medium">{t.label}</span>
					<span className="num flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
						{t.lastUsedAt ? `used ${ago(t.lastUsedAt)}` : `connected ${ago(t.createdAt)}`}
						<Button
							variant="ghost"
							size="xs"
							className="hover:text-destructive"
							onClick={() => revoke({ tokenId: t._id })}
						>
							Disconnect
						</Button>
					</span>
				</li>
			))}
		</ul>
	);
}
