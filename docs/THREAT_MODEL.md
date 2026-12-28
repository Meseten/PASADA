# PASADA System Threat Model & Security Architecture

## 1. Executive summary

PASADA is a municipal tricycle franchise registry built for a constrained
deployment: a rural municipal government office with two Windows workstations
behind an ordinary router and no central IT. This document states the
environmental assumptions, the threat vectors considered, the defenses in
place, and the endpoint risks that remain. It is the reference for anyone
auditing the security posture; `docs/ISO25010_COMPLIANCE.md` maps the same
evidence to the ISO/IEC 25010 quality model. No switch, managed network, or
trusted wire is assumed.

## 2. Deployment environment assumptions

The security posture relies on these realities:

1. **Office LAN behind an ordinary router.** The workstations share a router,
   wired or Wi-Fi, with no switch or network administrator required. Internet
   egress is not assumed either way: sync confidentiality no longer depends on
   the wire being private. The only machines expected on the segment are LGU
   property.
2. **Two trust tiers inside the app.** Clerks do everyday record work; the
   Admin account owns accounts, templates, database import/restore, and the
   approval queue. Heavy actions (route delete/rename, batch restore) are
   two-key: a clerk files a ticket, the Admin approves before anything
   changes. Verified by `test_admin_console.py`.
3. **Physical security plus an idle lock.** Locked office, Windows accounts,
   and the OS lock screen remain the outer control. The app adds an idle lock
   whose time is chosen in Settings (None, 5 minutes or 30 minutes, default
   5): the PIN overlay appears when a PIN is saved, and the app never signs
   the user out. Immediate access before that timeout still needs the OS lock
   screen.
4. **One updater source.** Installers come only from the official GitHub
   Releases page and only after a minisign signature check against the public
   key embedded in the app.

## 3. Defenses in place

| Layer | Control | Verified by |
|-------|---------|-------------|
| Transport | HMAC-SHA256 over every sync pull and discovery broadcast; secret never on the wire | `test_sync_security.py` |
| Replay | Nonce caches on pull and discovery; 5-minute freshness window | `test_sync_security.py` |
| Address binding | Signature covers the peer IP the request is addressed to; wrong-address fails closed | `test_sync_security.py` |
| Brute force | 5 failed logins lock the account 15 minutes; lock persists across backend restart via the `login_lockouts` table. Recovery uses the same limits (5 attempts, 15-minute lock) and its lock also persists across restart | `test_login_lockout_persists_across_restart`, `main.py:_recovery_guard()` |
| Sign-in reach | `/token`, `/signup`, `/signup/open`, `/login/hint`, `/recovery/questions`, `/recovery/reset` answer only loopback (127.0.0.0/8, ::1); any other address gets 403 | `test_local_only_auth.py` |
| Registry on disk | Data folder 0700; SQLite file, WAL/SHM, JWT key, cluster secret, pairing key, crash log, exports 0600 (process umask 0077 on POSIX) | manual `stat` run on a fresh data folder (2026-12-04) |
| Password storage | bcrypt everywhere; hashes are shared only inside the HMAC-signed cluster so accounts roam between office computers; security-answer hashes never leave the machine that set them | `test_user_management.py` |
| Browser attacks | CORS allowlist (`tauri://localhost`, localhost dev); no wildcard | middleware in `main.py` |
| Excel formula injection | `escape_excel()` prefixes `= + - @ \t \r` with `'` on every export | Threat 3 below |
| Path traversal | Regex scrubber on names before they reach file paths | Threat 4 below |
| Import abuse | Missing-header spreadsheets rejected with a named error; DB uploads capped at 500 MB streamed | `test_upload_validation.py` |
| Audit-table dumping | Log pagination capped (page_size ≤ 500) | `get_audit_logs` |
| Supply chain (updates) | minisign signature over every installer; updater refuses unsigned/mismatched bundles | `tauri.conf.json` pubkey |
| Audit trail | Every mutation, login, and lockout logged with actor and timestamp; exportable | Logs page |
| Insider misuse (big actions) | Route delete/rename and batch restore need Admin approval via the ticket queue; database import and Full Restore are Admin-only endpoints | `test_admin_console.py` |

## 4. Threat matrix and mitigations

### Threat 1: Unauthorized network access and data exfiltration

**Vector.** A malicious actor on the LAN hits the backend API to scrape
franchise data, or passively captures sync traffic behind a router or Wi-Fi
access point.

**Mitigation.** The process binds to all interfaces so peer sync works without
a central administrator, but middleware answers only `/api/sync/pull` to a
non-loopback caller. That includes `/health`, sign-in, first-run registration,
the login hint, recovery, every bearer-token route, admin routes, and file
downloads. A stolen bearer token cannot be used from another computer. Every
pull carries a fresh HMAC signature over the addressed host, a timestamp, and
a one-time nonce, made with the shared cluster secret that never crosses the
network. The response is encrypted with AES-256-GCM under an HKDF-derived key
from the live cluster secret, with the request nonce as AAD, so a passive tap
sees ciphertext rather than records or bcrypt hashes. A captured response
cannot be replayed against a different pull, and a plaintext response is
refused. Stale signatures, reused nonces, and signatures over wrong addresses
all fail closed. CORS is a strict allowlist, so a website open in a workstation
browser cannot read the local API. No switched-LAN assumption is made: the
same controls apply behind a router, on Wi-Fi, or through a hub.

