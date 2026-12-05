//! Weighted-average inventory costing.
//!
//! One write path (`commit`) records every change to the carrying value of a
//! product, so the append-only `local_cost_events` ledger and the materialised
//! `local_inventory_cost` state can never disagree. Historical cost is never
//! rewritten: a sale is relieved at the average cost that was on hand when it
//! happened, a sales return restores exactly what that sale relieved, and a
//! later purchase price only ever values units whose cost was unknown.
//!
//! Rounding: every proportional allocation is half-up on the magnitude and
//! keeps the sign of the value being allocated. All arithmetic is integer;
//! `i128` carries the intermediate product so a 9e12 paise value times a
//! 9e12 milli quantity cannot overflow.
use crate::{billing::line_total, catalog::MAX_VALUE, StoreError};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::BTreeMap;

/// Operation identifier of the single opening-balance entry the v25 -> v26
/// migration writes. It is not a finance operation row: the migration runs
/// inside the schema transaction and must not depend on a session.
pub(crate) const OPENING_OPERATION: &str = "migration-v26-opening";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CostKind {
    OpeningBalance,
    GoodsReceived,
    InvoiceVariance,
    VarianceReversal,
    PurchaseReturn,
    Sale,
    SalesReturn,
    StockAdjustment,
    OpeningCost,
}

impl CostKind {
    pub(crate) fn key(&self) -> &'static str {
        match self {
            Self::OpeningBalance => "opening_balance",
            Self::GoodsReceived => "goods_received",
            Self::InvoiceVariance => "invoice_variance",
            Self::VarianceReversal => "variance_reversal",
            Self::PurchaseReturn => "purchase_return",
            Self::Sale => "sale",
            Self::SalesReturn => "sales_return",
            Self::StockAdjustment => "stock_adjustment",
            Self::OpeningCost => "opening_cost",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct CostState {
    pub on_hand_milli: i64,
    pub known_milli: i64,
    pub unknown_milli: i64,
    pub value_paise: i128,
}

/// What one event did, in the units the ledger stores.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Applied {
    pub quantity_milli: i64,
    pub known_milli: i64,
    pub unknown_milli: i64,
    pub value_paise: i64,
    pub cogs_paise: i64,
}

/// Costing legs for one operation, accumulated across its products and posted
/// once so an operation never leaves a half-written entry. The inventory leg
/// is always the negative of the other four.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct CostLegs {
    pub cogs: i128,
    pub inventory_adjustment: i128,
    pub purchase_variance: i128,
    pub opening_equity: i128,
}

impl CostLegs {
    pub(crate) fn inventory(&self) -> i128 {
        -(self.cogs + self.inventory_adjustment + self.purchase_variance + self.opening_equity)
    }
}

/// Half-up allocation of `value` for `part` of `total`, sign preserved.
pub(crate) fn allocate(value: i128, part: i128, total: i128) -> Result<i64, StoreError> {
    if total <= 0 || part == 0 {
        return Ok(0);
    }
    let product = value.checked_mul(part).ok_or(StoreError::InvalidCosting)?;
    let rounded = if product >= 0 {
        (product + total / 2) / total
    } else {
        (product - total / 2) / total
    };
    i64::try_from(rounded).map_err(|_| StoreError::InvalidCosting)
}

fn bounded(value: i128) -> Result<i64, StoreError> {
    if value < -(MAX_VALUE as i128) || value > MAX_VALUE as i128 {
        return Err(StoreError::InvalidCosting);
    }
    Ok(value as i64)
}

