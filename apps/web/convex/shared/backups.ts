// UI backups' rules, shared by convex/backups.ts and its tests. No Convex
// imports. What's in a backup and how it's restored: packages/sync/src/backup.ts.

/** Largest backup accepted (gzipped). Settings and profiles are well under this. */
export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
/** Kept per WoW account per computer; older ones are deleted. */
export const KEEP_PER_COMPUTER = 3;
/** Kept per player, all accounts and computers together. */
export const KEEP_TOTAL = 15;
/** A newer backup from another computer is mentioned in game for this long. */
export const NOTICE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/** A WTF/Account folder name: what Battle.net puts there (e.g. "12345678#1", "WOWACCOUNT"). */
export const isWowAccountName = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9#_-]{1,64}$/.test(s);

/** A character folder inside an account folder: "<realm>/<name>". */
export const isCharacterFolder = (s: unknown): s is string =>
	typeof s === "string" && s.length <= 100 && /^[^/\\:*?"<>|.][^/\\:*?"<>|]*\/[^/\\:*?"<>|.][^/\\:*?"<>|]*$/.test(s);

export const isSha256 = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

type Row<Id> = { _id: Id; tokenId: string; wowAccount: string; createdAt: number; status: "pending" | "ready" };

/** Ready backups to delete: past KEEP_PER_COMPUTER for one account on one computer, or past KEEP_TOTAL. */
export function backupsToPrune<Id>(rows: Row<Id>[]): Id[] {
	const ready = rows.filter((r) => r.status === "ready").sort((a, b) => b.createdAt - a.createdAt);
	const perGroup = new Map<string, number>();
	const drop: Id[] = [];
	let kept = 0;
	for (const r of ready) {
		const group = `${r.tokenId}\n${r.wowAccount}`;
		const n = (perGroup.get(group) ?? 0) + 1;
		perGroup.set(group, n);
		if (n > KEEP_PER_COMPUTER || kept >= KEEP_TOTAL) drop.push(r._id);
		else kept++;
	}
	return drop;
}

/**
 * The newest backup worth a line in game for this computer: from another
 * computer, newer than this one last backed up or restored, and recent.
 */
export function backupNotice<B extends Row<unknown> & { computer: string }>(
	rows: B[],
	tokenId: string,
	seenAt: number | undefined,
	now: number,
): B | undefined {
	return rows
		.filter(
			(r) =>
				r.status === "ready" &&
				r.tokenId !== tokenId &&
				r.createdAt > (seenAt ?? 0) &&
				now - r.createdAt < NOTICE_WINDOW_MS,
		)
		.sort((a, b) => b.createdAt - a.createdAt)[0];
}

function whenAgo(ms: number) {
	const days = Math.floor(ms / (24 * 60 * 60 * 1000));
	if (days < 1) return "today";
	return days === 1 ? "yesterday" : `${days} days ago`;
}

/** The line the addon prints once (GuildieData.notifications) about a newer backup from another computer. */
export function backupNoticeText(backup: { computer: string; createdAt: number }, now: number) {
	return `Your UI and addon settings from ${backup.computer} were backed up ${whenAgo(now - backup.createdAt)}. To use them on this computer, close WoW and restore them in the Guildie app: Settings, App, Experimental: UI backups.`;
}
