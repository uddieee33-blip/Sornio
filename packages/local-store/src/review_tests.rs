//! Checkout financial review identity regressions.
//!
//! These tests exercise the authoritative quote/post path: the review digest
//! must bind prices, tax configuration, discounts and computed components, not
//! only the final payable amount. They also pin replay and authorization
//! boundaries so a quote can never become a permission credential.

use crate::access::Workspace;
use crate::billing::{BillLine, PostInvoice, Tender};
use crate::catalog::AddProduct;
use crate::gst::{DiscountInput, SaveGstConfig, SaveProductTax};
use crate::identity::{Role, StaffDetails};
use crate::payments::{Action, PaymentPart, Request as RetailRequest};
use crate::retail_operations::SaveShopProfile;
use crate::{Store, StoreError};

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const LOGIN: &str = "Local review password!";
const PUNJAB_GSTIN: &str = "03AABCU9603R1ZX";

fn shop() -> SaveShopProfile {
    SaveShopProfile {
        expected_revision: 1,
        business_name: "Ludhiana Kirana".into(),
        retail_category: "kirana_grocery".into(),
        owner_phone: "9876543210".into(),
        owner_email: String::new(),
        address_line: "GT Road".into(),
        city: "Ludhiana".into(),
        state_name: "Punjab".into(),
        postal_code: "141001".into(),
        gst_registered: true,
        gstin: PUNJAB_GSTIN.into(),
        default_tax_bps: 0,
        onboarding_step: "shop_profile".into(),
        onboarding_completed: true,
    }
}

fn open() -> (tempfile::TempDir, Workspace) {
    let dir = tempfile::tempdir().unwrap();
    let mut workspace = Workspace::new(Store::open(&dir.path().join("shop.db"), KEY).unwrap());
    workspace.setup(LOGIN).unwrap();
    workspace.save_shop_profile(shop()).unwrap();
    for (id, name, sku, price) in [
        ("atta", "Atta 10kg", "ATTA10", 45_000),
        ("milk", "Toned milk", "MILK", 5_600),
    ] {
        workspace
            .add_product(AddProduct {
                operation_id: id.into(),
                name: name.into(),
                sku: sku.into(),
                unit: "pcs".into(),
                unit_price_paise: price,
                opening_stock_milli: 50_000,
                ..Default::default()
            })
            .unwrap();
        workspace.acknowledge_inventory(id).unwrap();
    }
    (dir, workspace)
}

fn enable_gst(workspace: &mut Workspace, mode: &str) {
    workspace
        .save_gst_config(SaveGstConfig {
            expected_revision: 1,
            enabled: true,
            pricing_mode: mode.into(),
            default_rate_bps: 0,
            default_cess_bps: 0,
            default_cess_fixed_paise: 0,
        })
        .unwrap();
}

fn set_tax(
    workspace: &mut Workspace,
    product_id: &str,
    expected_revision: i64,
    classification: &str,
    rate_bps: i64,
    cess_bps: i64,
    cess_fixed_paise: i64,
) {
    workspace
        .save_product_tax(SaveProductTax {
            product_id: product_id.into(),
            expected_revision,
            hsn_sac: "1101".into(),
            classification: classification.into(),
            rate_bps,
            cess_bps,
            cess_fixed_paise,
        })
        .unwrap();
}

fn line(product_id: &str, expected_revision: i64, quantity_milli: i64) -> BillLine {
    BillLine {
        product_id: product_id.into(),
        expected_revision,
        quantity_milli,
    }
}

fn request(id: &str, lines: Vec<BillLine>, tax_basis_points: i64) -> PostInvoice {
    PostInvoice {
        operation_id: id.into(),
        lines,
        tax_basis_points,
        tender: Tender::Cash,
        customer_id: None,
        expected_total_paise: None,
        discounts: Vec::new(),
        authorized_by: None,
        review_digest: None,
    }
}

fn quoted(workspace: &Workspace, request: &mut PostInvoice) -> crate::billing::InvoiceTotals {
    let quote = workspace.quote_invoice(request).unwrap();
    request.expected_total_paise = Some(quote.total_paise);
    request.review_digest = Some(quote.review_digest.clone());
    quote
}

