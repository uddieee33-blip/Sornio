//! Retail shop onboarding profile, product catalog details & atomic CSV batch
//! imports, backup configuration & destination tracking, and cash-drawer
//! adjustment helpers (schema v25).
use crate::{
    billing::valid_id,
    catalog::{AddProduct, Product, MAX_VALUE},
    gst::{self, ProductTax, ProductTaxInput},
    identity::{self, Permission},
    Store, StoreError,
};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

const MAX_PRODUCTS: i64 = 25_000;
const MAX_IMPORT_ROWS: usize = 1_000;

pub const RETAIL_CATEGORIES: &[&str] = &[
    "kirana_grocery",
    "pharmacy_chemist",
    "electronics_mobile",
    "apparel_footwear",
    "hardware_electrical",
    "stationery_books",
    "cosmetics_general",
    "general",
];

pub const ONBOARDING_STEPS: &[&str] = &[
    "shop_profile",
    "staff_setup",
    "workstation_printer",
    "backup_safety",
    "catalog_ready",
    "completed",
];

pub const BACKUP_REMINDER_FREQUENCIES: &[&str] = &["daily", "shift_close", "weekly", "manual"];

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShopProfile {
    pub business_name: String,
    pub business_type: String,
    pub retail_category: String,
    pub owner_display_name: String,
    pub owner_phone: String,
    pub owner_email: String,
    pub address_line: String,
    pub city: String,
    pub state_name: String,
    pub state_code: String,
    pub postal_code: String,
    pub gst_registered: bool,
    pub gstin: String,
    pub currency_code: String,
    pub timezone: String,
    pub default_tax_bps: i64,
    pub onboarding_step: String,
    pub onboarding_completed: bool,
    pub revision: i64,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveShopProfile {
    pub expected_revision: i64,
    pub business_name: String,
    pub retail_category: String,
    pub owner_phone: String,
    pub owner_email: String,
    pub address_line: String,
    pub city: String,
    pub state_name: String,
    pub postal_code: String,
    pub gst_registered: bool,
    pub gstin: String,
    pub default_tax_bps: i64,
    pub onboarding_step: String,
    pub onboarding_completed: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductDetails {
    pub product_id: String,
    pub category: String,
    pub purchase_price_paise: Option<i64>,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveProductDetails {
    pub product_id: String,
    pub category: String,
    pub purchase_price_paise: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportCatalogItem {
    pub item_id: String,
    pub name: String,
    pub sku: String,
    pub category: String,
    pub unit: String,
    pub purchase_price_paise: Option<i64>,
    pub unit_price_paise: i64,
    pub opening_stock_milli: i64,
    /// Missing means the product inherits the shop GST defaults. A present
    /// value, including one with a zero rate, is a product-specific override.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tax: Option<ProductTaxInput>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportCatalogRequest {
    pub operation_id: String,
    pub items: Vec<ImportCatalogItem>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportCatalogReceipt {
    pub operation_id: String,
    pub imported_count: usize,
    pub products: Vec<Product>,
    pub details: Vec<ProductDetails>,
    pub created_at: String,
    /// Authoritative tax rows persisted by this import, in item order.
    /// Empty for historical and tax-free imports.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tax: Vec<ProductTax>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupConfig {
    pub destination_dir: String,
    pub reminder_frequency: String,
    pub last_backup_at: Option<String>,
    pub last_backup_path: String,
    pub last_backup_id: String,
    pub last_backup_sha256: String,
    pub revision: i64,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveBackupConfig {
    pub expected_revision: i64,
    pub destination_dir: String,
    pub reminder_frequency: String,
}

pub(crate) fn migrate(tx: &Transaction<'_>) -> Result<(), StoreError> {
    tx.execute_batch(include_str!("retail_operations-schema.sql"))?;
    Ok(())
}

fn text_ok(value: &str, max_chars: usize, allow_empty: bool) -> bool {
    value.len() <= max_chars * 4
        && value.chars().count() <= max_chars
        && (allow_empty || !value.trim().is_empty())
        && !value.chars().any(char::is_control)
}

fn normalize_phone(value: &str) -> Result<String, StoreError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() > 40
        || trimmed
            .chars()
            .any(|c| !c.is_ascii_digit() && !" +-()".contains(c))
    {
        return Err(StoreError::InvalidShopProfile);
    }
    let normalized: String = trimmed
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();
    let digits = normalized.strip_prefix('+').unwrap_or(&normalized);
    if !(10..=15).contains(&digits.len()) || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(StoreError::InvalidShopProfile);
    }
    Ok(normalized)
}

fn normalize_email(value: &str) -> Result<String, StoreError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if !text_ok(trimmed, 120, false) || trimmed.contains(char::is_whitespace) {
        return Err(StoreError::InvalidShopProfile);
    }
    let mut parts = trimmed.split('@');
    let local = parts.next().unwrap_or("");
    let domain = parts.next().unwrap_or("");
    if parts.next().is_some()
        || local.is_empty()
        || domain.len() < 3
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
    {
        return Err(StoreError::InvalidShopProfile);
    }
    Ok(trimmed.to_ascii_lowercase())
}

fn normalize_postal_code(value: &str) -> Result<String, StoreError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() != 6
        || !trimmed.bytes().all(|b| b.is_ascii_digit())
        || trimmed.starts_with('0')
    {
        return Err(StoreError::InvalidShopProfile);
    }
    Ok(trimmed.to_string())
}

/// Validates a 15-character Indian GSTIN (2-digit state code + 10-char PAN + entity + Z + check).
pub fn normalize_gstin(value: &str, gst_registered: bool) -> Result<(String, String), StoreError> {
    let trimmed = value.trim().to_ascii_uppercase();
    if !gst_registered {
        if !trimmed.is_empty() {
            return Err(StoreError::InvalidShopProfile);
        }
        return Ok((String::new(), String::new()));
    }
    let bytes = trimmed.as_bytes();
    let valid_state = if bytes.len() >= 2 && bytes[0].is_ascii_digit() && bytes[1].is_ascii_digit()
    {
        let code = (bytes[0] - b'0') * 10 + (bytes[1] - b'0');
        (1..=38).contains(&code) || code == 97 || code == 99
    } else {
        false
    };
    let pattern_ok = bytes.len() == 15
        && valid_state
        && bytes.iter().all(|b| b.is_ascii_alphanumeric())
        && bytes[2..7].iter().all(|b| b.is_ascii_uppercase())
        && bytes[7..11].iter().all(|b| b.is_ascii_digit())
        && bytes[11].is_ascii_uppercase()
        && bytes[12] != b'0'
        && bytes[13] == b'Z';
    if !pattern_ok {
        return Err(StoreError::InvalidShopProfile);
    }
    Ok((trimmed[..2].to_string(), trimmed))
}

fn legacy_business_type_for_category(category: &str) -> &'static str {
    match category {
        "kirana_grocery" => "kirana",
        "electronics_mobile" => "electronics",
        "apparel_footwear" => "boutique",
        _ => "general",
    }
}

fn read_shop_profile_from(db: &Connection) -> Result<ShopProfile, StoreError> {
    let (business_name, business_type): (String, String) = db.query_row(
        "SELECT business_name, business_type FROM local_identity WHERE singleton = 1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let owner_display_name: String = db
        .query_row(
            "SELECT display_name FROM local_principals WHERE role = 'owner' ORDER BY rowid LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or_default();
    db.query_row(
        "SELECT retail_category, owner_phone, owner_email, address_line, city,
                state_name, state_code, postal_code, gst_registered, gstin,
                currency_code, timezone, default_tax_bps, onboarding_step,
                onboarding_completed, revision, updated_at
         FROM local_shop_profile
         WHERE singleton = 1",
        [],
        |r| {
            Ok(ShopProfile {
                business_name,
                business_type,
                retail_category: r.get(0)?,
                owner_display_name,
                owner_phone: r.get(1)?,
                owner_email: r.get(2)?,
                address_line: r.get(3)?,
                city: r.get(4)?,
                state_name: r.get(5)?,
                state_code: r.get(6)?,
                postal_code: r.get(7)?,
                gst_registered: r.get::<_, i64>(8)? != 0,
                gstin: r.get(9)?,
                currency_code: r.get(10)?,
                timezone: r.get(11)?,
                default_tax_bps: r.get(12)?,
                onboarding_step: r.get(13)?,
                onboarding_completed: r.get::<_, i64>(14)? != 0,
                revision: r.get(15)?,
                updated_at: r.get(16)?,
            })
        },
    )
    .map_err(StoreError::from)
}

fn read_backup_config_from(db: &Connection) -> Result<BackupConfig, StoreError> {
    db.query_row(
        "SELECT destination_dir, reminder_frequency, last_backup_at, last_backup_path,
                last_backup_id, last_backup_sha256, revision, updated_at
         FROM local_backup_config
         WHERE singleton = 1",
        [],
        |r| {
            Ok(BackupConfig {
                destination_dir: r.get(0)?,
                reminder_frequency: r.get(1)?,
                last_backup_at: r.get(2)?,
                last_backup_path: r.get(3)?,
                last_backup_id: r.get(4)?,
                last_backup_sha256: r.get(5)?,
                revision: r.get(6)?,
                updated_at: r.get(7)?,
            })
        },
    )
    .map_err(StoreError::from)
}

fn record_backup_exported_in_tx(
    tx: &Connection,
    file_path: &str,
    backup_id: &str,
    file_sha256: &str,
) -> Result<(), StoreError> {
    let parent_dir = std::path::Path::new(file_path)
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    let changed = tx.execute(
        "UPDATE local_backup_config
         SET destination_dir = CASE WHEN destination_dir = '' AND ?1 <> '' THEN ?1 ELSE destination_dir END,
             last_backup_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             last_backup_path = ?2,
             last_backup_id = ?3,
             last_backup_sha256 = ?4,
             revision = revision + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE singleton = 1",
        params![parent_dir, file_path, backup_id, file_sha256],
    )?;
    if changed != 1 {
        return Err(StoreError::BackupStorage);
    }
    Ok(())
}

impl Store {
    pub(crate) fn read_shop_profile(&self) -> Result<ShopProfile, StoreError> {
        read_shop_profile_from(&self.0)
    }

    pub(crate) fn save_shop_profile(
        &mut self,
        request: SaveShopProfile,
    ) -> Result<ShopProfile, StoreError> {
        if request.expected_revision <= 0
            || !identity::text(&request.business_name, 120)
            || !RETAIL_CATEGORIES.contains(&request.retail_category.as_str())
            || !ONBOARDING_STEPS.contains(&request.onboarding_step.as_str())
            || !text_ok(&request.address_line, 200, true)
            || !text_ok(&request.city, 80, true)
            || !text_ok(&request.state_name, 80, true)
            || !(0..=2800).contains(&request.default_tax_bps)
        {
            return Err(StoreError::InvalidShopProfile);
        }
        let owner_phone = normalize_phone(&request.owner_phone)?;
        let owner_email = normalize_email(&request.owner_email)?;
        let postal_code = normalize_postal_code(&request.postal_code)?;
        let (derived_state_code, gstin) = normalize_gstin(&request.gstin, request.gst_registered)?;
        let onboarding_step = if request.onboarding_completed {
            "completed"
        } else {
            request.onboarding_step.as_str()
        };
        let business_name = request.business_name.trim().to_string();
        let legacy_type = legacy_business_type_for_category(&request.retail_category);

        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        identity::guard(
            &tx,
            &self.1,
            Permission::Settings,
            "shop.profile_saved",
            Some("singleton"),
        )?;
        let current_revision: i64 = tx.query_row(
            "SELECT revision FROM local_shop_profile WHERE singleton = 1",
            [],
            |r| r.get(0),
        )?;
        if current_revision != request.expected_revision {
            return Err(StoreError::Conflict);
        }
        let next_revision = current_revision
            .checked_add(1)
            .ok_or(StoreError::InvalidShopProfile)?;
        let updated = tx.execute(
            "UPDATE local_shop_profile
             SET retail_category = ?1,
                 owner_phone = ?2,
                 owner_email = ?3,
                 address_line = ?4,
                 city = ?5,
                 state_name = ?6,
                 state_code = ?7,
                 postal_code = ?8,
                 gst_registered = ?9,
                 gstin = ?10,
                 default_tax_bps = ?11,
                 onboarding_step = ?12,
                 onboarding_completed = ?13,
                 revision = ?14,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE singleton = 1 AND revision = ?15",
            params![
                request.retail_category,
                owner_phone,
                owner_email,
                request.address_line.trim(),
                request.city.trim(),
                request.state_name.trim(),
                derived_state_code,
                postal_code,
                i64::from(request.gst_registered),
                gstin,
                request.default_tax_bps,
                onboarding_step,
                i64::from(request.onboarding_completed),
                next_revision,
                request.expected_revision,
            ],
        )?;
        if updated != 1 {
            return Err(StoreError::Conflict);
        }
        let identity_updated = tx.execute(
            "UPDATE local_identity
             SET business_name = ?1,
                 business_type = CASE WHEN business_type = 'new' OR business_type = 'general' THEN ?2 ELSE business_type END
             WHERE singleton = 1",
            params![business_name, legacy_type],
        )?;
        if identity_updated != 1 {
            return Err(StoreError::AccessUnavailable);
        }
        let saved = read_shop_profile_from(&tx)?;
        tx.commit()?;
        Ok(saved)
    }

    pub(crate) fn list_product_details(&self) -> Result<Vec<ProductDetails>, StoreError> {
        let mut q = self.0.prepare(
            "SELECT product_id, category, purchase_price_paise, updated_at
             FROM local_product_details
             ORDER BY product_id
             LIMIT 25001",
        )?;
        let rows = q
            .query_map([], |r| {
                Ok(ProductDetails {
                    product_id: r.get(0)?,
                    category: r.get(1)?,
                    purchase_price_paise: r.get(2)?,
                    updated_at: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub(crate) fn save_product_details(
        &mut self,
        request: SaveProductDetails,
    ) -> Result<ProductDetails, StoreError> {
        if !valid_id(&request.product_id)
            || !text_ok(&request.category, 80, true)
            || request
                .purchase_price_paise
                .is_some_and(|p| !(0..=MAX_VALUE).contains(&p))
        {
            return Err(StoreError::InvalidProduct);
        }
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        identity::guard(
            &tx,
            &self.1,
            Permission::AddItem,
            "inventory.product_details_saved",
            Some(&request.product_id),
        )?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_products WHERE id = ?1)",
            [&request.product_id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(StoreError::ProductMissing);
        }
        let category = request.category.trim().to_string();
        tx.execute(
            "INSERT INTO local_product_details(product_id, category, purchase_price_paise, updated_at)
             VALUES(?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT(product_id) DO UPDATE SET
                 category = excluded.category,
                 purchase_price_paise = excluded.purchase_price_paise,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
            params![request.product_id, category, request.purchase_price_paise],
        )?;
        let detail = tx.query_row(
            "SELECT product_id, category, purchase_price_paise, updated_at
             FROM local_product_details WHERE product_id = ?1",
            [&request.product_id],
            |r| {
                Ok(ProductDetails {
                    product_id: r.get(0)?,
                    category: r.get(1)?,
                    purchase_price_paise: r.get(2)?,
                    updated_at: r.get(3)?,
                })
            },
        )?;
        tx.commit()?;
        Ok(detail)
    }

    /// Atomic, idempotent batch catalog import. Either every row in `request.items`
    /// commits with its `local_products`, `local_product_details`,
    /// `local_inventory_events`, `local_inventory_actors`, and
    /// `local_inventory_outbox` records, or nothing is written.
    pub(crate) fn import_products(
        &mut self,
        request: ImportCatalogRequest,
    ) -> Result<ImportCatalogReceipt, StoreError> {
        if !valid_id(&request.operation_id)
            || request.items.is_empty()
            || request.items.len() > MAX_IMPORT_ROWS
        {
            return Err(StoreError::InvalidCatalogImport);
        }
        let mut seen_ids = BTreeSet::new();
        let mut seen_skus = BTreeSet::new();
        for item in &request.items {
            if !valid_id(&item.item_id)
                || !seen_ids.insert(item.item_id.clone())
                || !text_ok(&item.name, 120, false)
                || !text_ok(&item.sku, 80, true)
                || !text_ok(&item.category, 80, true)
                || !matches!(item.unit.as_str(), "pcs" | "kg" | "litre" | "metre")
                || !(0..=MAX_VALUE).contains(&item.unit_price_paise)
                || !(0..=MAX_VALUE).contains(&item.opening_stock_milli)
                || item
                    .purchase_price_paise
                    .is_some_and(|p| !(0..=MAX_VALUE).contains(&p))
            {
                return Err(StoreError::InvalidCatalogImport);
            }
            if let Some(tax) = &item.tax {
                tax.validate()?;
            }
            let normalized_sku = item.sku.trim().to_ascii_uppercase();
            if !normalized_sku.is_empty() && !seen_skus.insert(normalized_sku) {
                return Err(StoreError::DuplicateSku);
            }
        }

        let raw_request = serde_json::to_string(&request)?;
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(session) = &self.1 {
            identity::verify(&tx, session, Permission::AddItem)?;
            // A general catalog import is AddItem. Supplying product-tax
            // configuration is also a Settings operation, checked natively so
            // a manager cannot smuggle tax fields through the import IPC.
            if request.items.iter().any(|item| item.tax.is_some()) {
                identity::verify(&tx, session, Permission::Settings)?;
            }
        }
        let previous: Option<(String, String)> = tx
            .query_row(
                "SELECT request, result FROM local_catalog_imports WHERE operation_id = ?1",
                [&request.operation_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((old_req, old_res)) = previous {
            if old_req != raw_request {
                return Err(StoreError::OperationConflict);
            }
            return Ok(serde_json::from_str(&old_res)?);
        }

        identity::guard(
            &tx,
            &self.1,
            Permission::AddItem,
            "inventory.catalog_imported",
            Some(&request.operation_id),
        )?;
        // Refuse if an unacknowledged single-item checkpoint is open for this actor.
        crate::inventory_recovery::guard(&tx, &self.1, &request.operation_id)?;

        let existing_count: i64 =
            tx.query_row("SELECT COUNT(*) FROM local_products", [], |r| r.get(0))?;
        if existing_count
            .checked_add(request.items.len() as i64)
            .is_none_or(|total| total > MAX_PRODUCTS)
        {
            return Err(StoreError::CatalogFull);
        }

        let scope = identity::scope(&tx)?;
        let actor_id = self.1.as_ref().map(|s| s.actor_id.as_str());
        let created_at: String =
            tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')", [], |r| {
                r.get(0)
            })?;

        let mut products = Vec::with_capacity(request.items.len());
        let mut details = Vec::with_capacity(request.items.len());
        let mut taxes = Vec::new();

        for item in &request.items {
            if tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM local_products WHERE id = ?1)
                 OR EXISTS(SELECT 1 FROM local_inventory_events WHERE operation_id = ?1)",
                [&item.item_id],
                |r| r.get::<_, bool>(0),
            )? {
                return Err(StoreError::OperationConflict);
            }
            let sku = item.sku.trim().to_ascii_uppercase();
            if !sku.is_empty()
                && tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM local_products WHERE sku = ?1)",
                    [&sku],
                    |r| r.get::<_, bool>(0),
                )?
            {
                return Err(StoreError::DuplicateSku);
            }
            let product = Product {
                id: item.item_id.clone(),
                name: item.name.trim().to_string(),
                sku: sku.clone(),
                unit: item.unit.clone(),
                unit_price_paise: item.unit_price_paise,
                stock_milli: item.opening_stock_milli,
                revision: 1,
            };
            let single_add = AddProduct {
                operation_id: item.item_id.clone(),
                name: product.name.clone(),
                sku: sku.clone(),
                unit: product.unit.clone(),
                unit_price_paise: product.unit_price_paise,
                opening_stock_milli: product.stock_milli,
                category: (!item.category.trim().is_empty())
                    .then(|| item.category.trim().to_string()),
                purchase_price_paise: item.purchase_price_paise,
                tax: item.tax.clone(),
            };
            crate::inventory_recovery::one(
                &tx,
                "INSERT INTO local_products(id, name, sku, unit, unit_price_paise, stock_milli, revision)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, 1)",
                params![
                    product.id,
                    product.name,
                    product.sku,
                    product.unit,
                    product.unit_price_paise,
                    product.stock_milli
                ],
            )?;
            crate::inventory_recovery::one(
                &tx,
                "INSERT INTO local_inventory_events(operation_id, product_id, kind, request, result, created_at)
                 VALUES(?1, ?2, 'product_added', ?3, ?4, ?5)",
                params![
                    product.id,
                    product.id,
                    serde_json::to_string(&single_add)?,
                    serde_json::to_string(&product)?,
                    created_at
                ],
            )?;
            crate::inventory_recovery::one(
                &tx,
                "INSERT INTO local_inventory_actors(operation_id, actor_id) VALUES(?1, ?2)",
                params![product.id, actor_id],
            )?;
            let outbox_event = serde_json::json!({
                "version": 1,
                "kind": "product_added",
                "operationId": product.id,
                "businessId": scope.business_id,
                "workspaceId": scope.workspace_id,
                "actorId": actor_id,
                "product": product,
                "createdAt": created_at,
            })
            .to_string();
            crate::inventory_recovery::one(
                &tx,
                "INSERT INTO local_inventory_outbox(operation_id, payload) VALUES(?1, ?2)",
                params![product.id, outbox_event],
            )?;

            let category = item.category.trim().to_string();
            if !category.is_empty() || item.purchase_price_paise.is_some() {
                crate::inventory_recovery::one(
                    &tx,
                    "INSERT INTO local_product_details(product_id, category, purchase_price_paise, updated_at)
                     VALUES(?1, ?2, ?3, ?4)",
                    params![product.id, category, item.purchase_price_paise, created_at],
                )?;
                details.push(ProductDetails {
                    product_id: product.id.clone(),
                    category,
                    purchase_price_paise: item.purchase_price_paise,
                    updated_at: created_at.clone(),
                });
            }
            if let Some(tax) = &item.tax {
                taxes.push(gst::persist_product_tax(
                    &tx,
                    &self.1,
                    tax.for_product(product.id.clone(), 0),
                )?);
            }
            products.push(product);
        }

        let receipt = ImportCatalogReceipt {
            operation_id: request.operation_id.clone(),
            imported_count: products.len(),
            products,
            details,
            created_at: created_at.clone(),
            tax: taxes,
        };
        // Opening stock is valued at the imported purchase price. A row without
        // one is recorded as unknown-cost stock, never as zero-cost stock.
        let opening: Vec<(String, i64, Option<i64>)> = request
            .items
            .iter()
            .map(|item| {
                (
                    item.item_id.clone(),
                    item.opening_stock_milli,
                    item.purchase_price_paise,
                )
            })
            .collect();
        crate::finance::opening_stock_costs(&tx, &request.operation_id, &opening, &created_at)?;
        crate::inventory_recovery::one(
            &tx,
            "INSERT INTO local_catalog_imports(operation_id, actor_id, item_count, request, result, created_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                request.operation_id,
                actor_id,
                receipt.imported_count as i64,
                raw_request,
                serde_json::to_string(&receipt)?,
                created_at,
            ],
        )?;
        tx.commit()?;
        Ok(receipt)
    }

    pub(crate) fn read_backup_config(&self) -> Result<BackupConfig, StoreError> {
        read_backup_config_from(&self.0)
    }

    pub(crate) fn save_backup_config(
        &mut self,
        request: SaveBackupConfig,
    ) -> Result<BackupConfig, StoreError> {
        if request.expected_revision <= 0
            || !BACKUP_REMINDER_FREQUENCIES.contains(&request.reminder_frequency.as_str())
            || !text_ok(&request.destination_dir, 400, true)
        {
            return Err(StoreError::BackupStorage);
        }
        let destination = request.destination_dir.trim();
        if !destination.is_empty() {
            let path = std::path::Path::new(destination);
            if !path.is_dir() {
                return Err(StoreError::InvalidBackupDestination);
            }
        }
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        identity::guard(
            &tx,
            &self.1,
            Permission::Settings,
            "backup.config_saved",
            Some("singleton"),
        )?;
        let current_revision: i64 = tx.query_row(
            "SELECT revision FROM local_backup_config WHERE singleton = 1",
            [],
            |r| r.get(0),
        )?;
        if current_revision != request.expected_revision {
            return Err(StoreError::Conflict);
        }
        let next_revision = current_revision
            .checked_add(1)
            .ok_or(StoreError::BackupStorage)?;
        let updated = tx.execute(
            "UPDATE local_backup_config
             SET destination_dir = ?1,
                 reminder_frequency = ?2,
                 revision = ?3,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE singleton = 1 AND revision = ?4",
            params![
                destination,
                request.reminder_frequency,
                next_revision,
                request.expected_revision
            ],
        )?;
        if updated != 1 {
            return Err(StoreError::Conflict);
        }
        let saved = read_backup_config_from(&tx)?;
        tx.commit()?;
        Ok(saved)
    }

    pub(crate) fn record_backup_exported(
        &mut self,
        file_path: &str,
        backup_id: &str,
        file_sha256: &str,
    ) -> Result<(), StoreError> {
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        record_backup_exported_in_tx(&tx, file_path, backup_id, file_sha256)?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        access::Workspace,
        billing::{BillLine, PostInvoice, Tender},
        identity::{OwnerSetup, Role, StaffDetails},
        payments::{Action, PaymentPart, Request},
        SCHEMA_VERSION,
    };

    const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const PASSWORD: &str = "OwnerPassword123!";
    const RECOVERY: &str = "SeparateRecoveryPassphrase123!";

    fn new_workspace(path: &std::path::Path) -> Workspace {
        let mut w = Workspace::new(Store::open(path, KEY).unwrap());
        w.provision_owner(
            OwnerSetup {
                business_name: "Panipat Kirana Store".into(),
                business_type: "kirana".into(),
                display_name: "Rajesh Sharma".into(),
                username: "owner".into(),
            },
            PASSWORD,
        )
        .unwrap();
        w
    }

    #[test]
    fn shop_profile_validates_gstin_pincode_and_persists_resumable_onboarding() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shop.db");
        let mut w = new_workspace(&path);

        let initial = w.read_shop_profile().unwrap();
        assert_eq!(initial.business_name, "Panipat Kirana Store");
        assert_eq!(initial.retail_category, "kirana_grocery");
        assert_eq!(initial.currency_code, "INR");
        assert_eq!(initial.timezone, "Asia/Kolkata");
        assert_eq!(initial.onboarding_step, "shop_profile");
        assert!(!initial.onboarding_completed);
        assert_eq!(initial.revision, 1);

        // Invalid GSTIN must be refused cleanly.
        let bad_gstin = w.save_shop_profile(SaveShopProfile {
            expected_revision: 1,
            business_name: "Panipat Kirana Store".into(),
            retail_category: "kirana_grocery".into(),
            owner_phone: "+91 98120 12345".into(),
            owner_email: "owner@panipatkirana.in".into(),
            address_line: "Shop 14, Main Bazar".into(),
            city: "Panipat".into(),
            state_name: "Haryana".into(),
            postal_code: "132103".into(),
            gst_registered: true,
            gstin: "INVALIDGSTIN".into(),
            default_tax_bps: 500,
            onboarding_step: "staff_setup".into(),
            onboarding_completed: false,
        });
        assert!(matches!(bad_gstin, Err(StoreError::InvalidShopProfile)));

        // Save intermediate step, close, and reopen to prove resumability.
        let step2 = w
            .save_shop_profile(SaveShopProfile {
                expected_revision: 1,
                business_name: "Sharma Super Kirana".into(),
                retail_category: "kirana_grocery".into(),
                owner_phone: "+91 98120 12345".into(),
                owner_email: "Owner@PanipatKirana.in".into(),
                address_line: "Shop 14, Main Bazar".into(),
                city: "Panipat".into(),
                state_name: "Haryana".into(),
                postal_code: "132103".into(),
                gst_registered: true,
                gstin: "06AABCU9603R1ZM".into(),
                default_tax_bps: 500,
                onboarding_step: "backup_safety".into(),
                onboarding_completed: false,
            })
            .unwrap();
        assert_eq!(step2.business_name, "Sharma Super Kirana");
        assert_eq!(step2.state_code, "06");
        assert_eq!(step2.gstin, "06AABCU9603R1ZM");
        assert_eq!(step2.owner_email, "owner@panipatkirana.in");
        assert_eq!(step2.onboarding_step, "backup_safety");
        assert_eq!(step2.revision, 2);
        drop(w);

        let mut reopened = Workspace::new(Store::open(&path, KEY).unwrap());
        reopened.login("owner", PASSWORD).unwrap();
        let resumed = reopened.read_shop_profile().unwrap();
        assert_eq!(resumed.onboarding_step, "backup_safety");
        assert_eq!(resumed.gstin, "06AABCU9603R1ZM");

        // Stale revision is rejected.
        assert!(matches!(
            reopened.save_shop_profile(SaveShopProfile {
                expected_revision: 1,
                business_name: "Sharma Super Kirana".into(),
                retail_category: "kirana_grocery".into(),
                owner_phone: "".into(),
                owner_email: "".into(),
                address_line: "".into(),
                city: "Panipat".into(),
                state_name: "Haryana".into(),
                postal_code: "132103".into(),
                gst_registered: false,
                gstin: "".into(),
                default_tax_bps: 0,
                onboarding_step: "completed".into(),
                onboarding_completed: true,
            }),
            Err(StoreError::Conflict)
        ));

        // Non-owner roles can read shop profile for receipts, but cannot mutate it.
        reopened
            .create_staff(
                StaffDetails {
                    username: "cashier1".into(),
                    display_name: "Cashier".into(),
                    role: Role::Cashier,
                },
                PASSWORD,
            )
            .unwrap();
        reopened.login("cashier1", PASSWORD).unwrap();
        assert_eq!(
            reopened.read_shop_profile().unwrap().business_name,
            "Sharma Super Kirana"
        );
        assert!(matches!(
            reopened.save_shop_profile(SaveShopProfile {
                expected_revision: 2,
                business_name: "Tampered".into(),
                retail_category: "general".into(),
                owner_phone: "".into(),
                owner_email: "".into(),
                address_line: "".into(),
                city: "".into(),
                state_name: "".into(),
                postal_code: "".into(),
                gst_registered: false,
                gstin: "".into(),
                default_tax_bps: 0,
                onboarding_step: "completed".into(),
                onboarding_completed: true,
            }),
            Err(StoreError::Forbidden)
        ));
    }

    #[test]
    fn atomic_catalog_import_is_idempotent_and_rolls_back_entire_batch_on_duplicate_sku() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.db");
        let mut w = new_workspace(&path);

        let req = ImportCatalogRequest {
            operation_id: "batch-import-1".into(),
            items: vec![
                ImportCatalogItem {
                    item_id: "prod-salt".into(),
                    name: "Tata Salt 1kg".into(),
                    sku: "8904043901015".into(),
                    category: "Staples".into(),
                    unit: "pcs".into(),
                    purchase_price_paise: Some(2250),
                    unit_price_paise: 2800,
                    opening_stock_milli: 48_000,
                    tax: None,
                },
                ImportCatalogItem {
                    item_id: "prod-rice".into(),
                    name: "Loose Basmati Rice".into(),
                    sku: "rice-bas-loose".into(),
                    category: "Grains".into(),
                    unit: "kg".into(),
                    purchase_price_paise: Some(9200),
                    unit_price_paise: 11_500,
                    opening_stock_milli: 75_500,
                    tax: None,
                },
            ],
        };
        let first = w.import_products(req.clone()).unwrap();
        assert_eq!(first.imported_count, 2);
        // Exact retry returns the stored receipt without duplicating products or outbox events.
        let retry = w.import_products(req).unwrap();
        assert_eq!(first, retry);
        assert_eq!(w.list_products().unwrap().len(), 2);
        assert_eq!(w.list_product_details().unwrap().len(), 2);

        // A second batch where row 2 collides with an existing SKU must roll back row 1 too.
        let colliding = w.import_products(ImportCatalogRequest {
            operation_id: "batch-import-2".into(),
            items: vec![
                ImportCatalogItem {
                    item_id: "prod-milk".into(),
                    name: "Amul Milk 1L".into(),
                    sku: "8901262150118".into(),
                    category: "Dairy".into(),
                    unit: "litre".into(),
                    purchase_price_paise: Some(6600),
                    unit_price_paise: 7200,
                    opening_stock_milli: 30_000,
                    tax: None,
                },
                ImportCatalogItem {
                    item_id: "prod-dup".into(),
                    name: "Duplicate Salt".into(),
                    sku: "8904043901015".into(),
                    category: "Staples".into(),
                    unit: "pcs".into(),
                    purchase_price_paise: None,
                    unit_price_paise: 2800,
                    opening_stock_milli: 10_000,
                    tax: None,
                },
            ],
        });
        assert!(matches!(colliding, Err(StoreError::DuplicateSku)));
        assert_eq!(
            w.list_products().unwrap().len(),
            2,
            "atomic batch import must leave zero partial rows on SKU collision"
        );
    }

    #[test]
    fn backup_config_and_export_stamp_track_destination_and_verified_snapshot() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("backup-cfg.db");
        let usb_dir = dir.path().join("usb-backups");
        std::fs::create_dir_all(&usb_dir).unwrap();
        let mut w = new_workspace(&path);

        let cfg = w.read_backup_config().unwrap();
        assert_eq!(cfg.reminder_frequency, "daily");
        assert!(cfg.last_backup_at.is_none());

        let saved_cfg = w
            .save_backup_config(SaveBackupConfig {
                expected_revision: cfg.revision,
                destination_dir: usb_dir.to_string_lossy().into_owned(),
                reminder_frequency: "shift_close".into(),
            })
            .unwrap();
        assert_eq!(saved_cfg.reminder_frequency, "shift_close");
        assert_eq!(saved_cfg.revision, 2);

        let archive = usb_dir.join("shop.sorniobackup");
        let preview = w.export_backup(&archive, PASSWORD, RECOVERY).unwrap();
        let after_export = w.read_backup_config().unwrap();
        assert!(after_export.last_backup_at.is_some());
        assert_eq!(after_export.last_backup_id, preview.backup_id);
        assert_eq!(after_export.last_backup_sha256, preview.file_sha256);
    }

    #[test]
    fn cash_adjustments_and_enriched_z_report_reconcile_drawer_and_preserve_ledger_balance() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("eod.db");
        let mut w = new_workspace(&path);
        assert_eq!(
            w.store_for_test()
                .0
                .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
                .unwrap(),
            SCHEMA_VERSION
        );

        w.import_products(ImportCatalogRequest {
            operation_id: "seed-cat".into(),
            items: vec![ImportCatalogItem {
                item_id: "prod-atta".into(),
                name: "Atta 5kg".into(),
                sku: "ATTA5KG".into(),
                category: "Staples".into(),
                unit: "pcs".into(),
                purchase_price_paise: Some(23_000),
                unit_price_paise: 25_000,
                opening_stock_milli: 20_000,
                tax: None,
            }],
        })
        .unwrap();

        let day = "2026-12-01";
        // Opening float: ₹500.00 (50_000 paise)
        let f_req = Request {
            operation_id: "op-float-1".into(),
            action: Action::Float {
                day: day.into(),
                username: "owner".into(),
                amount_paise: 50_000,
            },
        };
        w.prepare_retail(f_req.clone()).unwrap();
        w.post_retail(f_req).unwrap();
        w.clear_retail("op-float-1", true).unwrap();

        // Split sale of 2 bags (₹500.00 total): ₹300 cash + ₹200 UPI
        let s_req = Request {
            operation_id: "op-sale-1".into(),
            action: Action::Sale {
                invoice: PostInvoice {
                    discounts: Vec::new(),
                    authorized_by: None,
                    expected_total_paise: None,
                    review_digest: None,
                    operation_id: "op-sale-1".into(),
                    lines: vec![BillLine {
                        product_id: "prod-atta".into(),
                        expected_revision: 1,
                        quantity_milli: 2_000,
                    }],
                    tax_basis_points: 0,
                    tender: Tender::Retail,
                    customer_id: None,
                },
                payments: vec![
                    PaymentPart {
                        id: "pay-cash-1".into(),
                        method: "cash".into(),
                        amount_paise: 30_000,
                        reference: "".into(),
                    },
                    PaymentPart {
                        id: "pay-upi-1".into(),
                        method: "upi".into(),
                        amount_paise: 20_000,
                        reference: "UPI-REF-99".into(),
                    },
                ],
            },
        };
        w.prepare_retail(s_req.clone()).unwrap();
        w.post_retail(s_req).unwrap();
        w.clear_retail("op-sale-1", true).unwrap();

        // Petty expense out: ₹45.00 (4_500 paise)
        let exp_req = Request {
            operation_id: "op-adj-exp".into(),
            action: Action::CashAdjustment {
                day: day.into(),
                username: "owner".into(),
                direction: "expense_out".into(),
                category: "petty_expense".into(),
                amount_paise: 4_500,
                reason: "Tea and cleaning cloth".into(),
            },
        };
        w.prepare_retail(exp_req.clone()).unwrap();
        w.post_retail(exp_req).unwrap();
        w.clear_retail("op-adj-exp", true).unwrap();

        // Loose change added in: ₹100.00 (10_000 paise)
        let in_req = Request {
            operation_id: "op-adj-in".into(),
            action: Action::CashAdjustment {
                day: day.into(),
                username: "owner".into(),
                direction: "cash_in".into(),
                category: "change_added".into(),
                amount_paise: 10_000,
                reason: " ₹10 coins added".into(),
            },
        };
        w.prepare_retail(in_req.clone()).unwrap();
        w.post_retail(in_req).unwrap();
        w.clear_retail("op-adj-in", true).unwrap();

        let view = w.retail_view(day, "owner", None).unwrap();
        assert_eq!(view.cash_adjustments.len(), 2);
        assert_eq!(view.summary.opening_float_paise, 50_000);
        assert_eq!(view.summary.cash_expenses_paise, "4500");
        assert_eq!(view.summary.cash_inflows_paise, "10000");

        // Close day with ₹10 short vs expected cash and verify closing history & ledger zero-sum.
        let expected_paise: i64 = view.summary.expected_cash_paise.parse().unwrap();
        let close_req = Request {
            operation_id: "op-close-1".into(),
            action: Action::Close {
                day: day.into(),
                username: "owner".into(),
                through: view.summary.through,
                counted_paise: expected_paise - 1_000,
            },
        };
        w.prepare_retail(close_req.clone()).unwrap();
        w.post_retail(close_req).unwrap();
        w.clear_retail("op-close-1", true).unwrap();

        let closed_view = w.retail_view(day, "owner", None).unwrap();
        assert_eq!(closed_view.summary.state, "closed");
        assert_eq!(closed_view.summary.variance_paise.as_deref(), Some("-1000"));
        assert_eq!(closed_view.closing_history.len(), 1);

        // Cash adjustment journal must remain strictly zero-balanced.
        let journal_sum: i64 = w
            .store_for_test()
            .0
            .query_row(
                "SELECT COALESCE(SUM(amount_paise), 0) FROM local_cash_adjustment_journal",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(journal_sum, 0);
    }

    fn import_item(id: &str, sku: &str) -> ImportCatalogItem {
        ImportCatalogItem {
            item_id: id.into(),
            name: format!("Item {id}"),
            sku: sku.into(),
            category: "Staples".into(),
            unit: "pcs".into(),
            purchase_price_paise: Some(800),
            unit_price_paise: 1_000,
            opening_stock_milli: 2_000,
            tax: None,
        }
    }

    fn tax_input(rate_bps: i64) -> ProductTaxInput {
        ProductTaxInput {
            hsn_sac: "1101".into(),
            classification: "taxable".into(),
            rate_bps,
            cess_bps: 0,
            cess_fixed_paise: 0,
        }
    }

    fn table_count(w: &Workspace, table: &str) -> i64 {
        w.store_for_test()
            .0
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn catalog_import_persists_tax_atomically_and_requires_settings_for_manager() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog-tax.db");
        let mut w = new_workspace(&path);

        let mut zero = import_item("tax-zero", "TAX-ZERO");
        zero.tax = Some(tax_input(0));
        let mut five = import_item("tax-five", "TAX-FIVE");
        five.tax = Some(tax_input(500));
        let request = ImportCatalogRequest {
            operation_id: "tax-batch-1".into(),
            items: vec![zero, five],
        };
        let receipt = w.import_products(request.clone()).unwrap();
        assert_eq!(receipt.imported_count, 2);
        assert_eq!(receipt.tax.len(), 2);
        assert_eq!(receipt.tax[0].product_id, "tax-zero");
        assert_eq!(receipt.tax[0].rate_bps, 0, "explicit zero is an override");
        assert_eq!(receipt.tax[0].revision, 1);
        assert_eq!(receipt.tax[1].product_id, "tax-five");
        assert_eq!(receipt.tax[1].rate_bps, 500);
        // A manual retry must not silently omit the import's cost and tax.
        let mismatched_manual = AddProduct {
            operation_id: "tax-zero".into(),
            name: "Item tax-zero".into(),
            sku: "TAX-ZERO".into(),
            unit: "pcs".into(),
            unit_price_paise: 1_000,
            opening_stock_milli: 2_000,
            ..Default::default()
        };
        assert!(matches!(
            w.add_product(mismatched_manual),
            Err(StoreError::OperationConflict)
        ));
        let stored = w.list_product_tax().unwrap();
        assert_eq!(stored.len(), 2);
        assert!(stored.iter().any(|row| row.product_id == "tax-zero"));
        // Exact retry returns the stored receipt and does not bump revisions.
        assert_eq!(w.import_products(request).unwrap(), receipt);
        assert_eq!(
            w.list_product_tax()
                .unwrap()
                .iter()
                .find(|row| row.product_id == "tax-five")
                .unwrap()
                .revision,
            1
        );
        let mut conflict = ImportCatalogRequest {
            operation_id: "tax-batch-1".into(),
            items: vec![import_item("tax-zero", "TAX-ZERO")],
        };
        conflict.items[0].tax = Some(tax_input(1_800));
        assert!(matches!(
            w.import_products(conflict),
            Err(StoreError::OperationConflict)
        ));

        // A later failure rolls back an earlier row's product and tax writes.
        let mut valid = import_item("tax-valid-before-failure", "TAX-OK");
        valid.tax = Some(tax_input(500));
        let mut duplicate = import_item("tax-duplicate", "TAX-FIVE");
        duplicate.tax = Some(tax_input(1_200));
        let failed = w.import_products(ImportCatalogRequest {
            operation_id: "tax-batch-rollback".into(),
            items: vec![valid, duplicate],
        });
        assert!(matches!(failed, Err(StoreError::DuplicateSku)));
        assert!(!w
            .list_products()
            .unwrap()
            .iter()
            .any(|row| row.id == "tax-valid-before-failure"));
        assert!(!w
            .list_product_tax()
            .unwrap()
            .iter()
            .any(|row| row.product_id == "tax-valid-before-failure"));

        // Managers have AddItem and FinanceRead, but tax writes need Settings.
        w.create_staff(
            StaffDetails {
                username: "manager".into(),
                display_name: "Manager".into(),
                role: Role::Manager,
            },
            PASSWORD,
        )
        .unwrap();
        w.login("manager", PASSWORD).unwrap();
        let before_products = table_count(&w, "local_products");
        let mut manager_item = import_item("manager-tax", "MANAGER-TAX");
        manager_item.tax = Some(tax_input(500));
        assert!(matches!(
            w.import_products(ImportCatalogRequest {
                operation_id: "manager-tax-batch".into(),
                items: vec![manager_item],
            }),
            Err(StoreError::Forbidden)
        ));
        assert_eq!(table_count(&w, "local_products"), before_products);
        assert_eq!(table_count(&w, "local_product_tax"), 2);
        assert_eq!(table_count(&w, "local_catalog_imports"), 1);
        let mut manager_tax_free = import_item("manager-tax-free", "MANAGER-FREE");
        manager_tax_free.tax = None;
        assert!(w
            .import_products(ImportCatalogRequest {
                operation_id: "manager-tax-free-batch".into(),
                items: vec![manager_tax_free],
            })
            .is_ok());
    }

    #[test]
    fn invalid_import_tax_rejects_the_whole_batch_without_any_persistence() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog-tax-invalid.db");
        let mut w = new_workspace(&path);
        let mut valid = import_item("valid-row", "VALID-ROW");
        valid.tax = Some(tax_input(500));
        let mut invalid = import_item("invalid-row", "INVALID-ROW");
        invalid.tax = Some(tax_input(20_000));
        assert!(matches!(
            w.import_products(ImportCatalogRequest {
                operation_id: "invalid-tax-batch".into(),
                items: vec![valid, invalid],
            }),
            Err(StoreError::InvalidGst)
        ));
        for table in [
            "local_products",
            "local_product_details",
            "local_product_tax",
            "local_inventory_events",
            "local_inventory_actors",
            "local_inventory_outbox",
            "local_catalog_imports",
        ] {
            assert_eq!(table_count(&w, table), 0, "{table} must stay empty");
        }
    }
}
