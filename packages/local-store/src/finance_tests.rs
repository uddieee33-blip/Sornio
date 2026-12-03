//! R08 finance regressions. Every test uses a real encrypted SQLite file, the
//! same way the rest of the store's reliability suites do, so the append-only
//! triggers, the check constraints and the migration chain are all exercised.
use super::*;
use crate::{
    access::Workspace,
    billing::{BillLine, PostInvoice, Tender},
    catalog::{AddProduct, AdjustStock},
    identity::{Role, StaffDetails},
};
use rusqlite::Connection;

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const PASSWORD: &str = "Synthetic finance review password";
const DAY: &str = "2026-05-04";

/// One authenticated workspace, kept as a `Workspace` so every call goes
/// through the permission boundary the IPC layer uses.
fn workspace(path: &std::path::Path) -> Workspace {
    let mut w = Workspace::new(Store::open(path, KEY).unwrap());
    w.setup(PASSWORD).unwrap();
    w
}

fn item() -> AddProduct {
    AddProduct {
        operation_id: "rice".into(),
        name: "Rice".into(),
        sku: "RICE".into(),
        unit: "kg".into(),
        unit_price_paise: 4250,
        opening_stock_milli: 10_000,
        ..Default::default()
    }
}

fn expense(operation_id: &str, amount_paise: i64, method: &str) -> PostExpense {
    PostExpense {
        operation_id: operation_id.into(),
        expense_date: DAY.into(),
        category: "electricity".into(),
        amount_paise,
        description: "Synthetic electricity bill".into(),
        payment_method: method.into(),
        reference: None,
        attachment_reference: None,
        attachment_note: None,
        authorized_by: None,
    }
}

/// The journal timestamps, and therefore the cashbook business dates, come from
/// the clock rather than from the request's chosen date. The test reads the
/// same India-time day the reports do.
fn current_day(w: &Workspace) -> String {
    w.store_for_test()
        .0
        .query_row("SELECT date('now','+330 minutes')", [], |r| r.get(0))
        .unwrap()
}

/// An expense dated on the workspace's real India-time business day, so profit
/// and cashbook ranges line up with the sale timestamps the journal stores.
fn expense_today(
    w: &Workspace,
    operation_id: &str,
    amount_paise: i64,
    method: &str,
) -> PostExpense {
    let mut r = expense(operation_id, amount_paise, method);
    r.expense_date = current_day(w);
    r
}

fn movement(operation_id: &str, kind: &str, amount_paise: i64) -> PostCashMovement {
    PostCashMovement {
        operation_id: operation_id.into(),
        movement_date: DAY.into(),
        kind: kind.into(),
        amount_paise,
        reason: "Synthetic cashbook movement".into(),
        reference: None,
    }
}

fn sale(store: &Workspace, operation_id: &str, quantity_milli: i64) -> PostInvoice {
    let product = store
        .list_products()
        .unwrap()
        .into_iter()
        .find(|p| p.id == "rice")
        .unwrap();
    PostInvoice {
        discounts: Vec::new(),
        authorized_by: None,
        expected_total_paise: None,
        review_digest: None,
        operation_id: operation_id.into(),
        lines: vec![BillLine {
            product_id: "rice".into(),
            expected_revision: product.revision,
            quantity_milli,
        }],
        tax_basis_points: 0,
        tender: Tender::Cash,
        customer_id: None,
    }
}

/// The cashier day summary for today, exactly as the Z-report reads it.
fn summary(w: &Workspace) -> crate::payments::DaySummary {
    let today: String = w
        .store_for_test()
        .0
        .query_row("SELECT date('now','+330 minutes')", [], |r| r.get(0))
        .unwrap();
    let username = w.local_session().unwrap().principal.username;
    w.retail_view(&today, &username, None).unwrap().summary
}

fn create(w: &mut Workspace, username: &str, role: Role) -> crate::identity::Principal {
    w.create_staff(
        StaffDetails {
            username: username.into(),
            display_name: username.into(),
            role,
        },
        PASSWORD,
    )
    .unwrap()
}

/// The finance journal balances for every operation it recorded.
fn balanced(w: &Workspace) {
    let unbalanced: i64 = w
        .store_for_test()
        .0
        .query_row(
            "SELECT COUNT(*) FROM (
                SELECT operation_id, SUM(amount_paise) AS total
                FROM local_finance_journal GROUP BY operation_id
             ) WHERE total <> 0",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(unbalanced, 0, "a finance operation does not balance");
}

/// The costing subledger equals a replay of the append-only cost events, and
/// every product's known + unknown quantity still equals its on-hand quantity.
fn subledger_replays(w: &Workspace) {
    let mut statement = w
        .store_for_test()
        .0
        .prepare(
            "SELECT c.product_id, c.on_hand_milli, c.known_milli, c.unknown_milli, c.value_paise,
                    COALESCE((SELECT SUM(quantity_milli) FROM local_cost_events e WHERE e.product_id=c.product_id),0),
                    COALESCE((SELECT SUM(known_milli) FROM local_cost_events e WHERE e.product_id=c.product_id),0),
                    COALESCE((SELECT SUM(value_paise) FROM local_cost_events e WHERE e.product_id=c.product_id),0),
                    p.stock_milli
             FROM local_inventory_cost c JOIN local_products p ON p.id=c.product_id",
        )
        .unwrap();
    let rows: Vec<(String, i64, i64, i64, i64, i64, i64, i64, i64)> = statement
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
            ))
        })
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    assert!(!rows.is_empty(), "the fixture should carry costing state");
    for (id, on_hand, known, unknown, value, event_qty, event_known, event_value, stock) in rows {
        assert_eq!(known + unknown, on_hand, "{id}: known + unknown drifted");
        assert_eq!(on_hand, stock, "{id}: costing quantity drifted from stock");
        assert_eq!(on_hand, event_qty, "{id}: costing quantity is not a replay");
        assert_eq!(known, event_known, "{id}: known quantity is not a replay");
        assert_eq!(value, event_value, "{id}: carrying value is not a replay");
    }
}

#[test]
fn expense_posts_a_balanced_journal_and_survives_a_reload() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("s.db");
    let mut w = workspace(&path);
    w.add_product(item()).unwrap();
    let posted = w
        .post_expense(expense_today(&w, "elec-1", 50_000, "cash"))
        .unwrap();
    assert_eq!(posted.id, "elec-1");
    assert_eq!(posted.classification, "operating");
    assert_eq!(posted.amount_paise, 50_000);
    assert_eq!(posted.reversed_by, None);
    balanced(&w);
    // Cash expenses hit the drawer's day summary so the Z-report stays the
    // single authority for what the cashier's drawer held.
    assert_eq!(summary(&w).cash_expenses_paise, "50000");
    let day = current_day(&w);
    drop(w);
    // Re-open the file the way the desktop does and sign back in: a read still
    // crosses the permission boundary.
    let mut w = Workspace::new(Store::open(&path, KEY).unwrap());
    w.login("owner", PASSWORD).unwrap();
    let listed = w.list_expenses(&day, &day).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].amount_paise, 50_000);
}

