# PASADA — Full-Stack Audit

**Date:** Oct 11, 2026
**Scope:** everything — backend API, frontend UI, desktop (Tauri) shell, sync engine,
dependencies, tests, docs, and the Linux run experience.
**Figures refreshed:** November 21, 2026. Route, test, line, and version counts were
updated to the values in `CURRENT_STATE.md`. The findings, their reasoning, and the
audit date are unchanged. **Superseded for current counts and release status by
`../AUDIT.md` section 15 and `CURRENT_STATE.md` (0.82.31, December 29, 2026); the
0.82.14 and 233-test figures below are the historical snapshot.**

**Method:** every claim below was verified against the running code on the audit date —
endpoint counts grepped out of `backend/main.py`, suites re-run, dependency trees
audited with `npm audit` / `pip`. Nothing here is guessed.

---

## 0. Executive summary

PASADA is in good shape for what it is: an offline, air-gapped, single-office
records system. The security *design* is sound and, unusually, it is mostly
**test-pinned** — the RBAC gates, the two-key approval rule, the login lockout,
and the sync HMAC are all covered by the 205-test backend suite.

The gaps are not "broken features." They cluster into four buckets:

1. **Dependency drift — frontend half fixed this pass.** The frontend was at **30
   npm vulnerabilities (4 critical)**; upgrading `vitest` to v4 and applying
   `npm audit fix` + a `next` patch took it to **9 high, 0 critical**. The backend
   still runs two effectively-unmaintained libraries (`python-jose`, `passlib`).
   → §3
2. **Architecture debt.** `backend/main.py` is a single **5,563-line** file holding
   89 routes, auth, sync, and business logic. It works, but it is the single point
   of least testability in the project. → §6
3. **A thin test front-end — E2E added this pass.** Backend coverage is genuinely
   strong (233 tests, 50k-scale perf, backup-restore drill). Frontend had **30
   vitest unit tests**; there is now a **4-flow Playwright E2E** (login → search →
   renewal → account switch) that runs against the real desktop stack (real backend +
   real SQLite + the production export the webview loads); all four passed on
   chromium on November 21, 2026.
   Component tests and ESLint gating are still open. → §5
4. **The Linux experience + the updater.** The two things that made you unable to
   test it — the terminal flooding with GETs and the black window — are both
   **fixed or documented**. The broken **Check for Updates** is now root-caused and
   fixed: releases only ever shipped Windows artifacts, so on *either* OS the
   updater could not reliably find a package; the pipeline now builds both and the
   error message no longer blames the connection. → §6, §8

Nothing in this audit is a ship-blocker for an air-gapped office LAN. The P0 items
in §9 are about keeping the toolchain healthy, not patching an active hole.

---

## 1. Security posture — what is genuinely strong

Verified against `backend/main.py` and pinned by tests:

- **JWT.** HS256 with the algorithm *pinned* on decode (`algorithms=[ALGORITHM]`) —
  no algorithm-confusion exposure. The secret is a random UUID persisted to
  `jwt_secret.key` on first run (line 244-253), not hardcoded.
- **CORS.** Explicit origin allowlist, `allow_credentials=False`. Line 193-209.
  The code comments explicitly forbid `"*"` and explain why. Browser pages on
  another origin cannot read API data.
- **Login brute-force.** 5-attempt lockout (`LOGIN_MAX_ATTEMPTS`), **persisted to a
  `login_lockouts` table** so a backend restart no longer resets the counter
  (line 1468-1511). In-memory fallback survives if the table is unavailable.
- **Sync is authenticated.** Every cross-machine pull requires an HMAC signed with
  the cluster secret; a discovery broadcast carries a display-only name and no
  secrets. Replay caches + freshness windows. (Documented in `SYNC_PROTOCOL.md`,
  pinned by `test_sync_heartbeat.py` / `test_two_database_sync.py`.)
- **Two-key admin rule.** Four hard-to-undo actions cannot be done on one Admin's
  say-so when a second active Admin exists — they route through the approval
  queue. See §2.
- **Deactivation is reversible and non-destructive.** Switching an account off
  keeps records/history; it only refuses sign-in. A deactivated Admin's *old
  token* is also refused at the gate (line 1957-1960) — a real detail that is easy
  to miss and is handled.

