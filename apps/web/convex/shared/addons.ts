// Who sees a player's addons, and a guild's addons summed up. Pure, so
// `node --test` runs it (convex/addons.test.ts); convex/addons.ts reads the rows.

export type AddonShare = "none" | "guild" | "public";

export const ADDON_SHARES: { value: AddonShare; label: string; note: string }[] = [
	{ value: "none", label: "No one", note: "Not kept on Guildie." },
	{ value: "guild", label: "Guild", note: "Members of your characters' guilds." },
	{ value: "public", label: "Public", note: "Anyone who can see your characters." },
];

/**
 * Whether a viewer sees a player's addons: the player always does; guildmates
 * (members of the guild of the character or page they're looking at) when
 * shared with the guild; anyone when public.
 */
export function canSeeAddons(share: AddonShare | undefined, viewer: { isOwner: boolean; isMember: boolean }) {
	if (viewer.isOwner) return true;
	if (share === "public") return true;
	return share === "guild" && viewer.isMember;
}

export type AddonEntry = { name: string; title?: string; version?: string; notes?: string; curseId?: number };

/** The addons one character had running on one computer, as last read there (playerAddonReads in schema.ts). */
export type AddonRead = {
	/** The computer: its upload token. None for the list kept before Guildie told computers apart. */
	computer?: string;
	/** The character ("region/slug"): addons can be off for some characters. */
	character?: string;
	capturedAt: number;
	list: AddonEntry[];
};

/** A read this much older than the player's newest one isn't counted. */
export const ADDON_READ_KEEP_MS = 30 * 24 * 60 * 60_000;
/** Reads kept per player (computers times characters); the oldest go first. */
export const MAX_ADDON_READS = 50;

/**
 * The reads that count: up to 30 days older than the player's own newest one.
 * Never compared to today, so nothing goes while they don't play; a computer
 * (or alt) stops counting once they've kept playing without it.
 */
export function countedReads<T extends { capturedAt: number }>(reads: T[]): T[] {
	const newest = Math.max(...reads.map((r) => r.capturedAt));
	return reads.filter((r) => newest - r.capturedAt <= ADDON_READ_KEEP_MS);
}