pub(crate) fn read_state(
    db: &Connection,
    product_id: &str,
) -> Result<Option<CostState>, StoreError> {
    let row: Option<(i64, i64, i64, i64)> = db
        .query_row(
            "SELECT on_hand_milli, known_milli, unknown_milli, value_paise
             FROM local_inventory_cost WHERE product_id = ?1",
            [product_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    Ok(row.map(|(on_hand, known, unknown, value)| CostState {
        on_hand_milli: on_hand,
        known_milli: known,
        unknown_milli: unknown,
        value_paise: value as i128,
    }))
}

/// Current state, or a state reconstructed from the authoritative stock when a
/// product predates a costing row. Reconstructed units are unknown-cost: the
/// system never invents a cost it cannot trace.
fn state_or_reconstruct(
    db: &Connection,
    product_id: &str,
    on_hand_before_milli: i64,
) -> Result<CostState, StoreError> {
    if let Some(state) = read_state(db, product_id)? {
        return Ok(state);
    }
    if on_hand_before_milli < 0 || on_hand_before_milli > MAX_VALUE {
        return Err(StoreError::InvalidCosting);
    }
    Ok(CostState {
        on_hand_milli: on_hand_before_milli,
        known_milli: 0,
        unknown_milli: on_hand_before_milli,
        value_paise: 0,
    })
}

fn write_state(db: &Connection, product_id: &str, next: &CostState) -> Result<(), StoreError> {
    if next.on_hand_milli < 0
        || next.known_milli < 0
        || next.unknown_milli < 0
        || next.known_milli + next.unknown_milli != next.on_hand_milli
        || next.value_paise < 0
    {
        return Err(StoreError::InvalidCosting);
    }
    let value = bounded(next.value_paise)?;
    let changed = db.execute(
        "UPDATE local_inventory_cost
         SET on_hand_milli = ?1, known_milli = ?2, unknown_milli = ?3, value_paise = ?4,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE product_id = ?5",
        params![
            next.on_hand_milli,
            next.known_milli,
            next.unknown_milli,
            value,
            product_id
        ],
    )?;
    if changed == 0 {
        let inserted = db.execute(
            "INSERT INTO local_inventory_cost(
                product_id, on_hand_milli, known_milli, unknown_milli, value_paise
             ) VALUES(?1, ?2, ?3, ?4, ?5)",
            params![
                product_id,
                next.on_hand_milli,
                next.known_milli,
                next.unknown_milli,
                value
            ],
        )?;
        if inserted != 1 {
            return Err(StoreError::InvalidCosting);
        }
    }
    Ok(())
}

/// Single write path: append the event, then publish the state it produced.
#[allow(clippy::too_many_arguments)]
fn commit(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    kind: CostKind,
    business_date: &str,
    source_id: Option<&str>,
    line_index: Option<i64>,
    applied: Applied,
    next: &CostState,
) -> Result<(), StoreError> {
    let inserted = db.execute(
        "INSERT INTO local_cost_events(
            operation_id, product_id, kind, business_date, quantity_milli, known_milli,
            unknown_milli, value_paise, cogs_paise, source_id, line_index
         ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            operation_id,
            product_id,
            kind.key(),
            business_date,
            applied.quantity_milli,
            applied.known_milli,
            applied.unknown_milli,
            applied.value_paise,
            applied.cogs_paise,
            source_id,
            line_index
        ],
    )?;
    if inserted != 1 {
        return Err(StoreError::InvalidCosting);
    }
    write_state(db, product_id, next)
}

fn leg(
    db: &Connection,
    operation_id: &str,
    business_date: &str,
    account: &str,
    amount: i128,
) -> Result<(), StoreError> {
    if amount == 0 {
        return Ok(());
    }
    let inserted = db.execute(
        "INSERT INTO local_cost_journal(operation_id, business_date, account, amount_paise)
         VALUES(?1, ?2, ?3, ?4)",
        params![operation_id, business_date, account, bounded(amount)?],
    )?;
    if inserted != 1 {
        return Err(StoreError::InvalidCosting);
    }
    Ok(())
}

