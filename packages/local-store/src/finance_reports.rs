//! R08 financial reports. Every figure is derived from the persisted native
//! journals at read time; nothing in this module mutates a balance.
//!
//! Conventions used throughout:
//! * business dates are Asia/Kolkata dates of UTC timestamps;
//! * money is integer paise, carried as `i128` and serialised as a string;
//! * a debit to an expense, asset or cost account is positive, a credit to a
//!   liability, equity or revenue account is negative, exactly as the native
//!   journals store it.
use crate::finance::{self, valid_range};
use crate::finance_costing as costing;
use crate::{identity::Permission, Store, StoreError};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::BTreeMap;

const MAX_SERIES_DAYS: i64 = 3660;
const MAX_CASHBOOK_ROWS: usize = 20_000;

/// Timestamp of a supplier operation. Entries carry one; the outbox envelope
/// carries the result's `createdAt` for operations that write no entry.
const SUPPLIER_OP_TS: &str = "COALESCE((SELECT MIN(e.created_at) FROM local_supplier_entries e WHERE e.operation_id=j.operation_id),(SELECT json_extract(o.payload,'$.value.createdAt') FROM local_supplier_outbox o WHERE o.operation_id=j.operation_id))";

/// Every cash, bank, UPI-clearing and card-clearing leg in the workspace,
/// from the six journals that can move money. Nothing here is a second cash
/// system: the cashbook is a read over the journals that already post cash.
const CASHBOOK_SOURCES: &str = "
SELECT 'cash' AS book, l.invoice_id AS operation_id,
       json_extract(i.payload,'$.createdAt') AS ts,
       l.amount_paise AS amount, 'sale' AS source,
       json_extract(i.payload,'$.tender') AS kind, '' AS reference,
       a.actor_id AS actor_id, '' AS note
FROM local_billing_ledger l
JOIN local_invoices i ON i.id = l.invoice_id
LEFT JOIN local_invoice_actors a ON a.invoice_id = l.invoice_id
WHERE l.account = 'cash'
UNION ALL
SELECT j.account, j.operation_id, a.created_at, j.amount, 'retail', a.kind, '', a.actor_id, ''
FROM local_retail_journal j
JOIN local_retail_activity a ON a.operation_id = j.operation_id
WHERE j.account IN ('cash','upi_clearing','card_clearing')
UNION ALL
SELECT 'cash', j.operation_id,
       COALESCE(a.created_at,(SELECT MIN(e.created_at) FROM local_credit_entries e
                              WHERE e.operation_id=j.operation_id AND e.customer_id=j.customer_id)),
       j.amount_paise, 'customer_credit', COALESCE(a.kind,'credit_entry'), '', a.actor_id, ''
FROM local_customer_journal j
LEFT JOIN local_retail_activity a ON a.operation_id = j.operation_id
WHERE j.account = 'cash'
UNION ALL
SELECT 'cash', j.operation_id, c.created_at, j.amount_paise, 'cash_adjustment', c.category, '', c.actor_id, c.reason
FROM local_cash_adjustment_journal j
JOIN local_cash_adjustments c ON c.id = j.operation_id
WHERE j.account = 'cash'
UNION ALL
SELECT j.account, j.operation_id, {SUPPLIER_OP_TS}, j.amount_paise, 'supplier',
       COALESCE((SELECT e.kind FROM local_supplier_entries e WHERE e.operation_id=j.operation_id ORDER BY e.sequence LIMIT 1),'purchase_return'),
       COALESCE((SELECT p.reference FROM local_supplier_payments p WHERE p.id=j.operation_id),''),
       COALESCE((SELECT p.created_by FROM local_supplier_payments p WHERE p.id=j.operation_id),
                (SELECT r.created_by FROM local_purchase_returns r WHERE r.id=j.operation_id)),
       ''
FROM local_supplier_journal j
WHERE j.account IN ('cash','bank','upi_clearing')
UNION ALL
SELECT j.account, j.operation_id, o.created_at, j.amount_paise, 'finance', o.kind,
       COALESCE((SELECT e.reference FROM local_expenses e WHERE e.id = j.operation_id),
                (SELECT v.expense_id FROM local_expense_reversals v WHERE v.operation_id = j.operation_id),
                (SELECT m.reference FROM local_cash_movements m WHERE m.id = j.operation_id), ''),
       o.actor_id,
       COALESCE((SELECT e.description FROM local_expenses e WHERE e.id = j.operation_id),
                (SELECT v.reason FROM local_expense_reversals v WHERE v.operation_id = j.operation_id),
                (SELECT m.reason FROM local_cash_movements m WHERE m.id = j.operation_id), '')
