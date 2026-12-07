# Releasing PASADA

*Current version: 0.82.14 (November 20, 2026). The version record and the
software counts are listed in `CURRENT_STATE.md` in the repository root.*

A release ships **two signed platforms**: Windows (NSIS installer, plus MSI)
and Linux (AppImage, plus the `.AppImage.tar.gz` updater bundle). The Word
document pipeline only works on Windows, so nothing on the Linux machine is
exercised by the Linux job beyond packaging; that is fine because both jobs
ship the same signed Python sidecar built by the same spec.

There are two ways to get a release out:

1. **CI (both platforms):** push to `main`. `release.yml` runs five jobs:
   `verify` (lint, typecheck, vitest, next build, pytest, Playwright, and the
   version guard), `prepare` (bump, stamp all four version fields, tag),
   `release-windows` (signed NSIS/MSI), `release-linux` (signed AppImage and
   AppImage updater bundle), and `publish` (one `latest.json` covering both
   platforms, then the GitHub Release). This is the routine path.
2. **By hand:** when CI is unavailable or you need a specific build, the steps
   below are what CI runs, in the same order.

Either way the in-app updater reads the same endpoint, so the manual path must
produce byte-identical artifacts to CI's.

That endpoint is
`https://github.com/Meseten/PASADA/releases/latest/download/latest.json`, so a
release is not finished until that file is attached to a GitHub Release. If it
is missing or its `version` is not greater than the installed app's, every
office machine's *Check for Updates* silently reports "up to date".

`latest.json` carries a signed entry for **each** platform:

| Key | File | Built by |
|-----|------|----------|
| `windows-x86_64` | `PASADA_<ver>_x64-setup.exe` (or the `.msi`) | `release-windows` |
| `linux-x86_64` | `PASADA_<ver>_amd64.AppImage.tar.gz` | `release-linux` |

The `publish` job calls `frontend/scripts/build-latest-json.mjs` with
`--require windows-x86_64 --require linux-x86_64`, so a release cannot go out
with one platform silently missing. That mistake is invisible in the UI: the
other OS just says "up to date" forever.

## 1. Bump the version

(Skip this on the CI path — it stamps the version for you.) Four places must
agree. Pick the next version by hand (PATCH for fixes, MINOR for features,
MAJOR for breaking changes):

| File | Field |
|------|-------|
| `frontend/src-tauri/tauri.conf.json` | `"version"` |
| `frontend/src-tauri/Cargo.toml` | `version = "..."` |
| `frontend/src/app/settings/page.tsx` | `const APP_VERSION = "..."` |
| `.github/version.txt` | whole line (record of the current release) |

The installer filename, the About page, and the update manifest all read these
values; a mismatch makes the updater consider the new build "already
installed". `npm run check:versions` (CI: the `verify` job and again after
stamping) fails when the four disagree.

## 2. Build the Python sidecar (ONEDIR folder)

```bash
cd backend
pip install -r requirements.txt
pyinstaller --clean --noconfirm pasada-backend.spec
mkdir -p ../frontend/src-tauri/backend
cp -r dist/pasada-backend/. ../frontend/src-tauri/backend/
```

The build is ONEDIR. `dist/pasada-backend/` holds `pasada-backend.exe` plus an
`_internal/` folder, and the whole folder is what ships. `tauri.conf.json`
lists it under `bundle.resources` as `backend/`, and `src-tauri/src/lib.rs`
launches `backend/pasada-backend(.exe)` from the resource directory, falling
back to the folder beside the executable during local runs. The spec carries
both `.docx` templates and every hidden import the engine needs (uvicorn,
passlib/bcrypt, jose, pypdf, psutil, multipart, and the Windows-only
`pythoncom` / `win32com` that make Word-rendered PDFs work), so no
`--hidden-import` list belongs on the command line.

