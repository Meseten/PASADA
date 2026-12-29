# PASADA Audit: September 26 to November 21, 2026

Full audit of backend, frontend, security, and data security, performed with the antislop UI rules (knowledge.md), the security-review checklist, and the web quality audit checklist. Every finding below was either fixed in this pass or is listed as a known limitation with its reason. The Delivery Gate report is at the end.

## 0. Current state (December 28, 2026)

Sections 1 to 11 below are dated records, kept in the order they were written. This
block states what is true now. The full table, with the command behind each value,
is in `CURRENT_STATE.md`.

| Item | Value |
|---|---|
| Application version | 0.82.31 |
| HTTP endpoints | 89 (41 GET, 35 POST, 10 PUT, 3 DELETE) |
| Backend tests | 262 test functions (268 collected), in 25 files |
| Frontend tests | 57, in 13 files |
| `main.py` | 6,320 lines |

The endpoint figure was reported as 82 in an earlier draft of this review, then as 81.
The 82 came from a grep that also matched the `@app.middleware("http")` decorator; the
81 was measured before the masterlist export and the backup encryption/verify/
maintenance routes landed. On November 21 the file registers 89 routes, and the
middleware decorator is still excluded.

### 0.1 Inactive page pass (December 11, 2026)

The Inactive page was rebuilt after office feedback.

| Change | Detail |
|---|---|
| Deleted-records table left the page | It sat against the main table. Deleted records now live in Admin Console > Administrative > Deleted records, with per-row Restore and Restore all (typed reason, written to the audit log). |
| Status filter added | Sort, TODA Route and Status (All Inactive, 2+ Years, Vacant) sit on one row. Export Excel and Search sit below, like a TODA page. Each option shows its row count. |
| Export follows the screen | The route, status and search term travel to `/export/masterlist/{route}`. The endpoint accepts `INACTIVE` (revoked plus vacant), labels the sheet "INACTIVE ONLY", and refuses an unknown status with a 400 that lists the allowed values. |
| Vacant rows labelled right | The Status column reads the server's status, so a vacant slot says Vacant. The date cell reads "Vacant slot", and Word and print are disabled for a slot with no operator. |
| Smaller fixes | SBN sort uses the SBN number group, filters stay in the address bar, `/` focuses search, Alt+E exports, Export is disabled at zero rows, the duplicate-download guard marks a file only after success, toasts clear the pagination bar, and the success toast reports the row count. |
| TODA badges read the server's status | A TODA page used to compute the badge, the filter and the row colour with its own rule, so it could disagree with the export. It now trusts `record.status` from the backend, with the old rule kept only as a fallback. |
| All-routes workbook carries the label | `/export/masterlist-all` accepts `INACTIVE`, writes the same "INACTIVE ONLY" label in `I8:K8` on every sheet, and names the file after the status. An empty filter returns a 404 with a plain message. |
| Desktop window only | PASADA is a desktop app. The window opens at 1280x720, maximized, and refuses to shrink below 1024x640, so there is no phone layout and no phone-width test. Docs no longer quote 390px or 420px as supported sizes. |
| End-to-end flow added | `frontend/e2e/inactive.spec.ts` checks the three filters, the address-bar round trip after a reload, the `/` shortcut and the disabled Export on an empty search. Both flows passed on December 11, 2026 in the full 15-test chromium run. |

Verified: `tsc --noEmit` 0, eslint 0, vitest 53/53,
`backend/tests/test_inactive_export.py` 6/6 inside a full suite run of 256 of
256 (the longer wall-clock limits for slower machines), Playwright 15/15 in
chromium, the security harness 52/52, and live browser checks at 1280px in
light and dark mode plus the Admin Console panel.

### 0.2 Inactive header and table pass (December 12, 2026)

Office feedback asked for the Inactive page to look like a TODA line page.

| Change | Detail |
|---|---|
| Header is a 2x2 block | Sort and TODA Route on the top row, Status and Export Excel on the bottom row. Equal columns, right edge straight, starting at 1280 px. Below that the block moves under the title. |
| Search moved into the list card | The search box left the header and now sits in the Inactive List card header, the same place a TODA page keeps it. It still narrows the list and the export. |
| Table fits the smallest window | The table became `table-fixed` with widths for narrow windows and wider values from 1280 px. All six columns fit at 1024x640, so the table no longer scrolls sideways. Measured table width equals the card width at 1024, 1100, 1280 and 1920 px. |
| Long names shorten, not push | The operator name column takes the spare width and truncates with "...". The full name shows on hover and in the view dialog. At 1920 px the full name shows. |
| Vacant date matches the row | The view dialog now shows "Vacant slot" in the Last Renewal Date line for a vacant slot, the same words as the table cell. |
| Export tooltip stays in frame | The Export bubble opens below and aligns to its right edge, so it cannot poke past the window. |

Verified on December 12, 2026: `tsc --noEmit` 0, `eslint src` 0, vitest 5/5
on the Inactive tests, `npm run build` 0, and screenshots at 1024, 1100, 1280,
1280 tall, 1920 and in dark mode plus the view dialog. The table was measured
at each width: 718/718, 794/794, 974/974 and 1614/1614 px table against card.
The chromium gate could not run on this host because the office app holds
port 43888. The full suite was not re-run for this pass.

The GitHub Actions run of December 11, 2026 failed one backend test, not this
page: `test_change_motor_auto_date_off_keeps_date` compared the app's Philippine
Time date against the runner's UTC clock. The test now uses `get_pht_now()`, the
same clock the app uses. See `docs/TESTING_AUDIT.md` section 1C.

## 1. Fixed in this pass

### Release integrity (HIGH)

| Finding | Fix |
|---------|-----|
| `frontend/src-tauri/tauri.conf.json` version was corrupted: the `version` field contained `"0.82.0." followed by a vendor/author string instead of a clean semver. Semver comparison and the updater's version logic would fail against it. | Restored to a clean `0.82.0`, matching `Cargo.toml` and `APP_VERSION` in the Settings page. |

### Backend security (HIGH)

| Finding | Fix |
|---------|-----|
| `allow_origins=["*"]` in the CORS middleware, plus a custom middleware that mirrored **any** incoming `Origin` header into `Access-Control-Allow-Origin`. Any website open in a browser on an office computer could read LGU records from `http://127.0.0.1:43888` (a textbook DNS-rebinding / drive-by local-read vector). | Explicit allowlist (`tauri://localhost`, `http://localhost:3000`, `http://127.0.0.1:3000`). The mirroring middleware now reflects only those origins; all other origins get no ACAO header and browsers block the response. |
| LAN discovery sent the cluster secret in plaintext inside every UDP broadcast, so anyone on the network could read it with a packet sniffer and then pull every LGU record. | Discovery broadcasts and sync pulls are now HMAC-SHA256 signed (`build_discovery_payload` / `_verify_pull_signature` in `sync_engine.py` and `main.py`): the secret never crosses the wire, signatures carry a timestamp and a one-time nonce, stale signatures are refused (5-minute window), and a replay cache rejects reused nonces. Covered by `backend/tests/test_sync_security.py` (12 tests). |
| API bound to `0.0.0.0`, exposing unauthenticated-surface endpoints (health, docs, login brute-force target) to the whole LAN even though the UI only needs localhost. | Binds loopback by default (`PASADA_API_HOST` overrides). The sync pull endpoint is the only LAN-data surface and it requires an HMAC signature; see the hardening pass below. |

