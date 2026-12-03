//! R08 financial intelligence: native expenses, authorised cash movements,
//! opening inventory valuation, and the costing hooks every stock-changing
//! operation must call.
//!
//! Money is integer paise everywhere. No floating-point type appears in this
//! module or in `finance_costing`; proportional allocations use `i128` and a
//! documented half-up rule.
use crate::finance_costing::{self as costing, CostLegs};
use crate::{
    billing::{line_total, valid_id},
    catalog::MAX_VALUE,
    identity::{self, Permission, Principal, Role, Session},
    Store, StoreError,
};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::collections::BTreeMap;

/// Practical Indian retail expense categories. `equipment_purchase` is capital
/// expenditure and never reaches the profit and loss account.
pub(crate) const EXPENSE_CATEGORIES: &[&str] = &[
    "shop_rent",
    "electricity",
    "internet_telephone",
    "employee_salaries",
    "transportation_delivery",
    "packaging",
    "repairs_maintenance",
    "cleaning",
    "marketing",
    "bank_payment_charges",
    "equipment_purchase",
    "other_operating",
];
pub(crate) const CAPITAL_CATEGORIES: &[&str] = &["equipment_purchase"];
pub(crate) const CASH_MOVEMENT_KINDS: &[&str] = &[
    "opening_balance",
    "owner_contribution",
    "owner_withdrawal",
    "bank_deposit",
    "other_cash_in",
    "other_cash_out",
];
/// Movements that create or take the owner's own money. A manager may run the
/// drawer but may not create or withdraw owner equity.
const OWNER_ONLY_MOVEMENTS: &[&str] =
    &["opening_balance", "owner_contribution", "owner_withdrawal"];

