import { useQuery } from "@tanstack/react-query";
import { type DesktopPlatform, pickDownloads, type ReleaseWithAssets } from "./platform";

// The app's release notes: each GitHub release's notes, which the release
// workflow takes from CHANGELOG.md. Read from GitHub's public API (no token;
// cached an hour), so notes written after a release still show up.

export type ReleaseNote = {
	/** Where the change lives: "Guildie", "App", "Addon" (CHANGELOG.md's "**Guildie, App:**" prefix; older notes say "Web"). */
	pillars: string[];
	text: string;
};

export type ReleaseNotes = {
	version: string;
	date: string;
	sections: { title: string; items: ReleaseNote[] }[];
};

/** "**Guildie, App:** Text" into its pillars and text (older notes have none). */
export function parseNote(line: string): ReleaseNote {
	const m = /^\*\*([A-Za-z]+(?:, [A-Za-z]+)*):\*\*\s*(.*)$/.exec(line);
	return m ? { pillars: m[1].split(", "), text: m[2] } : { pillars: [], text: line };
}

/** "### New\n- a\n- b" into sections; anything else is ignored. */
export function parseNotes(body: string): ReleaseNotes["sections"] {
	const sections: ReleaseNotes["sections"] = [];
	for (const line of body.split(/\r?\n/)) {
		const heading = /^###\s+(.+)$/.exec(line);
		if (heading) sections.push({ title: heading[1].trim(), items: [] });
		const item = /^[-*]\s+(.+)$/.exec(line);
		if (item) {
			if (!sections.length) sections.push({ title: "Changes", items: [] });
			sections[sections.length - 1].items.push(parseNote(item[1].trim()));
		}
	}
	return sections;
}

type GithubRelease = ReleaseWithAssets & {
	published_at: string;
	body: string | null;
};

const releasesUrl = (perPage: number, page: number) =>
	`https://api.github.com/repos/natedunn/guildie/releases?per_page=${perPage}&page=${page}`;

/** One page of release notes, newest first; `more`: there's an older page. */
export function useReleaseNotes(page = 1, perPage = 10) {
	return useQuery({
		queryKey: ["release-notes", page, perPage],
		staleTime: 60 * 60_000,
		queryFn: async (): Promise<{ releases: ReleaseNotes[]; more: boolean }> => {
			const res = await fetch(releasesUrl(perPage, page), { headers: { Accept: "application/vnd.github+json" } });
			if (!res.ok) throw new Error(`GitHub ${res.status}`);
			const releases = (await res.json()) as GithubRelease[];
			return {
				releases: releases
					.filter((r) => !r.draft && !r.prerelease && r.tag_name.startsWith("desktop-v"))
					.map((r) => ({
						version: r.tag_name.replace(/^desktop-v/, ""),
						date: r.published_at,
						sections: parseNotes(r.body ?? ""),
					})),
				more: /rel="next"/.test(res.headers.get("Link") ?? ""),
			};
		},
	});
}

/**
 * A system's download: its link, "none" when no recent release has one, or
 * undefined while that isn't known (still asking GitHub, or it didn't answer).
 */
export type DownloadLink = { href: string } | "none" | undefined;

/** The newest download for each system, from the last few releases. */
export function useDownloads(): { links: Record<DesktopPlatform, DownloadLink>; failed: boolean } {
	const { data, isError } = useQuery({
		queryKey: ["app-downloads"],
		staleTime: 10 * 60_000,
		queryFn: async () => {
			const res = await fetch(releasesUrl(10, 1), { headers: { Accept: "application/vnd.github+json" } });
			if (!res.ok) throw new Error(`GitHub ${res.status}`);
			return pickDownloads((await res.json()) as ReleaseWithAssets[]);
		},
	});
	const link = (os: DesktopPlatform): DownloadLink => {
		const href = data?.[os];
		return href ? { href } : data ? "none" : undefined;
	};
	return { links: { win: link("win"), mac: link("mac"), linux: link("linux") }, failed: isError };
}

const SEEN_KEY = "guildie:whats-new-seen";

/** The app version whose notes the player has seen (per computer). */
export function seenVersion(): string | null {
	try {
		return localStorage.getItem(SEEN_KEY);
	} catch {
		return null;
	}
}

export function markSeen(version: string) {
	try {
		localStorage.setItem(SEEN_KEY, version);
	} catch {}
	window.dispatchEvent(new Event("guildie:whats-new-seen"));
}
