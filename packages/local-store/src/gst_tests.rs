//! R16 GST, discount and backup-integrity tests.
//!
//! Expected paise are calculated in the test, not copied from the implementation.
//! Historical invoices are left unknown. Input GST is never treated as confirmed ITC.

use crate::access::Workspace;
use crate::billing::{BillLine, PostInvoice, Tender};
use crate::catalog::AddProduct;
use crate::gst::{
    check_gstin, DiscountInput, GstSaleRequest, SaveGstConfig, SaveProductTax, SupplierTaxInput,
};
use crate::identity::{Role, StaffDetails};
use crate::retail_operations::SaveShopProfile;
use crate::{Store, StoreError};

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const LOGIN: &str = "Local test password!";
/// Published example whose check character is independently K.
const SUPPLIER_GSTIN: &str = "22AAACL6442L1ZK";
/// Punjab state code, independently calculated check character X.
const PUNJAB_GSTIN: &str = "03AABCU9603R1ZX";

fn half_up(numerator: i128, denominator: i128) -> i64 {
    let negative = numerator < 0;
    let n = numerator.unsigned_abs();
    let d = denominator as u128;
    let mut q = n / d;
    if n % d * 2 >= d {
        q += 1;
    }
    if negative {
        -(q as i64)
    } else {
        q as i64
    }
}

fn shop() -> SaveShopProfile {
    SaveShopProfile {
        expected_revision: 1,
        business_name: "Ludhiana Kirana".into(),
        retail_category: "kirana_grocery".into(),
        owner_phone: "9876543210".into(),
        owner_email: "".into(),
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
    workspace
        .add_product(AddProduct {
            operation_id: "atta".into(),
            name: "Atta 10kg".into(),
            sku: "ATTA10".into(),
            unit: "pcs".into(),
            unit_price_paise: 45_000,
            opening_stock_milli: 20_000,
            ..Default::default()
        })
        .unwrap();
    workspace.acknowledge_inventory("atta").unwrap();
    workspace
        .add_product(AddProduct {
            operation_id: "milk".into(),
            name: "Toned milk".into(),
            sku: "MILK".into(),
            unit: "litre".into(),
            unit_price_paise: 5_600,
            opening_stock_milli: 50_000,
            ..Default::default()
        })
        .unwrap();
    workspace.acknowledge_inventory("milk").unwrap();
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

#[test]
fn gstin_checksum_matches_published_examples_and_rejects_a_typo() {
    let valid = check_gstin("22AAACL6442L1ZK");
    assert!(valid.valid, "{valid:?}");
    assert_eq!(valid.state_code, "22");
    assert_eq!(valid.pan, "AAACL6442L");
    assert!(check_gstin("27AABCU9603R1ZN").valid);
    assert!(check_gstin("27AAACB1234C1ZF").valid);
    assert!(
        !check_gstin("22AAAAA0000A1Z5").valid,
        "format sample is not a checksum"
    );
    assert!(!check_gstin("22AAACL6442L1ZA").valid);
    assert!(!check_gstin("03AABCU9603R1ZY").valid);
    assert!(valid.limitation.contains("not GST portal"));
}

#[test]
fn exclusive_intra_state_sale_splits_cgst_and_sgst_without_rewriting_a_prior_invoice() {
    let (_dir, mut workspace) = open();
    let historical = workspace
        .post_invoice(PostInvoice {
            discounts: Vec::new(),
            authorized_by: None,
            expected_total_paise: None,
            review_digest: None,
            operation_id: "before-gst".into(),
            lines: vec![BillLine {
                product_id: "atta".into(),
                expected_revision: 1,
                quantity_milli: 1_000,
            }],
            tax_basis_points: 500,
            tender: Tender::Cash,
            customer_id: None,
        })
        .unwrap();
    // 5% of 450.00 is 22.50 rupees, which is 2,250 paise. Stored as the old scalar, not components.
    assert_eq!(historical.subtotal_paise, 45_000);
    assert_eq!(historical.tax_paise, half_up(45_000 * 500, 10_000));
    assert_eq!(historical.tax_paise, 2_250);
    enable_gst(&mut workspace, "exclusive");
    workspace
        .save_product_tax(SaveProductTax {
            product_id: "atta".into(),
            expected_revision: 0,
            hsn_sac: "1101".into(),
            classification: "taxable".into(),
            rate_bps: 500,
            cess_bps: 0,
            cess_fixed_paise: 0,
        })
        .unwrap();
    let invoice = workspace
        .post_local_sale(GstSaleRequest {
            operation_id: "atta-sale".into(),
            lines: vec![BillLine {
                product_id: "atta".into(),
                expected_revision: 2,
                quantity_milli: 2_000,
            }],
            tax_basis_points: 500,
            tender: Tender::Cash,
            customer_id: None,
            place_of_supply: "03".into(),
            counterparty_gstin: String::new(),
            discounts: vec![],
            authorized_by: None,
        })
        .unwrap();
    // Two bags at 450.00 = 900.00. 5% = 45.00, split 22.50 / 22.50.
    let shelf = 90_000i64;
    let gst = half_up(shelf as i128 * 500, 10_000);
    assert_eq!(shelf, 90_000);
    assert_eq!(gst, 4_500);
    assert_eq!(invoice.subtotal_paise, shelf);
    assert_eq!(invoice.tax_paise, gst);
    assert_eq!(invoice.total_paise, shelf + gst);
    let document = workspace
        .read_gst_document("atta-sale")
        .unwrap()
        .expect("component snapshot");
    assert_eq!(document.cgst_paise, 2_250);
    assert_eq!(document.sgst_paise, 2_250);
    assert_eq!(document.igst_paise, 0);
    assert_eq!(document.supply, "intra");
    assert!(document.components_known);
    assert_eq!(document.lines[0].hsn_sac, "1101");
    // The earlier invoice is still the scalar that was saved. It was not recomputed.
    let old = workspace.read_invoice("before-gst").unwrap();
    assert_eq!(old.tax_paise, 2_250);
    assert_eq!(old.total_paise, 47_250);
    assert!(workspace.read_gst_document("before-gst").unwrap().is_none());
}

#[test]
fn inclusive_inter_state_discount_allocates_deterministically_and_posts_igst() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "inclusive");
    workspace
        .save_product_tax(SaveProductTax {
            product_id: "atta".into(),
            expected_revision: 0,
            hsn_sac: "1101".into(),
            classification: "taxable".into(),
            rate_bps: 1_800,
            cess_bps: 0,
            cess_fixed_paise: 0,
        })
        .unwrap();
    workspace
        .save_product_tax(SaveProductTax {
            product_id: "milk".into(),
            expected_revision: 0,
            hsn_sac: "0401".into(),
            classification: "taxable".into(),
            rate_bps: 500,
            cess_bps: 0,
            cess_fixed_paise: 0,
        })
        .unwrap();
    // The catalogue prices are not the inclusive fixtures. Set them explicitly
    // so the expected split is calculated from the prices that will be posted.
    workspace
        .store_for_test()
        .test_exec("UPDATE local_products SET unit_price_paise=11800 WHERE id='atta'")
        .unwrap();
    workspace
        .store_for_test()
        .test_exec("UPDATE local_products SET unit_price_paise=10500 WHERE id='milk'")
        .unwrap();
    // Inclusive shelves: atta 118.00, milk 105.00. Invoice discount 10.00.
    // Largest remainder: weights 11800 and 10500, total 22300.
    // 1000 * 11800 / 22300 = 529 remainder 300; 1000 * 10500 / 22300 = 470 remainder 1900.
    // Remainder paise go to the larger remainder, so milk gets the extra paise: 529 and 471.
    let atta_shelf = 11_800i64;
    let milk_shelf = 10_500i64;
    let discount = 1_000i64;
    let atta_share = (discount as i128 * atta_shelf as i128) / (atta_shelf + milk_shelf) as i128;
    let milk_share = discount as i128 - atta_share;
    assert_eq!((atta_share, milk_share), (529, 471));
    let invoice = workspace
        .post_local_sale(GstSaleRequest {
            operation_id: "delhi-sale".into(),
            lines: vec![
                BillLine {
                    product_id: "atta".into(),
                    expected_revision: 1,
                    quantity_milli: 1_000,
                },
                BillLine {
                    product_id: "milk".into(),
                    expected_revision: 1,
                    quantity_milli: 1_000,
                },
            ],
            tax_basis_points: 0,
            tender: Tender::Cash,
            customer_id: None,
            place_of_supply: "07".into(),
            counterparty_gstin: "07AAGFF2194N1Z1".into(),
            authorized_by: None,
            discounts: vec![DiscountInput {
                line_index: None,
                kind: "invoice_fixed".into(),
                basis_points: None,
                amount_paise: Some(discount),
                reason: "Festival".into(),
            }],
        })
        .unwrap();
    let atta_net = atta_shelf - atta_share as i64;
    let milk_net = milk_shelf - milk_share as i64;
    let atta_taxable = half_up(atta_net as i128 * 10_000, 11_800);
    let atta_igst = atta_net - atta_taxable;
    let milk_taxable = half_up(milk_net as i128 * 10_000, 10_500);
    let milk_gst = milk_net - milk_taxable;
    assert_eq!(atta_net, 11_271);
    assert_eq!(atta_taxable, 9_552);
    assert_eq!(atta_igst, 1_719);
    assert_eq!(milk_net, 10_029);
    assert_eq!(milk_taxable, 9_551);
    assert_eq!(milk_gst, 478);
    let document = workspace.read_gst_document("delhi-sale").unwrap().unwrap();
    assert_eq!(document.supply, "inter");
    assert_eq!(document.igst_paise, atta_igst + milk_gst);
    assert_eq!(document.cgst_paise, 0);
    assert_eq!(document.sgst_paise, 0);
    assert_eq!(document.discount_paise, discount);
    assert_eq!(document.gross_paise, atta_net + milk_net);
    assert_eq!(invoice.total_paise, atta_net + milk_net);
    assert!(document.gstin_state_consistent);
    let events: i64 = workspace
        .store_for_test()
        .test_i64("SELECT COUNT(*) FROM local_discount_events WHERE document_id='delhi-sale'")
        .unwrap();
    assert_eq!(events, 1);
}

