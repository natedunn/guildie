// macOS self-update, the part that replaces Guildie.app (src/mac-updater.ts
// downloads and checks the update). A detached /bin/sh script does it, since
// the app can't replace itself while it runs:
//
// 1. Wait until nothing runs from Guildie.app any more.
// 2. Move the new app next to it, check its signature once more, move the old
//    one aside (.Guildie-previous.app) and the new one in.
// 3. After "Restart to update", open it and wait for its first good start
//    (confirmStart, from main.ts). If it dies before that, put the old one back.
//
// The old app is kept until that first good start. After a plain quit nobody
// watches the next start, so the new version counts its own (startGuard, first
// thing in main.ts) and goes back after two that never got there.
//
// Both sides talk through small files in userData/update-state:
//   installing  the script's pid while it's swapping: an app opened then says
//               "reopen" and quits, instead of running from a bundle that's
//               about to be replaced
//   reopen      someone opened Guildie meanwhile: open it when done
//   pending     the version just installed, until its first good start
//   attempts    how many times that version was started so far
//   rejected    a version that was rolled back, not to be installed again
//
// No Electron import: the tests run it under plain Node.

import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Log } from "@guildie/sync";

/** The previous Guildie.app, next to the current one until the new version's first good start. */
export const previousBundle = (bundle: string) => join(dirname(bundle), ".Guildie-previous.app");

/** Starts of a new version that never became a good start before it's rolled back. */
const MAX_FAILED_STARTS = 2;
/** A swap takes seconds; a lock older than this belongs to a script that's gone. */
const LOCK_MAX_AGE_MS = 15 * 60_000;

// What both scripts start with; they set pid, app, log, state and version first.
const SCRIPT_COMMON = `
dir=$(dirname "$app")
old="$dir/.Guildie-previous.app"
say() { printf '[%s] Update: %s\\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" >> "$log" 2>/dev/null; }
lock() { mkdir -p "$state"; echo $$ > "$state/installing"; }
unlock() { rm -f "$state/installing"; }
running() { ps -axww -o comm= | grep -F "$app/Contents/" >/dev/null 2>&1; }
wait_for_quit() {
	n=0
	while { [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; } || running; do
		n=$((n + 1))
		[ "$n" -ge 600 ] && return 1
		sleep 0.2
	done
	return 0
}
rollback() {
	lock
	bad="$dir/.Guildie-bad.app"
	rm -rf "$bad"
	if [ -d "$old" ] && mv "$app" "$bad"; then
		if mv "$old" "$app"; then
			printf '%s\\n' "$version" > "$state/rejected"
			rm -rf "$bad"
			say "$version didn't start; went back to the version before it"
		else
			mv "$bad" "$app"
			say "$version didn't start, and the version before it couldn't be put back"
		fi
	else
		say "$version didn't start, and there's no version to go back to"
	fi
	rm -f "$state/pending" "$state/attempts" "$state/reopen"
	unlock
	open -n "$app" || say "couldn't open $app"
}
`;

/**
 * `sh install.sh <pid> <app> <new app> <relaunch 1|0> <log file> <state dir>
 * <version> <code requirement, or empty>`.
 */
export const SWAP_SCRIPT = `#!/bin/sh
pid="$1"; app="$2"; new="$3"; relaunch="$4"; log="$5"; state="$6"; version="$7"; requirement="$8"
${SCRIPT_COMMON}
stage="$dir/.Guildie-update.app"
# Opens Guildie again after a restart to update, or if someone tried to meanwhile.
finish() {
	unlock
	[ "$relaunch" = 1 ] || sleep 0.5
	if [ "$relaunch" = 1 ] || [ -e "$state/reopen" ]; then
		rm -f "$state/reopen"
		open -n "$app" || say "couldn't open $app"
		return 0
	fi
	return 1
}
keep_old() { say "$1; kept the old version"; rm -rf "$stage"; rm -f "$state/pending"; finish; exit 1; }
lock
if ! wait_for_quit; then
	say "Guildie didn't quit in 2 minutes; the update wasn't installed"
	rm -f "$state/reopen"; unlock; exit 1
fi
rm -rf "$stage" "$old"
mv "$new" "$stage" || keep_old "couldn't move the update next to $app"
xattr -dr com.apple.quarantine "$stage" 2>/dev/null || true
if [ -n "$requirement" ]; then
	/usr/bin/codesign --verify --deep --strict -R "$requirement" "$stage" || keep_old "the update's signature doesn't check out"
else
	/usr/bin/codesign --verify --deep --strict "$stage" || keep_old "the update's signature doesn't check out"
fi
# The copy above can take a while: nothing may have started from the app since.
wait_for_quit || keep_old "Guildie was opened again"
rm -f "$state/attempts" "$state/rejected"
printf '%s\\n' "$version" > "$state/pending" || keep_old "couldn't write to $state"
mv "$app" "$old" || keep_old "couldn't move $app aside"
if ! mv "$stage" "$app"; then
	mv "$old" "$app" || say "couldn't put $app back; it's at $old"
	keep_old "couldn't move the update into $app"
fi
say "installed $version into $app"
finish || exit 0
# Its first good start removes "pending" (confirmStart). Gone for 15 seconds in
# a row before that: it didn't start.
gone=0; n=0
while [ -e "$state/pending" ]; do
	sleep 1
	n=$((n + 1))
	if running; then gone=0; else gone=$((gone + 1)); fi
	if [ "$gone" -ge 15 ]; then rollback; exit 1; fi
	[ "$n" -ge 180 ] && exit 0
done
exit 0
`;