#[test]
fn non_cash_expense_does_not_touch_the_drawer() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    w.post_expense(expense("rent-1", 50_000, "bank")).unwrap();
    assert_eq!(summary(&w).cash_expenses_paise, "0");
    balanced(&w);
}

#[test]
fn a_retry_replays_the_same_expense_instead_of_posting_twice() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let request = expense_today(&w, "elec-1", 50_000, "cash");
    let day = request.expense_date.clone();
    let first = w.post_expense(request.clone()).unwrap();
    let again = w.post_expense(request).unwrap();
    assert_eq!(first, again);
    assert_eq!(w.list_expenses(&day, &day).unwrap().len(), 1);
    balanced(&w);
}

#[test]
fn duplicate_bill_reference_is_refused_but_a_different_reference_is_not() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let mut first = expense("bill-1", 12_000, "cash");
    first.reference = Some("INV-77".into());
    w.post_expense(first).unwrap();
    let mut duplicate = expense("bill-2", 12_000, "cash");
    duplicate.reference = Some("INV-77".into());
    assert!(matches!(
        w.post_expense(duplicate),
        Err(StoreError::DuplicateExpense)
    ));
    let mut distinct = expense("bill-3", 12_000, "cash");
    distinct.reference = Some("INV-78".into());
    w.post_expense(distinct).unwrap();
    assert_eq!(w.list_expenses(DAY, DAY).unwrap().len(), 2);
}

#[test]
fn expense_validation_refuses_zero_fractional_and_unknown_values() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let mut zero = expense("zero", 0, "cash");
    assert!(matches!(
        w.post_expense(zero.clone()),
        Err(StoreError::InvalidExpense)
    ));
    zero.amount_paise = 1;
    zero.category = "bribes".into();
    assert!(matches!(
        w.post_expense(zero.clone()),
        Err(StoreError::InvalidExpense)
    ));
    zero.category = "electricity".into();
    zero.payment_method = "card".into();
    assert!(matches!(
        w.post_expense(zero.clone()),
        Err(StoreError::InvalidExpense)
    ));
    zero.payment_method = "cash".into();
    zero.expense_date = "2026-02-30".into();
    assert!(matches!(
        w.post_expense(zero),
        Err(StoreError::InvalidExpense)
    ));
    assert!(w.list_expenses(DAY, "2026-05-31").unwrap().is_empty());
}

#[test]
fn a_manager_expense_needs_a_second_authoriser() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let manager = create(&mut w, "manager", Role::Manager);
    w.login("manager", PASSWORD).unwrap();
    // Nobody may authorise their own expense unless they are the owner.
    let mut self_authorised = expense("mgr-1", 20_000, "cash");
    self_authorised.authorized_by = Some(manager.id.clone());
    assert!(matches!(
        w.post_expense(self_authorised),
        Err(StoreError::Forbidden)
    ));
    assert!(matches!(
        w.post_expense(expense("mgr-2", 20_000, "cash")),
        Err(StoreError::Forbidden)
    ));
    // An unknown authoriser is refused before anything is written.
    let mut forged = expense("mgr-3", 20_000, "cash");
    forged.authorized_by = Some("nobody".into());
    assert!(matches!(w.post_expense(forged), Err(StoreError::Forbidden)));
    assert!(w.list_expenses(DAY, DAY).unwrap().is_empty());
    // The owner is a valid second signature. Read the id while signed in as
    // the owner, then come back as the manager to post the expense.
    w.lock();
    w.login("owner", PASSWORD).unwrap();
    let owner_id = w.local_session().unwrap().principal.id;
    w.lock();
    w.login("manager", PASSWORD).unwrap();
    let mut authorised = expense("mgr-4", 20_000, "cash");
    authorised.authorized_by = Some(owner_id);
    let posted = w.post_expense(authorised).unwrap();
    assert_eq!(posted.created_by.as_deref(), Some(manager.id.as_str()));
    balanced(&w);
}

#[test]
fn a_manager_cannot_reverse_but_the_owner_can_once() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    w.post_expense(expense("elec-1", 50_000, "cash")).unwrap();
    create(&mut w, "manager", Role::Manager);
    w.login("manager", PASSWORD).unwrap();
    assert!(matches!(
        w.reverse_expense(ReverseExpense {
            operation_id: "rev-1".into(),
            expense_id: "elec-1".into(),
            reason: "Billed twice".into(),
        }),
        Err(StoreError::Forbidden)
    ));
    w.lock();
    w.login("owner", PASSWORD).unwrap();
    let reversal = w
        .reverse_expense(ReverseExpense {
            operation_id: "rev-1".into(),
            expense_id: "elec-1".into(),
            reason: "Billed twice".into(),
        })
        .unwrap();
    assert_eq!(reversal.amount_paise, 50_000);
    // History is never rewritten, and a second reversal is refused.
    assert!(matches!(
        w.reverse_expense(ReverseExpense {
            operation_id: "rev-2".into(),
            expense_id: "elec-1".into(),
            reason: "Billed twice".into(),
        }),
        Err(StoreError::ExpenseReversed)
    ));
    let listed = w.list_expenses(DAY, DAY).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].reversed_by.as_deref(), Some("rev-1"));
    // The reversal puts the cash back in the drawer and nets the expense out.
    assert_eq!(summary(&w).cash_expenses_paise, "0");
    balanced(&w);
}

#[test]
fn reversing_an_unknown_expense_is_expense_missing() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    assert!(matches!(
        w.reverse_expense(ReverseExpense {
            operation_id: "rev-1".into(),
            expense_id: "never-posted".into(),
            reason: "Does not exist".into(),
        }),
        Err(StoreError::ExpenseMissing)
    ));
}

#[test]
fn opening_balance_is_owner_only_and_can_only_be_posted_once() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    create(&mut w, "manager", Role::Manager);
    w.login("manager", PASSWORD).unwrap();
    assert!(matches!(
        w.post_cash_movement(movement("open-1", "opening_balance", 100_000)),
        Err(StoreError::Forbidden)
    ));
    w.lock();
    w.login("owner", PASSWORD).unwrap();
    let posted = w
        .post_cash_movement(movement("open-1", "opening_balance", 100_000))
        .unwrap();
    assert_eq!(posted.direction, "in");
    assert!(matches!(
        w.post_cash_movement(movement("open-2", "opening_balance", 100_000)),
        Err(StoreError::OpeningBalanceExists)
    ));
    balanced(&w);
}