FROM local_finance_journal j
JOIN local_finance_ops o ON o.operation_id = j.operation_id
WHERE j.account IN ('cash','bank','upi_clearing')
";

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProfitReport {
    pub from: String,
    pub to: String,
    pub gross_sales_paise: String,
    pub discounts_paise: String,
    /// No discount is recorded by the native sale path. The report says so
    /// instead of implying a zero that was never measured.
    pub discounts_recorded: bool,
    pub sales_returns_paise: String,
    pub net_sales_paise: String,
    pub cogs_paise: String,
    pub gross_profit_paise: String,
    pub operating_expenses_paise: String,
    pub operating_profit_paise: String,
    pub other_income_paise: String,
    pub other_expenses_paise: String,
    pub net_profit_paise: String,
    pub gst_on_sales_paise: String,
    pub gst_on_returns_paise: String,
    pub gst_net_payable_paise: String,
    pub capital_expenses_paise: String,
    pub cash_from_sales_paise: String,
    pub digital_sales_paise: String,
    pub credit_sales_paise: String,
    pub credit_collections_paise: String,
    pub supplier_payments_paise: String,
    pub inventory_purchases_paise: String,
    pub unknown_cost_milli: String,
    /// `actual`, `estimated` or `incomplete`.
    pub status: String,
    pub notes: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PeriodSummary {
    pub period: String,
    pub gross_sales_paise: String,
    pub sales_returns_paise: String,
    pub net_sales_paise: String,
    pub cogs_paise: String,
    pub gross_profit_paise: String,
    pub operating_expenses_paise: String,
    pub operating_profit_paise: String,
    pub other_income_paise: String,
    pub other_expenses_paise: String,
    pub net_profit_paise: String,
    pub cash_in_paise: String,
    pub cash_out_paise: String,
    pub status: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseCategoryRow {
    pub category: String,
    pub classification: String,
    pub source: String,
    pub entries: i64,
    pub amount_paise: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseBreakdown {
    pub from: String,
    pub to: String,
    pub operating_total_paise: String,
    pub capital_total_paise: String,
    pub supplier_cash_reclassified_paise: String,
    pub rows: Vec<ExpenseCategoryRow>,
    pub status: String,
    pub notes: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CashbookRow {
    pub book: String,
    pub business_date: String,
    pub timestamp: String,
    pub operation_id: String,
    pub source: String,
    pub kind: String,
    pub reference: String,
    pub actor_id: Option<String>,
    pub note: String,
    pub amount_paise: i64,
    pub direction: String,
    pub balance_paise: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cashbook {
    pub from: String,
    pub to: String,
    pub opening: BTreeMap<String, String>,
    pub closing: BTreeMap<String, String>,
    pub rows: Vec<CashbookRow>,
    pub truncated: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InventoryValuationRow {
    pub product_id: String,
    pub name: String,
    pub sku: String,
    pub unit: String,
    pub on_hand_milli: i64,
    pub known_cost_milli: i64,
    pub unknown_cost_milli: i64,
    pub value_paise: String,
    pub average_unit_cost_paise: Option<String>,
    pub completeness: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InventoryValuation {
    pub through: String,
    pub rows: Vec<InventoryValuationRow>,
    pub total_value_paise: String,
    pub total_on_hand_milli: String,
    pub unknown_cost_milli: String,
    pub unknown_products: i64,
    pub drift_products: i64,
    pub status: String,
    pub notes: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CostEvent {
    pub sequence: i64,
    pub operation_id: String,
    pub kind: String,
    pub business_date: String,
    pub quantity_milli: i64,
    pub known_milli: i64,
    pub unknown_milli: i64,
    pub value_paise: i64,
    pub cogs_paise: i64,
    pub source_id: Option<String>,
    pub line_index: Option<i64>,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PartyBalance {
    pub id: String,
    pub name: String,
    pub balance_paise: String,
    pub entries: i64,
    pub earliest_due_on: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reconciliation {
    pub from: String,
    pub to: String,
    pub cash_legs_net_paise: String,
    pub drawer_activity_net_paise: String,
    pub drawer_opening_float_paise: String,
    pub supplier_cash_outside_drawer_paise: String,
    pub cash_difference_paise: String,
    pub cash_status: String,
    pub undated_cash_legs: i64,
    pub inventory_subledger_paise: String,
    pub inventory_consolidated_paise: String,
    pub inventory_difference_paise: String,
    pub inventory_status: String,
    pub purchases_without_receipt_paise: String,
    pub customer_balances_paise: String,
    pub receivables_consolidated_paise: String,
    pub receivables_difference_paise: String,
    pub digital_pending_paise: String,
    pub refunds_pending_paise: String,
    pub receivables_status: String,
    pub supplier_balances_paise: String,
    pub payables_consolidated_paise: String,
    pub payables_difference_paise: String,
    pub supplier_cash_adjustments_paise: String,
    pub payables_status: String,
    pub gst_output_paise: String,
    pub gst_returns_paise: String,
    pub gst_net_payable_paise: String,
    pub gst_input_recorded: bool,
    pub unbalanced_operations: i64,
    pub unknown_cost_on_hand_milli: String,
    pub status: String,
    pub notes: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Position {
    pub as_of: String,
    pub cash_paise: String,
    pub bank_paise: String,
    pub upi_clearing_paise: String,
    pub card_clearing_paise: String,
    pub receivables_paise: String,
    pub payables_paise: String,
    pub inventory_paise: String,
    pub gst_payable_paise: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub profit: ProfitReport,
    pub position: Position,
    pub cash_opening: BTreeMap<String, String>,
    pub cash_closing: BTreeMap<String, String>,
    pub reconciliation_status: String,
    pub alerts: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FinanceExport {
    pub report: String,
    pub from: String,
    pub to: String,
    pub file_name: String,
    pub row_count: i64,
    pub csv: String,
}

#[derive(Default, Clone)]
struct DayParts {
    gross_sales: i128,
    sales_tax: i128,
    returns: i128,
    returns_tax: i128,
    cogs: i128,
    inventory_adjustment: i128,
    purchase_variance: i128,
    operating_expenses: i128,
    capital_expenses: i128,
    bad_debt: i128,
    cash_sales: i128,
    digital_sales: i128,
    credit_sales: i128,
    inventory_purchases: i128,
    unknown_cost_milli: i128,
    cash_in: i128,
    cash_out: i128,
    credit_collections: i128,
    supplier_payments: i128,
}

fn add(a: i128, b: i128) -> Result<i128, StoreError> {
    a.checked_add(b).ok_or(StoreError::InvalidReport)
}

fn sub(a: i128, b: i128) -> Result<i128, StoreError> {
    a.checked_sub(b).ok_or(StoreError::InvalidReport)
}

fn positive(value: i128) -> i128 {
    if value > 0 {
        value
    } else {
        0
    }
}

fn scalar(db: &Connection, sql: &str, p: impl rusqlite::Params) -> Result<i128, StoreError> {
    let value: i64 = db.query_row(sql, p, |r| r.get(0))?;
    Ok(value as i128)
}

fn authorize(db: &Connection, store: &Store) -> Result<(), StoreError> {
    if let Some(s) = &store.1 {
        crate::identity::verify(db, s, Permission::FinanceRead)?;
    }
    Ok(())
}

fn range_days(db: &Connection, from: &str, to: &str) -> Result<i64, StoreError> {
    let days: i64 = db.query_row(
        "SELECT CAST(julianday(?2) - julianday(?1) AS INTEGER)",
        params![from, to],
        |r| r.get(0),
    )?;
    Ok(days)
}

/// Per-day components of the profit and loss account. One code path feeds the
/// range report and every grain of the summary series, so the three can never
/// disagree about a day.
fn day_parts(
    db: &Connection,
    from: &str,
    to: &str,
) -> Result<BTreeMap<String, DayParts>, StoreError> {
    let mut days: BTreeMap<String, DayParts> = BTreeMap::new();
    {
        let mut q = db.prepare(
            "SELECT date(json_extract(payload,'$.createdAt'),'+330 minutes') AS d,
                    COALESCE(SUM(json_extract(payload,'$.subtotalPaise')),0),
                    COALESCE(SUM(json_extract(payload,'$.taxPaise')),0)
             FROM local_invoices
             WHERE date(json_extract(payload,'$.createdAt'),'+330 minutes') BETWEEN ?1 AND ?2
             GROUP BY d",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (day, subtotal, tax) = row?;
            let p = days.entry(day).or_default();
            p.gross_sales = add(p.gross_sales, subtotal as i128)?;
            p.sales_tax = add(p.sales_tax, tax as i128)?;
        }
    }
    {
        let mut q = db.prepare(
            "SELECT date(p.created_at,'+330 minutes') AS d, p.method, COALESCE(SUM(p.amount),0)
             FROM local_retail_payments p
             WHERE date(p.created_at,'+330 minutes') BETWEEN ?1 AND ?2
             GROUP BY d, p.method",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (day, method, amount) = row?;
            let p = days.entry(day).or_default();
            match method.as_str() {
                "cash" => p.cash_sales = add(p.cash_sales, amount as i128)?,
                "upi" | "card" => p.digital_sales = add(p.digital_sales, amount as i128)?,
                "credit" => p.credit_sales = add(p.credit_sales, amount as i128)?,
                _ => {}
            }
        }
    }
    {
        let mut q = db.prepare(
            "SELECT a.day, COALESCE(SUM(r.subtotal),0), COALESCE(SUM(r.tax),0)
             FROM local_retail_returns r JOIN local_retail_activity a ON a.operation_id = r.id
             WHERE a.day BETWEEN ?1 AND ?2 GROUP BY a.day",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (day, subtotal, tax) = row?;
            let p = days.entry(day).or_default();
            p.returns = add(p.returns, subtotal as i128)?;
            p.returns_tax = add(p.returns_tax, tax as i128)?;
        }
    }
    {
        let mut q = db.prepare(
            "SELECT business_date, account, COALESCE(SUM(amount_paise),0)
             FROM local_cost_journal
             WHERE business_date BETWEEN ?1 AND ?2
               AND account IN ('cogs','inventory_adjustment','purchase_variance')
             GROUP BY business_date, account",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (day, account, amount) = row?;
            let p = days.entry(day).or_default();
            match account.as_str() {
                "cogs" => p.cogs = add(p.cogs, amount as i128)?,
                "inventory_adjustment" => {
                    p.inventory_adjustment = add(p.inventory_adjustment, amount as i128)?
                }
                "purchase_variance" => {
                    p.purchase_variance = add(p.purchase_variance, amount as i128)?
                }
                _ => {}
            }
        }
    }
    {
        let mut q = db.prepare(
            "SELECT business_date,
                    COALESCE(SUM(CASE WHEN kind='sale' THEN -unknown_milli ELSE 0 END),0)
                  - COALESCE(SUM(CASE WHEN kind='sales_return' THEN unknown_milli ELSE 0 END),0)
             FROM local_cost_events
             WHERE business_date BETWEEN ?1 AND ?2 AND kind IN ('sale','sales_return')
             GROUP BY business_date",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (day, unknown) = row?;
            let p = days.entry(day).or_default();
            p.unknown_cost_milli = add(p.unknown_cost_milli, unknown as i128)?;
        }
    }
    {
        let mut q = db.prepare(
            "SELECT business_date, COALESCE(SUM(value_paise),0)
             FROM local_cost_events
             WHERE business_date BETWEEN ?1 AND ?2
               AND kind IN ('goods_received','invoice_variance','variance_reversal','purchase_return')
             GROUP BY business_date",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (day, value) = row?;
            let p = days.entry(day).or_default();
            p.inventory_purchases = add(p.inventory_purchases, value as i128)?;
        }
    }
    {
        let mut q = db.prepare(
            "SELECT o.business_date, j.account, COALESCE(SUM(j.amount_paise),0)
             FROM local_finance_journal j JOIN local_finance_ops o ON o.operation_id = j.operation_id
             WHERE o.business_date BETWEEN ?1 AND ?2
               AND j.account IN ('operating_expense','capital_assets')
             GROUP BY o.business_date, j.account",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (day, account, amount) = row?;
            let p = days.entry(day).or_default();
            if account == "operating_expense" {
                p.operating_expenses = add(p.operating_expenses, amount as i128)?;
            } else {
                p.capital_expenses = add(p.capital_expenses, amount as i128)?;
            }
        }
    }
    {
        // Drawer-level petty expenses are operating expenses too, except cash
        // handed to a supplier: that is a payable settlement, not an expense.
        let mut q = db.prepare(
            "SELECT c.day, COALESCE(SUM(j.amount_paise),0)
             FROM local_cash_adjustment_journal j
             JOIN local_cash_adjustments c ON c.id = j.operation_id
             WHERE j.account = 'operating_expense' AND c.category <> 'supplier_cash'
               AND c.day BETWEEN ?1 AND ?2
             GROUP BY c.day",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (day, amount) = row?;
            let p = days.entry(day).or_default();
            p.operating_expenses = add(p.operating_expenses, amount as i128)?;
        }
    }
    {
        let mut q = db.prepare(
            "SELECT date(a.created_at,'+330 minutes') AS d, COALESCE(SUM(j.amount_paise),0)
             FROM local_customer_journal j JOIN local_retail_activity a ON a.operation_id = j.operation_id
             WHERE j.account = 'bad_debt'
               AND date(a.created_at,'+330 minutes') BETWEEN ?1 AND ?2
             GROUP BY d",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (day, amount) = row?;
            let p = days.entry(day).or_default();
            p.bad_debt = add(p.bad_debt, amount as i128)?;
        }
    }
    {
        let mut q = db.prepare(
            "SELECT date(a.created_at,'+330 minutes') AS d, COALESCE(SUM(j.amount_paise),0)
             FROM local_customer_journal j JOIN local_retail_activity a ON a.operation_id = j.operation_id
             WHERE j.account = 'cash' AND j.amount_paise > 0
               AND date(a.created_at,'+330 minutes') BETWEEN ?1 AND ?2
             GROUP BY d",
        )?;
        let rows = q.query_map(params![from, to], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (day, amount) = row?;
            let p = days.entry(day).or_default();
            p.credit_collections = add(p.credit_collections, amount as i128)?;
        }
    }
    Ok(days)
}

fn fold_parts(parts: &DayParts, into: &mut DayParts) -> Result<(), StoreError> {
    into.gross_sales = add(into.gross_sales, parts.gross_sales)?;
    into.sales_tax = add(into.sales_tax, parts.sales_tax)?;
    into.returns = add(into.returns, parts.returns)?;
    into.returns_tax = add(into.returns_tax, parts.returns_tax)?;
    into.cogs = add(into.cogs, parts.cogs)?;
    into.inventory_adjustment = add(into.inventory_adjustment, parts.inventory_adjustment)?;
    into.purchase_variance = add(into.purchase_variance, parts.purchase_variance)?;
    into.operating_expenses = add(into.operating_expenses, parts.operating_expenses)?;
    into.capital_expenses = add(into.capital_expenses, parts.capital_expenses)?;
    into.bad_debt = add(into.bad_debt, parts.bad_debt)?;
    into.cash_sales = add(into.cash_sales, parts.cash_sales)?;
    into.digital_sales = add(into.digital_sales, parts.digital_sales)?;
    into.credit_sales = add(into.credit_sales, parts.credit_sales)?;
    into.inventory_purchases = add(into.inventory_purchases, parts.inventory_purchases)?;
    into.unknown_cost_milli = add(into.unknown_cost_milli, parts.unknown_cost_milli)?;
    into.cash_in = add(into.cash_in, parts.cash_in)?;
    into.cash_out = add(into.cash_out, parts.cash_out)?;
    into.credit_collections = add(into.credit_collections, parts.credit_collections)?;
    into.supplier_payments = add(into.supplier_payments, parts.supplier_payments)?;
    Ok(())
}

/// Cash movements of the period, folded into the day map so the series and
/// the range report share one definition of cash in and cash out.
fn fold_cashbook(
    parts: &mut BTreeMap<String, DayParts>,
    book: &Cashbook,
) -> Result<(), StoreError> {
    for row in &book.rows {
        let p = parts.entry(row.business_date.clone()).or_default();
        if row.book == "cash" {
            if row.amount_paise >= 0 {
                p.cash_in = add(p.cash_in, row.amount_paise as i128)?;
            } else {
                p.cash_out = add(p.cash_out, -(row.amount_paise as i128))?;
            }
        }
        if row.source == "supplier" && row.amount_paise < 0 {
            p.supplier_payments = add(p.supplier_payments, -(row.amount_paise as i128))?;
        }
    }
    Ok(())
}

fn unbalanced_operations(db: &Connection) -> Result<i64, StoreError> {
    let checks = [
        "SELECT COUNT(*) FROM (SELECT invoice_id FROM local_billing_ledger GROUP BY invoice_id HAVING SUM(amount_paise) <> 0)",
        "SELECT COUNT(*) FROM (SELECT operation_id FROM local_retail_journal GROUP BY operation_id HAVING SUM(amount) <> 0)",
        "SELECT COUNT(*) FROM (SELECT operation_id FROM local_customer_journal GROUP BY operation_id HAVING SUM(amount_paise) <> 0)",
        "SELECT COUNT(*) FROM (SELECT operation_id FROM local_supplier_journal GROUP BY operation_id HAVING SUM(amount_paise) <> 0)",
        "SELECT COUNT(*) FROM (SELECT operation_id FROM local_cash_adjustment_journal GROUP BY operation_id HAVING SUM(amount_paise) <> 0)",
        "SELECT COUNT(*) FROM (SELECT operation_id FROM local_finance_journal GROUP BY operation_id HAVING SUM(amount_paise) <> 0)",
        "SELECT COUNT(*) FROM (SELECT operation_id FROM local_cost_journal GROUP BY operation_id HAVING SUM(amount_paise) <> 0)",
    ];
    let mut total = 0i64;
    for sql in checks {
        let count: i64 = db.query_row(sql, [], |r| r.get(0))?;
        total += count;
    }
    Ok(total)
}

fn opening_estimated(db: &Connection) -> Result<bool, StoreError> {
    let count: i64 = db.query_row(
        "SELECT COUNT(*) FROM local_cost_events WHERE operation_id = ?1",
        [costing::OPENING_OPERATION],
        |r| r.get(0),
    )?;
    Ok(count > 0)
}

fn profit_from(
    parts: &DayParts,
    from: &str,
    to: &str,
    status: String,
    notes: Vec<String>,
) -> Result<ProfitReport, StoreError> {
    let net_sales = sub(parts.gross_sales, parts.returns)?;
    let gross_profit = sub(net_sales, parts.cogs)?;
    let operating_profit = sub(gross_profit, parts.operating_expenses)?;
    let other_income = add(
        positive(-parts.inventory_adjustment),
        positive(-parts.purchase_variance),
    )?;
    let other_expenses = add(
        add(
            positive(parts.inventory_adjustment),
            positive(parts.purchase_variance),
        )?,
        parts.bad_debt,
    )?;
    let net_profit = sub(add(operating_profit, other_income)?, other_expenses)?;
    let gst_net = sub(parts.sales_tax, parts.returns_tax)?;
    Ok(ProfitReport {
        from: from.into(),
        to: to.into(),
        gross_sales_paise: parts.gross_sales.to_string(),
        discounts_paise: "0".into(),
        discounts_recorded: false,
        sales_returns_paise: parts.returns.to_string(),
        net_sales_paise: net_sales.to_string(),
        cogs_paise: parts.cogs.to_string(),
        gross_profit_paise: gross_profit.to_string(),
        operating_expenses_paise: parts.operating_expenses.to_string(),
        operating_profit_paise: operating_profit.to_string(),
        other_income_paise: other_income.to_string(),
        other_expenses_paise: other_expenses.to_string(),
        net_profit_paise: net_profit.to_string(),
        gst_on_sales_paise: parts.sales_tax.to_string(),
        gst_on_returns_paise: parts.returns_tax.to_string(),
        gst_net_payable_paise: gst_net.to_string(),
        capital_expenses_paise: parts.capital_expenses.to_string(),
        cash_from_sales_paise: parts.cash_sales.to_string(),
        digital_sales_paise: parts.digital_sales.to_string(),
        credit_sales_paise: parts.credit_sales.to_string(),
        credit_collections_paise: parts.credit_collections.to_string(),
        supplier_payments_paise: parts.supplier_payments.to_string(),
        inventory_purchases_paise: parts.inventory_purchases.to_string(),
        unknown_cost_milli: parts.unknown_cost_milli.to_string(),
        status,
        notes,
    })
}

fn cashbook_rows(db: &Connection, from: &str, to: &str) -> Result<Cashbook, StoreError> {
    let sources = CASHBOOK_SOURCES.replace("{SUPPLIER_OP_TS}", SUPPLIER_OP_TS);
    let mut opening: BTreeMap<String, i128> = BTreeMap::new();
    {
        let sql = format!(
            "SELECT book, COALESCE(SUM(amount),0) FROM ({sources})
             WHERE date(ts,'+330 minutes') < ?1 GROUP BY book"
        );
        let mut q = db.prepare(&sql)?;
        let rows = q.query_map([from], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (book, amount) = row?;
            opening.insert(book, amount as i128);
        }
    }
    let sql = format!(
        "SELECT book, operation_id, ts, date(ts,'+330 minutes') AS day, amount, source, kind,
                reference, actor_id, note
         FROM ({sources})
         WHERE date(ts,'+330 minutes') BETWEEN ?1 AND ?2
         ORDER BY ts, source, operation_id, book
         LIMIT {}",
        MAX_CASHBOOK_ROWS + 1
    );
    let mut rows: Vec<CashbookRow> = Vec::new();
    let mut running = opening.clone();
    {
        let mut q = db.prepare(&sql)?;
        let mapped = q.query_map(params![from, to], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, String>(9)?,
            ))
        })?;
        for row in mapped {
            let (book, operation_id, ts, day, amount, source, kind, reference, actor_id, note) =
                row?;
            let balance = add(*running.get(&book).unwrap_or(&0), amount as i128)?;
            running.insert(book.clone(), balance);
            rows.push(CashbookRow {
                book,
                business_date: day,
                timestamp: ts,
                operation_id,
                source,
                kind,
                reference,
                actor_id,
                note,
                amount_paise: amount,
                direction: if amount >= 0 {
                    "in".into()
                } else {
                    "out".into()
                },
                balance_paise: balance.to_string(),
            });
        }
    }
    let truncated = rows.len() > MAX_CASHBOOK_ROWS;
    if truncated {
        rows.truncate(MAX_CASHBOOK_ROWS);
    }
    let mut closing: BTreeMap<String, String> = BTreeMap::new();
    for (book, balance) in &running {
        closing.insert(book.clone(), balance.to_string());
    }
    let mut opening_out: BTreeMap<String, String> = BTreeMap::new();
    for book in running.keys() {
        let balance = opening.get(book).copied().unwrap_or(0);
        opening_out.insert(book.clone(), balance.to_string());
    }
    Ok(Cashbook {
        from: from.into(),
        to: to.into(),
        opening: opening_out,
        closing,
        rows,
        truncated,
    })
}

fn receivables_as_of(db: &Connection, to: &str) -> Result<i128, StoreError> {
    let billing = scalar(
        db,
        "SELECT COALESCE(SUM(l.amount_paise),0) FROM local_billing_ledger l
         JOIN local_invoices i ON i.id = l.invoice_id
         WHERE l.account = 'receivables'
           AND date(json_extract(i.payload,'$.createdAt'),'+330 minutes') <= ?1",
        [to],
    )?;
    let retail = scalar(
        db,
        "SELECT COALESCE(SUM(j.amount),0) FROM local_retail_journal j
         JOIN local_retail_activity a ON a.operation_id = j.operation_id
         WHERE j.account = 'receivables' AND a.day <= ?1",
        [to],
    )?;
    let customer = scalar(
        db,
        "SELECT COALESCE(SUM(j.amount_paise),0) FROM local_customer_journal j
         JOIN local_retail_activity a ON a.operation_id = j.operation_id
         WHERE j.account = 'receivables'
           AND date(a.created_at,'+330 minutes') <= ?1",
        [to],
    )?;
    add(add(billing, retail)?, customer)
}

fn payables_as_of(db: &Connection, to: &str) -> Result<i128, StoreError> {
    let sql = format!(
        "SELECT COALESCE(-SUM(j.amount_paise),0) FROM local_supplier_journal j
         WHERE j.account = 'payables' AND date({SUPPLIER_OP_TS},'+330 minutes') <= ?1"
    );
    scalar(db, &sql, [to])
}

fn inventory_consolidated_as_of(db: &Connection, to: &str) -> Result<i128, StoreError> {
    let supplier = format!(
        "SELECT COALESCE(SUM(j.amount_paise),0) FROM local_supplier_journal j
         WHERE j.account = 'inventory' AND date({SUPPLIER_OP_TS},'+330 minutes') <= ?1"
    );
    let supplier = scalar(db, &supplier, [to])?;
    let cost = scalar(
        db,
        "SELECT COALESCE(SUM(amount_paise),0) FROM local_cost_journal
         WHERE account = 'inventory' AND business_date <= ?1",
        [to],
    )?;
    add(supplier, cost)
}

fn inventory_subledger_as_of(db: &Connection, to: &str) -> Result<(i128, i128), StoreError> {
    let states = costing::states_at(db, to)?;
    let mut value = 0i128;
    let mut unknown = 0i128;
    for state in states.values() {
        value = add(value, state.value_paise)?;
        unknown = add(unknown, state.unknown_milli as i128)?;
    }
    Ok((value, unknown))
}

fn gst_as_of(db: &Connection, to: &str) -> Result<(i128, i128), StoreError> {
    let output = scalar(
        db,
        "SELECT COALESCE(-SUM(l.amount_paise),0) FROM local_billing_ledger l
         JOIN local_invoices i ON i.id = l.invoice_id
         WHERE l.account = 'tax_payable'
           AND date(json_extract(i.payload,'$.createdAt'),'+330 minutes') <= ?1",
        [to],
    )?;
    let returns = scalar(
        db,
        "SELECT COALESCE(SUM(j.amount),0) FROM local_retail_journal j
         JOIN local_retail_activity a ON a.operation_id = j.operation_id
         WHERE j.account = 'tax_payable' AND a.day <= ?1",
        [to],
    )?;
    Ok((output, returns))
}

fn position(db: &Connection, to: &str, book: &Cashbook) -> Result<Position, StoreError> {
    let balance = |name: &str| -> String {
        book.closing
            .get(name)
            .cloned()
            .unwrap_or_else(|| "0".into())
    };
    let receivables = receivables_as_of(db, to)?;
    let payables = payables_as_of(db, to)?;
    let inventory = inventory_consolidated_as_of(db, to)?;
    let (output, returns) = gst_as_of(db, to)?;
    Ok(Position {
        as_of: to.into(),
        cash_paise: balance("cash"),
        bank_paise: balance("bank"),
        upi_clearing_paise: balance("upi_clearing"),
        card_clearing_paise: balance("card_clearing"),
        receivables_paise: receivables.to_string(),
        payables_paise: payables.to_string(),
        inventory_paise: inventory.to_string(),
        gst_payable_paise: sub(output, returns)?.to_string(),
    })
}

/// The three invariants the overview screen must never hide: the cash
/// journals agree with the cashier day, the inventory account agrees with the
/// costing subledger, and every operation balances.
fn quick_checks(
    db: &Connection,
    from: &str,
    to: &str,
    book: &Cashbook,
) -> Result<(bool, Vec<String>), StoreError> {
    let mut cash_legs = 0i128;
    let mut supplier_cash = 0i128;
    for row in &book.rows {
        if row.book == "cash" {
            cash_legs = add(cash_legs, row.amount_paise as i128)?;
            if row.source == "supplier" {
                supplier_cash = add(supplier_cash, row.amount_paise as i128)?;
            }
        }
    }
    let drawer = scalar(
        db,
        "SELECT COALESCE(SUM(cash_delta),0) FROM local_retail_activity WHERE day BETWEEN ?1 AND ?2",
        params![from, to],
    )?;
    let mut alerts = Vec::new();
    if sub(sub(cash_legs, drawer)?, supplier_cash)? != 0 {
        alerts.push(
            "Cash journal legs and the cashier day do not agree for this period.".to_string(),
        );
    }
    let (subledger, _) = inventory_subledger_as_of(db, to)?;
    let consolidated = inventory_consolidated_as_of(db, to)?;
    if sub(consolidated, subledger)? != 0 {
        alerts.push("The inventory account and the costing subledger differ.".to_string());
    }
    let unbalanced = unbalanced_operations(db)?;
    if unbalanced > 0 {
        alerts.push(format!(
            "{unbalanced} operation(s) have journal legs that do not balance."
        ));
    }
    Ok((alerts.is_empty(), alerts))
}

impl Store {
    pub(crate) fn finance_cashbook(&self, from: &str, to: &str) -> Result<Cashbook, StoreError> {
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let book = cashbook_rows(&tx, from, to)?;
        tx.commit()?;
        Ok(book)
    }

    pub(crate) fn finance_profit(&self, from: &str, to: &str) -> Result<ProfitReport, StoreError> {
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let book = cashbook_rows(&tx, from, to)?;
        let mut days = day_parts(&tx, from, to)?;
        fold_cashbook(&mut days, &book)?;
        let mut total = DayParts::default();
        for parts in days.values() {
            fold_parts(parts, &mut total)?;
        }
        let mut notes = vec![
            "Discounts on ordinary sales are not in this profit line. Discounts posted through a GST sale are in the GST report and are already netted in revenue, so they are not subtracted again.".to_string(),
            "GST is shown separately and is never part of profit.".to_string(),
        ];
        let unbalanced = unbalanced_operations(&tx)?;
        let status = if total.unknown_cost_milli > 0 || unbalanced > 0 {
            notes.push(format!(
                "{unbalanced} operation(s) have journal legs that do not balance; review the reconciliation report."
            ));
            notes.push(
                "Some units were sold without a known cost. Cost of goods sold is understated until those units are valued."
                    .to_string(),
            );
            "incomplete".to_string()
        } else if opening_estimated(&tx)? && (total.gross_sales > 0 || total.cogs != 0) {
            notes.push(
                "Opening inventory was valued from purchase history when this workspace moved to schema v26; invoice variances recorded before that date were not allocated to products."
                    .to_string(),
            );
            "estimated".to_string()
        } else {
            "actual".to_string()
        };
        let report = profit_from(&total, from, to, status, notes)?;
        tx.commit()?;
        Ok(report)
    }

    /// Daily, weekly (Monday) or monthly rollup of the same components the
    /// range report uses.
    pub(crate) fn finance_series(
        &self,
        from: &str,
        to: &str,
        grain: &str,
    ) -> Result<Vec<PeriodSummary>, StoreError> {
        if !matches!(grain, "day" | "week" | "month") {
            return Err(StoreError::InvalidReport);
        }
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        if range_days(&tx, from, to)? > MAX_SERIES_DAYS {
            return Err(StoreError::InvalidReport);
        }
        let book = cashbook_rows(&tx, from, to)?;
        let mut days = day_parts(&tx, from, to)?;
        fold_cashbook(&mut days, &book)?;
        let mut calendar: BTreeMap<String, String> = BTreeMap::new();
        {
            let mut q = tx.prepare(
                "WITH RECURSIVE days(d) AS (
                     SELECT ?1 WHERE ?1 <= ?2
                     UNION ALL
                     SELECT date(d,'+1 day') FROM days WHERE d < ?2
                 )
                 SELECT d, CASE WHEN ?3 = 'week' THEN date(d,'weekday 0','-6 days')
                               WHEN ?3 = 'month' THEN substr(d,1,7)
                               ELSE d END FROM days",
            )?;
            let rows = q.query_map(params![from, to, grain], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for row in rows {
                let (day, bucket) = row?;
                calendar.insert(day, bucket);
            }
        }
        let mut buckets: BTreeMap<String, DayParts> = BTreeMap::new();
        for (day, bucket) in calendar {
            if let Some(parts) = days.get(&day) {
                let target = buckets.entry(bucket).or_default();
                fold_parts(parts, target)?;
            }
        }
        let estimated = opening_estimated(&tx)?;
        let mut out = Vec::with_capacity(buckets.len());
        for (period, parts) in buckets {
            let net_sales = sub(parts.gross_sales, parts.returns)?;
            let gross_profit = sub(net_sales, parts.cogs)?;
            let operating_profit = sub(gross_profit, parts.operating_expenses)?;
            let other_income = add(
                positive(-parts.inventory_adjustment),
                positive(-parts.purchase_variance),
            )?;
            let other_expenses = add(
                add(
                    positive(parts.inventory_adjustment),
                    positive(parts.purchase_variance),
                )?,
                parts.bad_debt,
            )?;
            let net_profit = sub(add(operating_profit, other_income)?, other_expenses)?;
            let status = if parts.unknown_cost_milli > 0 {
                "incomplete"
            } else if estimated && (parts.gross_sales > 0 || parts.cogs != 0) {
                "estimated"
            } else {
                "actual"
            };
            out.push(PeriodSummary {
                period,
                gross_sales_paise: parts.gross_sales.to_string(),
                sales_returns_paise: parts.returns.to_string(),
                net_sales_paise: net_sales.to_string(),
                cogs_paise: parts.cogs.to_string(),
                gross_profit_paise: gross_profit.to_string(),
                operating_expenses_paise: parts.operating_expenses.to_string(),
                operating_profit_paise: operating_profit.to_string(),
                other_income_paise: other_income.to_string(),
                other_expenses_paise: other_expenses.to_string(),
                net_profit_paise: net_profit.to_string(),
                cash_in_paise: parts.cash_in.to_string(),
                cash_out_paise: parts.cash_out.to_string(),
                status: status.into(),
            });
        }
        tx.commit()?;
        Ok(out)
    }

    pub(crate) fn finance_expense_breakdown(
        &self,
        from: &str,
        to: &str,
    ) -> Result<ExpenseBreakdown, StoreError> {
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let mut rows: Vec<ExpenseCategoryRow> = Vec::new();
        let mut operating = 0i128;
        let mut capital = 0i128;
        {
            let mut q = tx.prepare(
                "WITH posted AS (
                     SELECT category, SUM(amount_paise) AS amount, COUNT(*) AS entries
                     FROM local_expenses WHERE expense_date BETWEEN ?1 AND ?2 GROUP BY category
                 ),
                 reversed AS (
                     SELECT x.category AS category, SUM(x.amount_paise) AS amount
                     FROM local_expense_reversals v JOIN local_expenses x ON x.id = v.expense_id
                     WHERE x.expense_date BETWEEN ?1 AND ?2 GROUP BY x.category
                 )
                 SELECT p.category, COALESCE(p.amount,0) - COALESCE(r.amount,0), p.entries
                 FROM posted p LEFT JOIN reversed r ON r.category = p.category
                 ORDER BY p.category",
            )?;
            let mapped = q.query_map(params![from, to], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })?;
            for row in mapped {
                let (category, amount, entries) = row?;
                let is_capital = finance::is_capital(&category);
                if is_capital {
                    capital = add(capital, amount as i128)?;
                } else {
                    operating = add(operating, amount as i128)?;
                }
                rows.push(ExpenseCategoryRow {
                    classification: if is_capital {
                        "capital".into()
                    } else {
                        "operating".into()
                    },
                    category,
                    source: "expense".into(),
                    entries,
                    amount_paise: amount.to_string(),
                });
            }
        }
        let mut supplier_cash = 0i128;
        {
            let mut q = tx.prepare(
                "SELECT c.category, COALESCE(SUM(j.amount_paise),0), COUNT(*)
                 FROM local_cash_adjustment_journal j
                 JOIN local_cash_adjustments c ON c.id = j.operation_id
                 WHERE j.account = 'operating_expense' AND c.day BETWEEN ?1 AND ?2
                 GROUP BY c.category ORDER BY c.category",
            )?;
            let mapped = q.query_map(params![from, to], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })?;
            for row in mapped {
                let (category, amount, entries) = row?;
                if category == "supplier_cash" {
                    supplier_cash = add(supplier_cash, amount as i128)?;
                    rows.push(ExpenseCategoryRow {
                        category,
                        classification: "supplier_payment".into(),
                        source: "cash_adjustment".into(),
                        entries,
                        amount_paise: amount.to_string(),
                    });
                } else {
                    operating = add(operating, amount as i128)?;
                    rows.push(ExpenseCategoryRow {
                        category,
                        classification: "operating".into(),
                        source: "cash_adjustment".into(),
                        entries,
                        amount_paise: amount.to_string(),
                    });
                }
            }
        }
        let mut notes = Vec::new();
        if supplier_cash > 0 {
            notes.push(
                "Cash handed to a supplier from the drawer is a payable settlement, not an operating expense. It is excluded from operating expenses and shown separately because it is not recorded in the supplier ledger."
                    .to_string(),
            );
        }
        if capital > 0 {
            notes.push(
                "Capital purchases are assets. They are excluded from operating expenses and from profit."
                    .to_string(),
            );
        }
        tx.commit()?;
        Ok(ExpenseBreakdown {
            from: from.into(),
            to: to.into(),
            operating_total_paise: operating.to_string(),
            capital_total_paise: capital.to_string(),
            supplier_cash_reclassified_paise: supplier_cash.to_string(),
            rows,
            status: "actual".into(),
            notes,
        })
    }

    pub(crate) fn finance_inventory_valuation(
        &self,
        through: &str,
    ) -> Result<InventoryValuation, StoreError> {
        if !finance::valid_date(&self.0, through)? {
            return Err(StoreError::InvalidReport);
        }
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let states = costing::states_at(&tx, through)?;
        let today = finance::today(&tx)?;
        let mut rows: Vec<InventoryValuationRow> = Vec::new();
        let mut total_value = 0i128;
        let mut total_on_hand = 0i128;
        let mut unknown_milli = 0i128;
        let mut unknown_products = 0i64;
        let mut drift_products = 0i64;
        {
            let mut q = tx.prepare(
                "SELECT id, name, sku, unit, stock_milli FROM local_products
                 ORDER BY name COLLATE NOCASE, id LIMIT 25001",
            )?;
            let mapped = q.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)?,
                ))
            })?;
            for row in mapped {
                let (id, name, sku, unit, stock_milli) = row?;
                let state = states.get(&id).copied().unwrap_or_default();
                if state.on_hand_milli == 0 && state.value_paise == 0 && stock_milli == 0 {
                    continue;
                }
                if through == today.as_str() && state.on_hand_milli != stock_milli {
                    drift_products += 1;
                }
                if state.unknown_milli > 0 {
                    unknown_products += 1;
                }
                total_value = add(total_value, state.value_paise)?;
                total_on_hand = add(total_on_hand, state.on_hand_milli as i128)?;
                unknown_milli = add(unknown_milli, state.unknown_milli as i128)?;
                let average = if state.known_milli > 0 {
                    Some(
                        costing::allocate(state.value_paise, 1000, state.known_milli as i128)?
                            .to_string(),
                    )
                } else {
                    None
                };
                rows.push(InventoryValuationRow {
                    product_id: id,
                    name,
                    sku,
                    unit,
                    on_hand_milli: state.on_hand_milli,
                    known_cost_milli: state.known_milli,
                    unknown_cost_milli: state.unknown_milli,
                    value_paise: state.value_paise.to_string(),
                    average_unit_cost_paise: average,
                    completeness: if state.unknown_milli > 0 {
                        "incomplete".into()
                    } else {
                        "complete".into()
                    },
                });
            }
        }
        let mut notes = Vec::new();
        if unknown_products > 0 {
            notes.push(
                "Unknown-cost stock is carried at no value and is never treated as zero-cost stock. Value it from the product's purchase history to complete the valuation."
                    .to_string(),
            );
        }
        if drift_products > 0 {
            notes.push(format!(
                "{drift_products} product(s) have a costing quantity that differs from the stock on hand. Review the reconciliation report."
            ));
        }
        let status = if unknown_products > 0 || drift_products > 0 {
            "incomplete"
        } else if opening_estimated(&tx)? && total_value > 0 {
            "estimated"
        } else {
            "actual"
        };
        tx.commit()?;
        Ok(InventoryValuation {
            through: through.into(),
            rows,
            total_value_paise: total_value.to_string(),
            total_on_hand_milli: total_on_hand.to_string(),
            unknown_cost_milli: unknown_milli.to_string(),
            unknown_products,
            drift_products,
            status: status.into(),
            notes,
        })
    }

    pub(crate) fn finance_inventory_history(
        &self,
        product_id: &str,
        from: &str,
        to: &str,
    ) -> Result<Vec<CostEvent>, StoreError> {
        if !crate::billing::valid_id(product_id) {
            return Err(StoreError::InvalidReport);
        }
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let mut out = Vec::new();
        {
            let mut q = tx.prepare(
                "SELECT sequence, operation_id, kind, business_date, quantity_milli, known_milli,
                        unknown_milli, value_paise, cogs_paise, source_id, line_index, created_at
                 FROM local_cost_events
                 WHERE product_id = ?1 AND business_date BETWEEN ?2 AND ?3
                 ORDER BY sequence LIMIT 5000",
            )?;
            let rows = q.query_map(params![product_id, from, to], |r| {
                Ok(CostEvent {
                    sequence: r.get(0)?,
                    operation_id: r.get(1)?,
                    kind: r.get(2)?,
                    business_date: r.get(3)?,
                    quantity_milli: r.get(4)?,
                    known_milli: r.get(5)?,
                    unknown_milli: r.get(6)?,
                    value_paise: r.get(7)?,
                    cogs_paise: r.get(8)?,
                    source_id: r.get(9)?,
                    line_index: r.get(10)?,
                    created_at: r.get(11)?,
                })
            })?;
            for row in rows {
                out.push(row?);
            }
        }
        tx.commit()?;
        Ok(out)
    }

    pub(crate) fn finance_supplier_payables(
        &self,
        through: &str,
    ) -> Result<Vec<PartyBalance>, StoreError> {
        if !finance::valid_date(&self.0, through)? {
            return Err(StoreError::InvalidReport);
        }
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let mut out = Vec::new();
        {
            let mut q = tx.prepare(
                "SELECT s.id, s.name, COALESCE(SUM(e.amount_paise),0), COUNT(e.sequence),
                        MIN(CASE WHEN e.due_on IS NOT NULL THEN e.due_on END)
                 FROM local_suppliers s
                 JOIN local_supplier_entries e
                   ON e.supplier_id = s.id AND date(e.created_at,'+330 minutes') <= ?1
                 GROUP BY s.id, s.name
                 ORDER BY s.name COLLATE NOCASE, s.id LIMIT 5000",
            )?;
            let rows = q.query_map([through], |r| {
                Ok(PartyBalance {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    balance_paise: r.get::<_, i64>(2)?.to_string(),
                    entries: r.get(3)?,
                    earliest_due_on: r.get(4)?,
                })
            })?;
            for row in rows {
                out.push(row?);
            }
        }
        tx.commit()?;
        Ok(out)
    }

    pub(crate) fn finance_customer_credit(
        &self,
        through: &str,
    ) -> Result<Vec<PartyBalance>, StoreError> {
        if !finance::valid_date(&self.0, through)? {
            return Err(StoreError::InvalidReport);
        }
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let mut out = Vec::new();
        {
            let mut q = tx.prepare(
                "SELECT c.id, c.name, COALESCE(SUM(e.amount_paise),0), COUNT(e.sequence),
                        MIN(CASE WHEN e.due_on IS NOT NULL THEN e.due_on END)
                 FROM local_customers c
                 JOIN local_credit_entries e
                   ON e.customer_id = c.id AND date(e.created_at,'+330 minutes') <= ?1
                 GROUP BY c.id, c.name
                 ORDER BY c.name COLLATE NOCASE, c.id LIMIT 5000",
            )?;
            let rows = q.query_map([through], |r| {
                Ok(PartyBalance {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    balance_paise: r.get::<_, i64>(2)?.to_string(),
                    entries: r.get(3)?,
                    earliest_due_on: r.get(4)?,
                })
            })?;
            for row in rows {
                out.push(row?);
            }
        }
        tx.commit()?;
        Ok(out)
    }

    pub(crate) fn finance_reconciliation(
        &self,
        from: &str,
        to: &str,
    ) -> Result<Reconciliation, StoreError> {
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let book = cashbook_rows(&tx, from, to)?;
        let mut cash_legs = 0i128;
        let mut supplier_cash = 0i128;
        for row in &book.rows {
            if row.book == "cash" {
                cash_legs = add(cash_legs, row.amount_paise as i128)?;
                if row.source == "supplier" {
                    supplier_cash = add(supplier_cash, row.amount_paise as i128)?;
                }
            }
        }
        let drawer = scalar(
            &tx,
            "SELECT COALESCE(SUM(cash_delta),0) FROM local_retail_activity WHERE day BETWEEN ?1 AND ?2",
            params![from, to],
        )?;
        let floats = scalar(
            &tx,
            "SELECT COALESCE(SUM(COALESCE((SELECT c.amount FROM local_retail_float_corrections c
                                          WHERE c.opening_id = f.id ORDER BY c.rowid DESC LIMIT 1), f.amount)),0)
             FROM local_retail_floats f WHERE f.day BETWEEN ?1 AND ?2",
            params![from, to],
        )?;
        let cash_difference = sub(sub(cash_legs, drawer)?, supplier_cash)?;
        let sources = CASHBOOK_SOURCES.replace("{SUPPLIER_OP_TS}", SUPPLIER_OP_TS);
        let undated: i64 = tx.query_row(
            &format!("SELECT COUNT(*) FROM ({sources}) WHERE ts IS NULL"),
            [],
            |r| r.get(0),
        )?;
        let (subledger, unknown) = inventory_subledger_as_of(&tx, to)?;
        let consolidated = inventory_consolidated_as_of(&tx, to)?;
        let inventory_difference = sub(consolidated, subledger)?;
        let purchases_without_receipt: i64 = tx.query_row(
            "SELECT COALESCE(SUM(j.amount_paise),0) FROM local_supplier_journal j
             WHERE j.account = 'purchases'",
            [],
            |r| r.get(0),
        )?;
        let customer_balances = scalar(
            &tx,
            "SELECT COALESCE(SUM(e.amount_paise),0) FROM local_credit_entries e
             WHERE date(e.created_at,'+330 minutes') <= ?1",
            [to],
        )?;
        let receivables = receivables_as_of(&tx, to)?;
        let receivables_difference = sub(receivables, customer_balances)?;
        let digital_pending = crate::payments::pending_digital(&tx)?;
        let refunds_pending: i64 = tx.query_row(
            "SELECT COALESCE(SUM(r.amount),0) FROM local_retail_refunds r
             WHERE NOT EXISTS (SELECT 1 FROM local_retail_events e
                               WHERE e.subject = r.id AND e.kind = 'refund_matched')",
            [],
            |r| r.get(0),
        )?;
        let supplier_balances = scalar(
            &tx,
            "SELECT COALESCE(SUM(e.amount_paise),0) FROM local_supplier_entries e
             WHERE date(e.created_at,'+330 minutes') <= ?1",
            [to],
        )?;
        let payables = payables_as_of(&tx, to)?;
        let payables_difference = sub(payables, supplier_balances)?;
        let supplier_cash_adjustments = scalar(
            &tx,
            "SELECT COALESCE(SUM(c.amount_paise),0) FROM local_cash_adjustments c
             WHERE c.category = 'supplier_cash' AND c.day <= ?1",
            [to],
        )?;
        let (gst_output, gst_returns) = gst_as_of(&tx, to)?;
        let unbalanced = unbalanced_operations(&tx)?;
        let mut notes = Vec::new();
        let cash_status = if cash_difference == 0 && undated == 0 {
            "reconciled"
        } else {
            notes.push(
                "Cash journal legs and the cashier day do not agree for this period. Review supplier cash payments and any undated legs."
                    .to_string(),
            );
            "difference"
        };
        let inventory_status = if inventory_difference == 0 {
            "reconciled"
        } else {
            notes.push(
                "The consolidated inventory account and the costing subledger differ. Do not rely on the inventory valuation until this is resolved."
                    .to_string(),
            );
            "difference"
        };
        let expected_receivables = sub(digital_pending, refunds_pending as i128)?;
        let receivables_status = if sub(receivables_difference, expected_receivables)? == 0 {
            "reconciled"
        } else {
            notes.push(
                "Customer balances and the consolidated receivables account differ by more than the unsettled digital payments and pending refunds."
                    .to_string(),
            );
            "difference"
        };
        let payables_status = if payables_difference == 0 {
            "reconciled"
        } else {
            notes.push(
                "Supplier balances and the consolidated payables account differ.".to_string(),
            );
            "difference"
        };
        if supplier_cash_adjustments > 0 {
            notes.push(
                "Some cash was handed to suppliers through the drawer. Those payments are not in the supplier ledger, so the supplier balances shown here are higher than what was actually paid."
                    .to_string(),
            );
        }
        if purchases_without_receipt > 0 {
            notes.push(
                "Some supplier invoices have no goods receipt. They are shown as purchases without a receipt and are not part of the inventory valuation."
                    .to_string(),
            );
        }
        let input_snapshots: i64 = tx.query_row(
            "SELECT COUNT(*) FROM local_supplier_tax",
            [],
            |r| r.get(0),
        )?;
        if input_snapshots > 0 {
            notes.push(
                "Input GST snapshots exist and are unverified or explicitly ineligible. They are not confirmed recoverable credit."
                    .to_string(),
            );
        } else {
            notes.push(
                "No supplier tax snapshot is saved for this workspace. Output GST and GST on returns are the billing figures; input GST is not assumed."
                    .to_string(),
            );
        }
        if unbalanced > 0 {
            notes.push(format!(
                "{unbalanced} operation(s) have journal legs that do not balance."
            ));
        }
        let status = if unbalanced > 0
            || cash_status == "difference"
            || inventory_status == "difference"
            || receivables_status == "difference"
            || payables_status == "difference"
        {
            "incomplete"
        } else if unknown > 0 {
            "estimated"
        } else {
            "actual"
        };
        tx.commit()?;
        Ok(Reconciliation {
            from: from.into(),
            to: to.into(),
            cash_legs_net_paise: cash_legs.to_string(),
            drawer_activity_net_paise: drawer.to_string(),
            drawer_opening_float_paise: floats.to_string(),
            supplier_cash_outside_drawer_paise: supplier_cash.to_string(),
            cash_difference_paise: cash_difference.to_string(),
            cash_status: cash_status.into(),
            undated_cash_legs: undated,
            inventory_subledger_paise: subledger.to_string(),
            inventory_consolidated_paise: consolidated.to_string(),
            inventory_difference_paise: inventory_difference.to_string(),
            inventory_status: inventory_status.into(),
            purchases_without_receipt_paise: purchases_without_receipt.to_string(),
            customer_balances_paise: customer_balances.to_string(),
            receivables_consolidated_paise: receivables.to_string(),
            receivables_difference_paise: receivables_difference.to_string(),
            digital_pending_paise: digital_pending.to_string(),
            refunds_pending_paise: refunds_pending.to_string(),
            receivables_status: receivables_status.into(),
            supplier_balances_paise: supplier_balances.to_string(),
            payables_consolidated_paise: payables.to_string(),
            payables_difference_paise: payables_difference.to_string(),
            supplier_cash_adjustments_paise: supplier_cash_adjustments.to_string(),
            payables_status: payables_status.into(),
            gst_output_paise: gst_output.to_string(),
            gst_returns_paise: gst_returns.to_string(),
            gst_net_payable_paise: sub(gst_output, gst_returns)?.to_string(),
            gst_input_recorded: input_snapshots > 0,
            unbalanced_operations: unbalanced,
            unknown_cost_on_hand_milli: unknown.to_string(),
            status: status.into(),
            notes,
        })
    }

    pub(crate) fn finance_overview(&self, from: &str, to: &str) -> Result<Overview, StoreError> {
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize(&tx, self)?;
        let book = cashbook_rows(&tx, from, to)?;
        let mut days = day_parts(&tx, from, to)?;
        fold_cashbook(&mut days, &book)?;
        let mut total = DayParts::default();
        for parts in days.values() {
            fold_parts(parts, &mut total)?;
        }
        let mut notes = vec![
            "Discounts on ordinary sales are not in this profit line. Discounts posted through a GST sale are in the GST report and are already netted in revenue, so they are not subtracted again.".to_string(),
            "GST is shown separately and is never part of profit.".to_string(),
        ];
        let unbalanced = unbalanced_operations(&tx)?;
        let status = if total.unknown_cost_milli > 0 || unbalanced > 0 {
            notes.push(
                "Some units were sold without a known cost, or an operation does not balance. Profit for this period is incomplete."
                    .to_string(),
            );
            "incomplete".to_string()
        } else if opening_estimated(&tx)? && (total.gross_sales > 0 || total.cogs != 0) {
            notes.push(
                "Opening inventory was valued from purchase history when this workspace moved to schema v26."
                    .to_string(),
            );
            "estimated".to_string()
        } else {
            "actual".to_string()
        };
        let profit = profit_from(&total, from, to, status.clone(), notes)?;
        let pos = position(&tx, to, &book)?;
        let (reconciled, mut alerts) = quick_checks(&tx, from, to, &book)?;
        if book.truncated {
            alerts.push(
                "The cashbook for this period was truncated. Narrow the dates to see every row."
                    .into(),
            );
        }
        if profit.status == "incomplete" {
            alerts.push("Profit is incomplete: some cost of goods sold is unknown or a journal does not balance.".into());
        }
        tx.commit()?;
        Ok(Overview {
            profit,
            position: pos,
            cash_opening: book.opening,
            cash_closing: book.closing,
            reconciliation_status: if reconciled {
                "reconciled".into()
            } else {
                "attention".into()
            },
            alerts,
        })
    }

    /// CSV for one report. Deterministic ordering and integer paise make the
    /// export reproducible for the same data and dates.
    pub(crate) fn finance_export(
        &self,
        report: &str,
        from: &str,
        to: &str,
    ) -> Result<FinanceExport, StoreError> {
        let mut csv = String::new();
        let mut row_count = 0i64;
        let name = report.to_string();
        match report {
            "profit" => {
                let p = self.finance_profit(from, to)?;
                csv.push_str("from,to,status,gross_sales_paise,discounts_paise,discounts_recorded,sales_returns_paise,net_sales_paise,cogs_paise,gross_profit_paise,operating_expenses_paise,operating_profit_paise,other_income_paise,other_expenses_paise,net_profit_paise,gst_on_sales_paise,gst_on_returns_paise,gst_net_payable_paise,capital_expenses_paise,cash_from_sales_paise,digital_sales_paise,credit_sales_paise,credit_collections_paise,supplier_payments_paise,inventory_purchases_paise,unknown_cost_milli\r\n");
                let fields = [
                    p.from.clone(),
                    p.to.clone(),
                    p.status.clone(),
                    p.gross_sales_paise.clone(),
                    p.discounts_paise.clone(),
                    p.discounts_recorded.to_string(),
                    p.sales_returns_paise.clone(),
                    p.net_sales_paise.clone(),
                    p.cogs_paise.clone(),
                    p.gross_profit_paise.clone(),
                    p.operating_expenses_paise.clone(),
                    p.operating_profit_paise.clone(),
                    p.other_income_paise.clone(),
                    p.other_expenses_paise.clone(),
                    p.net_profit_paise.clone(),
                    p.gst_on_sales_paise.clone(),
                    p.gst_on_returns_paise.clone(),
                    p.gst_net_payable_paise.clone(),
                    p.capital_expenses_paise.clone(),
                    p.cash_from_sales_paise.clone(),
                    p.digital_sales_paise.clone(),
                    p.credit_sales_paise.clone(),
                    p.credit_collections_paise.clone(),
                    p.supplier_payments_paise.clone(),
                    p.inventory_purchases_paise.clone(),
                    p.unknown_cost_milli.clone(),
                ];
                csv.push_str(&fields.join(","));
                csv.push_str("\r\n");
                row_count = 1;
            }
            "daily" | "weekly" | "monthly" => {
                let grain = if report == "daily" {
                    "day"
                } else if report == "weekly" {
                    "week"
                } else {
                    "month"
                };
                let series = self.finance_series(from, to, grain)?;
                csv.push_str("period,status,gross_sales_paise,sales_returns_paise,net_sales_paise,cogs_paise,gross_profit_paise,operating_expenses_paise,operating_profit_paise,other_income_paise,other_expenses_paise,net_profit_paise,cash_in_paise,cash_out_paise\r\n");
                for s in series {
                    let fields = [
                        s.period.clone(),
                        s.status.clone(),
                        s.gross_sales_paise.clone(),
                        s.sales_returns_paise.clone(),
                        s.net_sales_paise.clone(),
                        s.cogs_paise.clone(),
                        s.gross_profit_paise.clone(),
                        s.operating_expenses_paise.clone(),
                        s.operating_profit_paise.clone(),
                        s.other_income_paise.clone(),
                        s.other_expenses_paise.clone(),
                        s.net_profit_paise.clone(),
                        s.cash_in_paise.clone(),
                        s.cash_out_paise.clone(),
                    ];
                    csv.push_str(&fields.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            "expenses" => {
                let e = self.finance_expense_breakdown(from, to)?;
                csv.push_str("from,to,category,classification,source,entries,amount_paise\r\n");
                for r in e.rows {
                    let fields = [
                        e.from.clone(),
                        e.to.clone(),
                        csv_text(&r.category),
                        csv_text(&r.classification),
                        csv_text(&r.source),
                        r.entries.to_string(),
                        r.amount_paise.clone(),
                    ];
                    csv.push_str(&fields.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            "cashbook" => {
                let b = self.finance_cashbook(from, to)?;
                csv.push_str("book,business_date,timestamp_utc,operation_id,source,kind,reference,actor_id,direction,amount_paise,balance_paise,note\r\n");
                for r in b.rows {
                    let fields = [
                        csv_text(&r.book),
                        r.business_date.clone(),
                        r.timestamp.clone(),
                        csv_text(&r.operation_id),
                        csv_text(&r.source),
                        csv_text(&r.kind),
                        csv_text(&r.reference),
                        csv_text(r.actor_id.as_deref().unwrap_or("")),
                        r.direction.clone(),
                        r.amount_paise.to_string(),
                        r.balance_paise.clone(),
                        csv_text(&r.note),
                    ];
                    csv.push_str(&fields.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            "inventory" => {
                let v = self.finance_inventory_valuation(to)?;
                csv.push_str("as_of,product_id,name,sku,unit,on_hand_milli,known_cost_milli,unknown_cost_milli,value_paise,average_unit_cost_paise,completeness\r\n");
                for r in v.rows {
                    let fields = [
                        v.through.clone(),
                        csv_text(&r.product_id),
                        csv_text(&r.name),
                        csv_text(&r.sku),
                        csv_text(&r.unit),
                        r.on_hand_milli.to_string(),
                        r.known_cost_milli.to_string(),
                        r.unknown_cost_milli.to_string(),
                        r.value_paise.clone(),
                        r.average_unit_cost_paise.clone().unwrap_or_default(),
                        r.completeness.clone(),
                    ];
                    csv.push_str(&fields.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            "payables" => {
                let rows = self.finance_supplier_payables(to)?;
                csv.push_str("as_of,supplier_id,name,balance_paise,entries,earliest_due_on\r\n");
                for r in rows {
                    let fields = [
                        to.to_string(),
                        csv_text(&r.id),
                        csv_text(&r.name),
                        r.balance_paise.clone(),
                        r.entries.to_string(),
                        r.earliest_due_on.clone().unwrap_or_default(),
                    ];
                    csv.push_str(&fields.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            "customers" => {
                let rows = self.finance_customer_credit(to)?;
                csv.push_str("as_of,customer_id,name,balance_paise,entries,earliest_due_on\r\n");
                for r in rows {
                    let fields = [
                        to.to_string(),
                        csv_text(&r.id),
                        csv_text(&r.name),
                        r.balance_paise.clone(),
                        r.entries.to_string(),
                        r.earliest_due_on.clone().unwrap_or_default(),
                    ];
                    csv.push_str(&fields.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            "reconciliation" => {
                let r = self.finance_reconciliation(from, to)?;
                csv.push_str("from,to,check,amount_paise,status\r\n");
                let checks = [
                    (
                        "cash_legs_net",
                        r.cash_legs_net_paise.clone(),
                        r.cash_status.clone(),
                    ),
                    (
                        "drawer_activity_net",
                        r.drawer_activity_net_paise.clone(),
                        r.cash_status.clone(),
                    ),
                    (
                        "drawer_opening_float",
                        r.drawer_opening_float_paise.clone(),
                        r.cash_status.clone(),
                    ),
                    (
                        "supplier_cash_outside_drawer",
                        r.supplier_cash_outside_drawer_paise.clone(),
                        r.cash_status.clone(),
                    ),
                    (
                        "cash_difference",
                        r.cash_difference_paise.clone(),
                        r.cash_status.clone(),
                    ),
                    (
                        "inventory_subledger",
                        r.inventory_subledger_paise.clone(),
                        r.inventory_status.clone(),
                    ),
                    (
                        "inventory_consolidated",
                        r.inventory_consolidated_paise.clone(),
                        r.inventory_status.clone(),
                    ),
                    (
                        "inventory_difference",
                        r.inventory_difference_paise.clone(),
                        r.inventory_status.clone(),
                    ),
                    (
                        "purchases_without_receipt",
                        r.purchases_without_receipt_paise.clone(),
                        "attention".into(),
                    ),
                    (
                        "customer_balances",
                        r.customer_balances_paise.clone(),
                        r.receivables_status.clone(),
                    ),
                    (
                        "receivables_consolidated",
                        r.receivables_consolidated_paise.clone(),
                        r.receivables_status.clone(),
                    ),
                    (
                        "receivables_difference",
                        r.receivables_difference_paise.clone(),
                        r.receivables_status.clone(),
                    ),
                    (
                        "digital_pending",
                        r.digital_pending_paise.clone(),
                        r.receivables_status.clone(),
                    ),
                    (
                        "refunds_pending",
                        r.refunds_pending_paise.clone(),
                        r.receivables_status.clone(),
                    ),
                    (
                        "supplier_balances",
                        r.supplier_balances_paise.clone(),
                        r.payables_status.clone(),
                    ),
                    (
                        "payables_consolidated",
                        r.payables_consolidated_paise.clone(),
                        r.payables_status.clone(),
                    ),
                    (
                        "payables_difference",
                        r.payables_difference_paise.clone(),
                        r.payables_status.clone(),
                    ),
                    (
                        "supplier_cash_adjustments",
                        r.supplier_cash_adjustments_paise.clone(),
                        "attention".into(),
                    ),
                    ("gst_output", r.gst_output_paise.clone(), "actual".into()),
                    ("gst_returns", r.gst_returns_paise.clone(), "actual".into()),
                    (
                        "gst_net_payable",
                        r.gst_net_payable_paise.clone(),
                        "actual".into(),
                    ),
                    (
                        "unknown_cost_on_hand_milli",
                        r.unknown_cost_on_hand_milli.clone(),
                        r.status.clone(),
                    ),
                ];
                for (check, amount, status) in checks {
                    let fields = [
                        r.from.clone(),
                        r.to.clone(),
                        csv_text(check),
                        amount,
                        csv_text(&status),
                    ];
                    csv.push_str(&fields.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            "gst" => {
                let report = crate::gst::gst_export_rows(&self.0, from, to)?;
                csv.push_str("document_id,kind,business_date,source_id,supply,hsn_sac,classification,rate_bps,taxable_paise,cgst_paise,sgst_paise,igst_paise,cess_paise,discount_paise,gross_paise,itc_eligibility,components_known,status,limitation\r\n");
                for row in report {
                    csv.push_str(&row.join(","));
                    csv.push_str("\r\n");
                    row_count += 1;
                }
            }
            _ => return Err(StoreError::InvalidReport),
        }
        Ok(FinanceExport {
            report: report.into(),
            from: from.into(),
            to: to.into(),
            file_name: format!("Sornio-{name}-{from}-to-{to}.csv"),
            row_count,
            csv,
        })
    }
}

/// Quote a free-text field and neutralise a leading spreadsheet formula.
fn csv_text(value: &str) -> String {
    let risky = value.starts_with(|c: char| matches!(c, '=' | '+' | '-' | '@' | '\t' | '\r'));
    let body = if risky {
        format!("'{value}")
    } else {
        value.to_string()
    };
    let mut out = String::with_capacity(body.len() + 2);
    out.push('"');
    for ch in body.chars() {
        if ch == '"' {
            out.push('"');
        }
        out.push(ch);
    }
    out.push('"');
    out
}