#[test]
fn supplier_tax_must_equal_the_existing_gross_and_does_not_post_a_second_liability() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    workspace
        .save_supplier(crate::purchasing::SaveSupplier {
            operation_id: "save-vendor".into(),
            id: "vendor".into(),
            name: "Test supplier".into(),
            phone: None,
            gstin: Some(SUPPLIER_GSTIN.into()),
            address: None,
            payment_terms_days: 10,
            notes: String::new(),
            archived: false,
            expected_revision: None,
        })
        .unwrap();
    workspace
        .post_supplier_invoice(crate::purchasing::PostSupplierInvoice {
            record_gst: false,
            operation_id: "supplier-bill".into(),
            supplier_id: "vendor".into(),
            receipt_id: None,
            reference: "BILL-77".into(),
            total_paise: 11_800,
            due_on: None,
        })
        .unwrap();
    let journal_count = |w: &Workspace| {
        w.store_for_test()
            .test_i64("SELECT COUNT(*) FROM local_supplier_journal")
            .unwrap()
    };
    let before = journal_count(&workspace);
    assert!(before > 0);
    let input = SupplierTaxInput {
        invoice_id: "supplier-bill".into(),
        expected_revision: 1,
        supplier_gstin: SUPPLIER_GSTIN.into(),
        invoice_date: "2026-12-01".into(),
        taxable_paise: 10_000,
        cgst_paise: 0,
        sgst_paise: 0,
        igst_paise: 1_800,
        cess_paise: 0,
        exempt_paise: 0,
        nil_paise: 0,
        zero_rated_paise: 0,
        non_gst_paise: 0,
        itc_eligibility: "unverified".into(),
        reason: "Supplier invoice".into(),
    };
    let mut wrong_total = input.clone();
    wrong_total.igst_paise -= 1;
    assert!(matches!(
        workspace.record_supplier_tax(wrong_total),
        Err(StoreError::SupplierTaxMismatch)
    ));
    assert!(workspace
        .read_gst_document("supplier-bill")
        .unwrap()
        .is_none());
    let tax = workspace.record_supplier_tax(input.clone()).unwrap();
    assert_eq!(tax.gross_paise, 11_800);
    assert_eq!(tax.itc_eligibility, "unverified");
    assert_eq!(tax.igst_paise, 1_800);
    assert_eq!(workspace.record_supplier_tax(input).unwrap(), tax);
    assert_eq!(journal_count(&workspace), before);
}

#[test]
fn gst_report_marks_pre_enablement_invoices_unknown_and_does_not_claim_itc() {
    let (_dir, mut workspace) = open();
    workspace
        .post_invoice(PostInvoice {
            discounts: Vec::new(),
            authorized_by: None,
            expected_total_paise: None,
            review_digest: None,
            operation_id: "old-sale".into(),
            lines: vec![BillLine {
                product_id: "milk".into(),
                expected_revision: 1,
                quantity_milli: 1_000,
            }],
            tax_basis_points: 0,
            tender: Tender::Cash,
            customer_id: None,
        })
        .unwrap();
    let today: String = workspace
        .store_for_test()
        .test_string("SELECT date(strftime('%Y-%m-%dT%H:%M:%fZ','now'), '+330 minutes')")
        .unwrap();
    let report = workspace.gst_report(&today, &today).unwrap();
    assert_eq!(report.status, "incomplete");
    assert!(report.unknown_documents >= 1);
    assert!(report
        .limitations
        .iter()
        .any(|note| note.contains("not a GSTR")));
    assert!(report
        .limitations
        .iter()
        .any(|note| note.contains("not confirmed")));
    assert_eq!(report.input_unverified_paise, 0);
}

#[test]
fn dedicated_gst_checkout_rolls_back_and_replays_the_full_request() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    workspace
        .save_gst_config(SaveGstConfig {
            expected_revision: 2,
            enabled: true,
            pricing_mode: "exclusive".into(),
            default_rate_bps: 500,
            default_cess_bps: 0,
            default_cess_fixed_paise: 0,
        })
        .unwrap();
    let mut request = GstSaleRequest {
        operation_id: "gst-retry".into(),
        lines: vec![BillLine {
            product_id: "atta".into(),
            expected_revision: 1,
            quantity_milli: 21_000,
        }],
        tax_basis_points: 500,
        tender: Tender::Cash,
        customer_id: None,
        place_of_supply: "03".into(),
        counterparty_gstin: String::new(),
        authorized_by: None,
        discounts: vec![DiscountInput {
            line_index: Some(0),
            kind: "item_percent".into(),
            basis_points: Some(1000),
            amount_paise: None,
            reason: "Counter offer".into(),
        }],
    };
    assert!(matches!(
        workspace.post_local_sale(request.clone()),
        Err(StoreError::InvalidStock)
    ));
    assert!(workspace.read_gst_document("gst-retry").unwrap().is_none());
    assert!(matches!(
        workspace.read_invoice("gst-retry"),
        Err(StoreError::InvoiceMissing)
    ));
    assert_eq!(
        workspace
            .store_for_test()
            .test_i64("SELECT COUNT(*) FROM local_gst_sale_stage WHERE operation_id='gst-retry'")
            .unwrap(),
        0
    );

    request.lines[0].quantity_milli = 1_250;
    request.counterparty_gstin = SUPPLIER_GSTIN.into();
    assert!(matches!(
        workspace.post_local_sale(request.clone()),
        Err(StoreError::InvalidGstin)
    ));
    request.counterparty_gstin = PUNJAB_GSTIN.into();
    let invoice = workspace.post_local_sale(request.clone()).unwrap();
    assert_eq!(
        (
            invoice.subtotal_paise,
            invoice.tax_paise,
            invoice.total_paise
        ),
        (50_625, 2_531, 53_156)
    );
    assert_eq!(workspace.post_local_sale(request.clone()).unwrap(), invoice);
    request.discounts[0].basis_points = Some(1100);
    assert!(matches!(
        workspace.post_local_sale(request),
        Err(StoreError::OperationConflict)
    ));
    assert_eq!(workspace.store_for_test().test_i64(
        "SELECT COALESCE(SUM(amount_paise),0) FROM local_billing_ledger WHERE invoice_id='gst-retry'").unwrap(), 0);
}

#[test]
fn ordinary_mixed_rate_sale_refunds_each_original_line_and_retains_all_components() {
    use crate::payments::{Action, Request, ReturnDisposition, ReturnLine};
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "inclusive");
    for (id, classification, rate_bps) in [("atta", "taxable", 1800), ("milk", "zero_rated", 0)] {
        workspace
            .save_product_tax(SaveProductTax {
                product_id: id.into(),
                expected_revision: 0,
                hsn_sac: String::new(),
                classification: classification.into(),
                rate_bps,
                cess_bps: 0,
                cess_fixed_paise: 0,
            })
            .unwrap();
    }
    let mut request = PostInvoice {
        discounts: Vec::new(),
        authorized_by: None,
        expected_total_paise: None,
        review_digest: None,
        operation_id: "normal-gst".into(),
        lines: vec![
            BillLine {
                product_id: "atta".into(),
                expected_revision: 1,
                quantity_milli: 1_000,
            },
            BillLine {
                product_id: "milk".into(),
                expected_revision: 1,
                quantity_milli: 1_000,
            },
        ],
        tax_basis_points: 500,
        tender: Tender::Cash,
        customer_id: None,
    };
    let quote = workspace.quote_invoice(&request).unwrap();
    assert_eq!(quote.total_paise, 50_600);
    request.expected_total_paise = Some(quote.total_paise + 1);
    assert!(matches!(
        workspace.post_invoice(request.clone()),
        Err(StoreError::StockConflict)
    ));
    assert!(matches!(
        workspace.read_invoice(&request.operation_id),
        Err(StoreError::InvoiceMissing)
    ));
    request.expected_total_paise = Some(quote.total_paise);
    let invoice = workspace.post_invoice(request).unwrap();
    let original = workspace.read_gst_document(&invoice.id).unwrap().unwrap();
    assert_eq!(invoice.total_paise, 50_600);
    assert_eq!(invoice.tax_paise, 6_864);
    assert_eq!(original.zero_rated_paise, 5_600);
    let mut totals = (0, 0, 0);
    for (index, line_index, qty) in [(0, 1, 1_000), (1, 0, 333), (2, 0, 667)] {
        let lines = vec![ReturnLine {
            line_index,
            quantity_milli: qty,
            disposition: ReturnDisposition::Sellable,
        }];
        let quote = workspace.quote_retail_return(&invoice.id, &lines).unwrap();
        if line_index == 1 {
            assert_eq!((quote.subtotal_paise, quote.tax_paise), (5_600, 0));
        }
        let request = Request {
            operation_id: format!("gst-return-{index}"),
            action: Action::Return {
                invoice_id: invoice.id.clone(),
                expected_revision: quote.revision,
                lines,
                refunds: quote.suggested_refunds,
                reason: "Customer return".into(),
                review_digest: None,
            },
        };
        workspace.prepare_retail(request.clone()).unwrap();
        let receipt = workspace.post_retail(request.clone()).unwrap();
        assert_eq!(workspace.post_retail(request.clone()).unwrap(), receipt);
        workspace.clear_retail(&request.operation_id, true).unwrap();
        let snapshot = workspace
            .read_gst_document(&request.operation_id)
            .unwrap()
            .unwrap();
        assert_eq!(snapshot.gross_paise, quote.total_paise);
        totals.0 += snapshot.gross_paise;
        totals.1 += snapshot.cgst_paise;
        totals.2 += snapshot.sgst_paise;
    }
    assert_eq!(
        totals,
        (
            invoice.total_paise,
            original.cgst_paise,
            original.sgst_paise
        )
    );
    assert_eq!(
        workspace.read_gst_document(&invoice.id).unwrap().unwrap(),
        original
    );
}

/// Inter-state supplier whose IGST snapshot backs the purchase-return
/// reversal. Delhi gstin is independently checksum-valid; the shop's
/// Punjab gstin makes the supply inter.
const INTER_SUPPLIER_GSTIN: &str = "07AAGFF2194N1Z1";

fn approved_atta_receipt(
    workspace: &mut Workspace,
    supplier_id: &str,
    id: &str,
    gstin: Option<&str>,
) -> String {
    workspace
        .save_supplier(crate::purchasing::SaveSupplier {
            operation_id: format!("save-{id}"),
            id: supplier_id.into(),
            name: "Supplier".into(),
            phone: None,
            gstin: gstin.map(str::to_string),
            address: None,
            payment_terms_days: 10,
            notes: String::new(),
            archived: false,
            expected_revision: None,
        })
        .unwrap();
    let order = workspace
        .create_purchase_order(crate::purchasing::CreatePurchaseOrder {
            operation_id: format!("{id}-po"),
            supplier_id: supplier_id.into(),
            note: "Stock replenishment".into(),
            lines: vec![crate::purchasing::PurchaseOrderLineInput {
                product_id: "atta".into(),
                quantity_milli: 5_000,
                unit_cost_paise: 3_000,
                tax_bps: Some(0),
            }],
        })
        .unwrap();
    let submitted = workspace
        .submit_purchase_order(crate::purchasing::TransitionPurchaseOrder {
            operation_id: format!("{id}-po-submit"),
            id: order.id,
            expected_revision: order.revision,
            reason: None,
        })
        .unwrap();
    workspace
        .decide_purchase_order(crate::purchasing::DecidePurchaseOrder {
            operation_id: format!("{id}-po-approve"),
            id: submitted.id.clone(),
            expected_revision: submitted.revision,
            decision: "approve".into(),
            reason: None,
        })
        .unwrap();
    workspace
        .post_goods_receipt(crate::purchasing::PostGoodsReceipt {
            operation_id: format!("{id}-receipt"),
            order_id: submitted.id,
            reference: None,
            note: "Receipt".into(),
            lines: vec![crate::purchasing::GoodsReceiptLineInput {
                line_index: 0,
                product_id: "atta".into(),
                quantity_milli: 5_000,
                damaged_milli: None,
                note: None,
            }],
        })
        .unwrap()
        .id
}

