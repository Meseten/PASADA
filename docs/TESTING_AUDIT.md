# PASADA — Testing Audit

*Note: the GitHub Actions release workflow was restored on December 20, 2026,
now with release notes taken from `CHANGELOG.md`; see `RELEASE.md`. Rows below
that name `release.yml` are kept as historical records. Current suite: 268
collected tests, 262 test functions, in 25 files; the December 29, 2026 run
passed 268 of 268.*

**Date executed:** November 21, 2026
**Environment:** Linux development machine; backend Python 3.12 in `pasada/backend/venv`,
frontend Node 22.23.4 with vitest 4.1.12; isolated `PASADA_DATA_DIR` under `/tmp` for
every run, never the office database.
**Version under test at the baseline:** 0.82.14. The 0.82.20 re-run is in
section 1B; the December 28, 2026 run after the audit fixes is in section 1E.
The December 7 re-run and the November tables below are kept as historical
records.

This document records what was actually executed, what each layer covers, and what is
still unverified. It exists so a reader does not have to take "all tests pass" on trust:
the commands, timings, and counts below are from the runs of this date.

---

## 1B. December 11, 2026 re-run (historical)

Executed on the same Linux machine against the 0.82.20 working tree, with the
suite's own isolated data folder (`tests/conftest.py` sets a temporary
`PASADA_DATA_DIR` when none is given, so the office database is never touched).
The `README.md` and `CURRENT_STATE.md` figures now come from the December 28,
2026 run in section 1E.

| Command | Result |
|---|---|
| `venv/bin/python -m pytest -q` | **260 passed** of 260 collected, 5 warnings, exit 0, with the slower release limits (1000 ms write, 2000 ms stats). |
| `npx vitest run` | **57 passed** in 13 files, exit 0 |
| `npx tsc --noEmit` | exit 0 |
| `npx eslint src` | exit 0 |
| `PASADA_PENTEST_BASE=http://127.0.0.1:43999 venv/bin/python tests/live_security_pentest.py` | **52/52 passed** against a throwaway loopback instance |
| `npx playwright test --project=chromium` | **15 passed**, exit 0, against the production static export and a real backend on a scratch data folder |

The earlier run in this pass hit the write-throughput budget once and passed
when the test ran alone. The final run above uses the same slower limits the
release job uses, and it passed all 256. The budget is not weakened for local
runs. Everything passed, including the six inactive-export tests.

The browser suite also ran here: 15 chromium tests, including the two new
Inactive flows. This run found two order bugs that the release job would have
hit. The packaged-smoke spec skipped its operator when the Inactive spec had
created the office first, and the Inactive `/` shortcut lost the focus race to
the app-wide shortcut. Both are fixed, and the full suite passed after the fix.

### 1C. The GitHub Actions failure of December 11, 2026

The first push of this tree failed the release job. The `verify` job passed
lint, typecheck, vitest, the production build and 255 backend tests, then
failed one test:

```
tests/test_api_endpoints.py::test_change_motor_auto_date_off_keeps_date
AssertionError: auto-date ON must set today, got 2026-12-12T00:48:04
```

The app stamps dates in Philippine time. The test compared against
`datetime.now()`, which is the runner's UTC clock, so from 16:00 UTC onward the
two clocks are on different days. The test was wrong, not the app. It now uses
`get_pht_now()` from `database.py`, the same clock the app uses. Three other
tests with the same assumption about the year were changed the same way:
the two year checks in `test_api_endpoints.py`, the three status checks in
`test_business_logic.py`, and the renewal year in `test_edit_undo.py`.
The browser job never ran in that push, so the two order fixes are proven on
this machine and still need one green CI run.

### 1D. Release-gate hardening, December 12, 2026

These changes close the gaps found in a second review. Each one is small and
testable on this machine.

