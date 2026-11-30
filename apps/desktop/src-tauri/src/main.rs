#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use sornio_local_store::customers as crate_types;
#[cfg(windows)]
use sornio_local_store::device::initialize;
use sornio_local_store::payments as retail;
use sornio_local_store::recovery::BackupPreview;
use sornio_local_store::{
    access::{AccessStatus, Workspace},
    catalog::{AddProduct, AdjustStock, Product},
    identity::{AuditEntry, LocalSession, OwnerSetup, Principal, Scope, StaffChange, StaffDetails},
    Draft, SavedCopy, Snapshot, Store, StoreError,
};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
#[derive(Default)]
struct RecoverySelection {
    path: Option<PathBuf>,
    preview: Option<BackupPreview>,
}
type RecoveryState = Arc<Mutex<RecoverySelection>>;
use tauri::Manager;
use zeroize::Zeroizing;

type LocalState = Arc<Mutex<Result<Workspace, String>>>;

#[derive(Debug, serde::Serialize)]
struct CommandError {
    code: &'static str,
    message: String,
}

impl CommandError {
    fn unavailable(message: &str) -> Self {
        Self {
            code: "unavailable",
            message: message.into(),
        }
    }
}

impl From<StoreError> for CommandError {
    fn from(error: StoreError) -> Self {
        let code = match &error {
            StoreError::Locked => "locked",
            StoreError::InvoiceMissing => "invoice_missing",
            StoreError::BackupStorage => "backup_storage",
            StoreError::InvalidBackup => "invalid_backup",
            StoreError::BackupBusinessMismatch => "backup_business_mismatch",
            StoreError::InvalidRecoveryPassword => "invalid_recovery_password",
            StoreError::RecoveryConfirmation => "recovery_confirmation",
            StoreError::RecoveryChanged => "recovery_changed",
            StoreError::InvalidPayment => "invalid_payment",
            StoreError::PaymentConflict => "payment_conflict",
            StoreError::DuplicateSettlement => "duplicate_settlement",
            StoreError::DayClosed => "day_closed",
            StoreError::ComplexCreditReturn => "complex_credit_return",
            StoreError::InvalidCustomer => "invalid_customer",
            StoreError::CustomerMissing => "customer_missing",
            StoreError::InvalidCredit => "invalid_credit",
            StoreError::CreditConflict => "credit_conflict",
            StoreError::Overpayment => "overpayment",
            StoreError::CreditLimit => "credit_limit",
            StoreError::CreditAlreadyCollected => "credit_collected",
            StoreError::Forbidden => "forbidden",
            StoreError::WorkspaceMismatch => "workspace_mismatch",
            StoreError::InvalidIdentity => "invalid_identity",
            StoreError::AccountExists => "account_exists",
            StoreError::IncorrectPassword => "incorrect_password",
            StoreError::InvalidPassword => "invalid_password",
            StoreError::RateLimited => "rate_limited",
            StoreError::AccessConfigured => "already_configured",
            StoreError::AccessNotConfigured => "not_configured",
            StoreError::StockConflict => "stock_conflict",
            StoreError::InvalidInvoice => "invalid_invoice",
            StoreError::CheckoutActive => "checkout_active",
            StoreError::OperationConflict => "operation_conflict",
            StoreError::DuplicateSku => "duplicate_sku",
            StoreError::InvalidProduct
            | StoreError::InvalidStock
            | StoreError::ProductMissing
            | StoreError::CatalogFull => "invalid_product",
            _ => "workspace_error",
        };
        Self {
            code,
            message: error.to_string(),
        }
    }
}

/// Non-financial interface-language preference. Stored as a tiny sidecar file in
/// the per-user app data directory, NOT in the SQLCipher workspace: changing the
/// UI language must never touch financial rows, the schema version, the backup
/// fingerprint or the replication sidecar, and it survives restarts, upgrades and
/// restores. The preference is per device user (the Windows profile); staff
/// accounts on one PC share it, which suits this single-PC offline review build.
const UI_LANGUAGE_FILE: &str = "ui-language.txt";
/// Must stay in sync with `LANGUAGE_CODES` in apps/desktop/src/i18n/registry.ts.
/// The desktop i18n verification script asserts the two lists are identical.
const UI_LANGUAGE_CODES: &[&str] = &[
    "en", "as", "bn", "brx", "doi", "gu", "hi", "kn", "ks", "kok", "mai", "ml", "mni", "mr", "ne",
    "or", "pa", "sa", "sat", "sd", "ta", "te", "ur",
];