/// Post the aggregated costing legs of one operation. Every account is written
/// at most once per operation, and the entry always balances.
pub(crate) fn post_legs(
    db: &Connection,
    operation_id: &str,
    business_date: &str,
    legs: &CostLegs,
) -> Result<(), StoreError> {
    leg(db, operation_id, business_date, "cogs", legs.cogs)?;
    leg(
        db,
        operation_id,
        business_date,
        "inventory_adjustment",
        legs.inventory_adjustment,
    )?;
    leg(
        db,
        operation_id,
        business_date,
        "purchase_variance",
        legs.purchase_variance,
    )?;
    leg(
        db,
        operation_id,
        business_date,
        "opening_equity",
        legs.opening_equity,
    )?;
    leg(
        db,
        operation_id,
        business_date,
        "inventory",
        legs.inventory(),
    )?;
    Ok(())
}

/// Set the opening carrying value of a product. Only the migration, the CSV
/// import and product creation use it; it never runs for a product that
/// already has costing history.
pub(crate) fn opening_balance(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    on_hand_milli: i64,
    known_milli: i64,
    value_paise: i64,
    business_date: &str,
    legs: &mut CostLegs,
) -> Result<(), StoreError> {
    if on_hand_milli < 0
        || known_milli < 0
        || known_milli > on_hand_milli
        || value_paise < 0
        || value_paise > MAX_VALUE
    {
        return Err(StoreError::InvalidCosting);
    }
    if on_hand_milli == 0 && value_paise == 0 {
        // Nothing to record: a product with no stock and no value has no
        // costing history, and the event ledger refuses an all-zero row.
        return Ok(());
    }
    if read_state(db, product_id)?.is_some() {
        // An opening balance is written once per product. A second one would
        // replace the carrying value instead of adding to it, and the replay
        // of the event ledger would no longer equal the published state.
        return Err(StoreError::InvalidCosting);
    }
    let next = CostState {
        on_hand_milli,
        known_milli,
        unknown_milli: on_hand_milli - known_milli,
        value_paise: value_paise as i128,
    };
    let applied = Applied {
        quantity_milli: on_hand_milli,
        known_milli,
        unknown_milli: on_hand_milli - known_milli,
        value_paise,
        cogs_paise: 0,
    };
    commit(
        db,
        operation_id,
        product_id,
        CostKind::OpeningBalance,
        business_date,
        None,
        None,
        applied,
        &next,
    )?;
    legs.opening_equity -= value_paise as i128;
    Ok(())
}

/// Goods received into stock at the purchase-order cost. The authoritative
/// inventory leg is already in the supplier journal; this mirrors it.
#[allow(clippy::too_many_arguments)]
pub(crate) fn goods_received(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    quantity_milli: i64,
    value_paise: i64,
    business_date: &str,
    receipt_id: &str,
    on_hand_before_milli: i64,
) -> Result<(), StoreError> {
    if quantity_milli <= 0 || value_paise < 0 {
        return Err(StoreError::InvalidCosting);
    }
    let state = state_or_reconstruct(db, product_id, on_hand_before_milli)?;
    if state.on_hand_milli != on_hand_before_milli {
        return Err(StoreError::InvalidCosting);
    }
    let next = CostState {
        on_hand_milli: state.on_hand_milli + quantity_milli,
        known_milli: state.known_milli + quantity_milli,
        unknown_milli: state.unknown_milli,
        value_paise: state.value_paise + value_paise as i128,
    };
    if next.on_hand_milli > MAX_VALUE {
        return Err(StoreError::InvalidCosting);
    }
    let applied = Applied {
        quantity_milli,
        known_milli: quantity_milli,
        unknown_milli: 0,
        value_paise,
        cogs_paise: 0,
    };
    commit(
        db,
        operation_id,
        product_id,
        CostKind::GoodsReceived,
        business_date,
        Some(receipt_id),
        None,
        applied,
        &next,
    )
}