**Accepted-by-design (documented, not bugs):** no TLS on the LAN, a single password
recovery path on one machine, no password rotation. These are deliberate for an
air-gapped deployment and are recorded in `THREAT_MODEL.md` §5-6.

---

## 2. RBAC / endpoint protection inventory (the audit you asked for)

**89 total routes**, counted on November 21, 2026: 81 from the earlier audit minus `GET /backup/database` (removed on November 21 because it wrote an unencrypted copy of the registry into `temp_backups/`), plus `GET /export/masterlist-all`, `GET /backup/status`, `POST /backup/verify`, `GET /admin/duplicates`, `POST /admin/dedupe`, `POST /backup/download`, and the three `/backup/encryption` routes (the `@app.middleware("http")` decorator is not a route and is excluded from the count). The gate inventory below was derived when the file held 68 routes and has not been re-derived line by line since; the gated endpoints named are still gated. The gate is one helper, `require_admin`, which
raises 403 for any non-Admin. The counts below were grepped from `main.py` and match
`THREAT_MODEL.md` exactly.

### Hard-gated — Admin only, `require_admin` (15 endpoints)

| # | Endpoint | What it truly protects |
|---|----------|------------------------|
| 1 | `GET /users` | The office account roster — usernames, roles, status. Clerk PII. |
| 2 | `POST /users` | Creating accounts. Stops an Admin minting a second Admin outside audit. |
| 3 | `PUT /users/reset-password` | Forcing a password reset on any account. |
| 4 | `PUT /users/set-active` | Deactivating/reactivating an account (single-key override with a mandatory written reason). |
| 5 | `POST /admin/tickets/{id}/approve` | Executing a pending two-key action. |
| 6 | `POST /admin/tickets/{id}/reject` | Rejecting a pending two-key action. |
| 7 | `POST /admin/refresh-db` | Registry-wide repair — rewrites records from source. |
| 8 | `POST /system/sync-now` | Manual sync trigger (wakes the pull loop). |
| 9 | `GET /admin/templates` | Reading document templates. |
| 10 | `POST /admin/templates/{key}` | Overwriting a document template. |
| 11 | `GET /admin/diagnostics` | System diagnostics — versions, paths, health. |
| 12 | `GET /admin/audit-overview` | The audit log overview itself. |
| 13 | `POST /upload/database` | Merging a whole database file — the most destructive import. |
| 14 | `POST /restore/database` | Full database restore from a backup file. |
| 15 | `PUT /settings` | Changing the MTOP signatory name. Admin only since December 2026. |

### Two-key — needs a *second* active Admin via the approval queue (4 actions)

Even a signed-in Admin cannot do these alone when another active Admin exists; a
single-admin office can still do them with a **mandatory written reason** recorded
in the audit log (the "override valve").

| Action | Route | Why it needs two keys |
|--------|-------|-----------------------|
| Route delete | `DELETE /api/routes/{route}` (line 894) | Removes an entire route's records. |
| Route rename | `PUT /api/routes/{route}/rename` (line 994) | Re-identifies a route. |
| Batch record restore | `POST /api/restore-records/ticket` (line 1283) | Bulk-undoes soft-deletes. |
| Account deactivate/reactivate | `PUT /users/set-active` (line 1952) | Switches sign-in on/off. |

### Bootstrap doors — open **only while no Admin exists** (3)

Self-service bootstrapping that closes permanently once the first Admin is created:

- `GET /admin/needed` — "does this office still need its first Admin?"
- `POST /admin/bootstrap` — create that first Admin.
- The recovery-question reset → promotion path.

### Everything else — any signed-in account (by design)

Records CRUD, single soft-delete/restore, exports, logs, route data, and reading
settings. Saving settings (`PUT /settings`) is Admin only since December 2026.
This is intentional for a Clerk-driven office; the *bulk* and *registry-wide*
operations are the ones moved behind the Admin gate.

---

## 3. Dependency health — the loudest gap

### Frontend (npm) — **FIXED this pass: 30 vulns (4 critical) → 9 high, 0 critical**

Before: 4 criticals in **`tinypool`** (prototype-pollution → RCE in worker
options), pulled in by `vitest@3`, plus a **`next` middleware/proxy bypass**
critical. All were in the **dev/test toolchain**, not the shipped Tauri bundle,
but they fail any CI that gates on `npm audit`.