fn discount(line_index: Option<i64>, amount_paise: i64, reason: &str) -> DiscountInput {
    DiscountInput {
        line_index,
        kind: if line_index.is_some() {
            "item_fixed".into()
        } else {
            "invoice_fixed".into()
        },
        basis_points: None,
        amount_paise: Some(amount_paise),
        reason: reason.into(),
    }
}

#[derive(Debug, PartialEq)]
struct FinancialSnapshot {
    invoices: i64,
    stock: Vec<(String, i64, i64)>,
    gst_documents: i64,
    gst_lines: i64,
    payments: i64,
    returns: i64,
    return_parts: i64,
    refunds: i64,
    journals: i64,
    ledger: i64,
}

fn snapshot(workspace: &Workspace) -> FinancialSnapshot {
    let db = &workspace.store_for_test().0;
    let count = |sql: &str| -> i64 { db.query_row(sql, [], |row| row.get(0)).unwrap() };
    let stock = db
        .prepare("SELECT id,stock_milli,revision FROM local_products ORDER BY id")
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    FinancialSnapshot {
        invoices: count("SELECT COUNT(*) FROM local_invoices"),
        stock,
        gst_documents: count("SELECT COUNT(*) FROM local_gst_documents"),
        gst_lines: count("SELECT COUNT(*) FROM local_gst_lines"),
        payments: count("SELECT COUNT(*) FROM local_retail_payments"),
        returns: count("SELECT COUNT(*) FROM local_retail_returns"),
        return_parts: count("SELECT COUNT(*) FROM local_retail_return_parts"),
        refunds: count("SELECT COUNT(*) FROM local_retail_refunds"),
        journals: count("SELECT COUNT(*) FROM local_retail_journal"),
        ledger: count("SELECT COUNT(*) FROM local_billing_ledger"),
    }
}

#[test]
fn ordinary_unchanged_sale_posts_the_reviewed_native_values() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    let mut request = request("review-a", vec![line("atta", 1, 1_000)], 0);
    let quote = quoted(&workspace, &mut request);
    let invoice = workspace.post_invoice(request).unwrap();
    assert_eq!(invoice.subtotal_paise, quote.subtotal_paise);
    assert_eq!(invoice.tax_paise, quote.tax_paise);
    assert_eq!(invoice.total_paise, quote.total_paise);
    let document = workspace.read_gst_document(&invoice.id).unwrap().unwrap();
    assert_eq!(document.gross_paise, quote.total_paise);
    assert_eq!(document.taxable_paise, 45_000);
    assert_eq!(document.cgst_paise, 1_125);
    assert_eq!(document.sgst_paise, 1_125);
}