fn ui_language_path(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| CommandError::unavailable("The language preference folder is unavailable."))?
        .join(UI_LANGUAGE_FILE))
}

/// Validate a language code against the registry-synced allow-list. The command
/// rejects anything else before touching the filesystem, so an unsupported code
/// can never create or modify the preference file.
fn validate_ui_language(language: &str) -> Result<(), CommandError> {
    if UI_LANGUAGE_CODES.contains(&language) {
        Ok(())
    } else {
        Err(CommandError {
            code: "invalid_language",
            message: "That interface language is not available.".into(),
        })
    }
}

/// Normalize raw preference-file contents to a supported code, or `None`.
/// Surrounding whitespace is trimmed; anything unrecognized (corrupt, partial,
/// unsupported or empty) recovers to the default language rather than erroring.
fn normalize_ui_language(raw: &str) -> Option<String> {
    let code = raw.trim();
    if UI_LANGUAGE_CODES.contains(&code) {
        Some(code.to_string())
    } else {
        None
    }
}

/// Read the preference from an explicit path. Missing, unreadable or invalid
/// contents all yield `None` (the default language); this never errors.
fn read_ui_language_at(path: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(path).ok()?;
    normalize_ui_language(&raw)
}

/// Read the saved preference, if any. A missing or unrecognized file means the
/// default language; it never errors and never blocks startup.
fn read_ui_language(app: &tauri::AppHandle) -> Option<String> {
    let path = app.path().app_local_data_dir().ok()?.join(UI_LANGUAGE_FILE);
    read_ui_language_at(&path)
}

/// Atomic write (temporary file + rename) so a crash mid-save cannot leave a
/// half-written preference. Only the validated language code is ever written.
fn write_ui_language(path: &std::path::Path, language: &str) -> Result<(), CommandError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| {
            CommandError::unavailable("The language preference folder is unavailable.")
        })?;
    }
    let temporary = path.with_extension("txt.partial");
    std::fs::write(&temporary, language.as_bytes())
        .map_err(|_| CommandError::unavailable("The language could not be saved on this PC."))?;
    std::fs::rename(&temporary, path)
        .map_err(|_| CommandError::unavailable("The language could not be saved on this PC."))?;
    Ok(())
}

#[cfg(not(windows))]
fn initialize(_directory: &std::path::Path) -> Result<Store, String> {
    Err("This local review build requires Windows Credential Manager.".into())
}

// Password hashing and SQLite waits run off the native UI thread. Authorization
// and every data operation share the same native mutex; lock cannot race a save.
async fn with_workspace<T, F>(
    state: tauri::State<'_, LocalState>,
    operation: F,
) -> Result<T, CommandError>
where
    T: Send + 'static,
    F: FnOnce(&mut Workspace) -> Result<T, StoreError> + Send + 'static,
{
    let shared = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = shared.lock().map_err(|_| {
            CommandError::unavailable("Restart Sornio to reopen the local workspace.")
        })?;
        match &mut *guard {
            Ok(workspace) => operation(workspace).map_err(CommandError::from),
            Err(message) => Err(CommandError::unavailable(message)),
        }
    })
    .await
    .map_err(|_| {
        CommandError::unavailable(
            "The workspace operation stopped. Restart Sornio and reopen your saved draft.",
        )
    })?
}

/// Access status plus the saved interface language. Flattening `AccessStatus`
/// keeps the existing `configured`/`unlocked` shape; `language` is additive and
/// optional, so the renderer and the mocked IPC harness stay compatible. Reading
/// the preference here means startup needs no extra native call.
#[derive(serde::Serialize)]
struct AccessStatusResponse {
    #[serde(flatten)]
    status: AccessStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
}

