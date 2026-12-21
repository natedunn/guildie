import { api } from "@convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { bearerToken, convex, errorResponse, json } from "@/lib/helper-api";

// POST /api/helper/backup/download (Bearer token): restoring a UI backup.
// Body: { id } -> { url, sha256, size, wowAccount, characters } (url: a
// short-lived download link), 400, or 401.
export const Route = createFileRoute("/api/helper/backup/download")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const token = bearerToken(request);
				if (!token) return json(401, { error: "Missing token" });
				try {
					const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
					if (typeof body?.id !== "string") return json(400, { error: "Missing id" });
					const result = await convex().action(api.backups.download, { token, id: body.id.slice(0, 64) });
					return result ? json(200, result) : json(401, { error: "Unknown or revoked token" });
				} catch (error) {
					return errorResponse(error);
				}
			},
		},
	},
});