**Endpoint compromise remains.** A computer already compromised while signed
in can read its own database and use its cluster secret to pull. Every offline
peer must verify passwords locally, so this cannot be closed without a central
authentication server. A lost computer must be decommissioned and the cluster
key rotated.

### Threat 2: Accidental cluster cross-talk

**Vector.** Two municipalities or departments run PASADA on overlapping
networks and their sync engines merge unrelated databases.

**Mitigation.** Each cluster generates a random `CLUSTER_SECRET` on first
boot. Discovery broadcasts and pulls are HMAC-signed with it, so a machine
without the exact secret neither joins nor reads. Discovery payloads carry
only the signed sender IP and a display label; a version field
(`DISCOVERY_PROTOCOL_VERSION`) makes a mixed-version office fail cleanly
instead of half-parsing. No record data is ever broadcast.

### Threat 3: Formula injection via CSV/Excel

**Vector.** A payload like `=cmd|' /C calc'!A0` entered in a name field
executes when a superior opens the exported masterlist in Excel.

**Mitigation.** The export pipeline runs every string through
`escape_excel()`, which prefixes `=`, `+`, `-`, `@`, tab, and CR with an
apostrophe so Excel evaluates the cell as plaintext.

### Threat 4: Path traversal via document generation

**Vector.** An operator name like `../../windows/system32/cmd.exe` is used to
steer file writes into system directories.

**Mitigation.** `doc_generator.py` scrubs every input with
`re.sub(r'[^A-Za-z0-9_\-]', '', ...)` before appending it to a path.
Uploads to import/restore endpoints get UUID names; user-supplied filenames
never touch the filesystem.

### Threat 5: Resource exhaustion via uploads or pagination

**Vector.** An authenticated user uploads a multi-gigabyte file to fill the
disk, or requests `page_size=1000000` to dump the audit table.

**Mitigation.** Database upload/restore endpoints stream in 1 MB chunks and
reject past 500 MB (HTTP 413, temp file deleted). Log endpoints cap
`page_size` at 500. Both added in the Sept 28, 2026 hardening pass.

### Threat 6: Malicious update

**Vector.** An attacker publishes a trojaned installer where clerks will find
it.

**Mitigation.** The Tauri updater verifies the minisign signature of every
bundle against the public key embedded in the app binary before installing.
Releases are published only by the tag-triggered GitHub Actions release workflow
from this repository, with the signing key kept in repository secrets. A
corrupted or tampered installer cannot run.

### Threat 7: Backup archive read from lost or stolen media

**Vector.** A USB drive or copied backup folder is lost, stolen, or opened on
another computer. Every nightly archive holds the whole registry: operator
names, addresses, plate numbers, and password hashes.

**Mitigation.** When the office sets a backup password, archives are written as
`.psdb` files encrypted with AES-256-GCM under a PBKDF2-SHA256 key
(200,000 iterations); without the password the file is unreadable, including to
PASADA. The nightly job refuses to write a plaintext archive while encrypted
archives exist and the key file is missing or damaged, logs that refusal once a
day, and retries every minute once the key is repaired. Verify and Full Restore
try each password stored in `backup_passphrase.key`, so a password change does
not orphan older archives.

**Residual exposure, stated plainly.** The key file lives on the office PC, not
inside the archive, so the drive alone is useless. The office is told to copy
`backup_passphrase.key` to the drive as well, because a replacement PC has
neither key nor registry; doing so puts the password in the same bag as the
archives. Encryption therefore protects against a lost drive opened elsewhere,
not against someone who takes the drive and the printed or copied password
together. Physical custody of the off-site drive remains the control.

**Reopen when.** Archives are stored anywhere reachable from the network, or
the office starts emailing them.

## 5. Features explicitly out of scope

These omissions are deliberate and approved for the single-tier, offline
deployment:

- **Fine-grained RBAC.** There are three roles: Admin, Clerk, and Viewer
  (read-only). `require_admin` in `backend/main.py` stops non-Admins at
  administrative doors with a 403, and `require_record_writer` refuses Viewer
  on every record write. Backups are gated separately: downloading, verifying, and
  changing the backup password are Admin-only, and the merge import and Full
  Restore of a database file refuse non-Admin accounts. Windows accounts and the locked office still handle
  the physical boundary. As of the September 2026 endpoint audit, Admin-only
  (hard `require_admin`) covered 14 of the 68 endpoints the file then held. The
  file now holds 89 endpoints (counted November 21, 2026, after the masterlist export, the backup/duplicate maintenance endpoints and encrypted-backup support; `GET /backup/database` was removed on November 21 because it copied the unencrypted registry to disk); the gated set below
  grew by one in December 2026 (`PUT /settings`), and its share of the total has not been re-derived. The 15: user list/create/reset-password/
  set-active (`/users`, `/users/reset-password`, `/users/set-active`), the
  approval decisions (`/admin/tickets/{id}/approve`, `/reject`), registry-wide
  repair (`/admin/refresh-db`), manual sync (`/system/sync-now`), document
  templates (`/admin/templates`, GET and POST), diagnostics and audit overview
  (`/admin/diagnostics`, `/admin/audit-overview`), both database file
  operations (`/upload/database` merge import, `/restore/database` full
  restore), and the settings save (`PUT /settings`, December 2026). The two-key rule (`_other_active_admin_exists`) additionally
  routes four hard-to-undo actions through the approval queue even for an
  Admin: route delete, route rename, batch record restore, and account
  deactivate/reactivate. Three self-service doors exist only while NO Admin
  exists (`/admin/needed`, `/admin/bootstrap`, and the recovery-reset
  promotion) and close permanently once one does. Everything else (records
  CRUD, single soft-delete/restore, exports, logs, route data) is
  open to any signed-in account by design.