#[tauri::command]
async fn workspace_access_status(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalState>,
) -> Result<AccessStatusResponse, CommandError> {
    let status = with_workspace(state, |w| w.status()).await?;
    Ok(AccessStatusResponse {
        status,
        language: read_ui_language(&app),
    })
}

/// Persist the interface language. Scoped: only an unlocked session may change
/// it, and the code is validated against the registry list before any file IO.
/// This writes a non-financial sidecar only; it never opens the workspace store
/// for mutation and cannot affect money, stock, customers or the schema.
#[tauri::command]
async fn set_ui_language(
    language: String,
    scope: Scope,
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    validate_ui_language(&language)?;
    with_scoped_workspace(state, scope, |_w| Ok(())).await?;
    let path = ui_language_path(&app)?;
    write_ui_language(&path, &language)
}

#[tauri::command]
async fn setup_local_access(
    setup: OwnerSetup,
    password: String,
    state: tauri::State<'_, LocalState>,
) -> Result<AccessStatus, CommandError> {
    let password = Zeroizing::new(password);
    with_workspace(state, move |w| w.provision_owner(setup, &password)).await
}

#[tauri::command]
async fn unlock_workspace(
    username: String,
    password: String,
    state: tauri::State<'_, LocalState>,
) -> Result<AccessStatus, CommandError> {
    let password = Zeroizing::new(password);
    with_workspace(state, move |w| w.login(&username, &password)).await
}

#[tauri::command]
async fn lock_workspace(state: tauri::State<'_, LocalState>) -> Result<(), CommandError> {
    with_workspace(state, |w| {
        w.lock();
        Ok(())
    })
    .await
}

#[tauri::command]
async fn load_workspace(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Snapshot, CommandError> {
    with_scoped_workspace(state, scope, |w| w.load()).await
}

#[tauri::command]
async fn save_workspace(
    expected_revision: i64,
    draft: Draft,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Snapshot, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save(expected_revision, draft)).await
}

#[tauri::command]
async fn list_workspace_copies(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<SavedCopy>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.saved_copies()).await
}

#[tauri::command]
async fn restore_workspace(
    expected_revision: i64,
    source_revision: i64,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Snapshot, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.restore(expected_revision, source_revision)
    })
    .await
}

#[tauri::command]
async fn list_local_products(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<Product>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.list_products()).await
}

#[tauri::command]
async fn add_local_product(
    request: AddProduct,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Product, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.add_product(request)).await
}

#[tauri::command]
async fn adjust_local_stock(
    request: AdjustStock,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Product, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.adjust_stock(request)).await
}

#[tauri::command]
async fn pending_local_inventory(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<sornio_local_store::inventory_recovery::InventoryReceipt>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.pending_inventory()).await
}
#[tauri::command]
async fn acknowledge_local_inventory(
    scope: Scope,
    operation_id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.acknowledge_inventory(&operation_id)
    })
    .await
}
#[tauri::command]
async fn read_cashier_state(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::checkout::CashierState, CommandError> {
    with_scoped_workspace(state, scope, |w| w.cashier_state()).await
}
#[tauri::command]
async fn prepare_local_checkout(
    request: sornio_local_store::billing::PostInvoice,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.prepare_checkout(request)).await
}
#[tauri::command]
async fn clear_local_checkout(
    operation_id: String,
    saved: bool,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.clear_checkout(&operation_id, saved)
    })
    .await
}
#[tauri::command]
async fn post_local_invoice(
    request: sornio_local_store::billing::PostInvoice,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::billing::Invoice, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_prepared_invoice(request)).await
}
#[tauri::command]
async fn read_local_invoice(
    invoice_id: String,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::billing::Invoice, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.read_invoice(&invoice_id)).await
}
#[tauri::command]
async fn list_local_invoices(
    after: i64,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<sornio_local_store::billing::InvoiceRecord>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.list_invoices(after)).await
}
#[tauri::command]
async fn read_billing_outbox(
    after: i64,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<sornio_local_store::billing::OutboxRecord>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.billing_outbox(after)).await
}
async fn with_scoped_workspace<T, F>(
    state: tauri::State<'_, LocalState>,
    scope: Scope,
    operation: F,
) -> Result<T, CommandError>
where
    T: Send + 'static,
    F: FnOnce(&mut Workspace) -> Result<T, StoreError> + Send + 'static,
{
    with_workspace(state, move |w| w.run_scoped(&scope, operation)).await
}
#[tauri::command]
async fn read_local_session(
    state: tauri::State<'_, LocalState>,
) -> Result<LocalSession, CommandError> {
    with_workspace(state, |w| w.local_session()).await
}
#[tauri::command]
async fn list_local_staff(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<Principal>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.list_staff()).await
}
#[tauri::command]
async fn create_local_staff(
    scope: Scope,
    details: StaffDetails,
    password: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Principal, CommandError> {
    let password = Zeroizing::new(password);
    with_scoped_workspace(state, scope, move |w| w.create_staff(details, &password)).await
}
#[tauri::command]
async fn change_local_staff(
    scope: Scope,
    change: StaffChange,
    state: tauri::State<'_, LocalState>,
) -> Result<Principal, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.change_staff(change)).await
}

