// The Guildie endpoints the helper and the desktop app use
// (apps/web/src/routes/api/helper).

export type Me = { battletag: string | null; characters: string[] };
/** `rejected`: characters the site refused as malformed (names; the site logs why). */
export type UploadResult = { accepted?: string[]; unmatched?: string[]; rejected?: string[]; error?: string };
/** `upgrades`: gear-upgrade suggestions (addon 0.5.0); written to GuildieData.lua as is. */
export type GuildData = {
	generatedAt: number;
	guilds: string[];
	reagents: Record<string, unknown>;
	upgrades?: { members?: unknown[] };
	/** Your own characters as Guildie shows them, for the addon's "not on Guildie yet" check (addon 0.6.0). */
	characters?: Record<string, unknown>;
	/** Recipe items and guild crafters, for "who can learn this" (addon 0.14.0). */
	recipes?: { items?: Record<string, unknown>; crafters?: unknown[] };
	/** What the app itself tells the addon, not from the site (SyncEngine.setLiveSquareMissing). */
	app?: { liveSquare?: "missing" };
};
/**
 * Where the player is, for the guild map: from the addon's live record
 * (LivePixels.lua liveState). `map`, `x`, `y`: the position on a world map
 * (convex/shared/worldMap.ts WORLD_MAPS); left out in dungeons.
 */
export type Location = { guid: string; zone?: string; subzone?: string; map?: number; x?: number; y?: number };

const text = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 64) : undefined);
const unit = (value: unknown) =>
	typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;

/** Only the fields the map needs from a live record (health, XP and the rest stay here); null without a GUID. */
export function toLocation(live: Record<string, unknown>): Location | null {
	if (typeof live.guid !== "string" || !/^Player-\d+-[0-9A-Fa-f]+$/.test(live.guid)) return null;
	const location: Location = { guid: live.guid };
	const zone = text(live.zone);
	const subzone = text(live.subzone);
	if (zone) location.zone = zone;
	if (subzone) location.subzone = subzone;
	const x = unit(live.wx);
	const y = unit(live.wy);
	if (Number.isSafeInteger(live.worldMap) && x !== undefined && y !== undefined) {
		location.map = live.worldMap as number;
		location.x = x;
		location.y = y;
	}
	return location;
}

export type Pairing = { code: string; pollSecret: string; expiresInSeconds: number; connectUrl: string };
export type PairingResult =
	| { status: "pending" | "expired" }
	| { status: "approved"; token: string /** When pairing asked for a session. */; sessionCode?: string };

/** What the client calls to reach the site: the global fetch by default. The
 * helper passes one that accepts *.localhost's self-signed certificate (Bun's
 * `tls` option); the desktop app passes Electron's `net.fetch`. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** What a token looks like (`gld_` and then URL-safe characters). */
export const isTokenShaped = (token: unknown): token is string =>
	typeof token === "string" && /^gld_[A-Za-z0-9_-]{16,200}$/.test(token);

export class Api {
	readonly base: string;
	token: string | undefined;
	private readonly fetchImpl: Fetch;

	constructor(base: string, token?: string, fetchImpl: Fetch = (url, init) => fetch(url, init)) {
		this.base = base;
		this.token = token;
		this.fetchImpl = fetchImpl;
	}

	private fetch(path: string, init: RequestInit = {}) {
		return this.fetchImpl(new URL(path, this.base).toString(), {
			...init,
			headers: {
				...(init.headers as Record<string, string> | undefined),
				"Content-Type": "application/json",
				...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
			},
		});
	}

	/** null when the token is unknown or revoked; throws when the site can't be reached. */
	async me(): Promise<Me | null> {
		const res = await this.fetch("/api/helper/me");
		if (res.status === 401) return null;
		if (!res.ok) throw new Error(`Guildie answered ${res.status}`);
		return (await res.json()) as Me;
	}

	/** `session`: also get a one-time code to sign an app window in (the desktop app). */
	async startPairing(label: string, session = false): Promise<Pairing> {
		const res = await this.fetch("/api/helper/pair", { method: "POST", body: JSON.stringify({ label, session }) });
		if (!res.ok) throw new Error(`Guildie answered ${res.status}`);
		return (await res.json()) as Pairing;
	}

	async pollPairing(code: string, pollSecret: string): Promise<PairingResult> {
		const res = await this.fetch("/api/helper/pair/poll", {
			method: "POST",
			body: JSON.stringify({ code, pollSecret }),
		});
		if (!res.ok) throw new Error(`Guildie answered ${res.status}`);
		return (await res.json()) as PairingResult;
	}