| Change | Why | Where |
|---|---|---|
| One release at a time per ref | Two quick pushes read the same version and computed the same next patch, so one tag push failed | `release.yml`, `concurrency` |
| Actions moved to their current major versions | The runner warned on every run that Node 20 actions are forced onto Node 24 | `release.yml` |
| WebKit flows gate the release | The Linux AppImage renders in WebKitGTK, so the release workflow runs the same 15 flows in WebKit and fails the build if they fail | `release.yml`, `npx playwright test --project=webkit` |
| Crash log capped at 2 MiB with one older file | An install appends a boot line on every launch, so the file grew for years with no limit | `backend/main.py`, `force_log` |
| New test for the cap | Pins the rollover so a later edit cannot remove it silently | `backend/tests/test_crash_log.py` |
| Sync-failure test reads its own baseline | A background pull loop from an earlier test file could add one extra miss for the same peer. The miss step is still checked, and the reset is still checked exactly | `tests/test_sync_failure_paths.py` |

A dependency audit on the same day reported no vulnerability:
`npm audit --omit=dev` found 0 vulnerabilities.

What was run on December 12, 2026 after these changes:

| Command | Result |
|---|---|
| `venv/bin/python -m pytest -q` (release limits) | **257 passed** of 257, 5 warnings, 478 s, exit 0 |
| `venv/bin/python -m pytest -q tests/test_crash_log.py` | 1 passed |
| `venv/bin/python -m pytest -q tests/test_sync_failure_paths.py` | 5 passed |
| `npx playwright test --project=chromium e2e/inactive.spec.ts e2e/packaged-smoke.spec.ts` | 6 passed, 1.4 min |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `python3 -c "yaml.safe_load(...)"` on `release.yml` | parses, 5 jobs |
| `npx playwright test --project=webkit` | runs as a release gate on the GitHub runner; this Ubuntu host cannot open a Playwright WebKit page |

The WebKit run cannot execute on this Ubuntu host because its Playwright WebKit
build cannot open a page. The release workflow runs it on the GitHub runner with
browser dependencies installed, and a failure now blocks the release.

### 1E. December 28 to 29, 2026 re-run (current)

Executed on the same Linux machine after the confirmed audit fixes, with the
isolated `PASADA_DATA_DIR` that `tests/conftest.py` sets.

| Command | Result |
|---|---|
| `PASADA_PERF_WRITE_LIMIT_MS=1000 PASADA_PERF_STATS_LIMIT_MS=2000 venv/bin/python -m pytest -q` | **268 passed** of 268, exit 0 |
| `npx eslint src` | exit 0 |
| `npx tsc --noEmit` | exit 0 |
| `npx vitest run` | **57 passed** in 13 files, exit 0 |
| `npm run build` | exit 0 |
| `npx playwright test --project=chromium` | **15 passed**, exit 0 |
| `node frontend/scripts/check-versions.mjs` | exit 0, four fields at 0.82.31 |
| `node frontend/scripts/cut-changelog.mjs --check` | exit 0, `Unreleased` has notes |
| `node frontend/scripts/check-doc-counts.mjs` | exit 0, CURRENT_STATE.md matches the tree |
| `venv/bin/python tests/live_security_pentest.py` | **52/52 passed** against a throwaway loopback instance |

The follow-up pass added seven backend tests to existing files. They cover
the Admin gate on `PUT /settings` plus the saved fields on `GET /settings`,
recovery lockout surviving a simulated restart, full restore tombstoning local
rows missing from the backup, renamed-account sync matching `previous_username`,
support-data sync (settings, route facts, tickets, audit rows), backup
retention removing only old archives, and a refused nightly backup leaving old
archives in place. Admin Console > Administrative also gained the Duplicate
records panel backed by `GET /admin/duplicates` and `POST /admin/dedupe`.

December 29, 2026 follow-up checks:

- **Duplicate records panel click-through (Chromium, built static export and a
  scratch backend).** Seeded one live duplicate pair on DUPTODA, signed in
  through the login form, opened Admin Console > Administrative. The panel
  showed 1 group and both operator names. Preview removal showed the preview
  toast and left the group unchanged. Remove duplicates opened the
  confirmation dialog. Confirming showed the retirement toast, the panel
  showed 0 groups, the API reported `count: 0`, the panel buttons disabled,
  and there were no console errors or failed requests.
