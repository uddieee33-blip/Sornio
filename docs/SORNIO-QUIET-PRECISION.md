# Sornio Quiet Precision — R27 desktop design system

Quiet Precision is the R27 desktop working style. It keeps R26's Overview-first
architecture and native authority, then gives every work area one calm,
high-closure visual language. It is not a new data model, accounting engine,
permission system or offline protocol.

## Principles

1. **The next action is obvious.** Overview has one primary sale action and a
   short list of task routes. Decorative charts never displace operational work.
2. **Facts before decoration.** Overview figures come from `list_local_products`
   and `read_finance_overview`. React only formats native integer-paise strings.
3. **One work area at a time.** Rail navigation selects a visible panel; hidden
   panels are not scrolled into view. Stable `nav-{id}` and `area-{id}` IDs also
   support installed Windows accessibility automation.
4. **Quiet structure.** Warm paper, botanical ink, jade and hairline borders do
   the work. Elevation is restrained; there are no branded glows or ambient
   animated gradients in daily screens.
5. **Legibility is a release gate.** Body, secondary and muted text clear WCAG AA
   on every semantic surface. Focus clears 3:1. Indic scripts receive relaxed
   leading and no Latin micro-letter-spacing.

## Token source

`apps/desktop/src/theme.css` is the single token source. Components consume
semantic tokens, never raw palette values. `quiet-precision.css` composes those
tokens across existing panels; `workspace.css` owns the Overview and shell
layout.

| Category | Tokens / contract |
| --- | --- |
| Surfaces | `--canvas`, `--surface`, `--surface-raised`, `--surface-subtle`, `--surface-sunken`, `--surface-inverse` |
| Text | `--text-primary`, `--text-secondary`, `--text-muted`, `--text-on-accent`, `--text-on-inverse` |
| Structure | `--border`, `--border-strong` |
| Accent | `--accent`, `--accent-text`, `--accent-soft`, `--accent-soft-text`, `--accent-border`, `--accent-hover`, `--accent-quiet` |
| Status | Success, warning, error and info each have background, text and border tokens |
| Typography | Inter with Segoe/system fallbacks; bundled Sornio Gurmukhi, Bengali and Devanagari remain first for their scripts |
| Type scale | `--text-3xs` through `--text-3xl`; tight, snug and normal leading; medium/semibold/bold weights |
| Spacing | 4 px grid: `--space-1` through `--space-8` |
| Geometry | 9 px controls, 14 px cards, 20 px panels, pill status; `--control-height: 42px`, compact 36 px, row 44 px |
| Elevation | `--shadow-1` separation, `--shadow-2` overlay, `--shadow-3` rare modal depth |
| Focus | 3 px `--focus-ring`, 3 px offset; visible for keyboard users |
| Motion | 100/180/280 ms with one easing curve; all motion collapses under reduced motion |
| Density | Default and compact control heights are tokens. Data tables keep 44 px-class row rhythm without oversized cards. |

### Palette

**Light:** warm paper `#f3f1ea`, surface `#fffdf8`, ink `#17251f`, jade
`#17634f`, soft jade `#e2efe8`.

**Dark:** canvas `#111814`, surface `#1b241f`, raised `#222d27`, text `#edf1e8`,
jade `#8bcdaa`, on-accent `#10251b`.

The explicit Dark block and system-dark block are byte-equivalent token sets.
Native Light/Dark/System persistence remains in the existing appearance sidecar;
R27 does not move that preference into browser storage.

## Component language

- **Overview:** business context and one sale action; four live metric cards for
  finance-authorized roles; task cards route to real panels.
- **Billing:** staged search → cart → customer/totals → payment → review →
  saved receipt. Totals remain native-authoritative.
- **Stock:** delivery review and item entry are separate, plainly labelled
  groups. Pending native receipts remain visible until acknowledged.
- **Customers:** account list, statement and credit entry keep their native
  revision and permission rules.
- **Suppliers/Purchasing:** order, receipt, invoice, payment and return remain
  distinct native operations.
- **Finance:** report tabs, source periods, status and reconciliation stay
  explicit. Overview links into the same reports rather than duplicating logic.
- **Settings:** business-language categories and progressive disclosure remain;
  language and appearance use native persistence.

Tables scroll inside their panel at narrow widths. Forms keep associated labels,
readable 13 px inputs, preserved values after failure and in-flight-only submit
disabling. A keyboard skip link reaches the workspace main region.

## Overview data contract

`WorkspaceOverview` receives:

- `productCount` and `outOfStockCount` from `list_local_products`;
- `FinanceOverview` from `read_finance_overview` for the current Asia/Kolkata
  business date;
- `financeState: loading | ready | error`.

Displayed money uses `formatPaiseDisplay` and BigInt internally. No paise value
is divided, multiplied, parsed through `Number`, estimated or synthesized in the
renderer. `actual`, `estimated` and `incomplete` report states remain visible.
When the report read fails, both finance cards say **Unavailable** and link to
the source Finance workspace.

## Language and script

- English and Assamese remain full selectable desktop catalogues.
- New R27 copy is present in English, Assamese and the existing Punjabi partial
  catalogue. Punjabi remains honestly `in-progress` and unselectable as a full
  UI until the remaining catalogue and native linguistic review are complete.
- Gurmukhi, Bengali and Devanagari fonts remain bundled offline. The i18n
  verifier checks codepoint coverage and Assamese Bengali-digit pinning.
- Editable numeric seeds remain Latin ASCII for the native fixed-decimal parser.

## Verification

- `npm run verify:appearance` — 76 semantic contrast checks.
- `npm run verify:quiet-precision` — token, navigation, data-source and state
  contracts.
- `npm run verify:desktop-i18n` — catalogue parity, placeholders, fonts and digit
  behavior.
- `npm run typecheck`, `npm run typecheck:native`, `npm run lint`, `npm run build`.
- `apps/desktop/check-ui.cjs` — mocked-IPC browser behavior, including Overview
  values and finance-read failure recovery.
- `apps/desktop/capture-previews.mjs` — genuine browser renders with synthetic
  IPC. These are design evidence only.

Native installed acceptance, SQLCipher/Rust debug+release, installer, upgrade
and recovery qualification are tracked separately in the R27 delivery report.