#[tauri::command]
async fn change_local_password(
    scope: Scope,
    current_password: String,
    new_password: String,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    let current_password = Zeroizing::new(current_password);
    let new_password = Zeroizing::new(new_password);
    with_scoped_workspace(state, scope, move |w| {
        w.change_password(&current_password, &new_password)
    })
    .await
}
#[tauri::command]
async fn reset_local_staff_password(
    scope: Scope,
    id: String,
    expected_revision: i64,
    owner_password: String,
    new_password: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Principal, CommandError> {
    let owner_password = Zeroizing::new(owner_password);
    let new_password = Zeroizing::new(new_password);
    with_scoped_workspace(state, scope, move |w| {
        w.reset_staff_password(&id, expected_revision, &owner_password, &new_password)
    })
    .await
}
#[tauri::command]
async fn read_identity_audit(
    scope: Scope,
    after: i64,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<AuditEntry>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.identity_audit(after)).await
}

#[tauri::command]
async fn prepare_local_retail(
    scope: Scope,
    r: retail::Request,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.prepare_retail(r)).await
}
#[tauri::command]
async fn post_local_retail(
    scope: Scope,
    r: retail::Request,
    state: tauri::State<'_, LocalState>,
) -> Result<retail::Receipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_retail(r)).await
}
#[tauri::command]
async fn clear_local_retail(
    scope: Scope,
    operation_id: String,
    saved: bool,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.clear_retail(&operation_id, saved)).await
}
#[tauri::command]
async fn read_local_retail(
    scope: Scope,
    day: String,
    username: String,
    invoice_id: Option<String>,
    state: tauri::State<'_, LocalState>,
) -> Result<retail::View, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.retail_view(&day, &username, invoice_id.as_deref())
    })
    .await
}
#[tauri::command]
async fn quote_local_return(
    scope: Scope,
    invoice_id: String,
    lines: Vec<retail::ReturnLine>,
    state: tauri::State<'_, LocalState>,
) -> Result<retail::ReturnQuote, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.quote_retail_return(&invoice_id, &lines)
    })
    .await
}
#[tauri::command]
async fn take_over_local_payment(
    scope: Scope,
    operation_id: String,
    reason: String,
    state: tauri::State<'_, LocalState>,
) -> Result<String, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.takeover_payment(&operation_id, &reason)
    })
    .await
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedSettlementExport {
    file_name: String,
    path: String,
    csv: String,
}
#[tauri::command]
async fn export_local_settlements(
    app: tauri::AppHandle,
    scope: Scope,
    day: String,
    state: tauri::State<'_, LocalState>,
) -> Result<SavedSettlementExport, CommandError> {
    let directory = app
        .path()
        .app_local_data_dir()
        .map_err(|_| CommandError::unavailable("Could not locate the settlement export folder."))?
        .join("settlement-exports")
        .join(&scope.business_id);
    // Scope is validated before file IO. No caller path or arbitrary file access.
    with_scoped_workspace(state, scope, move |w| {
        use std::io::Write;
        let export = w.export_retail(&day)?;
        std::fs::create_dir_all(&directory).map_err(|_| StoreError::AccessUnavailable)?;
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| StoreError::AccessUnavailable)?
            .as_nanos();
        let name = format!("Sornio-settlements-{day}-{nonce}.csv");
        let path = directory.join(&name);
        let temporary = directory.join(format!("{name}.partial"));
        let result = (|| -> std::io::Result<()> {
            let mut f = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temporary)?;
            f.write_all(export.csv.as_bytes())?;
            f.sync_all()?;
            drop(f);
            std::fs::rename(&temporary, &path)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&temporary);
            return Err(StoreError::AccessUnavailable);
        }
        Ok(SavedSettlementExport {
            file_name: name,
            path: path.to_string_lossy().into_owned(),
            csv: export.csv,
        })
    })
    .await
}