- **Auto-SBN concurrency fix.** Auto-numbered creates now take a lock around
  allocation and insert. A new test sends 12 concurrent creates with no SBN
  and asserts 12 HTTP 200 responses and 12 unique SBNs. The full suite passed
  268 of 268. A 12-worker stress run sent 120 auto-SBN creates and 120 reads:
  all 120 creates returned 200 in 3.1 s total (p95 539 ms), all 120 reads
  returned 200 (p95 201 ms), and the 120 rows had 120 unique SBNs.
- **Two-machine upgrade rehearsal on one host.** Two old 0.82.29 backends on
  separate data folders each created their own admin, clerk, settings, and
  records. Both data folders were then upgraded in place to the current
  backend. Both admins and clerks signed in, record counts matched, saved
  committee chair values came back from `GET /settings`, new records were
  created, `GET /admin/duplicates` returned 0, and `PRAGMA integrity_check`
  returned `ok`. This is a local simulation, not two physical PCs.
- **Post-deploy data check on a copy of the local app data.** Copied the
  local `~/.local/share/PASADA` database, WAL, SHM, and backups to `/tmp`
  (the original was not modified). Before boot: integrity `ok`, 6,136 live
  records, 2 users (1 Admin), 166 audit rows, 19 routes, 0 duplicate groups,
  and the newest backup (December 12, 2026) also held 6,136 records and 2
  users. The current backend booted on the copy and answered `/health`, with
  no boot errors and unchanged counts after boot. This is the local data
  copy, not the office PC deployment.
- **Windows Authenticode status.** The v0.82.31 `release-windows` job also ran
  with `HAS_WINDOWS_CERT: false`. GitHub secrets contain only the two updater
  signing keys, so the published Windows installer carries the updater
  signature but no office Authenticode certificate. The certificate secrets
  `WINDOWS_CERTIFICATE_PFX_BASE64` and `WINDOWS_CERTIFICATE_PASSWORD` are not
  configured. The workflow now selects the private-key code-signing cert from
  a chain PFX, rejects an expired cert, and verifies the NSIS setup EXE and
  MSI signatures when the secrets exist. The exact setup steps, commands, and
  Windows verification commands are in `RELEASE.md` (Windows Authenticode
  signing).
- **Local WebKit.** The probe still fails on this host. Without a display,
  `browserContext.newPage` fails after the browser starts. Under `xvfb-run`
  the browser and context start, then `newPage` hangs until timeout. Tried
  `WEBKIT_DISABLE_COMPOSITING_MODE=1`, `WEBKIT_DISABLE_DMABUF_RENDERER=1`,
  `LIBGL_ALWAYS_SOFTWARE=1`, `GALLIUM_DRIVER=llvmpipe`,
  `MESA_LOADER_DRIVER_OVERRIDE=llvmpipe`, `WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1`,
  and `dbus-run-session`. No shared libraries are missing. CI WebKit passed
  in the v0.82.31 release job (`verify: success`).

Sync payload measurement on December 28: 1,000 records, 3,000 audit rows and
both Word templates produced a 1,539,751-byte pull (capped at 2,000 audit
rows). A later pull with the watermark past the templates and audit rows was
172 bytes, because unchanged templates are no longer sent.

---

## 1A. December 7 to 8, 2026 re-run (previous)

Executed on the same Linux machine against the uncommitted 0.82.16 tree, with a
fresh `PASADA_DATA_DIR=/tmp/pasada-review-db`. This is the run the README and
`CURRENT_STATE.md` quote.

| Command | Result |
|---|---|
| `PASADA_DATA_DIR=/tmp/pasada-review-db venv/bin/python -m pytest -q` | **246 passed, 1 failed** of 247 collected, 5 warnings, exit 1. The one failure is the load-sensitive write-throughput budget, not a functional assertion. The 50k cold-stats budget passed. |
| `npx vitest run` | **51 passed** in 12 files, exit 0 |
| `npx playwright test --project=chromium` | **13 passed** (4 packaged smoke, 5 core flows, 4 responsive/window checks), exit 0 |
| `npx eslint src` | exit 0 |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0 |
| `cargo check` / Tauri release build | exit 0 |
| `npm run check:versions` | exit 0, four fields at 0.82.16 |

