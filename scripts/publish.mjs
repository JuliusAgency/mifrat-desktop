#!/usr/bin/env node
// Publishes a desktop release: copies desktop/ (the files git tracks) into a
// checkout of the public JuliusAgency/mifrat-desktop repository, commits,
// tags v<version> and pushes. That repository's free GitHub Actions build the
// Windows and Mac installers and publish the release (its .github/workflows
// are the ones in desktop/.github/workflows here).
//
// Usage, from the mifrat repository root, after bumping desktop/package.json:
//   node desktop/scripts/publish.mjs <path to a mifrat-desktop checkout> [--dry-run]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [mirror, flag] = process.argv.slice(2);
const dryRun = flag === "--dry-run";
if (!mirror) {
  console.error("usage: node desktop/scripts/publish.mjs <mifrat-desktop checkout> [--dry-run]");
  process.exit(2);
}
const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const root = git(process.cwd(), "rev-parse", "--show-toplevel");
const source = path.join(root, "desktop");
const target = path.resolve(mirror);
const { version } = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
const tag = `v${version}`;
const sha = git(root, "rev-parse", "--short", "HEAD");

if (git(root, "status", "--porcelain", "--", "desktop"))
  throw new Error("desktop/ has uncommitted changes: commit them first");
if (git(target, "remote", "get-url", "origin").search(/JuliusAgency\/mifrat-desktop(\.git)?$/) < 0)
  throw new Error(`${target} is not a checkout of JuliusAgency/mifrat-desktop`);
git(target, "fetch", "--tags", "origin");
if (git(target, "tag", "--list", tag)) throw new Error(`${tag} already exists: bump desktop/package.json`);
git(target, "checkout", "main");
git(target, "reset", "--hard", "origin/main");

// Mirror exactly: drop what is gone from desktop/, write what is there.
const files = git(root, "ls-files", "--", "desktop")
  .split("\n")
  .filter(Boolean)
  .map((file) => file.slice("desktop/".length));
for (const old of git(target, "ls-files").split("\n").filter(Boolean))
  if (!files.includes(old)) fs.rmSync(path.join(target, old), { force: true });
for (const file of files) {
  const to = path.join(target, file);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  // From git, not the disk: LF line endings and exactly what was committed.
  fs.writeFileSync(to, execFileSync("git", ["show", `HEAD:desktop/${file}`], { cwd: root }));
}

git(target, "add", "-A");
console.log(git(target, "status", "--short") || "(no file changes)");
if (dryRun) {
  console.log(`dry run: would commit, tag ${tag} and push`);
  process.exit(0);
}
git(target, "commit", "--allow-empty", "-m", `Mifrat desktop ${tag} (from mifrat ${sha})`);
git(target, "tag", tag);
git(target, "push", "origin", "main", tag);
console.log(`pushed ${tag}: https://github.com/JuliusAgency/mifrat-desktop/actions`);