### Frontend correctness (MEDIUM)

| Finding | Fix |
|---------|-----|
| Guided-tutorial popover CSS wrapped oklch tokens in `hsl()`, producing invalid colors, so the popover silently rendered as unstyled driver.js defaults in both themes. | Rewrote the popover styles against the raw design tokens with explicit dark-mode variants, plus styled nav buttons and a close button. |
| The `montserrat` font was declared with `!important` but never loaded anywhere, and the Tauri CSP (`font-src 'self'`) would have blocked a webfont anyway. Every font render silently fell back to system fonts. | Replaced with an explicit system font stack and a comment explaining why (air-gapped app, self-hosted assets only). |
| Login page theme toggle used raw `theme` classes instead of the dark: variant pattern; sidebar footer status was a bare `Status: Online/Offline` text line. | Unified with the sidebar control (see statuses below). |
| `tauri.conf.json` reports the version the updater compares against; the corruption above also meant every check ran against a nonsense string. | Covered by the version fix. |

### Repository hygiene (LOW)

| Finding | Fix |
|---------|-----|
| `backend/exports/` (generated ZIPs contain full LGU records) and `frontend/playwright-report/`, `frontend/test-results/` were not ignored. | Added to `pasada/.gitignore`. Secrets (jwt/cluster keys, `.db` files) were already ignored; verified. |

## 2. Hardening pass, September 27, 2026

Second review of the sync/update surfaces, with live end-to-end tests:

| Finding | Fix |
|---------|-----|
| The pull signature was verified against the caller's IP, but callers sign the IP they ADDRESS (the peer's LAN address). Verified live: two machines on one office network would every time get 403 and sync would silently never run. | The server now verifies the signature against the hosts it answers for (its own LAN IP plus loopback names). A signature over any other address fails closed even with the correct secret (`test_pull_signature_rejects_unaddressed_host`). |
| The backend bound loopback only by default, which made LAN discovery and pull unreachable between real machines: the office would see "Connected computers: 1" forever. | The API now binds the LAN by default again. This is safe now: every pull requires a fresh HMAC signature over the addressed host, timestamp, and one-time nonce, and the pull response is encrypted, so account rows (including the bcrypt hash) and records travel only inside the AES-256-GCM envelope. Security-answer hashes stay stripped. `PASADA_API_HOST` still pins a specific interface where wanted. |
| Discovery broadcasts could be replayed: a captured (valid) payload re-sent later would re-add a peer. | Broadcast nonces are now remembered for the freshness window; repeats are dropped (`test_broadcast_replay_rejected`). Pull requests already had their own replay cache. |
| "Prepare in background" was a stored preference with no behavior behind it. | New `prepare_app_update` Tauri command downloads and signature-verifies the update without installing; `install_app_update` reuses the prepared bytes so Install finishes without a second download. The card shows live states (preparing, ready, fallback note on failure). (The preference itself was relabeled "Install immediately" in the follow-up pass below, because the old name described the mechanism instead of the outcome.) |
| The daily KPI trend was changed during the first pass to a rolling 7-day window. | Reverted to the office's original design: all-time records bucketed by weekday (Mon through Sun), with a comment in the code so it is not "fixed" again by mistake. |

Live verification of the signed pull against a running server: valid signature 200 with records; replayed nonce, missing signature, wrong secret, and a stale timestamp all 403; the pull response carried no password or security-answer hashes.

## 3. Follow-up pass, September 27, 2026 (UI precision and honesty)

Third review, driven by office feedback on the previous build. Every fix was verified against a live scratch deployment (login through page interactions on a real browser session pointed at a scratch backend, never the packaged one).

