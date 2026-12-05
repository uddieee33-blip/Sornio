#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod hub_discovery;
mod hub_server;
use sornio_local_store::customers as crate_types;
#[cfg(any(windows, target_os = "macos"))]
use sornio_local_store::device::{initialize_desktop, WorkspaceInstanceLock};
use sornio_local_store::finance::{
    CashMovement as FinanceCashMovement, Expense as FinanceExpense, ExpenseApprover,
    ExpenseReversal as FinanceExpenseReversal, OpeningCost as FinanceOpeningCost, PostCashMovement,
    PostExpense, PostOpeningCost, ReverseExpense,
};
use sornio_local_store::finance_reports::{
    Cashbook as FinanceCashbook, CostEvent as FinanceCostEvent,
    ExpenseBreakdown as FinanceExpenseBreakdown, FinanceExport, InventoryValuation,
    Overview as FinanceOverview, PartyBalance as FinancePartyBalance,
    PeriodSummary as FinancePeriodSummary, ProfitReport as FinanceProfitReport,
    Reconciliation as FinanceReconciliation,
};
use sornio_local_store::gst::{
    GstConfig, GstDocument, GstReport, GstSaleRequest, GstinCheck, ProductTax, SaveGstConfig,
    SaveProductTax, SupplierTaxInput,
};
use sornio_local_store::payments as retail;
use sornio_local_store::purchasing as purchase_types;
use sornio_local_store::recovery::BackupPreview;
use sornio_local_store::retail_operations::{
    BackupConfig, ImportCatalogReceipt, ImportCatalogRequest, ProductDetails, SaveBackupConfig,
    SaveProductDetails, SaveShopProfile, ShopProfile,
};
use sornio_local_store::workstation_settings::{SaveWorkstationSettings, WorkstationSettings};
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
            StoreError::Conflict => "conflict",
            StoreError::InvalidDraft => "invalid_draft",
            StoreError::HeldBillConflict => "held_bill_conflict",
            StoreError::InvalidHeldBill => "invalid_held_bill",
            StoreError::HeldBillLimit => "held_bill_limit",
            StoreError::InvoiceMissing => "invoice_missing",
            StoreError::BackupStorage => "backup_storage",
            StoreError::InvalidBackupDestination => "invalid_backup_destination",
            StoreError::InvalidShopProfile => "invalid_shop_profile",
            StoreError::InvalidCatalogImport => "invalid_catalog_import",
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
            StoreError::StaleReview => "stale_review",
            StoreError::InvalidInvoice => "invalid_invoice",
            StoreError::CheckoutActive => "checkout_active",
            StoreError::OperationConflict => "operation_conflict",
            StoreError::DuplicateSku => "duplicate_sku",
            StoreError::InvalidProduct
            | StoreError::InvalidStock
            | StoreError::ProductMissing
            | StoreError::CatalogFull => "invalid_product",
            StoreError::InvalidSupplier => "invalid_supplier",
            StoreError::SupplierMissing => "supplier_missing",
            StoreError::SupplierConflict => "supplier_conflict",
            StoreError::InvalidPurchaseOrder => "invalid_purchase_order",
            StoreError::PurchaseOrderMissing => "purchase_order_missing",
            StoreError::PurchaseOrderConflict => "purchase_order_conflict",
            StoreError::OrderState => "order_state",
            StoreError::InvalidReceipt => "invalid_receipt",
            StoreError::InvalidPayable => "invalid_payable",
            StoreError::InvalidReturn => "invalid_return",
            StoreError::InvalidPurchase => "invalid_purchase",
            StoreError::NewerSchema => "newer_schema",
            StoreError::MigrationBackupFailed => "migration_backup_failed",
            StoreError::InvalidExpense => "invalid_expense",
            StoreError::ExpenseMissing => "expense_missing",
            StoreError::ExpenseReversed => "expense_reversed",
            StoreError::DuplicateExpense => "duplicate_expense",
            StoreError::InvalidCashMovement => "invalid_cash_movement",
            StoreError::OpeningBalanceExists => "opening_balance_exists",
            StoreError::InvalidCosting => "invalid_costing",
            StoreError::NoUnknownStock => "no_unknown_stock",
            StoreError::FinancePosting => "finance_posting",
            StoreError::InvalidReport => "invalid_report",
            StoreError::InvalidGst => "invalid_gst",
            StoreError::InvalidGstin => "invalid_gstin",
            StoreError::InvalidDiscount => "invalid_discount",
            StoreError::SupplierTaxMismatch => "supplier_tax_mismatch",
            StoreError::SupplierTaxPending => "supplier_tax_pending",
            StoreError::GstStorage => "gst_storage",
            StoreError::RevisionConflict => "revision_conflict",
            _ => "workspace_error",
        };
        Self {
            code,
            message: error.user_message(),
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
struct WorkspaceInstanceLock;

#[cfg(not(any(windows, target_os = "macos")))]
fn initialize_desktop(
    _directory: &std::path::Path,
) -> Result<(Store, WorkspaceInstanceLock), String> {
    Err("This local review build requires Windows Credential Manager or macOS Keychain.".into())
}

struct ManagedInstanceLock(#[allow(dead_code)] Option<WorkspaceInstanceLock>);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalPrinterInfo {
    name: String,
    is_default: bool,
    work_offline: bool,
    status: String,
}

#[cfg(windows)]
fn detect_local_printers() -> Vec<LocalPrinterInfo> {
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(5);
    let script = concat!(
        "$items = @(Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue | ",
        "Select-Object Name, Default, WorkOffline, PrinterStatus, DetectedErrorState); ",
        "if ($items.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $items -Compress }"
    );
    let mut child = match std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    {
        Ok(child) => child,
        Err(_) => return Vec::new(),
    };
    let stdout_handle = child.stdout.take().map(|mut stdout| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf);
            buf
        })
    });
    let deadline = Instant::now() + DISCOVERY_TIMEOUT;
    let exited_ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Vec::new();
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Vec::new();
            }
        }
    };
    if !exited_ok {
        return Vec::new();
    }
    let output = match stdout_handle.and_then(|h| h.join().ok()) {
        Some(buf) => buf,
        None => return Vec::new(),
    };
    let raw = String::from_utf8_lossy(&output);
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let parsed: serde_json::Value = match serde_json::from_str(trimmed) {
        Ok(value) => value,
        Err(_) => return Vec::new(),
    };
    let entries = match parsed {
        serde_json::Value::Array(items) => items,
        serde_json::Value::Object(item) => vec![serde_json::Value::Object(item)],
        _ => return Vec::new(),
    };
    entries
        .into_iter()
        .filter_map(|item| {
            let name = item.get("Name")?.as_str()?.trim().to_string();
            if name.is_empty() {
                return None;
            }
            let is_default = item
                .get("Default")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let work_offline = item
                .get("WorkOffline")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let error_state = item.get("DetectedErrorState").and_then(|v| v.as_u64());
            let status = match error_state {
                Some(4 | 7 | 8) => "stopped", // No Paper, Door Open, Jammed
                Some(9) => "offline",         // Offline
                _ => match item.get("PrinterStatus").and_then(|v| v.as_u64()) {
                    Some(1) => "stopped", // Other / Error
                    Some(3) => "ready",
                    Some(4) => "printing",
                    Some(5) => "warmup",
                    Some(6) => "stopped",
                    Some(7) => "offline",
                    _ if work_offline => "offline",
                    _ => "unknown",
                },
            }
            .to_string();
            Some(LocalPrinterInfo {
                name,
                is_default,
                work_offline,
                status,
            })
        })
        .collect()
}

