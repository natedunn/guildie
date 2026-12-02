import { api } from "@convex/_generated/api";
import { unpackAddonRecipes } from "@convex/shared/recipeStatus";
import { createFileRoute } from "@tanstack/react-router";
import { bearerToken, convex, errorResponse, json } from "@/lib/helper-api";

// GET /api/helper/guild-data (Bearer token): what the addon's tooltips show,
// for the guilds the token's claimed characters are in.
// -> { version, generatedAt, guilds, mine, reagents: { [itemId]: { name, users: [{ name, profession, recipes }] } }, recipes, ... }
// `recipes.items`, `reagentUse`, `reagentUseMine`, `waylaid`, `waylaidMine` and `liveMine.waylaid` come out of Convex as pairs (objects there
// are capped at 1,024 fields); the app and addon get them keyed by item id.
export const Route = createFileRoute("/api/helper/guild-data")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const token = bearerToken(request);
				if (!token) return json(401, { error: "Missing token" });
				try {
					const data = await convex().action(api.helper.guildData, { token });
					return data
						? json(200, {
								...data,
								recipes: unpackAddonRecipes(data.recipes),
								reagentUse: Object.fromEntries(data.reagentUse),
								reagentUseMine: Object.fromEntries(data.reagentUseMine),
								waylaid: Object.fromEntries(data.waylaid),
								waylaidMine: Object.fromEntries(data.waylaidMine),
								liveMine: { ...data.liveMine, waylaid: Object.fromEntries(data.liveMine.waylaid) },
							})
						: json(401, { error: "Unknown or revoked token" });
				} catch (error) {
					return errorResponse(error);
				}
			},
		},
	},
});