#[test]
fn a_manager_may_deposit_cash_but_not_withdraw_owner_equity() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    create(&mut w, "manager", Role::Manager);
    w.login("manager", PASSWORD).unwrap();
    assert!(matches!(
        w.post_cash_movement(movement("own-1", "owner_withdrawal", 5_000)),
        Err(StoreError::Forbidden)
    ));
    assert!(matches!(
        w.post_cash_movement(movement("own-2", "owner_contribution", 5_000)),
        Err(StoreError::Forbidden)
    ));
    let deposit = w
        .post_cash_movement(movement("bank-1", "bank_deposit", 5_000))
        .unwrap();
    assert_eq!(deposit.direction, "out");
    let inflow = w
        .post_cash_movement(movement("in-1", "other_cash_in", 2_500))
        .unwrap();
    assert_eq!(inflow.direction, "in");
    balanced(&w);
}

#[test]
fn cash_movement_validation_refuses_zero_unknown_and_bad_dates() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    let mut bad = movement("bad-1", "bank_deposit", 0);
    assert!(matches!(
        w.post_cash_movement(bad.clone()),
        Err(StoreError::InvalidCashMovement)
    ));
    bad.amount_paise = 100;
    bad.kind = "petty_theft".into();
    assert!(matches!(
        w.post_cash_movement(bad.clone()),
        Err(StoreError::InvalidCashMovement)
    ));
    bad.kind = "bank_deposit".into();
    bad.movement_date = "04-05-2026".into();
    assert!(matches!(
        w.post_cash_movement(bad),
        Err(StoreError::InvalidCashMovement)
    ));
}

#[test]
fn a_sale_relieves_its_cost_and_a_retry_replays_unchanged() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    let mut rice = item();
    rice.opening_stock_milli = 10_000;
    w.add_product(rice).unwrap();
    let day = current_day(&w);
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-1".into(),
        product_id: "rice".into(),
        quantity_milli: 10_000,
        unit_cost_paise: 2_500,
        effective_date: day,
        reason: "Opening purchase bill".into(),
    })
    .unwrap();
    let request = sale(&w, "sale-1", 2_000);
    let invoice = w.post_invoice(request.clone()).unwrap();
    let cogs: i64 = w
        .store_for_test()
        .0
        .query_row(
            "SELECT COALESCE(SUM(cogs_paise),0) FROM local_cost_events WHERE kind='sale'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(cogs, 5_000);
    let replay = w.post_invoice(request).unwrap();
    assert_eq!(replay.id, invoice.id);
    let cogs_after: i64 = w
        .store_for_test()
        .0
        .query_row(
            "SELECT COALESCE(SUM(cogs_paise),0) FROM local_cost_events WHERE kind='sale'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(cogs_after, 5_000);
    subledger_replays(&w);
    balanced(&w);
}

#[test]
fn opening_cost_values_unknown_stock_without_revaluing_known_stock() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    // A product with stock but no purchase price carries unknown-cost stock.
    let mut rice = item();
    rice.opening_stock_milli = 10_000;
    w.add_product(rice).unwrap();
    let day = current_day(&w);
    let valuation = w.finance_inventory_valuation(&day).unwrap();
    let row = valuation
        .rows
        .iter()
        .find(|r| r.product_id == "rice")
        .unwrap();
    assert_eq!(row.unknown_cost_milli, 10_000);
    assert_eq!(row.value_paise, "0");
    // Valuing more units than are unknown is refused rather than clamped.
    assert!(matches!(
        w.post_opening_cost(PostOpeningCost {
            operation_id: "cost-0".into(),
            product_id: "rice".into(),
            quantity_milli: 20_000,
            unit_cost_paise: 1_000,
            effective_date: day.clone(),
            reason: "Too many units".into(),
        }),
        Err(StoreError::NoUnknownStock)
    ));
    let posted = w
        .post_opening_cost(PostOpeningCost {
            operation_id: "cost-1".into(),
            product_id: "rice".into(),
            quantity_milli: 4_000,
            unit_cost_paise: 1_000,
            effective_date: day.clone(),
            reason: "Purchase bill found".into(),
        })
        .unwrap();
    assert_eq!(posted.value_paise, 4_000);
    let day = current_day(&w);
    let valuation = w.finance_inventory_valuation(&day).unwrap();
    let row = valuation
        .rows
        .iter()
        .find(|r| r.product_id == "rice")
        .unwrap();
    assert_eq!(row.known_cost_milli, 4_000);
    assert_eq!(row.unknown_cost_milli, 6_000);
    assert_eq!(row.value_paise, "4000");
    subledger_replays(&w);
    balanced(&w);
}

#[test]
fn opening_cost_is_owner_only() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    create(&mut w, "manager", Role::Manager);
    let day = current_day(&w);
    w.login("manager", PASSWORD).unwrap();
    assert!(matches!(
        w.post_opening_cost(PostOpeningCost {
            operation_id: "cost-1".into(),
            product_id: "rice".into(),
            quantity_milli: 1_000,
            unit_cost_paise: 500,
            effective_date: day,
            reason: "Bill found".into(),
        }),
        Err(StoreError::Forbidden)
    ));
}

#[test]
fn cashier_accounts_cannot_read_or_write_finance_at_all() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    create(&mut w, "cashier", Role::Cashier);
    w.login("cashier", PASSWORD).unwrap();
    assert!(matches!(
        w.finance_profit(DAY, DAY),
        Err(StoreError::Forbidden)
    ));
    assert!(matches!(
        w.list_expenses(DAY, DAY),
        Err(StoreError::Forbidden)
    ));
    assert!(matches!(
        w.post_expense(expense("cashier-1", 1_000, "cash")),
        Err(StoreError::Forbidden)
    ));
    assert!(matches!(
        w.finance_expense_approvers(),
        Err(StoreError::Forbidden)
    ));
}

#[test]
fn a_non_owner_approver_list_only_contains_accounts_that_may_approve() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    create(&mut w, "manager", Role::Manager);
    create(&mut w, "cashier", Role::Cashier);
    let approvers = w.finance_expense_approvers().unwrap();
    let roles: Vec<&str> = approvers.iter().map(|a| a.role.as_str()).collect();
    assert!(roles.contains(&"owner"));
    assert!(roles.contains(&"manager"));
    assert!(!roles.contains(&"cashier"));
    assert!(!approvers.is_empty());
}

#[test]
fn profit_subtracts_cost_of_goods_sold_so_a_sale_above_cost_is_profitable() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    let mut rice = item();
    rice.opening_stock_milli = 10_000;
    rice.unit_price_paise = 4250;
    w.add_product(rice).unwrap();
    // Value the opening stock at ₹30/kg, then sell at ₹42.50/kg.
    let day = current_day(&w);
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-1".into(),
        product_id: "rice".into(),
        quantity_milli: 10_000,
        unit_cost_paise: 3_000,
        effective_date: day.clone(),
        reason: "Opening purchase bill".into(),
    })
    .unwrap();
    w.post_invoice(sale(&w, "sale-1", 1_000)).unwrap();
    let report = w.finance_profit(&day, &day).unwrap();
    assert_eq!(report.gross_sales_paise, "4250");
    assert_eq!(report.cogs_paise, "3000");
    assert_eq!(report.gross_profit_paise, "1250");
    assert_eq!(report.status, "actual");
    assert_eq!(report.discounts_recorded, false);
    // GST is reported separately and never folded into profit.
    assert_eq!(report.gst_on_sales_paise, "0");
}

