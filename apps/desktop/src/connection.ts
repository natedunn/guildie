// Being connected to one Guildie site, and the helper's job while connected
// (packages/sync): upload the addon's saved data when the game rewrites it,
// and keep GuildieData.lua fresh. The token comes from the site itself
// (setToken, after the user signs in in the window) or, as a fallback, from
// the pairing flow the helper uses.

import { hostname } from "node:os";
import { join } from "node:path";
import {
	Api,
	isTokenShaped,
	type LastUpload,
	type Log,
	loadedAddonVersion,
	ReloadReminder,
	resolveWowFolder,
	SyncEngine,
	savedLivePixelsEnabled,
	savedVariablesAt,
	toLocation,
} from "@guildie/sync";
import { app, net } from "electron";
import { type BackupStatus, Backups } from "./backups.ts";
import { type CaptureConfig, LivePixels, type PixelStatus } from "./live-pixels.ts";
import { forgetToken, loadToken, NOTIFY_OPTIONS, type NotifyOption, saveToken, settings } from "./settings.ts";
import type { UpdateState } from "./updater.ts";
import { canTellWowRunning, wowCheckIsCheap, wowRunning } from "./wow-running.ts";

export type Status = {
	syncIssue?: string;
	/**
	 * The experimental notifications while you play (Settings → App):
	 * `reloadRemindersAvailable` false where the app can't tell WoW is open.
	 */
	notify: Record<NotifyOption, boolean> & { reloadRemindersAvailable: boolean };
	/** UI backups (backups.ts). */
	backups: BackupStatus;
	livePixelsEnabled?: boolean;
	livePixelsAvailable?: boolean;
	livePixels?: PixelStatus;
	/** Live sync searched a whole session for the square without finding it (SQUARE_MISSING_MS). */
	liveSquareMissing: boolean;
	connected: boolean;
	account?: string;
	lastUpload?: LastUpload;
	guildDataAt?: number;
	wowFolder?: string;
	/** While connecting through the pairing flow: the code to approve. */
	pairingCode?: string;
	/** The Guildie addon's version in the WoW folder (undefined: not installed). Set by main (addon.ts). */
	addonVersion?: string;
	/** False after the player uninstalled the addon: the app leaves it out until they install it again. */
	addonManaged?: boolean;
	/** The addon version this app installs. */
	addonBundled?: string;
	/**
	 * The addon version the game last ran (saved at /reload or logout): older
	 * than `addonVersion` means WoW needs a /reload. null: an addon from before
	 * 0.10.1 (it didn't say); undefined: nothing saved yet.
	 */
	addonLoaded?: string | null;
	/** An app update downloaded and waiting for a restart (updater.ts). */
	updateReady?: string;
	/** Where updating stands (updater.ts UpdateState). */
	update?: UpdateState;
};

/**
 * Every call to the site says which app version made it (X-Guildie-App): the
 * site keeps it per device (helperTokens.appVersion) to tell players when an
 * update is waiting for a restart.
 */
const appFetch = (url: string, init: RequestInit) =>
	net.fetch(url, {
		...init,
		headers: { ...(init.headers as Record<string, string> | undefined), "X-Guildie-App": app.getVersion() },
	});

const TICK_MS = 2_000;
const RETRY_MS = 60_000;
/** How often to ask for notifications while connected. */
const NOTIFY_MS = 60_000;
/**
 * How often to look for WoW (wow-running.ts). Often while it's closed, so a
 * fresh download lands before the player enters the world (when the game
 * reads GuildieData.lua); while it's open, only to notice it closing. The
 * slower tasklist fallback: always the open rate.
 */
const WOW_CLOSED_CHECK_MS = 5_000;
const WOW_OPEN_CHECK_MS = 30_000;
/**
 * How often to send where the player is for the guild map (live sync only).
 * Only a position read in the last LOCATION_FRESH_MS counts: WoW in front.
 */
const LOCATION_MS = 2 * 60_000;
const LOCATION_FRESH_MS = 30_000;
/**
 * Live sync with WoW in front this long (in all, per game session) without
 * finding the addon's square: it counts as missing. The addon says so in chat
 * at the next login or /reload, and the app when the game closes (a
 * notification over the game wouldn't be seen). Long enough that character
 * select and loading screens don't count.
 */
const SQUARE_MISSING_MS = 5 * 60_000;

