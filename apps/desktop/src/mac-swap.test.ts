import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	confirmStart,
	installerRunning,
	markInstalling,
	previousBundle,
	ROLLBACK_SCRIPT,
	SWAP_SCRIPT,
	startGuard,
} from "./mac-swap.ts";

// The scripts are /bin/sh: nothing to run them on Windows, where they never run.
const posix = { skip: process.platform === "win32" };

const temp = () => mkdtempSync(join(tmpdir(), "guildie-mac-swap-test-"));

function fakeApp(dir: string, marker: string) {
	mkdirSync(join(dir, "Contents"), { recursive: true });
	writeFileSync(join(dir, "Contents", "marker"), marker);
}
const markerOf = (app: string) => readFileSync(join(app, "Contents", "marker"), "utf8");

/** A pid that's gone: a child that already exited. */
const gonePid = () =>
	Number(spawnSync(process.execPath, ["-e", "console.log(process.pid)"], { encoding: "utf8" }).stdout);

/** An installed old Guildie, an update waiting, and stand-ins for macOS's tools. */
function setup(options: { signature?: "good" | "bad"; onOpen?: string } = {}) {
	const root = temp();
	const apps = join(root, "Applications");
	const bin = join(root, "bin");
	const state = join(root, "userData", "update-state");
	for (const dir of [apps, bin, state]) mkdirSync(dir, { recursive: true });
	const app = join(apps, "Guildie.app");
	fakeApp(app, "old");
	const next = join(root, "userData", "update", "Guildie.app");
	fakeApp(next, "new");
	const log = join(root, "guildie.log");
	const tool = (name: string, body: string) => {
		writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
		chmodSync(join(bin, name), 0o755);
	};
	tool("codesign", `echo "$@" >> "${root}/codesign.log"; exit ${options.signature === "bad" ? 1 : 0}`);
	tool("open", `echo "$@" >> "${root}/open.log"\n${options.onOpen ?? ""}`);
	tool("xattr", "exit 0");
	const text = (name: string) => (existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : "");
	return {
		root,
		apps,
		app,
		next,
		state,
		log,
		file: (name: string) => join(state, name),
		opened: () => text("open.log").split("\n").filter(Boolean).length,
		codesigned: () => text("codesign.log"),
		logged: () => text("guildie.log"),
		/** Starts a script with the stand-ins; seconds are shortened so a test takes one or two. */
		start(script: string, args: string[]) {
			const file = join(root, "script.sh");
			writeFileSync(
				file,
				script
					.replaceAll("/usr/bin/codesign", join(bin, "codesign"))
					.replaceAll("sleep 1\n", "sleep 0.05\n")
					.replaceAll("sleep 0.2\n", "sleep 0.02\n"),
			);
			const child = spawn("/bin/sh", [file, ...args], {
				env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
				stdio: ["ignore", "ignore", "inherit"],
			});
			return { pid: child.pid!, done: new Promise<number | null>((resolve) => child.once("close", resolve)) };
		},
		swap(over: { pid?: number; relaunch?: "0" | "1"; next?: string; requirement?: string } = {}) {
			return this.start(SWAP_SCRIPT, [
				String(over.pid ?? gonePid()),
				app,
				over.next ?? next,
				over.relaunch ?? "0",
				log,
				state,
				"0.3.50",
				over.requirement ?? "",
			]);
		},
	};
}

test("swap on quit: the new app goes in, the old one is kept until its first good start", posix, async () => {
	const s = setup();
	assert.equal(await s.swap({ requirement: "=anchor apple" }).done, 0);
	assert.equal(markerOf(s.app), "new");
	assert.equal(markerOf(previousBundle(s.app)), "old");
	assert.equal(readFileSync(s.file("pending"), "utf8"), "0.3.50\n");
	assert.equal(existsSync(s.file("installing")), false);
	assert.equal(s.opened(), 0);
	assert.match(s.codesigned(), /--verify --deep --strict -R =anchor apple .*\.Guildie-update\.app/);
	assert.match(s.logged(), /Update: installed 0\.3\.50 into/);

	// The new version starts, works, and the old one goes.
	const guard = { state: s.state, bundle: s.app, version: "0.3.50", logFile: s.log, log: () => {} };
	assert.equal(startGuard(guard), true);
	assert.ok(existsSync(previousBundle(s.app)));
	confirmStart(s.state, s.app);
	assert.equal(existsSync(s.file("pending")), false);
	for (let i = 0; i < 100 && existsSync(previousBundle(s.app)); i++) await new Promise((r) => setTimeout(r, 20));
	assert.deepEqual(readdirSync(s.apps), ["Guildie.app"]);
});

