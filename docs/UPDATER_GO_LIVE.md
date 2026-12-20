# PASADA UPDATER — GO-LIVE AND OPERATIONS RUNBOOK

*Re-verified December 6, 2026: the repository is **public** (`https://github.com/Meseten/PASADA`
answers 200), and the updater manifest is reachable at
`https://github.com/Meseten/PASADA/releases/latest/download/latest.json`
(302 to the asset, then 200). The newest published release when this was re-verified was **v0.82.16** and
its manifest carried **only** `windows-x86_64`. Check
`https://github.com/Meseten/PASADA/releases/latest` for the current one before
a go-live.*

This document records what the update pipeline is, what is verified, and what
still has to happen before a Linux office machine can update itself.

## What exists and works today

- Every push to `main` releases. `.github/workflows/release.yml` runs five
  jobs: `verify` (version guard, release-notes check, lint, typecheck, vitest,
  next build, pytest, Playwright), `prepare` (bump, stamp all four version
  files and `Cargo.lock`, cut the notes from `CHANGELOG.md`, tag),
  `release-windows` (signed NSIS + MSI), `release-linux` (signed AppImage and
  the `.AppImage.tar.gz` updater bundle), and `publish` (one `latest.json`,
  then the GitHub Release with that version's notes).
- `latest.json` is built by `frontend/scripts/build-latest-json.mjs`. The
  publish job calls it with `--require windows-x86_64 --require linux-x86_64`,
  so a release cannot go out with one platform silently missing. Each entry
  points at a signed artifact and embeds that artifact's minisign signature.
- The manifest endpoint and the minisign public key live in
  `frontend/src-tauri/tauri.conf.json` (`plugins.updater`).
  `createUpdaterArtifacts: true` produces the `.sig` sidecars the manifest
  embeds. On Linux the updater artifact is `PASADA_<ver>_amd64.AppImage.tar.gz`
  (plus `.sig`), not the bare `.AppImage`. On a machine where Tauri's bundling
  step stops at linuxdeploy,   `build:linux` produces only the AppImage, so the
  tarball is made and signed with `tar` plus `npx tauri signer sign` as
  `RELEASE.md` step 3 describes. Without that step the manifest has no
  `linux-x86_64` entry, and the publish job's `--require linux-x86_64` check
  refuses to write it.
- The app side is complete: `check_for_app_update` (version probe only, never
  downloads), `prepare_app_update` (background download plus signature
  verification, cached for install), and `install_app_update` in
  `frontend/src-tauri/src/lib.rs`, driven by the Settings ▸ App Updates card
  (`src/app/settings/UpdateCard.tsx`). `install_app_update` stops the bundled
  engine and waits for it to exit before running the installer: on Windows the
  updater launches the installer and then exits the app itself, so the normal
  shutdown handler never runs, and the running `backend\pasada-backend.exe`
  would otherwise keep the files the installer needs to replace.
- Four version fields must agree: `tauri.conf.json`, `Cargo.toml`,
  `APP_VERSION` on the settings page, and `.github/version.txt`.
  `npm run check:versions` fails when they do not, and CI runs it before
  anything is built and again after stamping. `npm run` has `check:versions`
  for local runs.

## The one remaining gap: no Linux package in the newest release

The v0.82.16 release was published by the previous workflow, which built
Windows only. Its `latest.json` therefore has a single `platforms` key:

```json
{ "platforms": { "windows-x86_64": { "signature": "...", "url": ".../PASADA_0.82.16_x64-setup.exe" } } }
```

Consequences, both correct behaviour rather than bugs:

- **Windows installs** at 0.82.14 or older find 0.82.16 and update normally.
- **Linux installs** at 0.82.14 load the manifest, find no `linux-x86_64`
  entry, and the card says a package has not been published for this operating
  system. Nothing is downloaded or changed.

The release workflow closes this, because the publish job runs
`build-latest-json.mjs` with `--require windows-x86_64 --require linux-x86_64`
and refuses to write a manifest without both platform entries.

## The flip that already happened

The old blocker was repository visibility: while the repo was private, GitHub
answered 404 to anonymous reads and every install reported "No update was
found to compare with". The repository is public now, so that is resolved. No
code change was needed for it.

## 5-minute go-live checklist (run it after the next release)

Run this once per operating system you actually deploy.

1. Install the **previous** version on a test machine (0.82.14 is ideal today).
2. Settings ▸ App Updates ▸ **Check for Updates**. Expected within about ten
   seconds: a blue "New version found" badge naming the newest tag, not the
   network-blame message.
3. Press **Install**. Expected: download, signature verification, PASADA
   restarts into the new version.
4. Confirm Settings shows the new `APP_VERSION`.
5. Press Check once more: expected is the green "Up to date" badge.
6. Negative path, thirty seconds: disconnect the network, press Check, confirm
   the friendly "could not reach the update page" line, reconnect. Nothing
   should have been downloaded or changed.
7. Linux only: confirm the release page carries
   `PASADA_<ver>_amd64.AppImage.tar.gz` **and** its `.sig`, and that the
   manifest lists `linux-x86_64`. Then repeat steps 2 to 5 with the AppImage.

## If the check fails after the flip

- "No update was found to compare with" on a machine already at the newest
  release is correct. That message means "up to date" there.
- The same message on an OLD version means GitHub is not serving the manifest.
  Open `https://github.com/Meseten/PASADA/releases/latest/` in a signed-out
  browser window. If that 404s, visibility regressed. If `latest.json` is
  missing from the release, the last release run failed; check the Actions
  tab before changing anything.
- "No update package has been published for this operating system" on Linux
  means the newest release has no Linux entry. Wait for the next release, or
  install that release by hand from the release page.
- A red "could not be proven official" means a signature or key mismatch. Do
  not force it. The build key and the embedded pubkey must come from the same
  `tauri signer generate` pair, and the repository secrets
  (`TAURI_SIGNING_PRIVATE_KEY[_PASSWORD]`) hold the signing half.
- Offline offices need nothing here. The updater only talks to GitHub when
  someone presses Check (or the daily or weekly schedule fires), and LAN
  copies of the installers keep working.

## Standing notes

- The office's SQLite data lives outside the app folder, so install, uninstall
  and update never touch it. This is asserted by the data-dir layout
  (`PASADA_DATA_DIR` in `backend/database.py`) and is why updates are safe on
  records.
- The AppImage updater replaces the running AppImage file. If the office runs
  PASADA from a read-only location such as a mounted share, the install step
  fails and that machine must be updated by hand from the release page.
- Watch one run in the Actions tab after merging: `Release PASADA` should go
  green through version bump, PyInstaller sidecar, both signed platform
  builds, the merged manifest, and the release publish. If it fails at
  "Build latest.json for every platform", the previous release is untouched
  and still serving.