export class Connection {
	/** The site's origin, which the token is kept under. */
	readonly origin: string;
	private readonly api: Api;
	private readonly sync: SyncEngine;
	private readonly log: Log;
	private account: string | undefined;
	private pairingCode: string | undefined;
	private addonVersion: string | undefined;
	private addonManaged: boolean | undefined;
	private addonBundled: string | undefined;
	private addonLoaded: string | null | undefined;
	private updateReady: string | undefined;
	private update: UpdateState | undefined;
	private timer: NodeJS.Timeout | undefined;
	private lastRetry = 0;
	private lastNotifications = 0;
	private lastWowCheck = 0;
	private wowOpen = false;
	private checkingWow = false;
	private readonly reloadReminder = new ReloadReminder((text) => {
		if (settings.notifyOn("reloadReminders")) this.onReloadReminder(text);
	});
	readonly backups: Backups;
	private readonly pixels: LivePixels | undefined;
	private pixelStatus: PixelStatus | undefined;
	/** Capture failed and hasn't said anything since: it's restarted right away, so its status alone hides it. */
	private pixelsFailed = false;
	/** Live sync runs whenever the build has it: the addon's setting is the only switch. */
	private readonly pixelsEnabled: boolean;
	/** Time spent searching for the square this game session (SQUARE_MISSING_MS). */
	private searchedMs = 0;
	private searchingSince: number | undefined;
	/** Searched too long without finding it; cleared only when it's found (or the addon's setting is off). */
	private squareMissing = false;
	private liveRecord: { at: number; data: Record<string, unknown> } | undefined;
	private lastLocation = 0;
	private readonly automaticPixels: boolean;
	private readonly listeners = new Set<(status: Status) => void>();
	/** Notices for the user (shown as notifications by main; clicking opens `url` if given). */
	onNotice: (title: string, body: string, url?: string) => void = () => {};
	/** A notification from the site to show (main shows it; clicking opens `url`). */
	onSiteNotification: (text: string, url: string) => void = () => {};
	/** Enough changed in the guild since WoW loaded GuildieData.lua: suggest a /reload. */
	onReloadReminder: (text: string) => void = () => {};
	/** The WoW folder was chosen (main installs or updates the addon there). */
	onWowFolder: (folder: string) => void = () => {};

	constructor(origin: string, log: Log, pixelConfig?: CaptureConfig) {
		this.automaticPixels = !!pixelConfig && "auto" in pixelConfig;
		this.origin = origin;
		this.log = log;
		this.pixelsEnabled = !!pixelConfig;
		const saved = loadToken(origin);
		// Electron's network stack: the system's proxy and certificates, and
		// *.localhost's self-signed certificate (see main.ts).
		this.api = new Api(origin, saved?.token, appFetch);
		this.sync = new SyncEngine(
			this.api,
			settings.wow,
			{
				log,
				onUnauthorized: async () => {
					await this.disconnect(false);
					this.onNotice("Guildie", "This computer was disconnected from Guildie. Sign in again to keep uploading.");
				},
				onIssue: () => this.emit(),
				onUpload: () => this.emit(),
				onGuildData: (_at, data) => {
					this.reloadReminder.guildData(data);
					this.emit();
				},
				// Settings → Account lists them to add (a new character) or forget (a deleted one).
				onUnmatched: (names) =>
					this.onNotice(
						"Guildie",
						`Not on your Guildie characters yet: ${names.join(", ")}. Click to refresh your characters.`,
						`${this.origin}/settings#unclaimed`,
					),
			},
			join(app.getPath("userData"), "sync-outbox"),
		);
		this.backups = new Backups(
			this.api,
			log,
			join(app.getPath("userData"), "backup-undo"),
			() => this.sync.wowFolder,
			async () => (canTellWowRunning ? await wowRunning(log) : undefined),
			() => this.emit(),
		);
		if (pixelConfig)
			this.pixels = new LivePixels(
				pixelConfig,
				(data) => {
					if (this.account && !this.sync.queuePixelSnapshot(data)) log("Live pixels: invalid snapshot ignored.");
				},
				(state) => {
					this.pixelStatus = state;
					if (state === "failed") this.pixelsFailed = true;
					else if (state !== "waiting" && state !== "stopped") this.pixelsFailed = false;
					this.trackSearch(state);
					log(`Live pixels: ${state}`);
					this.emit();
				},
				(data) => {
					this.liveRecord = { at: Date.now(), data };
				},
			);
	}

