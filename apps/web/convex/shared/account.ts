import { className, type Flavor, type Region, raceName } from "./wow.ts";

// Pure shaping for a player's account & character export (convex/account.ts).
// Covers only the player's own account and characters — nothing guild-related
// (no guild rosters, requests, feeds, reactions or guild membership metadata)
// and no internal secrets, token hashes or storage keys.

const iso = (ms: number | undefined) => (ms !== undefined ? new Date(ms).toISOString() : undefined);

/** Download filename for an account export, e.g. `guildie-account-2026-12-03.json`. */
export function exportFilename(exportedAt: string | number) {
	const date = (typeof exportedAt === "number" ? new Date(exportedAt).toISOString() : exportedAt).slice(0, 10);
	return `guildie-account-${date}.json`;
}

/** Omit keys whose value is undefined so the JSON stays clean. */
function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
	return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined)) as Partial<T>;
}

export type ExportUser = {
	_creationTime: number;
	battletag?: string;
	battlenetId?: string;
	name?: string;
	hideBattletag?: boolean;
	hideLocation?: boolean;
	mainCharacter?: { region: Region; slug: string };
};

export type ExportOwnedCharacter = {
	flavor: Flavor;
	region: Region;
	slug: string;
	blizzardId?: number;
	name: string;
	level?: number;
	classId?: number;
	claimedAt: number;
	statPriority?: unknown;
	gearPreference?: unknown;
	dismissedItems?: number[];
};

export type ExportPreference = {
	flavor: Flavor;
	region: Region;
	slug: string;
	statPriority?: unknown;
	gearPreference?: unknown;
	dismissedItems?: number[];
	sidebar?: boolean;
	keybindsPublic?: boolean;
	updatedAt: number;
};

export type ExportCharacterProfile = {
	flavor: Flavor;
	region: Region;
	slug: string;
	blizzardId?: number;
	name: string;
	surname?: string;
	level: number;
	classId: number;
	raceId: number;
	faction?: string;
	gender?: string;
	lastLoginAt?: number;
	averageItemLevel?: number;
	equipment?: unknown[];
	professions?: unknown[];
	talentTrees?: unknown[];
	talentGroups?: unknown[];
	quests?: { syncedAt: number; ids: number[] };
	profileSyncedAt?: number;
	hidden?: { at: number; inGuild: boolean };
	clearedDungeons?: string[];
	completedQuestIds?: number[];
};

export type ExportAddonSnapshot = {
	flavor: Flavor;
	region: Region;
	slug: string;
	capturedAt: number;
	receivedAt: number;
	level?: number;
	xp?: number;
	xpMax?: number;
	money?: number;
	moneyAt?: number;
	classToken?: string;
	raceToken?: string;
	talentTrees: unknown[];
	talentGroup?: number;
	talentsCapturedAt?: number;
	equipment?: { capturedAt: number; averageItemLevel?: number; items: unknown[] };
	professions?: { capturedAt: number; list: unknown[] };
	recipes?: {
		professionId: number;
		profession: string;
		capturedAt: number;
		recipeIds: number[];
		count: number;
		unmatched: number;
	}[];
	proficiencies?: { capturedAt: number; level?: number; skills: string[]; dualWield?: boolean };
	quests?: { capturedAt: number; list: unknown[] };
	completedQuestIds?: number[];
};

export type ExportInventory = {
	flavor: Flavor;
	region: Region;
	slug: string;
	bags?: { capturedAt: number; items: { id: number; count: number; name?: string; quality?: number }[] };
	bank?: { capturedAt: number; items: { id: number; count: number; name?: string; quality?: number }[] };
	receivedAt: number;
};

export type ExportKeybinds = {
	flavor: Flavor;
	region: Region;
	slug: string;
	capturedAt: number;
	set?: number;
	list: unknown[];
	receivedAt: number;
};

export type ExportLocation = {
	flavor: Flavor;
	region: Region;
	slug: string;
	zone?: string;
	subzone?: string;
	map?: number;
	x?: number;
	y?: number;
	at: number;
};

export type ExportUnclaimed = {
	blizzardId: number;
	name: string;
	classId?: number;
	level?: number;
	lastPlayedAt: number;
	forgotten?: boolean;
};