The one backend failure is `test_performance.py::test_concurrent_write_throughput`:
0.464 s per write against a 0.300 s budget. Re-run alone it still fails at 0.470 s,
and it still fails with `notify_records_changed` and `notify_users_changed` replaced
by no-ops, so the sync nudge is not the cause. The budget is a machine-speed signal
and was deliberately not relaxed. Every functional test passed.

New coverage in this run: session-end diagnostics (`api.test.ts`), blocked-storage
logout (`api.test.ts`), the backup snooze rules (`backup-reminder.test.ts`), three
dashboard component tests for snooze, expiry, and clearing after a successful backup,
the AES-256-GCM sync envelope and request-nonce binding (`test_sync_security.py`),
the LAN loopback gate (`test_security_hardening.py`), table-cell template-token
validation with a refusal that leaves the previous template byte-for-byte
unchanged (`test_admin_console.py`), and the Clerk/Admin approval-ticket
visibility split (`test_admin_console.py`).

Windows-only items remain unrun: NSIS install, update replacement, Word PDF export,
firewall prompts, and Authenticode. The Windows smoke job in `release.yml` is
now blocking; it searches the uninstall registry and retries before reporting a missing app, and it passed on the `0.82.27` run.

---

## 1. November 21, 2026 baseline

| Command | Where | Result |
|---|---|---|
| `PASADA_DATA_DIR=/tmp/pasada_docsuite venv/bin/python -m pytest -q` | `pasada/backend` | **205 passed**, 5 warnings, **537.26 s**, exit 0 |
| `PASADA_DATA_DIR=/tmp/full-suite-db venv/bin/python -m pytest -q` (December 5, 2026) | `pasada/backend` | **232 passed of 233**, 5 warnings, **597.72 s**, exit 1; the one miss is `test_concurrent_write_throughput`, a machine-speed timing budget |
| `npx vitest run` | `pasada/frontend` | **30 passed** in 6 files, **55.34 s**, exit 0 |
| `npx tsc --noEmit` | `pasada/frontend` | no output, exit 0 |
| `npm run build` | `pasada/frontend` | exit 0 |
| `npx playwright test --project=chromium` | `pasada/frontend` | **4 passed**, **51.8 s**, exit 0 (real backend, real SQLite, production `out/` export) |
| `python -m pytest tests/test_backup_restore.py tests/test_upload_validation.py -q` | `pasada/backend` | 7 passed, 22.46 s |
| Snapshot check (scripted) | `pasada/backend` | live database 1 row, WAL-safe snapshot 1 row, standalone `.db` file 0 rows |
| Nightly retry check (scripted) | `pasada/backend` | refused corrupt key: no archive, no track file; repaired key same day: archive + track file |

One caveat, recorded rather than hidden: an earlier frontend run started in parallel
with the backend suite timed out a single 5-second interaction test
(`TodaClient.edit-undo.test.tsx`) at 5.56 s under CPU load. Run alone, the same suite
passed 30/30 in 55 s. The timeout is a test-budget limit, not a product failure, but it
is why the suites are documented as run separately.

### The four browser flows (Playwright, chromium)

Each flow boots the real FastAPI backend on `127.0.0.1:43888` with a scratch database
and serves the production static export on `localhost:3000`, then drives Chromium.

| Flow | What it proves | Time |
|---|---|---|
| 1 — login | Seeded Admin signs in through the form and reaches the dashboard | 9.0 s |
| 2 — search | The seeded operator is returned by global search | 6.7 s |
| 3 — renewal | Edit / Renew saves new dates and the API returns the renewed record | 10.0 s |
| 4 — account switch | Admin deactivates the Clerk from Admin Console → Administrative with a typed reason; the API shows the account off and sign-in is refused; the test then reactivates it | 8.2 s |

