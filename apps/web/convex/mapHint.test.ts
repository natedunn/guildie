import assert from "node:assert/strict";
import { test } from "node:test";
import { mapHint } from "./shared/mapHint.ts";

const NOW = 1_797_800_000_000;
const HOUR = 3600_000;
const app = (liveSync: string, ago = 0) => ({ appVersion: "0.4.8", liveSync, appSeenAt: NOW - ago });

test("why someone isn't on the guild map", () => {
	assert.equal(mapHint([], NOW), "app");
	assert.equal(mapHint([app("receiving", 20 * 24 * HOUR)], NOW), "app", "not used in weeks");
	assert.equal(mapHint([{ lastUsedAt: NOW - HOUR }], NOW), "unknown", "an app that doesn't report");
	assert.equal(mapHint([app("off")], NOW), "live-off");
	assert.equal(mapHint([app("stopped")], NOW), "live-off");
	for (const s of ["searching", "missing", "stale", "failed", "permission", "unsupported"])
		assert.equal(mapHint([app(s)], NOW), "live-stuck", s);
	for (const s of ["receiving", "waiting", "waiting-game", "calibrating"])
		assert.equal(mapHint([app(s)], NOW), null, s);
});

test("the device used last decides", () => {
	assert.equal(mapHint([app("receiving", 48 * HOUR), app("off")], NOW), "live-off");
	assert.equal(mapHint([app("receiving"), app("off", 48 * HOUR)], NOW), null);
	assert.equal(mapHint([{ lastUsedAt: NOW - 48 * HOUR }, app("receiving")], NOW), null, "updated since");
});