pub(crate) fn is_capital(category: &str) -> bool {
    CAPITAL_CATEGORIES.contains(&category)
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostExpense {
    pub operation_id: String,
    pub expense_date: String,
    pub category: String,
    pub amount_paise: i64,
    pub description: String,
    pub payment_method: String,
    pub reference: Option<String>,
    pub attachment_reference: Option<String>,
    pub attachment_note: Option<String>,
    pub authorized_by: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Expense {
    pub id: String,
    pub expense_date: String,
    pub category: String,
    pub classification: String,
    pub amount_paise: i64,
    pub description: String,
    pub payment_method: String,
    pub reference: String,
    pub attachment_reference: String,
    pub attachment_note: String,
    pub created_by: Option<String>,
    pub authorized_by: Option<String>,
    pub created_at: String,
    pub reversed_by: Option<String>,
    pub reversed_at: Option<String>,
    pub reversal_reason: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReverseExpense {
    pub operation_id: String,
    pub expense_id: String,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseReversal {
    pub operation_id: String,
    pub expense_id: String,
    pub expense_date: String,
    pub category: String,
    pub amount_paise: i64,
    pub payment_method: String,
    pub reason: String,
    pub actor_id: Option<String>,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostCashMovement {
    pub operation_id: String,
    pub movement_date: String,
    pub kind: String,
    pub amount_paise: i64,
    pub reason: String,
    pub reference: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CashMovement {
    pub id: String,
    pub movement_date: String,
    pub kind: String,
    pub direction: String,
    pub amount_paise: i64,
    pub reason: String,
    pub reference: String,
    pub actor_id: Option<String>,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostOpeningCost {
    pub operation_id: String,
    pub product_id: String,
    pub quantity_milli: i64,
    pub unit_cost_paise: i64,
    pub effective_date: String,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpeningCost {
    pub operation_id: String,
    pub product_id: String,
    pub quantity_milli: i64,
    pub unit_cost_paise: i64,
    pub value_paise: i64,
    pub effective_date: String,
    pub reason: String,
    pub actor_id: Option<String>,
    pub created_at: String,
}

/// One account that may authorise an expense posted by someone else.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseApprover {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
}

/// What a sale relieved, for the report that has to say whether the cost
/// coverage of a period is complete.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SaleCostSummary {
    pub cogs_paise: i128,
    pub unknown_cost_milli: i128,
}

pub(crate) fn now(db: &Connection) -> Result<String, StoreError> {
    Ok(
        db.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
            r.get(0)
        })?,
    )
}

pub(crate) fn today(db: &Connection) -> Result<String, StoreError> {
    Ok(db.query_row("SELECT date('now','+330 minutes')", [], |r| r.get(0))?)
}

/// Asia/Kolkata business date of a UTC timestamp. Every report boundary and
/// every cost event uses this, never the host's local date.
pub(crate) fn business_day(db: &Connection, timestamp: &str) -> Result<String, StoreError> {
    Ok(db.query_row("SELECT date(?1,'+330 minutes')", [timestamp], |r| r.get(0))?)
}

pub(crate) fn valid_date(db: &Connection, value: &str) -> Result<bool, StoreError> {
    if value.len() != 10
        || !value.bytes().enumerate().all(|(i, b)| {
            if i == 4 || i == 7 {
                b == b'-'
            } else {
                b.is_ascii_digit()
            }
        })
    {
        return Ok(false);
    }
    let canonical: Option<String> =
        db.query_row("SELECT date(?1,'+0 days')", [value], |r| r.get(0))?;
    Ok(canonical.as_deref() == Some(value))
}

pub(crate) fn valid_range(db: &Connection, from: &str, to: &str) -> Result<(), StoreError> {
    if !valid_date(db, from)? || !valid_date(db, to)? || from > to {
        return Err(StoreError::InvalidReport);
    }
    Ok(())
}

fn short_text(value: &str, max: usize) -> bool {
    value.len() <= max * 4 && value.chars().count() <= max && !value.chars().any(char::is_control)
}

fn optional_text(value: &Option<String>, max: usize) -> Result<String, StoreError> {
    match value {
        Some(v) => {
            if !short_text(v, max) {
                return Err(StoreError::InvalidExpense);
            }
            Ok(v.trim().to_string())
        }
        None => Ok(String::new()),
    }
}

fn payment_account(method: &str) -> Result<&'static str, StoreError> {
    match method {
        "cash" => Ok("cash"),
        "upi" => Ok("upi_clearing"),
        "bank" => Ok("bank"),
        _ => Err(StoreError::InvalidExpense),
    }
}

/// Cash leg first, contra account second. The contra account is never a
/// profit and loss account: owner money is equity, a deposit is a transfer
/// between books, and unclassified cash is a clearing balance.
fn movement_legs(kind: &str, amount: i64) -> Result<[(&'static str, i64); 2], StoreError> {
    let legs = match kind {
        "opening_balance" => [("cash", amount), ("opening_equity", -amount)],
        "owner_contribution" => [("cash", amount), ("owner_equity", -amount)],
        "owner_withdrawal" => [("owner_drawings", amount), ("cash", -amount)],
        "bank_deposit" => [("bank", amount), ("cash", -amount)],
        "other_cash_in" => [("cash", amount), ("cash_inflow_clearing", -amount)],
        "other_cash_out" => [("cash_inflow_clearing", amount), ("cash", -amount)],
        _ => return Err(StoreError::InvalidCashMovement),
    };
    Ok(legs)
}

/// Cash moving through the drawer is also part of the cashier day, so the
/// Z-report stays the authority for the drawer without a second cash system.
fn drawer_activity(
    db: &Connection,
    session: &Option<Session>,
    operation_id: &str,
    kind: &str,
    delta: i64,
) -> Result<(), StoreError> {
    if delta != 0 {
        crate::payments::activity_at(db, session, operation_id, kind, delta, None)?;
    }
    Ok(())
}

fn post_legs(db: &Connection, operation_id: &str, legs: &[(&str, i64)]) -> Result<(), StoreError> {
    let active: Vec<(&str, i64)> = legs.iter().copied().filter(|(_, n)| *n != 0).collect();
    let total = active
        .iter()
        .try_fold(0i128, |sum, (_, n)| sum.checked_add(*n as i128))
        .ok_or(StoreError::FinancePosting)?;
    if active.len() < 2 || total != 0 {
        return Err(StoreError::FinancePosting);
    }
    for (account, amount) in active {
        let inserted = db.execute(
            "INSERT INTO local_finance_journal(operation_id, account, amount_paise)
             VALUES(?1, ?2, ?3)",
            params![operation_id, account, amount],
        )?;
        if inserted != 1 {
            return Err(StoreError::FinancePosting);
        }
    }
    Ok(())
}

/// An operation id belongs to exactly one domain. Refuse an id another domain
/// already claimed so a retry can never be mistaken for a new posting.
fn claimed_elsewhere(db: &Connection, id: &str) -> Result<bool, StoreError> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM local_invoices WHERE id=?1)
             OR EXISTS(SELECT 1 FROM local_retail_ops WHERE id=?1)
             OR EXISTS(SELECT 1 FROM local_customer_ops WHERE operation_id=?1)
             OR EXISTS(SELECT 1 FROM local_supplier_ops WHERE operation_id=?1)
             OR EXISTS(SELECT 1 FROM local_inventory_events WHERE operation_id=?1)
             OR EXISTS(SELECT 1 FROM local_checkout_canceled WHERE operation_id=?1)
             OR EXISTS(SELECT 1 FROM local_retail_canceled WHERE id=?1)
             OR EXISTS(SELECT 1 FROM local_customer_canceled WHERE operation_id=?1)
             OR EXISTS(SELECT 1 FROM local_supplier_canceled WHERE operation_id=?1)",
        [id],
        |r| r.get(0),
    )?)
}

fn replay<T: DeserializeOwned>(
    db: &Connection,
    id: &str,
    kind: &str,
    request: &str,
) -> Result<Option<T>, StoreError> {
    if !valid_id(id) {
        return Err(StoreError::InvalidExpense);
    }
    let old: Option<(String, String, String)> = db
        .query_row(
            "SELECT kind, request, payload FROM local_finance_ops WHERE operation_id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    if let Some((old_kind, old_request, payload)) = old {
        if old_kind != kind || old_request != request {
            return Err(StoreError::OperationConflict);
        }
        return Ok(Some(serde_json::from_str(&payload)?));
    }
    if claimed_elsewhere(db, id)? {
        return Err(StoreError::OperationConflict);
    }
    Ok(None)
}

fn record(
    db: &Connection,
    id: &str,
    kind: &str,
    request: &str,
    payload: &impl Serialize,
    actor_id: Option<&str>,
    business_date: &str,
) -> Result<(), StoreError> {
    let inserted = db.execute(
        "INSERT INTO local_finance_ops(operation_id, kind, request, payload, actor_id, business_date)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            id,
            kind,
            request,
            serde_json::to_string(payload)?,
            actor_id,
            business_date
        ],
    )?;
    if inserted != 1 {
        return Err(StoreError::FinancePosting);
    }
    Ok(())
}

