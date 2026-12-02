import { api } from "@convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { bearerToken, convex, errorResponse, json } from "@/lib/helper-api";

// POST /api/helper/location: the Windows app says where the player is, for
// the guild map (convex/locations.ts). Body: { guid, zone?, subzone?, map?, x?, y? }
// (packages/sync api.ts Location). 200 { saved }.

const str = (value: unknown) => (typeof value === "string" ? value.slice(0, 64) : undefined);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

export const Route = createFileRoute("/api/helper/location")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const token = bearerToken(request);
				if (!token) return json(401, { error: "Missing token" });
				const text = await request.text();
				if (text.length > 2048) return json(413, { error: "Upload too large" });
				let body: Record<string, unknown>;
				try {
					body = JSON.parse(text);
				} catch {
					return json(400, { error: "Body must be JSON" });
				}
				if (typeof body?.guid !== "string") return json(400, { error: "Expected { guid, ... }" });
				const fields = {
					zone: str(body.zone),
					subzone: str(body.subzone),
					map: num(body.map),
					x: num(body.x),
					y: num(body.y),
				};
				try {
					const result = await convex().mutation(api.locations.report, {
						token,
						guid: body.guid.slice(0, 64),
						...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
					});
					return json(200, result);
				} catch (error) {
					return errorResponse(error);
				}
			},
		},
	},
});