#[test]
fn operating_expenses_reduce_net_profit_and_capital_purchases_do_not() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    w.post_expense(expense_today(&w, "elec-1", 3_000, "cash"))
        .unwrap();
    let mut capital = expense_today(&w, "equip-1", 9_000, "bank");
    capital.category = "equipment_purchase".into();
    let posted = w.post_expense(capital).unwrap();
    assert_eq!(posted.classification, "capital");
    let report = w.finance_profit(&day, &day).unwrap();
    assert_eq!(report.operating_expenses_paise, "3000");
    assert_eq!(report.capital_expenses_paise, "9000");
    assert_eq!(report.net_profit_paise, "-3000");
    let breakdown = w.finance_expense_breakdown(&day, &day).unwrap();
    assert_eq!(breakdown.operating_total_paise, "3000");
    assert_eq!(breakdown.capital_total_paise, "9000");
}

#[test]
fn reversal_nets_the_expense_out_of_profit() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    w.post_expense(expense_today(&w, "elec-1", 3_000, "cash"))
        .unwrap();
    w.reverse_expense(ReverseExpense {
        operation_id: "rev-1".into(),
        expense_id: "elec-1".into(),
        reason: "Wrong bill".into(),
    })
    .unwrap();
    let report = w.finance_profit(&day, &day).unwrap();
    assert_eq!(report.operating_expenses_paise, "0");
    assert_eq!(report.net_profit_paise, "0");
}

#[test]
fn cashbook_opens_closes_and_totals_the_same_cash_as_the_drawer() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    w.post_cash_movement(movement("open-1", "opening_balance", 100_000))
        .unwrap();
    w.post_expense(expense_today(&w, "elec-1", 20_000, "cash"))
        .unwrap();
    let book = w.finance_cashbook(&day, &day).unwrap();
    assert_eq!(book.opening.get("cash").map(String::as_str), Some("0"));
    assert_eq!(book.closing.get("cash").map(String::as_str), Some("80000"));
    assert!(!book.truncated);
    let cash_rows: Vec<&crate::finance_reports::CashbookRow> =
        book.rows.iter().filter(|r| r.book == "cash").collect();
    assert_eq!(cash_rows.len(), 2);
    // Both rows can share a millisecond; the tie-break is the operation id, so
    // read each leg by its operation instead of by row position.
    let opening = cash_rows
        .iter()
        .find(|r| r.operation_id == "open-1")
        .expect("the opening balance is a cash leg");
    let expense = cash_rows
        .iter()
        .find(|r| r.operation_id == "elec-1")
        .expect("the cash expense is a cash leg");
    assert_eq!(opening.amount_paise, 100_000);
    assert_eq!(expense.amount_paise, -20_000);
    // Running balances are part of the cashbook, not recomputed by the UI. The
    // closing balance is the opening balance plus every leg, whatever order
    // two same-millisecond rows happened to land in.
    assert_eq!(
        cash_rows.iter().map(|r| r.amount_paise).sum::<i64>(),
        80_000
    );
    assert_eq!(book.closing.get("cash").map(String::as_str), Some("80000"));
    // The drawer's day activity agrees with the cash legs of the same day.
    let reconciliation = w.finance_reconciliation(&day, &day).unwrap();
    assert_eq!(reconciliation.cash_legs_net_paise, "80000");
    assert_eq!(reconciliation.cash_difference_paise, "0");
    assert_eq!(reconciliation.cash_status, "reconciled");
    assert_eq!(reconciliation.unbalanced_operations, 0);
    balanced(&w);
}

#[test]
fn reconciliation_reports_no_difference_on_a_consistent_workspace() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    let mut rice = item();
    rice.opening_stock_milli = 10_000;
    w.add_product(rice).unwrap();
    let day = current_day(&w);
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-1".into(),
        product_id: "rice".into(),
        quantity_milli: 10_000,
        unit_cost_paise: 3_000,
        effective_date: day.clone(),
        reason: "Opening purchase bill".into(),
    })
    .unwrap();
    w.post_invoice(sale(&w, "sale-1", 1_000)).unwrap();
    let r = w.finance_reconciliation(&day, &day).unwrap();
    assert_eq!(r.inventory_difference_paise, "0");
    assert_eq!(r.receivables_difference_paise, "0");
    assert_eq!(r.payables_difference_paise, "0");
    assert_eq!(r.unbalanced_operations, 0);
    assert_eq!(r.status, "actual");
    subledger_replays(&w);
}

#[test]
fn overview_lists_the_same_profit_it_was_derived_from() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    w.post_expense(expense_today(&w, "elec-1", 3_000, "cash"))
        .unwrap();
    let overview = w.finance_overview(&day, &day).unwrap();
    let profit = w.finance_profit(&day, &day).unwrap();
    assert_eq!(overview.profit.net_profit_paise, profit.net_profit_paise);
    assert_eq!(overview.position.cash_paise, "-3000");
}

#[test]
fn the_series_and_the_report_agree_per_bucket() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    w.post_expense(expense_today(&w, "elec-1", 3_000, "cash"))
        .unwrap();
    let series = w.finance_series(&day, &day, "day").unwrap();
    assert_eq!(series.len(), 1);
    let report = w.finance_profit(&day, &day).unwrap();
    assert_eq!(series[0].net_profit_paise, report.net_profit_paise);
    assert_eq!(series[0].period, day);
    // Only day/week/month are accepted, and the boundaries must be real dates.
    assert!(matches!(
        w.finance_series(DAY, DAY, "fortnight"),
        Err(StoreError::InvalidReport)
    ));
    assert!(matches!(
        w.finance_profit("2026-13-01", DAY),
        Err(StoreError::InvalidReport)
    ));
    assert!(matches!(
        w.finance_profit(DAY, "2026-01-01"),
        Err(StoreError::InvalidReport)
    ));
}

#[test]
fn a_finance_operation_id_cannot_reuse_an_id_another_domain_owns() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    // The catalog already owns "rice" as a product operation id.
    w.add_product(item()).unwrap();
    let mut clash = expense("rice", 5_000, "cash");
    clash.expense_date = current_day(&w);
    assert!(matches!(
        w.post_expense(clash),
        Err(StoreError::OperationConflict)
    ));
    assert!(w.list_expenses(DAY, "2099-12-31").unwrap().is_empty());
}