/// Verify the session (when present) without writing anything, so a replayed
/// operation never appends a second audit row. Trusted storage tests may
/// operate without a session; shipped IPC cannot.
fn verify_permission(
    db: &Connection,
    session: &Option<Session>,
    permission: Permission,
) -> Result<Option<Principal>, StoreError> {
    match session {
        Some(s) => Ok(Some(identity::verify(db, s, permission)?)),
        None => Ok(None),
    }
}

/// Append the audit row for a first, authoritative posting.
fn audit_action(
    db: &Connection,
    session: &Option<Session>,
    actor: Option<&Principal>,
    action: &str,
    target: Option<&str>,
) -> Result<(), StoreError> {
    if let Some(s) = session {
        identity::audit(db, &s.scope, actor, action, target)?;
    }
    Ok(())
}

fn authorize_read(db: &Connection, session: &Option<Session>) -> Result<(), StoreError> {
    if let Some(s) = session {
        identity::verify(db, s, Permission::FinanceRead)?;
    }
    Ok(())
}

/// Costing keys are namespaced by domain so two unrelated operations that
/// happen to share an identifier can never collide in the cost journal.
fn cost_key(domain: &str, id: &str) -> String {
    format!("{domain}:{id}")
}

/// Opening valuation for a database that predates R08.
///
/// The pre-R08 inventory account accumulated every purchase and was never
/// relieved by a sale, so it cannot be used as a carrying value. The opening
/// state is therefore derived from the authoritative purchase history: the
/// weighted average of net goods received (receipts less purchase returns) is
/// applied to the stock actually on hand. Units beyond that history fall back
/// to the catalogue purchase price, and units with neither are recorded as
/// unknown-cost stock, never as zero-cost stock.
fn backfill_opening_costs(db: &Connection) -> Result<(), StoreError> {
    let already_seeded: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM local_cost_journal WHERE operation_id = ?1)
                OR EXISTS(SELECT 1 FROM local_cost_events WHERE operation_id = ?1)",
        [costing::OPENING_OPERATION],
        |r| r.get(0),
    )?;
    if already_seeded {
        return Ok(());
    }
    let day = today(db)?;
    let mut basis: BTreeMap<String, (i128, i128)> = BTreeMap::new();
    {
        let mut query = db.prepare(
            "SELECT product_id, COALESCE(SUM(line_total_paise),0),
                    COALESCE(SUM(quantity_milli - damaged_milli),0)
             FROM local_goods_receipt_lines GROUP BY product_id",
        )?;
        let rows = query.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (product_id, value, quantity) = row?;
            let entry = basis.entry(product_id).or_insert((0, 0));
            entry.0 += value as i128;
            entry.1 += quantity as i128;
        }
    }
    {
        let mut query = db.prepare(
            "SELECT product_id, COALESCE(SUM(line_total_paise),0), COALESCE(SUM(quantity_milli),0)
             FROM local_purchase_return_lines GROUP BY product_id",
        )?;
        let rows = query.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (product_id, value, quantity) = row?;
            let entry = basis.entry(product_id).or_insert((0, 0));
            entry.0 -= value as i128;
            entry.1 -= quantity as i128;
        }
    }
    let mut products: Vec<(String, i64, Option<i64>)> = Vec::new();
    {
        let mut query = db.prepare(
            "SELECT p.id, p.stock_milli, d.purchase_price_paise
             FROM local_products p LEFT JOIN local_product_details d ON d.product_id = p.id
             ORDER BY p.id",
        )?;
        let rows = query.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<i64>>(2)?,
            ))
        })?;
        for row in rows {
            products.push(row?);
        }
    }
    let mut legs = CostLegs::default();
    for (product_id, stock_milli, purchase_price) in products {
        let (net_value, net_quantity) = basis.get(&product_id).copied().unwrap_or((0, 0));
        let purchased = if net_quantity > 0 && net_value >= 0 {
            i64::try_from(net_quantity).map_err(|_| StoreError::InvalidCosting)?
        } else {
            0
        };
        let (known_milli, value_paise) = if purchased > 0 {
            // Only units the purchase history can explain carry a cost.
            let known = stock_milli.min(purchased);
            (
                known,
                costing::allocate(net_value, known as i128, net_quantity)?,
            )
        } else if let Some(price) = purchase_price.filter(|p| *p > 0) {
            if stock_milli > 0 {
                (stock_milli, line_total(stock_milli, price)?)
            } else {
                (0, 0)
            }
        } else {
            (0, 0)
        };
        costing::opening_balance(
            db,
            costing::OPENING_OPERATION,
            &product_id,
            stock_milli,
            known_milli,
            value_paise,
            &day,
            &mut legs,
        )?;
    }
    // One explicit opening entry brings the inventory account to the opening
    // valuation. The offset is opening equity, never profit.
    let purchased: i128 = db.query_row(
        "SELECT COALESCE(SUM(amount_paise),0) FROM local_supplier_journal WHERE account='inventory'",
        [],
        |r| r.get::<_, i64>(0),
    )? as i128;
    legs.opening_equity += purchased;
    costing::post_legs(db, costing::OPENING_OPERATION, &day, &legs)?;
    Ok(())
}

pub(crate) fn migrate(tx: &Transaction<'_>) -> Result<(), StoreError> {
    let tables_exist: bool = tx.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_finance_ops'
        )",
        [],
        |r| r.get(0),
    )?;
    if !tables_exist {
        tx.execute_batch(include_str!("finance-schema.sql"))?;
    }
    backfill_opening_costs(tx)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Costing hooks. Every stock-changing operation calls exactly one of these in
// the transaction that changed the stock, so the subledger cannot drift.
// ---------------------------------------------------------------------------