/// Invoice-to-receipt variance. Value only: the units were already counted.
/// Inventory can never be carried below zero, so whatever part of a price
/// reduction the remaining stock cannot absorb becomes a purchase variance
/// instead of a negative carrying value.
#[allow(clippy::too_many_arguments)]
pub(crate) fn invoice_variance(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    value_paise: i64,
    business_date: &str,
    receipt_id: &str,
    reversal: bool,
    legs: &mut CostLegs,
) -> Result<(), StoreError> {
    if value_paise == 0 {
        return Ok(());
    }
    // Reconstruct against the authoritative stock: a variance never moves a
    // quantity, so inventing an on-hand of zero here would publish a state row
    // that disagrees with the product and fail the next stock movement.
    let on_hand: i64 = db.query_row(
        "SELECT stock_milli FROM local_products WHERE id = ?1",
        [product_id],
        |r| r.get(0),
    )?;
    let state = state_or_reconstruct(db, product_id, on_hand)?;
    if state.on_hand_milli != on_hand {
        return Err(StoreError::InvalidCosting);
    }
    // The cast is parenthesised: rustfmt reads `x as i128 < 0` as generic
    // arguments and refuses to parse the module, which fails `cargo fmt`.
    let applied = if state.value_paise + (value_paise as i128) < 0 {
        -(state.value_paise as i64)
    } else {
        value_paise
    };
    if applied == 0 {
        // The subledger carries nothing for this product, so the whole
        // difference is a purchase variance. The event ledger refuses an
        // all-zero row, and there is no carrying value to move.
        legs.purchase_variance += value_paise as i128;
        return Ok(());
    }
    let next = CostState {
        value_paise: state.value_paise + applied as i128,
        ..state
    };
    let event = Applied {
        quantity_milli: 0,
        known_milli: 0,
        unknown_milli: 0,
        value_paise: applied,
        cogs_paise: 0,
    };
    let kind = if reversal {
        CostKind::VarianceReversal
    } else {
        CostKind::InvoiceVariance
    };
    commit(
        db,
        operation_id,
        product_id,
        kind,
        business_date,
        Some(receipt_id),
        None,
        event,
        &next,
    )?;
    // `value_paise` is what the supplier journal already booked; `applied` is
    // what the subledger could carry. The difference is the variance leg.
    legs.purchase_variance += (value_paise - applied) as i128;
    Ok(())
}

/// Goods sent back to a supplier. The payable side is the supplier's price;
/// inventory is relieved at the carrying value of the units, and the
/// difference is a purchase-return variance rather than a silent rewrite of
/// the average cost.
#[allow(clippy::too_many_arguments)]
pub(crate) fn purchase_return(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    quantity_milli: i64,
    goods_value_paise: i64,
    business_date: &str,
    receipt_id: &str,
    on_hand_before_milli: i64,
    legs: &mut CostLegs,
) -> Result<(), StoreError> {
    if quantity_milli <= 0 || goods_value_paise < 0 {
        return Err(StoreError::InvalidCosting);
    }
    let state = state_or_reconstruct(db, product_id, on_hand_before_milli)?;
    if state.on_hand_milli != on_hand_before_milli || quantity_milli > state.on_hand_milli {
        return Err(StoreError::InvalidCosting);
    }
    let known_returned = quantity_milli.min(state.known_milli);
    let unknown_returned = quantity_milli - known_returned;
    let carrying = allocate(
        state.value_paise,
        known_returned as i128,
        state.known_milli as i128,
    )?;
    let next = CostState {
        on_hand_milli: state.on_hand_milli - quantity_milli,
        known_milli: state.known_milli - known_returned,
        unknown_milli: state.unknown_milli - unknown_returned,
        value_paise: state.value_paise - carrying as i128,
    };
    let applied = Applied {
        quantity_milli: -quantity_milli,
        known_milli: -known_returned,
        unknown_milli: -unknown_returned,
        value_paise: -carrying,
        cogs_paise: 0,
    };
    commit(
        db,
        operation_id,
        product_id,
        CostKind::PurchaseReturn,
        business_date,
        Some(receipt_id),
        None,
        applied,
        &next,
    )?;
    // The supplier journal already credited inventory at the supplier's price.
    // This leg brings the account back to the carrying value that was relieved.
    legs.purchase_variance -= (goods_value_paise - carrying) as i128;
    Ok(())
}