#[test]
fn purchase_returns_reverse_recorded_input_tax_proportionally_and_accumulate() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    let receipt_id =
        approved_atta_receipt(&mut workspace, "vendor", "r16", Some(INTER_SUPPLIER_GSTIN));
    // The invoice carries 18% IGST on 15,000 paise of goods: 2,700 paise.
    workspace
        .post_supplier_invoice(crate::purchasing::PostSupplierInvoice {
            record_gst: false,
            operation_id: "r16-invoice".into(),
            supplier_id: "vendor".into(),
            receipt_id: Some(receipt_id.clone()),
            reference: "BILL-1".into(),
            total_paise: 17_700,
            due_on: None,
        })
        .unwrap();
    workspace
        .record_supplier_tax(SupplierTaxInput {
            invoice_id: "r16-invoice".into(),
            expected_revision: 1,
            supplier_gstin: INTER_SUPPLIER_GSTIN.into(),
            invoice_date: "2026-12-01".into(),
            taxable_paise: 15_000,
            cgst_paise: 0,
            sgst_paise: 0,
            igst_paise: 2_700,
            cess_paise: 0,
            exempt_paise: 0,
            nil_paise: 0,
            zero_rated_paise: 0,
            non_gst_paise: 0,
            itc_eligibility: "unverified".into(),
            reason: "Supplier invoice".into(),
        })
        .unwrap();

    // Returning 2 of the 5 kg relieves 6,000 paise of goods value and 2/5 of
    // the recorded input tax (6,000/15,000 of 2,700 = 1,080).
    let first = workspace
        .post_purchase_return(crate::purchasing::PostPurchaseReturn {
            operation_id: "pret-1".into(),
            receipt_id: receipt_id.clone(),
            disposition: "supplier_credit".into(),
            refund_method: None,
            reason: "Torn bag".into(),
            lines: vec![crate::purchasing::PostPurchaseReturnLine {
                receipt_line: 0,
                product_id: "atta".into(),
                quantity_milli: 2_000,
            }],
        })
        .unwrap();
    // The return record stays the pre-tax goods value exactly as it was
    // before GST snapshots existed; the tax relief lives in the journal.
    assert_eq!(first.total_paise, 6_000);
    let document = workspace.read_gst_document("pret-1").unwrap().unwrap();
    assert_eq!(document.kind, "purchase_return");
    assert_eq!(document.supply, "inter");
    assert_eq!(document.pricing_mode, "exclusive");
    assert!(document.components_known);
    assert_eq!(document.taxable_paise, 6_000);
    assert_eq!(document.igst_paise, 1_080);
    assert_eq!(document.cgst_paise, 0);
    assert_eq!(document.sgst_paise, 0);
    assert_eq!(document.gross_paise, 7_080);
    assert_eq!(document.itc_eligibility, "unverified");
    assert_eq!(document.source_id.as_deref(), Some(receipt_id.as_str()));
    assert_eq!(document.lines.len(), 1);
    assert_eq!(document.lines[0].taxable_paise, 6_000);
    assert_eq!(document.lines[0].igst_paise, 1_080);
    let journal = |account: &str, operation: &str| {
        workspace
            .store_for_test()
            .test_i64(&format!(
                "SELECT COALESCE(SUM(amount_paise),0) FROM local_gst_journal WHERE operation_id='{operation}' AND account='{account}'"
            ))
            .unwrap()
    };
    assert_eq!(journal("input_igst_reversal", "pret-1"), -1_080);
    let supplier_journal = |workspace: &Workspace, account: &str, operation: &str| {
        workspace
            .store_for_test()
            .test_i64(&format!(
                "SELECT COALESCE(SUM(amount_paise),0) FROM local_supplier_journal WHERE operation_id='{operation}' AND account='{account}'"
            ))
            .unwrap()
    };
    assert_eq!(supplier_journal(&workspace, "payables", "pret-1"), 7_080);
    assert_eq!(supplier_journal(&workspace, "inventory", "pret-1"), -7_080);

    // A refund comes with the tax money back instead of a payable credit;
    // the payable is untouched and the cumulative share keeps growing.
    let second = workspace
        .post_purchase_return(crate::purchasing::PostPurchaseReturn {
            operation_id: "pret-2".into(),
            receipt_id: receipt_id.clone(),
            disposition: "refund".into(),
            refund_method: Some("cash".into()),
            reason: "Supplier refunded in cash".into(),
            lines: vec![crate::purchasing::PostPurchaseReturnLine {
                receipt_line: 0,
                product_id: "atta".into(),
                quantity_milli: 1_000,
            }],
        })
        .unwrap();
    assert_eq!(second.total_paise, 3_000);
    let document = workspace.read_gst_document("pret-2").unwrap().unwrap();
    // Cumulative 9,000/15,000 of the snapshot is 1,620; 540 of it belongs
    // to this return.
    assert_eq!(document.taxable_paise, 3_000);
    assert_eq!(document.igst_paise, 540);
    assert_eq!(document.gross_paise, 3_540);
    assert_eq!(supplier_journal(&workspace, "cash", "pret-2"), 3_540);
    assert_eq!(supplier_journal(&workspace, "inventory", "pret-2"), -3_540);
    assert_eq!(supplier_journal(&workspace, "payables", "pret-2"), 0);
    // The two returns together never reverse more input tax than was
    // recorded against the receipt.
    assert_eq!(
        workspace
            .store_for_test()
            .test_i64(
                "SELECT COALESCE(SUM(amount_paise),0) FROM local_gst_journal WHERE operation_id IN ('pret-1','pret-2') AND account='input_igst_reversal'"
            )
            .unwrap(),
        -1_620
    );
    // Replaying the second return returns the stored outcome; it does not
    // reverse the tax a second time.
    let replay = workspace
        .post_purchase_return(crate::purchasing::PostPurchaseReturn {
            operation_id: "pret-2".into(),
            receipt_id,
            disposition: "refund".into(),
            refund_method: Some("cash".into()),
            reason: "Supplier refunded in cash".into(),
            lines: vec![crate::purchasing::PostPurchaseReturnLine {
                receipt_line: 0,
                product_id: "atta".into(),
                quantity_milli: 1_000,
            }],
        })
        .unwrap();
    assert_eq!(replay.id, second.id);
    assert_eq!(replay.total_paise, second.total_paise);
    assert_eq!(replay.created_at, second.created_at);
    assert_eq!(
        workspace
            .store_for_test()
            .test_i64(
                "SELECT COALESCE(SUM(amount_paise),0) FROM local_gst_journal WHERE operation_id='pret-2' AND account='input_igst_reversal'"
            )
            .unwrap(),
        -540
    );
}

#[test]
fn purchase_return_without_a_supplier_tax_snapshot_reverses_goods_value_only() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    let receipt_id =
        approved_atta_receipt(&mut workspace, "vendor", "r17", Some(INTER_SUPPLIER_GSTIN));
    workspace
        .post_supplier_invoice(crate::purchasing::PostSupplierInvoice {
            record_gst: false,
            operation_id: "r17-invoice".into(),
            supplier_id: "vendor".into(),
            receipt_id: Some(receipt_id.clone()),
            reference: "BILL-1".into(),
            total_paise: 15_000,
            due_on: None,
        })
        .unwrap();
    // No record_supplier_tax call: the GST side of the invoice is unknown,
    // so the return must relieve goods value only and must not invent input
    // tax reversals.
    let posted = workspace
        .post_purchase_return(crate::purchasing::PostPurchaseReturn {
            operation_id: "pret-unknown".into(),
            receipt_id,
            disposition: "supplier_credit".into(),
            refund_method: None,
            reason: "Torn bag".into(),
            lines: vec![crate::purchasing::PostPurchaseReturnLine {
                receipt_line: 0,
                product_id: "atta".into(),
                quantity_milli: 1_000,
            }],
        })
        .unwrap();
    assert_eq!(posted.total_paise, 3_000);
    let document = workspace
        .read_gst_document("pret-unknown")
        .unwrap()
        .unwrap();
    assert_eq!(document.kind, "purchase_return");
    assert!(!document.components_known);
    assert_eq!(document.pricing_mode, "unknown");
    assert_eq!(document.itc_eligibility, "not_applicable");
    assert_eq!(document.igst_paise, 0);
    assert_eq!(document.taxable_paise, 0);
    assert_eq!(document.gross_paise, 0);
    let journal_rows: i64 = workspace
        .store_for_test()
        .test_i64("SELECT COUNT(*) FROM local_gst_journal WHERE operation_id='pret-unknown'")
        .unwrap();
    assert_eq!(journal_rows, 0);
    assert_eq!(
        workspace
            .store_for_test()
            .test_i64(
                "SELECT COALESCE(SUM(amount_paise),0) FROM local_supplier_journal WHERE operation_id='pret-unknown' AND account='payables'"
            )
            .unwrap(),
        3_000
    );
    assert_eq!(
        workspace
            .store_for_test()
            .test_i64(
                "SELECT COALESCE(SUM(amount_paise),0) FROM local_supplier_journal WHERE operation_id='pret-unknown' AND account='inventory'"
            )
            .unwrap(),
        -3_000
    );
}

#[test]
fn product_tax_bumps_its_revision_and_refuses_a_stale_save() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    let request = |revision: i64, rate: i64| SaveProductTax {
        product_id: "atta".into(),
        expected_revision: revision,
        hsn_sac: "1101".into(),
        classification: "taxable".into(),
        rate_bps: rate,
        cess_bps: 0,
        cess_fixed_paise: 0,
    };
    assert_eq!(
        workspace
            .save_product_tax(request(0, 500))
            .unwrap()
            .revision,
        1
    );
    assert_eq!(
        workspace
            .save_product_tax(request(1, 1_800))
            .unwrap()
            .revision,
        2
    );
    // A caller still holding revision 1 must not silently overwrite revision 2.
    assert!(matches!(
        workspace.save_product_tax(request(1, 0)),
        Err(StoreError::RevisionConflict)
    ));
    let rows = workspace.list_product_tax().unwrap();
    let row = rows
        .iter()
        .find(|r| r.product_id == "atta")
        .expect("saved row");
    assert_eq!(row.revision, 2);
    assert_eq!(row.rate_bps, 1_800);
    // A product without a row is created from revision 0 only; an optimistic
    // revision is refused rather than treated as an overwrite.
    assert!(matches!(
        workspace.save_product_tax(SaveProductTax {
            product_id: "milk".into(),
            expected_revision: 5,
            ..request(0, 500)
        }),
        Err(StoreError::RevisionConflict)
    ));
    assert!(!workspace
        .list_product_tax()
        .unwrap()
        .iter()
        .any(|r| r.product_id == "milk"));
}

#[test]
fn product_tax_validation_refuses_bad_hsn_rates_and_unknown_products() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    let base = SaveProductTax {
        product_id: "atta".into(),
        expected_revision: 0,
        hsn_sac: "1101".into(),
        classification: "taxable".into(),
        rate_bps: 500,
        cess_bps: 0,
        cess_fixed_paise: 0,
    };
    let refused = [
        SaveProductTax {
            hsn_sac: "11A1".into(),
            ..base.clone()
        },
        SaveProductTax {
            hsn_sac: "123".into(),
            ..base.clone()
        },
        SaveProductTax {
            rate_bps: 10_001,
            ..base.clone()
        },
        SaveProductTax {
            cess_bps: -1,
            ..base.clone()
        },
        SaveProductTax {
            cess_fixed_paise: -1,
            ..base.clone()
        },
        SaveProductTax {
            classification: "guess".into(),
            ..base.clone()
        },
        SaveProductTax {
            product_id: "absent".into(),
            ..base.clone()
        },
    ];
    for request in refused {
        assert!(
            matches!(
                workspace.save_product_tax(request.clone()),
                Err(StoreError::InvalidGst)
            ),
            "{request:?}"
        );
    }
    // Nothing was persisted by any refused request.
    assert!(workspace.list_product_tax().unwrap().is_empty());
}