#[test]
fn changed_price_is_refused_when_the_expected_total_is_updated() {
    let (_dir, mut workspace) = open();
    let mut request = request("review-b", vec![line("atta", 1, 1_000)], 500);
    let old = quoted(&workspace, &mut request);
    let db = &workspace.store_for_test().0;
    db.execute(
        "UPDATE local_products SET unit_price_paise=50000,revision=revision+1 WHERE id='atta'",
        [],
    )
    .unwrap();
    let mut probe = request.clone();
    probe.lines[0].expected_revision = 2;
    let new = workspace.quote_invoice(&probe).unwrap();
    assert_ne!(new.total_paise, old.total_paise);
    // The old expected-total check would accept this gross total.
    request.lines[0].expected_revision = 2;
    request.expected_total_paise = Some(new.total_paise);
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn same_gross_gst_rate_change_is_refused() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "inclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    let mut request = request("review-c", vec![line("atta", 1, 1_000)], 0);
    let old = quoted(&workspace, &mut request);
    set_tax(&mut workspace, "atta", 1, "taxable", 1_200, 0, 0);
    let probe = request.clone();
    let new = workspace.quote_invoice(&probe).unwrap();
    assert_eq!(
        new.total_paise, old.total_paise,
        "inclusive gross is unchanged"
    );
    assert_ne!(new.review_digest, old.review_digest);
    request.expected_total_paise = Some(new.total_paise);
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn same_gross_default_tax_configuration_change_is_refused() {
    let (_dir, mut workspace) = open();
    workspace
        .save_gst_config(SaveGstConfig {
            expected_revision: 1,
            enabled: true,
            pricing_mode: "inclusive".into(),
            default_rate_bps: 500,
            default_cess_bps: 0,
            default_cess_fixed_paise: 0,
        })
        .unwrap();
    let mut request = request("review-c2", vec![line("atta", 1, 1_000)], 0);
    let old = quoted(&workspace, &mut request);
    workspace
        .save_gst_config(SaveGstConfig {
            expected_revision: 2,
            enabled: true,
            pricing_mode: "inclusive".into(),
            default_rate_bps: 1_200,
            default_cess_bps: 0,
            default_cess_fixed_paise: 0,
        })
        .unwrap();
    let new = workspace.quote_invoice(&request).unwrap();
    assert_eq!(new.total_paise, old.total_paise);
    assert_ne!(new.review_digest, old.review_digest);
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn same_gross_classification_change_is_refused() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "inclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    let mut request = request("review-d", vec![line("atta", 1, 1_000)], 0);
    let old = quoted(&workspace, &mut request);
    set_tax(&mut workspace, "atta", 1, "exempt", 500, 0, 0);
    let new = workspace.quote_invoice(&request).unwrap();
    assert_eq!(new.total_paise, old.total_paise);
    assert_ne!(new.review_digest, old.review_digest);
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn same_gross_cess_change_is_refused() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "inclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    let mut request = request("review-e", vec![line("atta", 1, 1_000)], 0);
    let old = quoted(&workspace, &mut request);
    set_tax(&mut workspace, "atta", 1, "taxable", 500, 500, 0);
    let new = workspace.quote_invoice(&request).unwrap();
    assert_eq!(new.total_paise, old.total_paise);
    assert_ne!(new.review_digest, old.review_digest);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::StaleReview)
    ));
}

#[test]
fn same_gross_discount_reallocation_is_refused() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    set_tax(&mut workspace, "milk", 0, "taxable", 500, 0, 0);
    let mut request = request(
        "review-f",
        vec![line("atta", 1, 1_000), line("milk", 1, 1_000)],
        0,
    );
    request.discounts = vec![discount(Some(0), 1_000, "line one")];
    let old = quoted(&workspace, &mut request);
    let mut other = request.clone();
    other.discounts = vec![discount(Some(1), 1_000, "line two")];
    let new = workspace.quote_invoice(&other).unwrap();
    assert_eq!(new.total_paise, old.total_paise);
    assert_ne!(new.review_digest, old.review_digest);
    request.discounts = other.discounts;
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn changed_line_order_is_refused() {
    let (_dir, mut workspace) = open();
    let mut request = request(
        "review-g",
        vec![line("atta", 1, 1_000), line("milk", 1, 1_000)],
        0,
    );
    quoted(&workspace, &mut request);
    request.lines.swap(0, 1);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::StaleReview)
    ));
}

#[test]
fn reviewed_split_tender_posts_once_and_changed_staging_is_refused() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    let mut request = request("review-h", vec![line("atta", 1, 1_000)], 0);
    request.tender = Tender::Retail;
    let quote = quoted(&workspace, &mut request);
    let cash = quote.total_paise / 2;
    let parts = vec![
        PaymentPart {
            id: "review-h-cash".into(),
            method: "cash".into(),
            amount_paise: cash,
            reference: String::new(),
        },
        PaymentPart {
            id: "review-h-upi".into(),
            method: "upi".into(),
            amount_paise: quote.total_paise - cash,
            reference: String::new(),
        },
    ];
    let staged = RetailRequest {
        operation_id: request.operation_id.clone(),
        action: Action::Sale {
            invoice: request.clone(),
            payments: parts,
        },
    };
    workspace.prepare_reviewed_retail(staged.clone()).unwrap();
    let mut changed = staged.clone();
    if let Action::Sale { invoice, .. } = &mut changed.action {
        invoice.lines[0].quantity_milli = 2_000;
    }
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_retail(changed),
        Err(StoreError::CheckoutActive)
    ));
    assert_eq!(snapshot(&workspace), before);
    let receipt = workspace.post_retail(staged.clone()).unwrap();
    let invoice = receipt.data["invoice"].clone();
    assert_eq!(invoice["totalPaise"].as_i64(), Some(quote.total_paise));
    let after = snapshot(&workspace);
    assert_eq!(after.invoices, 1);
    assert_eq!(after.payments, 2);
    assert_eq!(workspace.post_retail(staged).unwrap(), receipt);
    assert_eq!(snapshot(&workspace), after);
}

