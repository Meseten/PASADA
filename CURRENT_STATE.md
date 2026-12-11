# Current state (December 11, 2026)

The numbers below come from the tree at this commit. Commands are named so the
values can be re-measured.

| Item | Value | How measured |
|---|---|---|
| Application version | 0.82.18 until the release workflow bumps the patch | `frontend/package.json` |
| Backend tests | 256 collected, 247 test functions, 24 files | `venv/bin/python -m pytest --collect-only -q` |
| Frontend tests | 53, in 12 files | `npx vitest run` |
| Browser tests | 15 tests in chromium from 14 spec cases in 4 files (4 packaged smoke, 5 core flows, 4 window sizes, 2 Inactive page); all passed on December 11, 2026 | `npx playwright test --project=chromium` |
| Frontend typecheck | clean | `npx tsc --noEmit` |
| Lint | clean | `npx eslint src` |
| Manual | 43 pages, 15 figures, 17 tables | `pdfinfo PASADA_Software_Manual_Guide.pdf` |
| Export status values | `ALL`, `ACTIVE`, `FLAGGED`, `REVOKED`, `VACANT`, `INACTIVE` | `backend/main.py`, `EXPORT_STATUS_VALUES` |

## Where things live

- **Deleted records** wait in Admin Console > Administrative > Deleted records.
  Restore one row, or Restore all with a typed reason. The Inactive page holds
  only archived operators.
- **Inactive page filters**: Sort, TODA Route, Status. Export Excel follows all
  three plus the search term. Status badges on a TODA page come from the
  server's `status` field, so the page and the export use one rule.
- **Desktop only**: the window minimum is 1024x640. There is no phone layout
  and no phone-width test.
- **Backups and test evidence**: `AUDIT.md` (sections 0.1 and later),
  `docs/TESTING_ON_LINUX.md`, `docs/TESTING_AUDIT.md`, and
  `docs/ISO25010_COMPLIANCE.md`.

## Not measured here

- A full pass on a real Windows office PC. `docs/WINDOWS_UAT.md` lists the
  steps and the sign-off block.
- The packaged desktop build and its Playwright smoke run. Those need the
  built AppImage and a seeded backend.