- **Password complexity/rotation.** Signup enforces an 8-character minimum;
  nothing more. The recovery-question path resets passwords on a single
  machine.
- **HTTPS/TLS.** No public CA is available offline to issue trusted
  certificates, and a self-signed pair would recreate the key-distribution
  problem the cluster secret already solves. Instead, transport
  confidentiality is enforced at the application layer: only
  `/api/sync/pull` is reachable from the LAN, and its response is an
  AES-256-GCM envelope. All other routes are loopback-only. This works the
  same behind a router, on Wi-Fi, or through a hub, so no switched-LAN
  assumption is made.

## 6. Residual and accepted risks register (reviewed December 8, 2026)

The transport and network-access risks are closed in code. The entries below
remain endpoint or physical dependencies, not unencrypted LAN traffic.

### Risk 1: Compromised office computer

- **Exposure.** A computer already compromised while signed in can read its
  own database and use its cluster secret to pull the account table.
- **Compensating controls.** Every offline peer must verify passwords locally,
  so a peer-to-peer design cannot remove this without a central
  authentication server. Transit is encrypted, the secret and database are
  owner-only, tokens die on password change, and a lost machine must be
  decommissioned and the cluster key rotated.
- **Failure mode.** An attacker with code execution as the signed-in user can
  read whatever that user can read.
- **Reopen when.** The office moves to a central authentication server or
  hardware-backed key storage.
- **Status.** Not claimed closed. This is endpoint trust, not transport
  confidentiality.

### Risk 2: Readable discovery broadcast

- **Exposure.** Anyone on the segment learns that PASADA machines exist and
  sees their display names (the signed-in account name).
- **Compensating controls.** The broadcast carries IP, version, timestamp,
  nonce, name, HMAC; no records, tokens, or secrets. The name is display-only
  and excluded from every trust decision
  (`test_computer_name_never_defaults_to_hostname`). Knowing a name grants
  nothing without the cluster secret.
- **Failure mode.** Reconnaissance only.
- **Reopen when.** The network is shared with an organization that treats
  machine inventory as sensitive.
- **Action now.** None.

### Risk 3: Manual cluster-secret copying

- **Exposure.** Adding a machine requires physically copying
  `cluster_secret.key`; a mistake means the new machine silently never syncs.
- **Compensating controls.** Physical transfer is the strongest trust anchor
  available offline; automating distribution would need a network bootstrap
  an interloper could race. A wrong or missing secret fails loudly: the
  machine never joins the peer list and pulls are refused. Nothing
  half-syncs.
- **Failure mode.** Human error during the copy, or the key being emailed
  (which would defeat the design).
- **Verified first-run ritual.** Do exactly this, in order:
  1. Install PASADA on the new machine and sign in with the first-run
     account.
  2. On an existing machine, open its data directory (per-user app-data
     folder; see `BASE_DIR` in `backend/database.py`) and copy **only**
     `cluster_secret.key` to a USB drive.
  3. Paste the file into the new machine's data directory.
  4. Restart PASADA on the new machine.
  5. Open Settings → Connections: the other machine must appear **by its
     account name** within about 30 seconds (three broadcast cycles).
  6. Add a test record on one machine; confirm it appears on the other
     within about 30 seconds of the sync cycle.
  7. If peers never appear: check the file landed in the right folder and
     both machines are on the same subnet. Allow only the two PASADA ports
     (54321/udp, 43888/tcp) through any firewall; do not disable it.
- **Reopen when.** The cluster grows beyond a handful of machines or machines
  are added frequently; then document a key-rotation procedure first.

## 7. Review cadence

Re-read this register during the quarterly verification pass (the same
session as the NVDA screen-reader check on the office machines). Confirm:

- The LAN is still air-gapped; no new shared segments.
- Secret files exist on exactly the intended machines (a directory listing,
  never the contents).
- The daily DB `quick_check` and the backup retention sweep are logging to
  the crash log.
- The newest backup has been verified from Settings (opened, integrity ok,
  record count plausible) and one Full Restore has been practised that
  quarter on a spare machine.
- The backup key file is on the off-site drive beside the archives, and the
  password is written down somewhere outside the office.
- The latest release on GitHub matches the version installed in the office.