#[cfg(not(windows))]
fn detect_local_printers() -> Vec<LocalPrinterInfo> {
    Vec::new()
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

fn normalize_ui_language(raw: &str) -> Option<String> {
    let code = raw.trim();
    if UI_LANGUAGE_CODES.contains(&code) {
        Some(code.to_string())
    } else {
        None
    }
}

fn read_ui_language_at(path: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(path).ok()?;
    normalize_ui_language(&raw)
}

fn read_ui_language(app: &tauri::AppHandle) -> Option<String> {
    let path = app.path().app_local_data_dir().ok()?.join(UI_LANGUAGE_FILE);
    read_ui_language_at(&path)
}

fn write_ui_language(path: &Path, language: &str) -> Result<(), CommandError> {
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

const UI_APPEARANCE_FILE: &str = "ui-appearance.txt";
/// Interface appearance choices. `system` follows the OS light/dark preference;
/// `light` and `dark` are explicit overrides. Must stay in sync with
/// `AppearanceMode` in apps/desktop/src/appearance.ts.
const UI_APPEARANCE_CODES: &[&str] = &["system", "light", "dark"];

fn ui_appearance_path(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| CommandError::unavailable("The appearance preference folder is unavailable."))?
        .join(UI_APPEARANCE_FILE))
}

fn validate_ui_appearance(appearance: &str) -> Result<(), CommandError> {
    if UI_APPEARANCE_CODES.contains(&appearance) {
        Ok(())
    } else {
        Err(CommandError {
            code: "invalid_appearance",
            message: "That interface appearance is not available.".into(),
        })
    }
}

fn normalize_ui_appearance(raw: &str) -> Option<String> {
    let code = raw.trim();
    if UI_APPEARANCE_CODES.contains(&code) {
        Some(code.to_string())
    } else {
        None
    }
}

fn read_ui_appearance_at(path: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(path).ok()?;
    normalize_ui_appearance(&raw)
}

fn read_ui_appearance(app: &tauri::AppHandle) -> Option<String> {
    let path = app.path().app_local_data_dir().ok()?.join(UI_APPEARANCE_FILE);
    read_ui_appearance_at(&path)
}

fn write_ui_appearance(path: &Path, appearance: &str) -> Result<(), CommandError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| {
            CommandError::unavailable("The appearance preference folder is unavailable.")
        })?;
    }
    let temporary = path.with_extension("txt.partial");
    std::fs::write(&temporary, appearance.as_bytes())
        .map_err(|_| CommandError::unavailable("The appearance could not be saved on this PC."))?;
    std::fs::rename(&temporary, path)
        .map_err(|_| CommandError::unavailable("The appearance could not be saved on this PC."))?;
    Ok(())
}

