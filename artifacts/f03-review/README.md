# F03 synthetic review evidence

These files are a bounded synthetic `local_f03` review, not production evidence.
The fixture uses invented customers and amounts; no real payment or customer data
was used.

## Files

- `browser-after.json`: six Chromium scenarios against the fixed local app. The
  run exited 0 with empty page-error and HTTP-error arrays. It covers customer
  double-submit/refresh, blank first-product selection, invoice phone/name
  association, customer history, scan double-submit, and partial/final/failed
  collection followed by refresh.
- `store-edge.json`: direct store command results for blank product rows,
  phone-only invoice input, anonymous walk-ins, offline digital commands, and a
  sub-paise payment. The probe exited 0.
- `sync-role.json`: mocked-fetch payload inspection for Owner, cashier, and
  Auditor roles. It is not a real sync or server authorization test.
- `verification-summary.json`: final repository verification counts and the
  remaining qualification gates.

## Commands used

The repository checks ran with Node `24.24.0`:

```sh
npm run verify
npm run lint
npm run build
npm run verify:i18n
npm run verify:reliability
npm run verify:accounting
```

The synthetic browser probe used Playwright/Chromium against a local Next.js
server with an invented session secret. The direct-store and sync probes were
local Node harnesses. Full logs and screenshots remain in the sandbox `/tmp`
artifacts; only the small JSON evidence is retained here.

## Evidence boundary

A passing synthetic probe is not production, encrypted-vault, real-device,
staging, native, assistive-technology, human-visual, or linguistic qualification.
Hosted cashier writes were not supported by the inspected route/bound SQL; no
migration or hosted cashier qualification was performed. Rust tests were not
run because `cargo`/`rustc` are unavailable. **Production remains NO-GO.**
