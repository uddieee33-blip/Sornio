//! Native GST accounting for R16.
//!
//! Sales tax remains the existing exclusive scalar on `local_invoices`. Component
//! splits (CGST, SGST, IGST, cess), discounts, and HSN/SAC live in new append-only
//! tables so a historical invoice is never rewritten from a later rate.
//!
//! Input tax is stored as unverified or explicitly ineligible. It is never posted
//! as confirmed recoverable ITC, and it is not capitalised into inventory.

use rusqlite::{params, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

use crate::catalog::MAX_VALUE;
use crate::identity::{self, Permission, Session};
use crate::{Store, StoreError};

const SCHEMA: &str = include_str!("gst-schema.sql");
const STATES: &[(&str, &str)] = &[
    ("01", "Jammu and Kashmir"),
    ("02", "Himachal Pradesh"),
    ("03", "Punjab"),
    ("04", "Chandigarh"),
    ("05", "Uttarakhand"),
    ("06", "Haryana"),
    ("07", "Delhi"),
    ("08", "Rajasthan"),
    ("09", "Uttar Pradesh"),
    ("10", "Bihar"),
    ("11", "Sikkim"),
    ("12", "Arunachal Pradesh"),
    ("13", "Nagaland"),
    ("14", "Manipur"),
    ("15", "Mizoram"),
    ("16", "Tripura"),
    ("17", "Meghalaya"),
    ("18", "Assam"),
    ("19", "West Bengal"),
    ("20", "Jharkhand"),
    ("21", "Odisha"),
    ("22", "Chhattisgarh"),
    ("23", "Madhya Pradesh"),
    ("24", "Gujarat"),
    ("26", "Dadra and Nagar Haveli and Daman and Diu"),
    ("27", "Maharashtra"),
    ("29", "Karnataka"),
    ("30", "Goa"),
    ("31", "Lakshadweep"),
    ("32", "Kerala"),
    ("33", "Tamil Nadu"),
    ("34", "Puducherry"),
    ("35", "Andaman and Nicobar Islands"),
    ("36", "Telangana"),
    ("37", "Andhra Pradesh"),
    ("38", "Ladakh"),
    ("97", "Other Territory"),
    ("99", "Centre Jurisdiction"),
];
const GSTIN_CHARS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GstConfig {
    pub enabled: bool,
    pub pricing_mode: String,
    pub default_rate_bps: i64,
    pub default_cess_bps: i64,
    pub default_cess_fixed_paise: i64,
    pub revision: i64,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveGstConfig {
    pub expected_revision: i64,
    pub enabled: bool,
    pub pricing_mode: String,
    pub default_rate_bps: i64,
    pub default_cess_bps: i64,
    pub default_cess_fixed_paise: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductTax {
    pub product_id: String,
    pub hsn_sac: String,
    pub classification: String,
    pub rate_bps: i64,
    pub cess_bps: i64,
    pub cess_fixed_paise: i64,
    pub revision: i64,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveProductTax {
    pub product_id: String,
    pub expected_revision: i64,
    pub hsn_sac: String,
    pub classification: String,
    pub rate_bps: i64,
    pub cess_bps: i64,
    pub cess_fixed_paise: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DiscountInput {
    #[serde(default)]
    pub line_index: Option<i64>,
    pub kind: String,
    #[serde(default)]
    pub basis_points: Option<i64>,
    #[serde(default)]
    pub amount_paise: Option<i64>,
    #[serde(default)]
    pub reason: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GstLineSnapshot {
    pub product_id: String,
    pub hsn_sac: String,
    pub classification: String,
    pub rate_bps: i64,
    pub cess_bps: i64,
    pub quantity_milli: i64,
    pub shelf_paise: i64,
    pub discount_paise: i64,
    pub taxable_paise: i64,
    pub cgst_paise: i64,
    pub sgst_paise: i64,
    pub igst_paise: i64,
    pub cess_paise: i64,
    pub exempt_paise: i64,
    pub nil_paise: i64,
    pub zero_rated_paise: i64,
    pub non_gst_paise: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GstDocument {
    pub document_id: String,
    pub kind: String,
    pub source_id: Option<String>,
    pub business_date: String,
    pub pricing_mode: String,
    pub supply: String,
    pub place_of_supply: String,
    pub shop_state: String,
    pub counterparty_gstin: String,
    pub gstin_state_consistent: bool,
    pub components_known: bool,
    pub taxable_paise: i64,
    pub cgst_paise: i64,
    pub sgst_paise: i64,
    pub igst_paise: i64,
    pub cess_paise: i64,
    pub exempt_paise: i64,
    pub nil_paise: i64,
    pub zero_rated_paise: i64,
    pub non_gst_paise: i64,
    pub discount_paise: i64,
    pub gross_paise: i64,
    pub itc_eligibility: String,
    pub reconciliation_status: String,
    pub lines: Vec<GstLineSnapshot>,
    pub created_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SupplierTaxInput {
    pub invoice_id: String,
    pub expected_revision: i64,
    pub supplier_gstin: String,
    pub invoice_date: String,
    pub taxable_paise: i64,
    pub cgst_paise: i64,
    pub sgst_paise: i64,
    pub igst_paise: i64,
    pub cess_paise: i64,
    pub exempt_paise: i64,
    pub nil_paise: i64,
    pub zero_rated_paise: i64,
    pub non_gst_paise: i64,
    pub itc_eligibility: String,
    #[serde(default)]
    pub reason: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GstinCheck {
    pub gstin: String,
    pub valid: bool,
    pub state_code: String,
    pub state_name: String,
    pub pan: String,
    pub checksum_ok: bool,
    pub limitation: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct SaleStage {
    tax_basis_points: i64,
    place_of_supply: String,
    counterparty_gstin: String,
    discounts: Vec<DiscountInput>,
    line_product_ids: Vec<String>,
    line_quantities: Vec<i64>,
    line_prices: Vec<i64>,
}

pub(crate) fn migrate(tx: &Transaction<'_>) -> Result<(), StoreError> {
    let version: i64 = tx.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version >= 27 {
        return Ok(());
    }
    tx.execute_batch(SCHEMA)?;
    let n = tx.execute(
        "INSERT OR IGNORE INTO local_gst_config(singleton,enabled,pricing_mode,default_rate_bps,default_cess_bps,default_cess_fixed_paise,revision,updated_at,updated_by)
         VALUES(1,0,'exclusive',0,0,0,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),NULL)",
        [],
    )?;
    if n > 1 {
        return Err(StoreError::GstStorage);
    }
    Ok(())
}

impl Store {
    pub(crate) fn read_gst_config(
        &self,
        session: &Option<Session>,
    ) -> Result<GstConfig, StoreError> {
        let tx = self.0.unchecked_transaction()?;
        if let Some(s) = session {
            identity::verify(&tx, s, Permission::FinanceRead)?;
        }
        let config = load_config(&tx)?;
        tx.commit()?;
        Ok(config)
    }

    pub(crate) fn save_gst_config(
        &self,
        session: &Option<Session>,
        input: SaveGstConfig,
    ) -> Result<GstConfig, StoreError> {
        let tx = self.0.unchecked_transaction()?;
        if let Some(s) = session {
            identity::verify(&tx, s, Permission::Settings)?;
        }
        let current = load_config(&tx)?;
        if input.expected_revision != current.revision {
            return Err(StoreError::RevisionConflict);
        }
        validate_config(&input)?;
        let next = current
            .revision
            .checked_add(1)
            .ok_or(StoreError::InvalidGst)?;
        let actor = session.as_ref().map(|s| s.actor_id.as_str());
        let n = tx.execute(
            "UPDATE local_gst_config SET enabled=?1, pricing_mode=?2, default_rate_bps=?3, default_cess_bps=?4,
             default_cess_fixed_paise=?5, revision=?6, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by=?7
             WHERE singleton=1 AND revision=?8",
            params![
                i64::from(input.enabled),
                input.pricing_mode,
                input.default_rate_bps,
                input.default_cess_bps,
                input.default_cess_fixed_paise,
                next,
                actor,
                current.revision
            ],
        )?;
        if n != 1 {
            return Err(StoreError::RevisionConflict);
        }
        let saved = load_config(&tx)?;
        tx.commit()?;
        Ok(saved)
    }

    pub(crate) fn save_product_tax(
        &self,
        session: &Option<Session>,
        input: SaveProductTax,
    ) -> Result<ProductTax, StoreError> {
        let tx = self.0.unchecked_transaction()?;
        if let Some(s) = session {
            identity::verify(&tx, s, Permission::Settings)?;
        }
        validate_product_tax(&input)?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_products WHERE id=?1)",
            [&input.product_id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(StoreError::InvalidGst);
        }
        let current: Option<i64> = tx
            .query_row(
                "SELECT revision FROM local_product_tax WHERE product_id=?1",
                [&input.product_id],
                |r| r.get(0),
            )
            .optional()?;
        let revision = match current {
            None => {
                if input.expected_revision != 0 {
                    return Err(StoreError::RevisionConflict);
                }
                1
            }
            Some(rev) => {
                if input.expected_revision != rev {
                    return Err(StoreError::RevisionConflict);
                }
                rev.checked_add(1).ok_or(StoreError::InvalidGst)?
            }
        };
        let hsn = input.hsn_sac.trim().to_ascii_uppercase();
        tx.execute(
            "INSERT INTO local_product_tax(product_id,hsn_sac,classification,rate_bps,cess_bps,cess_fixed_paise,revision,updated_at)
             VALUES(?1,?2,?3,?4,?5,?6,?7,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             ON CONFLICT(product_id) DO UPDATE SET hsn_sac=excluded.hsn_sac, classification=excluded.classification,
             rate_bps=excluded.rate_bps, cess_bps=excluded.cess_bps, cess_fixed_paise=excluded.cess_fixed_paise,
             revision=excluded.revision, updated_at=excluded.updated_at",
            params![
                input.product_id,
                hsn,
                input.classification,
                input.rate_bps,
                input.cess_bps,
                input.cess_fixed_paise,
                revision
            ],
        )?;
        let saved = load_product_tax(&tx, &input.product_id)?.ok_or(StoreError::GstStorage)?;
        tx.commit()?;
        Ok(saved)
    }

    pub(crate) fn list_product_tax(
        &self,
        session: &Option<Session>,
    ) -> Result<Vec<ProductTax>, StoreError> {
        let tx = self.0.unchecked_transaction()?;
        if let Some(s) = session {
            identity::verify(&tx, s, Permission::FinanceRead)?;
        }
        let mut stmt = tx.prepare(
            "SELECT product_id,hsn_sac,classification,rate_bps,cess_bps,cess_fixed_paise,revision,updated_at
             FROM local_product_tax ORDER BY product_id",
        )?;
        let rows = stmt
            .query_map([], map_product_tax)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| StoreError::GstStorage)?;
        drop(stmt);
        tx.commit()?;
        Ok(rows)
    }

    pub(crate) fn read_gst_document(
        &self,
        session: &Option<Session>,
        document_id: &str,
    ) -> Result<Option<GstDocument>, StoreError> {
        let tx = self.0.unchecked_transaction()?;
        if let Some(s) = session {
            identity::verify(&tx, s, Permission::FinanceRead)?;
        }
        let doc = load_document(&tx, document_id)?;
        tx.commit()?;
        Ok(doc)
    }

    pub(crate) fn record_supplier_tax(
        &self,
        session: &Option<Session>,
        input: SupplierTaxInput,
    ) -> Result<GstDocument, StoreError> {
        let tx = self.0.unchecked_transaction()?;
        let actor = if let Some(s) = session {
            identity::verify(&tx, s, Permission::FinanceRead)?;
            identity::verify(&tx, s, Permission::SupplierRead)?;
            Some(s.actor_id.as_str())
        } else {
            None
        };
        let document = record_supplier_tax_in_tx(&tx, actor, &input)?;
        tx.commit()?;
        Ok(document)
    }

    pub(crate) fn gstin_check(&self, gstin: &str) -> Result<GstinCheck, StoreError> {
        Ok(check_gstin(gstin))
    }
}

fn load_config(tx: &Transaction<'_>) -> Result<GstConfig, StoreError> {
    tx.query_row(
        "SELECT enabled,pricing_mode,default_rate_bps,default_cess_bps,default_cess_fixed_paise,revision,updated_at
         FROM local_gst_config WHERE singleton=1",
        [],
        |r| {
            Ok(GstConfig {
                enabled: r.get::<_, i64>(0)? == 1,
                pricing_mode: r.get(1)?,
                default_rate_bps: r.get(2)?,
                default_cess_bps: r.get(3)?,
                default_cess_fixed_paise: r.get(4)?,
                revision: r.get(5)?,
                updated_at: r.get(6)?,
            })
        },
    )
    .map_err(|_| StoreError::GstStorage)
}

fn validate_config(input: &SaveGstConfig) -> Result<(), StoreError> {
    if input.pricing_mode != "exclusive" && input.pricing_mode != "inclusive" {
        return Err(StoreError::InvalidGst);
    }
    if !(0..=10_000).contains(&input.default_rate_bps)
        || !(0..=10_000).contains(&input.default_cess_bps)
        || !(0..=MAX_VALUE).contains(&input.default_cess_fixed_paise)
    {
        return Err(StoreError::InvalidGst);
    }
    Ok(())
}

fn validate_product_tax(input: &SaveProductTax) -> Result<(), StoreError> {
    if !matches!(
        input.classification.as_str(),
        "taxable" | "exempt" | "nil" | "zero_rated" | "non_gst"
    ) {
        return Err(StoreError::InvalidGst);
    }
    if !(0..=10_000).contains(&input.rate_bps)
        || !(0..=10_000).contains(&input.cess_bps)
        || !(0..=MAX_VALUE).contains(&input.cess_fixed_paise)
    {
        return Err(StoreError::InvalidGst);
    }
    let hsn = input.hsn_sac.trim();
    if !hsn.is_empty()
        && (!hsn.chars().all(|c| c.is_ascii_digit()) || ![4, 6, 8].contains(&hsn.len()))
    {
        return Err(StoreError::InvalidGst);
    }
    Ok(())
}

fn map_product_tax(r: &rusqlite::Row<'_>) -> rusqlite::Result<ProductTax> {
    Ok(ProductTax {
        product_id: r.get(0)?,
        hsn_sac: r.get(1)?,
        classification: r.get(2)?,
        rate_bps: r.get(3)?,
        cess_bps: r.get(4)?,
        cess_fixed_paise: r.get(5)?,
        revision: r.get(6)?,
        updated_at: r.get(7)?,
    })
}

fn load_product_tax(
    tx: &Transaction<'_>,
    product_id: &str,
) -> Result<Option<ProductTax>, StoreError> {
    tx.query_row(
        "SELECT product_id,hsn_sac,classification,rate_bps,cess_bps,cess_fixed_paise,revision,updated_at
         FROM local_product_tax WHERE product_id=?1",
        [product_id],
        map_product_tax,
    )
    .optional()
    .map_err(|_| StoreError::GstStorage)
}

#[derive(Clone, Copy)]
struct Rate {
    classification: &'static str,
    rate_bps: i64,
    cess_bps: i64,
    cess_fixed_paise: i64,
}

fn rate_for(
    tx: &Transaction<'_>,
    product_id: &str,
    fallback_bps: i64,
) -> Result<(Rate, String), StoreError> {
    let row = load_product_tax(tx, product_id)?;
    if let Some(tax) = row {
        let classification = match tax.classification.as_str() {
            "taxable" => "taxable",
            "exempt" => "exempt",
            "nil" => "nil",
            "zero_rated" => "zero_rated",
            "non_gst" => "non_gst",
            _ => return Err(StoreError::GstStorage),
        };
        let hsn = tax.hsn_sac;
        return Ok((
            Rate {
                classification,
                rate_bps: tax.rate_bps,
                cess_bps: tax.cess_bps,
                cess_fixed_paise: tax.cess_fixed_paise,
            },
            hsn,
        ));
    }
    let config = load_config(tx)?;
    Ok((
        Rate {
            classification: "taxable",
            rate_bps: fallback_bps,
            cess_bps: config.default_cess_bps,
            cess_fixed_paise: config.default_cess_fixed_paise,
        },
        String::new(),
    ))
}

/// Half-up integer division. Independent of floating point.
pub(crate) fn div_half_up(numerator: i128, denominator: i128) -> Result<i64, StoreError> {
    if denominator <= 0 {
        return Err(StoreError::InvalidGst);
    }
    let negative = numerator < 0;
    let n = numerator.unsigned_abs();
    let d = denominator as u128;
    let q = n / d;
    let rem = n % d;
    let rounded = if rem * 2 >= d { q + 1 } else { q };
    let signed = if negative {
        -(rounded as i128)
    } else {
        rounded as i128
    };
    i64::try_from(signed).map_err(|_| StoreError::InvalidGst)
}

/// Split `total` across positive weights. Remainder paise go to the largest
/// weight, then the earliest index, so the same inputs always produce the same split.
pub(crate) fn allocate(total: i64, weights: &[i64]) -> Result<Vec<i64>, StoreError> {
    if total < 0 || weights.iter().any(|w| *w < 0) {
        return Err(StoreError::InvalidDiscount);
    }
    let sum: i128 = weights.iter().map(|w| *w as i128).sum();
    if sum == 0 {
        if total == 0 {
            return Ok(vec![0; weights.len()]);
        }
        return Err(StoreError::InvalidDiscount);
    }
    if total as i128 > sum {
        return Err(StoreError::InvalidDiscount);
    }
    let mut shares = Vec::with_capacity(weights.len());
    let mut used = 0i128;
    let mut remainders: Vec<(u128, usize, i64)> = Vec::new();
    for (index, weight) in weights.iter().enumerate() {
        let product = (*weight as i128) * (total as i128);
        let base = product / sum;
        let rem = (product % sum) as u128;
        used += base;
        shares.push(base as i64);
        remainders.push((rem, index, *weight));
    }
    let mut leftover = (total as i128) - used;
    remainders.sort_by(|a, b| b.0.cmp(&a.0).then(b.2.cmp(&a.2)).then(a.1.cmp(&b.1)));
    for (_, index, _) in remainders {
        if leftover == 0 {
            break;
        }
        shares[index] += 1;
        leftover -= 1;
    }
    if leftover != 0 || shares.iter().sum::<i64>() != total {
        return Err(StoreError::InvalidDiscount);
    }
    Ok(shares)
}

#[derive(Clone)]
struct ComputedLine {
    product_id: String,
    hsn: String,
    classification: String,
    rate_bps: i64,
    cess_bps: i64,
    quantity_milli: i64,
    shelf_paise: i64,
    discount_paise: i64,
    taxable_paise: i64,
    cgst_paise: i64,
    sgst_paise: i64,
    igst_paise: i64,
    cess_paise: i64,
    exempt_paise: i64,
    nil_paise: i64,
    zero_rated_paise: i64,
    non_gst_paise: i64,
}

struct ComputedSale {
    lines: Vec<ComputedLine>,
    subtotal_paise: i64,
    tax_paise: i64,
    line_totals: Vec<i64>,
    supply: String,
    place_of_supply: String,
    shop_state: String,
    counterparty_gstin: String,
    gstin_consistent: bool,
    pricing_mode: String,
    components_known: bool,
}

fn shop_state(tx: &Transaction<'_>) -> Result<String, StoreError> {
    tx.query_row(
        "SELECT state_code FROM local_shop_profile WHERE singleton=1",
        [],
        |r| r.get(0),
    )
    .map_err(|_| StoreError::GstStorage)
}

fn business_date(tx: &Transaction<'_>) -> Result<String, StoreError> {
    tx.query_row(
        "SELECT date(strftime('%Y-%m-%dT%H:%M:%fZ','now'), '+330 minutes')",
        [],
        |r| r.get(0),
    )
    .map_err(|_| StoreError::GstStorage)
}

fn now(tx: &Transaction<'_>) -> Result<String, StoreError> {
    tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
        r.get(0)
    })
    .map_err(|_| StoreError::GstStorage)
}

/// Stage a sale's GST and discount snapshot. The existing billing path still
/// posts the exclusive scalar tax. This does not change that total.
pub(crate) fn stage_sale(
    tx: &Transaction<'_>,
    operation_id: &str,
    tax_basis_points: i64,
    lines: &[(String, i64, i64, i64)],
    discounts: &[DiscountInput],
    place_of_supply: &str,
    counterparty_gstin: &str,
) -> Result<(i64, i64, Vec<i64>), StoreError> {
    let computed = compute_sale(
        tx,
        tax_basis_points,
        lines,
        discounts,
        place_of_supply,
        counterparty_gstin,
    )?;
    let stage = SaleStage {
        tax_basis_points,
        place_of_supply: computed.place_of_supply.clone(),
        counterparty_gstin: computed.counterparty_gstin.clone(),
        discounts: discounts.to_vec(),
        line_product_ids: lines.iter().map(|l| l.0.clone()).collect(),
        line_quantities: lines.iter().map(|l| l.1).collect(),
        line_prices: lines.iter().map(|l| l.2).collect(),
    };
    let payload = serde_json::to_string(&stage).map_err(|_| StoreError::InvalidGst)?;
    let totals =
        serde_json::to_string(&computed.line_totals).map_err(|_| StoreError::InvalidGst)?;
    let existing: Option<String> = tx
        .query_row(
            "SELECT gst_json FROM local_gst_sale_stage WHERE operation_id=?1",
            [operation_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| StoreError::GstStorage)?;
    if let Some(previous) = existing {
        if previous != payload {
            return Err(StoreError::OperationConflict);
        }
        return Ok((
            computed.subtotal_paise,
            computed.tax_paise,
            computed.line_totals,
        ));
    }
    let n = tx.execute(
        "INSERT INTO local_gst_sale_stage(operation_id,subtotal_paise,tax_paise,line_totals,gst_json)
         VALUES(?1,?2,?3,?4,?5)",
        params![
            operation_id,
            computed.subtotal_paise,
            computed.tax_paise,
            totals,
            payload,
        ],
    )?;
    if n != 1 {
        return Err(StoreError::GstStorage);
    }
    Ok((
        computed.subtotal_paise,
        computed.tax_paise,
        computed.line_totals,
    ))
}

pub(crate) fn staged_price(
    tx: &Transaction<'_>,
    operation_id: &str,
    product_id: &str,
) -> Result<Option<i64>, StoreError> {
    let raw: Option<String> = tx
        .query_row(
            "SELECT gst_json FROM local_gst_sale_stage WHERE operation_id=?1",
            [operation_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| StoreError::GstStorage)?;
    let Some(raw) = raw else {
        return Ok(None);
    };
    let stage: SaleStage = serde_json::from_str(&raw).map_err(|_| StoreError::GstStorage)?;
    let price = stage
        .line_product_ids
        .iter()
        .zip(stage.line_prices.iter())
        .find(|(id, _)| *id == product_id)
        .map(|(_, price)| *price);
    Ok(price)
}

/// When GST is enabled, an ordinary sale gets a component snapshot in the same
/// transaction. A product tax row overrides the cashier rate. No row keeps that
/// rate, so enabling GST does not silently change the amount.
pub(crate) fn stage_enabled_sale(
    tx: &Transaction<'_>,
    operation_id: &str,
    tax_basis_points: i64,
    lines: &[(String, i64, i64, i64)],
) -> Result<(), StoreError> {
    if take_staged_totals(tx, operation_id)?.is_some() {
        return Ok(());
    }
    let enabled: i64 = tx
        .query_row(
            "SELECT enabled FROM local_gst_config WHERE singleton=1",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if enabled != 1 {
        return Ok(());
    }
    stage_sale(tx, operation_id, tax_basis_points, lines, &[], "", "")?;
    Ok(())
}
pub(crate) fn take_staged_totals(
    tx: &Transaction<'_>,
    operation_id: &str,
) -> Result<Option<(i64, i64, Vec<i64>)>, StoreError> {
    let row: Option<(i64, i64, String)> = tx
        .query_row(
            "SELECT subtotal_paise,tax_paise,line_totals FROM local_gst_sale_stage WHERE operation_id=?1",
            [operation_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|_| StoreError::GstStorage)?;
    Ok(row.map(|(subtotal, tax, raw)| {
        let totals: Vec<i64> = serde_json::from_str(&raw).unwrap_or_default();
        (subtotal, tax, totals)
    }))
}

/// Persist the staged snapshot once the invoice row exists. Idempotent.
pub(crate) fn commit_sale(
    tx: &Transaction<'_>,
    operation_id: &str,
    actor: Option<&str>,
) -> Result<(), StoreError> {
    let raw: Option<String> = tx
        .query_row(
            "SELECT gst_json FROM local_gst_sale_stage WHERE operation_id=?1",
            [operation_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| StoreError::GstStorage)?;
    let Some(raw) = raw else {
        return Ok(());
    };
    let already: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM local_gst_documents WHERE document_id=?1)",
        [operation_id],
        |r| r.get(0),
    )?;
    if already {
        return Ok(());
    }
    let stage: SaleStage = serde_json::from_str(&raw).map_err(|_| StoreError::GstStorage)?;
    let lines: Vec<(String, i64, i64, i64)> = stage
        .line_product_ids
        .iter()
        .zip(stage.line_quantities.iter())
        .zip(stage.line_prices.iter())
        .map(|((id, qty), price)| (id.clone(), *qty, *price, 0))
        .collect();
    let computed = compute_sale(
        tx,
        stage.tax_basis_points,
        &lines,
        &stage.discounts,
        &stage.place_of_supply,
        &stage.counterparty_gstin,
    )?;
    persist_document(
        tx,
        operation_id,
        "sale",
        Some(operation_id),
        actor,
        &computed,
        "not_applicable",
        "not_applicable",
    )?;
    persist_discounts(tx, operation_id, actor, &stage.discounts, &computed)?;
    post_output_journal(tx, operation_id, &computed, false)?;
    post_discount_journal(tx, operation_id, &computed)?;
    Ok(())
}

fn compute_sale(
    tx: &Transaction<'_>,
    tax_basis_points: i64,
    lines: &[(String, i64, i64, i64)],
    discounts: &[DiscountInput],
    place_of_supply: &str,
    counterparty_gstin: &str,
) -> Result<ComputedSale, StoreError> {
    if !(0..=10_000).contains(&tax_basis_points) || lines.is_empty() {
        return Err(StoreError::InvalidGst);
    }
    let config = load_config(tx)?;
    let shop = shop_state(tx)?;
    let pos = if place_of_supply.trim().is_empty() {
        shop.clone()
    } else {
        place_of_supply.trim().to_string()
    };
    if STATES.iter().all(|(code, _)| *code != pos) {
        return Err(StoreError::InvalidGst);
    }
    let gstin = counterparty_gstin.trim().to_ascii_uppercase();
    let check = if gstin.is_empty() {
        None
    } else {
        let checked = check_gstin(&gstin);
        if !checked.valid {
            return Err(StoreError::InvalidGstin);
        }
        Some(checked)
    };
    let consistent = check.as_ref().map(|c| c.state_code == pos).unwrap_or(true);
    let supply = if shop.is_empty() || pos.is_empty() {
        "unknown".to_string()
    } else if shop == pos {
        "intra".to_string()
    } else {
        "inter".to_string()
    };
    let mut shelves = Vec::with_capacity(lines.len());
    for (product_id, quantity, price, _) in lines {
        if product_id.is_empty() || *quantity <= 0 || *price < 0 {
            return Err(StoreError::InvalidGst);
        }
        let shelf = crate::billing::line_total(*quantity, *price)?;
        shelves.push(shelf);
    }
    let mut line_discounts = vec![0i64; lines.len()];
    for discount in discounts {
        apply_discount(&mut line_discounts, &shelves, discount)?;
    }
    let mut computed_lines = Vec::with_capacity(lines.len());
    let mut subtotal = 0i64;
    let mut tax = 0i64;
    let mut line_totals = Vec::with_capacity(lines.len());
    let components_known = config.enabled;
    for (index, (product_id, quantity, price, _)) in lines.iter().enumerate() {
        let shelf = shelves[index];
        let discount = line_discounts[index];
        let net = shelf
            .checked_sub(discount)
            .ok_or(StoreError::InvalidDiscount)?;
        let (rate, hsn) = rate_for(tx, product_id, tax_basis_points)?;
        let cess_fixed = if config.enabled {
            rate.cess_fixed_paise
        } else {
            0
        };
        let mut line = ComputedLine {
            product_id: product_id.clone(),
            hsn,
            classification: rate.classification.to_string(),
            rate_bps: if config.enabled {
                rate.rate_bps
            } else {
                tax_basis_points
            },
            cess_bps: if config.enabled { rate.cess_bps } else { 0 },
            quantity_milli: *quantity,
            shelf_paise: shelf,
            discount_paise: discount,
            taxable_paise: 0,
            cgst_paise: 0,
            sgst_paise: 0,
            igst_paise: 0,
            cess_paise: 0,
            exempt_paise: 0,
            nil_paise: 0,
            zero_rated_paise: 0,
            non_gst_paise: 0,
        };
        let (base, components) = if !config.enabled {
            // Preserve the historical exclusive scalar exactly. Components stay unknown.
            line.classification = "unknown".to_string();
            line.taxable_paise = net;
            let line_tax = crate::billing::tax_total(net, tax_basis_points)?;
            (net, line_tax)
        } else {
            split_components(
                &mut line,
                net,
                config.pricing_mode == "inclusive",
                &supply,
                *quantity,
                cess_fixed,
            )?
        };
        let _ = base;
        let inclusive = config.enabled && config.pricing_mode == "inclusive";
        // Inclusive prices already contain tax. The billing subtotal is the
        // extracted taxable value, and the billing tax is the extracted components,
        // so subtotal + tax equals the inclusive net rather than adding tax twice.
        let billing_base = if inclusive { line.taxable_paise } else { net };
        subtotal = subtotal
            .checked_add(billing_base)
            .ok_or(StoreError::InvalidGst)?;
        let billing_tax = if config.enabled {
            line.cgst_paise + line.sgst_paise + line.igst_paise + line.cess_paise
        } else {
            components
        };
        tax = tax.checked_add(billing_tax).ok_or(StoreError::InvalidGst)?;
        // Line totals stay pre-tax so a later return, which prorates the line
        // and then the original tax, does not add tax a second time.
        let line_total = if inclusive {
            line.taxable_paise
                + line.exempt_paise
                + line.nil_paise
                + line.zero_rated_paise
                + line.non_gst_paise
        } else {
            net
        };
        line_totals.push(line_total);
        computed_lines.push(line);
    }
    // When GST is off, the invoice tax must match the existing invoice-level scalar
    // on the post-discount subtotal, not a sum of per-line taxes that can drift by a paise.
    if !config.enabled {
        tax = crate::billing::tax_total(subtotal, tax_basis_points)?;
    }
    Ok(ComputedSale {
        lines: computed_lines,
        subtotal_paise: subtotal,
        tax_paise: tax,
        line_totals,
        supply,
        place_of_supply: pos,
        shop_state: shop,
        counterparty_gstin: gstin,
        gstin_consistent: consistent,
        pricing_mode: if config.enabled {
            config.pricing_mode
        } else {
            "exclusive".to_string()
        },
        components_known,
    })
}

fn apply_discount(
    line_discounts: &mut [i64],
    shelves: &[i64],
    discount: &DiscountInput,
) -> Result<(), StoreError> {
    match discount.kind.as_str() {
        "item_fixed" | "item_percent" => {
            let index = discount.line_index.ok_or(StoreError::InvalidDiscount)?;
            if index < 0 || index as usize >= shelves.len() {
                return Err(StoreError::InvalidDiscount);
            }
            let amount = discount_amount(shelves[index as usize], discount)?;
            let next = line_discounts[index as usize]
                .checked_add(amount)
                .ok_or(StoreError::InvalidDiscount)?;
            if next > shelves[index as usize] {
                return Err(StoreError::InvalidDiscount);
            }
            line_discounts[index as usize] = next;
        }
        "invoice_fixed" | "invoice_percent" => {
            let remaining: Vec<i64> = shelves
                .iter()
                .zip(line_discounts.iter())
                .map(|(shelf, used)| shelf - used)
                .collect();
            let base: i64 = remaining.iter().sum();
            let amount = discount_amount(base, discount)?;
            let shares = allocate(amount, &remaining)?;
            for (slot, share) in line_discounts.iter_mut().zip(shares) {
                *slot = slot.checked_add(share).ok_or(StoreError::InvalidDiscount)?;
            }
        }
        _ => return Err(StoreError::InvalidDiscount),
    }
    Ok(())
}

fn discount_amount(base: i64, discount: &DiscountInput) -> Result<i64, StoreError> {
    if base < 0 {
        return Err(StoreError::InvalidDiscount);
    }
    let amount = match discount.kind.as_str() {
        "item_percent" | "invoice_percent" => {
            let bps = discount.basis_points.ok_or(StoreError::InvalidDiscount)?;
            if !(0..=10_000).contains(&bps) {
                return Err(StoreError::InvalidDiscount);
            }
            div_half_up(base as i128 * bps as i128, 10_000)?
        }
        "item_fixed" | "invoice_fixed" => {
            discount.amount_paise.ok_or(StoreError::InvalidDiscount)?
        }
        _ => return Err(StoreError::InvalidDiscount),
    };
    if amount < 0 || amount > base {
        return Err(StoreError::InvalidDiscount);
    }
    Ok(amount)
}

fn split_components(
    line: &mut ComputedLine,
    net: i64,
    inclusive: bool,
    supply: &str,
    quantity_milli: i64,
    cess_fixed_paise: i64,
) -> Result<(i64, i64), StoreError> {
    match line.classification.as_str() {
        "exempt" => {
            line.exempt_paise = net;
            line.rate_bps = 0;
            line.cess_bps = 0;
            return Ok((net, 0));
        }
        "nil" => {
            line.nil_paise = net;
            line.rate_bps = 0;
            line.cess_bps = 0;
            return Ok((net, 0));
        }
        "non_gst" => {
            line.non_gst_paise = net;
            line.rate_bps = 0;
            line.cess_bps = 0;
            return Ok((net, 0));
        }
        "zero_rated" => {
            line.zero_rated_paise = net;
            line.rate_bps = 0;
            line.cess_bps = 0;
            return Ok((net, 0));
        }
        "taxable" => {}
        _ => return Err(StoreError::InvalidGst),
    }
    let fixed = div_half_up(quantity_milli as i128 * cess_fixed_paise as i128, 1_000)?;
    if fixed < 0 || fixed > net {
        return Err(StoreError::InvalidGst);
    }
    let combined = line
        .rate_bps
        .checked_add(line.cess_bps)
        .ok_or(StoreError::InvalidGst)?;
    let (taxable, gst, cess_ad) = if inclusive {
        let after_fixed = net.checked_sub(fixed).ok_or(StoreError::InvalidGst)?;
        let divisor = 10_000i128 + combined as i128;
        let taxable = div_half_up(after_fixed as i128 * 10_000, divisor)?;
        let gst = div_half_up(after_fixed as i128 * line.rate_bps as i128, divisor)?;
        let cess_ad = after_fixed
            .checked_sub(taxable)
            .and_then(|v| v.checked_sub(gst))
            .ok_or(StoreError::InvalidGst)?;
        if cess_ad < 0 {
            return Err(StoreError::InvalidGst);
        }
        (taxable, gst, cess_ad)
    } else {
        let taxable = net;
        let gst = div_half_up(taxable as i128 * line.rate_bps as i128, 10_000)?;
        let cess_ad = div_half_up(taxable as i128 * line.cess_bps as i128, 10_000)?;
        (taxable, gst, cess_ad)
    };
    line.taxable_paise = taxable;
    line.cess_paise = cess_ad.checked_add(fixed).ok_or(StoreError::InvalidGst)?;
    match supply {
        "intra" => {
            let half = gst / 2;
            let other = gst - half;
            // Odd paise stay on CGST so the split is deterministic and sums to GST.
            line.cgst_paise = other;
            line.sgst_paise = half;
        }
        "inter" => line.igst_paise = gst,
        _ => return Err(StoreError::InvalidGst),
    }
    let components = line.cgst_paise + line.sgst_paise + line.igst_paise + line.cess_paise;
    Ok((taxable, components))
}

fn persist_document(
    tx: &Transaction<'_>,
    document_id: &str,
    kind: &str,
    source_id: Option<&str>,
    actor: Option<&str>,
    computed: &ComputedSale,
    itc: &str,
    reconciliation: &str,
) -> Result<(), StoreError> {
    let date = business_date(tx)?;
    let created = now(tx)?;
    let taxable: i64 = computed.lines.iter().map(|l| l.taxable_paise).sum();
    let cgst: i64 = computed.lines.iter().map(|l| l.cgst_paise).sum();
    let sgst: i64 = computed.lines.iter().map(|l| l.sgst_paise).sum();
    let igst: i64 = computed.lines.iter().map(|l| l.igst_paise).sum();
    let cess: i64 = computed.lines.iter().map(|l| l.cess_paise).sum();
    let exempt: i64 = computed.lines.iter().map(|l| l.exempt_paise).sum();
    let nil: i64 = computed.lines.iter().map(|l| l.nil_paise).sum();
    let zero: i64 = computed.lines.iter().map(|l| l.zero_rated_paise).sum();
    let non_gst: i64 = computed.lines.iter().map(|l| l.non_gst_paise).sum();
    let discount: i64 = computed.lines.iter().map(|l| l.discount_paise).sum();
    let gross = [taxable, zero, exempt, nil, non_gst, cgst, sgst, igst, cess]
        .into_iter()
        .try_fold(0i64, |sum, part| sum.checked_add(part))
        .ok_or(StoreError::InvalidGst)?;
    let snapshot = serde_json::json!({
        "pricingMode": computed.pricing_mode,
        "supply": computed.supply,
        "rates": computed.lines.iter().map(|l| serde_json::json!({
            "productId": l.product_id,
            "hsnSac": l.hsn,
            "classification": l.classification,
            "rateBps": l.rate_bps,
            "cessBps": l.cess_bps,
        })).collect::<Vec<_>>(),
    });
    tx.execute(
        "INSERT INTO local_gst_documents(
            document_id,kind,source_id,business_date,pricing_mode,supply,place_of_supply,shop_state,
            counterparty_gstin,gstin_state_consistent,components_known,taxable_paise,cgst_paise,sgst_paise,
            igst_paise,cess_paise,exempt_paise,nil_paise,zero_rated_paise,non_gst_paise,discount_paise,
            gross_paise,itc_eligibility,reconciliation_status,rate_snapshot,created_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26)",
        params![
            document_id,
            kind,
            source_id,
            date,
            computed.pricing_mode,
            computed.supply,
            computed.place_of_supply,
            computed.shop_state,
            computed.counterparty_gstin,
            i64::from(computed.gstin_consistent),
            i64::from(computed.components_known),
            taxable,
            cgst,
            sgst,
            igst,
            cess,
            exempt,
            nil,
            zero,
            non_gst,
            discount,
            gross,
            itc,
            reconciliation,
            snapshot.to_string(),
            created,
        ],
    )?;
    for (index, line) in computed.lines.iter().enumerate() {
        tx.execute(
            "INSERT INTO local_gst_lines(
                document_id,line_index,product_id,hsn_sac,classification,rate_bps,cess_bps,quantity_milli,
                shelf_paise,discount_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,cess_paise,
                exempt_paise,nil_paise,zero_rated_paise,non_gst_paise)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
            params![
                document_id,
                index as i64,
                line.product_id,
                line.hsn,
                line.classification,
                line.rate_bps,
                line.cess_bps,
                line.quantity_milli,
                line.shelf_paise,
                line.discount_paise,
                line.taxable_paise,
                line.cgst_paise,
                line.sgst_paise,
                line.igst_paise,
                line.cess_paise,
                line.exempt_paise,
                line.nil_paise,
                line.zero_rated_paise,
                line.non_gst_paise,
            ],
        )?;
    }
    let payload = serde_json::json!({"kind": kind, "gross": gross});
    tx.execute(
        "INSERT INTO local_gst_ops(operation_id,kind,request,payload,actor_id,business_date)
         VALUES(?1,?2,?3,?4,?5,?6)",
        params![
            document_id,
            kind,
            payload.to_string(),
            payload.to_string(),
            actor,
            date
        ],
    )?;
    Ok(())
}

fn persist_discounts(
    tx: &Transaction<'_>,
    document_id: &str,
    actor: Option<&str>,
    discounts: &[DiscountInput],
    computed: &ComputedSale,
) -> Result<(), StoreError> {
    let created = now(tx)?;
    for discount in discounts {
        let allocated = match discount.kind.as_str() {
            "item_fixed" | "item_percent" => {
                let index = discount.line_index.ok_or(StoreError::InvalidDiscount)? as usize;
                computed
                    .lines
                    .get(index)
                    .map(|l| l.discount_paise)
                    .unwrap_or(0)
            }
            _ => computed.lines.iter().map(|l| l.discount_paise).sum(),
        };
        let requested = discount.amount_paise.unwrap_or(allocated);
        tx.execute(
            "INSERT INTO local_discount_events(
                operation_id,document_id,line_index,kind,basis_points,requested_paise,allocated_paise,
                authorized_by,reason,created_at)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![
                document_id,
                document_id,
                discount.line_index,
                discount.kind,
                discount.basis_points,
                requested,
                allocated,
                actor,
                discount.reason.trim(),
                created,
            ],
        )?;
    }
    Ok(())
}

fn post_output_journal(
    tx: &Transaction<'_>,
    operation_id: &str,
    computed: &ComputedSale,
    reversal: bool,
) -> Result<(), StoreError> {
    if !computed.components_known {
        return Ok(());
    }
    let sign = if reversal { -1 } else { 1 };
    let suffix = if reversal { "_reversal" } else { "" };
    let accounts = [
        (
            format!("output_cgst{suffix}"),
            sign * computed.lines.iter().map(|l| l.cgst_paise).sum::<i64>(),
        ),
        (
            format!("output_sgst{suffix}"),
            sign * computed.lines.iter().map(|l| l.sgst_paise).sum::<i64>(),
        ),
        (
            format!("output_igst{suffix}"),
            sign * computed.lines.iter().map(|l| l.igst_paise).sum::<i64>(),
        ),
        (
            format!("output_cess{suffix}"),
            sign * computed.lines.iter().map(|l| l.cess_paise).sum::<i64>(),
        ),
    ];
    for (account, amount) in accounts {
        if amount == 0 {
            continue;
        }
        tx.execute(
            "INSERT INTO local_gst_journal(operation_id,account,amount_paise) VALUES(?1,?2,?3)",
            params![operation_id, account, amount],
        )?;
    }
    Ok(())
}

fn post_discount_journal(
    tx: &Transaction<'_>,
    operation_id: &str,
    computed: &ComputedSale,
) -> Result<(), StoreError> {
    let discount: i64 = computed.lines.iter().map(|l| l.discount_paise).sum();
    if discount == 0 {
        return Ok(());
    }
    // Balanced pair. The billing revenue line is already net of this discount,
    // so this pair is the audit trail and must not be added to profit again.
    tx.execute(
        "INSERT INTO local_gst_journal(operation_id,account,amount_paise) VALUES(?1,'sales_discount',?2)",
        params![operation_id, -discount],
    )?;
    tx.execute(
        "INSERT INTO local_gst_journal(operation_id,account,amount_paise) VALUES(?1,'discount_contra',?2)",
        params![operation_id, discount],
    )?;
    Ok(())
}

fn load_document(
    tx: &Transaction<'_>,
    document_id: &str,
) -> Result<Option<GstDocument>, StoreError> {
    let header = tx
        .query_row(
            "SELECT document_id,kind,source_id,business_date,pricing_mode,supply,place_of_supply,shop_state,
                    counterparty_gstin,gstin_state_consistent,components_known,taxable_paise,cgst_paise,
                    sgst_paise,igst_paise,cess_paise,exempt_paise,nil_paise,zero_rated_paise,non_gst_paise,
                    discount_paise,gross_paise,itc_eligibility,reconciliation_status,created_at
             FROM local_gst_documents WHERE document_id=?1",
            [document_id],
            |r| {
                Ok(GstDocument {
                    document_id: r.get(0)?,
                    kind: r.get(1)?,
                    source_id: r.get(2)?,
                    business_date: r.get(3)?,
                    pricing_mode: r.get(4)?,
                    supply: r.get(5)?,
                    place_of_supply: r.get(6)?,
                    shop_state: r.get(7)?,
                    counterparty_gstin: r.get(8)?,
                    gstin_state_consistent: r.get::<_, i64>(9)? == 1,
                    components_known: r.get::<_, i64>(10)? == 1,
                    taxable_paise: r.get(11)?,
                    cgst_paise: r.get(12)?,
                    sgst_paise: r.get(13)?,
                    igst_paise: r.get(14)?,
                    cess_paise: r.get(15)?,
                    exempt_paise: r.get(16)?,
                    nil_paise: r.get(17)?,
                    zero_rated_paise: r.get(18)?,
                    non_gst_paise: r.get(19)?,
                    discount_paise: r.get(20)?,
                    gross_paise: r.get(21)?,
                    itc_eligibility: r.get(22)?,
                    reconciliation_status: r.get(23)?,
                    lines: Vec::new(),
                    created_at: r.get(24)?,
                })
            },
        )
        .optional()
        .map_err(|_| StoreError::GstStorage)?;
    let Some(mut document) = header else {
        return Ok(None);
    };
    let mut stmt = tx.prepare(
        "SELECT product_id,hsn_sac,classification,rate_bps,cess_bps,quantity_milli,shelf_paise,discount_paise,
                taxable_paise,cgst_paise,sgst_paise,igst_paise,cess_paise,exempt_paise,nil_paise,
                zero_rated_paise,non_gst_paise
         FROM local_gst_lines WHERE document_id=?1 ORDER BY line_index",
    )?;
    document.lines = stmt
        .query_map([document_id], |r| {
            Ok(GstLineSnapshot {
                product_id: r.get(0)?,
                hsn_sac: r.get(1)?,
                classification: r.get(2)?,
                rate_bps: r.get(3)?,
                cess_bps: r.get(4)?,
                quantity_milli: r.get(5)?,
                shelf_paise: r.get(6)?,
                discount_paise: r.get(7)?,
                taxable_paise: r.get(8)?,
                cgst_paise: r.get(9)?,
                sgst_paise: r.get(10)?,
                igst_paise: r.get(11)?,
                cess_paise: r.get(12)?,
                exempt_paise: r.get(13)?,
                nil_paise: r.get(14)?,
                zero_rated_paise: r.get(15)?,
                non_gst_paise: r.get(16)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StoreError::GstStorage)?;
    Ok(Some(document))
}

fn record_supplier_tax_in_tx(
    tx: &Transaction<'_>,
    actor: Option<&str>,
    input: &SupplierTaxInput,
) -> Result<GstDocument, StoreError> {
    validate_supplier_tax(input)?;
    let invoice = tx
        .query_row(
            "SELECT supplier_id,total_paise,revision,reference FROM local_supplier_invoices WHERE id=?1",
            [&input.invoice_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, Option<String>>(3)?)),
        )
        .optional()
        .map_err(|_| StoreError::GstStorage)?
        .ok_or(StoreError::InvalidGst)?;
    if input.expected_revision != invoice.2 {
        return Err(StoreError::RevisionConflict);
    }
    let gross = input.taxable_paise
        + input.zero_rated_paise
        + input.exempt_paise
        + input.nil_paise
        + input.non_gst_paise
        + input.cgst_paise
        + input.sgst_paise
        + input.igst_paise
        + input.cess_paise;
    if gross != invoice.1 {
        return Err(StoreError::SupplierTaxMismatch);
    }
    let existing: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM local_supplier_tax WHERE invoice_id=?1)",
        [&input.invoice_id],
        |r| r.get(0),
    )?;
    if existing {
        return Err(StoreError::OperationConflict);
    }
    let gstin = input.supplier_gstin.trim().to_ascii_uppercase();
    if !gstin.is_empty() && !check_gstin(&gstin).valid {
        return Err(StoreError::InvalidGstin);
    }
    let itc = match input.itc_eligibility.as_str() {
        "unverified" | "ineligible" | "eligible_pending_reconciliation" => {
            input.itc_eligibility.as_str()
        }
        _ => return Err(StoreError::InvalidGst),
    };
    if itc == "eligible_pending_reconciliation" && gstin.is_empty() {
        return Err(StoreError::InvalidGst);
    }
    let shop = shop_state(tx)?;
    let supply = if gstin.is_empty() || shop.is_empty() {
        "unknown"
    } else if &gstin[..2] == shop {
        "intra"
    } else {
        "inter"
    };
    if supply == "intra" && (input.igst_paise != 0 || input.cgst_paise != input.sgst_paise) {
        return Err(StoreError::SupplierTaxMismatch);
    }
    if supply == "inter" && (input.cgst_paise != 0 || input.sgst_paise != 0) {
        return Err(StoreError::SupplierTaxMismatch);
    }
    let date = business_date(tx)?;
    let created = now(tx)?;
    tx.execute(
        "INSERT INTO local_supplier_tax(
            invoice_id,supplier_gstin,invoice_date,taxable_paise,cgst_paise,sgst_paise,igst_paise,cess_paise,
            exempt_paise,nil_paise,zero_rated_paise,non_gst_paise,gross_paise,itc_eligibility,
            reconciliation_status,components_known)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,'unreconciled',1)",
        params![
            input.invoice_id,
            gstin,
            input.invoice_date,
            input.taxable_paise,
            input.cgst_paise,
            input.sgst_paise,
            input.igst_paise,
            input.cess_paise,
            input.exempt_paise,
            input.nil_paise,
            input.zero_rated_paise,
            input.non_gst_paise,
            gross,
            itc,
        ],
    )?;
    // The existing payables row already includes this gross. Input tax is a
    // memorandum split, not a second liability.
    post_input_memo(tx, &input.invoice_id, input, itc)?;
    tx.execute(
        "INSERT INTO local_gst_ops(operation_id,kind,request,payload,actor_id,business_date)
         VALUES(?1,'purchase',?2,?3,?4,?5)",
        params![
            input.invoice_id,
            serde_json::to_string(input).map_err(|_| StoreError::InvalidGst)?,
            input.reason,
            actor,
            date,
        ],
    )?;
    let document = GstDocument {
        document_id: input.invoice_id.clone(),
        kind: "purchase".into(),
        source_id: Some(input.invoice_id.clone()),
        business_date: date,
        pricing_mode: "exclusive".into(),
        supply: supply.into(),
        place_of_supply: shop.clone(),
        shop_state: shop,
        counterparty_gstin: gstin,
        gstin_state_consistent: true,
        components_known: true,
        taxable_paise: input.taxable_paise,
        cgst_paise: input.cgst_paise,
        sgst_paise: input.sgst_paise,
        igst_paise: input.igst_paise,
        cess_paise: input.cess_paise,
        exempt_paise: input.exempt_paise,
        nil_paise: input.nil_paise,
        zero_rated_paise: input.zero_rated_paise,
        non_gst_paise: input.non_gst_paise,
        discount_paise: 0,
        gross_paise: gross,
        itc_eligibility: itc.into(),
        reconciliation_status: "unreconciled".into(),
        lines: Vec::new(),
        created_at: created,
    };
    persist_supplier_document(tx, &document)?;
    Ok(document)
}

fn persist_supplier_document(
    tx: &Transaction<'_>,
    document: &GstDocument,
) -> Result<(), StoreError> {
    tx.execute(
        "INSERT INTO local_gst_documents(
            document_id,kind,source_id,business_date,pricing_mode,supply,place_of_supply,shop_state,
            counterparty_gstin,gstin_state_consistent,components_known,taxable_paise,cgst_paise,sgst_paise,
            igst_paise,cess_paise,exempt_paise,nil_paise,zero_rated_paise,non_gst_paise,discount_paise,
            gross_paise,itc_eligibility,reconciliation_status,rate_snapshot,created_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,1,1,?10,?11,?12,?13,?14,?15,?16,?17,?18,0,?19,?20,?21,'{}',?22)",
        params![
            format!("purchase:{}", document.document_id),
            "purchase",
            document.source_id,
            document.business_date,
            document.pricing_mode,
            document.supply,
            document.place_of_supply,
            document.shop_state,
            document.counterparty_gstin,
            document.taxable_paise,
            document.cgst_paise,
            document.sgst_paise,
            document.igst_paise,
            document.cess_paise,
            document.exempt_paise,
            document.nil_paise,
            document.zero_rated_paise,
            document.non_gst_paise,
            document.gross_paise,
            document.itc_eligibility,
            document.reconciliation_status,
            document.created_at,
        ],
    )?;
    Ok(())
}

fn post_input_memo(
    tx: &Transaction<'_>,
    operation_id: &str,
    input: &SupplierTaxInput,
    itc: &str,
) -> Result<(), StoreError> {
    let suffix = if itc == "ineligible" {
        "_ineligible"
    } else {
        "_unverified"
    };
    let rows = [
        (format!("input_cgst{suffix}"), input.cgst_paise),
        (format!("input_sgst{suffix}"), input.sgst_paise),
        (format!("input_igst{suffix}"), input.igst_paise),
        (format!("input_cess{suffix}"), input.cess_paise),
    ];
    for (account, amount) in rows {
        if amount == 0 {
            continue;
        }
        tx.execute(
            "INSERT INTO local_gst_journal(operation_id,account,amount_paise) VALUES(?1,?2,?3)",
            params![format!("purchase:{operation_id}"), account, amount],
        )?;
    }
    Ok(())
}

fn validate_supplier_tax(input: &SupplierTaxInput) -> Result<(), StoreError> {
    for value in [
        input.taxable_paise,
        input.cgst_paise,
        input.sgst_paise,
        input.igst_paise,
        input.cess_paise,
        input.exempt_paise,
        input.nil_paise,
        input.zero_rated_paise,
        input.non_gst_paise,
    ] {
        if !(0..=MAX_VALUE).contains(&value) {
            return Err(StoreError::InvalidGst);
        }
    }
    if input.invoice_date.len() != 10 {
        return Err(StoreError::InvalidGst);
    }
    Ok(())
}

pub(crate) fn check_gstin(raw: &str) -> GstinCheck {
    let gstin = raw.trim().to_ascii_uppercase();
    let limitation = "Checksum and state-code shape only. This is not GST portal verification and does not confirm registration.";
    let invalid = GstinCheck {
        gstin: gstin.clone(),
        valid: false,
        state_code: String::new(),
        state_name: String::new(),
        pan: String::new(),
        checksum_ok: false,
        limitation: limitation.into(),
    };
    if gstin.len() != 15 || !gstin.is_ascii() {
        return invalid;
    }
    let bytes = gstin.as_bytes();
    let state = &gstin[..2];
    let Some(state_name) = STATES
        .iter()
        .find(|(code, _)| *code == state)
        .map(|(_, name)| *name)
    else {
        return invalid;
    };
    let pan = &gstin[2..12];
    let pan_ok = pan.as_bytes()[0..5].iter().all(|b| b.is_ascii_uppercase())
        && pan.as_bytes()[5..9].iter().all(|b| b.is_ascii_digit())
        && pan.as_bytes()[9].is_ascii_uppercase();
    let entity_ok = bytes[12].is_ascii_alphanumeric() && bytes[12] != b'0';
    let z_ok = bytes[13] == b'Z';
    let checksum_ok = gstin_checksum_ok(&gstin);
    if !pan_ok || !entity_ok || !z_ok || !checksum_ok {
        return GstinCheck {
            checksum_ok,
            state_code: state.into(),
            state_name: state_name.into(),
            pan: pan.into(),
            ..invalid
        };
    }
    GstinCheck {
        state_code: state.into(),
        pan: pan.into(),
        state_name: state_name.into(),
        gstin,
        valid: true,
        checksum_ok: true,
        limitation: limitation.into(),
    }
}

fn gstin_checksum_ok(gstin: &str) -> bool {
    let bytes = gstin.as_bytes();
    let mut sum = 0u32;
    for (index, byte) in bytes[..14].iter().enumerate() {
        let Some(code) = GSTIN_CHARS.iter().position(|c| c == byte) else {
            return false;
        };
        // Odd positions (1-based) weight 1; even positions weight 2. Fold base-36.
        let factor = if index % 2 == 0 { 1 } else { 2 };
        let product = (code as u32) * factor;
        sum += product / 36 + product % 36;
    }
    let check = GSTIN_CHARS[((36 - (sum % 36)) % 36) as usize];
    bytes[14] == check
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GstSaleRequest {
    pub operation_id: String,
    pub lines: Vec<crate::billing::BillLine>,
    pub tax_basis_points: i64,
    pub tender: crate::billing::Tender,
    pub customer_id: Option<String>,
    #[serde(default)]
    pub place_of_supply: String,
    #[serde(default)]
    pub counterparty_gstin: String,
    #[serde(default)]
    pub discounts: Vec<DiscountInput>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GstReportLine {
    pub document_id: String,
    pub kind: String,
    pub business_date: String,
    pub source_id: Option<String>,
    pub supply: String,
    pub hsn_sac: String,
    pub classification: String,
    pub rate_bps: i64,
    pub taxable_paise: i64,
    pub cgst_paise: i64,
    pub sgst_paise: i64,
    pub igst_paise: i64,
    pub cess_paise: i64,
    pub discount_paise: i64,
    pub gross_paise: i64,
    pub itc_eligibility: String,
    pub components_known: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GstReport {
    pub from: String,
    pub to: String,
    pub status: String,
    pub output_cgst_paise: i64,
    pub output_sgst_paise: i64,
    pub output_igst_paise: i64,
    pub output_cess_paise: i64,
    pub input_unverified_paise: i64,
    pub input_ineligible_paise: i64,
    pub discount_paise: i64,
    pub unknown_documents: i64,
    pub lines: Vec<GstReportLine>,
    pub limitations: Vec<String>,
}

impl Store {
    pub(crate) fn post_gst_sale(
        &mut self,
        session: &Option<Session>,
        request: GstSaleRequest,
    ) -> Result<crate::billing::Invoice, StoreError> {
        let invoice_request = crate::billing::PostInvoice {
            operation_id: request.operation_id.clone(),
            lines: request.lines.clone(),
            tax_basis_points: request.tax_basis_points,
            tender: request.tender,
            customer_id: request.customer_id.clone(),
        };
        invoice_request.validate()?;
        let tx = self.0.unchecked_transaction()?;
        if let Some(s) = session {
            identity::verify(&tx, s, Permission::Sell)?;
            // A recorded discount reduces the price. Cashiers can sell; only a
            // role that may refund can authorise a discount.
            let discounts = request
                .discounts
                .iter()
                .any(|d| d.amount_paise.unwrap_or(0) > 0 || d.basis_points.unwrap_or(0) > 0);
            if discounts {
                identity::verify(&tx, s, Permission::Refund)?;
            }
        }
        let priced: Vec<(String, i64, i64, i64)> = request
            .lines
            .iter()
            .map(|line| {
                let price: i64 = tx.query_row(
                    "SELECT unit_price_paise FROM local_products WHERE id=?1",
                    [&line.product_id],
                    |r| r.get(0),
                )?;
                Ok((
                    line.product_id.clone(),
                    line.quantity_milli,
                    price,
                    line.expected_revision,
                ))
            })
            .collect::<Result<Vec<_>, StoreError>>()?;
        stage_sale(
            &tx,
            &request.operation_id,
            request.tax_basis_points,
            &priced,
            &request.discounts,
            &request.place_of_supply,
            &request.counterparty_gstin,
        )?;
        tx.commit()?;
        self.post_invoice(invoice_request)
    }

    pub(crate) fn gst_report(&self, from: &str, to: &str) -> Result<GstReport, StoreError> {
        if from.len() != 10 || to.len() != 10 || from > to {
            return Err(StoreError::InvalidReport);
        }
        let tx = self.0.unchecked_transaction()?;
        let mut stmt = tx.prepare(
            "SELECT d.document_id,d.kind,d.business_date,d.source_id,d.supply,d.itc_eligibility,d.components_known,
                    COALESCE(l.hsn_sac,''),COALESCE(l.classification,d.pricing_mode),COALESCE(l.rate_bps,0),
                    COALESCE(l.taxable_paise,d.taxable_paise),COALESCE(l.cgst_paise,d.cgst_paise),
                    COALESCE(l.sgst_paise,d.sgst_paise),COALESCE(l.igst_paise,d.igst_paise),
                    COALESCE(l.cess_paise,d.cess_paise),COALESCE(l.discount_paise,d.discount_paise),
                    COALESCE(l.taxable_paise,0)+COALESCE(l.cgst_paise,0)+COALESCE(l.sgst_paise,0)+COALESCE(l.igst_paise,0)+COALESCE(l.cess_paise,0)
             FROM local_gst_documents d
             LEFT JOIN local_gst_lines l ON l.document_id = d.document_id
             WHERE d.business_date >= ?1 AND d.business_date <= ?2
             ORDER BY d.business_date, d.document_id, l.line_index",
        )?;
        let lines = stmt
            .query_map(params![from, to], |r| {
                Ok(GstReportLine {
                    document_id: r.get(0)?,
                    kind: r.get(1)?,
                    business_date: r.get(2)?,
                    source_id: r.get(3)?,
                    supply: r.get(4)?,
                    itc_eligibility: r.get(5)?,
                    components_known: r.get::<_, i64>(6)? == 1,
                    hsn_sac: r.get(7)?,
                    classification: r.get(8)?,
                    rate_bps: r.get(9)?,
                    taxable_paise: r.get(10)?,
                    cgst_paise: r.get(11)?,
                    sgst_paise: r.get(12)?,
                    igst_paise: r.get(13)?,
                    cess_paise: r.get(14)?,
                    discount_paise: r.get(15)?,
                    gross_paise: r.get(16)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| StoreError::GstStorage)?;
        drop(stmt);
        let unknown: i64 = tx.query_row(
            "SELECT COUNT(*) FROM local_invoices i
             WHERE date(json_extract(i.payload,'$.createdAt'), '+330 minutes') >= ?1
               AND date(json_extract(i.payload,'$.createdAt'), '+330 minutes') <= ?2
               AND NOT EXISTS(SELECT 1 FROM local_gst_documents d WHERE d.document_id = i.id)",
            params![from, to],
            |r| r.get(0),
        )?;
        let mut output_cgst = 0i64;
        let mut output_sgst = 0i64;
        let mut output_igst = 0i64;
        let mut output_cess = 0i64;
        let mut discount = 0i64;
        let mut input_unverified = 0i64;
        let mut input_ineligible = 0i64;
        for line in &lines {
            let sign = if line.kind.contains("return") { -1 } else { 1 };
            if line.kind.starts_with("purchase") {
                let input = line.cgst_paise + line.sgst_paise + line.igst_paise + line.cess_paise;
                if line.itc_eligibility == "ineligible" {
                    input_ineligible += sign * input;
                } else {
                    input_unverified += sign * input;
                }
            } else if line.components_known {
                output_cgst += sign * line.cgst_paise;
                output_sgst += sign * line.sgst_paise;
                output_igst += sign * line.igst_paise;
                output_cess += sign * line.cess_paise;
                discount += sign * line.discount_paise;
            }
        }
        let status = if unknown > 0 {
            "incomplete"
        } else {
            "recorded"
        };
        let report = GstReport {
            from: from.to_string(),
            to: to.to_string(),
            status: status.into(),
            output_cgst_paise: output_cgst,
            output_sgst_paise: output_sgst,
            output_igst_paise: output_igst,
            output_cess_paise: output_cess,
            input_unverified_paise: input_unverified,
            input_ineligible_paise: input_ineligible,
            discount_paise: discount,
            unknown_documents: unknown,
            lines,
            limitations: vec![
                "Output components exist only for sales posted after GST was enabled. Earlier invoices stay unknown and are not recomputed.".into(),
                "Input GST is unverified or explicitly ineligible. It is not confirmed recoverable ITC.".into(),
                "This report is not a GSTR return and is not a filing.".into(),
            ],
        };
        tx.commit()?;
        Ok(report)
    }
}

pub(crate) fn gst_export_rows(
    db: &rusqlite::Connection,
    from: &str,
    to: &str,
) -> Result<Vec<Vec<String>>, StoreError> {
    if from.len() != 10 || to.len() != 10 || from > to {
        return Err(StoreError::InvalidReport);
    }
    let mut stmt = db.prepare(
        "SELECT d.document_id,d.kind,d.business_date,COALESCE(d.source_id,''),d.supply,
                COALESCE(l.hsn_sac,''),COALESCE(l.classification,'unknown'),COALESCE(l.rate_bps,0),
                COALESCE(l.taxable_paise,d.taxable_paise),COALESCE(l.cgst_paise,d.cgst_paise),
                COALESCE(l.sgst_paise,d.sgst_paise),COALESCE(l.igst_paise,d.igst_paise),
                COALESCE(l.cess_paise,d.cess_paise),COALESCE(l.discount_paise,d.discount_paise),
                COALESCE(l.taxable_paise,d.taxable_paise)+COALESCE(l.cgst_paise,d.cgst_paise)+COALESCE(l.sgst_paise,d.sgst_paise)+COALESCE(l.igst_paise,d.igst_paise)+COALESCE(l.cess_paise,d.cess_paise),
                d.itc_eligibility,d.components_known
         FROM local_gst_documents d
         LEFT JOIN local_gst_lines l ON l.document_id = d.document_id
         WHERE d.business_date >= ?1 AND d.business_date <= ?2
         ORDER BY d.business_date, d.document_id, l.line_index",
    )?;
    let mut rows = stmt
        .query_map(params![from, to], |r| {
            let known: i64 = r.get(16)?;
            Ok(vec![
                csv_cell(&r.get::<_, String>(0)?),
                csv_cell(&r.get::<_, String>(1)?),
                csv_cell(&r.get::<_, String>(2)?),
                csv_cell(&r.get::<_, String>(3)?),
                csv_cell(&r.get::<_, String>(4)?),
                csv_cell(&r.get::<_, String>(5)?),
                csv_cell(&r.get::<_, String>(6)?),
                r.get::<_, i64>(7)?.to_string(),
                r.get::<_, i64>(8)?.to_string(),
                r.get::<_, i64>(9)?.to_string(),
                r.get::<_, i64>(10)?.to_string(),
                r.get::<_, i64>(11)?.to_string(),
                r.get::<_, i64>(12)?.to_string(),
                r.get::<_, i64>(13)?.to_string(),
                r.get::<_, i64>(14)?.to_string(),
                csv_cell(&r.get::<_, String>(15)?),
                if known == 1 { "true".into() } else { "false".into() },
                if known == 1 { "recorded".into() } else { "unknown".into() },
                csv_cell("Not a GSTR filing. Input GST is not confirmed ITC. Unknown rows were not recomputed."),
            ])
        })?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StoreError::GstStorage)?;
    let unknown: i64 = db.query_row(
        "SELECT COUNT(*) FROM local_invoices i
         WHERE date(json_extract(i.payload,'$.createdAt'), '+330 minutes') >= ?1
           AND date(json_extract(i.payload,'$.createdAt'), '+330 minutes') <= ?2
           AND NOT EXISTS(SELECT 1 FROM local_gst_documents d WHERE d.document_id = i.id)",
        params![from, to],
        |r| r.get(0),
    )?;
    if unknown > 0 {
        rows.push(vec![
            csv_cell("unknown-historical-invoices"),
            csv_cell("sale"),
            csv_cell(from),
            String::new(),
            csv_cell("unknown"),
            String::new(),
            csv_cell("unknown"),
            "0".into(),
            "0".into(),
            "0".into(),
            "0".into(),
            "0".into(),
            "0".into(),
            "0".into(),
            "0".into(),
            csv_cell("not_applicable"),
            "false".into(),
            "incomplete".into(),
            csv_cell(&format!("{unknown} invoices in this period have no GST component snapshot and were not recomputed.")),
        ]);
    }
    Ok(rows)
}

fn csv_cell(value: &str) -> String {
    let risky = value.starts_with(['=', '+', '-', '@', '\t', '\r']);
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

/// Reverse the original GST snapshot for a sales return. Components are a
/// split of the tax the return already reversed. They are not recomputed from
/// today's rates. An invoice with no snapshot stays unknown.
pub(crate) fn reverse_sale(
    tx: &Transaction<'_>,
    operation_id: &str,
    invoice_id: &str,
    actor: Option<&str>,
    returned_subtotal: i64,
    returned_tax: i64,
) -> Result<(), StoreError> {
    let already: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM local_gst_documents WHERE document_id=?1)",
        [operation_id],
        |r| r.get(0),
    )?;
    if already {
        return Ok(());
    }
    let Some(original) = load_document(tx, invoice_id)? else {
        return Ok(());
    };
    let (cgst, sgst, igst, cess) = if original.components_known {
        match allocate(
            returned_tax,
            &[
                original.cgst_paise,
                original.sgst_paise,
                original.igst_paise,
                original.cess_paise,
            ],
        ) {
            Ok(shares) => (shares[0], shares[1], shares[2], shares[3]),
            Err(_) => (0, 0, 0, 0),
        }
    } else {
        (0, 0, 0, 0)
    };
    let known = original.components_known
        && (returned_tax == 0 || cgst + sgst + igst + cess == returned_tax);
    let taxable = returned_subtotal;
    let gross = taxable
        .checked_add(cgst)
        .and_then(|v| v.checked_add(sgst))
        .and_then(|v| v.checked_add(igst))
        .and_then(|v| v.checked_add(cess))
        .ok_or(StoreError::InvalidGst)?;
    let date = business_date(tx)?;
    let created = now(tx)?;
    let reversed_discount = if original.gross_paise <= 0 || original.discount_paise <= 0 {
        0
    } else {
        let share = div_half_up(
            original.discount_paise as i128 * returned_subtotal as i128,
            original.gross_paise as i128,
        )
        .unwrap_or(0);
        share.clamp(0, original.discount_paise)
    };
    tx.execute(
        "INSERT INTO local_gst_documents(
            document_id,kind,source_id,business_date,pricing_mode,supply,place_of_supply,shop_state,
            counterparty_gstin,gstin_state_consistent,components_known,taxable_paise,cgst_paise,sgst_paise,
            igst_paise,cess_paise,exempt_paise,nil_paise,zero_rated_paise,non_gst_paise,discount_paise,
            gross_paise,itc_eligibility,reconciliation_status,rate_snapshot,created_at)
         VALUES(?1,'sales_return',?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,0,0,0,0,?16,?17,'not_applicable','not_applicable',?18,?19)",
        params![
            operation_id,
            invoice_id,
            date,
            original.pricing_mode,
            original.supply,
            original.place_of_supply,
            original.shop_state,
            original.counterparty_gstin,
            i64::from(original.gstin_state_consistent),
            i64::from(known),
            taxable,
            cgst,
            sgst,
            igst,
            cess,
            reversed_discount,
            gross,
            original.lines.first().map(|l| l.rate_bps).unwrap_or(0).to_string(),
            created,
        ],
    )?;
    if known && returned_tax > 0 {
        let computed = ComputedSale {
            lines: vec![ComputedLine {
                product_id: original
                    .lines
                    .first()
                    .map(|l| l.product_id.clone())
                    .unwrap_or_default(),
                hsn: String::new(),
                classification: "taxable".into(),
                rate_bps: 0,
                cess_bps: 0,
                quantity_milli: 0,
                shelf_paise: 0,
                discount_paise: reversed_discount,
                taxable_paise: taxable,
                cgst_paise: cgst,
                sgst_paise: sgst,
                igst_paise: igst,
                cess_paise: cess,
                exempt_paise: 0,
                nil_paise: 0,
                zero_rated_paise: 0,
                non_gst_paise: 0,
            }],
            subtotal_paise: taxable,
            tax_paise: returned_tax,
            line_totals: vec![taxable],
            supply: original.supply.clone(),
            place_of_supply: original.place_of_supply.clone(),
            shop_state: original.shop_state.clone(),
            counterparty_gstin: original.counterparty_gstin.clone(),
            gstin_consistent: original.gstin_state_consistent,
            pricing_mode: original.pricing_mode.clone(),
            components_known: true,
        };
        post_output_journal(tx, operation_id, &computed, true)?;
    }
    if reversed_discount > 0 {
        tx.execute(
            "INSERT INTO local_gst_journal(operation_id,account,amount_paise) VALUES(?1,'sales_discount',?2)",
            params![operation_id, reversed_discount],
        )?;
        tx.execute(
            "INSERT INTO local_gst_journal(operation_id,account,amount_paise) VALUES(?1,'discount_contra',?2)",
            params![operation_id, -reversed_discount],
        )?;
    }
    let _ = actor;
    Ok(())
}
#[cfg(test)]
impl Store {
    pub(crate) fn test_exec(&self, sql: &str) -> Result<(), StoreError> {
        self.0
            .execute(sql, [])
            .map(|_| ())
            .map_err(StoreError::from)
    }
    pub(crate) fn test_i64(&self, sql: &str) -> Result<i64, StoreError> {
        self.0
            .query_row(sql, [], |r| r.get(0))
            .map_err(StoreError::from)
    }
    pub(crate) fn test_string(&self, sql: &str) -> Result<String, StoreError> {
        self.0
            .query_row(sql, [], |r| r.get(0))
            .map_err(StoreError::from)
    }
}