#[derive(serde::Serialize)]
struct AccessStatusResponse {
    #[serde(flatten)]
    status: AccessStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    appearance: Option<String>,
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
        appearance: read_ui_appearance(&app),
    })
}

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
async fn set_ui_appearance(
    appearance: String,
    scope: Scope,
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    validate_ui_appearance(&appearance)?;
    with_scoped_workspace(state, scope, |_w| Ok(())).await?;
    let path = ui_appearance_path(&app)?;
    write_ui_appearance(&path, &appearance)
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
async fn quote_local_invoice(
    request: sornio_local_store::billing::PostInvoice,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::billing::InvoiceTotals, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.quote_invoice(&request)).await
}
#[tauri::command]
async fn prepare_local_checkout(
    request: sornio_local_store::billing::PostInvoice,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.prepare_reviewed_checkout(request)).await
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
async fn kitchen_view(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::kitchen::Document, CommandError> {
    with_scoped_workspace(state, scope, |w| w.kitchen_view()).await
}
#[tauri::command]
async fn kitchen_action(
    scope: Scope,
    a: sornio_local_store::kitchen::Action,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::kitchen::Document, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.kitchen_action(a)).await
}
#[tauri::command]
async fn restaurant_workspace(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::kitchen::Document, CommandError> {
    with_scoped_workspace(state, scope, |w| w.restaurant_workspace()).await
}
#[tauri::command]
async fn restaurant_status(
    scope: Scope,
    order: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<sornio_local_store::restaurant_recovery::Status>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.restaurant_status(order)).await
}
#[tauri::command]
async fn edit_restaurant(
    scope: Scope,
    order: String,
    expected: i64,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::restaurant_recovery::Status, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.edit_restaurant(order, expected)).await
}
#[tauri::command]
async fn amend_restaurant(
    scope: Scope,
    r: sornio_local_store::restaurant_recovery::Amendment,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::restaurant_recovery::Status, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.amend_restaurant(r)).await
}
#[tauri::command]
async fn takeover_restaurant(
    scope: Scope,
    order: String,
    expected: i64,
    target: String,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::restaurant_recovery::Status, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.takeover_restaurant(order, expected, target)
    })
    .await
}
#[tauri::command]
async fn restaurant_menu(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<sornio_local_store::restaurant_checkout::Menu>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.restaurant_menu()).await
}
#[tauri::command]
async fn save_restaurant_menu(
    scope: Scope,
    m: sornio_local_store::restaurant_checkout::Menu,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_restaurant_menu(m)).await
}
#[tauri::command]
async fn prepare_restaurant(
    scope: Scope,
    r: sornio_local_store::restaurant_checkout::Prepare,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::payments::Request, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.prepare_restaurant(r)).await
}
#[tauri::command]
async fn post_restaurant(
    scope: Scope,
    order: String,
    attempt: String,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::payments::Receipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_restaurant(order, attempt)).await
}
#[tauri::command]
async fn read_restaurant(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::restaurant::View, CommandError> {
    with_scoped_workspace(state, scope, |w| w.restaurant_view()).await
}
#[tauri::command]
async fn change_restaurant(
    scope: Scope,
    r: sornio_local_store::restaurant::Request,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.restaurant_action(r)).await
}
#[tauri::command]
async fn list_local_held_bills(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<sornio_local_store::held_bills::Bill>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.list_held_bills()).await
}
#[tauri::command]
async fn mutate_local_held_bill(
    scope: Scope,
    r: sornio_local_store::held_bills::Mutation,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::held_bills::Resumed, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.mutate_held_bill(r)).await
}
#[tauri::command]
async fn prepare_local_held_checkout(
    scope: Scope,
    r: sornio_local_store::held_bills::Prepare,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.prepare_reviewed_held_checkout(r)).await
}

#[tauri::command]
async fn prepare_local_retail(
    scope: Scope,
    r: retail::Request,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.prepare_reviewed_retail(r)).await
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
async fn read_local_customer(
    scope: Scope,
    customer_id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<crate_types::Customer, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.read_customer(&customer_id)).await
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

#[tauri::command]
async fn save_local_supplier(
    scope: Scope,
    r: purchase_types::SaveSupplier,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::Supplier, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_supplier(r)).await
}

#[tauri::command]
async fn find_local_suppliers(
    scope: Scope,
    search: String,
    include_archived: bool,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<purchase_types::Supplier>, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.find_suppliers(&search, include_archived)
    })
    .await
}

#[tauri::command]
async fn suspect_local_supplier_duplicates(
    scope: Scope,
    name: String,
    phone: Option<String>,
    gstin: Option<String>,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<purchase_types::Supplier>, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.supplier_duplicates(&name, phone.as_deref(), gstin.as_deref())
    })
    .await
}

#[tauri::command]
async fn read_supplier_statement(
    scope: Scope,
    supplier_id: String,
    after: i64,
    through: Option<i64>,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::SupplierStatement, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.supplier_statement(&supplier_id, after, through)
    })
    .await
}

#[tauri::command]
async fn list_purchase_returns(
    scope: Scope,
    supplier_id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<purchase_types::PurchaseReturn>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.list_purchase_returns(&supplier_id)).await
}

#[tauri::command]
async fn create_purchase_order(
    scope: Scope,
    r: purchase_types::CreatePurchaseOrder,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseOrder, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.create_purchase_order(r)).await
}

#[tauri::command]
async fn update_purchase_order(
    scope: Scope,
    r: purchase_types::UpdatePurchaseOrder,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseOrder, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.update_purchase_order(r)).await
}

#[tauri::command]
async fn get_purchase_order(
    scope: Scope,
    id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseOrder, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.get_purchase_order(&id)).await
}

#[tauri::command]
async fn find_purchase_orders(
    scope: Scope,
    search: String,
    status: String,
    supplier_id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<purchase_types::PurchaseOrderSummary>, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.find_purchase_orders(&search, &status, &supplier_id)
    })
    .await
}

#[tauri::command]
async fn submit_purchase_order(
    scope: Scope,
    r: purchase_types::TransitionPurchaseOrder,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseOrder, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.submit_purchase_order(r)).await
}

#[tauri::command]
async fn decide_purchase_order(
    scope: Scope,
    r: purchase_types::DecidePurchaseOrder,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseOrder, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.decide_purchase_order(r)).await
}

#[tauri::command]
async fn cancel_purchase_order(
    scope: Scope,
    r: purchase_types::TransitionPurchaseOrder,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseOrder, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.cancel_purchase_order(r)).await
}

#[tauri::command]
async fn close_purchase_order(
    scope: Scope,
    r: purchase_types::TransitionPurchaseOrder,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseOrder, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.close_purchase_order(r)).await
}

#[tauri::command]
async fn post_goods_receipt(
    scope: Scope,
    r: purchase_types::PostGoodsReceipt,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::GoodsReceipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_goods_receipt(r)).await
}