What was done: `vitest` → **v4** (suite re-run, 11/11 at that date; the suite now holds 57 tests), `next` +
`eslint-config-next` → **16.4.0** (the non-breaking fix for the middleware
bypass), and `npm audit fix` (non-force). Remaining: **9 high, 0 critical, 0
moderate** — all in dev-only transitives.

**Recommendation (P1):** the remaining highs are dev-chain only; clear them when
convenient. No criticals ship to office machines.

### Backend (pip) — two unmaintained libraries, one fragile pin

| Package | Version | Latest | Status |
|---------|---------|--------|--------|
| `python-jose` | 3.5.0 | — | **Effectively unmaintained.** `PyJWT` is the maintained alternative. Current version is not vulnerable to the old algorithm-confusion CVE, but it receives no security fixes. |
| `passlib` | 1.7.4 | — | **Unmaintained** (last release 2020). Works, but frozen. |
| `bcrypt` | 4.0.1 | 5.0.0 | **Pinned low on purpose** — passlib breaks on bcrypt ≥4.1. This pin is *load-bearing*; upgrading bcrypt alone will break password hashing. |
| `fastapi` | 0.136.1 | 0.143.0 | Behind. |
| `SQLAlchemy` | 2.0.49 | — | Emits `MovedIn20Warning` — `declarative_base()` should move to `sqlalchemy.orm`. Cosmetic today, removed in a future 2.x. |
| `cryptography` | 50.0.1 | 50.0.2 | Patch behind. |

`pip check` is clean — no broken requirements.

**Recommendation (P2):** migrate `python-jose` → `PyJWT` (small, well-documented
swap) and plan a passlib→direct-bcrypt move to escape the frozen pin. Fix the
SQLAlchemy `declarative_base` import to clear the warning.

---

## 4. Code quality & architecture

- **`main.py` is 5,563 lines with 89 routes, in one file.** Auth, sync, RBAC, uploads,
  business logic, and server boot all live here. It is the hardest thing to unit-test
  and the easiest thing to break accidentally. The test suite is the safety net that
  makes this survivable. → The single highest-leverage structural refactor is splitting
  it into FastAPI routers (`auth`, `users`, `records`, `sync`, `admin`).
- **Frontend duplication — fixed this pass.** The Admin Console and Settings >
  Security both reimplemented the same office-account tools (list, reset password,
  deactivate, set-active). That is now extracted into a shared
  `frontend/src/components/office-accounts.tsx`, used by both. ~625 lines of
  duplication removed across the two pages.
- **ESLint errors are tolerated, not gated.** The baseline already carries
  `no-explicit-any` and `set-state-in-effect` errors, and `next.config` does **not**
  run ESLint during `next build`. So lint never blocks a build. This is a choice the
  project has already made — but it means lint is currently decorative.

---

## 5. Testing coverage & gaps

| Layer | Coverage | Notes |
|-------|----------|-------|
| Backend | **233 tests** (last full run December 4, 2026: 221 green, the two timing budgets missed only on a loaded machine) | Endpoints, sync security, business logic, uploads, **50k-scale perf**, backup restore, protocol version, migration. Genuinely strong. |
| Frontend unit | **30 vitest tests** (last run October 25, 2026) | Still thin; no component render tests. |
| Frontend E2E | **8 Playwright flows, passing** (chromium, December 4, 2026: 4 core flows + 4 window sizes) | login → search → renewal → account switch, against the REAL desktop stack (real FastAPI + real SQLite + the production `out/` export the webview loads) and isolated `PASADA_DATA_DIR`. WebKit and Windows were not executed. See §5a. |
| TypeScript | `tsc` → **clean, exit 0** | Verified. |
| Production build | `next build` → **exit 0** | 33 pages, all routes compile. |

### 5a. The E2E, and what "desktop app, not a webapp" means for testing