#[test]
fn product_tax_transaction_helper_rolls_back_with_its_caller() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    let session = workspace.store_for_test().1.clone();
    let request = SaveProductTax {
        product_id: "atta".into(),
        expected_revision: 0,
        hsn_sac: "1101".into(),
        classification: "taxable".into(),
        rate_bps: 500,
        cess_bps: 0,
        cess_fixed_paise: 0,
    };
    {
        let tx = workspace
            .store_for_test()
            .0
            .unchecked_transaction()
            .unwrap();
        let saved = crate::gst::persist_product_tax(&tx, &session, request.clone()).unwrap();
        assert_eq!(saved.revision, 1);
        assert_eq!(saved.rate_bps, 500);
        // Dropping the caller's transaction must discard the authoritative row.
    }
    assert!(workspace.list_product_tax().unwrap().is_empty());

    let tx = workspace
        .store_for_test()
        .0
        .unchecked_transaction()
        .unwrap();
    assert!(matches!(
        crate::gst::persist_product_tax(
            &tx,
            &session,
            SaveProductTax {
                rate_bps: 10_001,
                ..request.clone()
            }
        ),
        Err(StoreError::InvalidGst)
    ));
    assert!(matches!(
        crate::gst::persist_product_tax(
            &tx,
            &session,
            SaveProductTax {
                product_id: "absent".into(),
                ..request
            }
        ),
        Err(StoreError::InvalidGst)
    ));
    drop(tx);
    assert!(workspace.list_product_tax().unwrap().is_empty());
}

#[test]
fn product_tax_writes_require_settings_even_through_the_transaction_helper() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    workspace
        .create_staff(
            StaffDetails {
                username: "manager".into(),
                display_name: "Manager".into(),
                role: Role::Manager,
            },
            LOGIN,
        )
        .unwrap();
    workspace.login("manager", LOGIN).unwrap();
    let request = SaveProductTax {
        product_id: "atta".into(),
        expected_revision: 0,
        hsn_sac: "1101".into(),
        classification: "taxable".into(),
        rate_bps: 500,
        cess_bps: 0,
        cess_fixed_paise: 0,
    };
    assert!(matches!(
        workspace.save_product_tax(request.clone()),
        Err(StoreError::Forbidden)
    ));
    let session = workspace.store_for_test().1.clone();
    let tx = workspace
        .store_for_test()
        .0
        .unchecked_transaction()
        .unwrap();
    assert!(matches!(
        crate::gst::persist_product_tax(&tx, &session, request),
        Err(StoreError::Forbidden)
    ));
}

#[test]
fn manual_product_creation_persists_tax_atomically_and_never_bypasses_settings() {
    use crate::gst::ProductTaxInput;
    let (_dir, mut workspace) = open();
    let request = AddProduct {
        operation_id: "ghee".into(),
        name: "Desi ghee 1L".into(),
        sku: "GHEE1".into(),
        unit: "pcs".into(),
        unit_price_paise: 65_000,
        opening_stock_milli: 12_000,
        category: Some("Dairy".into()),
        purchase_price_paise: Some(54_000),
        tax: Some(ProductTaxInput {
            hsn_sac: "0405".into(),
            classification: "taxable".into(),
            rate_bps: 1_200,
            cess_bps: 0,
            cess_fixed_paise: 0,
        }),
    };
    let product = workspace.add_product(request.clone()).unwrap();
    assert_eq!(product.revision, 1);
    let tax = workspace
        .list_product_tax()
        .unwrap()
        .into_iter()
        .find(|row| row.product_id == "ghee")
        .expect("manual creation must persist the supplied tax override");
    assert_eq!(tax.revision, 1);
    assert_eq!(tax.hsn_sac, "0405");
    assert_eq!(tax.rate_bps, 1_200);
    let details = workspace
        .list_product_details()
        .unwrap()
        .into_iter()
        .find(|row| row.product_id == "ghee")
        .expect("manual creation must persist category and purchase price");
    assert_eq!(details.category, "Dairy");
    assert_eq!(details.purchase_price_paise, Some(54_000));
    // Exact replay is idempotent and does not bump the tax revision.
    assert_eq!(workspace.add_product(request).unwrap(), product);
    assert_eq!(
        workspace
            .list_product_tax()
            .unwrap()
            .into_iter()
            .find(|row| row.product_id == "ghee")
            .unwrap()
            .revision,
        1
    );

    let mut conflicting = request_for_replay("ghee");
    conflicting.tax.as_mut().unwrap().rate_bps = 500;
    assert!(matches!(
        workspace.add_product(conflicting),
        Err(StoreError::OperationConflict)
    ));

    // Invalid tax rolls back the product, details, stock and tax together.
    let before = workspace.list_products().unwrap().len();
    let mut invalid = request_for_replay("bad-tax");
    invalid.tax.as_mut().unwrap().rate_bps = 20_000;
    assert!(matches!(
        workspace.add_product(invalid),
        Err(StoreError::InvalidGst)
    ));
    assert_eq!(workspace.list_products().unwrap().len(), before);
    assert!(!workspace
        .list_products()
        .unwrap()
        .iter()
        .any(|row| row.id == "bad-tax"));
    assert!(!workspace
        .list_product_tax()
        .unwrap()
        .iter()
        .any(|row| row.product_id == "bad-tax"));
}

fn request_for_replay(operation_id: &str) -> AddProduct {
    AddProduct {
        operation_id: operation_id.into(),
        name: "Replay product".into(),
        sku: operation_id.into(),
        unit: "pcs".into(),
        unit_price_paise: 1_000,
        opening_stock_milli: 1_000,
        category: Some("Staples".into()),
        purchase_price_paise: Some(800),
        tax: Some(crate::gst::ProductTaxInput {
            hsn_sac: "1101".into(),
            classification: "taxable".into(),
            rate_bps: 500,
            cess_bps: 0,
            cess_fixed_paise: 0,
        }),
    }
}

#[test]
fn manager_cannot_add_product_tax_without_the_settings_permission() {
    let (_dir, mut workspace) = open();
    workspace
        .create_staff(
            StaffDetails {
                username: "manager".into(),
                display_name: "Manager".into(),
                role: Role::Manager,
            },
            LOGIN,
        )
        .unwrap();
    workspace.login("manager", LOGIN).unwrap();
    let request = AddProduct {
        operation_id: "manager-tax".into(),
        name: "Manager taxed item".into(),
        sku: "MGR-TAX".into(),
        unit: "pcs".into(),
        unit_price_paise: 10_000,
        opening_stock_milli: 1_000,
        tax: Some(crate::gst::ProductTaxInput {
            hsn_sac: "1101".into(),
            classification: "taxable".into(),
            rate_bps: 500,
            cess_bps: 0,
            cess_fixed_paise: 0,
        }),
        ..Default::default()
    };
    assert!(matches!(
        workspace.add_product(request.clone()),
        Err(StoreError::Forbidden)
    ));
    assert!(!workspace
        .list_products()
        .unwrap()
        .iter()
        .any(|row| row.id == "manager-tax"));
    assert!(!workspace
        .list_product_tax()
        .unwrap()
        .iter()
        .any(|row| row.product_id == "manager-tax"));
    // AddItem alone still works, preserving the manager's catalog duties.
    let mut tax_free = request;
    tax_free.tax = None;
    assert!(workspace.add_product(tax_free).is_ok());
}

#[test]
fn legacy_add_and_import_requests_deserialize_and_serialize_without_tax_fields() {
    let add_json = r#"{"operationId":"rice","name":"Rice","sku":"RICE","unit":"kg","unitPricePaise":4250,"openingStockMilli":10000}"#;
    let add: AddProduct = serde_json::from_str(add_json).unwrap();
    assert!(add.tax.is_none());
    assert!(add.category.is_none());
    assert!(add.purchase_price_paise.is_none());
    assert_eq!(serde_json::to_string(&add).unwrap(), add_json);

    let import_json = r#"{"operationId":"batch-legacy","items":[{"itemId":"rice","name":"Rice","sku":"RICE","category":"","unit":"kg","purchasePricePaise":null,"unitPricePaise":4250,"openingStockMilli":10000}]}"#;
    let import: crate::retail_operations::ImportCatalogRequest =
        serde_json::from_str(import_json).unwrap();
    assert!(import.items[0].tax.is_none());
    let encoded = serde_json::to_string(&import).unwrap();
    assert_eq!(encoded, import_json);
    let receipt_json = r#"{"operationId":"batch-legacy","importedCount":0,"products":[],"details":[],"createdAt":"2026-01-01T00:00:00.000Z"}"#;
    let receipt: crate::retail_operations::ImportCatalogReceipt =
        serde_json::from_str(receipt_json).unwrap();
    assert!(receipt.tax.is_empty());
    assert_eq!(serde_json::to_string(&receipt).unwrap(), receipt_json);
}

#[test]
fn manual_tax_product_pending_recovery_replay_and_acknowledgement_survive_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("shop.db");
    let request = AddProduct {
        operation_id: "restart-taxed".into(),
        name: "Restart taxed item".into(),
        sku: "RESTART-TAX".into(),
        unit: "pcs".into(),
        unit_price_paise: 12_500,
        opening_stock_milli: 3_000,
        category: Some("Staples".into()),
        purchase_price_paise: Some(10_000),
        tax: Some(crate::gst::ProductTaxInput {
            hsn_sac: "1101".into(),
            classification: "taxable".into(),
            rate_bps: 500,
            cess_bps: 0,
            cess_fixed_paise: 0,
        }),
    };
    {
        let mut workspace = Workspace::new(Store::open(&path, KEY).unwrap());
        workspace.setup(LOGIN).unwrap();
        workspace.save_shop_profile(shop()).unwrap();
        workspace.add_product(request.clone()).unwrap();
        // Deliberately leave the recoverable inventory receipt pending.
    }
    let mut workspace = Workspace::new(Store::open(&path, KEY).unwrap());
    workspace.unlock(LOGIN).unwrap();
    let pending = workspace
        .pending_inventory()
        .unwrap()
        .expect("tax-enabled item creation must remain recoverable");
    assert_eq!(pending.command, "add_local_product");
    assert_eq!(pending.request["tax"]["rateBps"], 500);
    assert_eq!(pending.request["category"], "Staples");
    assert_eq!(
        workspace
            .list_product_tax()
            .unwrap()
            .into_iter()
            .find(|row| row.product_id == "restart-taxed")
            .unwrap()
            .rate_bps,
        500
    );
    workspace.acknowledge_inventory("restart-taxed").unwrap();
    assert!(workspace.pending_inventory().unwrap().is_none());
    // Replay of the exact native request is idempotent after acknowledgement.
    assert_eq!(workspace.add_product(request).unwrap().id, "restart-taxed");
}