#[test]
fn finance_journal_rows_cannot_be_edited_or_deleted() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    w.post_expense(expense("elec-1", 3_000, "cash")).unwrap();
    for statement in [
        "UPDATE local_finance_journal SET amount_paise = 1",
        "DELETE FROM local_finance_journal",
        "UPDATE local_expenses SET amount_paise = 1",
        "DELETE FROM local_expenses",
        "UPDATE local_cost_events SET value_paise = 1",
        "DELETE FROM local_cost_events",
    ] {
        assert!(
            w.store_for_test().0.execute_batch(statement).is_err(),
            "{statement} should be refused by the append-only guard"
        );
    }
}

#[test]
fn export_writes_csv_for_every_supported_report_and_refuses_others() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    w.post_expense(expense_today(&w, "elec-1", 3_000, "cash"))
        .unwrap();
    for report in [
        "profit",
        "daily",
        "weekly",
        "monthly",
        "expenses",
        "cashbook",
        "inventory",
        "payables",
        "customers",
        "reconciliation",
        "gst",
    ] {
        let export = w.finance_export(report, &day, &day).unwrap();
        assert_eq!(export.report, report);
        assert!(
            export.csv.contains("\r\n"),
            "{report} should use CRLF rows so Excel on Windows opens it"
        );
        assert!(
            export.file_name.ends_with(".csv"),
            "{report} should name a .csv file"
        );
    }
    assert!(matches!(
        w.finance_export("everything", &day, &day),
        Err(StoreError::InvalidReport)
    ));
}

#[test]
fn a_reference_that_looks_like_a_spreadsheet_formula_cannot_execute() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    // The cashbook export carries the reason text. A description beginning with
    // "=" reaches the cashbook's note column, so it must be neutralised there.
    let mut hostile = expense_today(&w, "elec-1", 3_000, "cash");
    hostile.description = "=HYPERLINK(\"http://attacker.example\",\"click\")".into();
    w.post_expense(hostile).unwrap();
    let export = w.finance_export("cashbook", &day, &day).unwrap();
    assert!(
        export.csv.contains("\"'=HYPERLINK"),
        "a formula-looking note must be prefixed with a quote: {}",
        export.csv
    );
    assert!(!export.csv.contains(",\"=HYPERLINK"));
}

#[test]
fn inventory_history_is_ordered_and_scoped_to_the_product() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    let mut rice = item();
    rice.opening_stock_milli = 10_000;
    w.add_product(rice).unwrap();
    let day = current_day(&w);
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-1".into(),
        product_id: "rice".into(),
        quantity_milli: 10_000,
        unit_cost_paise: 2_500,
        effective_date: day.clone(),
        reason: "Opening purchase bill".into(),
    })
    .unwrap();
    w.post_invoice(sale(&w, "sale-1", 1_000)).unwrap();
    let history = w.finance_inventory_history("rice", &day, &day).unwrap();
    // Creating and valuing the product precede the sale, so the sale is the
    // last event rather than the only one.
    let sale = history.last().expect("the sale is on the history");
    assert_eq!(sale.kind, "sale");
    assert_eq!(sale.quantity_milli, -1_000);
    assert_eq!(sale.cogs_paise, 2_500);
    assert!(history.iter().any(|e| e.kind == "opening_balance"));
    assert!(history.iter().any(|e| e.kind == "opening_cost"));
    assert!(w
        .finance_inventory_history("not-a-product", &day, &day)
        .unwrap()
        .is_empty());
}

#[test]
fn a_stock_adjustment_moves_cost_in_the_same_direction_as_stock() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    let mut rice = item();
    rice.opening_stock_milli = 10_000;
    w.add_product(rice).unwrap();
    w.acknowledge_inventory("rice").unwrap();
    let day = current_day(&w);
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-1".into(),
        product_id: "rice".into(),
        quantity_milli: 10_000,
        unit_cost_paise: 2_000,
        effective_date: day.clone(),
        reason: "Opening purchase bill".into(),
    })
    .unwrap();
    let product = w.list_products().unwrap().into_iter().next().unwrap();
    // Losing units relieves their carrying value and books an adjustment.
    w.adjust_stock(AdjustStock {
        operation_id: "adjust-1".into(),
        product_id: "rice".into(),
        expected_revision: product.revision,
        delta_milli: -1_000,
        reason: "Spoiled while stored".into(),
    })
    .unwrap();
    let valuation = w.finance_inventory_valuation(&day).unwrap();
    assert_eq!(valuation.total_value_paise, "18000");
    subledger_replays(&w);
    balanced(&w);
}

#[test]
fn buying_and_selling_at_a_higher_price_keeps_the_subledger_exact() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    // Two purchases at different costs exercise the weighted average, and a
    // sale that crosses the whole lot exercises the rounding path. The product
    // starts with 4,000 units: 3,000 are valued by the first bill and the last
    // 1,000 by the second, because opening cost never revalues known stock.
    let mut rice = item();
    rice.opening_stock_milli = 4_000;
    w.add_product(rice).unwrap();
    // Both valuations carry today's business date so the valuation "through
    // today" below replays them; the declared-before-use order matches the
    // sibling opening-cost test.
    let day = current_day(&w);
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-1".into(),
        product_id: "rice".into(),
        quantity_milli: 3_000,
        unit_cost_paise: 1_000,
        effective_date: day.clone(),
        reason: "First bill".into(),
    })
    .unwrap();
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-2".into(),
        product_id: "rice".into(),
        quantity_milli: 1_000,
        unit_cost_paise: 2_000,
        effective_date: day.clone(),
        reason: "Second bill".into(),
    })
    .unwrap();
    let valuation = w.finance_inventory_valuation(&day).unwrap();
    // 3,000 milli-units at 1,000 paise and 1,000 at 2,000 paise is 5,000 paise
    // carried against 4,000 milli-units.
    assert_eq!(valuation.total_value_paise, "5000");
    w.post_invoice(sale(&w, "sale-1", 1_500)).unwrap();
    let day = current_day(&w);
    let valuation = w.finance_inventory_valuation(&day).unwrap();
    // 1,500 milli-units at the weighted average of 1,250 paise relieve 1,875,
    // leaving 3,125 paise against 2,500 milli-units.
    assert_eq!(valuation.total_value_paise, "3125");
    subledger_replays(&w);
    balanced(&w);
}

#[test]
fn newer_schema_is_refused_so_an_older_build_never_writes_it() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("s.db");
    {
        let w = workspace(&path);
        w.store_for_test()
            .0
            .execute_batch("PRAGMA user_version = 99")
            .unwrap();
    }
    assert!(matches!(
        Store::open(&path, KEY),
        Err(StoreError::NewerSchema)
    ));
}

#[test]
fn every_finance_table_is_created_by_the_v26_step() {
    let directory = tempfile::tempdir().unwrap();
    let w = workspace(&directory.path().join("s.db"));
    let version: i64 = w
        .store_for_test()
        .0
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(version, crate::SCHEMA_VERSION);
    for table in crate::schema_rollback::POST_V25_TABLES {
        let exists: bool = w
            .store_for_test()
            .0
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
                [table],
                |r| r.get(0),
            )
            .unwrap();
        assert!(exists, "{table} is missing from the v26 schema");
    }
}