#[test]
fn committed_replay_survives_price_and_tax_changes_without_new_effects() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    let mut request = request("review-i", vec![line("atta", 1, 1_000)], 0);
    quoted(&workspace, &mut request);
    let saved = workspace.post_invoice(request.clone()).unwrap();
    let db = &workspace.store_for_test().0;
    db.execute(
        "UPDATE local_products SET unit_price_paise=99999,revision=revision+1 WHERE id='atta'",
        [],
    )
    .unwrap();
    set_tax(&mut workspace, "atta", 1, "taxable", 1_800, 500, 0);
    let before = snapshot(&workspace);
    assert_eq!(workspace.post_invoice(request).unwrap(), saved);
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn changed_replay_conflicts_without_new_effects() {
    let (_dir, mut workspace) = open();
    let mut original = request("review-j", vec![line("atta", 1, 1_000)], 500);
    quoted(&workspace, &mut original);
    workspace.post_invoice(original.clone()).unwrap();
    let mut changed = original;
    changed.lines[0].quantity_milli = 2_000;
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_invoice(changed),
        Err(StoreError::OperationConflict)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn quote_identity_does_not_bypass_discount_authorization() {
    let (_dir, mut workspace) = open();
    workspace
        .create_staff(
            StaffDetails {
                username: "cashier".into(),
                display_name: "Cashier".into(),
                role: Role::Cashier,
            },
            LOGIN,
        )
        .unwrap();
    workspace.login("cashier", LOGIN).unwrap();
    let mut request = request("review-k", vec![line("atta", 1, 1_000)], 500);
    request.discounts = vec![discount(None, 1_000, "unauthorized")];
    let quote = workspace.quote_invoice(&request).unwrap();
    request.expected_total_paise = Some(quote.total_paise);
    request.review_digest = Some(quote.review_digest);
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_invoice(request),
        Err(StoreError::Forbidden)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn gst_disabled_scalar_and_discounted_checkout_remain_valid() {
    let (_dir, mut workspace) = open();
    let mut plain = request("review-l-plain", vec![line("atta", 1, 1_000)], 500);
    let plain_quote = quoted(&workspace, &mut plain);
    let plain_invoice = workspace.post_invoice(plain).unwrap();
    assert_eq!(plain_invoice.total_paise, plain_quote.total_paise);
    assert_eq!(plain_invoice.tax_paise, 2_250);

    let mut discounted = request("review-l-discount", vec![line("milk", 1, 1_000)], 500);
    discounted.discounts = vec![discount(None, 500, "loyalty")];
    let discounted_quote = quoted(&workspace, &mut discounted);
    let discounted_invoice = workspace.post_invoice(discounted).unwrap();
    assert_eq!(discounted_invoice.total_paise, discounted_quote.total_paise);
    assert_eq!(discounted_invoice.subtotal_paise, 5_100);
    assert_eq!(discounted_invoice.tax_paise, 255);
}

#[test]
fn restart_recovers_committed_sale_and_refuses_uncommitted_stale_review() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("shop.db");
    let mut workspace = Workspace::new(Store::open(&path, KEY).unwrap());
    workspace.setup(LOGIN).unwrap();
    workspace.save_shop_profile(shop()).unwrap();
    workspace
        .add_product(AddProduct {
            operation_id: "atta".into(),
            name: "Atta 10kg".into(),
            sku: "ATTA10".into(),
            unit: "pcs".into(),
            unit_price_paise: 45_000,
            opening_stock_milli: 50_000,
            ..Default::default()
        })
        .unwrap();
    workspace.acknowledge_inventory("atta").unwrap();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    let mut committed = request("review-m-committed", vec![line("atta", 1, 1_000)], 0);
    quoted(&workspace, &mut committed);
    let saved = workspace.post_invoice(committed.clone()).unwrap();
    drop(workspace);

    let mut reopened = Workspace::new(Store::open(&path, KEY).unwrap());
    reopened.unlock(LOGIN).unwrap();
    assert_eq!(reopened.post_invoice(committed).unwrap(), saved);
    let after_replay = snapshot(&reopened);

    let mut pending = request("review-m-pending", vec![line("atta", 2, 1_000)], 0);
    quoted(&reopened, &mut pending);
    reopened.prepare_reviewed_checkout(pending.clone()).unwrap();
    // Product revision remains valid; the authoritative tax configuration
    // changes underneath the reviewed quote, so the review identity must fail.
    set_tax(&mut reopened, "atta", 1, "taxable", 1_800, 0, 0);
    assert!(matches!(
        reopened.post_prepared_invoice(pending),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&reopened), after_replay);
}

#[test]
fn production_staging_refuses_missing_or_malformed_review_digests() {
    let (_dir, mut workspace) = open();
    let plain = request("review-n", vec![line("atta", 1, 1_000)], 500);
    assert!(matches!(
        workspace.prepare_reviewed_checkout(plain),
        Err(StoreError::StaleReview)
    ));
    assert!(workspace.cashier_state().unwrap().checkout.is_none());
    let mut malformed = request("review-n-malformed", vec![line("atta", 1, 1_000)], 500);
    malformed.review_digest = Some("not-a-review".into());
    assert!(matches!(
        workspace.prepare_reviewed_checkout(malformed),
        Err(StoreError::StaleReview)
    ));
}

#[test]
fn legacy_staging_and_posting_remain_available_without_review_identity() {
    let (_dir, mut workspace) = open();
    let legacy = request("review-o", vec![line("atta", 1, 1_000)], 500);
    workspace.prepare_checkout(legacy.clone()).unwrap();
    assert!(workspace.cashier_state().unwrap().checkout.is_some());
    let invoice = workspace.post_prepared_invoice(legacy).unwrap();
    assert_eq!(invoice.total_paise, 47_250);
}

fn reviewed_retail_sale(
    workspace: &mut Workspace,
    operation_id: &str,
    payments: Vec<crate::payments::PaymentPart>,
) -> String {
    let mut request = request(operation_id, vec![line("atta", 1, 1_000)], 500);
    request.tender = Tender::Retail;
    let quote = quoted(workspace, &mut request);
    let staged = crate::payments::Request {
        operation_id: operation_id.into(),
        action: crate::payments::Action::Sale {
            invoice: request,
            payments,
        },
    };
    workspace.prepare_reviewed_retail(staged.clone()).unwrap();
    let receipt = workspace.post_retail(staged).unwrap();
    assert_eq!(
        receipt.data["invoice"]["totalPaise"].as_i64(),
        Some(quote.total_paise)
    );
    // The UI acknowledges a saved operation before starting a return; do the
    // same so the one-pending-per-cashier checkpoint does not block it.
    workspace.clear_retail(operation_id, true).unwrap();
    operation_id.into()
}

fn return_action(
    operation_id: &str,
    invoice_id: &str,
    quote: &crate::payments::ReturnQuote,
    lines: Vec<crate::payments::ReturnLine>,
    refunds: Vec<crate::payments::RefundPart>,
) -> crate::payments::Request {
    crate::payments::Request {
        operation_id: operation_id.into(),
        action: crate::payments::Action::Return {
            invoice_id: invoice_id.into(),
            expected_revision: quote.revision,
            lines,
            refunds,
            reason: "Inspected counter return".into(),
            review_digest: Some(quote.review_digest.clone()),
        },
    }
}

#[test]
fn reviewed_return_posts_once_and_exact_replay_returns_the_original_receipt() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    reviewed_retail_sale(
        &mut workspace,
        "return-sale-a",
        vec![
            crate::payments::PaymentPart {
                id: "return-sale-a-cash".into(),
                method: "cash".into(),
                amount_paise: 20_000,
                reference: String::new(),
            },
            crate::payments::PaymentPart {
                id: "return-sale-a-upi".into(),
                method: "upi".into(),
                amount_paise: 27_250,
                reference: String::new(),
            },
        ],
    );
    let lines = vec![crate::payments::ReturnLine {
        line_index: 0,
        quantity_milli: 400,
        disposition: Default::default(),
    }];
    let quote = workspace
        .quote_retail_return("return-sale-a", &lines)
        .unwrap();
    let request = return_action(
        "return-a",
        "return-sale-a",
        &quote,
        lines,
        quote.suggested_refunds.clone(),
    );
    workspace.prepare_reviewed_retail(request.clone()).unwrap();
    let receipt = workspace.post_retail(request.clone()).unwrap();
    assert_eq!(receipt.data["invoiceId"], "return-sale-a");
    assert_eq!(
        receipt.data["subtotalPaise"].as_i64(),
        Some(quote.subtotal_paise)
    );
    assert_eq!(receipt.data["taxPaise"].as_i64(), Some(quote.tax_paise));
    assert_eq!(receipt.data["totalPaise"].as_i64(), Some(quote.total_paise));
    assert_eq!(
        receipt.data["cashOutPaise"].as_i64(),
        Some(quote.cash_out_paise)
    );
    let after = snapshot(&workspace);
    assert_eq!(after.returns, 1);
    assert_eq!(after.return_parts, 1);
    assert_eq!(workspace.post_retail(request).unwrap(), receipt);
    assert_eq!(snapshot(&workspace), after);
    let document = workspace
        .read_gst_document("return-a")
        .unwrap()
        .expect("authoritative GST reversal document");
    assert_eq!(document.kind, "sales_return");
    assert_eq!(document.gross_paise, 18_900);
}

