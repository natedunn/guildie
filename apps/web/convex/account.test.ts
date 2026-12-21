import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type AccountExportInput, buildAccountExport, exportFilename } from "./shared/account.ts";

const T0 = Date.UTC(2026, 9, 1, 12, 0, 0);
const T1 = Date.UTC(2026, 11, 3, 15, 30, 0);

function sampleInput(overrides: Partial<AccountExportInput> = {}): AccountExportInput {
	return {
		exportedAt: T1,
		user: {
			_creationTime: T0,
			battletag: "Thrall#1234",
			battlenetId: "987654321",
			name: "Thrall",
			hideBattletag: true,
			hideLocation: false,
			mainCharacter: { region: "us", slug: "thrall-doomhammer" },
		},
		viewPreferences: { roster: { sort: "level", dir: "desc" } },
		ownedCharacters: [
			{
				flavor: "forever",
				region: "us",
				slug: "thrall-doomhammer",
				blizzardId: 42,
				name: "Thrall",
				level: 60,
				classId: 7,
				claimedAt: T0 + 1000,
			},
			{
				flavor: "forever",
				region: "us",
				slug: "bankalt-smith",
				blizzardId: 99,
				name: "Bankalt",
				level: 5,
				classId: 1,
				claimedAt: T0 + 2000,
			},
		],
		preferences: [
			{
				flavor: "forever",
				region: "us",
				slug: "thrall-doomhammer",
				statPriority: { stats: ["intellect", "spellPower", "stamina"] },
				dismissedItems: [1234],
				sidebar: true,
				keybindsPublic: true,
				updatedAt: T0 + 5000,
			},
			// Preferences kept for a character no longer claimed on Battle.net.
			{
				flavor: "forever",
				region: "eu",
				slug: "retired-alt",
				sidebar: false,
				updatedAt: T0 + 6000,
			},
		],
		profiles: [
			{
				flavor: "forever",
				region: "us",
				slug: "thrall-doomhammer",
				blizzardId: 42,
				name: "Thrall",
				surname: "Doomhammer",
				level: 60,
				classId: 7,
				raceId: 2,
				faction: "HORDE",
				gender: "MALE",
				lastLoginAt: T1 - 60_000,
				averageItemLevel: 58,
				equipment: [{ slot: "HEAD", itemId: 100, name: "Helm of Elements", quality: "RARE" }],
				professions: [{ id: 171, name: "Alchemy", skill: 300, maxSkill: 300, secondary: false }],
				talentTrees: [{ id: 261, name: "Elemental", points: 31, talents: [] }],
				quests: { syncedAt: T1 - 60_000, ids: [501, 502] },
				profileSyncedAt: T1 - 30_000,
				clearedDungeons: ["deadmines"],
				completedQuestIds: [10, 20, 30],
			},
			// Even if passed in, an unclaimed character's Blizzard roster profile must never attach.
			{
				flavor: "forever",
				region: "eu",
				slug: "retired-alt",
				name: "SomeoneElse",
				level: 60,
				classId: 8,
				raceId: 1,
			},
		],
		addonSnapshots: [
			{
				flavor: "forever",
				region: "us",
				slug: "thrall-doomhammer",
				capturedAt: T1 - 10_000,
				receivedAt: T1 - 5_000,
				level: 60,
				money: 123456,
				moneyAt: T1 - 20_000,
				talentTrees: [{ id: 261, name: "Elemental", points: 31, talents: [] }],
				completedQuestIds: [10, 20, 30, 40],
			},
		],
		inventories: [
			{
				flavor: "forever",
				region: "us",
				slug: "thrall-doomhammer",
				bags: {
					capturedAt: T1 - 10_000,
					items: [
						{ id: 4306, count: 20, name: "Silk Cloth", quality: 1 },
						{ id: 7067, count: 4 },
					],
				},
				receivedAt: T1 - 5_000,
			},
		],
		keybinds: [
			{
				flavor: "forever",
				region: "us",
				slug: "thrall-doomhammer",
				capturedAt: T1 - 10_000,
				set: 2,
				list: [{ key: "1", command: "ACTIONBUTTON1" }],
				receivedAt: T1 - 5_000,
			},
		],
		locations: [
			{
				flavor: "forever",
				region: "us",
				slug: "thrall-doomhammer",
				zone: "Orgrimmar",
				subzone: "Valley of Strength",
				map: 1411,
				x: 0.5,
				y: 0.5,
				at: T1 - 10_000,
			},
		],
		unclaimedCharacters: [
			{
				blizzardId: 777,
				name: "OldTest",
				classId: 8,
				level: 3,
				lastPlayedAt: T0 + 3000,
				forgotten: true,
			},
		],
		trackedCrafts: [
			{
				recipeId: 17556,
				name: "Greater Healing Potion",
				profession: "Alchemy",
				quantity: 5,
				addedAt: T0 + 4000,
			},
		],
		addons: {
			share: "guild",
			capturedAt: T1 - 10_000,
			list: [{ name: "Guildie", version: "0.27.0" }],
		},
		connectedComputers: [
			{ label: "Gaming PC", createdAt: T0 + 500, lastUsedAt: T1 - 5_000, backupSeenAt: T1 - 60_000 },
		],
		connectedAiApps: [
			{
				client: "Claude",
				redirectHost: "claude.ai",
				createdAt: T0 + 800,
				lastUsedAt: T1 - 20_000,
				canWrite: true,
				canAct: false,
			},
		],
		uiBackups: [
			{
				computer: "Gaming PC",
				wowAccount: "12345#1",
				status: "ready",
				size: 2048,
				sha256: "a".repeat(64),
				fileCount: 15,
				characters: ["Forever/Thrall"],
				skipped: ["Auctionator"],
				createdAt: T1 - 60_000,
			},
			{
				computer: "Gaming PC",
				wowAccount: "12345#1",
				status: "pending",
				size: 1024,
				sha256: "b".repeat(64),
				fileCount: 10,
				characters: [],
				skipped: [],
				createdAt: T1 - 1_000,
			},
		],
		itemNames: new Map([[7067, "Elemental Earth"]]),
		...overrides,
	};
}