/// The append-only guard must be a database constraint, not a convention the
/// application happens to follow: a raw connection cannot rewrite history.
#[test]
fn a_raw_connection_cannot_rewrite_finance_history() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("s.db");
    let mut w = workspace(&path);
    w.add_product(item()).unwrap();
    let day = current_day(&w);
    w.post_opening_cost(PostOpeningCost {
        operation_id: "cost-raw-1".into(),
        product_id: "rice".into(),
        quantity_milli: 1_000,
        unit_cost_paise: 2_000,
        effective_date: day,
        reason: "Seed cost journal row for trigger check".into(),
    })
    .unwrap();
    w.post_expense(expense("elec-1", 3_000, "cash")).unwrap();
    w.reverse_expense(ReverseExpense {
        operation_id: "rev-1".into(),
        expense_id: "elec-1".into(),
        reason: "Seed reversal row for trigger check".into(),
    })
    .unwrap();
    w.post_cash_movement(movement("move-1", "bank_deposit", 1_000))
        .unwrap();
    drop(w);
    // A raw connection bypasses the store entirely. The guards must still hold,
    // which is what makes "append only" a property of the database rather than
    // a habit of this build.
    let raw = Connection::open(&path).unwrap();
    raw.pragma_update(None, "key", KEY).unwrap();
    let journal: i64 = raw
        .query_row("SELECT COUNT(*) FROM local_finance_journal", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert!(journal > 0, "the fixture should have posted a journal");
    let costed: i64 = raw
        .query_row("SELECT COUNT(*) FROM local_inventory_cost", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert!(costed > 0, "the fixture should carry costing state");
    for statement in [
        "UPDATE local_finance_ops SET payload = '{}'",
        "DELETE FROM local_finance_ops",
        "UPDATE local_expense_reversals SET reason = 'x'",
        "DELETE FROM local_cash_movements",
        "UPDATE local_cost_journal SET amount_paise = 1",
    ] {
        assert!(
            raw.execute_batch(statement).is_err(),
            "{statement} should be refused"
        );
    }
    // The published costing state is the one row that may change, but it can
    // never be removed: deleting it would hide cost from the next replay.
    assert!(raw
        .execute_batch("DELETE FROM local_inventory_cost")
        .is_err());
}

fn save_test_supplier(w: &mut Workspace, id: &str) {
    w.save_supplier(crate::purchasing::SaveSupplier {
        operation_id: format!("save-{id}"),
        id: id.into(),
        name: format!("Supplier {id}"),
        phone: Some("+91 98765 43210".into()),
        gstin: Some("22AAAAA0000A1Z5".into()),
        address: Some("12 Market Road".into()),
        payment_terms_days: 30,
        notes: String::new(),
        archived: false,
        expected_revision: None,
    })
    .unwrap();
}

fn approved_po(
    w: &mut Workspace,
    id: &str,
    quantity_milli: i64,
    unit_cost_paise: i64,
) -> crate::purchasing::PurchaseOrder {
    let order = w
        .create_purchase_order(crate::purchasing::CreatePurchaseOrder {
            operation_id: id.into(),
            supplier_id: "s1".into(),
            note: "Stock replenishment".into(),
            lines: vec![crate::purchasing::PurchaseOrderLineInput {
                product_id: "rice".into(),
                quantity_milli,
                unit_cost_paise,
                tax_bps: Some(0),
            }],
        })
        .unwrap();
    let submitted = w
        .submit_purchase_order(crate::purchasing::TransitionPurchaseOrder {
            operation_id: format!("{id}-submit"),
            id: order.id,
            expected_revision: order.revision,
            reason: None,
        })
        .unwrap();
    w.decide_purchase_order(crate::purchasing::DecidePurchaseOrder {
        operation_id: format!("{id}-approve"),
        id: submitted.id,
        expected_revision: submitted.revision,
        decision: "approve".into(),
        reason: None,
    })
    .unwrap()
}

#[test]
fn sequential_purchasing_sales_returns_variance_and_fractional_quantities_reconcile() {
    let directory = tempfile::tempdir().unwrap();
    let mut w = workspace(&directory.path().join("s.db"));
    let mut rice = item();
    rice.opening_stock_milli = 0;
    rice.unit_price_paise = 5_000;
    w.add_product(rice).unwrap();
    w.acknowledge_inventory("rice").unwrap();
    save_test_supplier(&mut w, "s1");

    // 1. Receipt #1: 6.000 kg ordered @ Rs 30/kg, 1.000 kg damaged -> 5.000 kg
    //    accepted for 15,000 paise.
    let po1 = approved_po(&mut w, "po-1", 6_000, 3_000);
    let rcv1 = w
        .post_goods_receipt(crate::purchasing::PostGoodsReceipt {
            operation_id: "rcv-1".into(),
            order_id: po1.id,
            reference: Some("CH-1".into()),
            note: "First lot".into(),
            lines: vec![crate::purchasing::GoodsReceiptLineInput {
                line_index: 0,
                product_id: "rice".into(),
                quantity_milli: 6_000,
                damaged_milli: Some(1_000),
                note: None,
            }],
        })
        .unwrap();

    // 2. Receipt #2: fractional 2.500 kg @ Rs 42/kg -> 10,500 paise.
    //    Combined lot: 7.500 kg worth 25,500 paise (average 3,400 paise/kg).
    let po2 = approved_po(&mut w, "po-2", 2_500, 4_200);
    let rcv2 = w
        .post_goods_receipt(crate::purchasing::PostGoodsReceipt {
            operation_id: "rcv-2".into(),
            order_id: po2.id,
            reference: Some("CH-2".into()),
            note: "Second lot".into(),
            lines: vec![crate::purchasing::GoodsReceiptLineInput {
                line_index: 0,
                product_id: "rice".into(),
                quantity_milli: 2_500,
                damaged_milli: None,
                note: None,
            }],
        })
        .unwrap();

    // 3. Purchase return: 1.500 kg returned against rcv-1 (receipt cost 4,500,
    //    carrying value relieved 5,100 -> 600 paise purchase variance;
    //    remaining 6.000 kg carried at 20,400 paise).
    w.post_purchase_return(crate::purchasing::PostPurchaseReturn {
        operation_id: "pret-1".into(),
        receipt_id: rcv1.id,
        disposition: "supplier_credit".into(),
        refund_method: None,
        reason: "Torn bag".into(),
        lines: vec![crate::purchasing::PostPurchaseReturnLine {
            receipt_line: 0,
            product_id: "rice".into(),
            quantity_milli: 1_500,
        }],
    })
    .unwrap();

    // 4. Supplier invoice variance on rcv-2: billed 11,700 vs 10,500 accrued
    //    (+1,200 paise) -> carrying value 21,600 paise across 6.000 kg.
    w.post_supplier_invoice(crate::purchasing::PostSupplierInvoice {
        record_gst: false,
        operation_id: "sinv-2".into(),
        supplier_id: "s1".into(),
        receipt_id: Some(rcv2.id),
        reference: "BILL-2".into(),
        total_paise: 11_700,
        due_on: None,
    })
    .unwrap();

    // 5. Fractional retail sale: 1.333 kg @ Rs 50/kg + 5% GST.
    //    Subtotal = 6,665, tax = 333, cash = 6,998; COGS = round(21600*1333/6000)
    //    = 4,799 paise, leaving 4.667 kg carried at 16,801 paise.
    let product = w.list_products().unwrap().into_iter().next().unwrap();
    let sale_req = crate::payments::Request {
        operation_id: "rsale-1".into(),
        action: crate::payments::Action::Sale {
            invoice: PostInvoice {
                discounts: Vec::new(),
                authorized_by: None,
                expected_total_paise: None,
                review_digest: None,
                operation_id: "rsale-1".into(),
                lines: vec![BillLine {
                    product_id: "rice".into(),
                    expected_revision: product.revision,
                    quantity_milli: 1_333,
                }],
                tax_basis_points: 500,
                tender: Tender::Retail,
                customer_id: None,
            },
            payments: vec![crate::payments::PaymentPart {
                id: "rsale-1-p0".into(),
                method: "cash".into(),
                amount_paise: 6_998,
                reference: String::new(),
            }],
        },
    };
    w.prepare_retail(sale_req.clone()).unwrap();
    w.post_retail(sale_req.clone()).unwrap();
    w.clear_retail(&sale_req.operation_id, true).unwrap();

    // 6. Partial sales return: 0.333 kg restocked as sellable.
    //    Restores round(4799*333/1333) = 1,199 paise COGS -> net COGS 3,600,
    //    stock 5.000 kg carried at 18,000 paise.
    let return_lines = vec![crate::payments::ReturnLine {
        line_index: 0,
        quantity_milli: 333,
        disposition: crate::payments::ReturnDisposition::Sellable,
    }];
    let quote = w.quote_retail_return("rsale-1", &return_lines).unwrap();
    let ret_req = crate::payments::Request {
        operation_id: "rret-1".into(),
        action: crate::payments::Action::Return {
            invoice_id: "rsale-1".into(),
            expected_revision: quote.revision,
            lines: return_lines,
            refunds: quote.suggested_refunds,
            reason: "Customer exchanged smaller pack".into(),
            review_digest: None,
        },
    };
    w.prepare_retail(ret_req.clone()).unwrap();
    w.post_retail(ret_req.clone()).unwrap();
    w.clear_retail(&ret_req.operation_id, true).unwrap();

    // 7. Negative-stock prevention leaves both stock and costing untouched.
    assert!(matches!(
        w.post_invoice(sale(&w, "oversell", 5_001)),
        Err(StoreError::InvalidStock)
    ));
    let current = w.list_products().unwrap().into_iter().next().unwrap();
    assert!(matches!(
        w.adjust_stock(AdjustStock {
            operation_id: "overadjust".into(),
            product_id: "rice".into(),
            expected_revision: current.revision,
            delta_milli: -5_001,
            reason: "Impossible count".into(),
        }),
        Err(StoreError::InvalidStock)
    ));

    let day = current_day(&w);
    let valuation = w.finance_inventory_valuation(&day).unwrap();
    assert_eq!(valuation.total_value_paise, "18000");
    assert_eq!(valuation.unknown_cost_milli, "0");
    assert_eq!(valuation.drift_products, 0);

    let profit = w.finance_profit(&day, &day).unwrap();
    assert_eq!(profit.status, "actual");
    assert_eq!(profit.gross_sales_paise, "6665");
    assert_eq!(profit.sales_returns_paise, "1665");
    assert_eq!(profit.net_sales_paise, "5000");
    assert_eq!(profit.cogs_paise, "3600");
    assert_eq!(profit.gross_profit_paise, "1400");
    assert_eq!(profit.other_expenses_paise, "600");
    assert_eq!(profit.net_profit_paise, "800");
    assert_eq!(profit.gst_on_sales_paise, "333");
    assert_eq!(profit.gst_on_returns_paise, "83");
    assert_eq!(profit.gst_net_payable_paise, "250");

    let rec = w.finance_reconciliation(&day, &day).unwrap();
    assert_eq!(rec.status, "actual");
    assert_eq!(rec.cash_difference_paise, "0");
    assert_eq!(rec.inventory_difference_paise, "0");
    assert_eq!(rec.inventory_subledger_paise, "18000");
    assert_eq!(rec.receivables_difference_paise, "0");
    assert_eq!(rec.payables_difference_paise, "0");
    assert_eq!(rec.supplier_balances_paise, "22200");
    assert_eq!(rec.unbalanced_operations, 0);

    let csv = w.finance_export("profit", &day, &day).unwrap();
    assert_eq!(csv.row_count, 1);
    assert!(csv
        .csv
        .contains(",6665,0,false,1665,5000,3600,1400,0,1400,0,600,800,333,83,250,"));
    subledger_replays(&w);
    balanced(&w);
}

#[test]
fn v25_upgrade_preserves_records_is_idempotent_and_guards_pre_v26_variance_reversal() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("s.db");
    {
        let mut w = workspace(&path);
        let mut rice = item();
        rice.opening_stock_milli = 0;
        w.add_product(rice).unwrap();
        save_test_supplier(&mut w, "s1");
        let po = approved_po(&mut w, "po-v25", 10_000, 3_000);
        let rcv = w
            .post_goods_receipt(crate::purchasing::PostGoodsReceipt {
                operation_id: "rcv-v25".into(),
                order_id: po.id,
                reference: Some("CH-V25".into()),
                note: "Pre-v26 receipt".into(),
                lines: vec![crate::purchasing::GoodsReceiptLineInput {
                    line_index: 0,
                    product_id: "rice".into(),
                    quantity_milli: 10_000,
                    damaged_milli: None,
                    note: None,
                }],
            })
            .unwrap();
        w.post_supplier_invoice(crate::purchasing::PostSupplierInvoice {
            record_gst: false,
            operation_id: "sinv-v25".into(),
            supplier_id: "s1".into(),
            receipt_id: Some(rcv.id),
            reference: "BILL-V25".into(),
            total_paise: 31_000,
            due_on: None,
        })
        .unwrap();
    }

    // Roll the real SQLCipher file back to schema v25, leaving the receipt and
    // supplier invoice variance in place so Store::open runs the real v25->v26
    // migration and backfill.
    {
        let raw = Connection::open(&path).unwrap();
        raw.pragma_update(None, "key", KEY).unwrap();
        crate::schema_rollback::drop_post_v25_tables(&raw);
        raw.execute_batch("PRAGMA user_version = 25").unwrap();
    }

    let mut w = Workspace::new(Store::open(&path, KEY).unwrap());
    w.login("owner", PASSWORD).unwrap();
    let (version, mode, fk_errors): (i64, String, i64) = {
        let db = &w.store_for_test().0;
        let v: i64 = db
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        let m: String = db
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap();
        let fk: i64 = db
            .prepare("PRAGMA foreign_key_check")
            .unwrap()
            .query_map([], |_| Ok(()))
            .unwrap()
            .count() as i64;
        (v, m, fk)
    };
    assert_eq!(version, crate::SCHEMA_VERSION);
    assert_eq!(mode.to_lowercase(), "wal");
    assert_eq!(fk_errors, 0);

    // Reopening the upgraded database and re-running finance::migrate are
    // both safe no-ops that leave balances and events untouched.
    drop(w);
    let mut w = Workspace::new(Store::open(&path, KEY).unwrap());
    w.login("owner", PASSWORD).unwrap();
    {
        let tx = w.store_for_test().0.unchecked_transaction().unwrap();
        migrate(&tx).unwrap();
        tx.commit().unwrap();
    }

    let day = current_day(&w);
    let valuation = w.finance_inventory_valuation(&day).unwrap();
    assert_eq!(valuation.total_value_paise, "30000");

    // Reversing a pre-v26 invoice variance must unwind against opening equity
    // rather than fabricating a current-period purchase variance gain/loss.
    w.reverse_supplier_entry(crate::purchasing::ReverseSupplierEntry {
        operation_id: "rev-sinv-v25".into(),
        target_operation_id: "sinv-v25".into(),
        reason: "Supplier corrected pre-upgrade bill".into(),
    })
    .unwrap();
    let profit = w.finance_profit(&day, &day).unwrap();
    assert_eq!(profit.other_income_paise, "0");
    assert_eq!(profit.other_expenses_paise, "0");
    assert_eq!(profit.net_profit_paise, "0");
    let rec = w.finance_reconciliation(&day, &day).unwrap();
    assert_eq!(rec.inventory_difference_paise, "0");
    assert_eq!(rec.payables_difference_paise, "0");
    assert_eq!(rec.unbalanced_operations, 0);

    // Encrypted backup and restore preserve v26 finance state end to end.
    let backup_path = directory.path().join("finance.sornio-backup");
    let safety_dir = directory.path().join("safety");
    std::fs::create_dir_all(&safety_dir).unwrap();
    let recovery_pw = "Distinct finance backup passphrase 2026";
    let exported = w
        .export_backup(&backup_path, PASSWORD, recovery_pw)
        .unwrap();
    w.post_expense(expense_today(&w, "after-backup", 7_700, "bank"))
        .unwrap();
    let preview = w
        .preview_backup(&backup_path, PASSWORD, recovery_pw, PASSWORD)
        .unwrap();
    assert_eq!(preview.backup_id, exported.backup_id);
    let confirmation = preview.confirmation.clone();
    w.restore_backup(
        &backup_path,
        &safety_dir,
        PASSWORD,
        recovery_pw,
        PASSWORD,
        &preview,
        &confirmation,
    )
    .unwrap();
    w.login("owner", PASSWORD).unwrap();
    assert!(w.list_expenses(&day, &day).unwrap().is_empty());
    assert_eq!(
        w.finance_inventory_valuation(&day)
            .unwrap()
            .total_value_paise,
        "30000"
    );
    subledger_replays(&w);
}

