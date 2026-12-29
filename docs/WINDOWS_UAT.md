# PASADA Windows UAT and release acceptance

**Target:** Windows 10 22H2 and Windows 11 23H2 or newer, x64, WebView2 installed
**Build under test:** the signed NSIS installer produced by
`.github/workflows/release.yml` for the version being deployed (currently
0.82.31; the next push to `main` releases 0.82.32)
**Status:** this is the acceptance script, not a record of a completed Windows run.
The development machine is Linux, so every item below still has to be executed on
the office hardware and signed off. Items already proven on Linux are marked
"[Linux pass]" and do not replace the Windows run.

Run this before rolling a build across the office. Record the build version, the
tester, the date, the Windows build number, and a screenshot or log for every
failed or ambiguous item. A release is accepted only when every P1 item passes and
every P2 item is either passed or explicitly accepted with a reason.

---

## 1. Environment matrix

| Item | Minimum | Office target |
|---|---|---|
| OS | Windows 10 22H2 x64 | Windows 11 23H2 or newer |
| WebView2 | Evergreen runtime present | Same |
| RAM | 4 GB | 8 GB |
| Display | 1024x640 (the app minimum) | 1366x768 or 1920x1080 |
| Disk | 1 GB free beside the per-user data folder | 5 GB free |
| Network | Isolated LAN, UDP 54321 and TCP 43888 allowed between PCs | Office router, client isolation off |
| Microsoft Word | Required for Word-rendered PDFs | Installed and activated |

Use two computers for the sync and update cases. Use a disposable Windows VM or a
fresh Windows profile for the clean-install case so no previous PASADA data hides a
first-run defect.

---

## 2. Entry criteria

1. The release exists on the official GitHub Releases page with the NSIS setup,
   its `.sig`, and `latest.json`.
2. The Linux verification gate passed: `eslint`, `tsc`, `vitest`, `playwright`,
   `npm run build`, `cargo check`, `check:versions`, and the backend suite have no
   functional failures. The one known write-throughput timing miss is recorded
   in `AUDIT.md` section 14.
3. The GitHub Release description lists what is new, what changed, and what was
   fixed for this version, from `CHANGELOG.md`. The Windows smoke step in
   `release.yml` was read; a skipped or failed smoke is a manual-install
   warning, not a pass.
4. The tester has an Admin account and a Clerk account, and knows the backup
   password if encryption is enabled.

---

## 3. Acceptance cases

### A. Install, first run, uninstall (P1)

| ID | Steps | Expected | Evidence |
|---|---|---|---|
| A1 | Run `PASADA_<ver>_x64-setup.exe` as a normal user. | Install completes without administrator rights. SmartScreen may warn because the installer is not Authenticode-signed; the warning is documented, not bypassed silently. | Installer log or screenshot |
| A2 | Launch from the Start menu. | Window opens at 1280x720 (maximized on the office PC). No console window flashes. Login appears. | Screenshot |
| A3 | Check `%LOCALAPPDATA%\LGU\PASADA\PASADA_CRASH_LOG.txt`. | Contains `All libraries loaded successfully!` and no pythoncom, pywin32, or missing-template error. | Copy the log lines |
| A4 | Create the first account with the office's real name. | Signup succeeds once and then closes. The account can sign in. | Screenshot |
| A5 | Uninstall through Apps and features, then reinstall and sign in. | Records and settings survive because the database lives in `%LOCALAPPDATA%\LGU\PASADA`, not the install folder. | Row count before and after |
| A6 | Do not mix installer styles. If the MSI is used, disable the in-app updater on that PC. | Never two per-user copies after an update. NSIS is the recommended path. | Installed-paths check |

### B. Authentication, roles, and lockout (P1)

| ID | Steps | Expected |
|---|---|---|
| B1 | Sign in as Admin, then as Clerk. | Each lands on the dashboard with the correct role. |
| B2 | Enter a wrong password five times, then the correct one. | Attempts 1 to 4 count down. Attempt 5 locks the account for 15 minutes. The correct password is still refused while locked. Restarting PASADA does not clear the lock. |
| B3 | As a Clerk, open Admin Console and the user-management endpoints. | Admin-only doors are refused, not merely hidden. |
| B4 | As Admin, deactivate the Clerk with a written reason, then try to sign in as that Clerk. | Sign-in is refused and the action is in Activity History. Reactivate the account afterwards. |
| B5 | Use Forgot Password with the three security answers. | A correct reset works. A wrong answer is refused and rate-limited. |
| B6 | Sign in, then replace the saved token with an invalid one and reload. | The login page says "You were signed out automatically" and names the rejected method, path, and time. The notice contains no token. |

