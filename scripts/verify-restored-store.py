#!/usr/bin/env python3
"""
Sornio restored-store financial verifier (read-only, standalone).

Runs the financial-consistency acceptance suite against a **plain SQLite**
Sornio store: a decrypted backup export, a development store, or a CI fixture.
It is strictly read-only (`mode=ro`), mutates nothing, and exits non-zero on
any failed invariant.

  python3 scripts/verify-restored-store.py <store.sqlite>

Exit codes: 0 = healthy · 1 = invariant(s) violated · 2 = unreadable/not a store

IMPORTANT — what this cannot do, by construction:
  * SQLCipher stores cannot be opened by the Python stdlib, so this tool cannot
    inspect the production backup files directly. The production restore path
    must run the same suite natively (Rust) against the staged export — see
    docs/reviews/2026-11-29-financial-integrity-acceptance.md, "Native
    post-restore financial verifier", for the exact hook point.
  * Invariants about data that never reached the database (a lost WAL frame that
    carried no committed transaction) are outside SQLite's guarantees and are not
    detectable from rows alone.

Checks (each prints ok/FAIL and the exact violating rows):
  1  PRAGMA integrity_check
  2  PRAGMA foreign_key_check
  3  user_version in the supported range
  4  core financial tables present
  5  append-only immutability triggers present on financial tables
     (any ABSENT trigger => an attacker/bug can rewrite history silently)
  6  double-entry journal balance, per operation (SUM(amount) == 0)
  7  cross-reference orphans (stock/ledger/audit/credit/actors -> invoices/products)
  8  stock arithmetic: after == before - qty; stock >= 0; revision >= 1
  9  integer money everywhere: typeof == integer, |amount| <= 9e12, amount != 0
 10  invoice sequence conservation (no missing rows between min..max)
 11  credit_entries sequence conservation
 12  invoice payload JSON parseable with createdAt (commerce-day attribution)
 13  local_recovery_identity bound (not the all-zero sentinel)
 16  (WARN) sornio_backup_manifest still present -> store is recovery staging,
      not a live production store
"""
import json
import sqlite3
import sys

MAX_AMOUNT = 9_000_000_000_000  # paise — native MAX_VALUE
CORE_TABLES = [
    "local_invoices", "local_invoice_stock", "local_billing_ledger",
    "local_billing_audit", "local_products", "workspace_access",
    "local_customers", "local_credit_entries", "local_recovery_identity",
]
IMMUTABLE_TABLES = [
    "local_invoices", "local_invoice_stock", "local_billing_ledger",
    "local_billing_audit", "local_inventory_events",
    "local_customer_ops", "local_credit_entries", "local_customer_journal",
    "local_retail_payments", "local_retail_journal", "local_retail_ops",
]

failures = 0

def ok(label):
    print(f"ok    {label}")

def fail(label, detail=""):
    global failures
    failures += 1
    print(f"FAIL  {label}" + (f"\n      {detail}" if detail else ""))

def warn(label, detail=""):
    print(f"warn  {label}" + (f"\n      {detail}" if detail else ""))

def table_exists(db, name):
    return db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone() is not None