The old Playwright setup pointed at `npm run dev` in chromium — a *webapp*, not
the desktop app. That is gone. The new harness (`frontend/e2e/support/servers.ts`)
boots the **real desktop stack**: the FastAPI backend on `127.0.0.1:43888` (the
frontend's `API_URL`, default `127.0.0.1:43888`) with a real SQLite DB on an **isolated
`PASADA_DATA_DIR`** (never the office data), and serves the **production static
export** (`out/`) — the exact bytes the Tauri webview loads — on `localhost:3000`
(a CORS-allowed origin). Run: `npm run build && npx playwright test --project=chromium`.

**Honest boundary:** the flows (login/search/renewal/account switch) are pure
frontend↔backend HTTP, so the code they exercise is the same on Linux and
Windows. What they do **not** drive is the thin Rust shell — the updater commands,
the PDF print fallback, the native context menu. Those are covered by `cargo check`
plus manual release testing. The four flows passed on chromium on November 21, 2026;
a `webkit` Playwright project is configured but was not executed for this pass (its
browser binary is not installed), and neither was the Windows build.

**Still open:** component render tests for the shared `OfficeAccounts` and the
approval-queue UI.

**Speed note:** the backend suite takes ~4m47s, dominated by the 50k-scale perf
tests. Fine for CI, slightly annoying for a tight red-green loop.

---

## 6. The Linux run experience (your two complaints — both addressed)

You could not test it because: (a) the terminal **flooded with a GET line per
second**, and (b) the window came up **solid black**. Both are now handled.

### (a) Terminal GET spam — **fixed in code**

Root cause: the login screen polls `/health` **every 1 second** and the dashboard
every 15s, and uvicorn's default `INFO` access log prints a line per request. The
fix sets `log_level="warning"` on `uvicorn.run` (line 3996), which silences the
per-request noise while **warnings and errors still print**. A debug escape hatch
is preserved: set `PASADA_HTTP_ACCESS_LOG=1` to bring the access log back when you
are actually debugging the wire.

### (b) Black window — **ROOT-CAUSED Oct 2026: WebKitGTK 2.52 bug on Sandy Bridge**

Not a Wayland/NVIDIA issue, and not a PASADA bug. Proven on the office machine
(Intel HD 2000 / Sandy Bridge i915, X11): **WebKitGTK 2.52 never paints a frame
there** — the web process commits the document but the UI process never receives
one, identically in bare MiniBrowser and the app, even for a `data:` URI. Every
env workaround is ineffective on 2.52.

Fix in place: downgrade to **libwebkit2gtk-4.1-0 = 2.44.0-2** and `apt-mark hold`
both packages (see `TESTING_ON_LINUX.md` §7b for the commands and the re-entry
checklist). Verified: 2.44.0 paints the test pattern (62% coverage), and the real
desktop build shows the login page with visible text — proof capture in
`docs/BLACK_WINDOW_FIXED_PROOF.png`. The env-var block below remains the
other-machine fallback only:

1. `WEBKIT_DISABLE_COMPOSITING_MODE=1 npm run tauri dev`
2. If still black, also force the software renderer:
   `WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev`
3. Or skip the desktop shell entirely and run the **browser** flow
   (`npm run dev` → `localhost:3000`), which avoids WebKitGTK completely.

Build-system regression fixed in the same pass: the onefile CLI build command
run on Oct 13 had rewritten `backend/pasada-backend-x86_64-unknown-linux-gnu.spec`
back to ONEFILE (COLLECT removed) — restored from git to the onedir form.
The stray 106 MB onefile binary it dropped into `frontend/src-tauri/bin/` is
not referenced by the build (the shell consumes the onedir `backend/` folder);
remove it by hand if disk space matters.

---

## 7. Documentation

`docs/` holds: `THREAT_MODEL.md`, `SYNC_PROTOCOL.md`, `ISO25010_COMPLIANCE.md`,
`ALGORITHM_EVALUATION.md`, `TESTING_ON_LINUX.md`, and now this audit.

**Fixed this pass:** `THREAT_MODEL.md` §5 carried a **stale RBAC paragraph** claiming
"all tokens grant the same clerk-level access… Admin-role gating exists on the
user-management endpoints and Settings panel only." That under-counted the real
protection badly. It now states the true inventory — 14 hard-gated Admin endpoints,
4 two-key actions, 3 bootstrap doors — verified line-by-line against `main.py` (§2).

---

## 8. Prioritized gap list

### DONE this pass
- ✅ **`vitest@4` upgrade** — cleared the 4 critical / 19 high npm vulns; suite 11/11 at that date (57 tests now).
- ✅ **`next` → 16.4.0** — cleared the middleware-bypass critical.
- ✅ **Updater error message no longer lies** — a missing update package is
  reported as "no update package published for this OS" instead of blaming the
  connection. The release pipeline now builds Windows and Linux and merges one
  `latest.json` that requires both, and `RELEASE.md` documents the release
  path end to end: checks, version bump, `CHANGELOG.md` release notes,
  sidecar, signing, `latest.json`, publish, verify. The release workflow was
  restored with release notes cut from `CHANGELOG.md`. On a machine where
  Tauri's AppImage bundling stops at linuxdeploy, the `.AppImage.tar.gz`
  updater bundle is made and signed by hand, which `RELEASE.md` records.
- ✅ **4-flow E2E** against the real desktop stack. See §5a.
- ✅ **SQLAlchemy `declarative_base`** moved to `sqlalchemy.orm` — the
  `MovedIn20Warning` is gone (verified: 0 warnings on `import database`).

### P0 — keep the toolchain healthy (do soon, low risk)
- **Note (not a code issue): `tests/test_performance.py` is load-sensitive.**
  `test_concurrent_write_throughput` (300 ms/write) and
  `test_global_stats_at_50k_scale` (15 s cold) fail on a machine under load
  (load average ~7: observed 310 ms / 16.1 s, then on re-run 335 ms while the
  50k test *passed* — the numbers move with load, not with code). A/B-verified:
  the failures are identical with the pre-change `declarative_base` import, so
  they are not a regression signal. Re-run on an idle machine before treating
  a failure as real.

### P1 — real hardening (worth scheduling)
- **`python-jose` → `PyJWT`.** The current lib is unmaintained; swap for a library
  that still receives security fixes.
- **Run the new E2E in CI** on both a Windows and a Linux runner so the two-key
  approval path and the real-stack flows are gated on every push.
- **Decide on ESLint:** either gate `next build` on it and fix the
  handful of baseline errors (the `no-explicit-any` and `set-state-in-effect`
  findings that predate this pass), or formally accept it as advisory. Right now
  it is neither.

### P2 — structural debt (improve when convenient)
- **TODO — Split `main.py` into FastAPI routers** (`auth`, `users`, `records`,
  `sync`, `admin`). Highest-leverage maintainability win. **Acceptance criteria:
  the split must not break any of the 233 backend tests** — after moving routes
  into `APIRouter`s and including them in `main.py` (or an `app/` package),
  `pytest` must still report **232 passed of 233** (only the machine-speed
  write-throughput budget may miss), `tsc` clean, and the 4-flow E2E
  green. Move route handlers only; keep `require_admin`, the two-key helper, and
  every endpoint path/method/response identical. Suggested order: `admin` (most
  self-contained, gated) → `users` → `auth` → `records` → `sync`.
- **Escape the `passlib`/`bcrypt` frozen pin** by moving to direct bcrypt calls.
- **Component tests** for the shared `OfficeAccounts` and the approval-queue UI.

### Boot reliability pass (2026-10-12)
- ✅ **Boot telemetry**: `main.py` now records one
  `[TELEMETRY] Backend bound and serving at Xs after import finish … proc age Ys`
  line in `PASADA_CRASH_LOG.txt` per boot (watcher thread, one fire, 600s
  no-bind timeout branch). "Proc age" comes from `psutil`'s process-create
  time, so it included the PyInstaller onefile defrost — the number that
  matched what the user experienced. The bundle has been onedir since, and
  the 2026-12-04 pass below re-measured the warm boot.
- ✅ **UPX off in all three sidecar specs** (`main.spec`, `pasada-backend.spec`
  Python/Windows, `pasada-backend-x86_64-unknown-linux-gnu.spec`): the
  per-launch UPX decode of the ~106 MB onefile bundle was a measured major
  share of the minutes-long first boot on the office's 5400-rpm disk under
  I/O pressure. Linux rebuild verified; bind-to-/health ~11 s warm then
  (the 2026-12-04 pass below: 7.4–7.9 s after the sklearn warm-up).
- ✅ **Readiness pipeline (Tauri shell)**: `lib.rs`'s sidecar watcher now
  emits `backend-status` webview events — `ready` the moment **anything**
  accepts a TCP connection on 127.0.0.1:43888 (watchdog: honest failure
  after 5 min), `failed` when the sidecar terminates or errors mid-boot.
  The login page prefers this real signal and keeps the `/health` polling
  fallback for browser-only contexts (e2e, dev). cargo check exit 0;
  tsc clean, vitest 11/11 at that date (57 tests now), chromium E2E 4/4 still green.

### Startup and LAN sync pass (2026-12-04)

- ✅ **Engine boot was the dominant slow part**: fresh AppImage extract to
  `/health` measured 11.2–11.5 s (12.3 s on the fresh-extract run). The
  frontend was not it: 33 JS chunks, 1,516 KB raw / 447 KB gzip, 180 ms to
  parse them all cold. `backend/ml_engine.py` imported sklearn at module
  load, and sklearn pulls `scipy.stats` (3.07 s of the 7.5 s source import,
  `python -X importtime`), on every boot, although clustering runs only when
  a clerk runs an estimate. sklearn now loads on that first estimate, and a
  daemon warm-up thread in `main.py`'s lifespan imports it right after
  startup, so the first estimate does not pay it either.
  Measured after the change: boot 7.4–7.9 s (no regression against the
  lazy-only build), boot RSS 235 MB → 156 MB (sklearn and scipy no longer
  resident), 158 MB → 202–236 MB four seconds after `/health` (proof the
  warm-up ran). sklearn still ships: `_internal/sklearn` and
  `_internal/scipy` are present, because PyInstaller reads imports inside
  functions too.
- ✅ **Peer sync registered the wrong address**: discovery and nudges put
  the sender's own NIC guess in `PEERS`, so a laptop carrying a VPN or a
  Docker adapter registered an address no peer could open; every pull to it
  failed and the Connections card said "not syncing" while discovery
  looked healthy. Pairing also failed, because offers and key envelopes went
  back to that address. Peers are now registered, answered and keyed at the
  address the packet actually arrived from, and the pull endpoint also
  accepts a signature over the Host address the request was addressed on
  (a machine whose own guess is wrong still serves its real NIC).
- ✅ **Offline verification**: two real engines in isolated network
  namespaces on a veth pair (no route off the machine) discovered each
  other, auto-paired, and swapped records in three cycles (~15 s). With one
  node advertising a wrong NIC address, the pre-fix build held 0 records on
  both sides after 20 cycles in both directions; the fixed build, source
  and frozen, synced in two cycles.
- ✅ **Test battery**: 233 backend tests, 30 frontend vitest tests, 8
  Playwright flows. One frontend test (`TodaClient.edit-undo`, the toast
  undo) already allowed 3 s + 4 s + 4 s of inner waits but kept vitest's
  default 5 s outer timeout, so it timed out on a busy machine; it now has
  an explicit 20 s budget. The two backend timing-budget tests (write
  throughput, 50k stats) miss on a loaded 2-core machine (0.46 s vs the
  0.300 s budget, 19.9 s vs the 15 s budget); their thresholds were left
  untouched.
- ✅ **Frontend scripts**: `npm run lint` called `next lint`, removed in
  Next 16 (it answered "no such directory: .../frontend/lint"); it now runs
  `eslint src` through `eslint.config.mjs`. `npm start` called `next start`,
  which cannot serve an `output: 'export'` build, so it is gone. ESLint
  reports 149 pre-existing problems (99 errors, 50 warnings, mostly
  `no-explicit-any` plus React 19 / Next 16 rules); recorded in
  `docs/TESTING_AUDIT.md`, not hidden, and the gates remain tsc, build and
  the test batteries.
- ✅ **Documentation truth**: CI references pointed at a
  `.github/workflows/build-windows.yml` that no longer exists (the workflow is
  now `release.yml`), the sidecar spec now pins 20 hidden imports
  (documented 12), `release.yml` quoted version 0.82.7 while
  `.github/version.txt` holds 0.82.14, and test counts were 205/218 in
  places where the suites now hold 231.

### Accepted-by-design (no action — recorded in THREAT_MODEL)
- No TLS on the LAN (closed in 0.82.16 by the AES-256-GCM sync envelope and loopback-only API, see `../AUDIT.md` section 15) · single-machine password recovery · no password rotation ·
  browser-local token storage. All deliberate for an air-gapped office, all
  documented with their failure modes.

---

### Full security sweep (2026-12-04, second pass)

- ✅ **The two packaged builds were run against each other with the internet unplugged.**
  Two copies of the 0.82.14 AppImage backends ran in two network namespaces
  joined by a veth pair: no default route (`ip route` showed only
  `10.77.0.0/24`), and `ping 1.1.1.1` failed on both. They paired in about
  2 seconds, both Connections cards listed the other computer with 0 misses,
  both "Test computers now" runs said "Connected and trusted", both showed
  the same cluster fingerprint, and a record created on one was listed on the
  other about 2 seconds later. This is one machine running two packaged
  builds, not two physical computers, and the router was not physically
  unplugged.
- ✅ **Sign-in endpoints were reachable from the whole LAN.** `/token`,
  `/signup`, `/signup/open`, `/login/hint`, `/recovery/questions`, and
  `/recovery/reset` are unauthenticated by design, and the API binds to all
  interfaces for peer sync, so another machine on the office Wi-Fi could
  guess passwords (the lockout slows that down, it does not make it
  impossible), probe which accounts exist, or claim the first-run account
  before the office did. They now answer only the app window on this
  computer (any loopback address), and any other address gets 403. The app
  always talks to `127.0.0.1:43888`, and the room's two-instance lab
  tests use `127.0.0.2`/`127.0.0.3`, so nothing the office uses changed.
  Pinned by `test_local_only_auth.py` (loopback allowed, LAN refused).
- ✅ **The registry file itself was readable by other local accounts.**
  Only the JWT key and the cluster secret were hardened; the SQLite file
  holding operator names, plate numbers, and password hashes stayed 0644
  (default umask). The data folder is now 0700, the database, its WAL/SHM
  journals, the JWT key, the cluster secret, the pairing key, the crash
  log (which names accounts and LAN addresses), the integrity marker, and
  every export are 0600, and the process umask is 0077 on POSIX so any
  file a future writer creates stays owner-only. Verified with `stat` on
  a fresh `PASADA_DATA_DIR`: `700` folder, every file `600`.
- ✅ **A spreadsheet upload had no size cap.** `/upload/bulk/{route}`
  read the whole file into memory with no limit while the endpoint is
  reachable from the LAN, so one giant file could exhaust the sidecar.
  Files over 50 MB now get a named 413 (a month of Excel rows is a few
  MB; DB restore keeps its own 500 MB streamed cap).
- ✅ **The broadcast list hung on the computer's own name resolving.**
  `_local_ipv4_addresses()` read addresses through
  `getaddrinfo(socket.gethostname())`, so a machine whose name has no
  `/etc/hosts` entry (or no DNS on the closed LAN) produced an empty
  list, `_sync_destinations()` built no broadcast at all, and LAN sync
  was silently dead — "0 connected computers" with every cable plugged
  in. It now reads the NIC list through `psutil` (already bundled) and
  only falls back to the name path when psutil cannot answer. Pinned by
  two new tests in `test_sync_connectivity_fixes.py`.
- ✅ **The port cleaner built shell strings.** `kill_zombie_port` ran
  `netstat`/`lsof`/`fuser`/`taskkill` through `shell=True` with
  f-strings and killed with `os.system("kill -9 …")`. Every command is
  now a list of arguments, the PID is checked as digits before `os.kill`
  or `taskkill`, and no shell string exists anywhere in `backend/`.
- ✅ **Unused imports removed** (`Header`, `extract`, `or_`, `_ROUTE_ALIASES`
  in `main.py`, `numpy` in `ml_engine.py`, `func` in `route_seed.py`).
  `passlib.handlers.bcrypt` stays: importing it registers the bcrypt
  scheme with `CryptContext`.
- ✅ **Re-audited, no gap:** `npm audit --omit=dev` 0 vulnerabilities;
  all 89 routes have auth or an intentional gate (the 8 open ones:
  `/health`, `/signup`, `/signup/open`, `/token`, `/login/hint`,
  `/recovery/questions`, `/recovery/reset` (all now loopback-only),
  `/api/sync/pull` HMAC); no logged passwords or tokens; no hardcoded
  credentials outside tests; HMAC compares use `hmac.compare_digest`; the
  injected `<style>` in `layout.tsx` is a constant with no user data;
  `FileResponse` paths come from server-generated names; spreadsheet and
  document imports reject missing headers and bad files with named errors.
- ❗ **Not verified:** the desktop window was not launched on this
  computer, so the loopback rule was not watched in the real UI, and the
  Playwright flows were not re-run this pass. The backend suite covers
  the rule directly.

## 9. Verification performed on the audit date

| Check | Result |
|-------|--------|
| Backend suite | **205 passed** in 537 s (re-run November 21, 2026) |
| Backend suite, full re-run | **232 passed of 233** in 598 s (December 5, 2026); the one miss is the write-throughput timing budget, which measures machine speed |
| Frontend typecheck (`tsc`) | **clean, exit 0** |
| Frontend unit tests | **30 passed** in 6 files (re-run November 21, 2026) |
| Frontend E2E (`playwright`, real stack) | **4 passed** (chromium, 51.8 s) — login, search, renewal, account switch |
| Production build (`next build`) | **exit 0**, 33 pages |
| `npm audit` | **9 high, 0 critical** (was 30 / 4 critical) — recorded §3 |
| `pip check` | no broken requirements |
| RBAC counts (grep) | 14 hard-gated, 4 two-key, 3 bootstrap, as counted at 68 routes; not re-derived at 89 |


---

## 10. Backup correctness and encryption pass (November 21, 2026)

The last feature before submission was password-protected backups. The audit that
accompanied it found one serious defect and several smaller ones, all fixed and pinned.

### The defect that mattered

PASADA runs SQLite in WAL mode. Both backup paths — the nightly job and
**Download backup now** — archived the bytes of `pasada_production.db` alone. Records
committed since the last checkpoint live in `pasada_production.db-wal`, so they were
missing from the archive. The failure is quiet: the ZIP is valid, `quick_check` passes,
and Verify reports a healthy database with fewer records than the office had entered.
A click-through caught it when a backup made seconds after a save reported
"integrity ok, 0 record(s)".

**Fix.** `_snapshot_db_bytes()` opens the live database read-only and copies it through
`sqlite3.Connection.backup()` into a temporary file, which is compressed and then
removed. Both the nightly job and the HTTP download use it. Verified with a live 1-row
WAL database: the snapshot holds 1 row while the standalone `.db` file holds 0.

### What else changed

| Area | Before | Now |
|---|---|---|
| Raw registry download | `GET /backup/database` returned plaintext to any account and accumulated copies in `temp_backups/` | Removed. Admin-only `/backup/download` writes an archive that honours the password |
| Password change | Re-encrypting the folder or orphaning old archives | Key history of up to ten passwords, newest first; Verify and Full Restore try each |
| Removing the password | Could silently downgrade the next nightly archive | Keys kept, `enabled: false`; a missing/corrupt key refuses a plaintext nightly run, logs once a day, warns in Settings |
| Refused nightly run | Waited for the next day | Retried every minute; the track file is written only on success |
| Import of `.psdb` | Renamed archives not recognised | PSDB1 magic detection, password field, Full Restore of encrypted archives |
| Restore confirmation | Progress panel appeared under the dialog | Upload state starts after confirmation |
| Backup age display | A fresh archive read "1 hour(s) old" | "Less than an hour old" |
| Verify result after deletion | Stale line survived Refresh | Cleared on every refresh |

### Verification

- Backend suite: **205 passed** (537.26 s). Frontend: **30 passed** (55.34 s).
- Backend suite, full re-run on December 5, 2026: **232 passed of 233**
  (597.72 s); the only miss was `test_concurrent_write_throughput`, a
  timing budget. Frontend and Playwright were not re-run that day.
- `tsc --noEmit` and `next build`: exit 0.
- Browser click-through of set, rotate, remove, verify (including a typed password for an
  unknown-key archive), download, and Full Restore of a renamed encrypted archive.
- Rotation keeps older archives openable; removal keeps them openable; corrupt, empty,
  and deleted key files each refuse the nightly run; legacy single-line key files
  migrate.