/// Relieve the cost of a posted sale. Called after the stock update, so the
/// authoritative on-hand quantity is read from `local_products`.
pub(crate) fn sale_costs(
    db: &Connection,
    invoice_id: &str,
    sold: &[(String, i64)],
    created_at: &str,
) -> Result<SaleCostSummary, StoreError> {
    let day = business_day(db, created_at)?;
    let key = cost_key("sale", invoice_id);
    let mut legs = CostLegs::default();
    let mut summary = SaleCostSummary::default();
    for (product_id, quantity_milli) in sold {
        let on_hand: i64 = db.query_row(
            "SELECT stock_milli FROM local_products WHERE id = ?1",
            [product_id],
            |r| r.get(0),
        )?;
        let applied = costing::sale(
            db,
            &key,
            product_id,
            *quantity_milli,
            &day,
            invoice_id,
            on_hand,
            &mut legs,
        )?;
        summary.cogs_paise += applied.cogs_paise as i128;
        summary.unknown_cost_milli -= applied.unknown_milli as i128;
    }
    costing::post_legs(db, &key, &day, &legs)?;
    Ok(summary)
}

/// Restore the cost of sellable returned units at the original sale's cost.
/// Each entry is `(line_index, product_id, quantity_milli, on_hand_before)`.
pub(crate) fn sales_return_costs(
    db: &Connection,
    operation_id: &str,
    invoice_id: &str,
    restocked: &[(i64, String, i64, i64)],
    created_at: &str,
) -> Result<i128, StoreError> {
    let day = business_day(db, created_at)?;
    let key = cost_key("return", operation_id);
    let mut legs = CostLegs::default();
    for (line_index, product_id, quantity_milli, on_hand_before) in restocked {
        costing::sales_return(
            db,
            &key,
            product_id,
            *quantity_milli,
            &day,
            invoice_id,
            *line_index,
            *on_hand_before,
            &mut legs,
        )?;
    }
    costing::post_legs(db, &key, &day, &legs)?;
    Ok(-legs.cogs)
}

/// Mirror a goods receipt at the purchase-order cost. The authoritative
/// inventory leg is the supplier journal's; this only moves the subledger.
/// Each entry is `(product_id, good_quantity_milli, value_paise, on_hand_before)`.
pub(crate) fn goods_receipt_costs(
    db: &Connection,
    operation_id: &str,
    lines: &[(String, i64, i64, i64)],
    created_at: &str,
) -> Result<(), StoreError> {
    let day = business_day(db, created_at)?;
    let key = cost_key("receipt", operation_id);
    for (product_id, quantity_milli, value_paise, on_hand_before) in lines {
        costing::goods_received(
            db,
            &key,
            product_id,
            *quantity_milli,
            *value_paise,
            &day,
            operation_id,
            *on_hand_before,
        )?;
    }
    Ok(())
}

/// Allocate an invoice-to-receipt variance across the receipt's lines in
/// proportion to their value. The residual from rounding goes to the largest
/// line so the allocated total equals the variance exactly.
pub(crate) fn invoice_variance_costs(
    db: &Connection,
    operation_id: &str,
    receipt_id: &str,
    variance_paise: i64,
    created_at: &str,
) -> Result<(), StoreError> {
    if variance_paise == 0 {
        return Ok(());
    }
    let day = business_day(db, created_at)?;
    let key = cost_key("variance", operation_id);
    let mut lines: Vec<(String, i64)> = Vec::new();
    {
        let mut query = db.prepare(
            "SELECT product_id, line_total_paise FROM local_goods_receipt_lines
             WHERE receipt_id = ?1 ORDER BY line_index",
        )?;
        let rows = query.query_map([receipt_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in rows {
            lines.push(row?);
        }
    }
    let total: i128 = lines.iter().map(|(_, value)| *value as i128).sum();
    let mut legs = CostLegs::default();
    if lines.is_empty() || total <= 0 {
        // Nothing was ever carried for this receipt, so the whole difference
        // is a purchase variance rather than inventory.
        legs.purchase_variance += variance_paise as i128;
        costing::post_legs(db, &key, &day, &legs)?;
        return Ok(());
    }
    let mut shares: Vec<i64> = Vec::with_capacity(lines.len());
    for (_, value) in &lines {
        shares.push(costing::allocate(
            variance_paise as i128,
            *value as i128,
            total,
        )?);
    }
    let allocated: i64 = shares.iter().sum();
    let residual = variance_paise - allocated;
    if residual != 0 {
        let largest = lines
            .iter()
            .enumerate()
            .max_by_key(|(_, (_, value))| *value)
            .map(|(index, _)| index)
            .unwrap_or(0);
        shares[largest] += residual;
    }
    for ((product_id, _), share) in lines.iter().zip(shares) {
        costing::invoice_variance(
            db, &key, product_id, share, &day, receipt_id, false, &mut legs,
        )?;
    }
    costing::post_legs(db, &key, &day, &legs)?;
    Ok(())
}

/// Reverse a previously allocated invoice variance, line for line, including
/// whatever the original operation could not carry in inventory.
pub(crate) fn variance_reversal_costs(
    db: &Connection,
    operation_id: &str,
    target_operation_id: &str,
    created_at: &str,
) -> Result<(), StoreError> {
    let day = business_day(db, created_at)?;
    let target = cost_key("variance", target_operation_id);
    let key = cost_key("variance-reversal", operation_id);
    let mut rows: Vec<(String, i64, Option<String>)> = Vec::new();
    {
        let mut query = db.prepare(
            "SELECT product_id, value_paise, source_id FROM local_cost_events
             WHERE operation_id = ?1 AND kind = 'invoice_variance' ORDER BY sequence",
        )?;
        let mapped = query.query_map([&target], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })?;
        for row in mapped {
            rows.push(row?);
        }
    }
    let mut legs = CostLegs::default();
    if rows.is_empty() {
        // Nothing was carried in the subledger for this variance. Either the
        // receipt had no costed lines, or the entry predates schema v26.
        // The supplier journal still moves the consolidated inventory account,
        // so mirror that movement here and leave the subledger alone.
        let mirrored: i64 = db.query_row(
            "SELECT COALESCE(SUM(amount_paise),0) FROM local_supplier_journal
             WHERE operation_id = ?1 AND account = 'inventory'",
            [target_operation_id],
            |r| r.get(0),
        )?;
        // A variance posted under v26 always leaves a cost journal leg: an
        // inventory leg, a purchase variance leg, or both. A variance with no
        // cost journal leg predates the migration, which absorbed the legacy
        // inventory account into opening equity. Its reversal belongs in the
        // same place; booking it as a purchase variance would report a profit
        // or loss the business never had.
        let costed_before: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_cost_journal WHERE operation_id = ?1)",
            [&target],
            |r| r.get(0),
        )?;
        if costed_before {
            legs.purchase_variance -= mirrored as i128;
        } else {
            legs.opening_equity -= mirrored as i128;
        }
    }
    for (product_id, value_paise, source_id) in rows {
        let receipt = source_id.unwrap_or_default();
        costing::invoice_variance(
            db,
            &key,
            &product_id,
            -value_paise,
            &day,
            &receipt,
            true,
            &mut legs,
        )?;
    }
    costing::post_legs(db, &key, &day, &legs)?;
    Ok(())
}