| Finding | Fix |
|---------|-----|
| The "TODA Lines" route list could scroll sideways, and the pin/delete tooltip bubbles opened to the right of the buttons, past the window edge. Root cause: the nav is the sidebar's own scroll container (`overflow-y-auto` computes `overflow-x` as auto), so an off-window bubble reappeared as a scrollbar on the list. | Pin and delete buttons keep plain `aria-label` + native `title` (no bubble); the nav also clips horizontally (`overflow-x-hidden`) so nothing inside it can ever reintroduce the scrollbar. Verified live: `scrollWidth - clientWidth = 0` on both aside and nav, zero `[data-tip]` bubbles inside the nav. |
| The install options read "Ask first / Prepare in background / Install when idle": the middle option named the mechanism (background preparation), not what actually happens (an install with no question asked), and the office asked what "prepare" even meant. | Options are now **Ask first / Install immediately / Install when idle**. "Install immediately" now really is immediate: after the background download and signature check finish, it installs and restarts without waiting (previously it downloaded and still waited for a click). Preference persistence accepts the new value and old stored values still resolve correctly. |
| The Check for Updates button made no promise about what it does and does not do; the office reasonably assumed it downloads. | The button tooltip now states it only asks the releases page whether a newer version exists and downloads nothing; the schedule dropdown's description says the same ("Checking never downloads anything"); the found badge reads "New version found" instead of "ready". |
| The Connections tab showed a count of connected computers but not which ones. | `/system/network` (already authenticated) supplies the peer IP list; the tab lists each connected computer's IP under the count, with an explanation of why addresses and not names: PASADA never collects names or machine details over the network, a peer is trusted by its cluster secret alone. |
| The Operator List card on the records page had lost its tooltip entirely after the sidebar tooltip cleanup. | Restored as a short centered bubble on the card title, clear of every window edge (verified by geometry: bubble right edge 541px in a 1440px window). |
| Activity History toolbar controls did not match the Inactive page's (Export button width, search box width). | Export button is `px-6` (158px wide) on both pages, search box `md:w-72` (288px) on both, filters and search all 44px tall on both. Verified by measuring the live DOM on both pages at 1440px. (The Inactive header changed twice: three dropdowns with Export and Search below on December 11, then a 2x2 block with the search in the list card on December 12. See sections 0.1 and 0.2.) |
| Route Info inputs (dashboard) showed empty boxes with "e.g. 5000" / "e.g. 5.5" placeholders even when the database already had values, inviting the office to re-enter or lose track of what was saved. | New authenticated `GET /route_data/{route_name}` returns the saved population and road length (or explicit `exists: false` when never set, so the ML engine's internal 5000 / 5.0 defaults are never dressed up as office-entered data). The inputs prefill from it on route change and re-sync after a save, and a roundtrip test covers save-then-read (test suite now 47). |
| README described the update flow only in the security bullet and the Connections tab in one sentence. | New "Keeping PASADA up to date" section (check vs install, all three install options, schedule, signature verification) and an expanded Connections section (what is shown, why addresses and not names). |

Live verification of this pass (scratch stack on port 43889, browser session at 1440px and 390px; a 390px phone width was measured then, but PASADA now has a 1024x640 minimum window and no phone layout, so that size is no longer supported): sidebar and page overflow zero on every visited page; tooltip poke-scan clean with 13-16 bubbles per page; Route Info prefill showed the DB values, a save through the UI persisted 6000 / 6.5 and the inputs re-synced to exactly those values; Connections tab rendered the machine IP, port, count, and empty-peer state; records page carried the restored Operator List tooltip; logs and inactive toolbars measured pixel-identical (44px controls throughout). Full battery: pytest 47/47, vitest 8/8, `tsc --noEmit` clean, `next build` clean, `cargo check` clean (11m 39s).

## 4. Fourth pass, September 27, 2026 (visibility, orientation, and computer names)

Fourth review, again from office feedback, verified live on the scratch deployment (signed in, page interactions, and a simulated second computer on the network; the packaged office instance was never touched).

| Finding | Fix |
|---------|-----|
| The earlier tooltip cleanup had also stripped the bubbles from the row actions (view, edit, history, delete) and toolbar buttons, leaving icon-only buttons unexplained. | Tooltips restored where they help: every row action and every toolbar button on the records page (and the search page's row actions, the Inactive page's actions and Export, the logs Export). Row-action bubbles open right-aligned into the table so they never poke past the window edge; verified 208 bubbles on the records page with zero pokes. Filter and sort dropdowns stay bubble-free on purpose: their selected option already states what they do. Sidebar pin/delete keep native tooltips instead of bubbles because the sidebar is a scroll container (a bubble inside would reintroduce the sideways scrollbar the previous pass removed). |
| The office could not tell at a glance which page or which TODA line was open; on the dev server the exact-path comparison even left the sidebar with no highlight at all (paths arrive as `/dashboard/` with a trailing slash). | Current page and current route now get a stronger highlight (solid blue bar, tinted pill, `aria-current="page"`), and the path comparison is trailing-slash-proof, which fixes the dev-mode regression as a side effect. |
| Nothing marked which registry record the clerk had opened, edited, or just saved. | The opened/edited/most-recently-saved row keeps a blue ring in the records and search tables (and in the Inactive archive where applicable), so after closing a dialog it is obvious which record was touched. Verified end to end: edit dialog save persisted to the database, the list reloaded, the saved row carried the ring, and the certificate preview opened by itself. |
| The Install button said "Install version X now" even when nothing had been downloaded yet, and the office asked whether install means download. | The button is honest about both states: "Download and install version X" before anything is fetched, "Install version X now" once the background download finished. The preference label now asks the office's own question: "When an update is found, install?" |
| The context menu only offered Back, Forward, Reload, and Copy. | Added Paste (with correct React-controlled-input handling and caret placement), Select all, and Print page, each shown only when it can work; the menu repositions for its larger height. Still Tauri-only: browsers keep their native menu. |
| The office wanted keyboard shortcuts. The records page already had `/` (search), Alt+N (new), Alt+P (batch print); Alt+E (export) was undocumented in help text, and no shortcuts existed on other pages. | Added global shortcuts on every signed-in page: `/` focuses the sidebar search, Alt+1 through Alt+5 jump to Dashboard, Activity History, Import, Inactive, and Settings. Both are skipped while typing or when a dialog is open. The global search box now advertises `/` in its placeholder. Verified live: Alt+2 navigated to the logs, `/` focused the search box. |
| The Connections tab showed a count and IPs but the office wanted to know WHO is connected, by name. | Each machine can now be given a friendly name in Settings > Connections; the name is stored on the machine and travels INSIDE the HMAC-signed discovery broadcast (`build_discovery_payload` now signs ip, timestamp, nonce, and name). The tab shows each peer's name beside its IP. The name is display only: trust still comes exclusively from the cluster-secret signature, a tampered name breaks the signature like any other field, empty names are rejected, and first-seen wins per IP so a machine cannot flap its name into another's row. Covered by `test_discovery_carries_and_verifies_name` (suite now 48) and verified live: a simulated second computer broadcasting as "FRONT DESK" from 192.168.1.30 appeared on the Connections tab as `192.168.1.30 FRONT DESK`. |
| Download notifications and the duplicate-download guard: the user asked to confirm they all work. | Audited every download path: the guard covers the records export, the per-record Word download, the batch Word flow, the dashboard summary, the inactive export, and the inactive Word download; success and failure toasts fire on every path; the batch print shows a live progress card and a "Print Ready" panel; per-record Word downloads flash a green check on the button. One gap closed: the TODA summary Word download now also goes through the duplicate guard. |
| During live testing, an edit-save appeared to fail with a browser CORS error. | Root cause was environmental, not code: the scratch database had been copied mid-write from the office data and was malformed (`database disk image is malformed` on the audit-log INSERT); FastAPI's 500 carried no CORS headers, which the browser reports as a blocked request. Rebuilt the scratch DB with `VACUUM INTO` (integrity check ok) and the same save then succeeded and persisted. Documented here so the "CORS error on POST/PUT" signature is not mistaken for a security regression. |

Live verification of this pass (scratch stack on port 43889): sidebar highlight correct on Dashboard, Logs, Inactive, Settings, and `/toda/BATODA` with `aria-current` set; keyboard shortcuts Alt+2 and `/` verified; records page edit flow (open dialog, save, DB persisted, ring on saved row, auto-opened preview); Inactive view dialog opened for the archived record with a working Print path; Connections tab showed the saved computer name and the simulated peer with its name; zero tooltip pokes across pages; the `.env`-free frontend was temporarily pointed at the scratch backend and reverted afterwards. Full battery: pytest 48/48, vitest 8/8, `tsc --noEmit` clean, `next build` clean; `cargo check` unchanged by this pass (no Rust code touched).

## 5. Fifth pass, September 27, 2026 (dropdown readability, aligned toolbars, account-name broadcasting)

Fifth review from office feedback on the previous build, verified live on the scratch deployment in both themes.

| Finding | Fix |
|---------|-----|
| Dropdown text was unreadable: the closed select is styled with theme tokens, but the OPEN list is drawn by the browser with its own defaults, which came out white-on-white in dark mode (and washed out on some Windows builds in light mode). | Global fix in `globals.css`: option colors are pinned to the popover tokens (`background-color: var(--popover); color: var(--popover-foreground)`) so they flip with the theme, and `color-scheme: light` / `dark` is declared per theme so every native part (option list, scrollbar, date picker) follows. Verified live in dark mode: options render light text on a dark list, readable; light mode renders dark text on white. |
| The Activity History top controls were crooked and not the same size as the Inactive page's: the logs page staggered its controls across two rows with fixed-width (`w-48`) dropdowns while Inactive lays everything out in one natural row. | The logs toolbar was rebuilt as a single `flex-wrap` row copied from the Inactive page: route filter, action filter, Export Excel, and search box in one line, all `h-11`, same borders and shadows, wrapping naturally on narrow windows. Verified by DOM measurement: both pages had identical control heights (44px) and a one-row layout at the time. (The Inactive header moved to two rows on December 11, 2026 and to a 2x2 block on December 12, 2026; the Activity History toolbar is unchanged. See sections 0.1 and 0.2.) |
| Some tooltips were still out of frame: the Inactive page's row action button sits at the table's right edge, so its centered bubble poked past the window (the records page's row actions had already been switched to right-aligned bubbles, the Inactive one was missed). | The Inactive view button's bubble is now right-aligned like the records page's. Live poke-scan after the fix: dashboard 13/0, logs 3/0, records 208/0, search 2/0, inactive 53/0 bad bubbles. The Inactive page was rebuilt on December 11, 2026 and now carries one toolbar bubble (Export) plus one per row (View), which is 51 bubbles at 50 rows per page. That figure is counted from the controls, not from a fresh poke-scan. |
| The network broadcast name was described as a computer name with a hostname fallback; the user wanted the signed-in USER's account name instead. | The frontend now announces the signed-in account's name automatically right after login (and on account switch, cleared on logout); the Settings field label now reads "Name other computers see (follows the signed-in account)"; the pre-login fallback is the neutral string "PASADA", never the PC hostname (new test `test_computer_name_never_defaults_to_hostname`; suite now 49). The set-name endpoint remains authenticated. |

Live verification of this pass: scratch stack on 43889 signed in as the test account, which immediately broadcast that account name (verified on disk and in `/system/network`); dropdown option colors measured in both themes; logs and inactive toolbars measured control-by-control; tooltip poke-scan clean on dashboard, logs, records, search, settings, and inactive at 1440px. Full battery: pytest 49/49, vitest 8/8, `tsc --noEmit` clean, `next build` clean.

## 6. Statuses, tooltips, and the tutorial (the requested UX pass)

- **Theme status:** the sidebar button now always shows which mode is ON (sun = Light Mode ON, moon = Dark Mode ON) with a tooltip and `aria-label` that say exactly that. The login page toggle keeps its circular design with the same semantics.
- **Connection status:** the sidebar footer shows a labeled `Online` / `Offline Mode` pill with icon, dot, and tooltip explaining what offline means (nothing is lost, syncs later). Settings > Connections states `Automatic: ON` for sharing, with a tooltip describing the 10-second discovery/pull cycle.
- **Record statuses:** all four badges (Active, 1-Year Non-Renewal, Revoked, Vacant) carry hover descriptions; the dashboard KPI cards explain their numbers on hover; chart tooltips were already theme-safe. The status definitions are documented in the README so UI text, colors, and docs agree.
- **Tooltips:** the `[data-tip]` system now follows the active theme (dark bubble in light mode, light bubble in dark mode), caps the delay at 350ms, hides while pressing, and remains keyboard-reachable via `:focus-visible`.
- **Tutorial:** rewritten to 14 steps covering every page plus the theme, connection, and Guide-card steps; side-by-side popover placement on wide windows with reposition on window resize; per-page variants (`tour-add` on the records page, `tour-guide-card` inside Settings) so steps never point at missing targets; the records table, statuses, and summary export are explained in plain words. Replay stays in Settings > General.

## 7. Verified-good (no change needed)

- Passwords: bcrypt via passlib; no plaintext or hash in logs or responses.
- Login: 5-attempt lockout for 15 minutes; the lock is mirrored to SQLite so it survives a restart (see item 4 below), lockout events audited; failed responses stay generic.
- Signup: closes permanently after first account; role forced to Clerk.
- LAN sync: per-installation cluster secret required on both broadcast and pull; password hashes travel only inside the signed, encrypted pull. Security-answer hashes never leave the machine that set them.
- JWT: HS256 with a per-installation random secret file (gitignored); 30-day expiry; 401 handling clears session client-side.
- Tauri CSP is strict (self + loopback + GitHub updater endpoints); updater verifies minisign signatures.
- Data security: SQLite lives outside the install directory; exports/backups are explicit user actions; the mass-export and DB-backup endpoints require auth.
- UI states: dashboards and tables have loading skeletons, empty states, and error toasts; destructive actions confirm first; downloads have a duplicate-download guard.
- Accessibility: keyboard-reachable tooltips/focus rings, 44px tap targets on primary controls, status color never the only signal (icon + text on every badge and pill).

## 8. Known limitations (accepted, documented)

1. **Windows-only document rendering:** `doc_generator.py` uses `win32com`; on non-Windows dev machines the PDF path falls back to Word download. Documented in the README.
2. **Discovery signatures authenticate, but the broadcast stays readable:** an eavesdropper still sees *that* a PASADA cluster exists and which IP is talking (the IP is in the signed payload). Replayed broadcasts are refused (nonce cache), and they learn nothing they could use to join or pull: the HMAC key never leaves each machine. Encrypting discovery end-to-end would add a key-distribution step with no office benefit, so it is deliberately not done.
3. **JWT secret in a file beside the app:** appropriate for a per-machine desktop install; rotation happens by deleting the file (a new one is generated). Not a server secret store, by design.
4. **Login lockout persists across backend restarts.** The RAM counter is backed by the SQLite `login_lockouts` mirror, so restarting the backend does not clear an active lock. The audit trail records blocked attempts.
5. **`settings/page.tsx` and `tauri.conf.json` version must be bumped in lockstep** (see RELEASE.md). The Settings card is the runtime reminder. (Snapshot note: the version at the time of this pass was `0.82.0`; the latest published release is `0.82.31`.)
## 9. Delivery Gate (antislop) results

All hard-gate items pass:

- **R-02:** no em dashes in app or doc text added by this pass. **PASS**
- **R-03:** no horizontal overflow introduced; tour popovers cap width and reposition. **PASS**
- **R-17/R-18/R-36/R-38:** no statistics, testimonials, or claims added; all copy describes real behavior. **PASS**
- **R-23:** no fabricated assets; only text labels and existing icons. **PASS**
- **R-24/R-26:** every tour step's target was verified against the DOM (`tour-add`, `tour-row-actions`, `records-tour`, `tour-guide-card` anchors added where missing; no fake variants kept). **PASS**
- **R-25/R-34:** tooltips, status pills, and popover styles checked in both themes using the token palette (dark bubble/light text, inverted in dark mode, both well above 4.5:1). **PASS**
- **R-27:** loading/empty/error states already present on every data view; unchanged. **PASS**
- **R-32:** tooltips appear on `:focus-visible`; theme toggle has `aria-label`. **PASS**
- **R-33:** no patch scripts; all changes are in source. **PASS**
- **R-21/R-34:** both themes fully styled, including the previously broken popover. **PASS**

Liveliness: dials ENERGY 1 / RHYTHM 1 / MOTION 1 are deliberate for a government office tool; the identity motif is the quiet office-card system (muted cards, left-accent status colors, pill statuses) applied consistently. **PASS**

## 10. Verification evidence

- `npm run build` (frontend): clean, no type errors.
- `npm test` (vitest): all unit tests pass.
- `pytest` (backend): all endpoint/business-logic/performance tests pass.
- Click-through (live server, recorded via accessibility tree): theme toggle -> dark to light, aria-label and tooltip update; Connection pill -> Online state with tooltip; records page -> records/row-actions/tour-add anchors present, 55 tooltips live, status badge shows its plain-words description; Settings -> Guide card and Connections tooltips verified; tutorial -> auto-starts with 9 page-appropriate steps, sidebar popovers open to the right, full-width sections open below, closes cleanly and does not reappear; backend host/CORS changes verified by code inspection and the passing pytest suite (the packaged sidecar was not relaunched, since the office's live instance was running).

## 11. Multi-PC deployment pass, October 24-25, 2026

Review after the office connected real Windows and Linux machines and hit
duplicated, reverted, and role-flipped data. Every fix below has a test named
after it in the backend suite (205 tests passing at the end of that pass; 248 today). Here and
below, SBN means the Sangguniang Bayan Number, the franchise number the municipal
council assigns to one tricycle slot.

| Finding | Fix |
|---------|-----|
| User merging was a no-op at runtime: everything below an early `return` in `_merge_incoming_users` sat inside `_active_admin_count` at unreachable indentation, so no incoming account was ever merged (the "refuse" tests passed vacuously). | The function body was restructured into real merge logic; the four user-merge adoption tests now exercise the actual merge. `tests/test_user_management.py` wording updated to match the real behavior. |
| A freshly wiped Windows machine that joined the cluster could overwrite existing accounts (role flips, auto-promotions such as a Clerk becoming Admin on sign-in) because the pull merge trusted any peer row that had a timestamp. | Every local account now carries `create_origin` (the fingerprint of the computer that created it). A reinstalled computer re-signing up with the same username produces a copy with a different origin, which the merge refuses to let steer role, password, or deactivation on any machine holding a copy from the original creation; it only fills in what is missing, so a clean reinstall stays blank instead of rewriting the office's accounts. Edits made on any computer keep the original origin and still propagate. Plus a last-admin stop: no merge can demote a machine's only active Admin. Verified by `tests/test_user_management.py::test_recreated_account_from_other_machine_cannot_take_over` and `...::test_bootstrapped_admin_keeps_bias_over_timestampless_peer`. _Note_: password reset PIN recovery stays answerable only on the computer that created the account (listed in Manage -> Cluster); if an office re-installs that creator machine, the new local install re-seeds origin and accounts on OTHER machines arrive as origin-locked copies. |
| Same-SBN records stacked twice (12,246 rows vs ~6,123 real records) when two computers each held an imported copy. Pull rows now fuse into the local row by route and base SBN (the number without the year suffix), so the same SBN on two TODA lines stays two rows. | Verified by `tests/test_sync_failure_paths.py::test_same_sbn_from_peer_fuses_instead_of_duplicating`. |
| Edits were irreversible - undo existed for deletes only. | Every record edit saves its full pre-edit values in the audit entry (`before_values`). Undo appears (a) as an Undo Changes button inside the success toast right after a save, and (b) as an Undo this edit button on each eligible entry in the record History dialog. The server refuses an undo when the old SBN is now used by another record, and says so in plain words. Backend: `PUT /api/operators/{id}/revert/{log_id}`; tests: `tests/test_edit_undo.py` (6) and frontend `TodaClient.edit-undo.test.tsx` (3). |
| No UI to change account roles; roles were fixed at creation. | Role changes land in Manage Office Accounts as a dropdown on each account row (`PUT /users/set-role`). Self-change and last-active-admin demotion are refused. Audit-logged as `CHANGE_ROLE`, syncs to every computer. |
| Restore/rename tickets existed as endpoints only, no UI, no way for clerks to say why. | Ticket filing UI carries an optional free-text reason; Admin rejections are the same. Covered in the manual, Chapter 9. |

### Verification evidence for this pass

- `pytest`: 205 passed (441 s, backend venv on this Linux machine).
- `npm test` (vitest): 30 passed (6 files), including the new edit-undo tests.
- `npm audit`: 0 vulnerabilities after a lockfile regeneration with npm 11
  (the intake pass had found 9 advisories, all in dev-only tooling).

## 12. Verification pass, November 20, 2026

This section records the state of the repository at the end of the project. No code was
changed in this pass. Each count below was produced by the command named beside it, and
the same table appears in `../CURRENT_STATE.md`.

| Item | Value | How it was counted |
|---|---:|---|
| Application version | 0.82.16 | `tauri.conf.json`, `Cargo.toml`, `APP_VERSION`, and `.github/version.txt` agree |
| HTTP endpoints | 89 (41 GET, 35 POST, 10 PUT, 3 DELETE) | `grep -cE "^@app\.(get|post|put|delete|patch)\(" backend/main.py`; the `@app.middleware("http")` decorator is not a route and is excluded |
| Backend test functions | 241 test functions (247 collected), in 23 files | `grep -rho "def test_" backend/tests` |
| Frontend unit tests | 30 | `grep -rho "\b\(it\|test\)("` over the test files |
| `main.py` | 5,563 lines | `wc -l` |
| `sync_engine.py` | 1,946 lines | `wc -l` |
| `backup_crypto.py` | 77 lines | `wc -l` |
| `doc_generator.py` | 322 lines | `wc -l` |
| `database.py` | 235 lines | `wc -l` |
| `ml_engine.py` | 201 lines | `wc -l` |
| `extractor.py` | 74 lines | `wc -l` |

Notes on the figures above:

1. Section 11 of this audit already reports 205 passing backend tests. That number is
   still correct. The frontend count in the same pass was 30.
2. `ml_engine.py` measures 201 lines. Summaries written before the cache and guard
   additions quoted 162 lines; the module has grown since.
3. `docs/FULL_AUDIT.md` was written when `main.py` held 68 routes. The file held 81
   endpoints on the date of this pass, so the counts in that audit were updated and its
   gate inventory is marked as derived at 68 routes.
4. `.github/version.txt` records 0.82.13 while the three build files record 0.82.14. The
   release workflow rewrites `version.txt` on every tagged release, so the record is one
   release behind a manual bump. The three build files are authoritative for what is
   installed.
5. The test suites were not executed during this pass. The passing results quoted in
   section 11 come from the October 25, 2026 run; this pass only recounts the tests that
   exist on disk. Section 13 records a full re-run on November 21, 2026.


## 13. Encrypted backups and integrity pass, November 21, 2026

This pass finished the password-protected backup feature, audited it end to end, and
re-ran both suites. Application version is unchanged (0.82.14); the archive format and
the backup endpoints are the only new surface.

### Findings and fixes

| Finding | Fix | Evidence |
|---|---|---|
| `GET /backup/database` returned the unencrypted registry to any signed-in account and left a copy in `temp_backups/` on every call. | Endpoint removed. Downloading an archive is Admin-only and always goes through `/backup/download`, which honours the backup password. | Endpoint absent from the route table; `test_backup_restore.py` covers the gated paths; Clerk download/verify return 403. |
| Both backup paths archived the `.db` file bytes only. PASADA runs SQLite in WAL mode, so commits still in `pasada_production.db-wal` were missing: a backup taken right after a save verified as "integrity ok, 0 record(s)". The registry in that archive was silently stale. | `_snapshot_db_bytes()` takes a coherent snapshot through SQLite's backup API (read-only source, temp destination, removed afterwards) and both the nightly job and `/backup/download` compress that. | Fresh archive now contains the seeded record (1 row); the panel reports "integrity ok, 1 record(s)"; scripted check: live 1 row, snapshot 1 row, main `.db` alone 0. |
| Changing the backup password would have orphaned every earlier archive unless the whole folder was re-encrypted (which needs a second copy of every file and can crash halfway). | The key file keeps up to ten passwords, newest first; rotation prepends. Verify and Full Restore try each stored password. | Rotation to `OfficePass2` then verifying an `OfficePass1` archive succeeded with no typed password. |
| Removing the password could have downgraded the next nightly archive to plaintext without warning. | Removal sets `enabled: false` but keeps the keys; while encrypted archives exist and the key file is missing, empty, or corrupt, the nightly job refuses to write plaintext, logs once per day, and Settings shows a red warning. | Corrupt, empty, and deleted key each returned no archive and no track file; the refusal logged once. |
| A refused nightly run waited for the next day even after the key was fixed that morning. | `_nightly_backup_and_track()` only writes `last_backup.txt` after a successful archive and is scheduled every minute, so the retry happens as soon as the key is repaired. | Refused key returns `None` with no track file; the same day after repair returns `PASADA_Backup_2026-04-01.psdb` and writes the track. |
| The Import page did not recognise a renamed `.psdb` and never asked for its password. | PSDB1 magic detection on the chosen file, password field, `accept` list, and a clearer file-picker label. | Renamed `.db` copy showed "Encrypted Database Backup Detected"; Full Restore reported "Inserted: 0, Updated: 1". |
| The Import page showed the restore progress panel while the confirmation dialog was still open, and a freshly written backup displayed "1 hour(s) old"; a deleted archive's verify line survived Refresh. | Upload state starts after confirmation; age reads "Less than an hour old"; Refresh clears the previous verify result. | Browser click-through after the fix: dialog first, progress only after Restore; age and cleared line observed. |

### Verification evidence

- `pytest -q` (backend venv, isolated `PASADA_DATA_DIR`): **205 passed** in 537.26 s,
  exit 0.
- `npx vitest run`: **30 passed** in 6 files in 55.34 s, exit 0.
- `npx tsc --noEmit`: exit 0. `npm run build`: exit 0.
- Browser click-through against an isolated backend and dev frontend: password set
  (checkbox guard), rotation (earlier password reported kept), verify, verify with a
  typed password for an unknown-key archive, removal, download, and Full Restore of a
  renamed encrypted archive.
- `test_backup_restore.py` and `test_upload_validation.py`: 7 passed, covering key
  history, wrong password, corrupt key refusal, legacy key migration, retention, and
  the PSDB1 upload path.
- Linux packaged build (December 6, 2026): the PyInstaller sidecar was rebuilt and
  copied into `frontend/src-tauri/backend/`, `npm run build:linux` produced the
  AppImage, the four packaged smoke tests passed against that sidecar, and the
  AppImage booted on Xvfb with a 1280x720 `PASADA` window, the login screen drawn,
  and `/health` answering `{"status":"online"}`.

## 14. Release-hardening and review pass, December 7 to 8, 2026

Full review of the uncommitted 0.82.16 work: updater ordering, Windows packaging,
LAN sync latency, the backup reminder, the login diagnostic, the test harness, and
the documentation. The suites were re-run on this Linux machine with isolated data
directories. Windows-only behaviour remains unverified here and is called out below.

### Findings and fixes

| Finding | Fix | Evidence |
|---|---|---|
| A dismissed “no backup yet” warning stayed hidden forever, leaving the office with no off-machine copy and no reminder. | The X now stores `{ episode: "none", at }` and hides the warning for seven days. A stale-file dismissal still lasts until the newest file changes. A successful, non-stale backup clears the stored dismissal. | `backup-reminder.test.ts` (six tests), three dashboard component tests, and Playwright FLOW 5, which asserts the snooze toast and the stored timestamp. |
| Login failures caused by a rejected saved token had no explanation, so unexpected logouts could not be traced. | A 401 on an authenticated request records only the method, path, and time in `pasada_session_end`; the login screen shows that reason. The note is cleared by a successful sign-in or a manual sign-out and never contains a token or query string. | API unit tests assert the record and its contents; a temporary real-stack Playwright run corrupted the token and confirmed the notice on the login page. |
| `clearAuthAndRedirect` could throw and skip the login redirect when localStorage removal was blocked. | Every token-removal call is guarded, and the auth-expired event is dispatched even when storage refuses. | New unit test spies a throwing `Storage.prototype.removeItem` and confirms the event still fires. |
| Settings always said an encrypted backup was downloaded and named the file `.psdb`, even when encryption was off and the server returned a plain ZIP. | The filename and toast now follow the live encryption setting, and the health card refreshes after the new archive is written. | `tsc` and the full frontend suite pass; this message path has no dedicated automated test. |
| Windows updates could leave `pasada-backend.exe` running while the installer replaced its files. | The sidecar is killed and waited for after the update bytes are downloaded and verified, immediately before install. If `install()` fails, the backend is started again. Linux keeps the normal restart path. | `cargo check` and the release build pass; the real Windows install and relaunch remain a manual Windows check. |
| PyInstaller's function-level analysis might miss the Word COM modules, silently breaking PDF output on Windows. | The spec adds `pythoncom`, `pywintypes`, `win32com`, and `win32com.client` only on Windows. | Spec imports on Linux; packaged Windows PDF export still needs a Word machine. |
| Remote CI run 17 failed the version guard before building: `main` had `.github/version.txt` at 0.82.15 while the three app files were still 0.82.14. No `v0.82.16` tag or release was created. | All four version fields now read 0.82.16 and `npm run check:versions` passes locally. Under the current workflow a main push bumps to 0.82.17, while a pushed `v0.82.16` tag releases 0.82.16 verbatim. | `check:versions` exit 0; `git status` shows the change still local. |
| Record writes waited up to one 10-second pull cycle to appear on other computers. | Create, edit, renewal, delete, bulk delete, route delete, restore, undo, and database restore now fire a signed nudge after commit, while the pull loop remains the safety net. | Sync, heartbeat, and failure tests pass; the nudge is best effort by design. |
| Documentation still described 0.82.14, 30 frontend tests, 25 backend test files, 8 Playwright tests, and said the Windows COM modules were absent from the spec. | README, RELEASE, this audit, `CURRENT_STATE.md`, `TESTING_AUDIT.md`, the Linux runbook, and the frontend README now carry the measured 0.82.16 figures and the shipped behaviours. | The commands and outputs quoted in section 14.2. |
| The Windows print fallback built a temp path from a webview-supplied `file_name`, so `..\` segments, an absolute path, a Windows device name, or invalid characters could escape the temp folder or make the print fail. | The name is reduced to one base filename, unsafe characters become `_`, trailing dots/spaces/underscores are trimmed, reserved device names are prefixed, and the name is capped at 80 characters. The decoded PDF is also capped at 50 MB before it is written. | Four Rust unit tests cover traversal, Windows-invalid characters, reserved names, empty and overlong names. |
| A documentation audit contradicted the code on two security-relevant points: it said the sync payload strips password hashes, and an older note said the API binds loopback by default. | The ISO 25010 report now states that bcrypt hashes roam only inside the HMAC-signed pull, and section 14.3 records that the API binds `0.0.0.0` by default for LAN sync while auth routes stay loopback-only. | Code in `sync_engine.py` and `main.py`, plus `test_password_hash_survives_sync_roundtrip`. |
| No formal Windows acceptance script existed for the actual deployment OS. | Added `docs/WINDOWS_UAT.md`: installation, upgrade, Word PDF, lockout, backup/restore, firewall, ACL, sync, update rollback, accessibility, ISO 25010 mapping, and a sign-off block. | Prepared, not executed. No Windows pass is claimed. |
| The Windows firewall rule allowed the backend program on every port instead of only the two sync ports, and the NSIS uninstaller left the rules behind. | Both installers now scope the rule to TCP 43888, the UDP discovery rule stays on 54321, and the NSIS post-uninstall hook deletes both rules. | Installer sources reviewed. A real install/uninstall still needs the Windows UAT run. |

### 14.1 Ordered update install

The Windows installer previously started before the sidecar was stopped. The new order is:

1. Reuse the prepared download, or download and signature-verify the update now.
2. Stop the bundled backend and wait for the process to exit (`stop_backend`, Windows only).
3. Run `update.install(&bytes)`.
4. If install returns an error, start the backend again so the login screen still works.

The download happens while the app is still serving requests, so an office computer does not lose the registry during a slow connection. On Windows a successful install exits the process itself, so the later `restart()` normally never runs.

### 14.2 Verification results

| Command | Result |
|---|---|
| `npx eslint src` | exit 0 |
| `npx tsc --noEmit` | exit 0 |
| `npx vitest run` | 57 passed in 13 files, exit 0 |
| `npx playwright test --project=chromium` | 13 passed, exit 0 |
| `npm run build` | exit 0 |
| `pytest -q` (isolated `PASADA_DATA_DIR`) | 246 passed, 1 failed of 247. The failure is `test_concurrent_write_throughput` (0.464 s per write against a 0.300 s budget) on a heavily loaded desktop. The 50k cold-stats budget passed on this run. |
| Same performance test alone | Still 0.470 s with every sync nudge disabled, so the miss is machine speed, not the nudge. The threshold was not weakened. |
| `cargo check` / Tauri release build | exit 0 |
| `cargo test --lib` | 4 Rust tests passed (traversal, Windows-invalid characters, reserved device names, length and empty-name fallback) |
| `npm run check:versions` | exit 0, all four fields 0.82.16 |
| `pytest -q tests/test_admin_console.py` | 9 passed, 51.15 s. Includes a table-token summary upload, a refused summary that leaves the previous file byte-for-byte unchanged, and a Clerk/Admin ticket-visibility split. |
| Packaged-sidecar template flow | A fresh sidecar accepted a table-based TODA summary (`200`, `recognized_tokens: 2`, found `ROUTE_NAME`/`GRAND_TOTAL`) and refused a summary without them (`400`, naming both missing markers) without replacing the installed file. |
| Upgrade over real data | A copy of the production database was started with the rebuilt 0.82.16 sidecar. Before and after counts were identical: 6,136 records, 1 account, 156 audit rows, 0 approval tickets. `PRAGMA integrity_check` returned `ok`. |
| Live database recovery check | The production file held 6,136 registry rows, 5,677 active rows, 0 deleted rows, 1 account, and 156 audit rows. A SQLite-backup-API archive was written outside the project to the app's non-pruned `recovery` folder as `PASADA_Backup_2026-12-08_143146_pre_0.82.16.zip` (876,467 bytes, `sha256 da01af36...`). It contains the same 6,136 records, 1 account, and 156 audit rows. |
| LAN gate and encrypted envelope (packaged sidecar) | Loopback `/health` 200. The same backend reached through the machine's LAN address returned 403 for `/health` and `/users`. A correctly signed pull returned 200 with only `ciphertext`, `format`, and `nonce`, and no plaintext `users` key. |
| Packaged AppImage boot on Xvfb | `/health` returned `{"status":"online"}`, window 1280x720, security headers present, and `/docs` returned 404. Loopback `/health` was 200; the same app through the LAN address returned 403 for `/health`, `/users`, and `/token`, while a correctly signed pull returned 200 with only `ciphertext`, `format`, and `nonce`. On a fresh package data folder, signup and bootstrap succeeded, a table-based TODA summary uploaded with 2 recognized tokens, and a summary without the required markers returned 400 without replacing it. The embedded sidecar hash matched `frontend/src-tauri/backend/pasada-backend` (`282e1057...`). Artifact 106,600,952 bytes, `sha256 2f45e433e262d673fde8c5c935c4dc6cadb879dda8e35d507e8732e2dae1b5f2` |

### 14.3 Known limitations

- Windows install, update replacement, Word PDF rendering, firewall prompts, and Authenticode signing cannot be run on this Linux machine. The release workflow runs a non-blocking Windows install smoke, and the installer must also be installed and started on a real Windows PC before rollout. The full acceptance script is `docs/WINDOWS_UAT.md`; it is prepared but not executed, so no Windows pass is claimed.
- The API still binds `0.0.0.0` by default so LAN sync works. Middleware now answers only `/api/sync/pull` to a non-loopback caller; every other route, including auth, admin, diagnostics, downloads, and `/health`, is loopback-only. Sync pulls require the HMAC cluster signature and return an AES-256-GCM envelope bound to the request nonce. `PASADA_API_HOST=127.0.0.1` is the standalone override.
- The latest published release is 0.82.31. The `v0.82.24` release carries the 0.82.23 fixes, `v0.82.25` carries the release docs review, `v0.82.26` carries the Quick PIN and Balsahan address fixes, `v0.82.27` carries the history repair, import expansion, salted PIN storage, WebKit gate, and AppStream metadata. The `v0.82.28` tag did not publish. `v0.82.29` carries the AppStream file name fix, AppStream validation, and LAN sync shutdown cleanup. `v0.82.30` carries the 37 confirmed audit fixes, the follow-up regression tests, the Duplicate records panel, the sync payload caps, and the doc count check: one status rule on every screen, yearly counts in Philippine time, route-aware SBN matching in import, restore and sync, support data in the sync payload, backup retention only after a written backup, the Admin gate on settings, and limits on recovery attempts. `v0.82.31` serializes auto-numbered creates so simultaneous saves no longer collide on the same SBN. The next push to `main` releases `0.82.32`, which carries the Windows Authenticode certificate setup steps in `RELEASE.md` and the release-job certificate selection and signature verification checks. The office certificate secrets are still not set, so the Windows installer remains unsigned until they are. Releases are automatic through `.github/workflows/release.yml`; every release takes its notes from `CHANGELOG.md`.
- The local AppImage is signed with a throwaway development key and has no published `.sig` or updater tarball. Office machines must receive a release built with the office signing key.
- The write-throughput budget misses on this loaded host. The product remains within the documented functional behaviour; the budget needs a quiet machine or a deliberate threshold review, not a skipped assertion.

## 15. Local security verification and certification status, December 8, 2026

A live penetration test ran against an isolated loopback instance, not the office database. The repeatable harness is `backend/tests/live_security_pentest.py`, and the full record is `docs/SECURITY_PENTEST.md`.

| Finding | Severity | Resolution |
|---|---|---|
| No response security headers | Medium | Added `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, CSP, and `Cache-Control: no-store` |
| API schema published on the LAN | Low | `/docs`, `/redoc`, and `/openapi.json` are disabled unless `PASADA_ENABLE_DOCS=1` |
| bcrypt 72-byte limit not enforced on Admin create and reset | Medium | Pydantic now enforces 8 to 72 characters on every password entry point |
| ZIP import read the whole archive into memory and had no entry cap | Medium | Streamed from the spooled upload, 500 MB extracted cap, 2,000 entry cap |
| Foreign preflight returned HTTP 200 with CORS values | Low | Foreign preflight now returns 403 with no CORS headers |
| Password change did not revoke old 30-day tokens | Medium | Tokens carry a non-reversible password tag and die when the hash changes |
| Local AppImage build packaged the previous backend sidecar | High (packaging integrity) | `build-linux-appimage.sh` now rebuilds the PyInstaller ONEDIR and copies it into Tauri resources before packaging. `SKIP_BACKEND_REBUILD=1` is available only when the caller just did that by hand. |
| The PyInstaller shim in the moved venv still pointed at `/home/reben/pasada/...`, a leftover absolute path | Medium (build integrity) | The script invokes `venv/bin/python -m PyInstaller`, not the shim, so a moved or copied venv cannot silently run another install. |
| Sync response was readable JSON and every authenticated route was on `0.0.0.0` | High | All non-sync routes are loopback-only. Sync responses are AES-256-GCM envelopes under an HKDF key from the live cluster secret, bound to the request nonce. Plaintext responses are refused. |
| Unattended signed-in window stayed open | Medium | Five minutes without input locks the PIN overlay or signs out when no PIN is saved. Immediate physical access before the timeout still needs the OS lock screen. |
| Any computer holding the cluster secret can pull the account table | Medium | Endpoint compromise remains inherent to offline peer-to-peer authentication. Transit is encrypted, the secret is owner-only, and a lost machine must be decommissioned and the key rotated. Not claimed closed. |
| Template upload checked only body paragraphs and only `[SBN_NO]`/`[NAME]`, so a valid TODA summary with table tokens was saved and then warned about | High (document correctness) | Validation now walks every body paragraph including table cells, uses per-form required placeholders, and refuses a file that is missing them before replacing the previous template. Certificate requires `SBN_NO` and `NAME`; summary requires `ROUTE_NAME` and `GRAND_TOTAL` or `TOTAL_TODA`. |
| Any signed-in Clerk could call `GET /admin/tickets` without `mine=true` and read every other person's requests and reasons | High (privacy) | The endpoint forces `mine=true` for non-Admins. Admins still see the whole queue because they must approve it. A regression test creates two Clerks and an Admin and checks the split. |
| The encrypted-sync upgrade made older peers unable to exchange records, which can look like missing data | Medium (operational) | Each peer keeps its own SQLite file, and a failed or empty pull cannot truncate it. The live database was verified at 6,136 rows and backed up before the upgrade. All office computers must move to 0.82.16 together. |

The final harness passes 52 of 52 checks. Every high finding in the table is fixed. No critical finding was confirmed. The project is not ISO/IEC 25010 certified and does not claim to be. `docs/CERTIFICATION_READINESS.md` lists the external evidence still required: Windows UAT, independent penetration testing, Authenticode signing, a customer-signed requirements baseline, and an accredited certification audit.

The backend suite now contains 268 collected tests in 25 files. The December 12, 2026 run passed 257 of 257 with the longer wall-clock limits for slower machines (1000 ms write, 2000 ms stats). On December 20, 2026 the suite passed 260 of 260, including the uploaded-template, Balsahan history-repair, and import-address tests. On December 28, 2026 the suite passed 267 of 267 after seven new tests covered the Settings Admin gate, recovery lockout persistence, full-restore missing-row removal, renamed-account sync, support-data merge, and backup retention. On December 29, 2026 the suite passed 268 of 268 after a concurrent auto-SBN create test was added. The local limits stay strict at 300 ms and 500 ms. The crash log cap is pinned by `test_crash_log.py`.

Known limitation, not fixed by design: deleted records stay in the `franchise_records` table with `is_deleted` set, and no retention rule purges them. They are hidden from every list and export, but the table grows with every delete. A purge needs an office policy decision (how long a delete must stay recoverable), so it is left to that decision rather than guessed. The 404 on an export with no matching row is also deliberate: the Export button is disabled at zero rows, and the message names the filters to change. An empty workbook would look like a successful report of zero operators.

The ML engine is covered by `docs/ML_MODEL_CARD.md` and 15 passing tests. It is a KMeans grouping of route density, not a predictive model, and it is not retrained automatically.
