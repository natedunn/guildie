#!/usr/bin/env node
// Cut a release of the Guildie app: `pnpm release 0.3.6` (add `--push` to
// push it). Turns CHANGELOG.md's "## Unreleased" into "## 0.3.6", bumps
// apps/desktop/package.json, commits "Release 0.3.6" and tags desktop-v0.3.6.
// When the addon changed since the last release but its `## Version` didn't,
// it bumps that too (the app only replaces players' copies by that version).
// Pushing the tag runs .github/workflows/desktop-release.yml, which builds the
// app for Windows, macOS and Linux and publishes them as the GitHub release
// installed apps update from, and deploys the MCP server Worker (apps/mcp).
//
// Run it on an up-to-date main with a clean tree. Maintainers only (main is
// protected; admins can push the release commit).

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const fail = (message) => {
	console.error(`release: ${message}`);
	process.exit(1);
};

const args = process.argv.slice(2);
const version = args.find((a) => !a.startsWith("--"));
const push = args.includes("--push");
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) fail("give the new version, e.g. pnpm release 0.3.6");

if (git("status", "--porcelain")) fail("the working tree has changes; commit or stash them first");
if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") fail("run it on main");
git("fetch", "--quiet", "origin", "main", "--tags");
if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main"))
	fail("main isn't the same as origin/main; pull first");
if (git("tag", "--list", `desktop-v${version}`)) fail(`desktop-v${version} already exists`);

const pkgPath = join(root, "apps/desktop/package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const parts = (v) => v.split(".").map(Number);
const [a, b] = [parts(version), parts(pkg.version)];
if (a[0] < b[0] || (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] <= b[2]))))
	fail(`${version} isn't newer than the current ${pkg.version}`);

const changelogPath = join(root, "CHANGELOG.md");
const changelog = readFileSync(changelogPath, "utf8");
const start = changelog.indexOf("## Unreleased\n");
if (start === -1) fail("CHANGELOG.md has no '## Unreleased' section");
const bodyStart = start + "## Unreleased\n".length;
const next = changelog.indexOf("\n## ", bodyStart);
const body = changelog.slice(bodyStart, next === -1 ? undefined : next + 1);
if (!/^- /m.test(body)) fail("'## Unreleased' has no entries; add what changed first");

// The app installs its bundled addon only over an older `## Version`, so addon
// changes under the same version never reach players (0.4.0 shipped that way).
const tocPath = "apps/addon/Guildie/Guildie.toc";
const tocVersion = (text) => text.match(/^## Version:\s*(\S+)/m)?.[1];
const lastTag = git("describe", "--tags", "--abbrev=0", "--match", "desktop-v*");
const toc = readFileSync(join(root, tocPath), "utf8");
const addonBefore = tocVersion(git("show", `${lastTag}:${tocPath}`));
const addonNow = tocVersion(toc);
const addonChanged = git("diff", "--name-only", lastTag, "HEAD", "--", "apps/addon/Guildie") !== "";
let addonBump;
if (addonChanged && addonNow === addonBefore) {
	if (!addonNow) fail(`${tocPath} has no '## Version'`);
	const [major, minor] = parts(addonNow);
	addonBump = `${major}.${minor + 1}.0`;
	writeFileSync(join(root, tocPath), toc.replace(/^(## Version:\s*)\S+/m, `$1${addonBump}`));
	console.log(`The addon changed since ${lastTag}: its version goes from ${addonNow} to ${addonBump}.`);
}

writeFileSync(
	changelogPath,
	`${changelog.slice(0, bodyStart)}\n## ${version}\n${body.replace(/^\n*/, "\n")}${next === -1 ? "" : changelog.slice(next + 1)}`,
);
pkg.version = version;
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, "\t")}\n`);

git("add", "CHANGELOG.md", "apps/desktop/package.json", ...(addonBump ? [tocPath] : []));
git("commit", "-m", `Release ${version}`);
git("tag", `desktop-v${version}`);
console.log(`Committed "Release ${version}" and tagged desktop-v${version}.`);

if (push) {
	git("push", "origin", "main");
	git("push", "origin", `desktop-v${version}`);
	console.log("Pushed. The Desktop release workflow builds and publishes it (Windows, macOS, Linux):");
	console.log(
		"  gh run watch $(gh run list --workflow desktop-release.yml --limit 1 --json databaseId -q '.[0].databaseId')",
	);
} else {
	console.log(`Push when ready: git push origin main && git push origin desktop-v${version}`);
}
