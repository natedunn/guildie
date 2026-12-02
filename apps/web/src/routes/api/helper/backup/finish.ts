import { api } from "@convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { bearerToken, convex, errorResponse, json } from "@/lib/helper-api";

// POST /api/helper/backup/finish (Bearer token): the upload from /start is
// done; Guildie checks it's all there and lists it. Body: { id } -> { ok: true }, 400, or 401.
export const Route = createFileRoute("/api/helper/backup/finish")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const token = bearerToken(request);
				if (!token) return json(401, { error: "Missing token" });
				try {
					const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
					if (typeof body?.id !== "string") return json(400, { error: "Missing id" });
					const ok = await convex().action(api.backups.finish, { token, id: body.id.slice(0, 64) });
					return ok === null ? json(401, { error: "Unknown or revoked token" }) : json(200, { ok });
				} catch (error) {
					return errorResponse(error);
				}
			},
		},
	},
});
