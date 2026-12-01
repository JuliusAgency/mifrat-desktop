// Prints a release's notes: the version's section of CHANGELOG.md, then the
// download links. The release workflow (.github/workflows/release.yml) uses it.
// Usage: node scripts/release-notes.mjs 1.2.1
import { readFileSync } from "node:fs";

const DOWNLOADS =
  "**Download:** Windows: `Mifrat-Setup.exe` · Mac (Apple Silicon): `Mifrat-mac-arm64.dmg` · Mac (Intel): `Mifrat-mac-x64.dmg`. Installed apps update by themselves.";

/** The text under `## <version>`, up to the next `## ` heading. */
function sectionFor(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${version}`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
}

const version = process.argv[2];
if (version) {
  const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const section = sectionFor(changelog, version);
  console.log(section ? `${section}\n\n${DOWNLOADS}` : DOWNLOADS);
}