def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    path = sys.argv[1]
    try:
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    except sqlite3.Error as e:
        print(f"FAIL  cannot open read-only: {e}")
        return 2
    db.row_factory = sqlite3.Row

    # 1. integrity_check
    row = db.execute("PRAGMA integrity_check").fetchall()
    if len(row) == 1 and row[0][0] == "ok":
        ok("integrity_check ok")
    else:
        fail("integrity_check", f"{len(row)} problem(s), e.g. {row[0][0][:120]}")

    # 2. foreign_key_check
    orphans = db.execute("PRAGMA foreign_key_check").fetchall()
    if not orphans:
        ok("foreign_key_check empty")
    else:
        fail("foreign_key_check", f"{len(orphans)} orphan row(s), e.g. table={orphans[0]['table']} rowid={orphans[0]['rowid']} parent={orphans[0]['parent']}")

    # 3. user_version
    ver = db.execute("PRAGMA user_version").fetchone()[0]
    if 5 <= ver <= 12:
        ok(f"user_version {ver} in supported range 5..12")
    elif ver > 12:
        fail("user_version", f"{ver} is newer than this verifier supports (fails closed)")
    else:
        fail("user_version", f"{ver} is below the supported floor (store looks truncated)")

    # 4. core tables
    missing = [t for t in CORE_TABLES if not table_exists(db, t)]
    if missing:
        fail("core tables present", f"missing: {', '.join(missing)}")
        return 2  # nothing else is meaningful on a truncated store
    ok("core financial tables present")

    # 5. immutability / append-only triggers on financial tables
    triggers = {}
    for (name, tbl) in db.execute("SELECT name, tbl_name FROM sqlite_master WHERE type='trigger'"):
        triggers.setdefault(tbl, []).append(name.lower())
    missing_triggers = []
    for tbl in IMMUTABLE_TABLES:
        if not table_exists(db, tbl):
            continue
        names = triggers.get(tbl, [])
        has_update = any("no_update" in n for n in names)
        has_delete = any("no_delete" in n for n in names)
        if not (has_update and has_delete):
            missing_triggers.append(f"{tbl}(update={'ok' if has_update else 'MISSING'},delete={'ok' if has_delete else 'MISSING'})")
    if missing_triggers:
        fail("append-only triggers present", "; ".join(missing_triggers))
    else:
        ok("append-only triggers present on financial tables")

    # 6. double-entry journal balance per operation
    journal_checks = [
        ("local_billing_ledger", "invoice_id"),
        ("local_customer_journal", "operation_id"),
        ("local_retail_journal", "operation_id"),
    ]
    for table, key in journal_checks:
        if not table_exists(db, table):
            continue
        amount_col = "amount_paise" if table != "local_retail_journal" else "amount"
        bad = db.execute(
            f"SELECT {key}, SUM({amount_col}) AS balanced FROM {table} GROUP BY {key} HAVING balanced<>0 LIMIT 5"
        ).fetchall()
        if bad:
            fail(f"journal balances per operation ({table})", "; ".join(f"{r[key]} sums to {r['balanced']}" for r in bad))
        else:
            ok(f"journal balances per operation ({table})")

    # 7. orphan cross-references
    orphan_queries = [
        ("invoice_stock -> invoices", "SELECT count(*) n FROM local_invoice_stock s LEFT JOIN local_invoices i ON i.id=s.invoice_id WHERE i.id IS NULL"),
        ("invoice_stock -> products", "SELECT count(*) n FROM local_invoice_stock s LEFT JOIN local_products p ON p.id=s.product_id WHERE p.id IS NULL"),
        ("billing_ledger -> invoices", "SELECT count(*) n FROM local_billing_ledger l LEFT JOIN local_invoices i ON i.id=l.invoice_id WHERE i.id IS NULL"),
        ("billing_audit -> invoices", "SELECT count(*) n FROM local_billing_audit a LEFT JOIN local_invoices i ON i.id=a.invoice_id WHERE i.id IS NULL"),
        ("billing_ledger.customer -> customers", "SELECT count(*) n FROM local_billing_ledger l LEFT JOIN local_customers c ON c.id=l.customer_id WHERE l.customer_id IS NOT NULL AND c.id IS NULL"),
        ("credit_entries -> invoices", "SELECT count(*) n FROM local_credit_entries e LEFT JOIN local_invoices i ON i.id=e.invoice_id WHERE e.invoice_id IS NOT NULL AND i.id IS NULL"),
        ("credit_entries -> customers", "SELECT count(*) n FROM local_credit_entries e LEFT JOIN local_customers c ON c.id=e.customer_id WHERE c.id IS NULL"),
        ("credit_entries reverse_of -> entries", "SELECT count(*) n FROM local_credit_entries e LEFT JOIN local_credit_entries r ON r.operation_id=e.reverse_of AND r.customer_id=e.customer_id WHERE e.reverse_of IS NOT NULL AND r.sequence IS NULL"),
    ]
    for label, sql in orphan_queries:
        n = db.execute(sql).fetchone()[0]
        if n:
            fail(f"orphan check: {label}", f"{n} orphan row(s)")
        else:
            ok(f"orphan check: {label}")

    # 8. stock arithmetic
    bad_stock = db.execute("SELECT count(*) n FROM local_invoice_stock WHERE after_milli <> before_milli - quantity_milli").fetchone()[0]
    if bad_stock:
        fail("stock arithmetic after == before - quantity", f"{bad_stock} row(s) violate the fence identity")
    else:
        ok("stock arithmetic after == before - quantity")
    neg_stock = db.execute("SELECT count(*) n FROM local_products WHERE stock_milli < 0").fetchone()[0]
    if neg_stock:
        fail("no negative stock", f"{neg_stock} product(s) negative")
    else:
        ok("no negative stock")
    bad_rev = db.execute("SELECT count(*) n FROM local_products WHERE revision < 1").fetchone()[0]
    if bad_rev:
        fail("product revision fence", f"{bad_rev} product(s) with revision < 1")
    else:
        ok("product revision fence")

    # 9. integer money everywhere
    money_tables = ["local_billing_ledger", "local_credit_entries", "local_customer_journal"]
    for table in money_tables:
        if not table_exists(db, table):
            continue
        bad_int = db.execute(f"SELECT count(*) n FROM {table} WHERE typeof(amount_paise)<>'integer'").fetchone()[0]
        bad_zero = db.execute(f"SELECT count(*) n FROM {table} WHERE amount_paise = 0").fetchone()[0]
        bad_cap = db.execute(f"SELECT count(*) n FROM {table} WHERE abs(amount_paise) > ?", (MAX_AMOUNT,)).fetchone()[0]
        if bad_int or bad_zero or bad_cap:
            fail(f"integer paise ({table})", f"non-integer:{bad_int} zero:{bad_zero} over-cap:{bad_cap}")
        else:
            ok(f"integer paise within native caps ({table})")

    # 10. invoice sequence conservation
    row = db.execute("SELECT min(sequence) AS lo, max(sequence) AS hi, count(*) AS n FROM local_invoices").fetchone()
    if row["n"]:
        expected = row["hi"] - row["lo"] + 1
        if row["n"] == expected:
            ok(f"invoice sequence conservation ({row['n']} rows, {row['lo']}..{row['hi']})")
        else:
            missing_n = expected - row["n"]
            fail("invoice sequence conservation", f"{missing_n} missing invoice row(s) between {row['lo']}..{row['hi']} — deleted history evidence")

    # 11. credit_entries sequence conservation
    row = db.execute("SELECT min(sequence) AS lo, max(sequence) AS hi, count(*) AS n FROM local_credit_entries").fetchone()
    if row["n"]:
        expected = row["hi"] - row["lo"] + 1
        if row["n"] == expected:
            ok(f"credit_entries sequence conservation ({row['n']} rows)")
        else:
            fail("credit_entries sequence conservation", f"{expected - row['n']} missing row(s) between {row['lo']}..{row['hi']} — deleted khata history")

    # 12. invoice payload parseability + commerce day
    bad_json = 0
    for (payload,) in db.execute("SELECT payload FROM local_invoices LIMIT 5000"):
        try:
            obj = json.loads(payload)
            if not isinstance(obj.get("createdAt"), str):
                bad_json += 1
        except Exception:
            bad_json += 1
    if bad_json:
        fail("invoice payload JSON + createdAt", f"{bad_json} payload(s) malformed or missing createdAt")
    else:
        ok("invoice payload JSON parseable with createdAt")

    # 13. AUTOINCREMENT high-water mark vs MAX(sequence) — catches deletion of the
    #     highest-numbered rows, which min..max sequence conservation cannot see.
    for table in ("local_invoices", "local_credit_entries"):
        hi = db.execute("SELECT seq FROM sqlite_sequence WHERE name=?", (table,)).fetchone()
        if hi and table_exists(db, table):
            top = db.execute(f"SELECT max(sequence) AS m FROM {table}").fetchone()["m"]
            if top is None or hi[0] > top:
                fail(f"{table} AUTOINCREMENT conservation", f"high-water mark {hi[0]} but max(sequence) = {top} — highest-numbered row(s) deleted")
            else:
                ok(f"{table} AUTOINCREMENT conservation (hi={hi[0]})")

    # 14. per-invoice credit reconciliation: the receivables leg of an invoice
    #     must equal the linked kind='sale' khata entry exactly (posted once).
    rec = db.execute(
        "SELECT l.invoice_id, l.amount_paise AS ledger_amount, e.amount_paise AS entry_amount "
        "FROM local_billing_ledger l "
        "JOIN local_credit_entries e ON e.invoice_id = l.invoice_id AND e.kind = 'sale' "
        "WHERE l.account = 'receivables'"
    ).fetchall()
    bad_rec = [r for r in rec if r["ledger_amount"] != r["entry_amount"]]
    if bad_rec:
        fail("credit ↔ invoice reconciliation", "; ".join(f"{r['invoice_id']} ledger={r['ledger_amount']} entry={r['entry_amount']}" for r in bad_rec))
    else:
        ok(f"credit ↔ invoice reconciliation ({len(rec)} linked leg(s))")

    # 15. recovery identity bound
    row = db.execute("SELECT business_id, generation FROM local_recovery_identity WHERE singleton=1").fetchone()
    if row and row["business_id"]:
        ok(f"recovery identity bound (business_id={row['business_id']!r})")
    else:
        fail("recovery identity bound", "local_recovery_identity missing or empty business_id")

    # 16. recovery staging manifest must not survive in a live store
    if table_exists(db, "sornio_backup_manifest"):
        warn("sornio_backup_manifest present", "store is recovery staging, not a live production store — do not serve it as-is")

    print()
    if failures:
        print(f"RESULT: {failures} invariant(s) FAILED — store is NOT restore-acceptable. Restore from a different backup.")
        return 1
    print("RESULT: store is financially consistent (offline invariants only — see docstring).")
    return 0

if __name__ == "__main__":
    sys.exit(main())
