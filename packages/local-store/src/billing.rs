//! Authoritative cash/credit posting. No renderer prices/totals or digital settlement.
use crate::{catalog::MAX_VALUE, Store, StoreError};
use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

/// Version of the canonical financial review representation. Bump this when
/// the bound fields or their interpretation change; a quote from an older
/// representation must not be accepted as the same review.
pub(crate) const REVIEW_IDENTITY_VERSION: u8 = 1;

#[cfg(test)]
#[path = "billing_reliability_tests.rs"]
mod reliability_tests;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BillLine {
    pub product_id: String,
    pub expected_revision: i64,
    pub quantity_milli: i64,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Tender {
    Cash,
    Credit,
    Retail,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostInvoice {
    pub operation_id: String,
    pub lines: Vec<BillLine>,
    pub tax_basis_points: i64,
    pub tender: Tender,
    pub customer_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_total_paise: Option<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub discounts: Vec<crate::gst::DiscountInput>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub authorized_by: Option<String>,
    /// Authoritative financial review identity returned by `quote_invoice`.
    /// It binds the reviewed prices, tax configuration, discounts and computed
    /// components. It is not an authorization credential. Legacy requests omit
    /// it; new production checkout must carry it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review_digest: Option<String>,
}

pub(crate) fn valid_review_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

impl PostInvoice {
    /// New production checkout paths call this before staging the exact request.
    /// A missing digest remains valid for historical pending operations and
    /// legacy native callers, but it cannot be introduced into a new reviewed
    /// checkpoint.
    pub(crate) fn require_review_digest(&self) -> Result<(), StoreError> {
        match self.review_digest.as_deref() {
            Some(value) if valid_review_digest(value) => Ok(()),
            _ => Err(StoreError::StaleReview),
        }
    }
}
impl PostInvoice {
    /// Keep the IPC contract aligned with business-domain's shared validation fixtures.
    pub(crate) fn validate(&self) -> Result<(), StoreError> {
        if !valid_id(&self.operation_id)
            || self.lines.is_empty()
            || self.lines.len() > 100
            || !(0..=10000).contains(&self.tax_basis_points)
            || self
                .expected_total_paise
                .is_some_and(|value| !(1..=MAX_VALUE).contains(&value))
            || self.customer_id.as_ref().is_some_and(|s| !valid_id(s))
            || self.authorized_by.as_ref().is_some_and(|s| !valid_id(s))
            || self
                .review_digest
                .as_ref()
                .is_some_and(|value| !valid_review_digest(value))
            || self.discounts.len() > 100
            || self.discounts.iter().any(|discount| {
                discount.reason.chars().count() > 500
                    || discount.reason.chars().any(char::is_control)
                    || !matches!(
                        discount.kind.as_str(),
                        "item_fixed" | "item_percent" | "invoice_fixed" | "invoice_percent"
                    )
                    || discount
                        .basis_points
                        .is_some_and(|bps| !(0..=10_000).contains(&bps))
                    || discount
                        .amount_paise
                        .is_some_and(|amount| !(0..=MAX_VALUE).contains(&amount))
                    || discount
                        .line_index
                        .is_some_and(|index| !(0..100).contains(&index))
                    || match discount.kind.as_str() {
                        "item_fixed" | "item_percent" => discount
                            .line_index
                            .is_none_or(|index| index < 0 || index as usize >= self.lines.len()),
                        "invoice_fixed" | "invoice_percent" => discount.line_index.is_some(),
                        _ => true,
                    }
                    || match discount.kind.as_str() {
                        "item_percent" | "invoice_percent" => {
                            discount.basis_points.is_none() || discount.amount_paise.is_some()
                        }
                        "item_fixed" | "invoice_fixed" => {
                            discount.amount_paise.is_none_or(|amount| amount <= 0)
                                || discount.basis_points.is_some()
                        }
                        _ => true,
                    }
            })
            || (self.tender == Tender::Credit && self.customer_id.is_none())
        {
            return Err(StoreError::InvalidInvoice);
        }
        for line in &self.lines {
            if !valid_id(&line.product_id)
                || !(1..=9_007_199_254_740_991).contains(&line.expected_revision)
                || !(1..=MAX_VALUE).contains(&line.quantity_milli)
            {
                return Err(StoreError::InvalidInvoice);
            }
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostedLine {
    pub product_id: String,
    pub name: String,
    pub unit: String,
    pub quantity_milli: i64,
    pub unit_price_paise: i64,
    pub total_paise: i64,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Invoice {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invoice_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub business_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub business_name: Option<String>,
    pub created_at: String,
    pub lines: Vec<PostedLine>,
    pub subtotal_paise: i64,
    pub tax_paise: i64,
    pub total_paise: i64,
    pub tax_basis_points: i64,
    pub tender: Tender,
    pub customer_id: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvoiceRecord {
    pub sequence: i64,
    pub invoice: Invoice,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxRecord {
    pub sequence: i64,
    pub invoice_id: String,
    pub payload: String,
}
pub(crate) fn valid_id(s: &str) -> bool {
    (1..=80).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn amount(n: i128) -> Result<i64, StoreError> {
    if !(0..=MAX_VALUE as i128).contains(&n) {
        return Err(StoreError::InvalidInvoice);
    }
    Ok(n as i64)
}
fn insert_one(
    tx: &rusqlite::Transaction<'_>,
    sql: &str,
    values: impl rusqlite::Params,
) -> Result<(), StoreError> {
    let changed = tx.execute(sql, values)?;
    if changed != 1 {
        return Err(rusqlite::Error::StatementChangedRows(changed).into());
    }
    Ok(())
}
/// Positive half-up arithmetic; same fixed-unit contract and fixtures as business-domain.
pub fn line_total(quantity: i64, price: i64) -> Result<i64, StoreError> {
    if !(1..=MAX_VALUE).contains(&quantity) || !(0..=MAX_VALUE).contains(&price) {
        return Err(StoreError::InvalidInvoice);
    }
    amount((quantity as i128 * price as i128 + 500) / 1000)
}
pub fn tax_total(subtotal: i64, bps: i64) -> Result<i64, StoreError> {
    if !(0..=MAX_VALUE).contains(&subtotal) || !(0..=10000).contains(&bps) {
        return Err(StoreError::InvalidInvoice);
    }
    amount((subtotal as i128 * bps as i128 + 5000) / 10000)
}
pub(crate) fn migrate(tx: &rusqlite::Transaction<'_>) -> Result<(), StoreError> {
    tx.execute_batch(include_str!("billing-schema.sql"))?;
    for table in [
        "local_invoices",
        "local_invoice_stock",
        "local_billing_ledger",
        "local_billing_audit",
        "local_billing_outbox",
    ] {
        for action in ["UPDATE", "DELETE"] {
            tx.execute_batch(&format!("CREATE TRIGGER {table}_no_{action} BEFORE {action} ON {table} BEGIN SELECT RAISE(ABORT,'Posted billing records are immutable'); END;"))?;
        }
    }
    Ok(())
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvoiceTotals {
    pub subtotal_paise: i64,
    pub tax_paise: i64,
    pub total_paise: i64,
    pub line_totals_paise: Vec<i64>,
    /// Deterministic identity of the complete reviewed financial state.
    pub review_digest: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewRequestLine<'a> {
    product_id: &'a str,
    expected_revision: i64,
    quantity_milli: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewPricedLine<'a> {
    product_id: &'a str,
    name: &'a str,
    unit: &'a str,
    quantity_milli: i64,
    unit_price_paise: i64,
    total_paise: i64,
}

/// Canonical, versioned financial review material. Struct and vector order is
/// fixed and there are no maps, so serde's JSON representation is deterministic.
/// Operation identity, tender, customer, payment references and authorization
/// attribution are deliberately excluded: the quote is tender-neutral and is
/// not a permission credential. Those fields remain bound by the durable
/// checkout request and native authorization.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewIdentity<'a> {
    version: u8,
    tax_basis_points: i64,
    request_lines: Vec<ReviewRequestLine<'a>>,
    discounts: &'a [crate::gst::DiscountInput],
    place_of_supply: &'a str,
    counterparty_gstin: &'a str,
    config: crate::gst::ReviewConfigState,
    tax_states: Vec<crate::gst::ReviewTaxState>,
    priced_lines: Vec<ReviewPricedLine<'a>>,
    components_known: bool,
    supply: Option<&'a str>,
    pricing_mode: Option<&'a str>,
    discount_allocations: Option<&'a [i64]>,
    computed_lines: Option<&'a [crate::gst::ComputedLine]>,
    subtotal_paise: i64,
    tax_paise: i64,
    total_paise: i64,
    line_totals_paise: &'a [i64],
}

fn financial_review_digest(
    tx: &rusqlite::Transaction<'_>,
    request: &PostInvoice,
    details: Option<&crate::gst::GstSaleRequest>,
    priced: &[PostedLine],
    gst: Option<&crate::gst::ComputedSale>,
    totals: &InvoiceTotals,
) -> Result<String, StoreError> {
    let product_ids: Vec<String> = request
        .lines
        .iter()
        .map(|line| line.product_id.clone())
        .collect();
    let empty = String::new();
    let identity = ReviewIdentity {
        version: REVIEW_IDENTITY_VERSION,
        tax_basis_points: request.tax_basis_points,
        request_lines: request
            .lines
            .iter()
            .map(|line| ReviewRequestLine {
                product_id: &line.product_id,
                expected_revision: line.expected_revision,
                quantity_milli: line.quantity_milli,
            })
            .collect(),
        discounts: details
            .map(|value| value.discounts.as_slice())
            .unwrap_or(&request.discounts),
        place_of_supply: details
            .map(|value| value.place_of_supply.as_str())
            .unwrap_or(&empty),
        counterparty_gstin: details
            .map(|value| value.counterparty_gstin.as_str())
            .unwrap_or(&empty),
        config: crate::gst::review_config_state(tx)?,
        tax_states: crate::gst::review_tax_states(tx, &product_ids)?,
        priced_lines: priced
            .iter()
            .map(|line| ReviewPricedLine {
                product_id: &line.product_id,
                name: &line.name,
                unit: &line.unit,
                quantity_milli: line.quantity_milli,
                unit_price_paise: line.unit_price_paise,
                total_paise: line.total_paise,
            })
            .collect(),
        components_known: gst.is_some_and(|value| value.components_known),
        supply: gst.map(|value| value.supply.as_str()),
        pricing_mode: gst.map(|value| value.pricing_mode.as_str()),
        discount_allocations: gst.map(|value| value.discount_allocations.as_slice()),
        computed_lines: gst.map(|value| value.lines.as_slice()),
        subtotal_paise: totals.subtotal_paise,
        tax_paise: totals.tax_paise,
        total_paise: totals.total_paise,
        line_totals_paise: &totals.line_totals_paise,
    };
    let canonical = serde_json::to_vec(&identity)?;
    let mut hash = Sha256::new();
    hash.update(b"SORNIO-CHECKOUT-REVIEW\0");
    hash.update((canonical.len() as u64).to_le_bytes());
    hash.update(&canonical);
    Ok(format!("{:x}", hash.finalize()))
}

fn totals_with_review(
    tx: &rusqlite::Transaction<'_>,
    request: &PostInvoice,
    details: Option<&crate::gst::GstSaleRequest>,
    priced: &[PostedLine],
    gst: Option<&crate::gst::ComputedSale>,
    mut totals: InvoiceTotals,
) -> Result<InvoiceTotals, StoreError> {
    totals.review_digest = financial_review_digest(tx, request, details, priced, gst, &totals)?;
    Ok(totals)
}

fn priced_lines(
    tx: &rusqlite::Transaction<'_>,
    inputs: &[BillLine],
) -> Result<(Vec<PostedLine>, i64), StoreError> {
    let mut lines = Vec::with_capacity(inputs.len());
    let mut subtotal = 0i64;
    for line in inputs {
        let (name, unit, price, revision): (String, String, i64, i64) = tx
            .query_row(
                "SELECT name,unit,unit_price_paise,revision FROM local_products WHERE id=?1",
                [&line.product_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()?
            .ok_or(StoreError::ProductMissing)?;
        if revision != line.expected_revision {
            return Err(StoreError::StockConflict);
        }
        let total = line_total(line.quantity_milli, price)?;
        subtotal = amount(subtotal as i128 + total as i128)?;
        lines.push(PostedLine {
            product_id: line.product_id.clone(),
            name,
            unit,
            quantity_milli: line.quantity_milli,
            unit_price_paise: price,
            total_paise: total,
        });
    }
    if subtotal == 0 {
        return Err(StoreError::InvalidInvoice);
    }
    Ok((lines, subtotal))
}

fn invoice_totals(
    subtotal: i64,
    tax_basis_points: i64,
    lines: &[PostedLine],
    gst: Option<&crate::gst::ComputedSale>,
) -> Result<InvoiceTotals, StoreError> {
    let (subtotal, tax, line_totals) = match gst {
        Some(snapshot) => (
            snapshot.subtotal_paise,
            snapshot.tax_paise,
            snapshot.line_totals.clone(),
        ),
        None => (
            subtotal,
            tax_total(subtotal, tax_basis_points)?,
            lines.iter().map(|line| line.total_paise).collect(),
        ),
    };
    Ok(InvoiceTotals {
        subtotal_paise: subtotal,
        tax_paise: tax,
        total_paise: amount(subtotal as i128 + tax as i128)?,
        line_totals_paise: line_totals,
        review_digest: String::new(),
    })
}

pub(crate) fn quote_invoice(
    tx: &rusqlite::Transaction<'_>,
    request: &PostInvoice,
) -> Result<InvoiceTotals, StoreError> {
    request.validate()?;
    let (lines, subtotal) = priced_lines(tx, &request.lines)?;
    let details = crate::gst::ordinary_details(request);
    let gst = crate::gst::sale_snapshot(tx, request.tax_basis_points, &lines, details.as_ref())?;
    let totals = invoice_totals(subtotal, request.tax_basis_points, &lines, gst.as_ref())?;
    totals_with_review(tx, request, details.as_ref(), &lines, gst.as_ref(), totals)
}

pub(crate) fn post_into(
    tx: &rusqlite::Transaction<'_>,
    session: &Option<crate::identity::Session>,
    request: PostInvoice,
    prepared: bool,
    retail: Option<&[crate::payments::PaymentPart]>,
    gst_details: Option<&crate::gst::GstSaleRequest>,
) -> Result<Invoice, StoreError> {
    request.validate()?;
    if (request.tender == Tender::Retail) != retail.is_some() {
        return Err(StoreError::InvalidPayment);
    }
    let ordinary = gst_details
        .is_none()
        .then(|| crate::gst::ordinary_details(&request))
        .flatten();
    let details: Option<&crate::gst::GstSaleRequest> = gst_details.or(ordinary.as_ref());
    let raw = serde_json::to_string(&request)?;
    // The replay short-circuit has to come *before* anything that writes, or a
    // repeated operation id is not idempotent at the database level. It used to
    // follow `identity::guard`, which appends a `sale.posted` row unconditionally,
    // so a retry returned the original invoice while adding an audit event that
    // reads as a second sale. Authority is still checked first, by `verify`
    // rather than `guard`: same permission and same session checks, including the
    // recovery generation, but it records nothing.
    if let Some(s) = session {
        crate::identity::verify(&tx, s, crate::identity::Permission::Sell)?;
    }
    let previous: Option<(String, String)> = tx
        .query_row(
            "SELECT request,payload FROM local_invoices WHERE id=?1",
            [&request.operation_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((old, payload)) = previous {
        crate::identity::invoice_reader(&tx, session, &request.operation_id)?;
        if old != raw {
            return Err(StoreError::OperationConflict);
        }
        crate::gst::verify_sale_replay(tx, &request.operation_id, details)?;
        return Ok(serde_json::from_str(&payload)?);
    }
    let approver = crate::gst::authorize_discounts(
        tx,
        session,
        details.map(|d| d.discounts.as_slice()).unwrap_or(&[]),
        details.and_then(|d| d.authorized_by.as_deref()),
    )?;
    // Only a first, authoritative posting is audited. `guard` re-verifies the
    // permission, which is redundant after the `verify` above but keeps this the
    // single write path for `sale.posted`.
    crate::identity::guard(
        &tx,
        session,
        crate::identity::Permission::Sell,
        "sale.posted",
        Some(&request.operation_id),
    )?;
    crate::identity::checkout_actor(&tx, session)?;
    crate::payments::invoice_id_check(tx, &request.operation_id, retail.is_some())?;
    crate::held_bills::guard_checkout(tx, session, &request.operation_id)?;
    let canceled: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM local_checkout_canceled WHERE operation_id=?1)",
        [&request.operation_id],
        |r| r.get(0),
    )?;
    if canceled {
        return Err(StoreError::CheckoutActive);
    }
    if prepared {
        let checkpoint: Option<String> = tx
            .query_row(
                "SELECT request FROM local_checkout WHERE singleton=1",
                [],
                |r| r.get(0),
            )
            .optional()?;
        if checkpoint.as_deref() != Some(raw.as_str()) {
            return Err(StoreError::CheckoutActive);
        }
    }
    let mut quantities: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    for line in &request.lines {
        let entry = quantities
            .entry(line.product_id.clone())
            .or_insert((0, line.expected_revision));
        entry.0 = entry
            .0
            .checked_add(line.quantity_milli)
            .ok_or(StoreError::InvalidInvoice)?;
    }
    let (mut lines, subtotal) = priced_lines(tx, &request.lines)?;
    let gst_snapshot = crate::gst::sale_snapshot(tx, request.tax_basis_points, &lines, details)?;
    let totals = invoice_totals(
        subtotal,
        request.tax_basis_points,
        &lines,
        gst_snapshot.as_ref(),
    )?;
    // The quote identity is a financial consistency check, not a credential.
    // It is verified inside the same immediate transaction that recalculates
    // the authoritative values, so a matching gross total alone cannot hide a
    // changed price, tax classification, rate, cess or discount allocation.
    // A legacy request has no review identity; avoid adding new authoritative
    // lookups to that compatibility path (historical fixtures may predate
    // the current tax configuration tables' contents).
    let totals = if let Some(reviewed) = request.review_digest.as_deref() {
        let totals =
            totals_with_review(tx, &request, details, &lines, gst_snapshot.as_ref(), totals)?;
        if reviewed != totals.review_digest {
            return Err(StoreError::StaleReview);
        }
        totals
    } else {
        totals
    };
    let InvoiceTotals {
        subtotal_paise: subtotal,
        tax_paise: tax,
        total_paise: total,
        line_totals_paise,
        review_digest: _,
    } = totals;
    if request
        .expected_total_paise
        .is_some_and(|expected| expected != total)
    {
        return Err(StoreError::StockConflict);
    }
    for (line, total) in lines.iter_mut().zip(line_totals_paise) {
        line.total_paise = total;
    }
    if let Some(parts) = retail {
        crate::payments::validate_allocation(parts, total, request.customer_id.as_deref(), true)?;
    }
    let now: String = tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
        r.get(0)
    })?;
    let last_sequence: Option<i64> = tx
        .query_row(
            "SELECT seq FROM sqlite_sequence WHERE name='local_invoices'",
            [],
            |r| r.get(0),
        )
        .optional()?;
    let sequence = last_sequence
        .unwrap_or(0)
        .checked_add(1)
        .ok_or(StoreError::InvalidInvoice)?;
    let (business_id, business_name): (String, String) = tx.query_row(
        "SELECT business_id,business_name FROM local_identity WHERE singleton=1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let invoice = Invoice {
        id: request.operation_id.clone(),
        invoice_number: Some(format!("S-{sequence:012}")),
        business_id: Some(business_id),
        business_name: Some(business_name),
        created_at: now,
        lines,
        subtotal_paise: subtotal,
        tax_paise: tax,
        total_paise: total,
        tax_basis_points: request.tax_basis_points,
        tender: request.tender,
        customer_id: request.customer_id,
    };
    let payload = serde_json::to_string(&invoice)?;
    insert_one(
        &tx,
        "INSERT INTO local_invoices(sequence,id,request,payload) VALUES(?1,?2,?3,?4)",
        params![sequence, invoice.id, raw, payload],
    )?;
    insert_one(
        &tx,
        "INSERT INTO local_invoice_actors(invoice_id,actor_id) VALUES(?1,?2)",
        params![invoice.id, session.as_ref().map(|s| s.actor_id.as_str())],
    )?;
    let sold: Vec<(String, i64)> = quantities
        .iter()
        .map(|(id, (quantity, _))| (id.clone(), *quantity))
        .collect();
    for (id, (quantity, revision)) in quantities {
        let before: i64 = tx.query_row(
            "SELECT stock_milli FROM local_products WHERE id=?1",
            [&id],
            |r| r.get(0),
        )?;
        if quantity > before {
            return Err(StoreError::InvalidStock);
        }
        let next_revision = revision.checked_add(1).ok_or(StoreError::InvalidInvoice)?;
        let changed = tx.execute(
            "UPDATE local_products SET stock_milli=?1,revision=?2 WHERE id=?3 AND revision=?4",
            params![before - quantity, next_revision, id, revision],
        )?;
        if changed != 1 {
            return Err(StoreError::StockConflict);
        }
        insert_one(&tx,"INSERT INTO local_invoice_stock(invoice_id,product_id,quantity_milli,before_milli,after_milli) VALUES(?1,?2,?3,?4,?5)",params![invoice.id,id,quantity,before,before-quantity])?;
    }
    // Relieve the cost of the units just sold, in the same transaction that
    // relieved the stock. A replay never reaches this line.
    crate::finance::sale_costs(&tx, &invoice.id, &sold, &invoice.created_at)?;
    if let Some(snapshot) = &gst_snapshot {
        crate::gst::commit_sale(
            tx,
            &invoice.id,
            session.as_ref().map(|s| s.actor_id.as_str()),
            snapshot,
            details,
            approver.as_deref(),
        )?;
    }
    let account = if invoice.tender == Tender::Cash {
        "cash"
    } else {
        "receivables"
    };
    insert_one(&tx,"INSERT INTO local_billing_ledger(invoice_id,account,customer_id,amount_paise) VALUES(?1,?2,?3,?4)",params![invoice.id,account,invoice.customer_id,total])?;
    insert_one(
        &tx,
        "INSERT INTO local_billing_ledger(invoice_id,account,amount_paise) VALUES(?1,'revenue',?2)",
        params![invoice.id, -subtotal],
    )?;
    if tax > 0 {
        insert_one(&tx,"INSERT INTO local_billing_ledger(invoice_id,account,amount_paise) VALUES(?1,'tax_payable',?2)",params![invoice.id,-tax])?;
    }
    if invoice.tender != Tender::Retail {
        crate::customers::post_sale(tx, session, &invoice)?;
    } else if let Some(parts) = retail {
        // Split tender: only the credit part becomes customer debt; the rest
        // of the invoice total stays in receivables until paid or matched.
        // The parts must sum exactly to the invoice total before any credit
        // or ledger row is written.
        let paid = parts.iter().try_fold(0i128, |v, p| {
            v.checked_add(p.amount_paise as i128)
                .ok_or(StoreError::InvalidPayment)
        })?;
        if paid != invoice.total_paise as i128 {
            return Err(StoreError::InvalidPayment);
        }
        let credit = parts
            .iter()
            .filter(|p| p.method == "credit")
            .try_fold(0i64, |v, p| {
                v.checked_add(p.amount_paise)
                    .ok_or(StoreError::InvalidPayment)
            })?;
        if credit > 0 {
            let customer_id = invoice
                .customer_id
                .clone()
                .ok_or(StoreError::InvalidCredit)?;
            crate::customers::post_split_credit(tx, session, &invoice, &customer_id, credit)?;
        } else if invoice.customer_id.is_some() {
            return Err(StoreError::InvalidPayment);
        }
    }
    crate::payments::invoice_posted(tx, session, &invoice, retail)?;
    let event=serde_json::json!({"version":1,"kind":"invoice.posted","operationId":invoice.id,"invoice":invoice}).to_string();
    insert_one(
        &tx,
        "INSERT INTO local_billing_audit(invoice_id,payload) VALUES(?1,?2)",
        params![invoice.id, event],
    )?;
    insert_one(
        &tx,
        "INSERT INTO local_billing_outbox(invoice_id,payload) VALUES(?1,?2)",
        params![invoice.id, event],
    )?;
    crate::held_bills::complete(tx, &invoice.id)?;
    crate::restaurant_checkout::complete(tx, &invoice.id)?;
    Ok(invoice)
}
impl Store {
    pub(crate) fn post_invoice(&mut self, request: PostInvoice) -> Result<Invoice, StoreError> {
        self.post_invoice_inner(request, false)
    }
    pub(crate) fn post_prepared_invoice(
        &mut self,
        request: PostInvoice,
    ) -> Result<Invoice, StoreError> {
        self.post_invoice_inner(request, true)
    }
    fn post_invoice_inner(
        &mut self,
        request: PostInvoice,
        prepared: bool,
    ) -> Result<Invoice, StoreError> {
        request.validate()?;
        if request.tender == Tender::Retail {
            return Err(StoreError::InvalidPayment);
        }
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let invoice = post_into(&tx, &self.1, request, prepared, None, None)?;
        #[cfg(test)]
        if std::env::var("SORNIO_TEST_BILL_CRASH_PHASE").as_deref() == Ok("before_commit") {
            std::process::exit(88);
        }
        tx.commit()?;
        Ok(invoice)
    }
    /// Read an immutable receipt under Workspace's authenticated read snapshot.
    /// Cashiers/assistants may read their own receipts; report roles may read all.
    pub(crate) fn read_invoice(&self, id: &str) -> Result<Invoice, StoreError> {
        if !valid_id(id) {
            return Err(StoreError::InvalidInvoice);
        }
        crate::identity::invoice_reader(&self.0, &self.1, id)?;
        let payload: String = self
            .0
            .query_row(
                "SELECT payload FROM local_invoices WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(StoreError::InvoiceMissing)?;
        Ok(serde_json::from_str(&payload)?)
    }
    pub(crate) fn list_invoices(&self, after: i64) -> Result<Vec<InvoiceRecord>, StoreError> {
        if after < 0 {
            return Err(StoreError::InvalidInvoice);
        }
        let mut s=self.0.prepare("SELECT sequence,payload FROM local_invoices WHERE sequence>?1 ORDER BY sequence LIMIT 100")?;
        let rows = s.query_map([after], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (seq, payload) = row?;
            out.push(InvoiceRecord {
                sequence: seq,
                invoice: serde_json::from_str(&payload)?,
            });
        }
        Ok(out)
    }
    pub(crate) fn billing_outbox(&self, after: i64) -> Result<Vec<OutboxRecord>, StoreError> {
        if after < 0 {
            return Err(StoreError::InvalidInvoice);
        }
        let mut s=self.0.prepare("SELECT sequence,invoice_id,payload FROM local_billing_outbox WHERE sequence>?1 ORDER BY sequence LIMIT 100")?;
        let rows = s.query_map([after], |r| {
            Ok(OutboxRecord {
                sequence: r.get(0)?,
                invoice_id: r.get(1)?,
                payload: r.get(2)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{access::Workspace, catalog::AddProduct};
    const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    fn product() -> AddProduct {
        AddProduct {
            operation_id: "rice".into(),
            name: "Sample rice".into(),
            sku: "RICE".into(),
            unit: "kg".into(),
            unit_price_paise: 4250,
            opening_stock_milli: 10000,
            ..Default::default()
        }
    }
    fn bill() -> PostInvoice {
        PostInvoice {
            discounts: Vec::new(),
            authorized_by: None,
            expected_total_paise: None,
            review_digest: None,
            operation_id: "bill-1".into(),
            lines: vec![BillLine {
                product_id: "rice".into(),
                expected_revision: 1,
                quantity_milli: 1250,
            }],
            tax_basis_points: 500,
            tender: Tender::Cash,
            customer_id: None,
        }
    }
    fn count(s: &Store, table: &str) -> i64 {
        s.0.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }
    #[test]
    fn invoice_numbers_are_transactional_unique_and_stable_on_retry() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("s.db");
        let mut s = Store::open(&path, KEY).unwrap();
        s.add_product(product()).unwrap();
        let first = s.post_invoice(bill()).unwrap();
        assert_eq!(first.invoice_number.as_deref(), Some("S-000000000001"));
        let mut next = bill();
        next.operation_id = "next-sale".into();
        next.lines[0].expected_revision = 2;
        s.0.execute_batch("CREATE TRIGGER fail_number BEFORE INSERT ON local_billing_outbox BEGIN SELECT RAISE(ABORT,'injected failure'); END;").unwrap();
        assert!(s.post_invoice(next.clone()).is_err());
        s.0.execute_batch("DROP TRIGGER fail_number").unwrap();
        let second = s.post_invoice(next.clone()).unwrap();
        assert_eq!(second.invoice_number.as_deref(), Some("S-000000000002"));
        drop(s);
        let mut reopened = Store::open(&path, KEY).unwrap();
        assert_eq!(reopened.post_invoice(bill()).unwrap(), first);
        assert_eq!(reopened.post_invoice(next).unwrap(), second);
        let mut legacy = serde_json::to_value(first).unwrap();
        legacy.as_object_mut().unwrap().remove("invoiceNumber");
        assert!(serde_json::from_value::<Invoice>(legacy)
            .unwrap()
            .invoice_number
            .is_none());
    }
    #[test]
    fn shared_request_validation_contract() {
        let fixtures: serde_json::Value = serde_json::from_str(include_str!(
            "../../business-domain/fixtures/native-invoice-contract.json"
        ))
        .unwrap();
        for fixture in fixtures["requests"].as_array().unwrap() {
            let accepted = serde_json::from_value::<PostInvoice>(fixture["input"].clone())
                .is_ok_and(|request| request.validate().is_ok());
            assert_eq!(
                accepted,
                fixture["valid"].as_bool().unwrap(),
                "{}",
                fixture["name"]
            );
        }
        let mut request = bill();
        request.lines = vec![request.lines[0].clone(); 100];
        assert!(request.validate().is_ok());
        request.lines.push(request.lines[0].clone());
        assert!(request.validate().is_err());
    }
    #[test]
    fn shared_multi_line_money_contract_posts_authoritative_totals() {
        let fixtures: serde_json::Value = serde_json::from_str(include_str!(
            "../../business-domain/fixtures/native-invoice-contract.json"
        ))
        .unwrap();
        for fixture in fixtures["calculations"].as_array().unwrap() {
            let directory = tempfile::tempdir().unwrap();
            let mut store = Store::open(&directory.path().join("s.db"), KEY).unwrap();
            let mut request = bill();
            request.lines.clear();
            request.tax_basis_points = fixture["taxBasisPoints"].as_i64().unwrap();
            for (index, line) in fixture["lines"].as_array().unwrap().iter().enumerate() {
                let mut item = product();
                item.operation_id = format!("item-{index}");
                item.sku = format!("SKU-{index}");
                item.unit_price_paise = line["unitPricePaise"].as_i64().unwrap();
                item.opening_stock_milli = MAX_VALUE;
                store.add_product(item.clone()).unwrap();
                request.lines.push(BillLine {
                    product_id: item.operation_id,
                    expected_revision: 1,
                    quantity_milli: line["quantityMilli"].as_i64().unwrap(),
                });
            }
            let before = store.list_products().unwrap();
            let result = store.post_invoice(request);
            if let Some(expected) = fixture.get("result") {
                let invoice = result.unwrap();
                assert_eq!(
                    serde_json::json!({
                        "lineTotalsPaise": invoice.lines.iter().map(|line| line.total_paise).collect::<Vec<_>>(),
                        "subtotalPaise": invoice.subtotal_paise,
                        "taxPaise": invoice.tax_paise,
                        "totalPaise": invoice.total_paise,
                    }),
                    *expected,
                    "{}",
                    fixture["name"]
                );
            } else {
                assert!(
                    matches!(result, Err(StoreError::InvalidInvoice)),
                    "{}",
                    fixture["name"]
                );
                assert_eq!(store.list_products().unwrap(), before);
                assert_eq!(count(&store, "local_invoices"), 0);
                assert_eq!(count(&store, "local_billing_outbox"), 0);
            }
        }
    }
    #[test]
    fn later_product_or_ledger_failure_rolls_back_and_operation_can_retry() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = Store::open(&directory.path().join("s.db"), KEY).unwrap();
        store.add_product(product()).unwrap();
        let mut beans = product();
        beans.operation_id = "beans".into();
        beans.sku = "BEANS".into();
        store.add_product(beans).unwrap();
        let before = store.list_products().unwrap();
        let mut request = bill();
        request.lines[0].quantity_milli = 11000;
        request.lines.push(BillLine {
            product_id: "beans".into(),
            expected_revision: 1,
            quantity_milli: 1000,
        });
        // Deduction uses sorted IDs: beans is already written when rice oversells.
        assert!(matches!(
            store.post_invoice(request.clone()),
            Err(StoreError::InvalidStock)
        ));
        assert_eq!(store.list_products().unwrap(), before);
        request.lines[0].quantity_milli = 1000;
        // Fail on the second ledger row, after both stock rows and the debit exist.
        store.0.execute_batch("CREATE TRIGGER fail_revenue BEFORE INSERT ON local_billing_ledger WHEN NEW.account='revenue' BEGIN SELECT RAISE(ABORT,'write failure'); END;").unwrap();
        assert!(store.post_invoice(request.clone()).is_err());
        assert_eq!(store.list_products().unwrap(), before);
        for table in [
            "local_invoices",
            "local_invoice_stock",
            "local_billing_ledger",
            "local_billing_audit",
            "local_billing_outbox",
        ] {
            assert_eq!(count(&store, table), 0);
        }
        store.0.execute_batch("DROP TRIGGER fail_revenue").unwrap();
        store.post_invoice(request).unwrap();
        assert_eq!(count(&store, "local_invoices"), 1);
        assert_eq!(count(&store, "local_billing_outbox"), 1);
        assert!(store
            .list_products()
            .unwrap()
            .iter()
            .all(|item| item.stock_milli == 9000 && item.revision == 2));
    }
    #[test]
    fn posted_records_reject_replace_update_and_delete_after_reopen() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("s.db");
        let mut store = Store::open(&path, KEY).unwrap();
        store.add_product(product()).unwrap();
        let invoice = store.post_invoice(bill()).unwrap();
        drop(store);
        let store = Store::open(&path, KEY).unwrap();
        for table in [
            "local_invoices",
            "local_invoice_stock",
            "local_billing_ledger",
            "local_billing_audit",
            "local_billing_outbox",
        ] {
            assert!(
                store
                    .0
                    .execute(
                        &format!("INSERT OR REPLACE INTO {table} SELECT * FROM {table}"),
                        []
                    )
                    .is_err(),
                "replacement must fail: {table}"
            );
            assert!(store
                .0
                .execute(&format!("UPDATE {table} SET rowid=rowid"), [])
                .is_err());
            assert!(store
                .0
                .execute(&format!("DELETE FROM {table}"), [])
                .is_err());
        }
        assert_eq!(store.list_invoices(0).unwrap()[0].invoice, invoice);
        assert_eq!(store.billing_outbox(0).unwrap().len(), 1);
    }
    #[test]
    fn simultaneous_exact_retries_post_once() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("s.db");
        let mut first = Store::open(&path, KEY).unwrap();
        first.add_product(product()).unwrap();
        let mut second = Store::open(&path, KEY).unwrap();
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let other = barrier.clone();
        let thread = std::thread::spawn(move || {
            other.wait();
            first.post_invoice(bill()).unwrap()
        });
        barrier.wait();
        let invoice = second.post_invoice(bill()).unwrap();
        assert_eq!(thread.join().unwrap(), invoice);
        assert_eq!(second.list_products().unwrap()[0].stock_milli, 8750);
        for table in [
            "local_invoices",
            "local_invoice_stock",
            "local_billing_audit",
            "local_billing_outbox",
        ] {
            assert_eq!(count(&second, table), 1);
        }
        assert_eq!(count(&second, "local_billing_ledger"), 3);
    }
    #[test]
    fn shared_rounding_vectors() {
        let fixtures: serde_json::Value = serde_json::from_str(include_str!(
            "../../business-domain/fixtures/native-invoices.json"
        ))
        .unwrap();
        for f in fixtures.as_array().unwrap() {
            let line = line_total(
                f["quantity"].as_i64().unwrap(),
                f["price"].as_i64().unwrap(),
            )
            .unwrap();
            assert_eq!(line, f["line"].as_i64().unwrap());
            let tax = tax_total(line, f["bps"].as_i64().unwrap()).unwrap();
            assert_eq!(tax, f["tax"].as_i64().unwrap());
            assert_eq!(line + tax, f["total"].as_i64().unwrap());
        }
        assert!(line_total(MAX_VALUE, MAX_VALUE).is_err());
        assert!(line_total(0, 100).is_err());
        assert!(tax_total(1, 10001).is_err());
    }
    #[test]
    fn cash_credit_restart_and_exact_retry() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("store.db");
        let mut s = Store::open(&path, KEY).unwrap();
        s.add_product(product()).unwrap();
        let cash = s.post_invoice(bill()).unwrap();
        assert_eq!(cash.total_paise, 5579);
        assert_eq!(s.list_products().unwrap()[0].stock_milli, 8750);
        drop(s);
        let mut s = Store::open(&path, KEY).unwrap();
        assert_eq!(s.post_invoice(bill()).unwrap(), cash);
        assert_eq!(s.list_products().unwrap()[0].stock_milli, 8750);
        let mut credit = bill();
        credit.operation_id = "bill-2".into();
        credit.lines[0].expected_revision = 2;
        credit.tender = Tender::Credit;
        credit.customer_id = Some("customer-1".into());
        s.post_invoice(credit).unwrap();
        assert_eq!(count(&s, "local_invoices"), 2);
        assert_eq!(count(&s, "local_billing_outbox"), 2);
        let balance: i64 =
            s.0.query_row(
                "SELECT SUM(amount_paise) FROM local_billing_ledger",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(balance, 0);
        let cash_count: i64 =
            s.0.query_row(
                "SELECT COUNT(*) FROM local_billing_ledger WHERE account='cash'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(cash_count, 1);
        let dues:i64=s.0.query_row("SELECT amount_paise FROM local_billing_ledger WHERE account='receivables' AND customer_id='customer-1'",[],|r|r.get(0)).unwrap();
        assert_eq!(dues, 5579);
        assert_eq!(s.billing_outbox(1).unwrap().len(), 1);
        assert_eq!(s.list_invoices(1).unwrap().len(), 1);
        let audit: String =
            s.0.query_row(
                "SELECT payload FROM local_billing_audit WHERE invoice_id='bill-1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(audit, s.billing_outbox(0).unwrap()[0].payload);
        let mut changed = bill();
        changed.tax_basis_points = 0;
        assert!(matches!(
            s.post_invoice(changed),
            Err(StoreError::OperationConflict)
        ));
    }
    #[test]
    fn repeated_lines_are_aggregated_and_overselling_is_atomic() {
        let d = tempfile::tempdir().unwrap();
        let mut s = Store::open(&d.path().join("s.db"), KEY).unwrap();
        s.add_product(product()).unwrap();
        let mut b = bill();
        b.lines[0].quantity_milli = 6000;
        b.lines.push(b.lines[0].clone());
        assert!(matches!(
            s.post_invoice(b.clone()),
            Err(StoreError::InvalidStock)
        ));
        assert_eq!(count(&s, "local_invoices"), 0);
        assert_eq!(s.list_products().unwrap()[0].stock_milli, 10000);
        b.lines[0].quantity_milli = 1000;
        b.lines[1].quantity_milli = 2000;
        s.post_invoice(b).unwrap();
        assert_eq!(s.list_products().unwrap()[0].stock_milli, 7000);
        assert_eq!(s.list_products().unwrap()[0].revision, 2);
        assert_eq!(count(&s, "local_invoice_stock"), 1);
    }
    #[test]
    fn failures_at_every_write_boundary_rollback_all_effects() {
        for table in [
            "local_invoices",
            "local_invoice_stock",
            "local_billing_ledger",
            "local_billing_audit",
            "local_billing_outbox",
        ] {
            let d = tempfile::tempdir().unwrap();
            let path = d.path().join("s.db");
            let mut s = Store::open(&path, KEY).unwrap();
            s.add_product(product()).unwrap();
            s.0.execute_batch(&format!("CREATE TRIGGER fail_post BEFORE INSERT ON {table} BEGIN SELECT RAISE(ABORT,'write failure'); END;")).unwrap();
            assert!(s.post_invoice(bill()).is_err());
            drop(s);
            let s = Store::open(&path, KEY).unwrap();
            for t in [
                "local_invoices",
                "local_invoice_stock",
                "local_billing_ledger",
                "local_billing_audit",
                "local_billing_outbox",
            ] {
                assert_eq!(count(&s, t), 0);
            }
            assert_eq!(s.list_products().unwrap()[0].stock_milli, 10000);
            assert_eq!(s.list_products().unwrap()[0].revision, 1);
        }
    }
    #[test]
    fn stale_connection_validation_lock_and_immutability() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("s.db");
        let mut a = Store::open(&path, KEY).unwrap();
        a.add_product(product()).unwrap();
        let mut b = Store::open(&path, KEY).unwrap();
        a.post_invoice(bill()).unwrap();
        let mut stale = bill();
        stale.operation_id = "bill-2".into();
        assert!(matches!(
            b.post_invoice(stale),
            Err(StoreError::StockConflict)
        ));
        for t in [
            "local_invoices",
            "local_invoice_stock",
            "local_billing_ledger",
            "local_billing_audit",
            "local_billing_outbox",
        ] {
            assert!(a.0.execute(&format!("DELETE FROM {t}"), []).is_err());
        }
        let mut invalid = bill();
        invalid.tender = Tender::Credit;
        assert!(matches!(
            a.post_invoice(invalid),
            Err(StoreError::InvalidInvoice)
        ));
        assert!(serde_json::from_value::<PostInvoice>(serde_json::json!({"operationId":"x","lines":[],"taxBasisPoints":0,"tender":"upi","customerId":null})).is_err());
        let mut w = Workspace::new(a);
        assert!(matches!(w.post_invoice(bill()), Err(StoreError::Locked)));
        assert!(matches!(w.list_invoices(0), Err(StoreError::Locked)));
        assert!(matches!(w.billing_outbox(0), Err(StoreError::Locked)));
        w.setup("Billing test password").unwrap();
        assert_eq!(w.list_invoices(0).unwrap().len(), 1);
        w.lock();
        assert!(matches!(w.billing_outbox(0), Err(StoreError::Locked)));
    }
    #[test]
    fn v4_migration_preserves_catalogue_and_access() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("s.db");
        let mut s = Store::open(&path, KEY).unwrap();
        s.add_product(product()).unwrap();
        s.0.execute(
            "UPDATE workspace_access SET password_hash=?1",
            [crate::access::hash_password("Existing billing password").unwrap()],
        )
        .unwrap();
        crate::lan_authority::remove_fixture_tables(&s.0);
        crate::schema_rollback::drop_post_v11_tables(&s.0);
        s.0.execute_batch("DROP TABLE local_inventory_pending; DROP TABLE local_inventory_outbox; DROP TABLE local_inventory_actors; DROP TABLE local_retail_outbox; DROP TABLE local_retail_pending; DROP TABLE local_retail_canceled; DROP TABLE local_retail_events; DROP TABLE local_retail_journal; DROP TABLE local_retail_activity; DROP TABLE local_retail_return_items; DROP TABLE local_retail_return_parts; DROP TABLE local_retail_refunds; DROP TABLE local_retail_returns; DROP TABLE local_retail_payments; DROP TABLE local_retail_float_corrections; DROP TABLE local_retail_floats; DROP TABLE local_retail_closings; DROP TABLE local_retail_ops; DROP TABLE local_customer_journal; DROP TABLE local_customer_outbox; DROP TABLE local_customer_pending; DROP TABLE local_customer_canceled; DROP TABLE local_credit_entries; DROP TABLE local_customer_ops; DROP TABLE local_customers; DROP TABLE local_checkout_canceled; DROP TABLE local_checkout; DROP TABLE local_invoice_actors; DROP TABLE local_identity_audit; DROP TABLE local_principals; DROP TABLE local_identity; DROP TABLE local_billing_outbox; DROP TABLE local_billing_audit; DROP TABLE local_billing_ledger; DROP TABLE local_invoice_stock; DROP TABLE local_invoices; PRAGMA user_version=4;").unwrap();
        drop(s);
        let mut w = Workspace::new(Store::open(&path, KEY).unwrap());
        w.unlock("Existing billing password").unwrap();
        assert_eq!(w.list_products().unwrap()[0].stock_milli, 10000);
        w.post_invoice(bill()).unwrap();
    }
    #[test]
    fn full_disk_rolls_back_invoice_stock_ledger_audit_and_outbox() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("s.db");
        let mut s = Store::open(&path, KEY).unwrap();
        s.add_product(product()).unwrap();
        let pages: i64 =
            s.0.pragma_query_value(None, "page_count", |r| r.get(0))
                .unwrap();
        s.0.pragma_update(None, "max_page_count", pages + 2)
            .unwrap();
        let mut failed = false;
        for index in 0..1000 {
            let before = s.list_products().unwrap();
            let invoices = count(&s, "local_invoices");
            let ledger = count(&s, "local_billing_ledger");
            let mut b = bill();
            b.operation_id = format!("fill-{index}");
            b.lines[0].expected_revision = before[0].revision;
            b.lines[0].quantity_milli = 1;
            match s.post_invoice(b) {
                Ok(_) => {}
                Err(StoreError::Database(e)) => {
                    assert_eq!(e.sqlite_error_code(), Some(rusqlite::ErrorCode::DiskFull));
                    assert_eq!(s.list_products().unwrap(), before);
                    for t in [
                        "local_invoices",
                        "local_invoice_stock",
                        "local_billing_audit",
                        "local_billing_outbox",
                    ] {
                        assert_eq!(count(&s, t), invoices);
                    }
                    assert_eq!(count(&s, "local_billing_ledger"), ledger);
                    drop(s);
                    assert_eq!(
                        Store::open(&path, KEY).unwrap().list_products().unwrap(),
                        before
                    );
                    failed = true;
                    break;
                }
                Err(e) => panic!("Unexpected error: {e}"),
            }
        }
        assert!(failed);
    }
    #[test]
    fn crash_worker() {
        if let Some(path) = std::env::var_os("SORNIO_TEST_CRASH_DB") {
            let mut s = Store::open(std::path::Path::new(&path), KEY).unwrap();
            let tx = s.0.transaction().unwrap();
            tx.execute("UPDATE local_products SET stock_milli=0", [])
                .unwrap();
            tx.execute(
                "INSERT INTO local_invoices(id,request,payload) VALUES('interrupted','{}','{}')",
                [],
            )
            .unwrap();
            std::process::exit(88);
        }
    }
    #[test]
    fn process_death_before_commit_preserves_stock_and_records() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("s.db");
        let mut s = Store::open(&path, KEY).unwrap();
        s.add_product(product()).unwrap();
        drop(s);
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "billing::tests::crash_worker"])
            .env("SORNIO_TEST_CRASH_DB", &path)
            .status()
            .unwrap();
        assert_eq!(status.code(), Some(88));
        let s = Store::open(&path, KEY).unwrap();
        assert_eq!(s.list_products().unwrap()[0].stock_milli, 10000);
        assert_eq!(count(&s, "local_invoices"), 0);
    }
}
