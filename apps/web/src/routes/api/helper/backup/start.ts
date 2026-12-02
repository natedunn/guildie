import { api } from "@convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { bearerToken, convex, errorResponse, json } from "@/lib/helper-api";

// POST /api/helper/backup/start (Bearer token): the Windows app is about to
// back up one WoW account's UI and addon settings (convex/backups.ts).
// Body: { computer, wowAccount, size, sha256, fileCount, characters, skipped }
// -> { unchanged: true } | { unchanged: false, id, uploadUrl }, 400 with { error }, or 401.
export const Route = createFileRoute("/api/helper/backup/start")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const token = bearerToken(request);
				if (!token) return json(401, { error: "Missing token" });
				try {
					const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
					if (!body) return json(400, { error: "Expected JSON" });
					const list = (value: unknown) =>
						Array.isArray(value) ? value.filter((s): s is string => typeof s === "string").slice(0, 200) : [];
					const result = await convex().action(api.backups.start, {
						token,
						computer: typeof body.computer === "string" ? body.computer.slice(0, 60) : undefined,
						wowAccount: String(body.wowAccount ?? ""),
						size: Number(body.size),
						sha256: String(body.sha256 ?? ""),
						fileCount: Number(body.fileCount),
						characters: list(body.characters),
						skipped: list(body.skipped).slice(0, 30),
					});
					return result ? json(200, result) : json(401, { error: "Unknown or revoked token" });
				} catch (error) {
					return errorResponse(error);
				}
			},
		},
	},
});
