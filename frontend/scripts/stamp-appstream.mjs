// Keep the AppStream metainfo release version and date in step with the app
// version that the Linux build is producing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(
  fs.readFileSync(path.join(root, "src-tauri", "tauri.conf.json"), "utf8"),
).version;
const metainfo = path.join(root, "src-tauri", "appstream", "com.pasada.desktop.appdata.xml");
const today = new Date().toISOString().slice(0, 10);
const source = fs.readFileSync(metainfo, "utf8");
const updated = source.replace(
  /<release version="[^"]*" date="[^"]*"\/>/,
  `<release version="${version}" date="${today}"/>`,
);
if (updated === source && !source.includes(`<release version="${version}" date="${today}"/>`)) {
  throw new Error("Could not find the release line in the AppStream metainfo file.");
}
fs.writeFileSync(metainfo, updated);
console.log(`AppStream metainfo stamped for PASADA ${version}.`);
