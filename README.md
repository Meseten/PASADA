# PASADA

PASADA is a municipal tricycle franchise registry for Local Government Units (LGUs) in the Philippines. It is a centralized digital ledger for Motorized Tricycle Operator's Permits (MTOP): it tracks every franchise slot on every TODA line from initial application through renewal, flags non-renewal, generates certificates and summary documents, and keeps multiple office computers in sync without a server.

---

## Table of contents

1. [How it works](#how-it-works)
2. [The five subsystems](#the-five-subsystems)
3. [Every page, what it does](#every-page-what-it-does)
4. [Records and statuses](#records-and-statuses)
5. [Records page guide](#records-page-guide)
6. [Dashboard guide](#dashboard-guide)
7. [Import, search, and Activity History](#import-search-and-activity-history)
8. [Settings guide](#settings-guide)
9. [Connection status and computer names](#connection-status-and-computer-names)
10. [Keyboard shortcuts and right-click](#keyboard-shortcuts-and-right-click)
11. [Keeping PASADA up to date](#keeping-pasada-up-to-date)
12. [The guided tutorial](#the-guided-tutorial)
13. [Tooltips and accessibility](#tooltips-and-accessibility)
14. [Security model](#security-model)
15. [Getting started (development)](#getting-started-development)
16. [Packaging and deployment readiness](#packaging-and-deployment-readiness)
17. [Releasing](#releasing)
18. [Troubleshooting](#troubleshooting)
19. [Project layout and documentation index](#project-layout-and-documentation-index)
20. [Support](#support)

---

## How it works

PASADA uses a sidecar pattern: the interface is a Tauri 2 desktop app (Next.js frontend compiled to static assets) and the logic runs as a compiled FastAPI (Python) sidecar folder beside it. When you open PASADA, Tauri starts the backend automatically and the login screen waits until the backend answers its health check. Everything runs on the local machine, so the app works in offices with no internet at all.

## The five subsystems

| Subsystem | What it does | Where |
|-----------|--------------|-------|
| Hybrid desktop shell | Native window, backend lifecycle, signed auto-updates, safe right-click menu | `frontend/src-tauri/` |
| FastAPI backend | Records, JWT auth, statuses, exports, ML predictions, LAN pull endpoint | `backend/main.py` |
| Data persistence | SQLite + SQLAlchemy with a self-healing schema layer | `backend/database.py` |
| Document pipeline | `.docx` template injection, Word/PDF conversion for printing | `backend/doc_generator.py` |
| LAN sync engine | Signed UDP discovery, cluster secret, incremental peer pull | `backend/sync_engine.py` |

## Every page, what it does

| Page | Purpose |
|------|---------|
| **Sign in** (`/`) | Account login, first-run registration, and password recovery via three security questions |
| **Dashboard** | KPI cards, per-route charts, and the Route Info card feeding the ML fullness estimate |
| **Records** (`/toda/ROUTE`) | One page per TODA line: the operator registry with edit/renew, certificates, batch printing |
| **Search** | One search box across every route, with the same edit/preview/history actions as a records page |
| **Import Records** | Bulk upload of Excel masterlists with deduplication and error logs |
| **Inactive Operators** | Archive of operators not renewed for 2+ years plus vacant slots, still printable, with sort, route and status filters, search, and an Excel export that follows the filters |
| **Activity History** | Application-level audit trail of every change: who, what, when, on which route |
| **My Requests** (`/requests`) | Your own approval requests and their decisions. A Clerk sees only their own filings. An Admin does not get this link and works the whole queue in the Admin Console |
| **Admin Console** (`/admin`) | Approvals, diagnostics, office accounts, template replacement, the deleted-records list with Restore and Restore all, and the Duplicate records panel with preview and confirmed removal. A template upload is refused, with the previous file untouched, when its required placeholders are missing |
| **Settings** | Signatory name, saving behavior, PIN, recovery questions, backups, updates, connections |

## Records and statuses

Every franchise slot is always in exactly one of these states, and the same computation is used by the dashboard, the records tables, and the exports:

| Status | Meaning | Color |
|--------|---------|-------|
| **Active** | Renewed for the current year; certificate valid until December 31 | Green |
| **1-Year Non-Renewal (Flagged)** | Did not renew since last year; keeps the slot but must renew this year | Amber |
| **Revoked (2+ Years)** | No renewal for two or more years; franchise revoked, slot reassignable | Red |
| **Vacant** | No operator assigned to the slot | Blue |

Hovering a status badge anywhere in the app shows the same description in plain words. Route badges and the dashboard KPI cards also carry hover explanations, so no number or color is ever unexplained.

SBN stands for **Sangguniang Bayan Number**: the franchise number the municipal council assigns to one tricycle slot, written like `BA-002-26`, where the year suffix marks the renewal year. The app enforces these rules on it automatically:

- New operators get an auto-generated SBN; editing an SBN counts as a renewal and updates the dates.
- An SBN must be unique within its TODA line. The same SBN on two TODA lines is allowed.
- Record history is kept per operator: every change shows who made it and when.
- Renaming a TODA line can unify every SBN prefix on that line. The rename keeps the Route Info values of the line, refuses a blank name, and refuses a name that already has records.
- The Refresh DB action repairs wrong dates and misspelled routes; it never deletes. It leaves duplicate rows for review and reports the count.
- A record whose issue date is after today is flagged. Status checks use Philippine time, not the computer clock.

## Records page guide

- **Toolbar**: sort, status filter, Refresh DB, Export Excel, Batch Print, Add Operator (each with a tooltip; export and batch print have shortcuts).
- **Spotlight**: the row you open, edit, or save keeps a blue ring, so it is easy to find again among thousands.
- **Row actions**: certificate preview (print or download Word), edit/renew, record history, delete (asks first, undo banner afterwards).
- **Batch Print**: choose the TODAs and the date window; documents merge into one print job with a live progress card and a Print Ready panel.
- **Duplicate guard**: downloading the same file twice in a session asks first.

## Inactive page guide

- **Title and contents match**: the page holds operators not renewed for 2 or more years plus vacant slots.
- **Header shape**: the three filters and Export Excel sit in a 2x2 block at the right. Sort and TODA Route are on the top row. Status and Export Excel are on the bottom row. The block moves under the title when the window is narrower than 1280 px.
- **Three filters**: Sort, TODA Route, and Status (All Inactive, 2+ Years Non-Renewal, Vacant Slots). Each option shows its row count.
- **Search** also matches make, motor number, and chassis number. It sits in the list card header and narrows the list and the export together.
- **Table**: all six columns fit in the 1024 px minimum window, so the table never needs a sideways scroll. A long operator name shortens with "..." and shows in full on hover and in the view dialog.
- **Export Excel** writes exactly the rows the three filters and the search show. It is disabled when nothing matches, and the success toast states the row count. The workbook carries an "INACTIVE ONLY" label so it is not mistaken for a full masterlist.
- **Filters stay in the address bar**, so a refresh or a copied link keeps them. `/` focuses the search box and Alt+E exports.
- **Deleted records are not here.** They wait in Admin Console > Administrative > Deleted records, where an Admin restores one record or all of them with a typed reason.

## Dashboard guide

- KPI cards with plain-word hover explanations; the daily trend is the office's original weekday design (Mon through Sun, all-time).
- The prediction card estimates how full each route is; its "What Affects This" bars show the factor weights.
- A backup-health banner appears when this computer has no backup or the newest one is over 48 hours old. With no backup file, the X snoozes it for 7 days so the warning cannot be hidden forever. With a stale file, the X hides it until the newest backup file changes. A fresh backup clears the stored dismissal, so the next stale period warns again.
- The **Route Info** card shows the population and road length already saved in the database for the selected route. Values prefill from `GET /route_data/{route}`; blank means never set. Saving writes through `POST /route_data/{route}` and the inputs re-sync to what the database holds.
- Statistical checks (Silhouette, Davies-Bouldin, Calinski-Harabasz) appear under the card with plain-word interpretations.

## Import, search, and Activity History

- **Import** maps Excel columns to registry fields, reports per-row errors, and deduplicates. **Force overwrite** clears fields that are blank in the file. The result names how many rows were merged. Imports and Full Restore match a record by its TODA line and base SBN. Full Restore removes local records that are missing from the backup. Imports propagate to every connected computer through sync.
- **Search** covers all routes at once; results carry the same row actions and spotlight ring as the records page.
- **Activity History** filters by route and action, supports search, and exports everything matching the filters to Excel.

## Settings guide

- **General**: MTOP signatory name (printed on certificates and summaries), save-preview behavior, auto-date on Change Motor (off by default — clerks opt in; renewals always set the date). Only an Admin can save the signatory name.
- **Backups**: set a backup password to encrypt every archive (AES-256-GCM, PBKDF2-SHA256) as a `.psdb` file; **Download backup now** writes one, **Verify newest backup** opens it and counts the records inside, and earlier passwords stay stored so an archive made before a password change still restores. Without a password the archive is a plain `.zip`. Archives live outside the app folder; the key file `backup_passphrase.key` must be copied to the USB drive beside them.
- **Security**: Quick PIN (hash-only on device), idle lock time (None, 5 minutes or 30 minutes), three recovery questions with custom slots.
- **Connections**: this computer's IP, sync port 43888, connected peers with their names, sharing status, key-share status (fingerprint), Sync now, Test computers now, and the manual **Pair a computer / Join by PIN** panel for offices where the automatic handshake cannot run.
- **App Updates and Guide**: version, update check, install preference, check schedule, signature guarantee, tutorial replay.

## Connection status and computer names

The sidebar footer shows the sync state at a glance:

- **Online (green):** records sync normally between PASADA computers on the network.
- **Offline Mode (amber):** no network right now. Nothing is lost; records stay on this computer and sync when the network returns. All features keep working locally.

The Connections tab shows this computer's IP, the sync port, how many peers are connected, and who they are. The name other computers see is the signed-in account's name: PASADA announces it automatically after sign-in, so the tab shows real people instead of bare IP addresses. The name is editable in the same tab, and it is a label only: joining the cluster and pulling records still require the secret key, so a wrong or lying name cannot do anything. Before anyone signs in, the machine shows the neutral label "PASADA".

**Pair a computer by PIN (manual join).** When automatic pairing cannot run — a firewall swallows the broadcasts, the router blocks computer-to-computer traffic, or one machine's crypto library failed to load — an Admin can join the machines by hand: on the holder computer, press **Generate PIN** in the Connections card (Settings > Computer Settings); a six-digit PIN arms for 10 minutes. On the joining computer, type that PIN in **Join by PIN** and press Join. The cluster key crosses the LAN inside an AES-GCM envelope the joining machine itself rolled — the PIN never travels on the wire — and after the join both cards show the same short key fingerprint. Repeated wrong guesses are refused, logged, and lock the offender out until the PIN is re-armed; the automatic pairing stays on for normal days.

**Test computers now checks this computer first.** The diagnostics run on every machine: before probing any peer, the engine verifies it can actually bind and receive on its own ports. A bind failure or a peer that answers nothing returns the result with the exact remediation lines — on Linux `sudo ufw allow 43888/tcp` and `sudo ufw allow 54321/udp` (or the equivalent `netsh advfirewall` rule on Windows) — so "why is nothing syncing" names the firewall instead of just failing silently. The engine also re-reads its LAN address before every broadcast, so a machine whose DHCP lease changes after boot advertises its new IP within one 10-second cycle instead of disappearing from the cluster. Peer addresses come from the packet that actually arrived, not from the address the other computer guesses for itself: a laptop carrying a VPN or a Docker adapter used to advertise an address no one could open, every pull to it failed, and the office saw "not syncing" while discovery looked healthy.

## Keyboard shortcuts and right-click

Shortcuts work on every page after signing in, and never fire while typing in a field or when a dialog is open:

| Keys | What it does |
|------|--------------|
| `/` | Jump to the search box (the records page focuses its own search; other pages focus the sidebar search) |
| Alt+N | New operator (records page) |
| Alt+P | Batch print (records page) |
| Alt+E | Export Excel (records page) |
| Alt+1 | Dashboard |
| Alt+2 | Activity History |
| Alt+3 | Import Records |
| Alt+4 | Inactive Operators |
| Alt+5 | Settings |

Right-clicking inside the app opens a menu with Back, Forward, a safe Reload, Copy, Paste, Select all, and Print page. The desktop app replaces the browser's own menu because its Reload re-requests the app through the asset protocol and could freeze a packaged window; the in-app Reload re-renders through the client router instead.

## Keeping PASADA up to date

Updates are deliberate. Checking for one and installing one are two different actions, and nothing happens on its own unless the office explicitly turned that on:

- **Check for Updates** only asks the official PASADA releases page whether a newer version exists. It compares version numbers and nothing more; it does not download an installer. The result is a badge: "Up to date" or "New version found".
- **Install** is the action that downloads the official installer, verifies its digital signature, and restarts PASADA into the new version.

**When an update is found, install?** (the install preference):

| Option | What PASADA does |
|--------|------------------|
| **Ask first** (default) | Shows the new version here and waits. Nothing downloads until someone presses Install. |
| **Install immediately** | Downloads and verifies in the background, then installs and restarts on its own once the download is safe on disk. |
| **Install when idle** | Downloads and verifies in the background, then waits for a few minutes with no mouse movement, key press, or click before it installs and restarts. Any activity resets the wait, so it never interrupts someone working. |

**Check for updates** (the schedule) controls only how often PASADA asks the releases page if a newer version exists: never unless the button is pressed (default), once a day, or once a week. The automatic schedule never downloads or installs anything on its own.

Every installer is verified against the PASADA developer's release signature before anything runs, and records live outside the app folder, so an update never touches them.

## The guided tutorial

The first time someone signs in on a computer, PASADA plays a step-by-step walkthrough: the sidebar pages, global search, the dashboard cards and charts, the records table and its statuses, row actions, connection status, and the theme control. Popovers sit beside the highlighted element when the window is wide enough and reposition when the window is resized. Steps whose target is not on screen are skipped automatically, so the tour never dead-ends. Replay it anytime from **Settings > General > Step by step guide**.

## Tooltips and accessibility

- Every meaningful control carries a tooltip (`data-tip`), shown on hover and keyboard focus, with row-action bubbles right-aligned so they never poke past the window edge.
- Icon-only buttons always have `aria-label`s; the current page and TODA line are marked with `aria-current="page"`.
- The sidebar clips horizontally, so a stray bubble can never reintroduce a sideways scrollbar on the TODA Lines list.
- Status color is never the only signal: every badge and pill pairs color with an icon and text.

## Security model

PASADA is a desktop app for a government office, so its security assumptions are explicit:

- **The API listens on the LAN only for encrypted sync.** The app window itself talks to `127.0.0.1:43888`. Every route except `/api/sync/pull` answers only loopback, so another machine cannot use a stolen token against `/users`, `/records`, admin paths, or downloads, and cannot reach `/health`, sign-in, registration, the login hint, or recovery. The sync pull requires a fresh HMAC-SHA256 signature made with the shared cluster secret, and its response is an AES-256-GCM envelope keyed from that secret with HKDF and bound to the request nonce. A router-only LAN, Wi-Fi, a hub, or a passive tap sees timing, addresses, the `since` value, and ciphertext, not record fields, account rows, or bcrypt hashes. Replayed, stale, wrongly addressed, or plaintext responses are refused. All office computers must run 0.82.16 or later before this encrypted sync works. Set `PASADA_API_HOST=127.0.0.1` to turn sync off on a machine that must stay standalone.
- **The registry on disk is owner-only.** The data folder and the SQLite file, its WAL/SHM journals, the JWT key, the cluster secret, the pairing key, the crash log, and every export are created 0600 inside a 0700 folder on Linux, so another local account on a shared office computer cannot read operator names, plate numbers, or password hashes.
- **CORS is an allowlist**, not `*`: only the app's own origins (`tauri://localhost`, localhost dev server) receive CORS headers, so a website open in a browser on the same computer cannot read LGU records from the API.
- **Login is rate-limited:** 5 failed attempts locks the account for 15 minutes, and lockouts are written to the audit log.
- **Recovery is rate-limited too:** 5 failed recovery attempts lock that account's recovery for 15 minutes, and the lock survives a restart. Questions, recovery answers and new passwords have maximum lengths of 200, 500 and 72 characters.
- **Registration is first-run only:** the open signup endpoint closes forever once the first account exists; administrators create later accounts.
- **Passwords** are bcrypt-hashed and never logged; **tokens** are JWT (HS256) with a 30-day expiry and a per-installation random secret.
- **LAN sync is authenticated:** discovery broadcasts and pull requests are HMAC-signed; security-answer hashes never leave the machine that set them. Password hashes DO travel inside the signed cluster, so an account created on one computer signs in on every computer.
- **Account management:** after first-run registration closes, an Admin creates accounts and resets forgotten passwords in Admin Console > Administrative > Office accounts. A reset also clears any login lockout on that account. Changes sync to the other computers.
- **Single-key rule for big actions:** deleting a whole TODA line, renaming a line, and batch-restoring deleted records are Admin-approved. A clerk's click files an approval ticket (nothing changes); the Admin approves or rejects it in Admin Console > Approvals. Filing, approval, and rejection all land in the audit log. An Admin's own click on the same buttons executes directly after typing a mandatory written reason; there is no second Admin signature.
- **PIN pairing is Admin-only on both sides.** Only an Admin can arm a PIN, join by PIN, or read the armed status; arming, joining, and clearing are audit-logged (action, actor, expiry — never the digits, which are never stored, echoed, or logged anywhere). The envelope is AES-GCM under SHA-256(PIN+salt) with a fresh salt per attempt; the hops that could reveal it are a 10-minute TTL, an attempt lockout per joining machine, and a 90-second reply-adoption window. Residual risk, stated plainly: anyone who records both datagrams on the wire can brute-force the 10⁶ PIN space offline, so PIN pairing is a manual rescue for trusted-office LANs — automatic pairing (challenge/signature) remains the stronger primary path.
- **Promotion keeps every clerk power:** when a Clerk becomes the Admin through the one-time bootstrap, the same account keeps creating, editing, renewing, printing, and exporting exactly as before; the admin doors simply open on top. Verified by `test_admin_console.py`.
- **Database import and Full Restore are Admin only:** both the merge import and the Full Restore of a `.db` backup file refuse non-Admin accounts. (The full-restore gate was added after a full endpoint audit; previously any signed-in account could replace the registry.)
- **Wrong-password lockout:** 5 failed attempts lock the account for 15 minutes, and the lock survives a restart. If the office "tried everything," the lockout is usually what they are hitting — wait it out or have the Admin reset the password.
- **Roles never flip between computers (2026-10-24):** every role, password, and deactivation change carries a timestamp, and a peer can only overwrite an account when its change is newer — an old-engine neighbour can no longer turn your Admin into a Clerk (or vice versa). Sign-in stamps max-merge so "Last seen" matches everywhere.
- **Records are one row per TODA line and base SBN:** a synced record whose route and base SBN (the number without the year suffix) already exist here updates the existing row instead of stacking a second one, and keeps this machine's row id so History and approval tickets stay linked. The same SBN on two TODA lines stays two rows.
- **Sync also carries settings, route facts, approval tickets, recent audit history and document templates** along with records and accounts. Settings and route facts merge by their update time, so the newest change wins. A renamed account carries its previous name, so the other computers rename the same row instead of adding a second account.
- **Role changes are a table action:** an Admin changes any other account's role among Admin, Clerk and Viewer straight in Manage Office Accounts (self-change is refused; the last active Admin cannot be demoted). A Viewer can read every page but cannot change a record. It syncs within seconds and is audit-logged as `CHANGE_ROLE`.
- **The Quick PIN** is stored only as a salted PBKDF2-HMAC-SHA256 hash on the device. Old SHA-256 PINs upgrade automatically after a correct entry. It never signs you out: after the idle lock time chosen in Settings (None, 5 minutes or 30 minutes), the window locks to the PIN until you enter it. With no PIN saved, or with None chosen, the window stays open. The audit log records who changed what, when.
- **Updates are signed:** the Tauri updater verifies the release signature before installing anything.

See `docs/THREAT_MODEL.md` for the full analysis, `docs/ISO25010_COMPLIANCE.md` for the quality-characteristic mapping, and `AUDIT.md` for the audit history.

## Getting started (development)

### Prerequisites

- Node.js 20+ (the build fails on Node 18)
- Python 3.12+ with a virtual environment
- Windows for packaged builds (Word/PDF conversion uses Microsoft Word); on Linux the same app ships as a single-file AppImage (no install), for development, testing and use without Word

### Frontend

```bash
cd frontend
npm install
npm run dev        # http://localhost:3000
npm test           # vitest unit tests
npm run build      # production static build
```

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --port 43888      # development server
pytest                             # test suite
```

The login screen polls the backend health check and tells you when it is not reachable.

> **Never point a dev frontend at port 43888 on an office machine.** The packaged app uses that port. A dev session against the live database can write to real records. Use a scratch data directory instead (see `XDG_DATA_HOME` below).

### Desktop app

The window opens at 1280x720, maximized, and refuses to shrink below
1024x640. PASADA has no phone layout: the sidebar stays fixed at every window
size the app allows.

```bash
cd frontend
npm run tauri dev    # full desktop app with backend sidecar
npm run tauri build  # signed installers (msi + nsis)
```

### Isolated development data

The backend resolves its data directory through the OS convention (e.g. `XDG_DATA_HOME` on Linux, `%APPDATA%` on Windows). Redirect it to keep development data away from the office database:

```bash
XDG_DATA_HOME=/tmp/pasada-dev uvicorn main:app --port 43889   # scratch instance
```

A scratch database auto-migrates on first boot; the first account created on it closes signup on that instance only.

## Packaging and deployment readiness

**Status: hardening release 0.82.31 published, pending the Windows acceptance run and a signed package built with the office key.** The published release is 0.82.31 (documentation reviewed December 29, 2026); counts and versions are kept in `AUDIT.md` in the repository root and `CURRENT_STATE.md` in this folder.

**Version note.** The latest published release is 0.82.31. The next push to `main` releases 0.82.32, which carries the Windows Authenticode setup steps in `RELEASE.md` and the release-job signature checks listed in `CHANGELOG.md`. Releases are automatic: a push to `main` bumps the patch version, cuts the release notes from `CHANGELOG.md`, and publishes the GitHub Release.

Verified working, with evidence in `AUDIT.md`:

- Records, renewals, Change Motor, deletes with undo, edits, certificates, summaries, batch printing, exports: covered by the backend test suite (268 collected, 262 test functions in 25 files) and live click-through. The backend suite ran on December 29, 2026: 268 of 268 passed, using the longer wall-clock limits for slower machines. `npm audit --omit=dev` found 0 vulnerabilities. The frontend suite passed 57 tests in 13 files, `tsc --noEmit` and `eslint src` were clean, and `npm run build` passed, on the same day. Playwright passed all 15 chromium tests on December 28, 2026. A local security penetration test passed 52 of 52 checks, recorded in `docs/SECURITY_PENTEST.md`.
- LAN sync: signed discovery and pulls verified end to end, including replay, stale, wrong-secret, and wrong-address refusals. Two real engines on one isolated network segment (no internet at all) discovered each other, auto-paired, and exchanged records in one cycle in both directions, also when one of them advertised a wrong network-card address. The two packaged AppImage builds (0.82.14, built December 5, 2026) were run the same way on that segment with no route off it: they paired in about 2 seconds, both Connections cards showed the other computer, both Test computers now reports said "Connected and trusted", both showed the same cluster fingerprint, and a record created on one arrived on the other in about 2 seconds.
- Updates: check, background prepare, three install preferences, signature verification; the Rust side is `cargo check`-clean.
- Both themes fully styled, tooltips and popovers verified against every window edge, no page overflow.

Before handing a build to the office:

1. **Windows-only packaging.** The document pipeline uses Microsoft Word; the Linux environment used for development cannot produce print-ready PDFs. Build installers on Windows (`npm run tauri build`). On Linux the same app is packaged as a single-file AppImage with no install (`npm run build:linux`, see `docs/TESTING_ON_LINUX.md`); it prints through the system print dialog instead of Word.
2. **Version lockstep.** `tauri.conf.json`, `Cargo.toml`, `APP_VERSION`, and `.github/version.txt` must match, and `Cargo.lock` must match too (see `RELEASE.md`).
3. **Updater endpoint.** Releases must be published to the official GitHub releases page with valid minisign signatures, or update checks fail by design. The release workflow does this; verify the release page shows `latest.json` before telling the office to check for updates.
4. **Office network.** UDP broadcast must be allowed on the office router for discovery; machines find each other only on the same subnet and need no internet connection. A Wi-Fi guest network or a router's "client isolation" setting blocks computer-to-computer traffic and must be off.
5. **First-run account.** Create the real office account on first launch of the packaged build; signup closes permanently after that.
6. **Windows acceptance.** Run `docs/WINDOWS_UAT.md` on the office hardware. It covers clean install, upgrade, Word PDF output, firewall, ACLs, lockout, sync, restore, and update rollback checks, and it is the sign-off document for the deployment.

## Releasing

Releases are automatic again. Push to `main` and `.github/workflows/release.yml` runs the tests, bumps the patch version in the four version files and `Cargo.lock`, moves `Unreleased` in [CHANGELOG.md](CHANGELOG.md) to the new `v<version>` section for the GitHub Release notes, tags the commit, builds the signed Windows and Linux installers, makes `latest.json`, and publishes the GitHub Release. Write what is new, changed, or fixed under `Unreleased` before you push; the release stops early when that section is empty. MINOR/MAJOR jumps are a one-line edit to `.github/version.txt`. The manual fallback, artifact list, and troubleshooting table live in [RELEASE.md](RELEASE.md).

## Troubleshooting

| Symptom | Meaning and fix |
|---------|-----------------|
| Login screen says backend not reachable | The sidecar did not start. Check `PASADA_CRASH_LOG.txt` in the per-user data folder (`~/.local/share/PASADA` on Linux, `%LOCALAPPDATA%\LGU\PASADA` on Windows). Restart the app. |
| Login says "You were signed out automatically" | The saved session was rejected (HTTP 401) by the request named in the notice, at the time shown. Sign in again. If it repeats immediately, copy that method, path, and time into the bug report: it names the endpoint whose token was refused. The notice stores no token and is cleared by the next successful sign-in or a manual sign-out. |
| "Connected computers" stays at 0 | The machines are not on the same subnet, or the router blocks UDP broadcast. Check both computers' Connections tabs show the same network. Some routers also block computer-to-computer traffic on Wi-Fi (guest networks, "client isolation", or a mesh guest SSID) even when both show the same network name: use the office LAN, or turn client isolation off. |
| One computer syncs with everyone, one laptop syncs with no one | That laptop used to advertise the wrong network card (VPN or Docker adapter). Since 0.82.14 peers register the address the packet really came from, so restart both apps first. If it still fails, run Test computers now on both and compare the key fingerprints. |
| Two machines synced once, then stopped | Restart both PASADA apps. Discovery repeats every 10 seconds while running. |
| Nothing syncs and Test computers now names a bind/firewall problem | Allow the sync ports on BOTH machines: Linux `sudo ufw allow 43888/tcp && sudo ufw allow 54321/udp` (Windows: `netsh advfirewall firewall add rule name="PASADA sync" dir=in action=allow protocol=TCP localport=43888` and the same for UDP 54321), then run Test computers again. |
| The computers refuse to pair automatically, so PC 2 stays empty | Join them by PIN: Settings > Computer Settings, PC 1 presses **Generate PIN** under Pair a computer, PC 2 types the digits under **Join by PIN** and presses Join, then compare the fingerprints on both cards. Both paths install the same security. |
| A save fails with a network/CORS error in dev | The dev frontend must point at a scratch backend, not the office one. See the dev-data note above. A backend 500 also surfaces as a browser CORS error; check the backend log first. |
| Export or certificate does not open | On Windows builds, confirm Microsoft Word is installed; the PDF path depends on it. |
| Update check says it cannot reach the page | Updates need internet only for the check and the download. Press Check again when connected, or install from the official GitHub page. |
| Backup banner keeps coming back | That is deliberate when this computer has no backup: dismissing it snoozes the warning for 7 days, then it returns. Make one backup in Settings, then Backup, and Download backup now. A successful backup clears the dismissal. |

## Project layout and documentation index

```
pasada/
├── AUDIT.md            Audit history: findings, fixes, verification evidence
├── RELEASE.md          Version numbering, signing keys, release checklist
├── README.md           This guide
├── backend/            FastAPI sidecar (records, auth, exports, sync, ML)
│   ├── main.py         API endpoints and security middleware
│   ├── database.py     SQLite models and self-healing migrations
│   ├── doc_generator.py  MTOP certificates and summary documents
│   ├── sync_engine.py  Signed LAN discovery and peer sync
│   ├── ml_engine.py    Route fullness prediction and validation
│   └── tests/          pytest suite (logic, endpoints, performance, sync security)
├── frontend/           Next.js + Tauri desktop interface
│   ├── src/app/        Pages: login, dashboard, records, search, import, logs, settings
│   ├── src/lib/        API client, guided tutorial
│   └── src-tauri/      Desktop shell, updater, signing config
└── docs/
    ├── FULL_AUDIT.md               Full-stack audit and the backup-integrity pass
    ├── TESTING_AUDIT.md            Test inventory, results, and coverage gaps
    ├── THREAT_MODEL.md             Threats, mitigations, accepted risks
    ├── ISO25010_COMPLIANCE.md      Quality-characteristic compliance mapping
    ├── SECURITY_PENTEST.md         Local security verification and findings
    ├── CERTIFICATION_READINESS.md  What is ready for an audit and what is not
    ├── ML_MODEL_CARD.md            Route fullness model card
    ├── ALGORITHM_EVALUATION.md     ML clustering evaluation
    ├── TESTING_ON_LINUX.md         Linux development and test notes
    ├── WINDOWS_UAT.md              Windows acceptance/UAT script and ISO 25010 release view
    └── UPDATER_GO_LIVE.md          Update pipeline, release manifest, and go-live runbook
```

## Support

Deployment walkthroughs and office-facing guides live in the PASADA documentation set (see `PASADA-Documentation.md` in the repository root's parent folder).