	get status(): Status {
		return {
			syncIssue: this.sync.issue,
			notify: {
				itemsMailed: settings.notifyOn("itemsMailed"),
				reloadReminders: canTellWowRunning && settings.notifyOn("reloadReminders"),
				reloadRemindersAvailable: canTellWowRunning,
			},
			backups: this.backups.status,
			livePixelsEnabled: this.pixelsEnabled,
			livePixelsAvailable: !!this.pixels,
			livePixels: this.pixelStatus,
			liveSquareMissing: this.squareMissing,
			connected: !!this.account,
			account: this.account,
			lastUpload: this.sync.lastUpload,
			guildDataAt: this.sync.guildDataAt,
			wowFolder: this.sync.wowFolder,
			pairingCode: this.pairingCode,
			addonVersion: this.addonVersion,
			addonManaged: this.addonManaged,
			addonBundled: this.addonBundled,
			addonLoaded: this.addonLoaded,
			updateReady: this.updateReady,
			update: this.update,
		};
	}

	/** What main knows about the addon and app updates, shown with the sync status. */
	setExtras(extras: {
		addonVersion?: string;
		addonManaged?: boolean;
		addonBundled?: string;
		updateReady?: string;
		update?: UpdateState;
	}) {
		if ("update" in extras) this.update = extras.update;
		if ("addonBundled" in extras) this.addonBundled = extras.addonBundled;
		if ("addonVersion" in extras) this.addonVersion = extras.addonVersion;
		if ("addonManaged" in extras) this.addonManaged = extras.addonManaged;
		if ("updateReady" in extras) this.updateReady = extras.updateReady;
		this.emit();
	}

	onStatus(listener: (status: Status) => void) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit() {
		const status = this.status;
		for (const listener of this.listeners) listener(status);
	}

	/** Check the saved token, then sync every couple of seconds while connected. */
	async start() {
		if (this.api.token) await this.verify().catch((e: Error) => this.log(`Can't reach ${this.origin}: ${e.message}`));
		this.timer = setInterval(() => void this.tick(), TICK_MS);
		this.emit();
	}

	stop() {
		clearInterval(this.timer);
		this.backups.stop();
		this.pixels?.stop();
		this.sync.reset(false);
	}

	/**
	 * Retired: live sync is on or off in the addon only. Kept so the bridge
	 * keeps its shape (sites from app 0.4.8 and older had a switch); does nothing.
	 */
	setLivePixels(enabled: unknown) {
		if (typeof enabled !== "boolean") throw new Error("Expected a boolean");
	}

	/** Turns one of the experimental notifications on or off (Settings → App). */
	setNotify(option: unknown, enabled: unknown) {
		if (!NOTIFY_OPTIONS.includes(option as NotifyOption)) throw new Error("Unknown notification option");
		if (typeof enabled !== "boolean") throw new Error("Expected a boolean");
		if (option === "reloadReminders" && enabled && !canTellWowRunning)
			throw new Error("Reload reminders aren't available on this computer");
		settings.setNotify(option as NotifyOption, enabled);
		// Off: forget WoW was open, so turning it back on starts from what's loaded then.
		if (option === "reloadReminders" && !enabled) this.reloadReminder.gameRunning(false);
		this.emit();
	}

	/**
	 * Watches for WoW: when it opens, download guild data right away, so the
	 * game reads fresh data when the player enters the world. For reload
	 * reminders, also when it last loaded GuildieData.lua (a /reload saves first).
	 */
	private watchGame() {
		if (!canTellWowRunning) return;
		if (settings.notifyOn("reloadReminders")) this.reloadReminder.savedVariables(savedVariablesAt(this.sync.wowFolder));
		const every = this.wowOpen || !wowCheckIsCheap(this.log) ? WOW_OPEN_CHECK_MS : WOW_CLOSED_CHECK_MS;
		if (this.checkingWow || Date.now() - this.lastWowCheck < every) return;
		this.lastWowCheck = Date.now();
		this.checkingWow = true;
		void wowRunning(this.log)
			.then(async (running) => {
				const opened = running && !this.wowOpen;
				const closed = !running && this.wowOpen;
				this.wowOpen = running;
				// The game saved its settings on the way out: back them up (if that's on).
				if (closed) this.backups.soon(15_000);
				// Turned off in the addon on the way out: nothing was missing.
				if (closed && this.squareMissing && savedLivePixelsEnabled(this.sync.wowFolder))
					this.onNotice(
						"Guildie couldn't see the live sync square",
						"So you weren't on your guild's map while you played. Check that nothing covers it (an overlay like Discord's or NVIDIA's), or move it in WoW's Edit Mode. Click to see live sync's status.",
						`${this.origin}/settings/experimental#live-sync`,
					);
				if (opened) {
					this.searchedMs = 0;
					this.searchingSince = undefined;
					this.log("WoW opened: downloading guild data");
					await this.sync.refreshGuildData();
				}
				// After the download: that's what the game will load.
				this.reloadReminder.gameRunning(running && settings.notifyOn("reloadReminders"));
			})
			.finally(() => {
				this.checkingWow = false;
			});
	}

