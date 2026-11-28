# Cashier-safe hydration + CI integration

**Repository** uddieee33-blip/Sornio
**Session branch** `arena/7a055bf0-sornio` (from `main` @ `1cc5c79`, the session's fixed branch)
**Final code SHA** `5a9fd64` (report commit excluded)
**PostgreSQL** 16.2, real server (`pgserver` 0.1.4, `initdb` + `pg_ctl`, port 55432), real non-superuser roles
**PR #203** untouched — still draft, still open, head still `a3c8b18`
**PR #204** opened from this branch by explicit user decision, to obtain the CI evidence no other route could trigger

Commits added by this milestone (on top of `c991eee`):

| SHA | Subject |
|---|---|
| `bbc527c` | cashier-safe role-aware hydration |
| `5a9fd64` | native-HTTPS cashier assertion re-expressed as the PII invariant (found by CI) |

---

## 0. Stage 0 — verified, with one recorded adaptation

Live state fetched before anything was touched. Report matched reality:
PR #203 head `a3c8b18` on `arena/475a4866-sornio`, reported latest `c991eee`
on `arena/478acd69-sornio`, and `a3c8b18` is an ancestor of `c991eee`
(`37f9fe6`, `c477ef8`, `5af4976`, `c991eee` on top, nothing in reverse).

One adaptation was forced by the environment and is recorded, not hidden:
this session is confined to its own branch, which began at `main`
(`1cc5c79`). `1cc5c79` is an ancestor of `c991eee`, so the milestone work
was brought in with `git merge --ff-only c991eee` — no rewrite, no rebase,
no force, clean tree throughout. Nothing was reset or overwritten, and no
untracked evidence documents existed or were created in the working tree.

Stage 5/6 as written (fast-forward PR #203's branch; otherwise stop) proved
impossible from inside the session: pushing to `arena/475a4866-sornio` is
outside the session's branch, and `workflow_dispatch` returns `403
Resource not accessible by integration`, so no workflow could be made to
run for these commits. The conflict was reported and the user chose the
remaining route: a new PR from the session branch. PR #204 is that PR. It
contains every PR #203 commit plus the reader commits plus this milestone;
PR #203 itself was not pushed to, not closed, and not marked ready.

## 1. Stage 1 — the production path, traced

```
snapshotFromPostgres(db, principal, …)              postgres.ts
  └─ hydrateFromPostgres(db, principal.businessId)  postgres.ts (10 statements)
  └─ requireReader(store, principal, nowMs)         auth.ts (post-hydration)
  └─ build → buildCompanionSnapshot                 snapshot.ts
ingestDurable → hydrateFromPostgres(db, publisher.businessId)   (same function)
```

Verified callers: `snapshotFromPostgres`/`hydrateFromPostgres` have no
non-test application caller in `app/`, `lib/`, `components/` today (the
replication package's HTTPS surface is ingest-only); hydration is consumed
by `ingestDurable` (internal rebuild-and-persist) and by the acceptance
gates. Customer `phone` assumptions outside this path were grep-checked:
the web app's customer flows use their own hosted store, not this Postgres
hydration; inside the package, `phone` is written by `applyCustomer`
(`customer.saved`), persisted by `persistProjections`, and emitted by
`buildCompanionSnapshot` only when `canSeeCustomers(role)` (owner/manager/
auditor — never cashier).

Why the cashier failed closed: shared hydration selected
`customers.phone` (column grant withholds it → 42501),
`customer_statements` (no cashier grant exists → 42501), and raw
`events.payload` (grant exists — and a `customer.saved` payload **embeds
the phone**, so merely dropping the `customers.phone` column would still
have loaded the restricted value into the cashier's store).

### Before / after customer-field access (cashier)

| Field / data | Before | After |
|---|---|---|
| Hydration | fails 42501, no snapshot | completes |
| `customer_id`, `name` | unread (hydration died first) | hydrated — till identity/name |
| `outstanding_paise`, `credit_limit_paise`, `last_activity_at` | unread | hydrated — credit-sale decision at checkout |
| `phone` (customers column) | selected, refused | **never selected**; grant still refuses it |
| Statement lines | selected, refused (no grant) | **never selected**; still no grant |
| Raw event payloads (may embed phone) | selected | **never selected** |
| Posted invoices, inventory, pending retail, business/devices/heads/cursor | readable where granted | hydrated (checkout + activity) |
| Snapshot object | — | unchanged shape: no customers, no statements, outstanding `0`, no phone string anywhere |

Other roles are byte-for-byte the previous behaviour: full hydration
retains `phone`, statements and the event log, asserted in the gate.

## 2. Stage 2 — the change (`bbc527c`)

Smallest safe architecture: the audience decides the SQL, not the filter.

* `snapshotFromPostgres` passes the authenticated reader's role to
  `hydrateFromPostgres`. A `cashier` role selects the restricted
  projection: the customers statement does not name `phone`, and the
  statements and events statements do not run at all.
* `ingestDurable` explicitly requests the full
...[truncated 7373 chars]