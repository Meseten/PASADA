# Current state (December 29, 2026)

The numbers below come from the tree at this commit. Commands are named so the
values can be re-measured.

| Item | Value | How measured |
|---|---|---|
| Application version | 0.82.31 | `frontend/src-tauri/tauri.conf.json` |
| Backend tests | 268 collected, 262 test functions, 25 files | `venv/bin/python -m pytest --collect-only -q` |
| Backend production code | 9,725 lines across 8 modules (`main.py` 6,320 lines) | `wc -l` on the production modules |
| Browser tests | 15 chromium tests in 4 spec files, all passed on December 28, 2026; WebKit passed in the v0.82.31 release job | `npx playwright test --project=chromium` |
| Security check | 52 live checks against an isolated backend, all passed on December 29, 2026 | `PASADA_PENTEST_BASE=http://127.0.0.1:43999 venv/bin/python tests/live_security_pentest.py` |
| Frontend tests | 57, in 13 files | `npx vitest run` |
| Doc counts | checked by script | `node frontend/scripts/check-doc-counts.mjs` |
| Frontend typecheck | clean | `npx tsc --noEmit` |
| Lint | clean | `npx eslint src` |
| Manual | 43 pages, 15 figures, 17 tables | `pdfinfo PASADA_Software_Manual_Guide.pdf` |
| Release process | Automatic on every push to `main` through `.github/workflows/release.yml`: tests, version bump, release notes cut from `CHANGELOG.md`, signed Windows and Linux builds, `latest.json`, GitHub Release. A push stops early when `Unreleased` has no change items | `.github/workflows/release.yml`, `RELEASE.md`, `frontend/scripts/cut-changelog.mjs` |
| Export status values | `ALL`, `ACTIVE`, `FLAGGED`, `REVOKED`, `VACANT`, `INACTIVE` | `backend/main.py`, `EXPORT_STATUS_VALUES` |

## Where things live

- **Deleted records** wait in Admin Console > Administrative > Deleted records.
  Restore one row, or Restore all with a typed reason. The Inactive page holds
  only archived operators.
- **Duplicate records** are reviewed in Admin Console > Administrative >
  Duplicate records. Preview shows what would be retired; Remove duplicates
  asks for confirmation first.
- **Inactive page filters**: Sort, TODA Route, Status. Export Excel follows all
  three plus the search term. Status badges on a TODA page come from the
  server's `status` field, so the page and the export use one rule.
- **Inactive page shape (December 12, 2026)**: the filters and Export sit in a
  2x2 block at the right from 1280 px. Below that the block moves under the
  title. The search box is in the list card header. The table is `table-fixed`
  and fits all six columns at the 1024x640 minimum window, measured at 1024,
  1100, 1280 and 1920 px.
- **API address**: `frontend/src/lib/api.ts` defaults to
  `http://127.0.0.1:43888`. A build may set `NEXT_PUBLIC_PASADA_API_URL` to
  another loopback http address. Any other value falls back to the default.
- **Desktop only**: the window minimum is 1024x640. There is no phone layout
  and no phone-width test.
- **Backups and test evidence**: `AUDIT.md` (sections 0.1 and later),
  `docs/TESTING_ON_LINUX.md`, `docs/TESTING_AUDIT.md`, and
  `docs/ISO25010_COMPLIANCE.md`.

## Not measured here

- A full pass on a real Windows office PC. `docs/WINDOWS_UAT.md` lists the
  steps and the sign-off block.
- A Windows install, a Windows update replacement, and Word PDF rendering.
  The Linux AppImage was built and booted headless on December 11, 2026 and
  answered `/health`, but no office Windows PC has run this build.
- A Windows Authenticode-signed installer. The office certificate secrets are
  not set yet. Exact certificate export and secret commands are in
  `RELEASE.md`. The workflow verifies both installer signatures once set.
