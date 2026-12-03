import { api } from "@convex/_generated/api";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { SettingsEmpty, SettingsGroup, SettingsSection } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { ago } from "@/lib/format";

/** The MCP server's address; AI apps add it as a connector (docs/mcp.md). */
export const MCP_URL = "https://mcp.guildie.club/connect";

/**
 * Settings → AI apps: connect Claude, ChatGPT or another AI app via MCP,
 * and manage connected apps.
 */
export function AiConnections() {
	const connections = useQuery(api.mcp.connections);
	const disconnect = useMutation(api.mcp.disconnect);
	const [copied, setCopied] = useState(false);

	return (
		<div>
			<SettingsSection
				id="ai-apps"
				title="AI apps"
				badge="Experimental"
				description="Connect Claude, ChatGPT, or another MCP client to read your guild, inventory, and quests. Optional permissions let it update preferences or manage requests."
			>
				<SettingsGroup>
					<div className="px-3.5 py-3">
						<div className="text-xs font-medium text-muted-foreground">Connector URL</div>
						<div className="mt-1.5 flex items-center gap-2">
							<code className="num flex h-8 min-w-0 flex-1 items-center truncate rounded-md border border-border bg-well px-3 text-[0.8125rem] select-all pointer-coarse:h-10">
								{MCP_URL}
							</code>
							<Button
								variant="outline"
								onClick={async () => {
									await navigator.clipboard?.writeText(MCP_URL).catch(() => {});
									setCopied(true);
									setTimeout(() => setCopied(false), 1500);
								}}
							>
								{copied ? "Copied" : "Copy"}
							</Button>
						</div>
					</div>

					<details className="group">
						<summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
							<span>How to connect Claude or ChatGPT</span>
							<HugeiconsIcon
								icon={ArrowDown01Icon}
								size={14}
								strokeWidth={1.75}
								className="flex-none transition-transform group-open:rotate-180"
							/>
						</summary>
						<ul className="space-y-2 border-t border-border/70 px-3.5 py-3 text-muted-foreground">
							<li>
								<span className="font-medium text-foreground">Claude:</span> open{" "}
								<span className="text-foreground/90">claude.ai/plugins</span> → Add → Add custom connector, paste the
								URL above, then enable Guildie from the chat's + → Connectors menu.
							</li>
							<li>
								<span className="font-medium text-foreground">ChatGPT:</span> open{" "}
								<span className="text-foreground/90">chatgpt.com/plugins</span> → Add → Add custom MCP server, paste the
								URL, choose OAuth, then mention <span className="text-foreground/90">@Guildie</span> in a chat.
							</li>
							<li>
								Leave write and guild-action permissions off for read-only access. Availability depends on your AI app's
								plan and workspace settings.
							</li>
						</ul>
					</details>
				</SettingsGroup>
			</SettingsSection>

			<SettingsSection title="Connected apps">
				{connections && connections.length === 0 && (
					<SettingsEmpty>No AI apps connected yet. Add the connector URL above in Claude or ChatGPT.</SettingsEmpty>
				)}
				{connections && connections.length > 0 && (
					<ul className="surface-card divide-y divide-border text-[0.8125rem]">
						{connections.map((c) => (
							<li key={c._id} className="flex min-h-10 items-center justify-between gap-4 py-1.5 pr-1.5 pl-3.5">
								<span className="min-w-0 truncate">
									<span className="font-medium text-foreground">{c.client}</span>
									{c.redirectHost && <span className="text-muted-foreground"> · {c.redirectHost}</span>}
									<span className="text-muted-foreground">
										{" "}
										·{" "}
										{[c.canWrite ? "edits characters" : "", c.canAct ? "acts in guilds" : ""]
											.filter(Boolean)
											.join(", ") || "read only"}
									</span>
								</span>
								<span className="num flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
									{c.lastUsedAt ? `used ${ago(c.lastUsedAt)}` : `connected ${ago(c.createdAt)}`}
									<Button
										variant="ghost"
										size="xs"
										className="hover:text-destructive"
										onClick={() => disconnect({ connectionId: c._id })}
									>
										Disconnect
									</Button>
								</span>
							</li>
						))}
					</ul>
				)}
			</SettingsSection>
		</div>
	);
}