export type ExportTrackedCraft = {
	recipeId: number;
	name?: string;
	profession?: string;
	quantity: number;
	addedAt: number;
};

export type ExportAddons = {
	share: "none" | "guild" | "public";
	capturedAt?: number;
	list?: { name: string; title?: string; version?: string; notes?: string; curseId?: number }[];
};

export type ExportAddonRead = {
	label?: string;
	character?: string;
	capturedAt: number;
	list: NonNullable<ExportAddons["list"]>;
};

export type ExportComputer = {
	label: string;
	createdAt: number;
	lastUsedAt?: number;
	backupSeenAt?: number;
};

export type ExportAiConnection = {
	client: string;
	redirectHost: string;
	createdAt: number;
	lastUsedAt?: number;
	canWrite?: boolean;
	canAct?: boolean;
};

export type ExportUiBackup = {
	computer: string;
	wowAccount: string;
	status: "pending" | "ready";
	size: number;
	sha256: string;
	fileCount: number;
	characters: string[];
	skipped: string[];
	createdAt: number;
};

export type AccountExportInput = {
	exportedAt: number;
	user: ExportUser;
	viewPreferences?: Record<string, unknown>;
	ownedCharacters: ExportOwnedCharacter[];
	preferences: ExportPreference[];
	profiles: ExportCharacterProfile[];
	addonSnapshots: ExportAddonSnapshot[];
	inventories: ExportInventory[];
	keybinds: ExportKeybinds[];
	locations: ExportLocation[];
	unclaimedCharacters: ExportUnclaimed[];
	trackedCrafts: ExportTrackedCraft[];
	addons?: ExportAddons | null;
	addonReads?: ExportAddonRead[];
	connectedComputers: ExportComputer[];
	connectedAiApps: ExportAiConnection[];
	uiBackups: ExportUiBackup[];
	itemNames?: ReadonlyMap<number, string>;
};

const charKey = (c: { flavor: Flavor; region: Region; slug: string }) => `${c.flavor}:${c.region}:${c.slug}`;

function formatInventoryPart(part: ExportInventory["bags"], itemNames: ReadonlyMap<number, string> | undefined) {
	if (!part) return undefined;
	return {
		capturedAt: iso(part.capturedAt),
		items: part.items.map((item) =>
			compact({
				id: item.id,
				name: item.name ?? itemNames?.get(item.id),
				count: item.count,
				quality: item.quality,
			}),
		),
	};
}

/**
 * Assemble the JSON export for a single player's account and characters.
 * Deliberately excludes guild-level records, secrets/hashes, and internal IDs.
 */