#[tauri::command]
async fn list_goods_receipts(
    scope: Scope,
    order_id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<purchase_types::GoodsReceipt>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.list_goods_receipts(&order_id)).await
}

#[tauri::command]
async fn post_supplier_invoice(
    scope: Scope,
    r: purchase_types::PostSupplierInvoice,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::SupplierInvoice, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_supplier_invoice(r)).await
}

#[tauri::command]
async fn post_supplier_payment(
    scope: Scope,
    r: purchase_types::PostSupplierPayment,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::SupplierPayment, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_supplier_payment(r)).await
}

#[tauri::command]
async fn post_supplier_opening(
    scope: Scope,
    r: purchase_types::PostSupplierOpening,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::SupplierReceipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_supplier_opening(r)).await
}

#[tauri::command]
async fn reverse_supplier_entry(
    scope: Scope,
    r: purchase_types::ReverseSupplierEntry,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::SupplierReceipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.reverse_supplier_entry(r)).await
}

#[tauri::command]
async fn post_purchase_return(
    scope: Scope,
    r: purchase_types::PostPurchaseReturn,
    state: tauri::State<'_, LocalState>,
) -> Result<purchase_types::PurchaseReturn, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_purchase_return(r)).await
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
        #[cfg(any(windows, target_os = "macos"))]
        let path = rfd::FileDialog::new()
            .add_filter("Sornio encrypted backup", &["sorniobackup"])
            .set_title("Choose encrypted Sornio backup")
            .pick_file();
        #[cfg(not(any(windows, target_os = "macos")))]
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
        #[cfg(any(windows, target_os = "macos"))]
        let path = {
            let mut dialog = rfd::FileDialog::new()
                .add_filter("Sornio encrypted backup", &["sorniobackup"])
                .set_file_name("sornio-business.sorniobackup")
                .set_title("Export encrypted Sornio backup");
            if let Ok(cfg) = w.read_backup_config() {
                let dir = std::path::Path::new(&cfg.destination_dir);
                if !cfg.destination_dir.is_empty() && dir.is_dir() {
                    dialog = dialog.set_directory(dir);
                }
            }
            dialog.save_file()
        };
        #[cfg(not(any(windows, target_os = "macos")))]
        let path: Option<PathBuf> = None;
        path.map(|p| w.export_backup(&p, &current, &secret))
            .transpose()
    })
    .await
}

#[tauri::command]
async fn choose_backup_destination(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<BackupConfig>, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        let current = w.read_backup_config()?;
        #[cfg(any(windows, target_os = "macos"))]
        let folder = {
            let mut dialog =
                rfd::FileDialog::new().set_title("Choose encrypted backup destination folder");
            let existing = std::path::Path::new(&current.destination_dir);
            if !current.destination_dir.is_empty() && existing.is_dir() {
                dialog = dialog.set_directory(existing);
            }
            dialog.pick_folder()
        };
        #[cfg(not(any(windows, target_os = "macos")))]
        let folder: Option<PathBuf> = None;
        folder
            .map(|dir| {
                w.save_backup_config(SaveBackupConfig {
                    expected_revision: current.revision,
                    destination_dir: dir.to_string_lossy().into_owned(),
                    reminder_frequency: current.reminder_frequency.clone(),
                })
            })
            .transpose()
    })
    .await
}

#[tauri::command]
async fn read_backup_config(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<BackupConfig, CommandError> {
    with_scoped_workspace(state, scope, |w| w.read_backup_config()).await
}

#[tauri::command]
async fn save_backup_config(
    scope: Scope,
    r: SaveBackupConfig,
    state: tauri::State<'_, LocalState>,
) -> Result<BackupConfig, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_backup_config(r)).await
}

#[tauri::command]
async fn read_shop_profile(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<ShopProfile, CommandError> {
    with_scoped_workspace(state, scope, |w| w.read_shop_profile()).await
}

#[tauri::command]
async fn save_shop_profile(
    scope: Scope,
    r: SaveShopProfile,
    state: tauri::State<'_, LocalState>,
) -> Result<ShopProfile, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_shop_profile(r)).await
}

#[tauri::command]
async fn list_local_product_details(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<ProductDetails>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.list_product_details()).await
}

#[tauri::command]
async fn save_local_product_details(
    scope: Scope,
    r: SaveProductDetails,
    state: tauri::State<'_, LocalState>,
) -> Result<ProductDetails, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_product_details(r)).await
}