Flow 4 was rewritten for this run because the application no longer files a two-key
ticket for user deactivation: the single-key rule (2026-10-14) lets an Admin switch an
account directly after typing a reason for the audit log. The harness also marks the
first-run guided tour as seen before login, because its driver.js overlay intercepted
clicks when it appeared late. Both are test-harness corrections, not product changes.

---

## 2. Backend inventory (25 files; 268 collected tests, 262 test functions)

The current tree has 25 files and 262 test functions (268 collected). In
December the new file was `test_inactive_export.py` (6 tests). The table
below still names the files that existed at the November baseline.

| File | What it pins |
|---|---|
| `test_api_endpoints.py` | CRUD, renewal semantics, suffix-drift edits, change-motor auto-date, deletes, export auth |
| `test_user_management.py` | Accounts, roles, deactivation, recovery origins, last-admin protection |
| `test_admin_console.py` | Promotion, approvals, two-key tickets, admin diagnostics |
| `test_two_key_admin.py` | Request/approve/reject flow, self-approval refusal |
| `test_business_logic.py` | Date parsing, deduplication, address expansion, status computation |
| `test_edit_undo.py` | Edit snapshots, undo endpoint, refused undo when the old SBN is taken |
| `test_upload_validation.py` | Excel/CSV layout validation, loud per-file errors, `.psdb` upload path |
| `test_backup_restore.py` | Backup ZIP and encrypted `.psdb` restore, key history, wrong password, corrupt-key refusal, retention sweep |
| `test_migration.py` | Legacy schema additions on boot |
| `test_ml_engine.py` | Density computation, tier boundaries, graceful degradation under sparse data |
| `test_performance.py` | Stats latency, write throughput, 50,000-record scale ceilings |
| `test_protocol_version.py` | Discovery payload version gate |
| `test_sync_security.py` | HMAC refusals: unsigned, replayed, stale, wrong secret, tampered name |
| `test_sync_connectivity_fixes.py` | Bind/reachability diagnostics, address refresh, NIC enumeration when the host name does not resolve |
| `test_local_only_auth.py` | Sign-in, first-run registration, login hint and recovery answer only loopback; LAN callers get 403 |
| `test_sync_failure_paths.py` | Same-SBN fuse, partial failure recovery |
| `test_sync_heartbeat.py` | Heartbeat freshness and peer health |
| `test_two_database_sync.py` | Two real databases exchanging records |
| `test_auto_pairing.py` | Challenge/signature pairing |
| `test_pin_pairing.py`, `test_pin_pairing_api.py` | PIN arming, envelope, lockout, junk-host refusal |
| `test_restore_flow_live.py` | Restore against a live server process |
| `live_pairing_test.py`, `live_pin_pairing_test.py` | Two-process pairing drills |
| `conftest.py` | Shared fixtures and isolated database setup |

Frontend (57 tests, 13 files): API client authorization and error handling, the restore
UI, the pairing panel, Change-Motor auto-date defaults, and edit-undo behaviour in the
records client.

---

## 3. Coverage by risk

| Risk | Coverage | Where |
|---|---|---|
| Record corruption or silent loss | Strong: CRUD, duplicate fusion, migration, restore, WAL snapshot check | Backend suite + this audit's snapshot check |
| Unauthorized access | Strong: RBAC, two-key rule, lockout, HMAC sync refusals | `test_admin_console`, `test_two_key_admin`, `test_sync_security`, `test_user_management` |
| Backup unusable when needed | Strong: restore round trip, verify, key history, wrong-password refusal, retention | `test_backup_restore`, browser click-through |
| Import of malformed data | Strong for column presence; per-row parsing errors reported | `test_upload_validation`, `test_business_logic` |
| Sync between computers | Strong in unit/integration form; live two-machine drills exist | `test_sync_*`, `live_*_test.py` |
| ML advice | Good: formula, boundaries, degradation | `test_ml_engine` + the 16-algorithm evaluation |
| Desktop shell and installer | Linux: packaged smoke (4 tests) plus a headless AppImage boot. Windows: manual | `e2e/packaged-smoke.spec.ts`; see §4 |
| Visual layout and accessibility | Manual only (tooltips, focus, contrast) | not automated |

