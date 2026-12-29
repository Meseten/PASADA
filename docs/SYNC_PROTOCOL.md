# PASADA LAN Sync Protocol (v1)

*Reviewed December 8, 2026 for 0.82.16; current values are in `CURRENT_STATE.md`.*

Wire format for machine-to-machine discovery and record pulls on the office
LAN. Everything below is verified by `backend/tests/test_sync_security.py`.

## Constants

| Value | Meaning |
| :--- | :--- |
| `54321/udp` | discovery broadcast port |
| `43888/tcp` | HTTP API + sync pull port |
| `300` s | maximum age of any signature (freshness window) |
| `1` | `DISCOVERY_PROTOCOL_VERSION` (first body field) |

The cluster secret lives in `cluster_secret.key` next to the database
(permissions: readable by the logged-in user only) and **never crosses the
network** in readable form.

## 0.82.16 wire break and data retention

0.82.16 changed the pull response from readable JSON to the encrypted
envelope above. A 0.82.16 computer refuses a plaintext response and an older
computer cannot read the new envelope, so **every office computer must be
updated before records move again**. The block is a protocol mismatch, not
data loss.

Each computer owns its own `pasada_production.db`. Installing a new build,
starting a peer, or failing a pull never truncates that file. A fresh or
reinstalled computer starts with an empty local database and fills in from a
peer only after the upgrade matches; it does not erase the peer. A merge can
mark a row deleted only when the peer sends a real `is_deleted` tombstone for
a row that peer already has. An empty peer cannot tombstone the office.

If the UI looks empty, check three things before touching the file:

1. Admin Console → Technical → Records saved. The live check on December 8,
   2026 reported 6,136 registry rows and 5,677 active rows.
2. The data folder. On Linux it is `~/.local/share/PASADA/`; on Windows it is
   `%LOCALAPPDATA%\LGU\PASADA\`. A `pasada_production.db` with a recent WAL
   file is the live registry.
3. The newest `PASADA_Backup_*.zip` in its `backups` folder. The pre-upgrade
   check on this machine is also kept in the non-pruned `recovery` folder as
   `PASADA_Backup_2026-12-08_143146_pre_0.82.16.zip` (876,467 bytes,
   `sha256 da01af36...`), containing 6,136 records, 1 account, and 156 audit
   rows. It was taken with SQLite's backup API, so WAL commits are included.

Never replace the database with an empty file to "fix" a sync error. Update
the other computers, confirm the Admin Console record count, then use the
normal restore path if a backup is actually needed.

## Discovery broadcast (UDP, every 10 s)

```
PASADA_NODE:<ver>:<sender_ip>:<unix_ts>:<nonce>:<display_name>:<hmac_hex>
```

- `<ver>` — protocol version, currently `1`. A receiver drops payloads whose
  version differs from its own (a different dialect, not an error).
- `<display_name>` — the signed-in account name; travels **inside** the signed
  body, so tampering breaks the signature. Display-only; grants nothing.
- `<hmac_hex>` — HMAC-SHA256 over the body before the trailing `:`, keyed with
  the cluster secret, compared in constant time.

Receiver acceptance rules, in order: magic prefix matches, field count is 7,
version matches, HMAC valid, `|now − ts| ≤ 300 s`, nonce unseen in the window,
name non-empty, IP differs from own. Sender IP shown to the user is the body
IP; a mismatch with the UDP source address is accepted only because the HMAC
already proves cluster membership.

## Pull request (HTTP GET, every 10 s per peer)

```
GET http://<peer>:43888/api/sync/pull?since=<iso_utc_without_tz>
X-Cluster-Timestamp: <unix_ts>
X-Cluster-Nonce: <hex>
X-Cluster-Signature: <hmac_hex("PULL:<peer_ip>:<ts>:<nonce>")>
```

- Signature covers the IP the request is **addressed to** — replaying it at a
  different peer fails.
- Freshness window `PULL_MAX_AGE_SECONDS`, nonce cache on the receiving side.
- Only this route is answered to a non-loopback caller. Every other API route,
  including `/health`, auth, admin, and downloads, is loopback-only.
- Response: an AES-256-GCM envelope, not readable JSON:

```
{ "format": "PASADA_SYNC_V1",
  "nonce": "<base64 12 bytes>",
  "ciphertext": "<base64>" }