	async upload(payload: string): Promise<{ ok: boolean; status: number; body: UploadResult }> {
		const res = await this.fetch("/api/helper/snapshot", { method: "POST", body: payload });
		return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as UploadResult };
	}

	/** The guild data the addon's tooltips use; null when the token is unknown or revoked. */
	async guildData(): Promise<GuildData | null> {
		const res = await this.fetch("/api/helper/guild-data");
		if (res.status === 401) return null;
		if (!res.ok) throw new Error(`Guildie answered ${res.status}`);
		return (await res.json()) as GuildData;
	}

	/**
	 * Notifications to show as system notifications, each handed out once
	 * (`link`: a path on the site). null when the token is unknown or revoked;
	 * an empty list from a site without notifications. `optIn`: the opt-in
	 * kinds to include ("itemsMailed"); a site that doesn't know one ignores it.
	 * `live`: the live sync state ("receiving", "off", ...), which the site
	 * keeps per device to say why someone isn't on the guild map.
	 */
	async notifications(
		optIn: string[] = [],
		live?: string,
	): Promise<{ id: string; text: string; link: string }[] | null> {
		const res = await this.fetch("/api/helper/notifications", {
			method: "POST",
			body: JSON.stringify({ optIn, live }),
		});
		if (res.status === 401) return null;
		if (res.status === 404) return [];
		if (!res.ok) throw new Error(`Guildie answered ${res.status}`);
		const body = (await res.json()) as { notifications?: unknown };
		if (!Array.isArray(body.notifications)) return [];
		return body.notifications.flatMap((n) => {
			const { id, text, link } = (n ?? {}) as Record<string, unknown>;
			// Only plain site paths: a notification never opens anywhere else.
			return typeof id === "string" && typeof text === "string" && typeof link === "string" && /^\/[^/\\]/.test(link)
				? [{ id, text: text.slice(0, 200), link }]
				: [];
		});
	}

	/** Where the player is, for the guild map. A site without the map (404) ignores it. */
	async location(location: Location) {
		const res = await this.fetch("/api/helper/location", { method: "POST", body: JSON.stringify(location) });
		if (!res.ok && res.status !== 404) throw new Error(`Guildie answered ${res.status}`);
	}

	/**
	 * UI backups (backup.ts): tell the site what's about to be uploaded. null
	 * when the token is unknown; `unchanged` when the newest backup is the same.
	 */
	async backupStart(info: {
		computer: string;
		wowAccount: string;
		size: number;
		sha256: string;
		fileCount: number;
		characters: string[];
		skipped: string[];
	}): Promise<null | { unchanged: true } | { unchanged: false; id: string; uploadUrl: string }> {
		const res = await this.fetch("/api/helper/backup/start", { method: "POST", body: JSON.stringify(info) });
		return await this.backupAnswer(res);
	}

	/** The upload is done: the site checks it and lists it. */
	async backupFinish(id: string): Promise<null | { ok: boolean }> {
		const res = await this.fetch("/api/helper/backup/finish", { method: "POST", body: JSON.stringify({ id }) });
		return await this.backupAnswer(res);
	}

	/** Where to download a backup from, and its checksum. */
	async backupDownload(
		id: string,
	): Promise<null | { url: string; sha256: string; size: number; wowAccount: string; characters: string[] }> {
		const res = await this.fetch("/api/helper/backup/download", { method: "POST", body: JSON.stringify({ id }) });
		return await this.backupAnswer(res);
	}

	private async backupAnswer<T>(res: Response): Promise<T | null> {
		if (res.status === 401) return null;
		const body = (await res.json().catch(() => ({}))) as T & { error?: string };
		if (res.status === 404) throw new Error("This Guildie doesn't have backups yet.");
		if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : `Guildie answered ${res.status}`);
		return body;
	}

	/** PUT a file to a signed storage URL (no Guildie token goes with it). */
	async putSigned(url: string, body: Uint8Array<ArrayBuffer>) {
		const res = await this.fetchImpl(url, { method: "PUT", body });
		if (!res.ok) throw new Error(`Upload failed (${res.status})`);
	}

	/** GET a file from a signed storage URL, up to `max` bytes. */
	async getSigned(url: string, max: number) {
		const res = await this.fetchImpl(url, { method: "GET" });
		if (!res.ok) throw new Error(`Download failed (${res.status})`);
		const body = new Uint8Array(await res.arrayBuffer());
		if (body.length > max) throw new Error("Download too large");
		return body;
	}

	async signOut() {
		await this.fetch("/api/helper/signout", { method: "POST" }).catch(() => undefined);
	}
}
