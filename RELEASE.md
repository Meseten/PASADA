# Releasing PASADA

*Latest published release: 0.82.31 (December 29, 2026). The version record and the
software counts are listed in `CURRENT_STATE.md` in the repository root.*

**Do not reuse a published version.** The `v0.82.22` release was the old
automated build. `v0.82.24` carries the 0.82.23 template, preview, and
dashboard fixes. `v0.82.25` carries the release docs review. `v0.82.26`
carries the Quick PIN and Balsahan address fixes. `v0.82.27` carries the
history repair, import expansion, and salted PIN storage. `v0.82.28` trial
release did not publish because the AppStream validation step failed. `v0.82.29`
carries the AppStream file name fix, AppStream validation, and LAN sync
shutdown cleanup. `v0.82.30` carries the audit follow-ups and `v0.82.31`
carries the serialized auto-SBN fix. The next push to `main` releases
`0.82.32`. Check `git tag --list "v<version>"` and
`gh release view "v<version>"` before you build. If either already exists,
pick the next version.

**Upgrade the whole office together.** 0.82.16 changed the sync wire format:
the pull response is now encrypted and plaintext responses are refused. A
0.82.16 computer will not sync with an older build, and an older build will
not read a 0.82.16 response. Update every office computer before expecting
records to move.

**Installing does not touch the registry database.** The Windows installers
replace program files under the install directory. The database, keys, logs,
templates, and backups live in `%LOCALAPPDATA%\LGU\PASADA` for the signed-in
Windows account, outside the install directory. The schema layer only adds
missing columns. A simulated upgrade of the live 6,136-record database with
the 0.82.16 sidecar kept every count identical and passed `PRAGMA
integrity_check`. Install and run PASADA under the same Windows account that
holds the office data. A different Windows login has its own empty
`%LOCALAPPDATA%` and will not see the first account's database.

A release ships **two signed platforms**: Windows (NSIS installer, plus MSI)
and Linux (AppImage, plus the `.AppImage.tar.gz` updater bundle). The Word
document pipeline only works on Windows, so nothing on the Linux machine is
exercised by the Linux job beyond packaging; that is fine because both jobs
ship the same signed Python sidecar built by the same spec.

There are two ways to get a release out:

1. **CI (both platforms, routine path):** push to `main`. `.github/workflows/release.yml`
   runs five jobs: `verify` (version guard, release-notes check, lint,
   typecheck, vitest, next build, pytest, Playwright), `prepare` (bump, stamp
   all four version files and `Cargo.lock`, cut the changelog notes, tag),
   `release-windows` (signed NSIS/MSI), `release-linux` (signed AppImage and
   `.AppImage.tar.gz`), and `publish` (one `latest.json` covering both
   platforms, then the GitHub Release with the notes for that version).
2. **By hand (fallback):** when CI is unavailable or you need a specific
   build, the manual steps below produce the same artifacts and manifest.

Every release must have a description. The notes live in `CHANGELOG.md` with
**New**, **Changed**, and **Fixed** headings. On a push to `main`, the notes
must be under `## Unreleased`; `prepare` moves that section to
`## v<version>` and leaves a fresh empty `Unreleased` on top. The `verify` job
runs `frontend/scripts/cut-changelog.mjs --check` and stops the release early
when `Unreleased` has no change items. `frontend/scripts/release-notes.mjs`
reads the released section and refuses to print an empty or missing one.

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

(Skip the edits below on the CI path. CI runs the checks and stamps the
version. It bumps the PATCH number on every push to `main`; a pushed `v*` tag
releases that tag's version verbatim. MINOR/MAJOR jumps are a one-line edit to
`.github/version.txt` before pushing.)

For the manual path, run the checks first: `npx eslint src`, `npx tsc --noEmit`,
`npx vitest run`, `npm run build` in `frontend/`, and `python -m pytest -q` in
`backend/`.

Four places must agree. Pick the next version by hand (PATCH for fixes, MINOR
for features, MAJOR for breaking changes):