/** `sh rollback.sh <pid> <app> <log file> <state dir> <version>`: the previous app back in place, then open it. */
export const ROLLBACK_SCRIPT = `#!/bin/sh
pid="$1"; app="$2"; log="$3"; state="$4"; version="$5"
${SCRIPT_COMMON}
lock
if ! wait_for_quit; then say "Guildie didn't quit; $version stays"; unlock; exit 1; fi
rollback
`;

/** Runs a script on its own, outliving the app; its pid. */
export const detached = (script: string, args: string[]): number | undefined => {
	const child = spawn("/bin/sh", [script, ...args], { detached: true, stdio: "ignore" });
	child.unref();
	return child.pid;
};

const read = (file: string) => {
	try {
		return readFileSync(file, "utf8").trim() || undefined;
	} catch {
		return undefined;
	}
};

const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === "EPERM";
	}
};

/** Marks a swap as under way from the moment its script starts, before the script says so itself. */
export function markInstalling(state: string, pid: number) {
	mkdirSync(state, { recursive: true });
	writeFileSync(join(state, "installing"), `${pid}\n`);
}

/** Whether a swap script is at work on this app right now. */
export function installerRunning(state: string): boolean {
	const file = join(state, "installing");
	const pid = Number(read(file));
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		if (Date.now() - statSync(file).mtimeMs > LOCK_MAX_AGE_MS) return false;
	} catch {
		return false;
	}
	return alive(pid);
}

/** The version that was rolled back on this computer, if any. */
export const rejectedVersion = (state: string) => read(join(state, "rejected"));

/**
 * Deletes the previous app, in the background. With rm, not node:fs: Electron's
 * fs takes the app.asar inside for a folder and leaves it. Renamed first, so a
 * swap that starts meanwhile has the name to itself.
 */
function dropPrevious(bundle: string) {
	const trash = join(dirname(bundle), `.Guildie-trash-${process.pid}.app`);
	try {
		renameSync(previousBundle(bundle), trash);
	} catch {
		return; // none there
	}
	execFile("/bin/rm", ["-rf", trash], () => {});
}

export type StartGuardOptions = {
	state: string;
	bundle: string;
	/** The running version. */
	version: string;
	logFile: string;
	log: Log;
	pid?: number;
	spawnScript?: typeof detached;
};

/**
 * First thing at start. False when this start must end now: an update is
 * being put in place (it opens Guildie when done), or this version already
 * failed to start twice and is being replaced by the one before it.
 */
export function startGuard(o: StartGuardOptions): boolean {
	const file = (name: string) => join(o.state, name);
	if (installerRunning(o.state)) {
		writeFileSync(file("reopen"), "");
		o.log("An update is being installed: Guildie opens again once it's in");
		return false;
	}
	rmSync(file("installing"), { force: true });
	rmSync(file("reopen"), { force: true });

	if (read(file("pending")) !== o.version) {
		// Nothing pending, or this isn't the version that was installed (a swap
		// cut short, or another copy put in by hand): nothing to watch.
		rmSync(file("pending"), { force: true });
		rmSync(file("attempts"), { force: true });
		dropPrevious(o.bundle);
		return true;
	}
	const attempts = Number(read(file("attempts"))) || 0;
	if (attempts >= MAX_FAILED_STARTS && existsSync(previousBundle(o.bundle))) {
		o.log(`Update: ${o.version} didn't start properly ${attempts} times; going back to the version before it`);
		const script = file("rollback.sh");
		writeFileSync(script, ROLLBACK_SCRIPT, { mode: 0o755 });
		const pid = (o.spawnScript ?? detached)(script, [
			String(o.pid ?? process.pid),
			o.bundle,
			o.logFile,
			o.state,
			o.version,
		]);
		if (pid) markInstalling(o.state, pid);
		return false;
	}
	writeFileSync(file("attempts"), `${attempts + 1}\n`);
	return true;
}

/** This version started and works: the one before it isn't needed any more. */
export function confirmStart(state: string, bundle: string) {
	if (!existsSync(join(state, "pending"))) return;
	rmSync(join(state, "pending"), { force: true });
	rmSync(join(state, "attempts"), { force: true });
	dropPrevious(bundle);
}