/// Relieve stock for a sale at the average cost on hand. Units whose cost was
/// never known are sold with an explicit zero-cost flag, never a silent zero.
#[allow(clippy::too_many_arguments)]
pub(crate) fn sale(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    quantity_milli: i64,
    business_date: &str,
    invoice_id: &str,
    on_hand_after_milli: i64,
    legs: &mut CostLegs,
) -> Result<Applied, StoreError> {
    if quantity_milli <= 0 {
        return Err(StoreError::InvalidCosting);
    }
    let before = on_hand_after_milli
        .checked_add(quantity_milli)
        .ok_or(StoreError::InvalidCosting)?;
    let state = state_or_reconstruct(db, product_id, before)?;
    // The costing subledger and the authoritative stock must agree before a
    // sale relieves anything; drift fails the transaction instead of silently
    // relieving a quantity the product never had.
    if state.on_hand_milli != before || quantity_milli > state.on_hand_milli {
        return Err(StoreError::InvalidCosting);
    }
    let known_sold = quantity_milli.min(state.known_milli);
    let unknown_sold = quantity_milli - known_sold;
    let cogs = allocate(
        state.value_paise,
        known_sold as i128,
        state.known_milli as i128,
    )?;
    let next = CostState {
        on_hand_milli: state.on_hand_milli - quantity_milli,
        known_milli: state.known_milli - known_sold,
        unknown_milli: state.unknown_milli - unknown_sold,
        value_paise: state.value_paise - cogs as i128,
    };
    let applied = Applied {
        quantity_milli: -quantity_milli,
        known_milli: -known_sold,
        unknown_milli: -unknown_sold,
        value_paise: -cogs,
        cogs_paise: cogs,
    };
    commit(
        db,
        operation_id,
        product_id,
        CostKind::Sale,
        business_date,
        Some(invoice_id),
        None,
        applied,
        &next,
    )?;
    legs.cogs += cogs as i128;
    Ok(applied)
}