fn business_day(workspace: &Workspace) -> String {
    workspace
        .store_for_test()
        .0
        .query_row("SELECT date('now','+330 minutes')", [], |row| row.get(0))
        .unwrap()
}

#[test]
fn reviewed_sale_and_authoritative_return_reconcile_in_native_finance_reports() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    reviewed_retail_sale(
        &mut workspace,
        "reconcile-sale",
        vec![
            crate::payments::PaymentPart {
                id: "reconcile-sale-cash".into(),
                method: "cash".into(),
                amount_paise: 20_000,
                reference: String::new(),
            },
            crate::payments::PaymentPart {
                id: "reconcile-sale-upi".into(),
                method: "upi".into(),
                amount_paise: 27_250,
                reference: String::new(),
            },
        ],
    );
    let lines = vec![crate::payments::ReturnLine {
        line_index: 0,
        quantity_milli: 400,
        disposition: Default::default(),
    }];
    let quote = workspace
        .quote_retail_return("reconcile-sale", &lines)
        .unwrap();
    let request = return_action(
        "reconcile-return",
        "reconcile-sale",
        &quote,
        lines,
        quote.suggested_refunds.clone(),
    );
    workspace.prepare_reviewed_retail(request.clone()).unwrap();
    workspace.post_retail(request).unwrap();

    let day = business_day(&workspace);
    let report = workspace.finance_reconciliation(&day, &day).unwrap();
    assert_eq!(report.unbalanced_operations, 0);
    assert_eq!(report.cash_difference_paise, "0");
    assert_eq!(report.cash_status, "reconciled");
    assert_eq!(report.inventory_difference_paise, "0");
    assert_eq!(report.inventory_status, "reconciled");
    assert_eq!(report.payables_difference_paise, "0");
    assert_eq!(report.payables_status, "reconciled");
    assert_eq!(report.gst_output_paise, "2250");
    assert_eq!(report.gst_returns_paise, "900");
    assert_eq!(report.gst_net_payable_paise, "1350");
}

