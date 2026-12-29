# Testing PASADA on Linux (Zorin OS)

*Note: the GitHub Actions release workflow was restored on December 20, 2026.
A push to `main` runs the tests, bumps the version, takes the release notes from
`CHANGELOG.md`, and publishes the release. See `RELEASE.md`.*

Two programs run at the same time: the **engine** (the hidden backend) and the
**screens** (what you see and click). Open two terminal windows.

## 1. Start the engine (Terminal 1)

```bash
cd pasada/backend
source venv/bin/activate
python main.py
```

Leave this window open. The engine listens on port 43888. If it starts fine,
you will see boot messages and no red errors.

To run a scratch instance that cannot touch the office database:

```bash
XDG_DATA_HOME=/tmp/pasada-dev PASADA_API_HOST=127.0.0.1 python main.py
```

The scratch instance auto-migrates its own database on first boot and its
first account closes signup on that instance only.

## 2. Start the screens (Terminal 2)

Zorin's built-in Node is too old, so point the terminal at Node 20 first:

```bash
export PATH="$HOME/.nvm/versions/node/v20.20.2/bin:$PATH"
cd pasada/frontend
npm run dev
```

If npm packages are not installed yet on this machine, run `npm install` once
before `npm run dev`.

## 3. Open and log in

Open **http://localhost:3000** in the browser (Firefox is fine).

- Log in with your usual username and password.
- The screen waits up to ~60 seconds the first time while the engine loads the
  records. After that, everything is fast.

## 4. Try the login protection

1. Log out.
2. Type the right username but a WRONG password, 5 times.
   - Tries 1–4: the message says how many tries are left.
   - Try 5: the message says the account is locked for 15 minutes.
3. While locked, try the CORRECT password — it must still be refused.
4. Check the Logs page: a lock entry (`LOGIN_LOCKED`) is recorded.
5. To unlock immediately for testing, run the unlock command below (the
   lock now lives in the `login_lockouts` table so it also survives a
   restart — restarting the backend no longer clears it):

   sqlite3 "$HOME/.local/share/PASADA/pasada_production.db" \
     "DELETE FROM login_lockouts;"

   (Adjust the path to your `XDG_DATA_HOME` when testing with a scratch
   data directory.)

## 5. Quick pass over the rest

- **Dashboard** — cards fill in; the "Route Fullness Check" panel shows plain
  words like "GREEN: Not full yet — can accept new operators".
- **Records page** — add an operator, edit a name only (dates must not move),
  change a motor number (dates stay put — the auto-date toggle is OFF by
  default; only clerks who deliberately turn it ON in Settings get automatic
  dates).
- **Settings** — backups download; "Fix Records Now" runs and finishes.
- **Switch dark/light** from the top bar — colors should stay readable.

## 6. The automated test battery

The full battery is the first check after any change. All three commands
must pass before code is considered done. Test counts were verified on
December 8, 2026; the current values and the executed results are listed in
`CURRENT_STATE.md` and `docs/TESTING_AUDIT.md`.

```bash
# Backend: 267 collected tests across 25 files (endpoints, PIN pairing, sync
# security, business logic, uploads, performance incl. 50k scale, backup
# restore, protocol version, migration, restore flow). The two performance
# tests are timing budgets: on a loaded machine they can miss (measured 0.454s
# vs the 0.300s write budget on December 8, 2026; the 50k read test passed that
# day). Run them alone before treating a miss as a regression.
cd pasada/backend
source venv/bin/activate
pytest                        # full suite
pytest --cov                  # with statement coverage report

# Frontend: 57 vitest tests in 13 files (restore UI, pairing panel, PIN settings, API client,
# session diagnostics, backup snooze, dashboard, ...)
export PATH="$HOME/.nvm/versions/node/v20.20.2/bin:$PATH"
cd ../frontend
npx vitest run

# TypeScript: must produce no output
npx tsc --noEmit
```

The main backend test files and what they pin. The suite has 25 files, 261 test functions and
267 collected items; the table shows the ones that cover the risky paths. SBN below means the
Sangguniang Bayan Number, the franchise number assigned to one tricycle slot:

| File | Pins |
|------|------|
| `test_api_endpoints.py` | CRUD, renewals, change-motor (incl. auto-date OFF keeps the old date), deletes, exports auth |
| `test_sync_security.py` | HMAC refusals: replayed, stale, unsigned, wrong-secret, tampered-name pulls |
| `test_business_logic.py` | DD-MM-YYYY parsing, dedup, address expansion |
| `test_upload_validation.py` | Excel/CSV without NAME+SBN headers fail loudly with a reason |
| `test_performance.py` | stats speed, write throughput, 50k-record scale ceilings |
| `test_backup_restore.py` | backup ZIP restores, quick_check ok, row counts match; encrypted `.psdb` archives decrypt with a stored password and refuse a wrong one; key-file damage refuses a plaintext nightly run; 30-day retention sweep |
| `test_protocol_version.py` | discovery payload version gate (v2 drops unknown/legacy formats) |
| `test_migration.py` | legacy schema auto-upgrade on boot |

## 7. Manual regression checklist (release candidates)

Run this against a scratch instance before tagging a release:

1. Add operator → appears with auto-SBN, uppercase name.
2. Edit name only → plain `EDIT_RECORD`, dates untouched.
3. Genuine SBN edit → `RENEWAL`, date set to today.
4. Motor swap with toggle OFF → `CHANGE_MOTOR`, old date kept.
5. Delete → undo banner → restore works.
6. Export Excel, export ZIP backup, download DB backup → files open.
7. Batch print single record → merged PDF banner, Print Now works.
8. Connections tab shows the peer by name on a two-machine setup.
9. Check for Updates → "Up to date" against the current release.

## 7b. If the Tauri window is black (desktop build only)

**Root cause found (Oct 2026):** on this office machine (Intel HD 2000 /
Sandy Bridge i915, X11, Zorin OS 24.04 base) the desktop window comes up
solid dark and never renders any UI because **WebKitGTK 2.52 never paints
on this hardware** — the web process commits the document but the UI never
receives a single frame, in MiniBrowser just as in the app. It is not a
PASADA bug and none of the old env workarounds work on 2.52
(WEBKIT_DISABLE_COMPOSITING_MODE, WEBKIT_DISABLE_DMABUF_RENDERER,
LIBGL_ALWAYS_SOFTWARE, GALLIUM_DRIVER=llvmpipe, sandbox off, NO_AT_BRIDGE,
JSC_useJIT=0 — all verified ineffective; MESA_LOADER_DRIVER_OVERRIDE=crocus
and Xvfb too).

The fix on the machine: **downgrade to WebKitGTK 2.44.0** (Ubuntu archive
keeps it) and hold the packages so updates cannot re-break them:

```bash
sudo apt install libwebkit2gtk-4.1-0=2.44.0-2 libjavascriptcoregtk-4.1-0=2.44.0-2
sudo apt-mark hold libwebkit2gtk-4.1-0 libjavascriptcoregtk-4.1-0
```

With 2.44.0 the same window renders the login page normally (measured:
~62% of the window paints a test pattern, 3257 distinct colors and visible
text in the real app; see docs/BLACK_WINDOW_FIXED_PROOF.png).
All the old env vars below are **only** other-machine fallbacks, not a
replacement for the pin:

```bash
WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev
```

If the window goes black again after an update/ reinstall, check
`apt policy libwebkit2gtk-4.1-0` first — a version above 2.44.0 is the
prime suspect. If a newer WebKitGTK ever ships a proper fix, unhold with
`sudo apt-mark unhold` and test `WebView` rendering on this exact machine
before upgrading.

The supported way to exercise PASADA on Linux is the **browser flow in
section 1**, not the Tauri window. Use the Tauri window only when you are
specifically testing the desktop shell (updater, sidecar lifecycle,
right-click menu).

The backend no longer prints a line per HTTP request (access logging is off
by default), so a quiet terminal while you use the app is normal. To bring
the per-request log back for wire-level debugging, run with:

```bash
PASADA_HTTP_ACCESS_LOG=1 XDG_DATA_HOME=/tmp/pasada-dev python main.py
```

## 7c. One file to open and close (no install)

The Linux build is an **AppImage**: a single file you double-click. Nothing is
installed, no password is asked, and deleting the file removes the app.

```bash
cd pasada/frontend
export PATH="$HOME/.nvm/versions/node/v20.20.2/bin:$PATH"
npm run build:linux        # finish with: Built: .../PASADA_<version>_amd64.AppImage
chmod +x src-tauri/target/release/bundle/appimage/PASADA_*_amd64.AppImage
./src-tauri/target/release/bundle/appimage/PASADA_*_amd64.AppImage
```