| File | Field |
|------|-------|
| `frontend/src-tauri/tauri.conf.json` | `"version"` |
| `frontend/src-tauri/Cargo.toml` | `version = "..."` |
| `frontend/src/app/settings/page.tsx` | `const APP_VERSION = "..."` |
| `.github/version.txt` | whole line (record of the current release) |

The installer filename, the About page, and the update manifest all read these
values; a mismatch makes the updater consider the new build "already
installed". `npm run check:versions` fails when the four disagree. On the
manual path, also update the `app` package version in
`frontend/src-tauri/Cargo.lock` so it matches `Cargo.toml`.

Then handle the release notes. CI does this automatically with
`frontend/scripts/cut-changelog.mjs`. On the manual path, write the notes under
`## Unreleased` in `CHANGELOG.md` and run:

```bash
node frontend/scripts/cut-changelog.mjs "$VERSION"
node frontend/scripts/release-notes.mjs "$VERSION"
```

The first command moves `Unreleased` to `## v<version>`, keeps the **New**,
**Changed**, and **Fixed** headings, and adds a fresh `Unreleased` on top. The
second prints the notes and fails when the section is missing or empty.

## 2. Build the Python sidecar (ONEDIR folder)

Windows build prerequisites: Python 3.12, Node.js 20 or newer, Rust stable with
the MSVC Build Tools (C++ workload) for Tauri, Microsoft Word for PDF checks,
and the office signing key file.