#[tauri::command]
async fn import_local_products(
    scope: Scope,
    r: ImportCatalogRequest,
    state: tauri::State<'_, LocalState>,
) -> Result<ImportCatalogReceipt, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.import_products(r)).await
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
#[tauri::command]
async fn restaurant_live(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<serde_json::Value, CommandError> {
    with_workspace(state, move |w| {
        w.verify_live_scope(&scope)?;
        w.restaurant_live()
    })
    .await
}
#[tauri::command]
async fn hub_live(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
    runtime: tauri::State<'_, hub_server::State>,
) -> Result<serde_json::Value, CommandError> {
    let (address, discovery) = {
        let r = runtime
            .lock()
            .map_err(|_| CommandError::unavailable("Hub state unavailable."))?;
        let address = if r
            .stop
            .as_ref()
            .is_some_and(|s| !s.load(std::sync::atomic::Ordering::SeqCst))
        {
            r.address.clone()
        } else {
            None
        };
        let discovery=r.advertisement.as_ref().map(|a|a.status()).unwrap_or_else(||serde_json::json!({"state":if r.discovery_error.is_some(){"unavailable"}else{"off"},"message":r.discovery_error}));
        (address, discovery)
    };
    with_workspace(state, move |w| {
        w.verify_live_scope(&scope)?;
        let mut view = w.hub_live()?;
        view["address"] = serde_json::json!(address);
        view["discovery"] = discovery;
        Ok(view)
    })
    .await
}
#[tauri::command]
async fn hub_admin(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
    runtime: tauri::State<'_, hub_server::State>,
) -> Result<serde_json::Value, CommandError> {
    let (address, discovery) = {
        let r = runtime
            .lock()
            .map_err(|_| CommandError::unavailable("Hub state unavailable."))?;
        let address = if r
            .stop
            .as_ref()
            .is_some_and(|s| !s.load(std::sync::atomic::Ordering::SeqCst))
        {
            r.address.clone()
        } else {
            None
        };
        let discovery=r.advertisement.as_ref().map(|a|a.status()).unwrap_or_else(||serde_json::json!({"state":if r.discovery_error.is_some(){"unavailable"}else{"off"},"message":r.discovery_error}));
        (address, discovery)
    };
    with_scoped_workspace(state, scope, move |w| {
        let mut v = w.hub_admin()?;
        let (cert, key) = w.hub_tls()?;
        let key = Zeroizing::new(key);
        v["tls"] = hub_server::tls_status(&cert, &key);
        v["discovery"] = discovery;
        v["address"] = serde_json::json!(address);
        Ok(v)
    })
    .await
}
#[tauri::command]
async fn hub_device(
    id: String,
    revision: i64,
    actor: Option<String>,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.hub_device(&id, revision, actor.as_deref())
    })
    .await
}
#[tauri::command]
async fn hub_batches(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<serde_json::Value, CommandError> {
    with_scoped_workspace(state, scope, |w| w.hub_batches()).await
}
#[tauri::command]
async fn hub_dispatch(
    id: String,
    revision: i64,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<(), CommandError> {
    with_scoped_workspace(state, scope, move |w| w.hub_dispatch(&id, revision)).await
}
#[tauri::command]
async fn hub_control(
    enabled: bool,
    address: String,
    origin: Option<String>,
    scope: Scope,
    state: tauri::State<'_, LocalState>,
    runtime: tauri::State<'_, hub_server::State>,
) -> Result<(), CommandError> {
    let ws = Arc::clone(state.inner());
    let rt = Arc::clone(runtime.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut r = rt
            .lock()
            .map_err(|_| CommandError::unavailable("Hub state unavailable."))?;
        let mut guard = ws
            .lock()
            .map_err(|_| CommandError::unavailable("Workspace unavailable."))?;
        let w = guard
            .as_mut()
            .map_err(|_| CommandError::unavailable("Unlock the workspace."))?;
        w.verify_scope(&scope)?;
        w.require(sornio_local_store::identity::Permission::Settings)?;
        r.halt();
        w.hub_configure(false, None)?;
        if enabled {
            let (cert, key) = w.hub_tls()?;
            let key = Zeroizing::new(key);
            let tls = hub_server::config(&cert, &key).map_err(|e| CommandError::unavailable(&e))?;
            let identity = w.hub_admin()?["identity"].clone();
            let fingerprint = hub_server::tls_status(&cert, &key)["certificateSha256"]
                .as_str()
                .unwrap_or("")
                .to_string();
            let advertise = origin
                .filter(|s| !s.trim().is_empty())
                .map(|o| (o, identity, fingerprint));
            let next = hub_server::start(&address, tls, ws.clone(), advertise)
                .map_err(|e| CommandError::unavailable(&e))?;
            w.hub_configure(true, None)?;
            *r = next;
        }
        Ok(())
    })
    .await
    .map_err(|_| CommandError::unavailable("Hub change interrupted."))?
}
#[tauri::command]
async fn hub_import_tls(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
    runtime: tauri::State<'_, hub_server::State>,
) -> Result<(), CommandError> {
    let result = with_scoped_workspace(state, scope, |w| {
        w.require(sornio_local_store::identity::Permission::Settings)?;
        #[cfg(any(windows, target_os = "macos"))]
        {
            let cert = rfd::FileDialog::new()
                .set_title("Select trusted HTTPS certificate chain PEM")
                .pick_file()
                .ok_or(StoreError::InvalidDraft)?;
            let key = rfd::FileDialog::new()
                .set_title("Select matching private key PEM (kept in encrypted local database)")
                .pick_file()
                .ok_or(StoreError::InvalidDraft)?;
            if std::fs::metadata(&cert)
                .map_err(|_| StoreError::AccessUnavailable)?
                .len()
                > 65536
                || std::fs::metadata(&key)
                    .map_err(|_| StoreError::AccessUnavailable)?
                    .len()
                    > 16384
            {
                return Err(StoreError::InvalidDraft);
            }
            let cert = std::fs::read_to_string(cert).map_err(|_| StoreError::AccessUnavailable)?;
            let key = std::fs::read_to_string(key).map_err(|_| StoreError::AccessUnavailable)?;
            hub_server::config(&cert, &key).map_err(|_| StoreError::InvalidIdentity)?;
            w.hub_configure(false, Some((cert, key)))
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            Err(StoreError::AccessUnavailable)
        }
    })
    .await;
    if result.is_ok() {
        runtime
            .lock()
            .map_err(|_| CommandError::unavailable("Hub state unavailable."))?
            .halt();
    }
    result
}
#[tauri::command]
async fn read_workstation_settings(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<WorkstationSettings, CommandError> {
    with_scoped_workspace(state, scope, |w| w.read_workstation_settings()).await
}

#[tauri::command]
async fn save_workstation_settings(
    scope: Scope,
    r: SaveWorkstationSettings,
    state: tauri::State<'_, LocalState>,
) -> Result<WorkstationSettings, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_workstation_settings(r)).await
}