That is `scripts/build-linux-appimage.sh`. It rebuilds the PyInstaller sidecar
and copies it into Tauri resources before the frontend and Rust build, so the
packaged engine always comes from this source tree. It also finishes the packaging
by hand because Tauri's own AppImage step fails on this machine in three
places. linuxdeploy needs FUSE (the script sets
`APPIMAGE_EXTRACT_AND_RUN=1`). linuxdeploy then walks the bundled Python
sidecar and aborts at `_internal/libgfortran-040039e1.so.5.0.0`, whose
`libquadmath-96973f99.so.0.0.0` dependency the scipy wheel does not ship, so
Tauri reports `failed to bundle project: failed to run linuxdeploy` before it
writes any updater artifact. Finally the desktop file asks for `Icon=app`
while the staging folder ships `PASADA.png` (the script copies it to
`app.png`). The script also stops, without packaging, when the Tauri step
failed before it produced a fresh app, so a staging folder left by an earlier
run can never ship old code. `npm run build:linux:deb` still makes the
installable `.deb` when you actually want an installed copy.

Because the linuxdeploy failure lands before the updater bundle exists,
`npm run build:linux` on this machine leaves only the bare AppImage. A release
needs `PASADA_<ver>_amd64.AppImage.tar.gz` plus its `.sig`, and those two files
are made from the finished AppImage with the same operations Tauri's bundler
performs: tar the AppImage, then sign the tarball. The exact commands are in
`RELEASE.md` step 3. CI relies on the bundler doing this itself, so check the
`release-linux` job log: the same error there means no updater artifact was
uploaded.

If the AppImage asks for FUSE on another computer, run it with
`./PASADA_*.AppImage --appimage-extract-and-run` once; nothing is installed
either way.

The app also turns off WebKitGTK's DMA-BUF renderer on Linux unless you set
`WEBKIT_DISABLE_DMABUF_RENDERER` yourself, so a computer with the newer
WebKitGTK 2.52 draws the window instead of showing black.

## 7d. Every window size

PASADA is a desktop app: `src-tauri/tauri.conf.json` opens the window at
1280×720, maximized, and refuses to shrink it below 1024×640. There is no
phone layout and no mobile drawer, on any monitor.

`e2e/responsive.spec.ts` loads the dashboard, global search, a TODA line,
settings and activity history at the smallest allowed window (1024 px), the
default window (1280 px), 1366, 1920 and 2560 px wide, and fails if any of
them scrolls sideways or puts content outside the window. It also pins the
two export buttons inside their card at every size, and proves the sidebar
still navigates at 1024 px, the tightest the window can get.

`e2e/inactive.spec.ts` drives the Inactive page: the three filters, the
address-bar round trip after a reload, the `/` search shortcut, and Export
Excel switching itself off when the search matches no row. Both flows passed
on December 11, 2026 in the full chromium run, together with the other 13.

The harness binds the real API on `127.0.0.1:43888` and serves `out/` on
`127.0.0.1:3000`. Close the installed PASADA app before a run. If the app is
open, the port is taken and the flows talk to the office backend instead of the
scratch one.

A build can point the frontend at another local port for a manual check:
`NEXT_PUBLIC_PASADA_API_URL=http://127.0.0.1:43889 npm run build`. Only a
loopback `http` address is accepted. Any other value falls back to
`127.0.0.1:43888`, so a stale setting cannot ship a broken address. The E2E
harness still uses 43888.

```bash
cd pasada/frontend
npx playwright test --project=chromium   # 15 tests: 4 packaged smoke + 5 core flows + 4 window + 2 Inactive
```

## 7e. Peer-to-peer sync without internet

The office LAN does not need an internet connection: discovery, pairing and
the signed pulls all run on UDP 54321 and TCP 43888 between the computers.
Two isolated Linux network namespaces joined by a veth pair (which have no
route off the machine at all) are enough to verify that end to end:

```bash
# two real engines, no internet: each node only sees the other
unshare -rmn --fork bash -s <<'EOF'
mount -t tmpfs tmpfs /run && mkdir -p /run/netns
ip netns add n1 && ip netns add n2
ip link add v1 type veth peer name v2
ip link set v1 netns n1 && ip link set v2 netns n2
ip netns exec n1 ip addr add 10.9.1.1/24 dev v1 && ip netns exec n1 ip link set v1 up
ip netns exec n1 ip link set lo up && ip netns exec n1 ip route add default dev v1
ip netns exec n2 ip addr add 10.9.1.2/24 dev v2 && ip netns exec n2 ip link set v2 up
ip netns exec n2 ip link set lo up && ip netns exec n2 ip route add default dev v2
EOF
```

Measured on December 4, 2026: the two engines discovered each other, shared
the cluster key automatically, and each held the other's record after three
10-second cycles (~15 s). The same run with one node advertising a wrong
network-card address (`PASADA_SYNC_LOCAL_IP=10.9.9.9`, as a laptop with a
VPN or Docker adapter does) failed in both directions before the fix in
0.82.14: peers registered the address the packet really came from, and the
pull endpoint accepted the address it was addressed on, after which the same
run synced in two cycles. An ordinary Wi-Fi router can still block
device-to-device traffic (guest network, "client isolation"); that is a
router setting, not an app failure, and Test computers now names the
timeouts it causes.

## 7f. The packaged build itself

Everything above runs the source tree. To prove the two assembled pieces — the
PyInstaller sidecar and the AppImage around it — rebuild both and smoke the
built stack:

```bash
cd pasada/backend
venv/bin/pyinstaller --clean --noconfirm pasada-backend.spec
rm -rf ../frontend/src-tauri/backend && mkdir -p ../frontend/src-tauri/backend
cp -r dist/pasada-backend/. ../frontend/src-tauri/backend/

cd ../frontend
bash scripts/build-linux-appimage.sh   # ends with: Built: .../PASADA_<version>_amd64.AppImage
```

The sidecar copy must come before the AppImage build: `tauri.conf.json` ships
`src-tauri/backend/` as a bundle resource, so building first would pack the
previous engine.

`e2e/packaged-smoke.spec.ts` covers the four surfaces that only exist once the
app is assembled: Settings writing the shared record preferences, a TODA line
listing its records, the Dashboard summary preview, and the update card. Give it the
bundled binary and it talks to that executable instead of `uvicorn`, so a
missing hidden import or bundled template fails here:

```bash
PASADA_E2E_BACKEND_BIN="$PWD/src-tauri/backend/pasada-backend" \
  npx playwright test --project=chromium e2e/packaged-smoke.spec.ts
```

Run against 0.82.16 on December 7, 2026: 4 passed against the freshly rebuilt
sidecar (`sha256
e92f0989cca151a8de925e7eaae7efc58d280fe30ccacae833be329b6e10373a`). The
full chromium project also passed 13 of 13 on that day (packaged smoke, the five
core flows including the backup-banner dismissal, and the responsive window
checks). On December 11, 2026 the full chromium project passed 15 of 15. The `webkit` project needs `npx playwright install webkit` first. On this host
the installed WebKit browser closes before it opens a page, so the WebKit run
is left to the GitHub runner (see `docs/TESTING_AUDIT.md` section 1D).

The AppImage window itself can only be checked by eye or by a virtual display.
A headless boot, useful when no one is at the computer, looks like this:

```bash
Xvfb :98 -screen 0 1440x900x24 &
DISPLAY=:98 APPIMAGE_EXTRACT_AND_RUN=1 PASADA_DATA_DIR=/tmp/pasada-img-smoke \
  ./src-tauri/target/release/bundle/appimage/PASADA_*_amd64.AppImage &
curl http://127.0.0.1:43888/health      # {"status":"online"}
xwininfo -root -tree -display :98       # a 1280x720 "PASADA" window
```

The shell log should name the sidecar it launched
(`launching onedir backend at .../usr/lib/PASADA/backend/pasada-backend`)
followed by `port reachable; emitting ready`. Repeated on December 8, 2026 with
the rebuilt AppImage (106,600,952 bytes, `sha256
2f45e433e262d673fde8c5c935c4dc6cadb879dda8e35d507e8732e2dae1b5f2`): `/health`
answered `{"status":"online"}` on loopback, `xwininfo` listed a 1280x720 `PASADA` window,
a GET of `/health` carried `X-Content-Type-Options`, `X-Frame-Options`,
`Referrer-Policy`, `Content-Security-Policy` and `Cache-Control: no-store`,
`/docs` returned 404. The same app reached through the machine's LAN address
returned 403 for `/health`, `/users`, and `/token`, while a correctly signed
`/api/sync/pull` returned 200 with only `ciphertext`, `format`, and `nonce`.
A frame was captured with
`ffmpeg -f x11grab -video_size 1440x900 -i :98 -frames:v 1 shot.png` showed
the login screen instead of a black window. `scrot` and ImageMagick are not
installed on this machine, ffmpeg is. The `pasada-backend` inside the AppImage
hashes to the same file PyInstaller just produced, which is how you know the
packaged engine is the new one. Nothing there clicks buttons, so Settings, a
TODA line, the Dashboard summary preview and the update card inside the real Tauri window
stay a manual check; the smoke above proves the same code and the same engine
over the browser engines instead.