/// Relieve goods returned to a supplier at the carrying value of the units.
/// Each entry is `(product_id, quantity_milli, goods_value_paise, on_hand_before)`.
pub(crate) fn purchase_return_costs(
    db: &Connection,
    operation_id: &str,
    receipt_id: &str,
    lines: &[(String, i64, i64, i64)],
    tax_relief_paise: i64,
    created_at: &str,
) -> Result<(), StoreError> {
    let day = business_day(db, created_at)?;
    let key = cost_key("purchase-return", operation_id);
    let mut legs = CostLegs::default();
    for (product_id, quantity_milli, goods_value_paise, on_hand_before) in lines {
        costing::purchase_return(
            db,
            &key,
            product_id,
            *quantity_milli,
            *goods_value_paise,
            &day,
            receipt_id,
            *on_hand_before,
            &mut legs,
        )?;
    }
    // The supplier journal credits inventory by goods value plus any
    // proportional input-tax relief recorded on the supplier GST snapshot.
    // Offset that same tax relief here so consolidated inventory agrees with
    // the costing subledger to the single paise.
    legs.purchase_variance -= tax_relief_paise as i128;
    costing::post_legs(db, &key, &day, &legs)?;
    Ok(())
}

/// Record the costing effect of a counted stock correction.
pub(crate) fn stock_adjustment_costs(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    delta_milli: i64,
    on_hand_after_milli: i64,
    created_at: &str,
) -> Result<(), StoreError> {
    let day = business_day(db, created_at)?;
    let key = cost_key("adjust", operation_id);
    let mut legs = CostLegs::default();
    costing::stock_adjustment(
        db,
        &key,
        product_id,
        delta_milli,
        &day,
        on_hand_after_milli,
        &mut legs,
    )?;
    costing::post_legs(db, &key, &day, &legs)?;
    Ok(())
}