	private updatePixelCapture() {
		if (!this.pixels) return;
		const savedEnabled = !this.automaticPixels || savedLivePixelsEnabled(this.sync.wowFolder);
		// An uninstalled addon draws no square.
		if (this.account && this.pixelsEnabled && savedEnabled && this.addonManaged !== false) this.pixels.start();
		else {
			this.pixels.stop();
			this.sync.clearPixelSnapshot();
		}
	}

	private async tick() {
		this.updatePixelCapture();
		// Which addon the game last ran changes when it saves (at /reload or logout).
		const loaded = loadedAddonVersion(this.sync.wowFolder);
		if (loaded !== this.addonLoaded) {
			this.addonLoaded = loaded;
			this.emit();
		}
		if (this.account) {
			this.watchGame();
			if (Date.now() - this.lastNotifications > NOTIFY_MS) {
				this.lastNotifications = Date.now();
				void this.checkNotifications();
			}
			this.sendLocation();
			this.checkSquare();
			return this.sync.tick();
		}
		// Offline at start (or since): try the saved token again every minute.
		if (this.api.token && Date.now() - this.lastRetry > RETRY_MS) {
			this.lastRetry = Date.now();
			await this.verify().catch(() => undefined);
		}
	}

	/** Adds up the time live sync spends searching for the square; finding it clears the note. */
	private trackSearch(state: PixelStatus) {
		const now = Date.now();
		if (this.searchingSince !== undefined) this.searchedMs += now - this.searchingSince;
		this.searchingSince = state === "searching" ? now : undefined;
		// Found it, or the addon's setting is off (no square to find).
		if (state === "calibrating" || state === "receiving" || state === "stopped") {
			this.searchedMs = 0;
			if (this.squareMissing) {
				this.squareMissing = false;
				this.sync.setLiveSquareMissing(false);
			}
		}
	}

	/** Searched SQUARE_MISSING_MS this session: missing, noted for the addon and told when the game closes. */
	private checkSquare() {
		const searched = this.searchedMs + (this.searchingSince === undefined ? 0 : Date.now() - this.searchingSince);
		if (searched < SQUARE_MISSING_MS || this.squareMissing) return;
		this.squareMissing = true;
		this.log("Live pixels: can't find the square.");
		this.sync.setLiveSquareMissing(true);
		this.emit();
	}

	/** Where the player is, for the guild map: every LOCATION_MS while live sync reads the game. */
	private sendLocation() {
		const live = this.liveRecord;
		if (!live || Date.now() - live.at > LOCATION_FRESH_MS || Date.now() - this.lastLocation < LOCATION_MS) return;
		const location = toLocation(live.data);
		if (!location) return;
		this.lastLocation = Date.now();
		this.api.location(location).catch((e: Error) => this.log(`Couldn't send location: ${e.message}`));
	}

	/** The site's notifications for this account, shown once each (notifications.ts on the site). */
	private async checkNotifications() {
		try {
			const optIn = settings.notifyOn("itemsMailed") ? ["itemsMailed"] : [];
			const live =
				!this.pixels || !this.pixelsEnabled
					? "off"
					: this.pixelsFailed && this.pixelStatus !== "stopped"
						? "failed"
						: this.squareMissing
							? "missing"
							: (this.pixelStatus ?? "waiting");
			for (const n of (await this.api.notifications(optIn, live)) ?? [])
				this.onSiteNotification(n.text, this.origin + n.link);
		} catch (e) {
			this.log(`Couldn't check notifications: ${(e as Error).message}`);
		}
	}

	/** Asks the site who the token belongs to. False (and forgotten) if it's not accepted. */
	private async verify() {
		const me = await this.api.me();
		if (!me) {
			this.log("The saved token no longer works.");
			await this.disconnect(false);
			return false;
		}
		this.account = me.battletag ?? this.account ?? "you";
		this.updatePixelCapture();
		if (this.api.token) this.keepToken(this.api.token);
		this.log(`Connected to ${this.origin} as ${this.account}`);
		// Catch up on changes made while the app wasn't running (skipped if WoW is open).
		this.backups.soon(2 * 60_000);
		if (!me.characters.length)
			this.onNotice("Guildie", "No claimed characters yet. Claim them on your Guildie account page.");
		this.emit();
		return true;
	}

