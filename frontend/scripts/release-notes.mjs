#!/usr/bin/env node
// Print the CHANGELOG.md section for one version, for the GitHub Release body.
//
//   node frontend/scripts/release-notes.mjs 0.82.22 > release-notes.md
//
// Exits non-zero when the section is missing or empty, so a release cannot go
// out without a description of what is new, changed, and fixed.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const changelogPath = join(root, "CHANGELOG.md");
const rawVersion = (process.argv[2] || "").trim().replace(/^v/i, "");

if (!rawVersion) {
  console.error("Usage: node frontend/scripts/release-notes.mjs <version>");
  process.exit(1);
}
if (!existsSync(changelogPath)) {
  console.error("CHANGELOG.md not found. Every release needs a changelog section.");
  process.exit(1);
}

const lines = readFileSync(changelogPath, "utf8").split(/\r?\n/);
const heading = new RegExp(`^##\\s+v?${rawVersion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);
const start = lines.findIndex(line => heading.test(line));

if (start === -1) {
  console.error(`No "## v${rawVersion}" section in CHANGELOG.md.`);
  console.error(`Add one with New, Changed, and Fixed items before releasing v${rawVersion}.`);
  process.exit(1);
}

let end = lines.length;
for (let i = start + 1; i < lines.length; i += 1) {
  if (/^##\s+/.test(lines[i])) {
    end = i;
    break;
  }
}

const body = lines.slice(start + 1, end).join("\n").trim();
if (!body) {
  console.error(`The "## v${rawVersion}" section in CHANGELOG.md is empty.`);
  process.exit(1);
}

console.log(body);