/// Record opening stock for newly created or imported products. A purchase
/// price values the opening units; without one the stock is unknown-cost.
pub(crate) fn opening_stock_costs(
    db: &Connection,
    operation_id: &str,
    items: &[(String, i64, Option<i64>)],
    created_at: &str,
) -> Result<(), StoreError> {
    let day = business_day(db, created_at)?;
    let key = cost_key("opening", operation_id);
    let mut legs = CostLegs::default();
    for (product_id, stock_milli, purchase_price) in items {
        let value = match purchase_price {
            Some(price) if *price > 0 && *stock_milli > 0 => line_total(*stock_milli, *price)?,
            _ => 0,
        };
        let known = if value > 0 { *stock_milli } else { 0 };
        costing::opening_balance(
            db,
            &key,
            product_id,
            *stock_milli,
            known,
            value,
            &day,
            &mut legs,
        )?;
    }
    costing::post_legs(db, &key, &day, &legs)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Native operations
// ---------------------------------------------------------------------------

impl Store {
    /// Accounts that can authorise an expense, so the separation-of-duties
    /// rule can be satisfied without exposing the whole staff list. The
    /// native role policy decides who qualifies, never this query.
    pub(crate) fn expense_approvers(&self) -> Result<Vec<ExpenseApprover>, StoreError> {
        let tx = self.0.unchecked_transaction()?;
        if let Some(s) = &self.1 {
            identity::verify(&tx, s, Permission::ManageExpenses)?;
        }
        let business = identity::scope(&tx)?.business_id;
        let mut out = Vec::new();
        {
            let mut query = tx.prepare(
                "SELECT id, username, display_name, role FROM local_principals
                 WHERE business_id = ?1 AND enabled = 1
                 ORDER BY display_name COLLATE NOCASE, id LIMIT 500",
            )?;
            let rows = query.query_map([&business], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })?;
            for row in rows {
                let (id, username, display_name, role) = row?;
                if Role::parse(&role)?.allows(Permission::ManageExpenses) {
                    out.push(ExpenseApprover {
                        id,
                        username,
                        display_name,
                        role,
                    });
                }
            }
        }
        tx.commit()?;
        Ok(out)
    }

    pub(crate) fn post_expense(&mut self, r: PostExpense) -> Result<Expense, StoreError> {
        if !valid_id(&r.operation_id)
            || !EXPENSE_CATEGORIES.contains(&r.category.as_str())
            || !matches!(r.payment_method.as_str(), "cash" | "upi" | "bank")
            || !(1..=MAX_VALUE).contains(&r.amount_paise)
            || !identity::text(&r.description, 500)
            || !valid_date(&self.0, &r.expense_date)?
            || r.reference.as_ref().is_some_and(|v| !short_text(v, 120))
            || r.attachment_reference
                .as_ref()
                .is_some_and(|v| !short_text(v, 200))
            || r.attachment_note
                .as_ref()
                .is_some_and(|v| !short_text(v, 500))
            || r.authorized_by.as_ref().is_some_and(|v| !valid_id(v))
        {
            return Err(StoreError::InvalidExpense);
        }
        let reference = optional_text(&r.reference, 120)?;
        let attachment_reference = optional_text(&r.attachment_reference, 200)?;
        let attachment_note = optional_text(&r.attachment_note, 500)?;
        let raw = serde_json::to_string(&r)?;
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = verify_permission(&tx, &self.1, Permission::ManageExpenses)?;
        if let Some(old) = replay::<Expense>(&tx, &r.operation_id, "expense.posted", &raw)? {
            return Ok(old);
        }
        audit_action(
            &tx,
            &self.1,
            actor.as_ref(),
            "expense.posted",
            Some(&r.operation_id),
        )?;
        let created_by = actor.as_ref().map(|p| p.id.clone());
        let authorized_by = match (&r.authorized_by, &actor) {
            (Some(id), _) => {
                let row: Option<(String, bool, String)> = tx
                    .query_row(
                        "SELECT role, enabled, business_id FROM local_principals WHERE id=?1",
                        [id],
                        |q| Ok((q.get(0)?, q.get(1)?, q.get(2)?)),
                    )
                    .optional()?;
                let (role, enabled, business) = row.ok_or(StoreError::Forbidden)?;
                let role = Role::parse(&role)?;
                if !enabled
                    || !role.allows(Permission::ManageExpenses)
                    || Some(&business) != self.1.as_ref().map(|s| &s.scope.business_id)
                {
                    return Err(StoreError::Forbidden);
                }
                // Separation of duties: only the owner may authorise their own
                // expense; anyone else needs a second person with the right.
                if created_by.as_deref() == Some(id.as_str()) && role != Role::Owner {
                    return Err(StoreError::Forbidden);
                }
                Some(id.clone())
            }
            (None, Some(p)) => {
                if p.role != Role::Owner {
                    return Err(StoreError::Forbidden);
                }
                Some(p.id.clone())
            }
            (None, None) => None,
        };
        if !reference.is_empty()
            && tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM local_expenses
                 WHERE expense_date=?1 AND category=?2 AND amount_paise=?3
                   AND payment_method=?4 AND reference=?5)",
                params![
                    r.expense_date,
                    r.category,
                    r.amount_paise,
                    r.payment_method,
                    reference
                ],
                |q| q.get::<_, bool>(0),
            )?
        {
            return Err(StoreError::DuplicateExpense);
        }
        let created_at = now(&tx)?;
        let expense = Expense {
            id: r.operation_id.clone(),
            expense_date: r.expense_date.clone(),
            category: r.category.clone(),
            classification: if is_capital(&r.category) {
                "capital".into()
            } else {
                "operating".into()
            },
            amount_paise: r.amount_paise,
            description: r.description.trim().to_string(),
            payment_method: r.payment_method.clone(),
            reference,
            attachment_reference,
            attachment_note,
            created_by: created_by.clone(),
            authorized_by,
            created_at,
            reversed_by: None,
            reversed_at: None,
            reversal_reason: None,
        };
        record(
            &tx,
            &r.operation_id,
            "expense.posted",
            &raw,
            &expense,
            created_by.as_deref(),
            &r.expense_date,
        )?;
        let inserted = tx.execute(
            "INSERT INTO local_expenses(
                id, expense_date, category, amount_paise, description, payment_method,
                reference, attachment_reference, attachment_note, created_by, authorized_by
             ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                expense.id,
                expense.expense_date,
                expense.category,
                expense.amount_paise,
                expense.description,
                expense.payment_method,
                expense.reference,
                expense.attachment_reference,
                expense.attachment_note,
                expense.created_by,
                expense.authorized_by
            ],
        )?;
        if inserted != 1 {
            return Err(StoreError::InvalidExpense);
        }
        let debit = if is_capital(&r.category) {
            "capital_assets"
        } else {
            "operating_expense"
        };
        post_legs(
            &tx,
            &r.operation_id,
            &[
                (debit, r.amount_paise),
                (payment_account(&r.payment_method)?, -r.amount_paise),
            ],
        )?;
        if r.payment_method == "cash" {
            drawer_activity(
                &tx,
                &self.1,
                &r.operation_id,
                "cash_expense",
                -r.amount_paise,
            )?;
        }
        tx.commit()?;
        Ok(expense)
    }

    pub(crate) fn reverse_expense(
        &mut self,
        r: ReverseExpense,
    ) -> Result<ExpenseReversal, StoreError> {
        if !valid_id(&r.operation_id) || !valid_id(&r.expense_id) || !identity::text(&r.reason, 500)
        {
            return Err(StoreError::InvalidExpense);
        }
        let raw = serde_json::to_string(&r)?;
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = verify_permission(&tx, &self.1, Permission::ReverseExpenses)?;
        if let Some(old) =
            replay::<ExpenseReversal>(&tx, &r.operation_id, "expense.reversed", &raw)?
        {
            return Ok(old);
        }
        audit_action(
            &tx,
            &self.1,
            actor.as_ref(),
            "expense.reversed",
            Some(&r.operation_id),
        )?;
        let original: Option<(String, String, i64, String)> = tx
            .query_row(
                "SELECT expense_date, category, amount_paise, payment_method
                 FROM local_expenses WHERE id=?1",
                [&r.expense_id],
                |q| Ok((q.get(0)?, q.get(1)?, q.get(2)?, q.get(3)?)),
            )
            .optional()?;
        let (expense_date, category, amount_paise, payment_method) =
            original.ok_or(StoreError::ExpenseMissing)?;
        if tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_expense_reversals WHERE expense_id=?1)",
            [&r.expense_id],
            |q| q.get::<_, bool>(0),
        )? {
            return Err(StoreError::ExpenseReversed);
        }
        let actor_id = actor.as_ref().map(|p| p.id.clone());
        let reversal = ExpenseReversal {
            operation_id: r.operation_id.clone(),
            expense_id: r.expense_id.clone(),
            expense_date: expense_date.clone(),
            category: category.clone(),
            amount_paise,
            payment_method: payment_method.clone(),
            reason: r.reason.trim().to_string(),
            actor_id: actor_id.clone(),
            created_at: now(&tx)?,
        };
        record(
            &tx,
            &r.operation_id,
            "expense.reversed",
            &raw,
            &reversal,
            actor_id.as_deref(),
            &expense_date,
        )?;
        let inserted = tx.execute(
            "INSERT INTO local_expense_reversals(operation_id, expense_id, reason, actor_id)
             VALUES(?1, ?2, ?3, ?4)",
            params![r.operation_id, r.expense_id, reversal.reason, actor_id],
        )?;
        if inserted != 1 {
            return Err(StoreError::InvalidExpense);
        }
        let debit = if is_capital(&category) {
            "capital_assets"
        } else {
            "operating_expense"
        };
        post_legs(
            &tx,
            &r.operation_id,
            &[
                (debit, -amount_paise),
                (payment_account(&payment_method)?, amount_paise),
            ],
        )?;
        if payment_method == "cash" {
            drawer_activity(
                &tx,
                &self.1,
                &r.operation_id,
                "expense_reversal",
                amount_paise,
            )?;
        }
        tx.commit()?;
        Ok(reversal)
    }

    pub(crate) fn list_expenses(&self, from: &str, to: &str) -> Result<Vec<Expense>, StoreError> {
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize_read(&tx, &self.1)?;
        let mut query = tx.prepare(
            "SELECT e.id, e.expense_date, e.category, e.amount_paise, e.description,
                    e.payment_method, e.reference, e.attachment_reference, e.attachment_note,
                    e.created_by, e.authorized_by, e.created_at,
                    v.operation_id, v.reason, v.created_at
             FROM local_expenses e
             LEFT JOIN local_expense_reversals v ON v.expense_id = e.id
             WHERE e.expense_date >= ?1 AND e.expense_date <= ?2
             ORDER BY e.expense_date, e.created_at, e.id
             LIMIT 5000",
        )?;
        let rows = query.query_map(params![from, to], |r| {
            let category: String = r.get(2)?;
            Ok(Expense {
                id: r.get(0)?,
                expense_date: r.get(1)?,
                classification: if is_capital(&category) {
                    "capital".into()
                } else {
                    "operating".into()
                },
                category,
                amount_paise: r.get(3)?,
                description: r.get(4)?,
                payment_method: r.get(5)?,
                reference: r.get(6)?,
                attachment_reference: r.get(7)?,
                attachment_note: r.get(8)?,
                created_by: r.get(9)?,
                authorized_by: r.get(10)?,
                created_at: r.get(11)?,
                reversed_by: r.get(12)?,
                reversal_reason: r.get(13)?,
                reversed_at: r.get(14)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub(crate) fn post_cash_movement(
        &mut self,
        r: PostCashMovement,
    ) -> Result<CashMovement, StoreError> {
        if !valid_id(&r.operation_id)
            || !CASH_MOVEMENT_KINDS.contains(&r.kind.as_str())
            || !(1..=MAX_VALUE).contains(&r.amount_paise)
            || !identity::text(&r.reason, 300)
            || !valid_date(&self.0, &r.movement_date)?
            || r.reference.as_ref().is_some_and(|v| !short_text(v, 120))
        {
            return Err(StoreError::InvalidCashMovement);
        }
        let reference = optional_text(&r.reference, 120)?;
        let legs = movement_legs(&r.kind, r.amount_paise)?;
        let raw = serde_json::to_string(&r)?;
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = verify_permission(&tx, &self.1, Permission::ManageCashbook)?;
        if let Some(old) =
            replay::<CashMovement>(&tx, &r.operation_id, "cash_movement.posted", &raw)?
        {
            return Ok(old);
        }
        audit_action(
            &tx,
            &self.1,
            actor.as_ref(),
            "cash_movement.posted",
            Some(&r.operation_id),
        )?;
        if OWNER_ONLY_MOVEMENTS.contains(&r.kind.as_str())
            && actor.as_ref().is_some_and(|p| p.role != Role::Owner)
        {
            return Err(StoreError::Forbidden);
        }
        if r.kind == "opening_balance"
            && tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM local_cash_movements WHERE kind='opening_balance')",
                [],
                |q| q.get::<_, bool>(0),
            )?
        {
            return Err(StoreError::OpeningBalanceExists);
        }
        let actor_id = actor.as_ref().map(|p| p.id.clone());
        let movement = CashMovement {
            id: r.operation_id.clone(),
            movement_date: r.movement_date.clone(),
            kind: r.kind.clone(),
            direction: if legs[0].0 == "cash" { "in" } else { "out" }.into(),
            amount_paise: r.amount_paise,
            reason: r.reason.trim().to_string(),
            reference,
            actor_id: actor_id.clone(),
            created_at: now(&tx)?,
        };
        record(
            &tx,
            &r.operation_id,
            "cash_movement.posted",
            &raw,
            &movement,
            actor_id.as_deref(),
            &r.movement_date,
        )?;
        let inserted = tx.execute(
            "INSERT INTO local_cash_movements(
                id, movement_date, kind, amount_paise, reason, reference, actor_id
             ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                movement.id,
                movement.movement_date,
                movement.kind,
                movement.amount_paise,
                movement.reason,
                movement.reference,
                movement.actor_id
            ],
        )?;
        if inserted != 1 {
            return Err(StoreError::InvalidCashMovement);
        }
        post_legs(&tx, &r.operation_id, &legs)?;
        let (kind, delta) = if legs[0].0 == "cash" {
            ("cash_inflow", r.amount_paise)
        } else {
            ("cash_outflow", -r.amount_paise)
        };
        drawer_activity(&tx, &self.1, &r.operation_id, kind, delta)?;
        tx.commit()?;
        Ok(movement)
    }

    pub(crate) fn list_cash_movements(
        &self,
        from: &str,
        to: &str,
    ) -> Result<Vec<CashMovement>, StoreError> {
        valid_range(&self.0, from, to)?;
        let tx = self.0.unchecked_transaction()?;
        authorize_read(&tx, &self.1)?;
        let mut query = tx.prepare(
            "SELECT id, movement_date, kind, amount_paise, reason, reference, actor_id, created_at
             FROM local_cash_movements
             WHERE movement_date >= ?1 AND movement_date <= ?2
             ORDER BY movement_date, created_at, id
             LIMIT 5000",
        )?;
        let rows = query.query_map(params![from, to], |r| {
            let kind: String = r.get(2)?;
            Ok(CashMovement {
                id: r.get(0)?,
                movement_date: r.get(1)?,
                direction: if matches!(
                    kind.as_str(),
                    "opening_balance" | "owner_contribution" | "other_cash_in"
                ) {
                    "in".into()
                } else {
                    "out".into()
                },
                kind,
                amount_paise: r.get(3)?,
                reason: r.get(4)?,
                reference: r.get(5)?,
                actor_id: r.get(6)?,
                created_at: r.get(7)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub(crate) fn post_opening_cost(
        &mut self,
        r: PostOpeningCost,
    ) -> Result<OpeningCost, StoreError> {
        if !valid_id(&r.operation_id)
            || !valid_id(&r.product_id)
            || !(1..=MAX_VALUE).contains(&r.quantity_milli)
            || !(0..=MAX_VALUE).contains(&r.unit_cost_paise)
            || !identity::text(&r.reason, 300)
            || !valid_date(&self.0, &r.effective_date)?
        {
            return Err(StoreError::InvalidCosting);
        }
        let raw = serde_json::to_string(&r)?;
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = verify_permission(&tx, &self.1, Permission::ValueInventory)?;
        if let Some(old) = replay::<OpeningCost>(&tx, &r.operation_id, "opening_cost.posted", &raw)?
        {
            return Ok(old);
        }
        audit_action(
            &tx,
            &self.1,
            actor.as_ref(),
            "opening_cost.posted",
            Some(&r.operation_id),
        )?;
        if !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_products WHERE id=?1)",
            [&r.product_id],
            |q| q.get::<_, bool>(0),
        )? {
            return Err(StoreError::ProductMissing);
        }
        let state = costing::read_state(&tx, &r.product_id)?.unwrap_or_default();
        if r.quantity_milli > state.unknown_milli {
            return Err(StoreError::NoUnknownStock);
        }
        let key = cost_key("opening-cost", &r.operation_id);
        let mut legs = CostLegs::default();
        let applied = costing::opening_cost(
            &tx,
            &key,
            &r.product_id,
            r.quantity_milli,
            r.unit_cost_paise,
            &r.effective_date,
            &mut legs,
        )?;
        let actor_id = actor.as_ref().map(|p| p.id.clone());
        let result = OpeningCost {
            operation_id: r.operation_id.clone(),
            product_id: r.product_id.clone(),
            quantity_milli: r.quantity_milli,
            unit_cost_paise: r.unit_cost_paise,
            value_paise: applied.value_paise,
            effective_date: r.effective_date.clone(),
            reason: r.reason.trim().to_string(),
            actor_id: actor_id.clone(),
            created_at: now(&tx)?,
        };
        record(
            &tx,
            &r.operation_id,
            "opening_cost.posted",
            &raw,
            &result,
            actor_id.as_deref(),
            &r.effective_date,
        )?;
        costing::post_legs(&tx, &key, &r.effective_date, &legs)?;
        tx.commit()?;
        Ok(result)
    }
}

#[cfg(test)]
#[path = "finance_tests.rs"]
mod tests;