```

  The key is `HKDF-SHA256(cluster_secret, salt="PASADA-SYNC-PAYLOAD",
  info="AES-256-GCM v1")`, separate from the HMAC key. The AAD is
  `PASADA_SYNC_V1:<request nonce>`, so a captured response does not open for a
  different pull. A peer that receives plaintext raises an error and counts the
  pull as failed; there is no downgrade path. All office computers must run the
  same 0.82.16-or-later build before sync works.

  The decrypted body is `{ records: [...], users: [...], settings: [...],
  route_data: [...], tickets: [...], audit_logs: [...], templates: [...] }`
  (see §Users and §Support data).

## Users

Password roaming (current behavior): the full user row travels **including
`password_hash`**, because the pull request itself is HMAC-signed inside the
trusted cluster and the hash is already a one-way bcrypt digest — sharing it
lets one office account sign in on every computer. Machines that receive an
account they lack insert it with its real hash; a machine holding the legacy
`SYNCED_NO_PASSWORD` stub, or an older hash, adopts the incoming one (the copy
on the machine where the password was last set is the master). The three
security-**answer** hashes (`security_a1_hash` … `a3_hash`) are still stripped:
account recovery stays answerable only on the machine that set the questions.
Verified by `tests/test_user_management.py::test_password_hash_survives_sync_roundtrip`.

Timestamp-guarded merge (2026-10-24 role-flip fix): every account carries
`updated_at` (bumped by each endpoint that changes password, role, or
deactivation) and `last_signin_at` (stamped on every successful sign-in).
A peer may overwrite password/role/deactivation **only when its `updated_at`
is strictly newer** than the local copy's; a pull from an old engine that
sends no timestamp is merged in the gaps it fills — it can never flip a
local Admin to Clerk or vice versa. `last_signin_at` is max-merged,
so "Last seen" in Manage Office Accounts agrees on all computers.
Verified by `tests/test_user_management.py::test_sync_merge_ignores_timestampless_peer_roles`
and `...::test_sync_merge_adopts_newer_change_and_last_login`.

New-computer protection (2026-10-25): every account also carries
`create_origin` — the fingerprint of the computer that CREATED it. A
copy recreated on a new or reinstalled computer has a different origin;
the merge refuses to let such a copy change role, password, or
deactivation on any machine holding a copy from the original creation
(only the sign-in stamp still moves), so a fresh install cannot rewrite
the office's accounts — it only fills in what is missing. Edits on any
computer keep the original origin and still sync. A safety stop also
refuses any merge that would demote a machine's last active Admin.
Verified by `tests/test_user_management.py::test_recreated_account_from_other_machine_cannot_take_over`.
Password reset PIN recovery stays answerable only on the computer listed
as the account's origin (Manage → Cluster).

Legacy behavior (kept here so old release notes make sense): synced accounts
arrived with a `SYNCED_NO_PASSWORD` placeholder and could not log in anywhere
but their home computer until an admin reset them.

Renamed accounts (2026-12): an account row carries `previous_username` after a
rename. A peer that still holds the old name matches that row and renames it
instead of adding a second account with the new name.

## Support data

The pull body also carries five optional sections. An older peer omits them,
so a missing key changes nothing.

- **`settings`** — the signatory setting row. A peer replaces the local row
  only when the incoming `updated_at` is newer. `PUT /settings` stamps that
  time, and saving settings is Admin-only.
- **`route_data`** — population, daily boardings and road length per route.
  Same rule: the newer `updated_at` wins.
- **`tickets`** — approval tickets. A missing ticket is inserted. A local
  pending ticket becomes approved or rejected when the peer sends the decision.
- **`audit_logs`** — the newest audit rows newer than the pull's `since` time,
  at most 2,000 per pull. A row is added only when its id is not present.
- **`templates`** — `template.docx` and `dashboard_template.docx` as base64
  with their file modification time. The sender includes a template only when
  its modification time is newer than the pull's `since` time, so an unchanged
  template is not repeated on every cycle. The file is written only when the
  peer's copy is newer than the local one.

## Merge semantics

- Tombstone-aware: `is_deleted` rows sync like any other, so one machine's
  delete propagates instead of resurrecting.
- Last-write-wins on `updated_at` (naive ISO strings, office machines share
  one timezone; clock-skew tolerance is the 300 s freshness window).
- **Records are matched by route and base SBN (Sangguniang Bayan Number) first** (2026-12 duplicate fix): a pull
  row whose `id` is unknown but whose route and base SBN (the number without
  the year suffix) already exist on this machine updates that row in place
  instead of inserting a twin — this is
  what once doubled the live count to 12,246 against roughly 6,120 real records
  when both computers held copies imported on each. The same base SBN on two
  TODA lines stays two rows and never fuses across lines. The local row keeps
  **its own id** even when the peer's copy has a different one, so history
  entries and approval tickets keep pointing at it. Verified by
  `tests/test_sync_failure_paths.py::test_same_sbn_from_peer_fuses_instead_of_duplicating`.
- Unknown fields in an incoming record dict are dropped against the live
  `FranchiseRecord` column set.

## Manual pair by PIN (UDP, Admin-initiated)

When the automatic handshake cannot run (crypto wheel failed to load,
AP-isolated Wi-Fi, a firewall eating broadcasts), an Admin can join a machine
by hand. Only an Admin may arm a PIN (on the holder) or join (on the
joiner); every arm/join/clear is audit-logged through `log_action`, and the
digits are never stored on disk, echoed by `/system/pairing-pin/status`, or
written to any log. An armed PIN lives in RAM only (10-minute TTL).

Join datagram (UDP 54321, three replies per salvo, 1.5 s apart):

```
PASADA_PINJOIN:<ver>:<claimer_ip>:<salt32hex>:<aesgcm_ct_hex>:<name_b64>
```

- The joiner encrypts `PASADA_PINASK` with AES-GCM (nonce = the salt bytes)
  under `SHA-256(pin + salt)` using its own random 16-byte salt — the PIN
  itself never crosses the wire.
- The holder arms the PIN via `/system/pairing-pin/arm`; a listener that
  sees a `PASADA_PINJOIN` while a PIN is armed answers with
  `PASADA_PINREPLY:<aesgcm_ct_hex>`, which re-encrypts the CLUSTER SECRET
  under `SHA-256(armed_pin + salt)` so only a machine holding the matching
  PIN can open it (`sync_engine.respond_to_pin_join`).
- Refusals — no PIN armed, expired pin, malformed salt/envelope, or the
  envelope failing to open (a wrong guess) — release nothing and are
  consumed silently apart from the audit line: a wrong envelope records an
  attempt against the joiner's IP; six failures inside a 60 s window lock
  that IP out until attempts age off (`_pin_attempt_dead_locked`). One
  successful join resets the ledger for that joiner.
- The joiner adopts the key inside a 90-second window from the FIRST
  reply (`_PENDING_PIN_WINDOW_SECONDS`) so captured replays from earlier
  sessions never land, wakes one sync cycle immediately, and re-audits the
  adoption with the holder's fingerprint.

Endpoint surface (all `require_admin`, same as rotate/import):
`GET /system/pairing-pin/status` (never echoes digits),
`POST /system/pairing-pin/arm` (returns the digits exactly once),
`POST /system/pairing-pin/clear`, `POST /system/pairing-pin/join`
(optional `host_ip`, validated as an IPv4 literal before any send).

Residual risk, stated: anyone who records the join and reply datagrams can
brute-force the 10⁶ PIN space offline. PIN pairing is a rescue path for
trusted office LANs; the challenge/signature handshake stays the primary
pairing mechanism.

## Engine resilience

- Every datagram loop (`broadcast`, `listen`, sync tick) is exception-guarded
  per iteration: an unexpected failure logs `[PASADA-SYNC]` and continues on
  the next tick instead of silently killing the thread forever.
- The broadcast loop re-reads the local LAN address every pass. A machine
  whose DHCP lease changes after boot advertises its new address in the next
  (≤10 s) broadcast instead of being stranded on a stale signed payload and
  eventually dropped by its peers.
- The UDP listener records whether its port is actually bound; when the bind
  fails (something else holds the port), it logs the failure with
  remediation hints, retries every 5 s, and exposes the state through the
  sync diagnostics — so a port conflict is a visible fault, not a mystery.
- Age/timestamp refusals reject with an explicit
  `[PASADA-SYNC] rejected: ...` reason (age beyond the tolerance window,
  clock skew, unknown origin) rather than a silent drop.

## Versioning rule

Any change to the discovery body layout bumps `DISCOVERY_PROTOCOL_VERSION`.
Old machines simply never see new machines until both sides are updated —
no partial parses, no corrupted merges.