#[test]
fn historical_sale_and_return_gst_absence_follow_receipt_authorization() {
    let (_dir, mut workspace) = open();
    for username in ["cashier-one", "cashier-two"] {
        workspace
            .create_staff(
                StaffDetails {
                    username: username.into(),
                    display_name: username.into(),
                    role: Role::Cashier,
                },
                LOGIN,
            )
            .unwrap();
    }
    workspace
        .create_staff(
            StaffDetails {
                username: "manager".into(),
                display_name: "Manager".into(),
                role: Role::Manager,
            },
            LOGIN,
        )
        .unwrap();

    workspace.login("cashier-one", LOGIN).unwrap();
    let revision = workspace
        .list_products()
        .unwrap()
        .into_iter()
        .find(|product| product.id == "atta")
        .unwrap()
        .revision;
    workspace
        .post_invoice(PostInvoice {
            discounts: Vec::new(),
            authorized_by: None,
            expected_total_paise: None,
            review_digest: None,
            operation_id: "cashier-one-sale".into(),
            lines: vec![BillLine {
                product_id: "atta".into(),
                expected_revision: revision,
                quantity_milli: 1_000,
            }],
            tax_basis_points: 0,
            tender: Tender::Cash,
            customer_id: None,
        })
        .unwrap();
    // The saved invoice has no GST snapshot. That is confirmed absence, not
    // an unreadable or permission-denied document.
    assert!(workspace
        .read_gst_document("cashier-one-sale")
        .unwrap()
        .is_none());
    // Unknown ids still cannot be probed with a Sell-only role.
    assert!(matches!(
        workspace.read_gst_document("unknown-document"),
        Err(StoreError::Forbidden)
    ));

    workspace.login("cashier-two", LOGIN).unwrap();
    let revision = workspace
        .list_products()
        .unwrap()
        .into_iter()
        .find(|product| product.id == "atta")
        .unwrap()
        .revision;
    workspace
        .post_invoice(PostInvoice {
            discounts: Vec::new(),
            authorized_by: None,
            expected_total_paise: None,
            review_digest: None,
            operation_id: "cashier-two-sale".into(),
            lines: vec![BillLine {
                product_id: "atta".into(),
                expected_revision: revision,
                quantity_milli: 1_000,
            }],
            tax_basis_points: 0,
            tender: Tender::Cash,
            customer_id: None,
        })
        .unwrap();
    // Another cashier's saved sale is not made readable through the GST path.
    assert!(matches!(
        workspace.read_gst_document("cashier-one-sale"),
        Err(StoreError::Forbidden)
    ));

    workspace.login("manager", LOGIN).unwrap();
    assert!(workspace
        .read_gst_document("cashier-one-sale")
        .unwrap()
        .is_none());
    let manager_id = workspace
        .store_for_test()
        .1
        .as_ref()
        .unwrap()
        .actor_id
        .clone();
    // A saved return receipt belongs to the Refund/Reports boundary. Insert
    // only the return identity rows needed to prove the GST-absence branch.
    workspace
        .store_for_test()
        .test_exec(
            "INSERT INTO local_retail_returns(id,invoice_id,subtotal,tax,total,reason)
             VALUES('return-absence','cashier-one-sale',1000,0,1000,'Test return')",
        )
        .unwrap();
    workspace
        .store_for_test()
        .test_exec(&format!(
            "INSERT INTO local_retail_activity(operation_id,actor_id,day,kind,cash_delta,created_at)
             VALUES('return-absence','{manager_id}','2026-12-02','return',0,'2026-12-02T00:00:00.000Z')"
        ))
        .unwrap();
    assert!(workspace
        .read_gst_document("return-absence")
        .unwrap()
        .is_none());
    workspace.login("cashier-one", LOGIN).unwrap();
    assert!(matches!(
        workspace.read_gst_document("return-absence"),
        Err(StoreError::Forbidden)
    ));
}

#[test]
fn saved_sale_gst_snapshots_use_receipt_not_arbitrary_document_authorization() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    workspace
        .create_staff(
            StaffDetails {
                username: "manager".into(),
                display_name: "Manager".into(),
                role: Role::Manager,
            },
            LOGIN,
        )
        .unwrap();
    workspace
        .save_product_tax(SaveProductTax {
            product_id: "atta".into(),
            expected_revision: 0,
            hsn_sac: "1101".into(),
            classification: "taxable".into(),
            rate_bps: 500,
            cess_bps: 0,
            cess_fixed_paise: 0,
        })
        .unwrap();
    for username in ["cashier-one", "cashier-two"] {
        workspace
            .create_staff(
                StaffDetails {
                    username: username.into(),
                    display_name: username.into(),
                    role: Role::Cashier,
                },
                LOGIN,
            )
            .unwrap();
    }
    workspace.login("cashier-one", LOGIN).unwrap();
    let revision = workspace
        .list_products()
        .unwrap()
        .into_iter()
        .find(|product| product.id == "atta")
        .unwrap()
        .revision;
    workspace
        .post_local_sale(GstSaleRequest {
            operation_id: "cashier-gst-sale".into(),
            lines: vec![BillLine {
                product_id: "atta".into(),
                expected_revision: revision,
                quantity_milli: 1_000,
            }],
            tax_basis_points: 500,
            tender: Tender::Cash,
            customer_id: None,
            place_of_supply: "03".into(),
            counterparty_gstin: String::new(),
            discounts: vec![],
            authorized_by: None,
        })
        .unwrap();
    assert!(workspace
        .read_gst_document("cashier-gst-sale")
        .unwrap()
        .is_some());
    workspace.login("cashier-two", LOGIN).unwrap();
    assert!(matches!(
        workspace.read_gst_document("cashier-gst-sale"),
        Err(StoreError::Forbidden)
    ));
    workspace.login("manager", LOGIN).unwrap();
    assert!(workspace
        .read_gst_document("cashier-gst-sale")
        .unwrap()
        .is_some());
}

#[test]
fn combined_gst_split_returns_purchasing_unknown_cost_and_backup_reconcile() {
    use crate::customers::SaveCustomer;
    use crate::finance::PostExpense;
    use crate::payments::{Action, PaymentPart, Request, ReturnDisposition, ReturnLine};
    use crate::purchasing::{PostPurchaseReturn, PostPurchaseReturnLine, PostSupplierInvoice};

    let (dir, mut w) = open();
    enable_gst(&mut w, "inclusive");
    for (id, rate_bps) in [("atta", 1800), ("milk", 500)] {
        w.save_product_tax(SaveProductTax {
            product_id: id.into(),
            expected_revision: 0,
            hsn_sac: String::new(),
            classification: "taxable".into(),
            rate_bps,
            cess_bps: 0,
            cess_fixed_paise: 0,
        })
        .unwrap();
    }
    w.save_customer(SaveCustomer {
        operation_id: "cust-rec-op".into(),
        id: "cust-rec".into(),
        name: "Reconciliation Customer".into(),
        phone: Some("+91 9876543210".into()),
        credit_limit_paise: Some(100_000),
        credit_days: 30,
        expected_revision: None,
    })
    .unwrap();

    // Known-cost supplier receipt with inter-state GST alongside historical
    // unknown-cost opening stock, followed by a purchase return with GST
    // reversal and supplier cash refund.
    let receipt_id = approved_atta_receipt(&mut w, "vendor-rec", "rec", Some(INTER_SUPPLIER_GSTIN));
    w.post_supplier_invoice(PostSupplierInvoice {
        record_gst: false,
        operation_id: "rec-sinv".into(),
        supplier_id: "vendor-rec".into(),
        receipt_id: Some(receipt_id.clone()),
        reference: "REC-BILL-1".into(),
        total_paise: 17_700,
        due_on: None,
    })
    .unwrap();
    w.record_supplier_tax(SupplierTaxInput {
        invoice_id: "rec-sinv".into(),
        expected_revision: 1,
        supplier_gstin: INTER_SUPPLIER_GSTIN.into(),
        invoice_date: "2026-12-01".into(),
        taxable_paise: 15_000,
        cgst_paise: 0,
        sgst_paise: 0,
        igst_paise: 2_700,
        cess_paise: 0,
        exempt_paise: 0,
        nil_paise: 0,
        zero_rated_paise: 0,
        non_gst_paise: 0,
        itc_eligibility: "unverified".into(),
        reason: "Supplier GST invoice".into(),
    })
    .unwrap();
    w.post_purchase_return(PostPurchaseReturn {
        operation_id: "rec-pret".into(),
        receipt_id,
        disposition: "refund".into(),
        refund_method: Some("cash".into()),
        reason: "Supplier refunded damaged sacks".into(),
        lines: vec![PostPurchaseReturnLine {
            receipt_line: 0,
            product_id: "atta".into(),
            quantity_milli: 2_000,
        }],
    })
    .unwrap();
    let gst_pret = w.read_gst_document("rec-pret").unwrap().unwrap();
    assert_eq!(gst_pret.kind, "purchase_return");
    assert_eq!(gst_pret.taxable_paise, 6_000);
    assert_eq!(gst_pret.igst_paise, 1_080);

    // Discounted inclusive mixed-rate split cash + credit sale through the
    // reviewed production staging boundary.
    let products = w.list_products().unwrap();
    let atta_rev = products.iter().find(|p| p.id == "atta").unwrap().revision;
    let milk_rev = products.iter().find(|p| p.id == "milk").unwrap().revision;
    let owner_id = w.local_session().unwrap().principal.id;
    let mut invoice_req = PostInvoice {
        operation_id: "rec-split-sale".into(),
        lines: vec![
            BillLine {
                product_id: "atta".into(),
                expected_revision: atta_rev,
                quantity_milli: 1_000,
            },
            BillLine {
                product_id: "milk".into(),
                expected_revision: milk_rev,
                quantity_milli: 1_000,
            },
        ],
        tax_basis_points: 0,
        tender: Tender::Retail,
        customer_id: Some("cust-rec".into()),
        discounts: vec![DiscountInput {
            line_index: None,
            kind: "invoice_fixed".into(),
            basis_points: None,
            amount_paise: Some(2_600),
            reason: "Combined reconciliation discount".into(),
        }],
        authorized_by: Some(owner_id),
        expected_total_paise: None,
        review_digest: None,
    };
    let sale_quote = w.quote_invoice(&invoice_req).unwrap();
    assert_eq!(sale_quote.total_paise, 48_000);
    invoice_req.expected_total_paise = Some(sale_quote.total_paise);
    invoice_req.review_digest = Some(sale_quote.review_digest);
    let sale_retail = Request {
        operation_id: "rec-split-sale".into(),
        action: Action::Sale {
            invoice: invoice_req,
            payments: vec![
                PaymentPart {
                    id: "rec-pay-cash".into(),
                    method: "cash".into(),
                    amount_paise: 28_000,
                    reference: String::new(),
                },
                PaymentPart {
                    id: "rec-pay-credit".into(),
                    method: "credit".into(),
                    amount_paise: 20_000,
                    reference: String::new(),
                },
            ],
        },
    };
    w.prepare_reviewed_retail(sale_retail.clone()).unwrap();
    w.post_retail(sale_retail).unwrap();
    w.clear_retail("rec-split-sale", true).unwrap();

    // Repeated partial sales returns across both mixed-rate lines.
    for (op_id, line_index, qty) in [("rec-sret-1", 1, 500), ("rec-sret-2", 0, 400)] {
        let lines = vec![ReturnLine {
            line_index,
            quantity_milli: qty,
            disposition: ReturnDisposition::Sellable,
        }];
        let q = w.quote_retail_return("rec-split-sale", &lines).unwrap();
        let ret_req = Request {
            operation_id: op_id.into(),
            action: Action::Return {
                invoice_id: "rec-split-sale".into(),
                expected_revision: q.revision,
                lines,
                refunds: q.suggested_refunds,
                reason: "Repeated partial return".into(),
                review_digest: Some(q.review_digest),
            },
        };
        w.prepare_reviewed_retail(ret_req.clone()).unwrap();
        w.post_retail(ret_req).unwrap();
        w.clear_retail(op_id, true).unwrap();
    }

    let gst_sale = w.read_gst_document("rec-split-sale").unwrap().unwrap();
    let gst_ret_1 = w.read_gst_document("rec-sret-1").unwrap().unwrap();
    let gst_ret_2 = w.read_gst_document("rec-sret-2").unwrap().unwrap();
    assert!(gst_sale.components_known && gst_ret_1.components_known && gst_ret_2.components_known);
    assert_eq!(gst_sale.discount_paise, 2_600);

    let from = "2020-01-01";
    let to = "2099-12-31";
    let rec_before = w.finance_reconciliation(from, to).unwrap();
    let val_before = w.finance_inventory_valuation(to).unwrap();
    assert_eq!(rec_before.unbalanced_operations, 0);
    assert_eq!(rec_before.cash_difference_paise, "0");
    assert_eq!(rec_before.inventory_difference_paise, "0");
    assert_eq!(rec_before.receivables_difference_paise, "0");
    assert_eq!(rec_before.payables_difference_paise, "0");
    assert_eq!(val_before.drift_products, 0);
    assert_ne!(val_before.unknown_cost_milli, "0");

    // Full encrypted backup and restore must preserve every ledger, GST
    // reversal and inventory balance identically in integer paise.
    let backup = dir.path().join("reconcile.sornio-backup");
    let safety = dir.path().join("safety");
    std::fs::create_dir_all(&safety).unwrap();
    let recovery = "Distinct reconciliation recovery passphrase 2026";
    let exported = w.export_backup(&backup, LOGIN, recovery).unwrap();
    w.post_expense(PostExpense {
        operation_id: "rec-post-backup-exp".into(),
        expense_date: "2026-12-03".into(),
        category: "electricity".into(),
        amount_paise: 4_200,
        description: "Post-backup expense".into(),
        payment_method: "bank".into(),
        reference: None,
        attachment_reference: None,
        attachment_note: None,
        authorized_by: None,
    })
    .unwrap();
    let preview = w.preview_backup(&backup, LOGIN, recovery, LOGIN).unwrap();
    assert_eq!(preview.backup_id, exported.backup_id);
    let confirm = preview.confirmation.clone();
    w.restore_backup(&backup, &safety, LOGIN, recovery, LOGIN, &preview, &confirm)
        .unwrap();
    w.login("owner", LOGIN).unwrap();

    let before_sub = rec_before.inventory_subledger_paise;
    let before_sup = rec_before.supplier_balances_paise;
    let rec_after = w.finance_reconciliation(from, to).unwrap();
    let val_after = w.finance_inventory_valuation(to).unwrap();
    assert_eq!(rec_after.unbalanced_operations, 0);
    assert_eq!(rec_after.cash_difference_paise, "0");
    assert_eq!(rec_after.inventory_difference_paise, "0");
    assert_eq!(rec_after.inventory_subledger_paise, before_sub);
    assert_eq!(rec_after.receivables_difference_paise, "0");
    assert_eq!(rec_after.payables_difference_paise, "0");
    assert_eq!(rec_after.supplier_balances_paise, before_sup);
    assert_eq!(val_after.total_value_paise, val_before.total_value_paise);
    assert_eq!(val_after.unknown_cost_milli, val_before.unknown_cost_milli);
    let sale_doc = w.read_gst_document("rec-split-sale").unwrap().unwrap();
    let ret1_doc = w.read_gst_document("rec-sret-1").unwrap().unwrap();
    let ret2_doc = w.read_gst_document("rec-sret-2").unwrap().unwrap();
    let pret_doc = w.read_gst_document("rec-pret").unwrap().unwrap();
    assert_eq!(sale_doc, gst_sale);
    assert_eq!(ret1_doc, gst_ret_1);
    assert_eq!(ret2_doc, gst_ret_2);
    assert_eq!(pret_doc, gst_pret);
}