## 8. Stop everything

Ctrl+C in each terminal.

## Troubleshooting

- "Cannot connect to PASADA" on the login screen → the engine is not running.
  Check Terminal 1 for errors, make sure nothing else holds port 43888
  (`sudo ss -ltnp | grep 43888`).
- Port already in use → another PASADA engine is still open; close it or
  restart the computer.
- If the browser shows an old screen, hard-refresh (Ctrl+Shift+R).
- pytest fails on `test_global_stats_at_50k_scale` timing → the machine was
  under load; re-run alone (`pytest tests/test_performance.py -k 50k`). The
  15s threshold tolerates a busy laptop but not a regression.
- Test computers now reports `Cannot receive on <port>` or names a firewall →
  allow the sync ports on BOTH machines: Linux `sudo ufw allow 43888/tcp`
  and `sudo ufw allow 54321/udp`; Windows `netsh advfirewall firewall add
  rule name="PASADA sync" dir=in action=allow protocol=TCP localport=43888`
  plus the same rule for UDP 54321. The check first proves this machine can
  bind and receive on its own ports before probing any peer, so a refused
  local bind means the port is blocked or already taken — not that the peer
  is away.
- A machine's LAN address changed (new DHCP lease) → nothing to do; the
  broadcast loop re-reads the address every 10 s cycle and the next
  announcement carries the new IP.

## 9. Rebuilding the Linux sidecar from source

The packaged app runs the compiled engine in
`frontend/src-tauri/target/release/backend/` (a PyInstaller ONEDIR folder:
the `pasada-backend` launcher plus `_internal/`). Two gotchas cost a full
debug session once, so they are written down:

- The module behind `pip install pyinstaller` is **`PyInstaller`** (capital
  P). On Linux, `python -m pyinstaller` fails with "No module named
  pyinstaller" even when pip lists the package as installed — use the
  console script (`pyinstaller ...`) or `python -m PyInstaller`.
- `backend/venv/bin/activate` carries an absolute `VIRTUAL_ENV` from the
  machine the venv was first created on. If the project moved, activating
  still points pip/python at the OLD location's site-packages while the
  build compiles the source in the current directory. Verify with
  `pip -V` after activating, or rebuild the venv with `python -m venv venv
  --clear` when packages look stale.

`frontend/scripts/build-linux-appimage.sh` now rebuilds the ONEDIR sidecar and
copies it into `src-tauri/backend/` before Tauri runs, so a local AppImage cannot
silently contain the previous backend. Set `SKIP_BACKEND_REBUILD=1` only when you
have just done the same steps by hand.

The manual equivalent:

```bash
cd pasada/backend
source venv/bin/activate
venv/bin/python -m PyInstaller --clean --noconfirm pasada-backend.spec  # ONEDIR, the app's layout
rm -rf ../frontend/src-tauri/backend/*
cp -r dist/pasada-backend/. ../frontend/src-tauri/backend/ # bundle resources
# The release app runs from target/release/backend/: copy the same folder
# contents there too when testing the packaged app without a fresh build.
# Then: cd ../frontend && SKIP_BACKEND_REBUILD=1 bash scripts/build-linux-appimage.sh
```

After replacing the binary, restart the app and check `PASADA_CRASH_LOG.txt`
in the per-user data folder, not beside the executable: `platformdirs.user_data_dir("PASADA", "LGU")`
resolves to `~/.local/share/PASADA` on Linux and `%LOCALAPPDATA%\LGU\PASADA`
on Windows. Look for `All libraries loaded successfully!` there, because that
line is the crypto wheel loading. Without it signing and pairing refuse to
work and the Connections card will show "pairing security missing".