export function buildAccountExport(input: AccountExportInput) {
	const { user, exportedAt } = input;
	const ownedByKey = new Map<string, ExportOwnedCharacter>();
	for (const c of input.ownedCharacters) {
		const key = charKey(c);
		const prev = ownedByKey.get(key);
		if (!prev || c.claimedAt >= prev.claimedAt) ownedByKey.set(key, c);
	}
	const prefsByKey = new Map(input.preferences.map((p) => [charKey(p), p]));
	const profileByKey = new Map(input.profiles.map((p) => [charKey(p), p]));
	const snapByKey = new Map(input.addonSnapshots.map((s) => [charKey(s), s]));
	const invByKey = new Map(input.inventories.map((i) => [charKey(i), i]));
	const kbByKey = new Map(input.keybinds.map((k) => [charKey(k), k]));
	const locByKey = new Map(input.locations.map((l) => [charKey(l), l]));

	const keys = new Map<string, { flavor: Flavor; region: Region; slug: string }>();
	for (const list of [
		input.ownedCharacters,
		input.preferences,
		input.addonSnapshots,
		input.inventories,
		input.keybinds,
		input.locations,
	]) {
		for (const item of list) {
			const k = charKey(item);
			if (!keys.has(k)) keys.set(k, { flavor: item.flavor, region: item.region, slug: item.slug });
		}
	}

	const characters = [...keys.entries()]
		.map(([k, id]) => {
			const claim = ownedByKey.get(k);
			const claimed = claim !== undefined;
			// Only attach Blizzard's character profile while this player claims it.
			const row = claimed ? profileByKey.get(k) : undefined;
			const pref = prefsByKey.get(k);
			const snap = snapByKey.get(k);
			const inv = invByKey.get(k);
			const kb = kbByKey.get(k);
			const loc = locByKey.get(k);

			const classId = row?.classId ?? claim?.classId;
			const raceId = row?.raceId;
			const level = snap?.level ?? row?.level ?? claim?.level;

			const statPriority = pref?.statPriority ?? claim?.statPriority;
			const gearPreference = pref?.gearPreference ?? claim?.gearPreference;
			const dismissedItems = pref?.dismissedItems ?? claim?.dismissedItems;
			const preferences = compact({
				statPriority,
				gearPreference,
				dismissedItems,
				sidebar: pref?.sidebar,
				keybindsPublic: pref?.keybindsPublic,
				updatedAt: iso(pref?.updatedAt),
			});

			const profile = row
				? compact({
						lastLoginAt: iso(row.lastLoginAt),
						profileSyncedAt: iso(row.profileSyncedAt),
						averageItemLevel: row.averageItemLevel,
						equipment: row.equipment,
						professions: row.professions,
						talentTrees: row.talentTrees,
						talentGroups: row.talentGroups,
						clearedDungeons: row.clearedDungeons,
						quests: row.quests ? { syncedAt: iso(row.quests.syncedAt), ids: row.quests.ids } : undefined,
						completedQuestIds: row.completedQuestIds,
					})
				: undefined;

			const addonSnapshot = snap
				? compact({
						capturedAt: iso(snap.capturedAt),
						receivedAt: iso(snap.receivedAt),
						level: snap.level,
						xp: snap.xp,
						xpMax: snap.xpMax,
						// Without a read time it's an older addon's 0, not what they had.
						moneyCopper: snap.moneyAt !== undefined ? snap.money : undefined,
						moneyReadAt: iso(snap.moneyAt),
						classToken: snap.classToken,
						raceToken: snap.raceToken,
						talentTrees: snap.talentTrees,
						talentGroup: snap.talentGroup,
						talentsCapturedAt: iso(snap.talentsCapturedAt),
						equipment: snap.equipment
							? compact({
									capturedAt: iso(snap.equipment.capturedAt),
									averageItemLevel: snap.equipment.averageItemLevel,
									items: snap.equipment.items,
								})
							: undefined,
						professions: snap.professions
							? { capturedAt: iso(snap.professions.capturedAt), list: snap.professions.list }
							: undefined,
						recipes: snap.recipes?.map((r) => ({
							professionId: r.professionId,
							profession: r.profession,
							capturedAt: iso(r.capturedAt),
							recipeIds: r.recipeIds,
							count: r.count,
							unmatched: r.unmatched,
						})),
						proficiencies: snap.proficiencies
							? compact({
									capturedAt: iso(snap.proficiencies.capturedAt),
									level: snap.proficiencies.level,
									skills: snap.proficiencies.skills,
									dualWield: snap.proficiencies.dualWield,
								})
							: undefined,
						quests: snap.quests ? { capturedAt: iso(snap.quests.capturedAt), list: snap.quests.list } : undefined,
						completedQuestIds: snap.completedQuestIds,
					})
				: undefined;

			const inventory = inv
				? compact({
						receivedAt: iso(inv.receivedAt),
						bags: formatInventoryPart(inv.bags, input.itemNames),
						bank: formatInventoryPart(inv.bank, input.itemNames),
					})
				: undefined;

			const keybinds = kb
				? compact({
						capturedAt: iso(kb.capturedAt),
						receivedAt: iso(kb.receivedAt),
						set: kb.set,
						list: kb.list,
					})
				: undefined;

			const location = loc
				? compact({
						zone: loc.zone,
						subzone: loc.subzone,
						map: loc.map,
						x: loc.x,
						y: loc.y,
						at: iso(loc.at),
					})
				: undefined;

			return {
				sortClaimed: claimed ? 1 : 0,
				sortLevel: level ?? 0,
				sortKey: `${id.region}/${id.slug}`,
				data: compact({
					flavor: id.flavor,
					region: id.region,
					slug: id.slug,
					claimed,
					name: row?.name ?? claim?.name,
					surname: row?.surname,
					blizzardId: row?.blizzardId ?? claim?.blizzardId,
					class: classId !== undefined ? className(classId) : undefined,
					classId,
					race: raceId !== undefined ? raceName(raceId) : undefined,
					raceId,
					faction: row?.faction,
					gender: row?.gender,
					level,
					claimedAt: iso(claim?.claimedAt),
					isMain: claimed && user.mainCharacter?.region === id.region && user.mainCharacter.slug === id.slug,
					hidden: row?.hidden ? { at: iso(row.hidden.at) } : false,
					preferences: Object.keys(preferences).length ? preferences : undefined,
					profile: profile && Object.keys(profile).length ? profile : undefined,
					addonSnapshot,
					inventory,
					keybinds,
					location,
				}),
			};
		})
		.sort((a, b) => b.sortClaimed - a.sortClaimed || b.sortLevel - a.sortLevel || a.sortKey.localeCompare(b.sortKey))
		.map((entry) => entry.data);

	return {
		format: "guildie-account-export" as const,
		version: 1 as const,
		exportedAt: new Date(exportedAt).toISOString(),
		account: compact({
			battletag: user.battletag,
			battlenetId: user.battlenetId,
			name: user.name,
			createdAt: iso(user._creationTime),
			mainCharacter: user.mainCharacter,
			privacy: {
				hideBattletag: !!user.hideBattletag,
				hideLocation: !!user.hideLocation,
				addonShare: input.addons?.share ?? "none",
			},
			viewPreferences:
				input.viewPreferences && Object.keys(input.viewPreferences).length > 0 ? input.viewPreferences : undefined,
		}),
		characters,
		unclaimedCharacters: [...input.unclaimedCharacters]
			.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt || a.name.localeCompare(b.name))
			.map((c) =>
				compact({
					blizzardId: c.blizzardId,
					name: c.name,
					class: c.classId !== undefined ? className(c.classId) : undefined,
					classId: c.classId,
					level: c.level,
					lastPlayedAt: iso(c.lastPlayedAt),
					forgotten: !!c.forgotten,
				}),
			),
		trackedCrafts: [...input.trackedCrafts]
			.sort((a, b) => b.addedAt - a.addedAt || a.recipeId - b.recipeId)
			.map((t) =>
				compact({
					recipeId: t.recipeId,
					name: t.name,
					profession: t.profession,
					quantity: t.quantity,
					addedAt: iso(t.addedAt),
				}),
			),
		addons: input.addons
			? compact({
					share: input.addons.share,
					capturedAt: iso(input.addons.capturedAt),
					list: input.addons.list,
					byComputer: input.addonReads?.map((r) =>
						compact({ computer: r.label, character: r.character, capturedAt: iso(r.capturedAt), list: r.list }),
					),
				})
			: { share: "none" as const },
		connectedComputers: [...input.connectedComputers]
			.sort((a, b) => b.createdAt - a.createdAt)
			.map((t) =>
				compact({
					label: t.label,
					createdAt: iso(t.createdAt),
					lastUsedAt: iso(t.lastUsedAt),
					backupSeenAt: iso(t.backupSeenAt),
				}),
			),
		connectedAiApps: [...input.connectedAiApps]
			.sort((a, b) => b.createdAt - a.createdAt)
			.map((c) =>
				compact({
					client: c.client,
					redirectHost: c.redirectHost,
					canWrite: !!c.canWrite,
					canAct: !!c.canAct,
					createdAt: iso(c.createdAt),
					lastUsedAt: iso(c.lastUsedAt),
				}),
			),
		uiBackups: input.uiBackups
			.filter((b) => b.status === "ready")
			.sort((a, b) => b.createdAt - a.createdAt)
			.map((b) => ({
				computer: b.computer,
				wowAccount: b.wowAccount,
				size: b.size,
				sha256: b.sha256,
				fileCount: b.fileCount,
				characters: b.characters,
				skipped: b.skipped,
				createdAt: iso(b.createdAt),
			})),
	};
}
