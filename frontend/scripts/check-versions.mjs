#!/usr/bin/env node
// Fails when the four places that carry the app version disagree.
//
// The updater compares the installed version against latest.json. If the
// installer says 0.83.1 and the manifest says 0.83.0, every office machine is
// told it is already current and never updates. That silent mismatch is what
// this guard exists to prevent, so it runs in CI before anything is built.
//
// frontend/package.json is deliberately NOT part of the check: it is the
// private workspace package, not the shipped app.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Not import.meta.dirname: the office machines and older Node releases still
// run this, and only Node 20.11+ has that property.
const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

const tauri = JSON.parse(read("frontend/src-tauri/tauri.conf.json")).version;
const cargo = read("frontend/src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1];
const settings = read("frontend/src/app/settings/page.tsx").match(/const APP_VERSION = "([^"]+)"/)?.[1];
const recorded = read(".github/version.txt").trim();

const found = {
  "frontend/src-tauri/tauri.conf.json": tauri,
  "frontend/src-tauri/Cargo.toml": cargo,
  "frontend/src/app/settings/page.tsx": settings,
  ".github/version.txt": recorded,
};

const versions = new Set(Object.values(found));
if (versions.size !== 1 || !tauri) {
  console.error("PASADA versions disagree:");
  for (const [file, version] of Object.entries(found)) {
    console.error(`  ${version || "(missing)"}  ${file}`);
  }
  console.error("Stamp the same version in all four places before releasing.");
  process.exit(1);
}

console.log(`Version ${tauri} agrees in all four files.`);
