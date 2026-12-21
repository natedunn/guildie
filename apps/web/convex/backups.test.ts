import assert from "node:assert/strict";
import { test } from "node:test";
import {
	backupNotice,
	backupNoticeText,
	backupsToPrune,
	isCharacterFolder,
	isWowAccountName,
	KEEP_PER_COMPUTER,
	KEEP_TOTAL,
} from "./shared/backups.ts";

const row = (
	id: number,
	tokenId: string,
	createdAt: number,
	wowAccount = "A",
	status: "ready" | "pending" = "ready",
) => ({
	_id: id,
	tokenId,
	wowAccount,
	createdAt,
	status,
	computer: `PC-${tokenId}`,
});

test("keeps the last few per account per computer", () => {
	const rows = [1, 2, 3, 4, 5].map((n) => row(n, "t1", n));
	assert.deepEqual(backupsToPrune(rows), [2, 1].slice(0, 5 - KEEP_PER_COMPUTER));
	// Another computer's and another account's don't count against these.
	const mixed = [...rows.slice(0, 3), row(10, "t2", 1), row(11, "t1", 1, "B")];
	assert.deepEqual(backupsToPrune(mixed), []);
	// Pending ones aren't touched (expire handles them).
	assert.deepEqual(backupsToPrune([...rows.slice(0, 3), row(12, "t1", 0, "A", "pending")]), []);
});

test("caps the total", () => {
	const rows = Array.from({ length: KEEP_TOTAL + 2 }, (_, i) => row(i, `t${i}`, i));
	assert.deepEqual(backupsToPrune(rows), [1, 0]);
});

test("mentions a newer backup from another computer once it's past what this one saw", () => {
	const now = 10 * 24 * 60 * 60 * 1000;
	const rows = [row(1, "other", now - 1000), row(2, "me", now - 5000)];
	assert.equal(backupNotice(rows, "me", now - 5000, now)?._id, 1);
	assert.equal(backupNotice(rows, "me", now - 500, now), undefined);
	assert.equal(backupNotice([row(3, "me", now)], "me", undefined, now), undefined);
	// Too old to bring up.
	assert.equal(backupNotice([row(4, "other", 0)], "me", undefined, now + 30 * 24 * 60 * 60 * 1000), undefined);
	assert.match(backupNoticeText(rows[0], now), /from PC-other were backed up today/);
});

test("names", () => {
	assert.ok(isWowAccountName("12345678#1"));
	assert.ok(!isWowAccountName("../x"));
	assert.ok(isCharacterFolder("Forever/Todd"));
	assert.ok(isCharacterFolder("Nethergarde Keep/Brisket"));
	assert.ok(!isCharacterFolder("../Todd"));
	assert.ok(!isCharacterFolder("Forever/Todd/x"));
});