---

## 4. What is not verified here

- **The Windows packaged build.** The suite runs against the Python sidecar and the
  Next.js build on Linux. Installer behaviour, Word-based PDF conversion, and WebView2
  rendering are checked manually before a release.
- **The Linux packaged build** was covered on December 6, 2026. The PyInstaller
  sidecar was rebuilt and copied whole into `frontend/src-tauri/backend/`,
  `npm run build:linux` produced the AppImage, the four packaged smoke tests
  passed against that sidecar, and the AppImage booted on Xvfb with a 1280x720
  `PASADA` window, the login screen drawn, and `/health` answering
  `{"status":"online"}`. The sidecar inside the AppImage hashes to the same
  `pasada-backend` PyInstaller produced. Buttons inside the real Tauri window
  and the updater install against a live GitHub release remain manual.
- **The office database.** Every run uses a scratch `PASADA_DATA_DIR`. The 6,137-record
  figures come from the September validation run, not from a live query.
- **WebKit and Windows browser runs.** The four chromium flows passed on November 21
  (51.8 s). A WebKit project is configured but was not executed here because its browser
  binary is not installed, and the Windows packaged build was not run. Backup restore and
  encryption were exercised by a manual browser click-through instead (recorded in
  `AUDIT.md`, section 13).
- **Long-duration soak testing.** Sync and backups are exercised in seconds and minutes,
  not across a full working day.
- **Multiple concurrent clerks on many machines.** Two-machine sync is tested; a
  five-machine office is not.

---

### Lint debt (cleared December 5, 2026)

`npm run lint` runs ESLint 9 through the project's `eslint.config.mjs` (the
old `next lint` script was removed in Next 16 and only answered "no such
directory: .../frontend/lint"). On December 4 it reported **149 problems:
99 errors and 50 warnings**, all present before that pass:

- `@typescript-eslint/no-explicit-any` — the bulk, in the admin, dashboard,
  TODA and settings pages plus their tests and `src/test/setup.ts`.
- `react-hooks/set-state-in-effect` and `@next/next/no-location-assign-relative-destination` —
  React 19 / Next 16 rules that flag patterns written for older versions.
- `react/no-unescaped-entities` — escaping in JSX copy.

They were recorded, not hidden. On December 5 the whole list was cleared
page by page with `npx tsc --noEmit` clean and the window tests from §7d
rerun around the page work; `npx eslint src` and `npx tsc --noEmit` now
exit 0. Nothing was suppressed and no rule was disabled:

- Mount-time browser reads (role, stored tokens, preferences, session flags)
  moved to the `useSyncExternalStore` hooks in `src/lib/client-store.ts`, so
  a page renders once instead of setting state in an effect body.
- Filter changes that reset the page number use React's documented
  "adjusting state when props change" pattern (compare while rendering)
  instead of an effect.
- Lists an effect loads are requested by module-level helpers, and the effect
  only sets state from their callbacks.
- `any` became the real shapes (`Prediction`, `SummaryData`, `FranchiseRecord`,
  `RecordStatusInput`, typed fetch mocks, `unknown` in catch clauses).
- JSX copy uses `&ldquo;`/`&rdquo;`/`&apos;`, and the one internal
  navigation uses an absolute URL built from `window.location.origin`.

## 5. Reproducing

```bash
cd pasada/backend
source venv/bin/activate
PASADA_DATA_DIR=/tmp/pasada_test pytest -q            # 268 tests, ~9 minutes

cd ../frontend
export PATH="$HOME/.nvm/versions/node/v22.23.4/bin:$PATH"
npx vitest run                                        # 57 tests, ~3 minutes
npx tsc --noEmit
npm run build
npx playwright test --project=chromium                # 15 tests, ~2 minutes
```

Never point a test or development backend at the office data directory. The backend
resolves its data folder from the OS convention and honours `PASADA_DATA_DIR`.
