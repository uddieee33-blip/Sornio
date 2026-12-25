# R26 desktop browser review captures

Captured from the running `apps/desktop` Vite application at 1365×1000 in headless Chromium. The gallery is `index.html`; each screenshot is also available as a standalone PNG.

## Backend disclosure

These are actual browser screenshots of the app, but the browser acceptance harness (`apps/desktop/check-ui.cjs`) injects a synthetic in-memory Tauri IPC fixture. All account, catalog, checkout, customer, and report values are test data. This is **not** evidence of the native Rust/SQLCipher store, Windows packaging, or production financial authority. The application itself also displays “Use test data only.”

## Areas

“Billing” maps to Counter; “Products” maps to Stock & reorder; “Customers” maps to the customer/udhaar work area; “Reports” maps to Finance overview.

Each area has both theme captures:

- Overview — `overview-light.png`, `overview-dark.png`
- Billing / Counter — `billing-counter-light.png`, `billing-counter-dark.png`
- Products / Stock & reorder — `products-light.png`, `products-dark.png`
- Customers / Udhaar khata — `customers-light.png`, `customers-dark.png`
- Reports / Finance overview — `reports-light.png`, `reports-dark.png`
- Settings — `settings-light.png`, `settings-dark.png`

The access-screen light/dark test captures (`access-light.png`, `access-dark.png`) are also included.