#[test]
fn same_gross_refund_reallocation_is_refused_without_effects() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    reviewed_retail_sale(
        &mut workspace,
        "return-sale-b",
        vec![
            crate::payments::PaymentPart {
                id: "return-sale-b-cash".into(),
                method: "cash".into(),
                amount_paise: 20_000,
                reference: String::new(),
            },
            crate::payments::PaymentPart {
                id: "return-sale-b-upi".into(),
                method: "upi".into(),
                amount_paise: 27_250,
                reference: String::new(),
            },
        ],
    );
    let lines = vec![crate::payments::ReturnLine {
        line_index: 0,
        quantity_milli: 400,
        disposition: Default::default(),
    }];
    let quote = workspace
        .quote_retail_return("return-sale-b", &lines)
        .unwrap();
    let tampered = vec![
        crate::payments::RefundPart {
            payment_id: "return-sale-b-cash".into(),
            amount_paise: 9_000,
        },
        crate::payments::RefundPart {
            payment_id: "return-sale-b-upi".into(),
            amount_paise: 9_900,
        },
    ];
    let request = return_action("return-b", "return-sale-b", &quote, lines, tampered);
    workspace.prepare_reviewed_retail(request.clone()).unwrap();
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_retail(request),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn same_gross_return_disposition_change_is_refused() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    set_tax(&mut workspace, "atta", 0, "taxable", 500, 0, 0);
    reviewed_retail_sale(
        &mut workspace,
        "return-sale-c",
        vec![crate::payments::PaymentPart {
            id: "return-sale-c-cash".into(),
            method: "cash".into(),
            amount_paise: 47_250,
            reference: String::new(),
        }],
    );
    let lines = vec![crate::payments::ReturnLine {
        line_index: 0,
        quantity_milli: 400,
        disposition: Default::default(),
    }];
    let quote = workspace
        .quote_retail_return("return-sale-c", &lines)
        .unwrap();
    let mut changed = lines;
    changed[0].disposition = crate::payments::ReturnDisposition::Damaged;
    let request = return_action(
        "return-c",
        "return-sale-c",
        &quote,
        changed,
        quote.suggested_refunds.clone(),
    );
    workspace.prepare_reviewed_retail(request.clone()).unwrap();
    let before = snapshot(&workspace);
    assert!(matches!(
        workspace.post_retail(request),
        Err(StoreError::StaleReview)
    ));
    assert_eq!(snapshot(&workspace), before);
}

