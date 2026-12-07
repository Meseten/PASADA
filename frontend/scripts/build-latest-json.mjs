#!/usr/bin/env node
// Builds latest.json, the file every installed copy of PASADA reads to decide
// whether an update exists. CI and the manual Windows/Linux paths both call
// this, so the published manifest cannot drift from the artifacts.
//
//   node frontend/scripts/build-latest-json.mjs <assets-dir> <version> \
//     [--require <platform> ...]
//
// Each platform entry points at the signed installer the updater downloads:
//   windows-x86_64  ...-setup.exe  (or .msi)          + .sig
//   linux-x86_64    ...AppImage.tar.gz                + .sig
//
// The script refuses to write a manifest that names a file which is missing,
// unsigned, or whose URL would 404, because that turns "update available" into
// a broken button on every office machine.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [assetsDir, version, ...flags] = process.argv.slice(2);
if (!assetsDir || !version) {
  console.error("usage: build-latest-json.mjs <assets-dir> <version> [--require platform]");
  process.exit(2);
}

const required = [];
for (let i = 0; i < flags.length; i += 1) {
  if (flags[i] === "--require") required.push(flags[++i]);
}

const files = readdirSync(assetsDir);
const repository = "https://github.com/Meseten/PASADA/releases/download";

function entry(name) {
  const path = join(assetsDir, name);
  const signaturePath = `${path}.sig`;
  if (!existsSync(path) || statSync(path).size === 0) {
    throw new Error(`release asset is missing or empty: ${name}`);
  }
  if (!existsSync(signaturePath)) {
    throw new Error(`release asset has no .sig signature: ${name} (build with TAURI_SIGNING_PRIVATE_KEY set)`);
  }
  const signature = readFileSync(signaturePath, "utf8").trim();
  if (!signature) throw new Error(`signature file is empty: ${basename(signaturePath)}`);
  return { signature, url: `${repository}/v${version}/${name}` };
}

function pick(predicate, description) {
  const name = files
    .filter((file) => predicate(file) && !file.endsWith(".sig"))
    .sort()[0];
  if (!name) return null;
  try {
    return entry(name);
  } catch (error) {
    throw new Error(`${description}: ${error.message}`);
  }
}

const platforms = {};

const windows = pick((f) => f.endsWith("x64-setup.exe"), "windows installer")
  || pick((f) => f.endsWith(".msi"), "windows installer");
if (windows) platforms["windows-x86_64"] = windows;

const linux = pick((f) => f.endsWith(".AppImage.tar.gz"), "linux updater bundle");
if (linux) platforms["linux-x86_64"] = linux;

for (const platform of required) {
  if (!platforms[platform]) {
    console.error(`No signed updater artifact found for ${platform} in ${assetsDir}.`);
    console.error("Files present:");
    for (const file of files) console.error(`  ${file}`);
    process.exit(1);
  }
}

if (Object.keys(platforms).length === 0) {
  console.error(`No signed updater artifacts found in ${assetsDir}.`);
  process.exit(1);
}

const manifest = {
  version,
  notes: `PASADA v${version}`,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  platforms,
};

const out = join(assetsDir, "latest.json");
writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
console.log(`Wrote ${out}`);