### C. Records, renewals, and documents (P1)

| ID | Steps | Expected |
|---|---|---|
| C1 | Add an operator on a TODA line. | Auto SBN, uppercase name, Active status, audit entry. |
| C2 | Edit the name only. | Dates do not move, action is `EDIT_RECORD`, not a renewal. |
| C3 | Edit the SBN. | Counts as a renewal and updates the dates. |
| C4 | Change the motor with Auto-date OFF. | Date Issued is kept and the action is `CHANGE_MOTOR`. |
| C5 | Delete a record, then use Undo. | The record returns with its history intact. |
| C6 | Print one certificate to PDF. | Word opens or converts through COM, the PDF has the correct signatory and SBN, and the file is not silently returned as `.docx`. |
| C7 | Batch print a route and export Excel. | Both files open; counts match the filtered records. |
| C8 | Try to open a record owned by another route through a direct API call. | The backend refuses the cross-route operation. |

### D. Backup, restore, and disaster recovery (P1)

| ID | Steps | Expected |
|---|---|---|
| D1 | Settings > Backups > Download backup now. | The file is a `.zip` when encryption is off and a `.psdb` when it is on. The toast and filename match the live setting. |
| D2 | Verify the newest backup. | Integrity is `ok` and the record count is non-zero. |
| D3 | Delete one record, then restore the backup through Full Restore as Admin. | The record returns. A Clerk is refused. |
| D4 | Turn off the network, create a record, then reconnect. | The record is saved locally and appears on the peer after the pull cycle. |
| D5 | Dismiss the dashboard backup banner with no backup file. | It hides and returns after seven days. A successful backup clears the dismissal. |

### E. LAN sync and firewall (P1)

| ID | Steps | Expected |
|---|---|---|
| E1 | Run Test computers now on both PCs. | Both name the other by account name and report "Connected and trusted". |
| E2 | Create a record on PC 1. | It appears on PC 2 within about two seconds; the ten-second cycle remains the fallback. |
| E3 | Block UDP 54321 or TCP 43888 in Windows Firewall. | Test computers now names the bind or firewall problem and gives the exact remediation. Restore the rule afterwards. |
| E4 | Change a role or password on PC 1. | PC 2 accepts the change after the signed nudge, without an old role overwriting a newer one. |
| E5 | Join by PIN when automatic pairing is blocked. | Both cards show the same fingerprint. Wrong PIN attempts are refused and logged. |
| E6 | From PC 2, open `http://<PC1-IP>:43888/health`, `/users`, and `/api/sync/pull` in a browser. | The first two return 403. The unsigned pull returns 403. A pull with a valid signature returns a JSON envelope with `format`, `nonce`, and `ciphertext`, never `records` or `users` in clear. |

### F. Updates (P1)

| ID | Steps | Expected |
|---|---|---|
| F1 | Install the previous release, then Check for Updates. | A newer version is found. Nothing downloads until Install is pressed unless the office chose an automatic preference. |
| F2 | Press Install. | The sidecar stops, the NSIS installer replaces the app, PASADA restarts at the new version, and no `pasada-backend.exe` remains locked. |
| F3 | Confirm records, backups, and the backend health after the update. | All survive; `/health` is online. The Admin Console record count is unchanged, and `%LOCALAPPDATA%\LGU\PASADA` still holds the same database and backups. Run PASADA under the same Windows account that held the data before the update. |
| F4 | Disconnect the network and press Check. | A friendly "could not reach the update page" message appears. Nothing installs. |
| F5 | Corrupt or replace the signature in a test manifest. | The update is refused as not official. Nothing installs. |

### G. Security and privacy (P1)