#[test]
fn purchase_return_gst_ledgers_weighted_avg_replay_and_restore() {
    use crate::purchasing::{
        CreatePurchaseOrder, DecidePurchaseOrder, GoodsReceiptLineInput, PostGoodsReceipt,
        PostPurchaseReturn, PostPurchaseReturnLine, PostSupplierInvoice, PostSupplierPayment,
        PurchaseOrderLineInput, SaveSupplier, TransitionPurchaseOrder,
    };

    let (dir, mut w) = open();
    enable_gst(&mut w, "exclusive");
    w.add_product(AddProduct {
        operation_id: "rice".into(),
        name: "Basmati Rice".into(),
        sku: "RICE-1".into(),
        unit: "kg".into(),
        unit_price_paise: 5_000,
        opening_stock_milli: 0,
        ..Default::default()
    })
    .unwrap();
    w.acknowledge_inventory("rice").unwrap();
    w.save_supplier(SaveSupplier {
        operation_id: "save-va".into(),
        id: "vendor-a".into(),
        name: "Vendor A".into(),
        phone: None,
        gstin: Some(INTER_SUPPLIER_GSTIN.into()),
        address: None,
        payment_terms_days: 15,
        notes: String::new(),
        archived: false,
        expected_revision: None,
    })
    .unwrap();

    // Receipt 1: 10 units @ 1,000 paise = 10,000 goods + 1,800 IGST = 11,800 total.
    let po1 = w
        .create_purchase_order(CreatePurchaseOrder {
            operation_id: "va-po1".into(),
            supplier_id: "vendor-a".into(),
            note: "Batch 1".into(),
            lines: vec![PurchaseOrderLineInput {
                product_id: "rice".into(),
                quantity_milli: 10_000,
                unit_cost_paise: 1_000,
                tax_bps: Some(0),
            }],
        })
        .unwrap();
    let po1 = w
        .submit_purchase_order(TransitionPurchaseOrder {
            operation_id: "va-po1-sub".into(),
            id: po1.id,
            expected_revision: po1.revision,
            reason: None,
        })
        .unwrap();
    w.decide_purchase_order(DecidePurchaseOrder {
        operation_id: "va-po1-app".into(),
        id: po1.id.clone(),
        expected_revision: po1.revision,
        decision: "approve".into(),
        reason: None,
    })
    .unwrap();
    let rcpt1 = w
        .post_goods_receipt(PostGoodsReceipt {
            operation_id: "va-rcpt1".into(),
            order_id: po1.id,
            reference: Some("R1".into()),
            note: "Batch 1 receipt".into(),
            lines: vec![GoodsReceiptLineInput {
                line_index: 0,
                product_id: "rice".into(),
                quantity_milli: 10_000,
                damaged_milli: None,
                note: None,
            }],
        })
        .unwrap();
    w.post_supplier_invoice(PostSupplierInvoice {
        record_gst: true,
        operation_id: "va-inv1".into(),
        supplier_id: "vendor-a".into(),
        receipt_id: Some(rcpt1.id.clone()),
        reference: "VA-INV-1".into(),
        total_paise: 11_800,
        due_on: None,
    })
    .unwrap();
    assert_eq!(
        w.list_supplier_invoice_tax("vendor-a").unwrap()[0].tax_status,
        "pending"
    );
    drop(w);
    let mut w = Workspace::new(Store::open(&dir.path().join("shop.db"), KEY).unwrap());
    w.unlock(LOGIN).unwrap();
    assert_eq!(
        w.list_supplier_invoice_tax("vendor-a").unwrap()[0].id,
        "va-inv1"
    );
    assert_eq!(
        w.list_supplier_invoice_tax("vendor-a").unwrap()[0].tax_status,
        "pending"
    );
    let attempt = PostPurchaseReturn {
        operation_id: "va-pending-return".into(),
        receipt_id: rcpt1.id.clone(),
        disposition: "supplier_credit".into(),
        refund_method: None,
        reason: "Pending invoice tax".into(),
        lines: vec![PostPurchaseReturnLine {
            receipt_line: 0,
            product_id: "rice".into(),
            quantity_milli: 1_000,
        }],
    };
    assert!(matches!(
        w.post_purchase_return(attempt),
        Err(StoreError::SupplierTaxPending)
    ));
    assert!(w.list_purchase_returns("vendor-a").unwrap().is_empty());
    let tax = SupplierTaxInput {
        invoice_id: "va-inv1".into(),
        expected_revision: 1,
        supplier_gstin: INTER_SUPPLIER_GSTIN.into(),
        invoice_date: "2026-12-01".into(),
        taxable_paise: 10_000,
        cgst_paise: 0,
        sgst_paise: 0,
        igst_paise: 1_800,
        cess_paise: 0,
        exempt_paise: 0,
        nil_paise: 0,
        zero_rated_paise: 0,
        non_gst_paise: 0,
        itc_eligibility: "unverified".into(),
        reason: "Batch 1 GST".into(),
    };
    let saved = w.record_supplier_tax(tax.clone()).unwrap();
    assert_eq!(w.record_supplier_tax(tax.clone()).unwrap(), saved);
    let mut conflicting = tax;
    conflicting.reason = "Different acknowledgement".into();
    assert!(matches!(
        w.record_supplier_tax(conflicting),
        Err(StoreError::OperationConflict)
    ));
    assert_eq!(
        w.list_supplier_invoice_tax("vendor-a").unwrap()[0].tax_status,
        "recorded"
    );

    // Partial supplier payment of 5,000 paise before return.
    w.post_supplier_payment(PostSupplierPayment {
        operation_id: "va-pay1".into(),
        supplier_id: "vendor-a".into(),
        invoice_id: Some("va-inv1".into()),
        method: "cash".into(),
        amount_paise: 5_000,
        reference: "PAY-1".into(),
        paid_on: None,
    })
    .unwrap();

    // First partial return: 4 units, supplier_credit -> 4,000 goods + 720 IGST = 4,720 relief.
    // Carrying value relieved is also 4 * 1,180 = 4,720, so purchase_variance MUST be 0.
    let ret1_req = PostPurchaseReturn {
        operation_id: "va-ret1".into(),
        receipt_id: rcpt1.id.clone(),
        disposition: "supplier_credit".into(),
        refund_method: None,
        reason: "Partial credit return".into(),
        lines: vec![PostPurchaseReturnLine {
            receipt_line: 0,
            product_id: "rice".into(),
            quantity_milli: 4_000,
        }],
    };
    let ret1 = w.post_purchase_return(ret1_req.clone()).unwrap();
    // Exact operation replay must be idempotent and never duplicate tax relief or journal legs.
    let ret1_replay = w.post_purchase_return(ret1_req).unwrap();
    assert_eq!(ret1.id, ret1_replay.id);
    assert_eq!(ret1.total_paise, ret1_replay.total_paise);

    let from = "2000-01-01";
    let to = "2099-12-31";
    let profit1 = w.finance_profit(from, to).unwrap();
    assert_eq!(profit1.operating_profit_paise, "0");
    assert_eq!(profit1.other_income_paise, "0");
    assert_eq!(profit1.other_expenses_paise, "0");
    assert_eq!(profit1.net_profit_paise, "0");
    let rec1 = w.finance_reconciliation(from, to).unwrap();
    assert_eq!(rec1.unbalanced_operations, 0);
    assert_eq!(rec1.inventory_difference_paise, "0");
    assert_eq!(rec1.payables_difference_paise, "0");
    assert_eq!(rec1.cash_difference_paise, "0");
    assert_eq!(rec1.inventory_subledger_paise, "7080");
    assert_eq!(rec1.supplier_balances_paise, "2080");
    let gst_ret1 = w.read_gst_document("va-ret1").unwrap().unwrap();
    assert_eq!(gst_ret1.taxable_paise, 4_000);
    assert_eq!(gst_ret1.igst_paise, 720);

    // Batch 2 at a higher unit cost (6 units @ 2,000 + 18% IGST = 14,160) so weighted-average
    // carrying cost becomes (7,080 + 14,160) / 12 = 1,770 paise/unit.
    let po2 = w
        .create_purchase_order(CreatePurchaseOrder {
            operation_id: "va-po2".into(),
            supplier_id: "vendor-a".into(),
            note: "Batch 2".into(),
            lines: vec![PurchaseOrderLineInput {
                product_id: "rice".into(),
                quantity_milli: 6_000,
                unit_cost_paise: 2_000,
                tax_bps: Some(0),
            }],
        })
        .unwrap();
    let po2 = w
        .submit_purchase_order(TransitionPurchaseOrder {
            operation_id: "va-po2-sub".into(),
            id: po2.id,
            expected_revision: po2.revision,
            reason: None,
        })
        .unwrap();
    w.decide_purchase_order(DecidePurchaseOrder {
        operation_id: "va-po2-app".into(),
        id: po2.id.clone(),
        expected_revision: po2.revision,
        decision: "approve".into(),
        reason: None,
    })
    .unwrap();
    let rcpt2 = w
        .post_goods_receipt(PostGoodsReceipt {
            operation_id: "va-rcpt2".into(),
            order_id: po2.id,
            reference: Some("R2".into()),
            note: "Batch 2 receipt".into(),
            lines: vec![GoodsReceiptLineInput {
                line_index: 0,
                product_id: "rice".into(),
                quantity_milli: 6_000,
                damaged_milli: None,
                note: None,
            }],
        })
        .unwrap();
    w.post_supplier_invoice(PostSupplierInvoice {
        record_gst: false,
        operation_id: "va-inv2".into(),
        supplier_id: "vendor-a".into(),
        receipt_id: Some(rcpt2.id),
        reference: "VA-INV-2".into(),
        total_paise: 14_160,
        due_on: None,
    })
    .unwrap();
    w.record_supplier_tax(SupplierTaxInput {
        invoice_id: "va-inv2".into(),
        expected_revision: 1,
        supplier_gstin: INTER_SUPPLIER_GSTIN.into(),
        invoice_date: "2026-12-02".into(),
        taxable_paise: 12_000,
        cgst_paise: 0,
        sgst_paise: 0,
        igst_paise: 2_160,
        cess_paise: 0,
        exempt_paise: 0,
        nil_paise: 0,
        zero_rated_paise: 0,
        non_gst_paise: 0,
        itc_eligibility: "unverified".into(),
        reason: "Batch 2 GST".into(),
    })
    .unwrap();

    // Second partial return from Receipt 1 (2 units, cash refund):
    // Supplier refund = 2,000 goods + 360 IGST = 2,360.
    // Weighted-average carrying value relieved = 2 * 1,770 = 3,540.
    // Economic purchase variance = 3,540 - 2,360 = 1,180 unfavorable (other_expenses).
    w.post_purchase_return(PostPurchaseReturn {
        operation_id: "va-ret2".into(),
        receipt_id: rcpt1.id,
        disposition: "refund".into(),
        refund_method: Some("cash".into()),
        reason: "Cash refund at weighted average".into(),
        lines: vec![PostPurchaseReturnLine {
            receipt_line: 0,
            product_id: "rice".into(),
            quantity_milli: 2_000,
        }],
    })
    .unwrap();

    let profit2 = w.finance_profit(from, to).unwrap();
    assert_eq!(profit2.operating_profit_paise, "0");
    assert_eq!(profit2.other_income_paise, "0");
    assert_eq!(profit2.other_expenses_paise, "1180");
    assert_eq!(profit2.net_profit_paise, "-1180");
    let rec2 = w.finance_reconciliation(from, to).unwrap();
    assert_eq!(rec2.unbalanced_operations, 0);
    assert_eq!(rec2.inventory_difference_paise, "0");
    assert_eq!(rec2.payables_difference_paise, "0");
    assert_eq!(rec2.cash_difference_paise, "0");
    assert_eq!(rec2.inventory_subledger_paise, "17700");

    // Backup and restore must preserve exact ledger balances and reconciliation.
    let backup = dir.path().join("pret-accounting.sornio-backup");
    let safety = dir.path().join("pret-safety");
    std::fs::create_dir_all(&safety).unwrap();
    let recovery = "Purchase return accounting recovery 2026";
    w.export_backup(&backup, LOGIN, recovery).unwrap();
    let preview = w.preview_backup(&backup, LOGIN, recovery, LOGIN).unwrap();
    let confirm = preview.confirmation.clone();
    w.restore_backup(&backup, &safety, LOGIN, recovery, LOGIN, &preview, &confirm)
        .unwrap();
    w.login("owner", LOGIN).unwrap();

    let profit_after = w.finance_profit(from, to).unwrap();
    let rec_after = w.finance_reconciliation(from, to).unwrap();
    assert_eq!(profit_after.other_expenses_paise, "1180");
    assert_eq!(profit_after.net_profit_paise, "-1180");
    assert_eq!(rec_after.unbalanced_operations, 0);
    assert_eq!(rec_after.inventory_difference_paise, "0");
    assert_eq!(rec_after.inventory_subledger_paise, "17700");
    assert_eq!(rec_after.payables_difference_paise, "0");
    assert_eq!(rec_after.cash_difference_paise, "0");
}