#[tauri::command]
async fn save_local_customer(
    scope: Scope,
    r: crate_types::SaveCustomer,
    state: tauri::State<'_, LocalState>,
) -> Result<crate_types::Customer, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_customer(r)).await
}

#[tauri::command]
async fn find_local_customers(
    scope: Scope,
    search: String,
    overdue_only: bool,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<crate_types::Customer>, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.find_customers(&search, overdue_only)
    })
    .await
}

#[tauri::command]
async fn prepare_local_credit(
    scope: Scope,
    r: crate_types::CreditRequest,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.prepare_credit(r)).await
}

#[tauri::command]
async fn post_local_credit(
    scope: Scope,
    r: crate_types::CreditRequest,
    state: tauri::State<'_, LocalState>,
) -> Result<crate_types::CreditReceipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_credit(r)).await
}

#[tauri::command]
async fn pending_local_credit(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<crate_types::PendingCredit>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.pending_credit()).await
}

#[tauri::command]
async fn clear_local_credit(
    scope: Scope,
    operation_id: String,
    saved: bool,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.clear_credit(&operation_id, saved)).await
}

#[tauri::command]
async fn link_local_credit(
    scope: Scope,
    r: crate_types::LinkCredit,
    state: tauri::State<'_, LocalState>,
) -> Result<crate_types::CreditReceipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.link_credit(r)).await
}

#[tauri::command]
async fn read_customer_statement(
    scope: Scope,
    customer_id: String,
    after: i64,
    through: Option<i64>,
    state: tauri::State<'_, LocalState>,
) -> Result<crate_types::Statement, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.customer_statement(&customer_id, after, through)
    })
    .await
}

#[tauri::command]
async fn render_customer_statement(
    scope: Scope,
    customer_id: String,
    through: Option<i64>,
    state: tauri::State<'_, LocalState>,
) -> Result<String, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.print_customer_statement(&customer_id, through)
    })
    .await
}