	private warnedPlainToken = false;
	/** Saves the token (never logged), saying once when it can't be encrypted here. */
	private keepToken(token: string) {
		const kept = saveToken(this.origin, token, this.account);
		if (!kept) this.log("Can't encrypt the token on this computer; it's kept until the app quits.");
		else if (kept === "plain" && !this.warnedPlainToken) {
			this.warnedPlainToken = true;
			this.log(
				"No keyring (Secret Service or KWallet) found: the token is saved unencrypted in settings.json, readable only by you.",
			);
		}
	}

	/** The site hands over a token after the user signs in. Checked with the site before it's kept. */
	async setToken(token: unknown, account?: unknown) {
		if (!isTokenShaped(token)) throw new Error("That isn't a Guildie token.");
		if (account !== undefined && (typeof account !== "string" || account.length > 100))
			throw new Error("Invalid account name.");
		if (token === this.api.token && this.account) return;
		const me = await new Api(this.origin, token, appFetch).me();
		if (!me) throw new Error("Guildie didn't accept that token.");
		this.sync.reset();
		this.api.token = token;
		this.account = me.battletag ?? account ?? "you";
		this.keepToken(token);
		this.sync.reset();
		this.pixels?.stop();
		this.updatePixelCapture();
		this.log(`Connected to ${this.origin} as ${this.account}`);
		this.backups.soon(2 * 60_000);
		this.emit();
	}

	/** Disconnect this computer: the site forgets the token (unless it already has) and so do we. */
	async disconnect(revoke = true) {
		this.account = undefined;
		this.pixels?.stop();
		this.sync.reset();
		const revocation = revoke && this.api.token ? this.api.signOut() : undefined;
		this.api.token = undefined;
		forgetToken(this.origin);
		this.sync.reset();
		this.emit();
		await revocation;
	}

	/** "Upload now": upload the saved files again and refresh guild data. */
	uploadNow() {
		this.sync.now();
		void this.tick();
	}

	/** The chosen WoW folder; _forever_ inside it or (Linux) a Wine prefix with WoW in it count too. */
	setWowFolder(chosen: string) {
		const folder = resolveWowFolder(chosen);
		if (!folder)
			throw new Error("That folder doesn't look like World of Warcraft (no _classic_ or _forever_ folder inside).");
		settings.wow = folder;
		this.sync.setWow(folder);
		this.updatePixelCapture();
		this.log(`WoW folder: ${folder}`);
		this.onWowFolder(folder);
		this.emit();
	}

	/**
	 * Sign in: the player approves this app in their own browser (any
	 * Battle.net login works there, Google included; inside the app's window it
	 * wouldn't), and the app gets its upload token plus a one-time code that
	 * `signedIn` uses to sign the window in. `openBrowser` opens the approval page.
	 */
	async pair(openBrowser: (connectUrl: string) => void, signedIn: (sessionCode: string) => void) {
		if (this.pairingCode) return;
		const previousToken = this.api.token;
		try {
			const { code, pollSecret, expiresInSeconds, connectUrl } = await this.api.startPairing(
				`Guildie app on ${hostname() || "this PC"}`,
				true,
			);
			this.pairingCode = code;
			this.emit();
			openBrowser(connectUrl);
			const until = Date.now() + expiresInSeconds * 1000;
			while (Date.now() < until) {
				await new Promise((resolve) => setTimeout(resolve, 2_000));
				const result = await this.api.pollPairing(code, pollSecret).catch(() => ({ status: "pending" as const }));
				if (result.status === "approved") {
					// Already connected (signing the window in again): retire the old token.
					if (previousToken && previousToken !== result.token) await this.api.signOut();
					this.account = undefined;
					await this.setToken(result.token);
					if (result.sessionCode) signedIn(result.sessionCode);
					this.onNotice(
						"Guildie",
						`Signed in as ${this.account}. Your addon data uploads when you log out of WoW or /reload.`,
					);
					return;
				}
				if (result.status === "expired") break;
			}
			this.onNotice("Guildie", "Signing in timed out. Choose Sign in to try again.");
		} catch (e) {
			this.log(`Connecting failed: ${(e as Error).message}`);
			this.onNotice("Guildie", `Couldn't connect to ${this.origin}.`);
		} finally {
			this.pairingCode = undefined;
			this.emit();
		}
	}
}