Windows PowerShell (recommended on the build PC):

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
pyinstaller --clean --noconfirm pasada-backend.spec
New-Item -ItemType Directory -Force ..\frontend\src-tauri\backend | Out-Null
Copy-Item -Recurse -Force .\dist\pasada-backend\* ..\frontend\src-tauri\backend\
```

Git Bash on Windows or Linux:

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
both `.docx` templates and the hidden imports the engine needs (uvicorn,
passlib/bcrypt, jose, pypdf, psutil, multipart), so no `--hidden-import` list
belongs on the command line. The Word COM modules (`pythoncom`, `pywintypes`,
`win32com`, `win32com.client`, used for PDF rendering) are imported inside
functions rather than at module level, so the spec adds them to
`hiddenimports` explicitly on Windows. That keeps the spec importable on
Linux, where pywin32 does not exist. The packaged Windows build has still not
been exercised on this Linux machine, so export one PDF from a Word machine
after installing a fresh build and treat a silent `.docx` fallback as a
packaging bug.

ONEDIR is deliberate. The earlier onefile build self-extracted roughly 106 MB
into a temporary folder on every launch, which measured as the dominant part of
cold boot on the office machine; a folder unpacks once at install time. CI
uses this same spec and the same copy step (`.github/workflows/release.yml`,
"Build Python Backend (onedir)"), so the manual path and CI produce the same
layout.

## 3. Build and sign the Tauri app

### Windows Authenticode signing (office certificate)

Windows installers are unsigned until the office code-signing certificate is
stored in two repository secrets. When both secrets exist, the
`release-windows` job imports the certificate, lets Tauri sign the Windows
binaries and installers with SHA-256, and fails the build if the NSIS setup
EXE or MSI has no valid signature. Without the secrets, the build still
publishes with the Tauri updater signature only, and SmartScreen can warn
users.

Use a code-signing certificate with the Code Signing extended key usage and an
exportable private key in `.pfx` form. A self-signed certificate does not stop
SmartScreen warnings on other computers. A public OV or EV certificate is the
office path. Keep the certificate password out of the repository and out of
this document.

**1. Export the certificate as a PFX.**

On the Windows computer that holds the office certificate, open
`certmgr.msc`, right-click the code-signing certificate, select
All Tasks > Export, and include the private key. Set a strong password. Include
the certificate chain if the export wizard offers it.

Check the certificate before upload:

```powershell
$cert = Get-Item Cert:\CurrentUser\My\<THUMBPRINT>
$cert.Subject
$cert.NotAfter
$cert.EnhancedKeyUsageList | Where-Object { $_.ObjectId -eq '1.3.6.1.5.5.7.3.3' }
$cert.HasPrivateKey
```

The subject must name the office, the expiry date must be in the future, the
Code Signing line must be present, and `HasPrivateKey` must be `True`.

**2. Encode the PFX as one base64 line.**

Linux:

```bash
base64 -w0 pasada-codesign.pfx > pasada-codesign.pfx.b64
wc -c pasada-codesign.pfx.b64
```

macOS:

```bash
base64 -i pasada-codesign.pfx -o pasada-codesign.pfx.b64
```

PowerShell:

```powershell
[IO.File]::WriteAllBytes(
  "$PWD\pasada-codesign.pfx.b64",
  [Text.Encoding]::ASCII.GetBytes(
    [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\pasada-codesign.pfx"))
  )
)
```

The base64 text must be under GitHub's 48 KB secret limit. Keep no line breaks.

**3. Set the two repository secrets.**

Run these commands from the repository root with `gh` signed in as a repository
admin. The password command prompts with hidden input. Do not put the password
on the command line, because it can remain in shell history.

```bash
gh secret set WINDOWS_CERTIFICATE_PFX_BASE64 < pasada-codesign.pfx.b64
gh secret set WINDOWS_CERTIFICATE_PASSWORD
gh secret list
```

PowerShell:

```powershell
gh secret set WINDOWS_CERTIFICATE_PFX_BASE64 < .\pasada-codesign.pfx.b64
gh secret set WINDOWS_CERTIFICATE_PASSWORD
gh secret list
```

`gh secret list` must show `WINDOWS_CERTIFICATE_PFX_BASE64` and
`WINDOWS_CERTIFICATE_PASSWORD`. Values stay hidden. To set them for the remote
without being in the repository folder, add `--repo Meseten/PASADA`.

**4. Delete the local PFX copies.**

```bash
shred -u pasada-codesign.pfx pasada-codesign.pfx.b64
```

```powershell
Remove-Item .\pasada-codesign.pfx, .\pasada-codesign.pfx.b64 -Force
```

Do not commit the PFX, its base64 text, or the password. The GitHub secret is
the only copy the release job needs.

**5. Run the next release.**

A push to `main` starts the release workflow. The `release-windows` job now
shows `HAS_WINDOWS_CERT: true` and runs `Configure Windows Authenticode signing
(optional)`. The log prints the certificate subject and expiry. The job then
fails at `Verify Windows Authenticode signatures` if the setup EXE or MSI has
no valid signature. The published assets still include the Tauri updater `.sig`
files. Those are separate from Authenticode.

**6. Verify the published installer.**

Run on a Windows PC after download:

```powershell
$setup = "$env:USERPROFILE\Downloads\PASADA_<ver>_x64-setup.exe"
$sig = Get-AuthenticodeSignature $setup
$sig.Status
$sig.SignerCertificate.Subject
$sig.TimeStamperCertificate.Subject
```

`Status` must be `Valid`. The subject must match the office certificate. The
timestamp certificate must be present, because it proves the signature still
works after the certificate expires. Repeat for the `.msi` file.

If the job reports `The PFX has no certificate with a private key`, export the
PFX again with the private key. If it reports an expired certificate, import a
new certificate and replace both secrets. To rotate the certificate, repeat
steps 1 to 4 with the new PFX. To turn signing off, run these commands:

```bash
gh secret delete WINDOWS_CERTIFICATE_PFX_BASE64
gh secret delete WINDOWS_CERTIFICATE_PASSWORD
```

The next release is unsigned again and SmartScreen can warn users.

AppStream metadata for the Linux AppImage lives at
`frontend/src-tauri/appstream/com.pasada.desktop.appdata.xml`. The Linux job
runs `node frontend/scripts/stamp-appstream.mjs` before the build so the
release version is current, then runs `appstreamcli validate` on the file.
The file name matches the AppStream ID, as the specification requires.
The AppImage packager still prints its missing-metadata warning because Tauri
names the desktop file `PASADA.desktop` and the packager looks only for
`PASADA.appdata.xml`. The warning is an upstream filename conflict and does
not stop the build. The metadata is inside the AppImage at the valid path.

The updater refuses unsigned bundles, so the signing variables are mandatory.
Without them the build succeeds but produces no `.sig` files, and step 4
fails. Do not use `cmd.exe` `set` with the key file contents: it breaks on
newlines and special characters.

Windows PowerShell (recommended):

```powershell
cd frontend
npm ci
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw C:\keys\pasada.key
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<passphrase>"
npm run tauri build -- --verbose
```

Git Bash on Windows or Linux (the key value is the file contents, not the path):

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(cat /path/to/pasada.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="<passphrase>"
npm run tauri build -- --verbose
```

Output lands in `frontend/src-tauri/target/release/bundle/`:

- `nsis/PASADA_<ver>_x64-setup.exe` (+ `.sig`) — new installs **and** the
  updater bundle (Tauri v2 `createUpdaterArtifacts: true` re-uses the
  installer; there is no `.zip`).
- `msi/PASADA_<ver>_x64_en-US.msi` (+ `.sig`) — per-machine alternative,
  **not the recommended office installer**. It needs administrator rights
  (the WiX template uses `InstallScope="perMachine"`), while the in-app
  updater always applies the NSIS setup, which installs per user. A computer
  installed from the MSI therefore gets a second per-user copy the first
  time it updates. Install every Windows PC with `-setup.exe`, or install
  every PC from the MSI and turn the in-app updater off on those machines.
  Do not mix the two on one computer.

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

Run these from the repository root. In PowerShell:

```powershell
New-Item -ItemType Directory -Force release-assets | Out-Null
Copy-Item -Force frontend/src-tauri/target/release/bundle/nsis/*.exe* release-assets/
Copy-Item -Force frontend/src-tauri/target/release/bundle/msi/*.msi* release-assets/
Copy-Item -Force frontend/src-tauri/target/release/bundle/appimage/*.AppImage* release-assets/
$VERSION = (Get-Content frontend/src-tauri/tauri.conf.json | ConvertFrom-Json).version
node frontend/scripts/build-latest-json.mjs release-assets $VERSION --require windows-x86_64 --require linux-x86_64
```

In Git Bash:

```bash
mkdir -p release-assets
cp frontend/src-tauri/target/release/bundle/nsis/*.exe*     release-assets/
cp frontend/src-tauri/target/release/bundle/msi/*.msi*      release-assets/
cp frontend/src-tauri/target/release/bundle/appimage/*.AppImage* release-assets/

VERSION=$(node -p "require('./frontend/src-tauri/tauri.conf.json').version")
node frontend/scripts/build-latest-json.mjs release-assets "$VERSION" \
  --require windows-x86_64 --require linux-x86_64
```

Do not write `VERSION=<ver> node ... "$VERSION"` as one command: the shell
expands `$VERSION` before assigning it, so the script receives an empty
version. The script refuses to write a manifest that names a missing file, a
file with no `.sig`, or an empty signature, and prints the result so the URLs
can be checked. The download URLs must match the release tag **exactly**
(`v<version>`), or the updater 404s on every office machine.

## 5. Publish the GitHub Release

CI's `publish` job builds `release-notes.md` with
`frontend/scripts/release-notes.mjs` and uploads it as the GitHub Release body
through `softprops/action-gh-release`.

On the manual path, first commit the version bump and notes, create the tag,
and push both. The tag must point at the commit that contains the version and
changelog entry:

```bash
git add .github/version.txt CHANGELOG.md frontend/src-tauri/tauri.conf.json frontend/src-tauri/Cargo.toml frontend/src-tauri/Cargo.lock frontend/src/app/settings/page.tsx
git commit -m "chore: release v$VERSION"
git tag "v$VERSION"
git push origin main "v$VERSION"
```

Then upload the installers, their `.sig` files, `latest.json`, **and** the
release notes to that release. With the GitHub CLI in Git Bash:

```bash
node frontend/scripts/release-notes.mjs "$VERSION" > release-notes.md
gh release create "v$VERSION" --title "PASADA v$VERSION" \
  --notes-file release-notes.md release-assets/*
```

In PowerShell, pass the files as an array:

```powershell
node frontend/scripts/release-notes.mjs "$VERSION" > release-notes.md
$files = Get-ChildItem release-assets | ForEach-Object { $_.FullName }
gh release create "v$VERSION" --title "PASADA v$VERSION" --notes-file release-notes.md $files
```

or by hand: GitHub → releases → Draft a new release → attach the files and
paste the output of `release-notes.mjs` into the description. The release
description must say what is new, what changed, and what was fixed.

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
| PATCH `0.82.17` | fixes |
| MINOR `0.83.0` | feature set |
| MAJOR `1.0.0` | breaking changes |

## Troubleshooting

| Symptom | Cause and fix |
|---------|---------------|
| Step 4 says "No signed updater artifact found for ..." or "has no .sig signature" | Signing env vars were unset, so no `.sig` files exist, or the asset was not collected. Rebuild step 3 with them set, copy every `.sig` beside its installer, and never hand-craft `.sig` files. |
| `A public key has been found, but no private key` | `TAURI_SIGNING_PRIVATE_KEY` missing or empty at build time. Paste the private key file contents (starts with `untrusted comment: minisign encrypted secret key`), not the `.pub` file. |
| App starts but the backend never answers | The `backend/` folder is missing from the bundle, or the executable inside it is not named `pasada-backend.exe`. Rebuild step 2 (ONEDIR folder, copied whole) and confirm `bundle.resources` still lists `backend/`. |
| `checksum error` during update | Installer and `.sig` on the release page are from different builds. Rebuild and re-upload the pair; never hand-swap files. |
| *Check for Updates* says up to date though a newer release exists | Installed version ≥ manifest version — the stamped versions in step 1 disagreed. Fix the stamp and re-release. |
| Office machine never sees any release | `latest.json` missing from the release, or not the "latest" release. The endpoint is `releases/latest/download/latest.json`. |

## Windows deployment checklist

Run this list before rolling a build across the office. None of it can be
verified from the Linux development machine, so each item is a real Windows
check, not a formality. The full test-by-test acceptance script, including the
ISO/IEC 25010 release view and sign-off block, is `docs/WINDOWS_UAT.md`.

1. **One install style per computer.** Install every PC with the NSIS
   `-setup.exe`. The MSI is per machine, the updater always applies NSIS, and
   mixing them leaves two copies. If IT requires the MSI, disable the in-app
   updater on those PCs instead of letting it install a second copy.
2. **Firewall rules.** Both installers add inbound rules scoped to TCP 43888
   and UDP 54321 on all profiles, and ignore netsh failures, so an installer
   run without elevation can finish with no rule. The NSIS uninstaller removes
   both rules. On one fresh PC, confirm Windows Defender Firewall shows the
   PASADA rules for Private and Domain, then test sync with another computer. A
   network Windows classifies as Public will still ask before allowing the
   port, which is expected.
3. **Code signing.** Installers are unsigned until the office Authenticode
   certificate secrets are set, so SmartScreen shows "Windows protected your
   PC". Follow "Windows Authenticode signing (office certificate)" in section 3:
   add `WINDOWS_CERTIFICATE_PFX_BASE64` and `WINDOWS_CERTIFICATE_PASSWORD`.
   The workflow imports the leaf code-signing certificate, sets
   `bundle.windows.certificateThumbprint`, `digestAlgorithm`, and
   `timestampUrl`, and then fails the build if either installer signature is
   not valid. Signing also stops antivirus products from quarantining the
   installer.
4. **WebView2.** The default `downloadBootstrapper` needs internet during
   install. If any office PC is offline, switch to `offlineInstaller` and
   accept an installer roughly 150 MB larger.
5. **Packaged smoke.** The `release-windows` job installs the NSIS setup
   silently, launches the installed app and waits for `/health`. It is marked
   non-blocking, so read its log after every tag. Also install and start the
   build on a real office PC before rollout.
6. **Update once by hand.** Install the previous release, save a record, let
   Settings > App Updates install the new one, then confirm the new version,
   the saved record and the backend all survive. This is the only check that
   covers the Windows sidecar kill, NSIS replacement and relaunch together.
7. **Crash log.** If the app boots without its engine, read
   `%LOCALAPPDATA%\LGU\PASADA\PASADA_CRASH_LOG.txt` and confirm it contains
   `All libraries loaded successfully!`. A missing pythoncom or win32com entry
   shows up as PDF export failing, not as a boot failure.