async fn with_recovery_workspace<T, F>(
    state: tauri::State<'_, LocalState>,
    scope: Option<Scope>,
    operation: F,
) -> Result<T, CommandError>
where
    T: Send + 'static,
    F: FnOnce(&mut Workspace) -> Result<T, StoreError> + Send + 'static,
{
    with_workspace(state, move |w| {
        if w.status()?.configured {
            let scope = scope.ok_or(StoreError::Locked)?;
            w.run_scoped(&scope, |w| {
                w.require(sornio_local_store::identity::Permission::Settings)?;
                operation(w)
            })
        } else {
            if scope.is_some() {
                return Err(StoreError::WorkspaceMismatch);
            }
            operation(w)
        }
    })
    .await
}
#[tauri::command]
async fn read_last_restore(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<sornio_local_store::recovery::RestoreReceipt>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.last_restore()).await
}
#[tauri::command]
async fn choose_local_backup(
    scope: Option<Scope>,
    selection: tauri::State<'_, RecoveryState>,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<String>, CommandError> {
    let selected = Arc::clone(selection.inner());
    with_recovery_workspace(state, scope, move |_w| {
        #[cfg(windows)]
        let path = rfd::FileDialog::new()
            .add_filter("Sornio encrypted backup", &["sorniobackup"])
            .set_title("Choose encrypted Sornio backup")
            .pick_file();
        #[cfg(not(windows))]
        let path: Option<PathBuf> = None;
        let name = path
            .as_ref()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned());
        let mut selected = selected.lock().map_err(|_| StoreError::AccessUnavailable)?;
        selected.path = path;
        selected.preview = None;
        Ok(name)
    })
    .await
}
#[tauri::command]
async fn export_local_backup(
    scope: Scope,
    current_password: String,
    recovery_password: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<BackupPreview>, CommandError> {
    let current = Zeroizing::new(current_password);
    let secret = Zeroizing::new(recovery_password);
    with_scoped_workspace(state, scope, move |w| {
        w.require(sornio_local_store::identity::Permission::Settings)?;
        #[cfg(windows)]
        let path = rfd::FileDialog::new()
            .add_filter("Sornio encrypted backup", &["sorniobackup"])
            .set_file_name("sornio-business.sorniobackup")
            .set_title("Export encrypted Sornio backup")
            .save_file();
        #[cfg(not(windows))]
        let path: Option<PathBuf> = None;
        path.map(|p| w.export_backup(&p, &current, &secret))
            .transpose()
    })
    .await
}
#[tauri::command]
async fn preview_local_backup(
    scope: Option<Scope>,
    current_password: String,
    recovery_password: String,
    original_password: String,
    selection: tauri::State<'_, RecoveryState>,
    state: tauri::State<'_, LocalState>,
) -> Result<BackupPreview, CommandError> {
    let current = Zeroizing::new(current_password);
    let secret = Zeroizing::new(recovery_password);
    let original = Zeroizing::new(original_password);
    let selected = Arc::clone(selection.inner());
    with_recovery_workspace(state, scope, move |w| {
        let mut selected = selected.lock().map_err(|_| StoreError::AccessUnavailable)?;
        selected.preview = None;
        let path = selected.path.clone().ok_or(StoreError::InvalidBackup)?;
        let preview = w.preview_backup(&path, &current, &secret, &original)?;
        selected.preview = Some(preview.clone());
        Ok(preview)
    })
    .await
}
#[tauri::command]
async fn restore_local_backup(
    scope: Option<Scope>,
    current_password: String,
    recovery_password: String,
    original_password: String,
    confirmation: String,
    app: tauri::AppHandle,
    selection: tauri::State<'_, RecoveryState>,
    state: tauri::State<'_, LocalState>,
) -> Result<String, CommandError> {
    let current = Zeroizing::new(current_password);
    let secret = Zeroizing::new(recovery_password);
    let original = Zeroizing::new(original_password);
    let safety = app
        .path()
        .app_local_data_dir()
        .map_err(|_| CommandError::unavailable("Safety backup folder is unavailable."))?
        .join("recovery-safety");
    let selected = Arc::clone(selection.inner());
    let sidecar = app
        .path()
        .app_local_data_dir()
        .map_err(|_| CommandError::unavailable("Replication sidecar folder is unavailable."))?
        .join("replication-sidecar.sqlite");
    with_recovery_workspace(state, scope, move |w| {
        let mut selected = selected.lock().map_err(|_| StoreError::AccessUnavailable)?;
        let path = selected.path.clone().ok_or(StoreError::InvalidBackup)?;
        let preview = selected.preview.take().ok_or(StoreError::RecoveryChanged)?;
        let receipt = w.restore_backup(
            &path,
            &safety,
            &current,
            &secret,
            &original,
            &preview,
            &confirmation,
        )?;
        sornio_local_store::replication::reset_sidecar_file(&sidecar)?;
        Ok(receipt)
    })
    .await
}
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let workspace = app
                .path()
                .app_local_data_dir()
                .map_err(|_| "The device data directory is unavailable.".to_string())
                .and_then(|path| initialize(&path))
                .map(Workspace::new);
            app.manage(Arc::new(Mutex::new(workspace)));
            app.manage(Arc::new(Mutex::new(RecoverySelection::default())));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_last_restore,
            choose_local_backup,
            export_local_backup,
            preview_local_backup,
            restore_local_backup,
            change_local_password,
            reset_local_staff_password,
            prepare_local_retail,
            post_local_retail,
            clear_local_retail,
            read_local_retail,
            quote_local_return,
            take_over_local_payment,
            export_local_settlements,
            save_local_customer,
            find_local_customers,
            prepare_local_credit,
            post_local_credit,
            pending_local_credit,
            clear_local_credit,
            link_local_credit,
            read_customer_statement,
            render_customer_statement,
            workspace_access_status,
            set_ui_language,
            read_local_session,
            list_local_staff,
            create_local_staff,
            change_local_staff,
            read_identity_audit,
            setup_local_access,
            unlock_workspace,
            lock_workspace,
            load_workspace,
            save_workspace,
            list_workspace_copies,
            restore_workspace,
            list_local_products,
            add_local_product,
            adjust_local_stock,
            pending_local_inventory,
            acknowledge_local_inventory,
            read_cashier_state,
            prepare_local_checkout,
            clear_local_checkout,
            post_local_invoice,
            read_local_invoice,
            list_local_invoices,
            read_billing_outbox
        ])
        .run(tauri::generate_context!())
        .expect("Sornio could not start");
}