#[test]
fn production_return_staging_requires_a_review_digest_but_legacy_posting_remains() {
    let (_dir, mut workspace) = open();
    reviewed_retail_sale(
        &mut workspace,
        "return-sale-d",
        vec![crate::payments::PaymentPart {
            id: "return-sale-d-cash".into(),
            method: "cash".into(),
            amount_paise: 47_250,
            reference: String::new(),
        }],
    );
    let lines = vec![crate::payments::ReturnLine {
        line_index: 0,
        quantity_milli: 400,
        disposition: Default::default(),
    }];
    let quote = workspace
        .quote_retail_return("return-sale-d", &lines)
        .unwrap();
    let mut legacy = return_action(
        "return-d-legacy",
        "return-sale-d",
        &quote,
        lines,
        quote.suggested_refunds.clone(),
    );
    if let crate::payments::Action::Return { review_digest, .. } = &mut legacy.action {
        *review_digest = None;
    }
    assert!(matches!(
        workspace.prepare_reviewed_retail(legacy.clone()),
        Err(StoreError::StaleReview)
    ));
    workspace.prepare_retail(legacy.clone()).unwrap();
    let receipt = workspace.post_retail(legacy.clone()).unwrap();
    assert_eq!(receipt.data["invoiceId"], "return-sale-d");
    assert_eq!(workspace.post_retail(legacy).unwrap(), receipt);
}
