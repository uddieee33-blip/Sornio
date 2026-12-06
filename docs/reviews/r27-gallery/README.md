# Sornio R26 → R27 Quiet Precision gallery

Open `index.html` to compare 24 matched R26/R27 screenshot pairs and R27's
finance loading/read-failure states.

## Evidence boundary

These are genuine headless-Chromium screenshots of the running React desktop
UI at 1365 × 1000, plus 1024 × 768 Overview/checkout checks. Both revisions use
the same capture driver, seeded dataset and synthetic in-memory Tauri IPC
bridge. They are **design evidence only**:

- no claim about native Rust/SQLCipher storage;
- no claim about installed Windows accessibility or automation;
- no claim about installer, upgrade, offline install or encrypted recovery;
- no claim about native financial correctness.

Installed evidence is published separately by the R27 Windows workflow and
summarized in `../../R27-DELIVERY.md`.

## Recreate

With the desktop Vite server running on port 1420 and the repository's Node 24
toolchain:

```sh
node apps/desktop/capture-previews.mjs \
  http://127.0.0.1:1420 "" docs/reviews/r27-gallery/r27 r27-
```

The R26 baseline is commit
`639f921235c3c12e8fd6e11cc3cadb1f6f42d23b`. Its captures use the same driver
against a detached baseline worktree. The final R27 set was recaptured after
the skip-link and Overview report-status changes.

## Review notes

- Overview remains the unlock landing page and uses native catalog/finance
  reads only for owner/manager roles.
- Finance loading and failure preserve independent catalog/stock facts and
  provide a source-report route.
- Light and dark captures share the same semantic token set.
- The smaller viewport retains the full work-area rail and four-column metric
  layout; panel-level forms and tables remain scrollable inside their areas.
- `USABILITY.md` records the ten founder-task implementation checks and their
  remaining native qualification.