#[test]
fn failed_operations_roll_back_concurrent_writes_serialize_and_audit_trail_records_actors() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("s.db");
    let mut w = workspace(&path);
    w.add_product(item()).unwrap();
    let day = current_day(&w);

    // Locked workspaces refuse every finance read and write before touching SQL.
    w.lock();
    assert!(matches!(
        w.finance_overview(&day, &day),
        Err(StoreError::Locked)
    ));
    assert!(matches!(
        w.post_expense(expense("locked-1", 1_000, "cash")),
        Err(StoreError::Locked)
    ));
    w.login("owner", PASSWORD).unwrap();

    // Failed writes leave zero partial rows across ops, journals, or audit.
    let mut bad = expense_today(&w, "forged-auth", 4_000, "cash");
    bad.authorized_by = Some("nonexistent-staff".into());
    create(&mut w, "mgr", Role::Manager);
    w.lock();
    w.login("mgr", PASSWORD).unwrap();
    assert!(matches!(w.post_expense(bad), Err(StoreError::Forbidden)));
    let ops_count: i64 = w
        .store_for_test()
        .0
        .query_row("SELECT COUNT(*) FROM local_finance_ops", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ops_count, 0);

    // Empty historical period returns clean zero figures and zero CSV rows.
    w.lock();
    w.login("owner", PASSWORD).unwrap();
    let empty = w.finance_profit("2020-01-01", "2020-01-31").unwrap();
    assert_eq!(empty.net_sales_paise, "0");
    assert_eq!(empty.net_profit_paise, "0");
    assert_eq!(
        w.finance_export("expenses", "2020-01-01", "2020-01-31")
            .unwrap()
            .row_count,
        0
    );

    // Audit trail records the acting owner on finance mutations.
    let owner_id = w.local_session().unwrap().principal.id;
    w.post_expense(expense_today(&w, "audited-exp", 2_500, "bank"))
        .unwrap();
    let audited: (String, Option<String>) = w
        .store_for_test()
        .0
        .query_row(
            "SELECT actor_id, target FROM local_identity_audit
             WHERE action = 'expense.posted' ORDER BY sequence DESC LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(audited.0, owner_id);
    assert_eq!(audited.1.as_deref(), Some("audited-exp"));
    drop(w);

    // Concurrent writers on separate SQLCipher connections serialize cleanly.
    std::thread::scope(|scope| {
        for worker in 0..2 {
            let db_path = path.clone();
            let business_day = day.clone();
            scope.spawn(move || {
                let mut conn = Workspace::new(Store::open(&db_path, KEY).unwrap());
                conn.login("owner", PASSWORD).unwrap();
                for idx in 0..15 {
                    let mut req = expense(&format!("conc-{worker}-{idx}"), 1_000 + idx, "bank");
                    req.expense_date = business_day.clone();
                    conn.post_expense(req).unwrap();
                }
            });
        }
    });

    let mut w = Workspace::new(Store::open(&path, KEY).unwrap());
    w.login("owner", PASSWORD).unwrap();
    let all = w.list_expenses(&day, &day).unwrap();
    assert_eq!(all.len(), 31);
    let expected_total: i64 = 2_500 + 2 * (0..15).map(|i| 1_000 + i).sum::<i64>();
    assert_eq!(
        w.finance_profit(&day, &day)
            .unwrap()
            .operating_expenses_paise,
        expected_total.to_string()
    );
    let rec = w.finance_reconciliation(&day, &day).unwrap();
    assert_eq!(rec.unbalanced_operations, 0);
    balanced(&w);
}