ONEDIR is deliberate. The earlier onefile build self-extracted roughly 106 MB
into a temporary folder on every launch, which measured as the dominant part of
cold boot on the office machine; a folder unpacks once at install time. CI uses
this same spec and the same copy step (`.github/workflows/release.yml`, "Build
Python Backend (onedir)"), so the manual path and CI produce the same layout.

## 3. Build and sign the Tauri app

```bash
cd frontend
npm install
set TAURI_SIGNING_PRIVATE_KEY=<key file contents>
set TAURI_SIGNING_PRIVATE_KEY_PASSWORD=<passphrase>
npm run tauri build
```

(`export` instead of `set` under Git Bash.) The updater refuses unsigned
bundles, so the signing env vars are mandatory — without them the build
succeeds but produces no `.sig` files and step 4 fails.

Output lands in `frontend/src-tauri/target/release/bundle/`:

- `nsis/PASADA_<ver>_x64-setup.exe` (+ `.sig`) — new installs **and** the
  updater bundle (Tauri v2 `createUpdaterArtifacts: true` re-uses the
  installer; there is no `.zip`).
- `msi/PASADA_<ver>_x64_en-US.msi` (+ `.sig`) — alternative installer.

On Linux the same command with the AppImage target produces the other half:

```bash
cd frontend
export TAURI_SIGNING_PRIVATE_KEY=<key file contents>
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=<passphrase>
npm run tauri build -- --bundles appimage
# or, on a machine where Tauri's own final packaging step needs a hand:
bash scripts/build-linux-appimage.sh
```

Output in `frontend/src-tauri/target/release/bundle/appimage/`:

- `PASADA_<ver>_amd64.AppImage` (+ `.sig`) — what a person downloads.
- `PASADA_<ver>_amd64.AppImage.tar.gz` (+ `.sig`): what the updater
  downloads and swaps in. Tauri writes both when its bundling step completes
  (`createUpdaterArtifacts: true`). On this machine bundling stops earlier at
  linuxdeploy (see `docs/TESTING_ON_LINUX.md`), so the same two operations are
  run on the finished AppImage:

  ```bash
  cd frontend/src-tauri/target/release/bundle/appimage
  tar czf PASADA_<ver>_amd64.AppImage.tar.gz PASADA_<ver>_amd64.AppImage
  npx tauri signer sign -f <key file> -p <passphrase> \
    PASADA_<ver>_amd64.AppImage.tar.gz
  ```

  The tarball must hold the AppImage under its plain file name, which the
  command above does, or the swap after download has nothing to install.

The sidecar folder must be copied into `frontend/src-tauri/backend/` before
either build, exactly as step 2 does, or the previous engine ships inside the
new installer.

## 4. Generate `latest.json`

Collect every signed asset from both platforms into one folder and let the
shared script build the manifest. CI uses this exact command, so a manual
release cannot drift from CI's.

```bash
mkdir -p release-assets
cp frontend/src-tauri/target/release/bundle/nsis/*.exe*     release-assets/
cp frontend/src-tauri/target/release/bundle/msi/*.msi*      release-assets/
cp frontend/src-tauri/target/release/bundle/appimage/*.AppImage* release-assets/

VERSION=<the version stamped in step 1> \
  node frontend/scripts/build-latest-json.mjs release-assets "$VERSION" \
    --require windows-x86_64 --require linux-x86_64
```

The script refuses to write a manifest that names a missing file, a file with
no `.sig`, or an empty signature, and prints the result so the URLs can be
checked. The download URLs must match the release tag **exactly**
(`v<version>`), or the updater 404s on every office machine.

## 5. Publish the GitHub Release

Upload the installers, their `.sig` files, **and** `latest.json` to a release
tagged `v<version>`. With the GitHub CLI:

```bash
gh release create "v$VERSION" --title "PASADA v$VERSION" release-assets/*
```

or by hand: GitHub → releases → Draft a new release → attach the files.

**Upload each file exactly once.** Re-uploading `latest.json` over an existing
asset fails with `update-a-release-asset ... Not Found` (hit in v0.82.3); if
that happens, delete the release and recreate it.

## 6. Verify before telling the office

1. The release page shows the installers, signatures, and `latest.json`.
2. On a machine with the **previous** version installed: Settings → General →
   App Updates → *Check for Updates* finds, downloads, verifies, and restarts
   into the new version. Do this on **both** operating systems you released
   for; a manifest entry that exists but is not installable looks identical to
   a working update until the button is pressed.
3. Data survives: the SQLite database lives in the platform data dir, outside
   the install directory, so the update never touches records.
4. Linux: the downloaded `AppImage.tar.gz` replaces the running AppImage and
   PASADA restarts. If the office runs the AppImage from a read-only location
   (a mounted share), the updater fails with a signature or write error; that
   is the one case to install by hand from the release page.

## Version numbering

| Bump | When |
|------|------|
| PATCH `0.82.15` | fixes |
| MINOR `0.83.0` | feature set |
| MAJOR `1.0.0` | breaking changes |

## Troubleshooting

| Symptom | Cause and fix |
|---------|---------------|
| Build succeeds but step 4 says "No signed updater artifacts" | Signing env vars were unset — no `.sig` files exist. Rebuild step 3 with them set; never hand-craft `.sig` files. |
| `A public key has been found, but no private key` | `TAURI_SIGNING_PRIVATE_KEY` missing or empty at build time. Paste the private key file contents (starts with `untrusted comment: minisign encrypted secret key`), not the `.pub` file. |
| App starts but the backend never answers | The `backend/` folder is missing from the bundle, or the executable inside it is not named `pasada-backend.exe`. Rebuild step 2 (ONEDIR folder, copied whole) and confirm `bundle.resources` still lists `backend/`. |
| `checksum error` during update | Installer and `.sig` on the release page are from different builds. Rebuild and re-upload the pair; never hand-swap files. |
| *Check for Updates* says up to date though a newer release exists | Installed version ≥ manifest version — the stamped versions in step 1 disagreed. Fix the stamp and re-release. |
| Office machine never sees any release | `latest.json` missing from the release, or not the "latest" release. The endpoint is `releases/latest/download/latest.json`. |
