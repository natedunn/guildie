// Why a player isn't on their guild's map, from what their desktop app last
// said (helperTokens, helper.takeToasts). Used by convex/locations.ts.

export type Device = { appVersion?: string; liveSync?: string; appSeenAt?: number; lastUsedAt?: number };

/** Live sync states (desktop live-pixels.ts PixelStatus) that need nothing from the player. */
const LIVE_READY = new Set(["receiving", "waiting", "waiting-game", "calibrating"]);
/** A device counts as in use if it checked in or uploaded this recently. */
const DEVICE_RECENT_MS = 14 * 24 * 3600_000;

const seenAt = (d: Device) => Math.max(d.appSeenAt ?? 0, d.lastUsedAt ?? 0);

/**
 * By the device used last, so an old PC's last word doesn't hide what's wrong
 * on this one:
 * - "app": no app in use.
 * - "unknown": an app that doesn't report its state (0.4.7 and older).
 * - "live-off": live sync is off, in the app or the addon.
 * - "live-stuck": live sync is on but can't run, find or read the square
 *   ("missing": the app searched a whole session without finding it).
 * null when it reads the game, or will once the game's in front.
 */
export function mapHint(devices: Device[], now: number) {
	const last = devices.filter((d) => now - seenAt(d) < DEVICE_RECENT_MS).sort((a, b) => seenAt(b) - seenAt(a))[0];
	if (!last) return "app" as const;
	if (!last.appVersion) return "unknown" as const;
	if (LIVE_READY.has(last.liveSync ?? "")) return null;
	// "stopped": capture waits for the addon's live setting, saved at /reload.
	if (last.liveSync === "off" || last.liveSync === "stopped") return "live-off" as const;
	return "live-stuck" as const;
}
