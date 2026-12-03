import { DUNGEON_BY_KEY } from "@convex/shared/dungeons";
import { useRouterState } from "@tanstack/react-router";
import { usePageTitle } from "@/lib/page-title";

// Where you are, for the title bar: "MeowPewPew › Crafting",
// "MeowPewPew › Brisket › Professions". Built from the matched routes and
// their loaders, so it's there from the first paint.

type GuildRef = { name: string; region: string; slug: string };

export type Crumb = {
	label: string;
	link?:
		| {
				to: "/g/$region/$slug" | "/c/$region/$slug" | "/g/$region/$slug/dungeons";
				params: { region: string; slug: string };
		  }
		| { to: "/settings" | "/settings/app"; params?: undefined };
};

type Match = { routeId: string; params: Record<string, string>; loaderData?: unknown };

const TAB_LABELS: Record<string, string> = {
	"/settings/privacy": "Privacy",
	"/settings/guilds": "Guilds",
	"/settings/data": "Data & account",
	"/settings/addon": "Addon",
	"/settings/app": "Windows app",
	"/settings/ai": "AI apps",
	"/settings/experimental": "Experimental",
	"/g/$region/$slug/feed": "Feed",
	"/g/$region/$slug/map": "Map",
	"/g/$region/$slug/crafting": "Crafting",
	"/g/$region/$slug/gear": "Gear",
	"/g/$region/$slug/addons": "Addons",
	"/g/$region/$slug/requests": "Requests",
	"/g/$region/$slug/dungeons/": "Dungeons",
	"/c/$region/$slug/talents": "Talents",
	"/c/$region/$slug/professions": "Professions",
	"/c/$region/$slug/addons": "Addons",
	"/c/$region/$slug/preferences": "Preferences",
};

function crumbsOf(matches: Match[]): Crumb[] | null {
	const crumbs: Crumb[] = [];
	for (const m of matches) {
		const data = m.loaderData as { name?: string; guild?: GuildRef } | undefined;
		if (m.routeId === "/g/$region/$slug" && data?.name) {
			crumbs.push({
				label: data.name,
				link: { to: "/g/$region/$slug", params: { region: m.params.region, slug: m.params.slug } },
			});
		} else if (m.routeId === "/c/$region/$slug" && data?.name) {
			if (data.guild) {
				crumbs.push({
					label: data.guild.name,
					link: { to: "/g/$region/$slug", params: { region: data.guild.region, slug: data.guild.slug } },
				});
			}
			crumbs.push({
				label: data.name,
				link: { to: "/c/$region/$slug", params: { region: m.params.region, slug: m.params.slug } },
			});
		} else if (m.routeId === "/g/$region/$slug/dungeons/$dungeon") {
			crumbs.push({
				label: "Dungeons",
				link: { to: "/g/$region/$slug/dungeons", params: { region: m.params.region, slug: m.params.slug } },
			});
			crumbs.push({ label: DUNGEON_BY_KEY.get(m.params.dungeon)?.name ?? "Dungeon" });
		} else if (m.routeId === "/settings") {
			crumbs.push({ label: "Settings", link: { to: "/settings" } });
		} else if (m.routeId === "/settings/app_/changelog") {
			crumbs.push({ label: "App", link: { to: "/settings/app" } }, { label: "Releases" });
		} else if (TAB_LABELS[m.routeId]) {
			crumbs.push({ label: TAB_LABELS[m.routeId] });
		}
	}
	return crumbs.length ? crumbs : null;
}

export function useBreadcrumbs(): Crumb[] {
	const title = usePageTitle();
	const crumbs = useRouterState({ select: (s) => crumbsOf(s.matches as unknown as Match[]) });
	return crumbs ?? [{ label: title }];
}

/** The guild being looked at (a guild page, or a character's guild), if any. */
export function useCurrentGuild(): GuildRef | null {
	return useRouterState({
		select: (s) => {
			for (const m of s.matches as unknown as Match[]) {
				const data = m.loaderData as { name?: string; guild?: GuildRef } | undefined;
				if (m.routeId === "/g/$region/$slug" && data?.name)
					return { name: data.name, region: m.params.region, slug: m.params.slug };
				if (m.routeId === "/c/$region/$slug" && data?.guild) return data.guild;
			}
			return null;
		},
		structuralSharing: true,
	});
}