test("exportFilename uses ISO date", () => {
	assert.equal(exportFilename(T1), "guildie-account-2026-12-03.json");
	assert.equal(exportFilename("2026-12-03T15:30:00.000Z"), "guildie-account-2026-12-03.json");
});

test("buildAccountExport shapes account and character data without guild info", () => {
	const out = buildAccountExport(sampleInput());
	assert.equal(out.format, "guildie-account-export");
	assert.equal(out.version, 1);
	assert.equal(out.exportedAt, "2026-12-03T15:30:00.000Z");

	assert.equal(out.account.battletag, "Thrall#1234");
	assert.equal(out.account.battlenetId, "987654321");
	assert.deepEqual(out.account.privacy, {
		hideBattletag: true,
		hideLocation: false,
		addonShare: "guild",
	});
	assert.deepEqual(out.account.viewPreferences, { roster: { sort: "level", dir: "desc" } });

	// Sorted: claimed highest level first, then unclaimed preferences-only row.
	assert.deepEqual(
		out.characters.map((c) => [c.slug, c.claimed]),
		[
			["thrall-doomhammer", true],
			["bankalt-smith", true],
			["retired-alt", false],
		],
	);

	const main = out.characters[0];
	assert.equal(main.isMain, true);
	assert.equal(main.class, "Shaman");
	assert.equal(main.race, "Orc");
	assert.equal(main.surname, "Doomhammer");
	assert.equal(main.addonSnapshot?.moneyCopper, 123456);
	assert.deepEqual(main.profile?.completedQuestIds, [10, 20, 30]);
	assert.deepEqual(main.inventory?.bags?.items, [
		{ id: 4306, name: "Silk Cloth", count: 20, quality: 1 },
		{ id: 7067, name: "Elemental Earth", count: 4 },
	]);
	assert.equal(main.location?.zone, "Orgrimmar");

	// Unclaimed character keeps player's own preferences, never another player's Blizzard profile.
	const retired = out.characters[2];
	assert.equal(retired.claimed, false);
	assert.equal(retired.profile, undefined);
	assert.equal(retired.preferences?.sidebar, false);

	// Only ready backups are included.
	assert.equal(out.uiBackups.length, 1);
	assert.equal(out.uiBackups[0].computer, "Gaming PC");

	// No guild fields or secret keys anywhere in the serialized export.
	const json = JSON.stringify(out);
	for (const forbidden of ["guildId", "tokenHash", "codeHash", "stateHash", "pollSecretHash", "deliveryIds"]) {
		assert.ok(!json.includes(`"${forbidden}"`), `export unexpectedly contained "${forbidden}"`);
	}
	assert.ok(!("guilds" in out));
	assert.ok(!("requests" in out));
	assert.ok(!("notifications" in out));
});

test("buildAccountExport deduplicates duplicate claims keeping newest", () => {
	const out = buildAccountExport(
		sampleInput({
			ownedCharacters: [
				{
					flavor: "forever",
					region: "us",
					slug: "thrall-doomhammer",
					name: "Thrall",
					level: 55,
					classId: 7,
					claimedAt: T0,
				},
				{
					flavor: "forever",
					region: "us",
					slug: "thrall-doomhammer",
					name: "Thrall",
					level: 60,
					classId: 7,
					claimedAt: T1,
				},
			],
			preferences: [],
			profiles: [],
			addonSnapshots: [],
			inventories: [],
			keybinds: [],
			locations: [],
		}),
	);
	assert.equal(out.characters.length, 1);
	assert.equal(out.characters[0].level, 60);
	assert.equal(out.characters[0].claimedAt, new Date(T1).toISOString());
});

test("deleteAccount never modifies guild tables", () => {
	const source = readFileSync(new URL("./account.ts", import.meta.url), "utf8");
	const deleteStart = source.indexOf("export const deleteAccount");
	assert.ok(deleteStart >= 0, "found deleteAccount");
	const deleteSection = source.slice(deleteStart);

	// Guild-owned tables must never be queried or modified during account deletion.
	for (const table of [
		"guilds",
		"characters",
		"completedQuests",
		"feedEvents",
		"feedReactions",
		"questTurnIns",
		"requests",
		"requestDeliveryEvents",
	]) {
		assert.doesNotMatch(
			deleteSection,
			new RegExp(`["']${table}["']`),
			`deleteAccount must not touch guild table "${table}"`,
		);
	}

	// All user-owned tables must be cleaned up.
	for (const table of [
		"viewPrefs",
		"trackedCrafts",
		"characterLocations",
		"unclaimedCharacters",
		"ownedCharacters",
		"claimRequests",
		"helperTokens",
		"helperPairings",
		"desktopSessionCodes",
		"addonSnapshots",
		"trainerReads",
		"inventories",
		"characterKeybinds",
		"aiConnections",
		"aiConnectCodes",
		"playerAddons",
		"playerAddonReads",
		"notifications",
	]) {
		assert.match(deleteSection, new RegExp(`["']${table}["']`), `deleteAccount should delete from "${table}"`);
	}
	assert.match(deleteSection, /deletePreferencesForUser/);
	assert.match(deleteSection, /removeAllBackupsForUser/);
	assert.match(deleteSection, /revokeSessions/);
	assert.match(deleteSection, /deleteAccount\b/);
	assert.match(deleteSection, /ctx\.db\.delete\(userId\)/);
});