#[test]
fn shop_gst_defaults_override_the_legacy_scalar_and_allow_zero() {
    let (_dir, mut workspace) = open();
    let mut config = SaveGstConfig {
        expected_revision: 1,
        enabled: true,
        pricing_mode: "exclusive".into(),
        default_rate_bps: 500,
        default_cess_bps: 100,
        default_cess_fixed_paise: 25,
    };
    workspace.save_gst_config(config.clone()).unwrap();
    assert!(matches!(
        workspace.save_gst_config(config.clone()),
        Err(StoreError::RevisionConflict)
    ));
    let request = PostInvoice {
        operation_id: "inherit".into(),
        lines: vec![BillLine {
            product_id: "atta".into(),
            expected_revision: 1,
            quantity_milli: 1000,
        }],
        tax_basis_points: 1200,
        tender: Tender::Cash,
        customer_id: None,
        discounts: vec![],
        authorized_by: None,
        expected_total_paise: None,
        review_digest: None,
    };
    let quote = workspace.quote_invoice(&request).unwrap();
    assert_eq!(quote.tax_paise, 2_250 + 450 + 25);
    config.expected_revision = 2;
    config.default_rate_bps = 0;
    config.default_cess_bps = 0;
    config.default_cess_fixed_paise = 0;
    workspace.save_gst_config(config.clone()).unwrap();
    assert_eq!(workspace.quote_invoice(&request).unwrap().tax_paise, 0);
    config.expected_revision = 3;
    config.enabled = false;
    workspace.save_gst_config(config).unwrap();
    assert_eq!(workspace.quote_invoice(&request).unwrap().tax_paise, 5_400);
}

