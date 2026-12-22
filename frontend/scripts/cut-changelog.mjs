#!/usr/bin/env node
// Cut the Unreleased section of CHANGELOG.md for an automatic release.
//
//   node frontend/scripts/cut-changelog.mjs --check
//   node frontend/scripts/cut-changelog.mjs 0.82.26
//
// --check exits 1 when Unreleased has no real change lines, so a release
// cannot go out without notes. With a version, it renames "## Unreleased" to
// "## v<version>" and puts a fresh empty Unreleased section on top.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const changelogPath = join(root, "CHANGELOG.md");
const args = process.argv.slice(2);
const version = (args.find(arg => !arg.startsWith("--")) || "").trim().replace(/^v/i, "");
const checkOnly = args.includes("--check");

const text = readFileSync(changelogPath, "utf8").replace(/\r\n/g, "\n");
const lines = text.split("\n");
const start = lines.findIndex(line => /^##\s+Unreleased\s*$/.test(line));
if (start === -1) {
  console.error('CHANGELOG.md has no "## Unreleased" section.');
  process.exit(1);
}

let end = lines.length;
for (let i = start + 1; i < lines.length; i += 1) {
  if (/^##\s+/.test(lines[i])) {
    end = i;
    break;
  }
}

const bodyLines = lines.slice(start + 1, end);
const hasContent = bodyLines.some(line => {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^#{1,6}\s/.test(trimmed)) return false;
  if (/^_?nothing yet\.?_?$/i.test(trimmed)) return false;
  return true;
});

if (!hasContent) {
  console.error('The "## Unreleased" section in CHANGELOG.md has no change items.');
  console.error("Write what is new, changed, or fixed before this release can run.");
  process.exit(1);
}

if (checkOnly) {
  console.log("Unreleased changelog section has release notes.");
  process.exit(0);
}

if (!version) {
  console.error("Usage: node frontend/scripts/cut-changelog.mjs [--check | <version>]");
  process.exit(1);
}

if (lines.some(line => new RegExp(`^##\\s+v?${version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`).test(line))) {
  console.error(`CHANGELOG.md already has a section for v${version}.`);
  process.exit(1);
}

const body = lines.slice(start + 1, end).join("\n").replace(/^\n+|\n+$/g, "");
const fresh = ["## Unreleased", "", "### New", "", "### Changed", "", "### Fixed", "", "", ""].join("\n");
const before = lines.slice(0, start).join("\n");
const after = lines.slice(end).join("\n");
const next = `${before}\n${fresh}## v${version}\n\n${body}\n\n${after}`.replace(/\n{3,}/g, "\n\n");
writeFileSync(changelogPath, next);
console.log(`CHANGELOG.md: Unreleased moved to v${version} and a fresh Unreleased section was added.`);
