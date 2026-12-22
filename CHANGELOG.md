# Changelog

Every release gets a section here. Copy the section into the GitHub Release
notes. Use the three headings so the office can see what is new, what changed,
and what was fixed.

On a push to `main`, the release workflow reads `Unreleased`. It moves those
notes to `## v<version>` for the GitHub Release and leaves a fresh empty
`Unreleased` section on top. Write what is new, changed, or fixed under
`Unreleased` before you push. On the manual path, run
`node frontend/scripts/cut-changelog.mjs <version>`.

## Unreleased

### New

### Changed

### Fixed

## v0.82.29

### New

### Changed

- The Linux release job validates the AppStream file with `appstreamcli`
  before packing the AppImage.
- The Windows installed-app smoke check is now a blocking release gate after
  passing on the `0.82.27` and `0.82.28` runs.
- LAN sync worker threads now stop on application shutdown, so a closed app or
  test client leaves no pull loop or listener behind.

### Fixed

- The AppStream metadata now uses the required `com.pasada.desktop.appdata.xml`
  file name and passes `appstreamcli validate`. The AppImage packager still
  prints its missing-metadata warning because Tauri names the desktop file
  `PASADA.desktop`; this warning is non-fatal and documented in `RELEASE.md`.

## v0.82.28

### New

- The Linux AppImage now carries `PASADA.appdata.xml` under
  `usr/share/metainfo`, which matches the filename the AppImage tool expects.

### Changed

- The Windows installed-app smoke check is now a blocking release gate after
  passing on the `0.82.27` run.

### Fixed

- The AppStream missing-metadata warning is fixed by shipping the file under
  the exact AppImage filename the packager looks for.

## v0.82.27

### New

- PASADA now checks each record's edit history at startup and in Refresh DB.
  Records whose history shows `BALSAHAN` before becoming `TIMALAN BALSAHAN`
  are restored to `BALSAHAN` and logged as `ADDRESS_HISTORY_FIX`.
- Bulk Excel, CSV, DOCX, and database merge imports now expand address
  shortcuts.
- AppStream metadata now ships inside the Linux AppImage.
- The release workflow can sign Windows installers with Authenticode when the
  certificate secrets are provided.

### Changed

- Quick PIN hashes now use salted PBKDF2-HMAC-SHA256. Existing SHA-256 PINs
  still unlock once and upgrade in place after a correct entry.
- Quick PIN must be digits only.
- WebKit browser tests now gate a release, and the Windows install smoke check
  searches the uninstall registry and retries before it reports a failure.
- Release docs list the optional Windows signing secrets and AppStream setup.

### Fixed

- Records with a history of plain `BALSAHAN` no longer stay stuck as
  `TIMALAN BALSAHAN`. Genuine Timalan Balsahan records stay unchanged.
- Imported addresses no longer skip the shortcut map.
- `AUDIT.md` no longer says login lockout resets on restart; the lockout is
  stored in SQLite and survives restarts.
- The old PIN storage weakness is closed: salted PBKDF2 replaces bare SHA-256,
  while old saved PINs migrate safely.

## v0.82.26

### New

- Quick PIN settings now ask for the current PIN before an update or removal,
  and a new PIN must be typed twice.
- Address handling now keeps `BALSAHAN` as its own Naic barangay instead of
  rewriting it to `TIMALAN BALSAHAN`.

### Changed

- The lock screen and the settings page share one PIN helper.

### Fixed

- Saving a `BALSAHAN` address for NCTODA or NPTODA records no longer changes it
  to `TIMALAN BALSAHAN`. `TIM.BALSAHAN` still expands to `TIMALAN BALSAHAN`.
- Removing the Quick PIN now needs the current PIN typed again, so a passer-by
  cannot switch off the lock on an open window.
- Overwriting a saved PIN now requires the current PIN and a matching
  confirmation entry.

## v0.82.25

### New

- Release and deployment docs now give working Windows PowerShell commands for
  the sidecar build, signing key setup, manifest build, and manual publish.

### Changed

- Release docs match the restored automatic workflow and explain that release
  notes are cut from `Unreleased`. Version references updated to 0.82.24.

### Fixed

- The manual manifest command no longer expands an empty `$VERSION`.
- Windows manual build and signing steps no longer rely on bash-only commands
  or a `set` line that breaks on multiline keys.
- The bare `except:` in the Windows batch PDF cleanup in `backend/main.py` is
  now `except Exception:`.
- `npm audit` is clean again: the moderate `semver` ReDoS advisory in a
  production dependency was fixed through the lockfile (`npm audit fix`).

## v0.82.24

### New

- Automatic GitHub Actions release is back. A push to `main` runs the tests,
  bumps the patch version, cuts the release notes, builds the signed Windows
  and Linux packages, and publishes the GitHub Release.
- Includes the template fixes, preview refresh, and dashboard pie chart
  changes listed under `v0.82.23`.

### Changed

- Every automatic release now takes its GitHub Release description from
  `CHANGELOG.md`. A push to `main` fails early when `Unreleased` has no change
  items.
- Version stamping now updates `Cargo.lock` too.

### Fixed

- A release could go out with an old, hard-coded description instead of the
  notes for that version.

### Pending

- Run the Windows acceptance script in `docs/WINDOWS_UAT.md` on office
  hardware.
- Check a signed Windows install, an in-app update replacement, and Word PDF
  export on a real Windows PC.

## v0.82.23

### New

- The dashboard pie chart shows the percent on each slice, the total in the
  center, and the count and percent for each group in the legend.
- Each template card in the Admin Console shows the placeholders the file must
  keep.
- Release notes for every release, stored in `CHANGELOG.md` and copied to the
  GitHub Release.

### Changed

- The Admin Console template upload now takes effect on the next print and
  download for both the certificate and the TODA summary.
- Headers and footers in uploaded templates now receive the record values.
- The release process is manual. GitHub Actions workflows were removed.
- The dashboard and TODA summary previews refresh right after a sync pull.

### Fixed

- An uploaded certificate or TODA summary template was ignored because the
  document generator always loaded the copy bundled in the app.
- A failed PDF conversion could return an old PDF from an earlier run.
- Deleted, restored, renamed, or synced records could show stale dashboard and
  summary preview numbers until the short cache expired.

## v0.82.22

### Changed

- Last release built by the old automated workflow, from commit `af08b71`. It
  does not include the fixes and changes listed under `v0.82.23`.

## v0.82.21

### New

- Inactive page header uses the same 2x2 block as the TODA line page, with the
  search box in the list card header.
- Export Excel on the Inactive page follows Sort, TODA Route, Status, and the
  search term.

### Changed

- The Inactive table fits all six columns at the 1024x640 minimum window.
- The API address can be set with `NEXT_PUBLIC_PASADA_API_URL` (loopback http
  only). The default stays `http://127.0.0.1:43888`.
- Documentation updated for the Inactive page, API override, and test steps.

### Fixed

- Inactive page header gaps and tooltip clipping at smaller window sizes.
- View dialog showed a blank date for a vacant slot instead of "Vacant slot".
- Narrow exception handlers in `backend/doc_generator.py` for the crash log and
  PDF cleanup.
