# Changelog

Every release gets a section here. Copy the section into the GitHub Release
notes. Use the three headings so the office can see what is new, what changed,
and what was fixed.

When you release a version, rename `Unreleased` to that version, for example
`## v0.82.23`, and leave a new empty `## Unreleased` section on top.

## Unreleased

### Pending

- Run the Windows acceptance script in `docs/WINDOWS_UAT.md` on office
  hardware.
- Check a signed Windows install, an in-app update replacement, and Word PDF
  export on a real Windows PC.
- Run the browser tests against the next build.

## v0.82.23

### New

- The dashboard pie chart shows the percent on each slice, the total in the
  center, and the count and percent for each group in the legend.
- Each template card in the Admin Console shows the placeholders the file must
  keep.
- Release notes for every release, stored in `CHANGELOG.md` and copied to the
  GitHub Release.

### Changed

- The Admin Console template upload now takes effect on the next print and
  download for both the certificate and the TODA summary.
- Headers and footers in uploaded templates now receive the record values.
- The release process is manual. GitHub Actions workflows were removed.
- The dashboard and TODA summary previews refresh right after a sync pull.

### Fixed

- An uploaded certificate or TODA summary template was ignored because the
  document generator always loaded the copy bundled in the app.
- A failed PDF conversion could return an old PDF from an earlier run.
- Deleted, restored, renamed, or synced records could show stale dashboard and
  summary preview numbers until the short cache expired.

## v0.82.22

### Changed

- Last release built by the old automated workflow, from commit `af08b71`. It
  does not include the fixes and changes listed under `v0.82.23`.

## v0.82.21

### New

- Inactive page header uses the same 2x2 block as the TODA line page, with the
  search box in the list card header.
- Export Excel on the Inactive page follows Sort, TODA Route, Status, and the
  search term.

### Changed

- The Inactive table fits all six columns at the 1024x640 minimum window.
- The API address can be set with `NEXT_PUBLIC_PASADA_API_URL` (loopback http
  only). The default stays `http://127.0.0.1:43888`.
- Documentation updated for the Inactive page, API override, and test steps.

### Fixed

- Inactive page header gaps and tooltip clipping at smaller window sizes.
- View dialog showed a blank date for a vacant slot instead of "Vacant slot".
- Narrow exception handlers in `backend/doc_generator.py` for the crash log and
  PDF cleanup.