#[tauri::command]
async fn list_local_printers(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<LocalPrinterInfo>, CommandError> {
    with_scoped_workspace(state, scope, |w| {
        w.require(sornio_local_store::identity::Permission::View)?;
        Ok(())
    })
    .await?;
    tauri::async_runtime::spawn_blocking(detect_local_printers)
        .await
        .map_err(|_| CommandError::unavailable("Local printer discovery stopped. Retry shortly."))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedFinanceExport {
    file_name: String,
    path: String,
    row_count: i64,
    csv: String,
}

// R08 financial management. Scope is checked before anything else and the
// permission is decided in `Workspace`, never by the renderer. Reports are
// derived from the native journals at read time; nothing here holds a balance.
#[tauri::command]
async fn read_finance_overview(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceOverview, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.finance_overview(&from, &to)).await
}

#[tauri::command]
async fn read_finance_profit(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceProfitReport, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.finance_profit(&from, &to)).await
}

#[tauri::command]
async fn read_finance_series(
    scope: Scope,
    from: String,
    to: String,
    grain: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<FinancePeriodSummary>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.finance_series(&from, &to, &grain)).await
}

#[tauri::command]
async fn read_finance_expense_breakdown(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceExpenseBreakdown, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.finance_expense_breakdown(&from, &to)
    })
    .await
}

#[tauri::command]
async fn read_finance_cashbook(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceCashbook, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.finance_cashbook(&from, &to)).await
}

#[tauri::command]
async fn read_finance_inventory_valuation(
    scope: Scope,
    through: String,
    state: tauri::State<'_, LocalState>,
) -> Result<InventoryValuation, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.finance_inventory_valuation(&through)
    })
    .await
}

#[tauri::command]
async fn read_finance_inventory_history(
    scope: Scope,
    product_id: String,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<FinanceCostEvent>, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.finance_inventory_history(&product_id, &from, &to)
    })
    .await
}

#[tauri::command]
async fn read_finance_supplier_payables(
    scope: Scope,
    through: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<FinancePartyBalance>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.finance_supplier_payables(&through)).await
}

#[tauri::command]
async fn read_finance_customer_credit(
    scope: Scope,
    through: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<FinancePartyBalance>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.finance_customer_credit(&through)).await
}

#[tauri::command]
async fn read_finance_reconciliation(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceReconciliation, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.finance_reconciliation(&from, &to)).await
}

#[tauri::command]
async fn read_finance_expense_approvers(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<ExpenseApprover>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.finance_expense_approvers()).await
}

#[tauri::command]
async fn read_discount_approvers(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<ExpenseApprover>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.discount_approvers()).await
}

#[tauri::command]
async fn list_finance_expenses(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<FinanceExpense>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.list_expenses(&from, &to)).await
}

#[tauri::command]
async fn list_finance_cash_movements(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<FinanceCashMovement>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.list_cash_movements(&from, &to)).await
}

#[tauri::command]
async fn post_finance_expense(
    scope: Scope,
    r: PostExpense,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceExpense, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_expense(r)).await
}

#[tauri::command]
async fn reverse_finance_expense(
    scope: Scope,
    r: ReverseExpense,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceExpenseReversal, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.reverse_expense(r)).await
}

#[tauri::command]
async fn post_finance_cash_movement(
    scope: Scope,
    r: PostCashMovement,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceCashMovement, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_cash_movement(r)).await
}

#[tauri::command]
async fn post_finance_opening_cost(
    scope: Scope,
    r: PostOpeningCost,
    state: tauri::State<'_, LocalState>,
) -> Result<FinanceOpeningCost, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_opening_cost(r)).await
}

#[tauri::command]
async fn read_gst_config(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<GstConfig, CommandError> {
    with_scoped_workspace(state, scope, |w| w.read_gst_config()).await
}

#[tauri::command]
async fn save_gst_config(
    scope: Scope,
    r: SaveGstConfig,
    state: tauri::State<'_, LocalState>,
) -> Result<GstConfig, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_gst_config(r)).await
}

#[tauri::command]
async fn save_product_tax(
    scope: Scope,
    r: SaveProductTax,
    state: tauri::State<'_, LocalState>,
) -> Result<ProductTax, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.save_product_tax(r)).await
}

#[tauri::command]
async fn list_product_tax(
    scope: Scope,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<ProductTax>, CommandError> {
    with_scoped_workspace(state, scope, |w| w.list_product_tax()).await
}

#[tauri::command]
async fn read_gst_document(
    scope: Scope,
    document_id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Option<GstDocument>, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.read_gst_document(&document_id)).await
}

#[tauri::command]
async fn list_supplier_invoice_tax(
    scope: Scope,
    supplier_id: String,
    state: tauri::State<'_, LocalState>,
) -> Result<Vec<purchase_types::SupplierInvoiceTaxStatus>, CommandError> {
    with_scoped_workspace(state, scope, move |w| {
        w.list_supplier_invoice_tax(&supplier_id)
    })
    .await
}

#[tauri::command]
async fn record_supplier_tax(
    scope: Scope,
    r: SupplierTaxInput,
    state: tauri::State<'_, LocalState>,
) -> Result<GstDocument, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.record_supplier_tax(r)).await
}

#[tauri::command]
async fn check_gstin(
    scope: Scope,
    gstin: String,
    state: tauri::State<'_, LocalState>,
) -> Result<GstinCheck, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.check_gstin(&gstin)).await
}

#[tauri::command]
async fn read_gst_report(
    scope: Scope,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<GstReport, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.gst_report(&from, &to)).await
}

#[tauri::command]
async fn post_gst_sale(
    scope: Scope,
    r: GstSaleRequest,
    state: tauri::State<'_, LocalState>,
) -> Result<sornio_local_store::billing::Invoice, CommandError> {
    with_scoped_workspace(state, scope, move |w| w.post_local_sale(r)).await
}