/** Every addon in the reads that count, each as the newest of them has it. */
export function combineReads(reads: AddonRead[]): AddonEntry[] {
	const byFolder = new Map<string, AddonEntry>();
	for (const read of countedReads(reads).sort((a, b) => b.capturedAt - a.capturedAt)) {
		for (const addon of read.list) {
			const folder = addon.name.toLowerCase();
			if (!byFolder.has(folder)) byFolder.set(folder, addon);
		}
	}
	return [...byFolder.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A player's reads with a new one in. It replaces that character's on that
 * computer, and nothing else's. An addon this character no longer has there
 * was most likely uninstalled, so it also goes from the computer's other
 * characters (one that still runs it brings it back on its next read).
 * Returns `reads` itself when the new one is no newer than what's there.
 */
export function addRead<T extends AddonRead>(reads: T[], incoming: AddonRead): (T | AddonRead)[] {
	const same = (r: AddonRead) => r.computer === incoming.computer && r.character === incoming.character;
	const before = reads.filter(same).sort((a, b) => b.capturedAt - a.capturedAt)[0];
	if (before && before.capturedAt >= incoming.capturedAt) return reads;
	const has = new Set(incoming.list.map((a) => a.name.toLowerCase()));
	const gone = new Set((before?.list ?? []).map((a) => a.name.toLowerCase()).filter((name) => !has.has(name)));
	const kept: (T | AddonRead)[] = [];
	for (const r of reads) {
		if (same(r)) continue;
		// From before computers were told apart: any newer read takes its place.
		if (!r.computer && r.capturedAt <= incoming.capturedAt) continue;
		if (r.computer === incoming.computer && r.capturedAt <= incoming.capturedAt) {
			const list = r.list.filter((a) => !gone.has(a.name.toLowerCase()));
			kept.push(list.length === r.list.length ? r : { ...r, list });
		} else kept.push(r);
	}
	return [...kept, incoming].sort((a, b) => b.capturedAt - a.capturedAt).slice(0, MAX_ADDON_READS);
}

/** "Guildie app on DESKTOP-1" → "DESKTOP-1". */
export const computerName = (label: string | undefined) =>
	label?.replace(/^Guildie app on /, "").trim() || "Another computer";

/** Labels without the computer's name ("Desktop app 0.4.6"), from the app connecting through its own window. */
const UNNAMED = /^Desktop app\b/;

/**
 * Whether a new token is an old one's computer signed in again. `old` is null
 * once its token is gone (signed out). One that was used since the new token
 * was made is another computer with the same name; so may be any that's still
 * signed in, when the label doesn't name the computer.
 */
export function sameComputer(
	token: { label: string; createdAt: number },
	oldLabel: string | undefined,
	old: { createdAt: number; lastUsedAt?: number } | null,
) {
	if (!oldLabel) return false;
	if (UNNAMED.test(token.label)) return !old && UNNAMED.test(oldLabel);
	return oldLabel === token.label && (!old || (old.lastUsedAt ?? old.createdAt) < token.createdAt);
}

/** What we keep of a CurseForge project (addonCatalog in schema.ts). */
export type CatalogInfo = { name?: string; summary?: string; logo?: string; url?: string; categories?: string[] };

/** The fields of CurseForge's mod object we read. */
export type CurseMod = {
	id: number;
	gameId?: number;
	name?: string;
	summary?: string;
	links?: { websiteUrl?: string };
	logo?: { thumbnailUrl?: string; url?: string };
	categories?: { name?: string }[];
};

const WOW_GAME_ID = 1;
const clip = (text: string | undefined, max: number) => text?.trim().slice(0, max) || undefined;
const httpsUnder = (url: string | undefined, host: RegExp) => {
	try {
		const u = new URL(url ?? "");
		return u.protocol === "https:" && host.test(u.hostname) ? u.toString() : undefined;
	} catch {
		return undefined;
	}
};

/**
 * A catalog row from a CurseForge mod: only WoW projects, links only to
 * curseforge.com and logos only from its CDN.
 */
export function catalogEntry(mod: CurseMod): CatalogInfo & { curseId: number; missing?: boolean } {
	if (mod.gameId !== undefined && mod.gameId !== WOW_GAME_ID) return { curseId: mod.id, missing: true };
	const categories = [
		...new Set((mod.categories ?? []).map((c) => clip(c.name, 40)).filter((c): c is string => !!c)),
	].slice(0, 6);
	return {
		curseId: mod.id,
		name: clip(mod.name, 100),
		summary: clip(mod.summary, 300),
		logo: httpsUnder(mod.logo?.thumbnailUrl ?? mod.logo?.url, /(^|\.)forgecdn\.net$/),
		url: httpsUnder(mod.links?.websiteUrl, /(^|\.)curseforge\.com$/),
		...(categories.length ? { categories } : {}),
	};
}

/** A CurseForge project as its popular list gives it: the folders its latest files install. */
export type CurseModFiles = CurseMod & {
	slug?: string;
	downloadCount?: number;
	latestFiles?: { modules?: { name?: string }[] }[];
};

const loose = (text: string | undefined) => (text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Folder (lowercase) → CurseForge project, from the folders each project's
 * latest files install. A folder several projects ship (forks, bundled
 * libraries) goes to the project named like it, else the most downloaded.
 */
export function folderProjects(mods: CurseModFiles[]) {
	const best = new Map<string, { id: number; named: boolean; downloads: number }>();
	for (const mod of mods) {
		if (mod.gameId !== undefined && mod.gameId !== WOW_GAME_ID) continue;
		const folders = new Set(
			(mod.latestFiles ?? []).flatMap((f) => (f.modules ?? []).map((m) => m.name?.trim() ?? "")).filter(Boolean),
		);
		for (const name of folders) {
			if (name.length > 64) continue;
			const folder = name.toLowerCase();
			const named = loose(name) === loose(mod.name) || loose(name) === loose(mod.slug);
			const downloads = mod.downloadCount ?? 0;
			const current = best.get(folder);
			if (!current || (named && !current.named) || (named === current.named && downloads > current.downloads)) {
				best.set(folder, { id: mod.id, named, downloads });
			}
		}
	}
	return new Map([...best].map(([folder, { id }]) => [folder, id]));
}

/** A CurseForge name without its "(Bags)"-style tail. */
const shortName = (name: string | undefined) => name?.replace(/\s*\([^)]*\)\s*$/, "") || undefined;

/** Notes cut short in game (at 120 characters) end at a word, with an ellipsis. */
export function tidyNotes(notes: string | undefined) {
	if (!notes || notes.length < 120) return notes;
	const cut = notes.slice(0, notes.lastIndexOf(" ") > 60 ? notes.lastIndexOf(" ") : notes.length);
	return `${cut.replace(/[\s,;:(–-]+$/, "")}…`;
}

/** One person running an addon: their index in `people` and the version they have. */
export type AddonUser = { person: number; version?: string };

export type AddonRow = {
	/** Stable key: the CurseForge project, else the folder name. */
	key: string;
	/** Display name: the .toc title (CurseForge's names run long), else CurseForge's, else the folder. */
	title: string;
	/** The folders it's made of (several for addons with modules). */
	folders: string[];
	summary?: string;
	logo?: string;
	/** Its page: CurseForge's, or a path on this site for Guildie itself. */
	url?: string;
	/** Who the link goes to, for its label. */
	site?: "CurseForge" | "Guildie";
	categories: string[];
	users: AddonUser[];
};

/** Addons that aren't on CurseForge but we know: Guildie itself. Folder (lowercase) → info. */
export const BUILT_IN_ADDONS: Record<string, CatalogInfo> = {
	guildie: {
		name: "Guildie",
		summary: "Shares your character with your guild on Guildie and adds guild suggestions to item tooltips.",
		logo: "/icons/icon-192.png",
		url: "/settings/addon",
		categories: ["Guild"],
	},
};

/**
 * Every addon the given people run, most used first. Folders of one
 * CurseForge project (DBM-Core, DBM-Raids-…) are one addon, named by
 * the .toc and described by the catalog when it has the project. Each
 * person counts once, with the version of the addon's main folder (the one
 * with the shortest name). `people` keep their order.
 */
export function summarizeAddons(
	people: { list: AddonEntry[] }[],
	catalog: Map<number, CatalogInfo> = new Map(),
	/** Folder (lowercase) → project for folders whose .toc has no ID (addonFolders). */
	folders: Map<string, number> = new Map(),
) {
	type Group = { key: string; curseId?: number; entries: Map<string, AddonEntry>; byPerson: Map<number, AddonEntry[]> };
	// A folder's project from anyone who sent it (older addons don't).
	const projectOf = new Map<string, number>();
	for (const person of people) {
		for (const a of person.list) if (a.curseId) projectOf.set(a.name.toLowerCase(), a.curseId);
	}
	const groups = new Map<string, Group>();
	people.forEach((person, i) => {
		for (const sent of person.list) {
			const folder = sent.name.toLowerCase();
			const curseId = sent.curseId ?? projectOf.get(folder) ?? folders.get(folder);
			const addon = curseId ? { ...sent, curseId } : sent;
			const key = curseId ? `curse:${curseId}` : `name:${folder}`;
			let group = groups.get(key);
			if (!group) {
				group = { key, curseId: addon.curseId, entries: new Map(), byPerson: new Map() };
				groups.set(key, group);
			}
			const known = group.entries.get(folder);
			group.entries.set(folder, {
				...known,
				...addon,
				title: known?.title ?? addon.title,
				notes: known?.notes ?? addon.notes,
			});
			group.byPerson.set(i, [...(group.byPerson.get(i) ?? []), addon]);
		}
	});
	const rows: AddonRow[] = [];
	for (const group of groups.values()) {
		const entries = [...group.entries.values()].sort(
			(a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name),
		);
		const main = entries[0];
		const builtIn = group.curseId ? undefined : BUILT_IN_ADDONS[main.name.toLowerCase()];
		const info = group.curseId ? catalog.get(group.curseId) : builtIn;
		const users = [...group.byPerson.entries()]
			.map(([person, theirs]) => {
				const mine = theirs.find((e) => e.name.toLowerCase() === main.name.toLowerCase()) ?? theirs[0];
				return { person, ...(mine.version ? { version: mine.version } : {}) };
			})
			.sort((a, b) => a.person - b.person);
		rows.push({
			key: group.key,
			title: main.title ?? shortName(info?.name) ?? main.name,
			folders: entries.map((e) => e.name),
			summary: info?.summary ?? tidyNotes(entries.find((e) => e.notes)?.notes),
			logo: info?.logo,
			url: info?.url,
			...(info?.url ? { site: builtIn ? ("Guildie" as const) : ("CurseForge" as const) } : {}),
			categories: info?.categories ?? [],
			users,
		});
	}
	return rows.sort((a, b) => b.users.length - a.users.length || a.title.localeCompare(b.title));
}
