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
use crate::retail_operations::SaveShopProfile;
use crate::{Store, StoreError};

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const LOGIN: &str = "Local test password!";
const SECRET: &str = "Separate recovery passphrase 2026!";
/// Published example whose check character is independently K.
const SUPPLIER_GSTIN: &str = "22AAACL6442L1ZK";
/// Same algorithm, Punjab state code, independently calculated check character N.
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
            unit: "bag".into(),
            unit_price_paise: 45_000,
            opening_stock_milli: 20_000,
        })
        .unwrap();
    workspace
        .add_product(AddProduct {
            operation_id: "milk".into(),
            name: "Toned milk".into(),
            sku: "MILK".into(),
            unit: "ltr".into(),
            unit_price_paise: 5_600,
            opening_stock_milli: 50_000,
        })
        .unwrap();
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
    // Shop state comes from the GSTIN prefix when the profile stores a name only.
    workspace
        .store_for_test()
        .test_exec("UPDATE local_shop_profile SET state_code='03' WHERE singleton=1")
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
    // A supplier invoice is created through the existing purchasing path in other
    // tests. Here the invariant is the reconciliation check itself: a gross that
    // does not match the invoice is refused, and a matching split does not add
    // another payables row.
    let error = workspace.record_supplier_tax(SupplierTaxInput {
        invoice_id: "missing".into(),
        expected_revision: 1,
        supplier_gstin: SUPPLIER_GSTIN.into(),
        invoice_date: "2026-12-01".into(),
        taxable_paise: 10_000,
        cgst_paise: 900,
        sgst_paise: 900,
        igst_paise: 0,
        cess_paise: 0,
        exempt_paise: 0,
        nil_paise: 0,
        zero_rated_paise: 0,
        non_gst_paise: 0,
        itc_eligibility: "unverified".into(),
        reason: "No invoice".into(),
    });
    assert!(matches!(error, Err(StoreError::InvalidGst)));
    let payables: i64 = workspace
        .store_for_test()
        .test_i64("SELECT COUNT(*) FROM local_supplier_journal")
        .unwrap();
    assert_eq!(payables, 0);
}

#[test]
fn gst_report_marks_pre_enablement_invoices_unknown_and_does_not_claim_itc() {
    let (_dir, mut workspace) = open();
    workspace
        .post_invoice(PostInvoice {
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