test("Restart to update: opens the new app and stops watching once it started well", posix, async () => {
	// The opened app: a good start.
	const s = setup({ onOpen: 'rm -f "$(dirname "$0")/../userData/update-state/pending"' });
	assert.equal(await s.swap({ relaunch: "1" }).done, 0);
	assert.equal(s.opened(), 1);
	assert.equal(markerOf(s.app), "new");
	assert.equal(existsSync(s.file("rejected")), false);
});

test("Restart to update: a new app that never starts well is rolled back", posix, async () => {
	const s = setup();
	assert.equal(await s.swap({ relaunch: "1" }).done, 1);
	assert.equal(markerOf(s.app), "old");
	assert.deepEqual(readdirSync(s.apps), ["Guildie.app"]);
	assert.equal(readFileSync(s.file("rejected"), "utf8"), "0.3.50\n");
	assert.equal(existsSync(s.file("pending")), false);
	assert.equal(s.opened(), 2); // the new one, then the old one again
	assert.match(s.logged(), /didn't start; went back/);
});

test("the old app stays when the update is missing or its signature is bad", posix, async () => {
	for (const [s, next] of [
		[setup(), "/nothing/Guildie.app"],
		[setup({ signature: "bad" }), undefined],
	] as const) {
		assert.equal(await s.swap({ next }).done, 1);
		assert.equal(markerOf(s.app), "old");
		assert.deepEqual(readdirSync(s.apps), ["Guildie.app"]);
		assert.equal(existsSync(s.file("pending")), false);
		assert.equal(existsSync(s.file("installing")), false);
		assert.match(s.logged(), /kept the old version/);
	}
});

test("Guildie opened during the swap waits, and opens once the update is in", posix, async () => {
	const s = setup();
	// Guildie, still quitting.
	const quitting = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
	const script = s.swap({ pid: quitting.pid });
	markInstalling(s.state, script.pid as number);
	assert.equal(installerRunning(s.state), true);
	const logged: string[] = [];
	assert.equal(
		startGuard({
			state: s.state,
			bundle: s.app,
			version: "0.3.49",
			logFile: s.log,
			log: (m) => void logged.push(String(m)),
		}),
		false,
	);
	assert.match(logged[0], /being installed/);
	assert.equal(markerOf(s.app), "old");
	assert.ok(existsSync(s.next)); // the update is still there for the script
	// Its next start is a good one.
	writeFileSync(
		join(s.root, "bin", "open"),
		`#!/bin/sh\necho "$@" >> "${s.root}/open.log"\nrm -f "${s.file("pending")}"\n`,
	);
	quitting.kill();
	assert.equal(await script.done, 0);
	assert.equal(markerOf(s.app), "new");
	assert.equal(s.opened(), 1);
	assert.equal(existsSync(s.file("reopen")), false);
});

test("a lock left by a script that's gone doesn't keep Guildie from starting", () => {
	const state = join(temp(), "update-state");
	const bundle = join(temp(), "Guildie.app");
	assert.equal(installerRunning(state), false);
	markInstalling(state, gonePid());
	assert.equal(installerRunning(state), false);
	// The pid belongs to someone else by now.
	markInstalling(state, process.pid);
	assert.equal(installerRunning(state), true);
	const old = new Date(Date.now() - 60 * 60_000);
	utimesSync(join(state, "installing"), old, old);
	assert.equal(installerRunning(state), false);
	assert.equal(startGuard({ state, bundle, version: "1.0.0", logFile: "x", log: () => {} }), true);
	assert.equal(existsSync(join(state, "installing")), false);
});

test("a new version that fails its first two starts goes back at the third", posix, async () => {
	const s = setup();
	assert.equal(await s.swap().done, 0);
	const spawned: string[][] = [];
	const guard = () =>
		startGuard({
			state: s.state,
			bundle: s.app,
			version: "0.3.50",
			logFile: s.log,
			log: () => {},
			pid: gonePid(),
			spawnScript: (script, args) => {
				spawned.push([script, ...args]);
				return undefined;
			},
		});
	assert.equal(guard(), true);
	assert.equal(guard(), true);
	assert.equal(spawned.length, 0);
	assert.equal(guard(), false);
	const [script, ...args] = spawned[0];
	assert.equal(readFileSync(script, "utf8"), ROLLBACK_SCRIPT);
	assert.equal(await s.start(ROLLBACK_SCRIPT, args).done, 0);
	assert.equal(markerOf(s.app), "old");
	assert.equal(readFileSync(s.file("rejected"), "utf8"), "0.3.50\n");
	assert.equal(s.opened(), 1);
	// The version before it starts as usual.
	assert.equal(startGuard({ state: s.state, bundle: s.app, version: "0.3.49", logFile: s.log, log: () => {} }), true);
});
