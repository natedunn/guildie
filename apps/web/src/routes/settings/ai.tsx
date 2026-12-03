import { createFileRoute } from "@tanstack/react-router";
import { AiConnections } from "@/components/ai-connections";

// Settings → AI apps: MCP connector for Claude, ChatGPT and other AI apps.
export const Route = createFileRoute("/settings/ai")({
	head: () => ({ meta: [{ title: "AI apps · Settings · Guildie" }] }),
	component: AiSettings,
});

function AiSettings() {
	return <AiConnections />;
}
