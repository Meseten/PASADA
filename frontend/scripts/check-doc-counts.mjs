#!/usr/bin/env node
// Fails when the numbers in CURRENT_STATE.md drift from the tree.
//
// Every row in that table has a "How measured" column. This script measures
// the rows that can be counted from files and from pytest's collection, so a
// release can never ship with docs that claim the wrong test counts, a stale
// version, or a stale main.py line count.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const backendDir = join(root, "backend");
const frontendSrc = join(root, "frontend", "src");

function fail(lines) {
  console.error("Doc counts are stale:");
  for (const line of lines) console.error(`  ${line}`);
  console.error("Update CURRENT_STATE.md (and the copies in README/AUDIT/docs) before releasing.");
  process.exit(1);
}

const state = readFileSync(join(root, "CURRENT_STATE.md"), "utf8");
const rows = new Map();
for (const line of state.split(/\r?\n/)) {
  if (!line.startsWith("|")) continue;
  const cells = line.split("|").slice(1, -1).map(c => c.trim());
  if (cells.length >= 2) rows.set(cells[0], cells[1]);
}

const errors = [];

function findRow(label) {
  for (const [key, value] of rows) {
    if (key.startsWith(label)) return value;
  }
  errors.push(`CURRENT_STATE.md has no "${label}" row`);
  return "";
}

// Application version.
const version = JSON.parse(readFileSync(join(root, "frontend/src-tauri/tauri.conf.json"), "utf8")).version;
const versionRow = findRow("Application version");
if (versionRow && versionRow !== version) {
  errors.push(`Application version row says ${versionRow}, tauri.conf.json says ${version}`);
}

// Backend tests: collected, test functions, files.
const testFiles = readdirSync(join(backendDir, "tests"))
  .filter(name => /^test_.*\.py$/.test(name));
let testFunctions = 0;
for (const name of testFiles) {
  const text = readFileSync(join(backendDir, "tests", name), "utf8");
  testFunctions += (text.match(/^def test_/gm) || []).length;
}
const python = process.env.PASADA_PYTHON
  || (existsSync(join(backendDir, "venv", "bin", "python"))
    ? join(backendDir, "venv", "bin", "python")
    : (process.platform === "win32" ? "python" : "python3"));
const collect = spawnSync(python, ["-m", "pytest", "--collect-only", "-q"], {
  cwd: backendDir, encoding: "utf8",
});
const collectedMatch = `${collect.stdout || ""}\n${collect.stderr || ""}`
  .match(/(\d+)\s+tests?\s+collected/);
if (collect.status !== 0 || !collectedMatch) {
  errors.push(`pytest --collect-only failed: ${(collect.stderr || collect.stdout || "").trim().split(/\r?\n/).slice(-3).join(" ")}`);
} else {
  const collected = Number(collectedMatch[1]);
  const backendRow = findRow("Backend tests");
  const m = backendRow.match(/^([\d,]+) collected, ([\d,]+) test functions, ([\d,]+) files?$/);
  if (!m) {
    errors.push(`Backend tests row has an unexpected shape: "${backendRow}"`);
  } else {
    const expected = [collected, testFunctions, testFiles.length];
    const found = m.slice(1, 4).map(v => Number(v.replace(/,/g, "")));
    const labels = ["collected", "test functions", "files"];
    expected.forEach((value, i) => {
      if (found[i] !== value) errors.push(`Backend tests ${labels[i]}: doc says ${found[i]}, tree has ${value}`);
    });
  }
}

// Frontend tests: number and files (same regex the repo uses to count them).
function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
const frontendFiles = walk(frontendSrc, []);
let frontendTests = 0;
for (const file of frontendFiles) {
  const text = readFileSync(file, "utf8");
  frontendTests += (text.match(/^\s*(?:it|test)(?:\.each\([^)]*\))?\(/gm) || []).length;
}
const frontendRow = findRow("Frontend tests");
const fm = frontendRow.match(/^([\d,]+), in ([\d,]+) files?$/);
if (!fm) {
  errors.push(`Frontend tests row has an unexpected shape: "${frontendRow}"`);
} else {
  if (Number(fm[1].replace(/,/g, "")) !== frontendTests) {
    errors.push(`Frontend tests: doc says ${fm[1]}, tree has ${frontendTests}`);
  }
  if (Number(fm[2].replace(/,/g, "")) !== frontendFiles.length) {
    errors.push(`Frontend test files: doc says ${fm[2]}, tree has ${frontendFiles.length}`);
  }
}

// Backend production code: total lines across the 8 modules, and main.py lines.
const modules = ["main.py", "sync_engine.py", "doc_generator.py", "ml_engine.py",
  "database.py", "backup_crypto.py", "extractor.py", "route_seed_data.py"];
const lineCount = file => readFileSync(join(backendDir, file), "utf8").split(/\r?\n/).length - 1;
const totalLines = modules.reduce((sum, file) => sum + lineCount(file), 0);
const mainLines = lineCount("main.py");
const codeRow = findRow("Backend production code");
const cm = codeRow.match(/^([\d,]+) lines across (\d+) modules \(`main\.py` ([\d,]+) lines\)$/);
if (!cm) {
  errors.push(`Backend production code row has an unexpected shape: "${codeRow}"`);
} else {
  if (Number(cm[1].replace(/,/g, "")) !== totalLines) {
    errors.push(`Backend production code: doc says ${cm[1]}, tree has ${totalLines}`);
  }
  if (Number(cm[2]) !== modules.length) {
    errors.push(`Backend production modules: doc says ${cm[2]}, tree has ${modules.length}`);
  }
  if (Number(cm[3].replace(/,/g, "")) !== mainLines) {
    errors.push(`main.py lines: doc says ${cm[3]}, tree has ${mainLines}`);
  }
}

if (errors.length) fail(errors);
console.log(`Docs match the tree: version ${version}, ${testFunctions} test functions `
  + `(${collectedMatch[1]} collected) in ${testFiles.length} files, `
  + `${frontendTests} frontend tests in ${frontendFiles.length} files, `
  + `${totalLines} backend lines (main.py ${mainLines}).`);