| ID | Check | Expected |
|---|---|---|
| G1 | `netstat -ano | findstr 43888` | The API listens on the LAN port by design, but every route except `/api/sync/pull` refuses a LAN caller. Set `PASADA_API_HOST=127.0.0.1` to disable LAN sync. |
| G2 | Send a foreign `Origin` to the API. | No `Access-Control-Allow-Origin` is returned for an origin outside the allowlist. |
| G3 | Inspect `%LOCALAPPDATA%\LGU\PASADA` permissions with `icacls`. | Only the signed-in Windows account (and local administrators) can read the database, JWT key, cluster secret, and crash log. |
| G4 | Search the crash log and app logs for passwords or tokens. | None appear. The session-end notice stores only method, path, and time. |
| G5 | Try an unsigned or tampered installer. | Tauri updater signature verification refuses it. |
| G6 | Run the PIN pairing negative cases. | Wrong PINs lock out, digits are never logged, and the key is not echoed. |
| G7 | Set Settings > Security > Idle lock to 5 minutes, sign in with a PIN saved, then leave the app untouched for five minutes. Repeat with None, and with no PIN saved. | At 5 minutes the PIN overlay appears and stays until the PIN is entered. The session is never signed out. With None, or with no PIN saved, the window stays open. |
| G8 | Capture LAN traffic while a sync runs, for example with Wireshark on the router or Wi-Fi. | No record field, account row, or bcrypt hash is readable. The visible payload is the HMAC request and the `PASADA_SYNC_V1` ciphertext envelope. |
| G9 | Upload a TODA Summary `.docx` whose `[ROUTE_NAME]` and `[GRAND_TOTAL]` are inside a table. Then upload a copy with `[ROUTE_NAME]` removed. | The first says uploaded and checked, and the installed size/date changes. The second is refused, names `ROUTE_NAME`, and leaves the previous file unchanged. |
| G10 | Sign in as Clerk A, file a restore request, then sign in as Clerk B and open `/requests`. | Clerk B sees only Clerk B's requests, including when the API is called without `mine=true`. The Admin still sees both in the approval queue. |

### H. Usability, accessibility, and resilience (P2)

| ID | Check | Expected |
|---|---|---|
| H1 | Every page at 1024x640 and 1920x1080. | No horizontal overflow, no control outside the window, sidebar reachable. |
| H2 | Keyboard only: Tab, Shift+Tab, Enter, Escape. | Focus is visible, dialogs trap and return focus, no dead control. |
| H3 | NVDA on the login, dashboard, records, and settings pages. | Controls announce names and roles; icon buttons have labels. This is the office accessibility ritual, not a code claim. |
| H4 | Windows display scaling at 125 percent and 150 percent. | Text remains readable and controls are not clipped. |
| H5 | Kill the backend process from Task Manager. | The login screen reports the service stopped instead of spinning forever; restart recovers. |
| H6 | Start PASADA twice. | The second launch focuses the existing window instead of starting a second backend. |
| H7 | Boot with Word missing. | PDF export falls back to `.docx` with a clear message; records remain usable. |

---

## 4. ISO/IEC 25010 mapping

| ISO 25010 characteristic | Windows evidence required | Current status |
|---|---|---|
| Functional suitability | Cases C1 to C8 and D1 to D3 | Linux pass; Windows run pending |
| Performance efficiency | Record save, dashboard load, 50k stats, batch print at office data volume | Linux functional pass; write-throughput budget misses on the loaded dev host; Windows timing pending |
| Compatibility | Windows 10 and 11, WebView2, Word COM, 125 to 150 percent scaling | Pending |
| Usability | Cases H1 to H4, office staff walkthrough | Partly verified on Linux; Windows and NVDA pending |
| Reliability | A5, D4, H5, H6, crash-log boot, restart after update | Linux boot and updater build pass; Windows install and kill pending |
| Security | G1 to G10, THREAT_MODEL review | Code and Linux checks pass; Windows ACL and SmartScreen checks pending |
| Maintainability | Version lockstep, tests, audit, this UAT script | Pass across the four version fields and the suites |
| Portability | NSIS install, per-user data path, offline operation | Windows packaging built by the release workflow; install pending |

The detailed quality mapping remains in `ISO25010_COMPLIANCE.md`. This table is the
release-acceptance view, not a replacement.

---

## 5. Exit criteria and sign-off

Accept the build only when:

1. Every P1 case passes, or a written exception names the risk and the owner.
2. No case leaves a locked backend, duplicate install, lost record, or exposed
   secret.
3. The admin has exported one off-machine backup and verified it.
4. The version shown in Settings matches the release tag and the four version
   files.
5. This document is signed below with the build hash and the Windows build number.

```
Build version:
Installer sha256:
Windows edition / build:
Tester:
Date:
P1 passed:        / 46
P2 passed or accepted:        / 7
Exceptions:
Signature:
```

## 6. Known limitations to state during acceptance

- The installers are not Authenticode-signed yet, so SmartScreen warns. Tauri
  updater signatures are separate and are verified. Follow the Windows
  Authenticode signing steps in `RELEASE.md` to set the office certificate
  secrets. Then confirm the setup EXE and MSI show a valid signature before
  the acceptance run.
- The Linux AppImage is for development and testing, not the office deployment.
- The local AppImage from this source tree uses a throwaway key and has no
  published updater tarball.
- Word PDF conversion and Windows firewall behaviour cannot be proven from Linux.
- The write-throughput performance test misses on the loaded Linux host; it is
  a machine-speed signal, not a functional pass.