#[cfg(test)]
mod tests {
    //! Native regression coverage for the interface-language preference. These
    //! run inside the `sornio-desktop` binary crate, so the complete desktop
    //! application (including the Windows-only modules) must compile for them to
    //! run. A real SQLCipher store in a temp dir (explicit test key, no Windows
    //! vault) exercises the same `run_scoped` boundary `set_ui_language` uses.
    //! No schema migration is introduced.
    use super::*;

    const TEST_KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const TEST_PASSWORD: &str = "Offline owner password!";

    fn owner_setup() -> OwnerSetup {
        OwnerSetup {
            business_name: "Test business".into(),
            business_type: "general".into(),
            display_name: "Owner".into(),
            username: "owner".into(),
        }
    }

    fn response(configured: bool, unlocked: bool, language: Option<&str>) -> AccessStatusResponse {
        AccessStatusResponse {
            status: AccessStatus {
                configured,
                unlocked,
            },
            language: language.map(String::from),
        }
    }

    #[test]
    fn every_supported_language_code_is_accepted_and_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(UI_LANGUAGE_FILE);
        for code in UI_LANGUAGE_CODES {
            assert_eq!(normalize_ui_language(code).as_deref(), Some(*code));
            assert!(validate_ui_language(code).is_ok());
            write_ui_language(&path, code).unwrap();
            assert_eq!(read_ui_language_at(&path).as_deref(), Some(*code));
        }
        assert_eq!(UI_LANGUAGE_CODES.len(), 23);
        assert_eq!(UI_LANGUAGE_CODES[0], "en");
        assert_eq!(UI_LANGUAGE_CODES[1], "as");
    }

    #[test]
    fn unsupported_language_codes_are_rejected_before_io() {
        for bad in [
            "xx", "", "EN", "as-IN", "../evil", "as\0", "123", "assamese",
        ] {
            let err = validate_ui_language(bad).unwrap_err();
            assert_eq!(
                err.code, "invalid_language",
                "accepted unsupported code {bad:?}"
            );
        }
        // The command path is strict: padding is not trimmed before validation.
        assert!(validate_ui_language("as ").is_err());
        assert!(validate_ui_language(" en").is_err());
        // The read path trims file whitespace/newlines, but never invents a code.
        assert_eq!(normalize_ui_language("  as  ").as_deref(), Some("as"));
        assert_eq!(normalize_ui_language("  xx  "), None);
    }

    #[test]
    fn missing_preference_defaults_to_none() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("does-not-exist.txt");
        assert!(!path.exists());
        assert_eq!(read_ui_language_at(&path), None);
    }

    #[test]
    fn corrupted_preference_recovers_to_default() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(UI_LANGUAGE_FILE);
        for corrupt in ["not-a-language", "", "   ", "as-IN", "en\nas", "a"] {
            std::fs::write(&path, corrupt).unwrap();
            assert_eq!(read_ui_language_at(&path), None);
        }
        write_ui_language(&path, "as").unwrap();
        assert_eq!(read_ui_language_at(&path).as_deref(), Some("as"));
    }

    #[test]
    fn preference_persistence_is_atomic_and_leaves_no_partial() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(UI_LANGUAGE_FILE);
        let partial = path.with_extension("txt.partial");
        write_ui_language(&path, "as").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "as");
        assert!(!partial.exists(), "the temporary file must be renamed away");
        write_ui_language(&path, "en").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "en");
        assert!(!partial.exists());
        // A stale partial left by a crashed save never blocks a new save.
        std::fs::write(&partial, "stale").unwrap();
        write_ui_language(&path, "as").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "as");
        assert!(!partial.exists());
    }

    #[test]
    fn preference_survives_restart_and_repeated_switching() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(UI_LANGUAGE_FILE);
        assert_eq!(read_ui_language_at(&path), None);
        write_ui_language(&path, "as").unwrap();
        // A fresh read simulates closing and reopening the installed app.
        assert_eq!(read_ui_language_at(&path).as_deref(), Some("as"));
        for code in ["en", "as", "en", "as", "pa", "as"] {
            write_ui_language(&path, code).unwrap();
            assert_eq!(read_ui_language_at(&path).as_deref(), Some(code));
        }
    }

    #[test]
    fn language_command_requires_unlocked_matching_scope_and_validates_first() {
        let dir = tempfile::tempdir().unwrap();
        let pref = dir.path().join(UI_LANGUAGE_FILE);
        let db = dir.path().join("workspace.db");
        let mut w = Workspace::new(Store::open(&db, TEST_KEY).unwrap());
        w.provision_owner(owner_setup(), TEST_PASSWORD).unwrap();
        let scope = w.local_session().unwrap().scope;

        // set_ui_language validates the code BEFORE any IO: an unsupported code
        // is rejected and never creates the preference file.
        assert_eq!(
            validate_ui_language("xx").unwrap_err().code,
            "invalid_language"
        );
        assert!(!pref.exists());

        // The scoped no-op the command runs succeeds for the unlocked matching scope.
        assert!(w.run_scoped(&scope, |_w| Ok(())).is_ok());
        write_ui_language(&pref, "as").unwrap();
        assert_eq!(read_ui_language_at(&pref).as_deref(), Some("as"));

        // A mismatched scope is rejected; the saved preference is untouched.
        let wrong = Scope {
            business_id: "other-business".into(),
            workspace_id: "other-workspace".into(),
        };
        assert!(w.run_scoped(&wrong, |_w| Ok(())).is_err());
        assert_eq!(read_ui_language_at(&pref).as_deref(), Some("as"));

        // A locked workspace is rejected even with the correct scope.
        w.lock();
        assert!(w.run_scoped(&scope, |_w| Ok(())).is_err());
        assert_eq!(read_ui_language_at(&pref).as_deref(), Some("as"));
    }

    #[test]
    fn workspace_access_response_is_additive_and_backward_compatible() {
        let none = response(true, false, None);
        assert_eq!(
            serde_json::to_value(&none).unwrap(),
            serde_json::json!({"configured": true, "unlocked": false})
        );
        let first = response(false, false, None);
        assert_eq!(
            serde_json::to_value(&first).unwrap(),
            serde_json::json!({"configured": false, "unlocked": false})
        );
        let some = response(true, true, Some("as"));
        assert_eq!(
            serde_json::to_value(&some).unwrap(),
            serde_json::json!({"configured": true, "unlocked": true, "language": "as"})
        );
    }

    #[test]
    fn language_preference_is_a_sidecar_outside_the_encrypted_database() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("workspace.db");
        let pref = dir.path().join(UI_LANGUAGE_FILE);
        {
            let mut w = Workspace::new(Store::open(&db, TEST_KEY).unwrap());
            w.provision_owner(owner_setup(), TEST_PASSWORD).unwrap();
            w.lock();
        }
        let before = std::fs::read(&db).unwrap();
        // Language persistence must never open or modify the SQLCipher database,
        // so exporting/restoring a backup of the database is unaffected by it.
        for code in ["as", "en", "as"] {
            write_ui_language(&pref, code).unwrap();
            assert_eq!(read_ui_language_at(&pref).as_deref(), Some(code));
        }
        assert_eq!(std::fs::read(&db).unwrap(), before);
        assert!(pref.exists() && pref != db);
    }
}