/// Restore sellable returned units at exactly the cost the original sale
/// relieved. Cumulative restoration is recomputed against the original sale,
/// so repeated partial returns can never restore more than was relieved.
#[allow(clippy::too_many_arguments)]
pub(crate) fn sales_return(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    quantity_milli: i64,
    business_date: &str,
    invoice_id: &str,
    line_index: i64,
    on_hand_before_milli: i64,
    legs: &mut CostLegs,
) -> Result<Applied, StoreError> {
    if quantity_milli <= 0 {
        return Err(StoreError::InvalidCosting);
    }
    let original: Option<(i64, i64, i64)> = db
        .query_row(
            "SELECT quantity_milli, known_milli, cogs_paise FROM local_cost_events
             WHERE kind = 'sale' AND source_id = ?1 AND product_id = ?2
             ORDER BY sequence LIMIT 1",
            params![invoice_id, product_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let (sold_milli, sold_known, sold_cogs) = original.ok_or(StoreError::InvalidCosting)?;
    // A sale event stores its relief as negative quantities.
    let sold_milli = -sold_milli;
    let sold_known = -sold_known;
    if sold_milli <= 0 {
        return Err(StoreError::InvalidCosting);
    }
    let prior: (i64, i64, i64) = db.query_row(
        "SELECT COALESCE(SUM(quantity_milli),0), COALESCE(SUM(known_milli),0),
                COALESCE(SUM(value_paise),0)
         FROM local_cost_events
         WHERE kind = 'sales_return' AND source_id = ?1 AND product_id = ?2",
        params![invoice_id, product_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let cumulative = prior.0 + quantity_milli;
    if cumulative > sold_milli {
        return Err(StoreError::InvalidCosting);
    }
    let target_value = allocate(sold_cogs as i128, cumulative as i128, sold_milli as i128)?;
    let target_known = allocate(sold_known as i128, cumulative as i128, sold_milli as i128)?;
    let restore_value = target_value - prior.2;
    let restore_known = target_known - prior.1;
    if restore_known < 0 || restore_known > quantity_milli || restore_value < 0 {
        return Err(StoreError::InvalidCosting);
    }
    let restore_unknown = quantity_milli - restore_known;
    let state = state_or_reconstruct(db, product_id, on_hand_before_milli)?;
    if state.on_hand_milli != on_hand_before_milli {
        return Err(StoreError::InvalidCosting);
    }
    let next = CostState {
        on_hand_milli: state.on_hand_milli + quantity_milli,
        known_milli: state.known_milli + restore_known,
        unknown_milli: state.unknown_milli + restore_unknown,
        value_paise: state.value_paise + restore_value as i128,
    };
    if next.on_hand_milli > MAX_VALUE {
        return Err(StoreError::InvalidCosting);
    }
    let applied = Applied {
        quantity_milli,
        known_milli: restore_known,
        unknown_milli: restore_unknown,
        value_paise: restore_value,
        cogs_paise: -restore_value,
    };
    commit(
        db,
        operation_id,
        product_id,
        CostKind::SalesReturn,
        business_date,
        Some(invoice_id),
        Some(line_index),
        applied,
        &next,
    )?;
    legs.cogs -= restore_value as i128;
    Ok(applied)
}

/// A counted stock correction. Found units join the pool at the current
/// average; lost units are relieved at it and charged to stock adjustments.
pub(crate) fn stock_adjustment(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    delta_milli: i64,
    business_date: &str,
    on_hand_after_milli: i64,
    legs: &mut CostLegs,
) -> Result<Applied, StoreError> {
    if delta_milli == 0 {
        return Err(StoreError::InvalidCosting);
    }
    let before = on_hand_after_milli
        .checked_sub(delta_milli)
        .ok_or(StoreError::InvalidCosting)?;
    let state = state_or_reconstruct(db, product_id, before)?;
    if state.on_hand_milli != before {
        return Err(StoreError::InvalidCosting);
    }
    let next;
    let applied;
    if delta_milli > 0 {
        let added = allocate(
            state.value_paise,
            delta_milli as i128,
            state.known_milli as i128,
        )?;
        let (known, unknown) = if state.known_milli > 0 {
            (state.known_milli + delta_milli, state.unknown_milli)
        } else {
            (state.known_milli, state.unknown_milli + delta_milli)
        };
        next = CostState {
            on_hand_milli: state.on_hand_milli + delta_milli,
            known_milli: known,
            unknown_milli: unknown,
            value_paise: state.value_paise + added as i128,
        };
        applied = Applied {
            quantity_milli: delta_milli,
            known_milli: known - state.known_milli,
            unknown_milli: unknown - state.unknown_milli,
            value_paise: added,
            cogs_paise: 0,
        };
    } else {
        let lost = -delta_milli;
        if lost > state.on_hand_milli {
            return Err(StoreError::InvalidCosting);
        }
        let known_lost = lost.min(state.known_milli);
        let unknown_lost = lost - known_lost;
        let relieved = allocate(
            state.value_paise,
            known_lost as i128,
            state.known_milli as i128,
        )?;
        next = CostState {
            on_hand_milli: state.on_hand_milli - lost,
            known_milli: state.known_milli - known_lost,
            unknown_milli: state.unknown_milli - unknown_lost,
            value_paise: state.value_paise - relieved as i128,
        };
        applied = Applied {
            quantity_milli: delta_milli,
            known_milli: -known_lost,
            unknown_milli: -unknown_lost,
            value_paise: -relieved,
            cogs_paise: 0,
        };
    }
    if next.on_hand_milli < 0 || next.on_hand_milli > MAX_VALUE {
        return Err(StoreError::InvalidCosting);
    }
    commit(
        db,
        operation_id,
        product_id,
        CostKind::StockAdjustment,
        business_date,
        None,
        None,
        applied,
        &next,
    )?;
    // A found unit is a negative stock adjustment; a lost unit is a positive
    // one. Either way the inventory leg is the negative of this amount.
    legs.inventory_adjustment -= applied.value_paise as i128;
    Ok(applied)
}

/// Value units whose cost was never known. This is the only way a cost can be
/// assigned to stock that already exists, and it can never revalue a unit
/// whose cost is already known.
pub(crate) fn opening_cost(
    db: &Connection,
    operation_id: &str,
    product_id: &str,
    quantity_milli: i64,
    unit_cost_paise: i64,
    business_date: &str,
    legs: &mut CostLegs,
) -> Result<Applied, StoreError> {
    if quantity_milli <= 0 || unit_cost_paise < 0 {
        return Err(StoreError::InvalidCosting);
    }
    let state = state_or_reconstruct(db, product_id, 0)?;
    if quantity_milli > state.unknown_milli {
        return Err(StoreError::InvalidCosting);
    }
    let value =
        line_total(quantity_milli, unit_cost_paise).map_err(|_| StoreError::InvalidCosting)?;
    let next = CostState {
        on_hand_milli: state.on_hand_milli,
        known_milli: state.known_milli + quantity_milli,
        unknown_milli: state.unknown_milli - quantity_milli,
        value_paise: state.value_paise + value as i128,
    };
    let applied = Applied {
        quantity_milli: 0,
        known_milli: quantity_milli,
        unknown_milli: -quantity_milli,
        value_paise: value,
        cogs_paise: 0,
    };
    commit(
        db,
        operation_id,
        product_id,
        CostKind::OpeningCost,
        business_date,
        None,
        None,
        applied,
        &next,
    )?;
    legs.opening_equity -= value as i128;
    Ok(applied)
}

/// Carrying value of a product at the close of `through` (an Asia/Kolkata
/// business date), replayed from the append-only ledger.
pub(crate) fn state_at(
    db: &Connection,
    product_id: &str,
    through: &str,
) -> Result<CostState, StoreError> {
    let mut state = CostState::default();
    let mut query = db.prepare(
        "SELECT quantity_milli, known_milli, unknown_milli, value_paise
         FROM local_cost_events
         WHERE product_id = ?1 AND business_date <= ?2
         ORDER BY sequence",
    )?;
    let rows = query.query_map(params![product_id, through], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, i64>(3)?,
        ))
    })?;
    for row in rows {
        let (quantity, known, unknown, value) = row?;
        state.on_hand_milli += quantity;
        state.known_milli += known;
        state.unknown_milli += unknown;
        state.value_paise += value as i128;
    }
    Ok(state)
}

/// Per-product carrying value at the close of `through`, for every product
/// that has any costing history on or before that date.
pub(crate) fn states_at(
    db: &Connection,
    through: &str,
) -> Result<BTreeMap<String, CostState>, StoreError> {
    let mut out: BTreeMap<String, CostState> = BTreeMap::new();
    let mut query = db.prepare(
        "SELECT product_id, quantity_milli, known_milli, unknown_milli, value_paise
         FROM local_cost_events
         WHERE business_date <= ?1
         ORDER BY sequence",
    )?;
    let rows = query.query_map([through], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, i64>(4)?,
        ))
    })?;
    for row in rows {
        let (product_id, quantity, known, unknown, value) = row?;
        let entry = out.entry(product_id).or_default();
        entry.on_hand_milli += quantity;
        entry.known_milli += known;
        entry.unknown_milli += unknown;
        entry.value_paise += value as i128;
    }
    Ok(out)
}
