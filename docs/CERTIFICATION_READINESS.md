# PASADA Certification Readiness

**Date:** December 29, 2026
**Version:** 0.82.31 published; the next push to `main` releases 0.82.32. Evidence
quoted below was collected on the 0.82.16 tree on December 8, 2026, unless a row
names a later date.
**Status:** not certified. This document records what is ready for an audit and
what still requires evidence from outside this Linux development machine.

---

## 1. What ISO/IEC 25010 is and is not

ISO/IEC 25010 defines a product quality model. It names characteristics such as
functional suitability, performance efficiency, compatibility, usability,
reliability, security, maintainability, and portability. It is not a pass or
fail certificate that a project can issue to itself.

A claim that PASADA is "ISO/IEC 25010 certified" is only truthful when an
accredited certification body has audited the product and the organization
against the applicable standard and issued a certificate. No such audit has
happened. The repository contains an internal mapping, not a certificate.

What can be said truthfully today:

- The internal quality mapping is complete and current.
- The Linux verification gate is green on this machine. Releases run through
  the GitHub Actions release workflow, which runs the same checks before it
  builds. Every release takes its notes from `CHANGELOG.md`.
- A local security penetration test passed all 52 checks after the findings
  were fixed.
- The Windows acceptance script is prepared but has not been executed.
- No independent penetration test, code audit, or certification audit exists.

---

## 2. Evidence available to an auditor

| Area | Evidence | Current state |
| :--- | :--- | :--- |
| Requirements and behavior | `AUDIT.md`, `CURRENT_STATE.md`, `docs/TESTING_AUDIT.md`, `docs/ISO25010_COMPLIANCE.md` | Available |
| Functional tests | Backend pytest suite, 268 collected tests | 268 passed on December 29, 2026 with the release limits |
| Frontend tests | Vitest, 57 tests in 13 files | 57 passed |
| Browser flows | Playwright chromium, 15 tests | 15 passed on December 28, 2026 |
| Security test | `docs/SECURITY_PENTEST.md`, `backend/tests/live_security_pentest.py` | 52 of 52 checks passed, including encrypted sync payload and loopback-only API |
| ML behavior | `docs/ML_MODEL_CARD.md`, `backend/tests/test_ml_engine.py` | 15 tests passed |
| Backup and restore | `docs/TESTING_AUDIT.md`, `backend/tests/test_backup_restore.py` | Covered by the backend suite |
| Migration | `backend/tests/test_migration.py` | Covered by the backend suite |
| Packaging | Tauri release build and AppImage boot | Linux 0.82.18 AppImage built on December 11, 2026 after a sidecar rebuild (`sha256 f88b4993...`); embedded `pasada-backend` hash matches `frontend/src-tauri/backend/` (`fbb8e14c...`) and the booted app answered `/health` with `{"status":"online"}` |
| Windows acceptance | `docs/WINDOWS_UAT.md` | Prepared, not executed |
| Version control | Four version fields agree at 0.82.31 | Checked by `npm run check:versions` |
| Static analysis | ESLint and TypeScript | Exit 0 with no suppressions |

The timing tests are a real observation, not a hidden pass:

- On the strict local budgets (300 ms write, 500 ms stats),
  `test_concurrent_write_throughput` measured 0.464 to 0.470 seconds per write on
  this desktop under load, and `test_global_stats_at_50k_scale` measured 20.25
  seconds cold once against a 15 second budget.
- On December 29, 2026 the full suite passed 268 of 268 with the release limits
  the CI job uses (1000 ms write, 2000 ms stats).

The assertions were not weakened. An auditor should see the strict-budget miss
as evidence that the deployment hardware must be benchmarked, not as a
functional failure of the registry.

---

## 3. Readiness by ISO/IEC 25010 characteristic

| Characteristic | Internal evidence | Remaining gap before an audit claim |
| :--- | :--- | :--- |
| Functional suitability | Backend and frontend suites, live click-through, migration tests | Windows acceptance run, independent traceability review |
| Performance efficiency | Timing tests, 50k scale test, cache design | Benchmarks on the actual office PCs, first-load measurement |
| Compatibility | Tauri packaging, WebView2 assumptions, Word COM design | Windows 10 and 11 execution, scaling checks, Word installed and missing |
| Usability | Keyboard and screen-reader design, 44px controls, plain-language errors | NVDA run and office staff walkthrough on Windows |
| Reliability | Backup, restore, WAL snapshot, daily integrity check, update rollback | Windows install, update replacement, kill and restart test |
| Security | Local pentest, role tests, signed sync, loopback auth, headers, token revocation | Independent penetration test, Windows ACL and SmartScreen evidence, Authenticode |
| Maintainability | Version lockstep, tests, audit documents, single security gate helpers | External code review, release process record |
| Portability | Per-user data path, offline operation, Windows installers | Clean install and uninstall on Windows |

---

## 4. Items that block a certification claim

1. **Windows acceptance has not run.** `docs/WINDOWS_UAT.md` has 41 P1 and 7 P2
   cases. None are signed off on Windows.
2. **No independent security assessment.** The internal test is thorough for
   its scope but was written by the same team.
3. **Installers are not Authenticode-signed.** SmartScreen will warn. An
   auditor will ask for a signed release chain. The exact certificate export
   and GitHub secret steps are in `RELEASE.md` (Windows Authenticode signing).
   The release job verifies the setup EXE and MSI signatures when the two
   `WINDOWS_CERTIFICATE_*` secrets are set. The secrets are still not set.
4. **No quality management system records.** Certification bodies expect
   controlled documents, review records, and corrective action logs, not only a
   repository.
5. **Performance budgets are not met on this host.** They must pass or be
   formally accepted with hardware evidence.
6. **CI status must be read after each release push.** Check the `verify` job
   and the published release assets before telling the office to update.
   A push will also trigger the next automatic release.
7. **No formal requirements baseline signed by the customer.** The office must
   accept the scope and the acceptance cases.

---

## 5. Path to a real certificate

1. Freeze the release candidate and record its artifact hash.
2. Execute `docs/WINDOWS_UAT.md` on the office hardware and attach evidence for
   every failed or ambiguous case.
3. Run the performance tests on the office reference PC and record the result.
4. Obtain an independent penetration test and remediate or formally accept its
   findings.
5. Sign the installers and publish the signature chain.
6. Put the documents, test records, and acceptance sign-off under version
   control as a release dossier.
7. Engage an accredited certification body for the applicable standard and
   scope. The body decides whether a certificate is issued.

Until steps 1 to 7 are complete, the truthful status is:

> PASADA 0.82.31 is an internally hardened release with a completed local
> security verification. It is not certified, and no Windows deployment pass
> is claimed.