/// Save one finance report as CSV inside the app's own data directory. The
/// renderer never names a path; the file name comes from the native export.
#[tauri::command]
async fn export_finance_report(
    app: tauri::AppHandle,
    scope: Scope,
    report: String,
    from: String,
    to: String,
    state: tauri::State<'_, LocalState>,
) -> Result<SavedFinanceExport, CommandError> {
    let directory = app
        .path()
        .app_local_data_dir()
        .map_err(|_| CommandError::unavailable("Could not locate the finance export folder."))?
        .join("finance-exports")
        .join(&scope.business_id);
    // Scope is validated before file IO. No caller path or arbitrary file access.
    with_scoped_workspace(state, scope, move |w| {
        use std::io::Write;
        let export: FinanceExport = w.finance_export(&report, &from, &to)?;
        std::fs::create_dir_all(&directory).map_err(|_| StoreError::AccessUnavailable)?;
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| StoreError::AccessUnavailable)?
            .as_nanos();
        let name = format!("{}-{nonce}.csv", export.file_name.trim_end_matches(".csv"));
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
        Ok(SavedFinanceExport {
            file_name: name,
            path: path.to_string_lossy().into_owned(),
            row_count: export.row_count,
            csv: export.csv,
        })
    })
    .await
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let mut instance_lock = None;
            let workspace = app
                .path()
                .app_local_data_dir()
                .map_err(|_| "The device data directory is unavailable.".to_string())
                .and_then(|path| initialize_desktop(&path))
                .map(|(store, lock)| {
                    instance_lock = Some(lock);
                    Workspace::new(store)
                });
            app.manage(ManagedInstanceLock(instance_lock));
            app.manage(Arc::new(Mutex::new(workspace)));
            app.manage(Arc::new(Mutex::new(hub_server::Runtime::default())));
            app.manage(Arc::new(Mutex::new(RecoverySelection::default())));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_shop_profile,
            save_shop_profile,
            list_local_product_details,
            save_local_product_details,
            import_local_products,
            read_backup_config,
            save_backup_config,
            choose_backup_destination,
            read_workstation_settings,
            save_workstation_settings,
            list_local_printers,
            restaurant_live,
            hub_live,
            hub_admin,
            hub_control,
            hub_import_tls,
            hub_device,
            hub_batches,
            hub_dispatch,
            read_last_restore,
            choose_local_backup,
            export_local_backup,
            preview_local_backup,
            restore_local_backup,
            change_local_password,
            reset_local_staff_password,
            kitchen_view,
            kitchen_action,
            restaurant_workspace,
            restaurant_status,
            edit_restaurant,
            amend_restaurant,
            takeover_restaurant,
            restaurant_menu,
            save_restaurant_menu,
            prepare_restaurant,
            post_restaurant,
            read_restaurant,
            change_restaurant,
            list_local_held_bills,
            mutate_local_held_bill,
            prepare_local_held_checkout,
            prepare_local_retail,
            post_local_retail,
            clear_local_retail,
            read_local_retail,
            quote_local_return,
            take_over_local_payment,
            export_local_settlements,
            save_local_customer,
            find_local_customers,
            read_local_customer,
            prepare_local_credit,
            post_local_credit,
            pending_local_credit,
            clear_local_credit,
            link_local_credit,
            read_customer_statement,
            render_customer_statement,
            workspace_access_status,
            set_ui_language,
            set_ui_appearance,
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
            quote_local_invoice,
            prepare_local_checkout,
            clear_local_checkout,
            post_local_invoice,
            read_local_invoice,
            list_local_invoices,
            read_billing_outbox,
            save_local_supplier,
            find_local_suppliers,
            suspect_local_supplier_duplicates,
            read_supplier_statement,
            list_purchase_returns,
            create_purchase_order,
            update_purchase_order,
            get_purchase_order,
            find_purchase_orders,
            submit_purchase_order,
            decide_purchase_order,
            cancel_purchase_order,
            close_purchase_order,
            post_goods_receipt,
            list_goods_receipts,
            post_supplier_invoice,
            post_supplier_payment,
            post_supplier_opening,
            reverse_supplier_entry,
            post_purchase_return,
            read_finance_overview,
            read_finance_profit,
            read_finance_series,
            read_finance_expense_breakdown,
            read_finance_cashbook,
            read_finance_inventory_valuation,
            read_finance_inventory_history,
            read_finance_supplier_payables,
            read_finance_customer_credit,
            read_finance_reconciliation,
            read_finance_expense_approvers,
            read_discount_approvers,
            list_finance_expenses,
            list_finance_cash_movements,
            post_finance_expense,
            reverse_finance_expense,
            post_finance_cash_movement,
            post_finance_opening_cost,
            export_finance_report,
            read_gst_config,
            save_gst_config,
            save_product_tax,
            list_product_tax,
            read_gst_document,
            list_supplier_invoice_tax,
            record_supplier_tax,
            check_gstin,
            read_gst_report,
            post_gst_sale
        ])
        .run(tauri::generate_context!())
        .expect("Sornio could not start");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const TEST_KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const TEST_PASSWORD: &str = "Offline owner password!";

    struct TestDir(PathBuf);
    impl TestDir {
        fn new() -> Self {
            static COUNTER: AtomicUsize = AtomicUsize::new(0);
            let dir = std::env::temp_dir().join(format!(
                "sornio-ui-lang-{}-{}",
                std::process::id(),
                COUNTER.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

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
            appearance: None,
        }
    }

    #[test]
    fn every_supported_language_code_is_accepted_and_round_trips() {
        let dir = TestDir::new();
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
        assert!(validate_ui_language("as ").is_err());
        assert!(validate_ui_language(" en").is_err());
        assert_eq!(normalize_ui_language("  as  ").as_deref(), Some("as"));
        assert_eq!(normalize_ui_language("  xx  "), None);
    }

    #[test]
    fn missing_preference_defaults_to_none() {
        let dir = TestDir::new();
        let path = dir.path().join("does-not-exist.txt");
        assert!(!path.exists());
        assert_eq!(read_ui_language_at(&path), None);
    }

    #[test]
    fn corrupted_preference_recovers_to_default() {
        let dir = TestDir::new();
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
        let dir = TestDir::new();
        let path = dir.path().join(UI_LANGUAGE_FILE);
        let partial = path.with_extension("txt.partial");
        write_ui_language(&path, "as").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "as");
        assert!(!partial.exists());
        write_ui_language(&path, "en").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "en");
        assert!(!partial.exists());
        std::fs::write(&partial, "stale").unwrap();
        write_ui_language(&path, "as").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "as");
        assert!(!partial.exists());
    }

    #[test]
    fn preference_survives_restart_and_repeated_switching() {
        let dir = TestDir::new();
        let path = dir.path().join(UI_LANGUAGE_FILE);
        assert_eq!(read_ui_language_at(&path), None);
        write_ui_language(&path, "as").unwrap();
        assert_eq!(read_ui_language_at(&path).as_deref(), Some("as"));
        for code in ["en", "as", "en", "as", "pa", "as"] {
            write_ui_language(&path, code).unwrap();
            assert_eq!(read_ui_language_at(&path).as_deref(), Some(code));
        }
    }

    #[test]
    fn language_command_requires_unlocked_matching_scope_and_validates_first() {
        let dir = TestDir::new();
        let pref = dir.path().join(UI_LANGUAGE_FILE);
        let db = dir.path().join("workspace.db");
        let mut w = Workspace::new(Store::open(&db, TEST_KEY).unwrap());
        w.provision_owner(owner_setup(), TEST_PASSWORD).unwrap();
        let scope = w.local_session().unwrap().scope;

        assert_eq!(
            validate_ui_language("xx").unwrap_err().code,
            "invalid_language"
        );
        assert!(!pref.exists());

        assert!(w.run_scoped(&scope, |_w| Ok(())).is_ok());
        write_ui_language(&pref, "as").unwrap();
        assert_eq!(read_ui_language_at(&pref).as_deref(), Some("as"));

        let wrong = Scope {
            business_id: "other-business".into(),
            workspace_id: "other-workspace".into(),
        };
        assert!(w.run_scoped(&wrong, |_w| Ok(())).is_err());
        assert_eq!(read_ui_language_at(&pref).as_deref(), Some("as"));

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
        let themed = AccessStatusResponse {
            status: AccessStatus {
                configured: true,
                unlocked: true,
            },
            language: Some("en".into()),
            appearance: Some("dark".into()),
        };
        assert_eq!(
            serde_json::to_value(&themed).unwrap(),
            serde_json::json!({"configured": true, "unlocked": true, "language": "en", "appearance": "dark"})
        );
    }

    #[test]
    fn appearance_codes_round_trip_and_unknown_is_rejected() {
        let dir = TestDir::new();
        let path = dir.path().join(UI_APPEARANCE_FILE);
        for code in UI_APPEARANCE_CODES {
            assert_eq!(normalize_ui_appearance(code).as_deref(), Some(*code));
            assert!(validate_ui_appearance(code).is_ok());
            write_ui_appearance(&path, code).unwrap();
            assert_eq!(read_ui_appearance_at(&path).as_deref(), Some(*code));
        }
        assert_eq!(UI_APPEARANCE_CODES, &["system", "light", "dark"]);
        for bad in ["xx", "", "DARK", "light-mode", "../evil", "dark\0"] {
            assert_eq!(
                validate_ui_appearance(bad).unwrap_err().code,
                "invalid_appearance",
                "accepted unsupported appearance {bad:?}"
            );
        }
        assert_eq!(normalize_ui_appearance("  light  ").as_deref(), Some("light"));
        assert_eq!(normalize_ui_appearance("  xx  "), None);
    }

    #[test]
    fn corrupted_appearance_recovers_to_default_and_persistence_is_atomic() {
        let dir = TestDir::new();
        let path = dir.path().join(UI_APPEARANCE_FILE);
        let partial = path.with_extension("txt.partial");
        for corrupt in ["not-a-mode", "", "  ", "dark\nlight"] {
            std::fs::write(&path, corrupt).unwrap();
            assert_eq!(read_ui_appearance_at(&path), None);
        }
        write_ui_appearance(&path, "dark").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "dark");
        assert!(!partial.exists());
        write_ui_appearance(&path, "system").unwrap();
        assert_eq!(read_ui_appearance_at(&path).as_deref(), Some("system"));
        assert!(!partial.exists());
    }

    #[test]
    fn language_preference_is_a_sidecar_outside_the_encrypted_database() {
        let dir = TestDir::new();
        let db = dir.path().join("workspace.db");
        let pref = dir.path().join(UI_LANGUAGE_FILE);
        {
            let mut w = Workspace::new(Store::open(&db, TEST_KEY).unwrap());
            w.provision_owner(owner_setup(), TEST_PASSWORD).unwrap();
            w.lock();
        }
        let before = std::fs::read(&db).unwrap();
        for code in ["as", "en", "as"] {
            write_ui_language(&pref, code).unwrap();
            assert_eq!(read_ui_language_at(&pref).as_deref(), Some(code));
        }
        assert_eq!(std::fs::read(&db).unwrap(), before);
        assert!(pref.exists() && pref != db);
    }
}