#[test]
fn r22_exclusive_discounted_split_sale_and_partial_return_match_independent_paise() {
    use crate::customers::SaveCustomer;
    use crate::payments::{Action, PaymentPart, Request, ReturnDisposition, ReturnLine};

    let (dir, mut w) = open();
    w.save_gst_config(SaveGstConfig {
        expected_revision: 1,
        enabled: true,
        pricing_mode: "exclusive".into(),
        default_rate_bps: 500,
        default_cess_bps: 0,
        default_cess_fixed_paise: 0,
    })
    .unwrap();
    for (id, sale, cost) in [("r22-p1", 10_000, 3_000), ("r22-p2", 20_000, 6_000)] {
        w.add_product(AddProduct {
            operation_id: id.into(),
            name: id.into(),
            sku: id.into(),
            unit: "pcs".into(),
            unit_price_paise: sale,
            opening_stock_milli: 2_000,
            purchase_price_paise: Some(cost),
            ..Default::default()
        })
        .unwrap();
        w.acknowledge_inventory(id).unwrap();
    }
    let override_rate = |revision, rate| SaveProductTax {
        product_id: "r22-p1".into(),
        expected_revision: revision,
        hsn_sac: "1006".into(),
        classification: "taxable".into(),
        rate_bps: rate,
        cess_bps: 0,
        cess_fixed_paise: 0,
    };
    let saved_override = w.save_product_tax(override_rate(0, 1200)).unwrap();
    w.save_customer(SaveCustomer {
        operation_id: "r22-customer-create".into(),
        id: "r22-customer".into(),
        name: "Synthetic R22 customer".into(),
        phone: None,
        credit_limit_paise: Some(50_000),
        credit_days: 30,
        expected_revision: None,
    })
    .unwrap();
    let products = w.list_products().unwrap();
    let lines = ["r22-p1", "r22-p2"]
        .iter()
        .map(|id| BillLine {
            product_id: (*id).into(),
            expected_revision: products.iter().find(|p| p.id == *id).unwrap().revision,
            quantity_milli: 1_000,
        })
        .collect();
    let mut invoice = PostInvoice {
        operation_id: "r22-sale".into(),
        lines,
        tax_basis_points: 0,
        tender: Tender::Retail,
        customer_id: Some("r22-customer".into()),
        discounts: vec![DiscountInput {
            line_index: None,
            kind: "invoice_fixed".into(),
            basis_points: None,
            amount_paise: Some(300),
            reason: "Synthetic R22 test discount".into(),
        }],
        authorized_by: None,
        expected_total_paise: None,
        review_digest: None,
    };
    let quote = w.quote_invoice(&invoice).unwrap();
    assert_eq!((quote.subtotal_paise, quote.total_paise), (29_700, 31_878));
    invoice.expected_total_paise = Some(quote.total_paise);
    invoice.review_digest = Some(quote.review_digest);
    let sale = Request {
        operation_id: "r22-sale".into(),
        action: Action::Sale {
            invoice,
            payments: [("cash", 12_000), ("upi", 10_000), ("credit", 9_878)]
                .iter()
                .map(|(method, paise)| PaymentPart {
                    id: format!("r22-{method}"),
                    method: (*method).into(),
                    amount_paise: *paise,
                    reference: if *method == "upi" {
                        "R22-SYNTHETIC".into()
                    } else {
                        String::new()
                    },
                })
                .collect(),
        },
    };
    w.prepare_reviewed_retail(sale.clone()).unwrap();
    w.post_retail(sale).unwrap();
    w.clear_retail("r22-sale", true).unwrap();
    let document = w.read_gst_document("r22-sale").unwrap().unwrap();
    assert_eq!(
        (
            document.discount_paise,
            document.taxable_paise,
            document.cgst_paise,
            document.sgst_paise,
            document.gross_paise
        ),
        (300, 29_700, 1_089, 1_089, 31_878)
    );
    assert_eq!(
        document
            .lines
            .iter()
            .map(|line| line.shelf_paise)
            .sum::<i64>(),
        30_000
    );
    assert_eq!(
        document
            .lines
            .iter()
            .map(|l| (l.rate_bps, l.discount_paise))
            .collect::<Vec<_>>(),
        [(1_200, 100), (500, 200)]
    );
    w.save_product_tax(override_rate(saved_override.revision, 1800))
        .unwrap();
    let lines = vec![ReturnLine {
        line_index: 0,
        quantity_milli: 500,
        disposition: ReturnDisposition::Sellable,
    }];
    let quote = w.quote_retail_return("r22-sale", &lines).unwrap();
    assert_eq!(
        (quote.subtotal_paise, quote.tax_paise, quote.total_paise),
        (4_950, 594, 5_544)
    );
    let request = Request {
        operation_id: "r22-return".into(),
        action: Action::Return {
            invoice_id: "r22-sale".into(),
            expected_revision: quote.revision,
            lines,
            refunds: quote.suggested_refunds,
            reason: "Synthetic R22 return".into(),
            review_digest: Some(quote.review_digest),
        },
    };
    w.prepare_reviewed_retail(request.clone()).unwrap();
    w.post_retail(request).unwrap();
    w.clear_retail("r22-return", true).unwrap();
    drop(w);
    let mut w = Workspace::new(Store::open(&dir.path().join("shop.db"), KEY).unwrap());
    w.unlock(LOGIN).unwrap();
    let historical = w.read_gst_document("r22-sale").unwrap().unwrap();
    assert_eq!(historical, document);
    let returned = w.read_gst_document("r22-return").unwrap().unwrap();
    assert_eq!(
        (
            returned.taxable_paise,
            returned.cgst_paise,
            returned.sgst_paise,
            returned.gross_paise
        ),
        (4_950, 297, 297, 5_544)
    );
    let products = w.list_products().unwrap();
    assert_eq!(
        products
            .iter()
            .find(|p| p.id == "r22-p1")
            .unwrap()
            .stock_milli,
        1500
    );
    assert_eq!(
        products
            .iter()
            .find(|p| p.id == "r22-p2")
            .unwrap()
            .stock_milli,
        1000
    );
}

#[test]
fn r22_supplier_gst_credit_retains_capitalized_cost_and_balances_payable() {
    use crate::purchasing::{
        CreatePurchaseOrder, DecidePurchaseOrder, GoodsReceiptLineInput, PostGoodsReceipt,
        PostPurchaseReturn, PostPurchaseReturnLine, PostSupplierInvoice, PostSupplierPayment,
        PurchaseOrderLineInput, SaveSupplier, TransitionPurchaseOrder,
    };
    let (dir, mut w) = open();
    w.add_product(AddProduct {
        operation_id: "r22-vendor-item".into(),
        name: "Supplier item".into(),
        sku: "R22-VENDOR".into(),
        unit: "pcs".into(),
        unit_price_paise: 8_000,
        ..Default::default()
    })
    .unwrap();
    w.acknowledge_inventory("r22-vendor-item").unwrap();
    w.save_supplier(SaveSupplier {
        operation_id: "r22-vendor-create".into(),
        id: "r22-vendor".into(),
        name: "Synthetic R22 supplier".into(),
        phone: None,
        gstin: Some(SUPPLIER_GSTIN.into()),
        address: None,
        payment_terms_days: 30,
        notes: String::new(),
        archived: false,
        expected_revision: None,
    })
    .unwrap();
    let order = w
        .create_purchase_order(CreatePurchaseOrder {
            operation_id: "r22-po".into(),
            supplier_id: "r22-vendor".into(),
            note: String::new(),
            lines: vec![PurchaseOrderLineInput {
                product_id: "r22-vendor-item".into(),
                quantity_milli: 2_000,
                unit_cost_paise: 5_000,
                tax_bps: Some(0),
            }],
        })
        .unwrap();
    let order = w
        .submit_purchase_order(TransitionPurchaseOrder {
            operation_id: "r22-submit".into(),
            id: order.id,
            expected_revision: order.revision,
            reason: None,
        })
        .unwrap();
    w.decide_purchase_order(DecidePurchaseOrder {
        operation_id: "r22-approve".into(),
        id: order.id.clone(),
        expected_revision: order.revision,
        decision: "approve".into(),
        reason: None,
    })
    .unwrap();
    let goods = w
        .post_goods_receipt(PostGoodsReceipt {
            operation_id: "r22-goods".into(),
            order_id: order.id,
            reference: None,
            note: String::new(),
            lines: vec![GoodsReceiptLineInput {
                line_index: 0,
                product_id: "r22-vendor-item".into(),
                quantity_milli: 2_000,
                damaged_milli: None,
                note: None,
            }],
        })
        .unwrap();
    assert_eq!(goods.goods_total_paise, 10_000);
    let invoice = w
        .post_supplier_invoice(PostSupplierInvoice {
            operation_id: "r22-supplier-invoice".into(),
            supplier_id: "r22-vendor".into(),
            receipt_id: Some(goods.id.clone()),
            reference: "R22-invoice".into(),
            total_paise: 11_800,
            due_on: None,
            record_gst: true,
        })
        .unwrap();
    let document = w
        .record_supplier_tax(SupplierTaxInput {
            invoice_id: invoice.id.clone(),
            expected_revision: 1,
            supplier_gstin: SUPPLIER_GSTIN.into(),
            invoice_date: "2026-12-01".into(),
            taxable_paise: 10_000,
            cgst_paise: 0,
            sgst_paise: 0,
            igst_paise: 1_800,
            cess_paise: 0,
            exempt_paise: 0,
            nil_paise: 0,
            zero_rated_paise: 0,
            non_gst_paise: 0,
            itc_eligibility: "unverified".into(),
            reason: String::new(),
        })
        .unwrap();
    assert_eq!((document.igst_paise, document.gross_paise), (1_800, 11_800));
    let payment = w
        .post_supplier_payment(PostSupplierPayment {
            operation_id: "r22-pay".into(),
            supplier_id: "r22-vendor".into(),
            invoice_id: Some(invoice.id),
            method: "bank".into(),
            amount_paise: 4_000,
            reference: "R22-bank".into(),
            paid_on: None,
        })
        .unwrap();
    assert_eq!(payment.balance_paise, "7800");
    let returned = w
        .post_purchase_return(PostPurchaseReturn {
            operation_id: "r22-vendor-return".into(),
            receipt_id: goods.id,
            disposition: "supplier_credit".into(),
            refund_method: None,
            reason: "Synthetic credit".into(),
            lines: vec![PostPurchaseReturnLine {
                receipt_line: 0,
                product_id: "r22-vendor-item".into(),
                quantity_milli: 500,
            }],
        })
        .unwrap();
    assert_eq!(returned.total_paise, 2_500);
    drop(w);
    let mut w = Workspace::new(Store::open(&dir.path().join("shop.db"), KEY).unwrap());
    w.unlock(LOGIN).unwrap();
    let document = w.read_gst_document(&returned.id).unwrap().unwrap();
    assert_eq!((document.igst_paise, document.gross_paise), (450, 2_950));
    assert_eq!(
        w.supplier_statement("r22-vendor", 0, None)
            .unwrap()
            .closing_balance_paise,
        "4850"
    );
    let inventory = w.finance_inventory_valuation("2099-12-31").unwrap();
    let item = inventory
        .rows
        .iter()
        .find(|item| item.product_id == "r22-vendor-item")
        .unwrap();
    assert_eq!(
        (item.on_hand_milli, item.value_paise.as_str()),
        (1_500, "8850")
    );
    let history = w
        .finance_inventory_history("r22-vendor-item", "2000-01-01", "2099-12-31")
        .unwrap();
    let return_key = format!("purchase-return:{}", returned.id);
    let cost_event = history
        .iter()
        .find(|event| event.operation_id == return_key)
        .unwrap();
    assert_eq!(cost_event.quantity_milli, -500);
    assert_eq!(document.gross_paise + cost_event.value_paise, 0);
    let finance = w
        .finance_reconciliation("2000-01-01", "2099-12-31")
        .unwrap();
    assert_eq!(finance.unbalanced_operations, 0);
    assert_eq!(finance.payables_difference_paise, "0");
    assert_eq!(finance.inventory_difference_paise, "0");
}

#[test]
fn cashier_state_exposes_gst_pricing_mode_to_sell_only_roles() {
    let (_dir, mut workspace) = open();
    let initial = workspace.cashier_state().unwrap();
    assert!(!initial.gst_enabled);
    assert_eq!(initial.pricing_mode, "exclusive");

    enable_gst(&mut workspace, "inclusive");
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
    // Cashier has Sell + View but NOT Reports: read_gst_config is forbidden,
    // while cashier_state must still report inclusive pricing for display.
    assert!(matches!(
        workspace.read_gst_config(),
        Err(StoreError::Forbidden)
    ));
    let state = workspace.cashier_state().unwrap();
    assert!(state.gst_enabled);
    assert_eq!(state.pricing_mode, "inclusive");
    assert!(!state.reports_allowed);
}

#[test]
fn gst_report_and_export_refuse_impossible_or_ambiguous_dates() {
    let (_dir, mut workspace) = open();
    enable_gst(&mut workspace, "exclusive");
    for bad in [
        "2026-02-31",
        "2026-13-01",
        "2026-2-01",
        "2026-00-10",
        "2026-1-01",
    ] {
        assert!(
            matches!(
                workspace.gst_report(bad, bad),
                Err(StoreError::InvalidReport)
            ),
            "gst_report accepted {bad}"
        );
        assert!(
            matches!(
                workspace.gst_report("2026-01-01", bad),
                Err(StoreError::InvalidReport)
            ),
            "gst_report accepted {bad} as an end date"
        );
        assert!(
            matches!(
                workspace.finance_export("gst", bad, bad),
                Err(StoreError::InvalidReport)
            ),
            "the gst export accepted {bad}"
        );
    }
    assert!(matches!(
        workspace.gst_report("2026-12-02", "2026-12-01"),
        Err(StoreError::InvalidReport)
    ));
    let _ = workspace.gst_report("2024-02-29", "2024-02-29").unwrap();
    let _ = workspace
        .finance_export("gst", "2026-12-01", "2026-12-31")
        .unwrap();
}
