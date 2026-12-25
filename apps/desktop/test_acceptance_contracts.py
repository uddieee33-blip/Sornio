"""Static invariants for the installed-app acceptance scripts.

These are the defects this repository has actually shipped in its own harness,
turned into checks that run in seconds. Each one is here because it cost a run:

  * an expected stock figure that contradicted the run's own assertions
    (the audit demanded 2.5 pcs while the GUI read 1.5 and later 3.0),
  * a field name the product never emits (`balancePaise` on `Supplier`),
  * a closing-balance figure pinned at 75.00 for a stage that closed at 80.00,
  * a dialog driver that pressed Save without verifying the filename landed.

    python -m unittest discover -s apps/desktop -p test_acceptance_contracts.py
"""
import ast
import importlib.util
import os
import re
import unittest
from pathlib import Path

from acceptance_history import (
    BASELINE_COMMIT,
    LEGACY_REPAIR_COMMIT,
    HistoricalSourceUnavailable,
    source_at,
)

HERE = Path(__file__).resolve().parent
NATIVE = HERE / "check-native.py"
AUDIT = HERE / "check-purchasing-store.py"
GST_SCENARIO = HERE / "native_gst_scenario.py"
ROOT = HERE.parent.parent


BASELINE_SOURCE_DIRS = (ROOT / "baseline-src", ROOT.parent / "baseline-src",
                        Path(os.environ.get("SORNIO_BASELINE_SRC", "/nonexistent")))


def baseline_source(name):
    """Return one immutable 0.3.0 source file when available locally.

    CI performs a fail-closed historical-source preflight before this suite, so
    its baseline comparisons are never silently omitted. The optional result is
    retained for standalone developer runs in intentionally shallow checkouts.
    """
    for directory in BASELINE_SOURCE_DIRS:
        candidate = Path(directory) / "apps/desktop/src" / name
        if candidate.exists():
            return candidate.read_text(encoding="utf-8")
    try:
        return source_at(BASELINE_COMMIT, f"apps/desktop/src/{name}", root=ROOT)
    except (OSError, HistoricalSourceUnavailable):
        return None


def module_assignments(path):
    """Top-level integer constants of a module, without importing it.

    Literals are read directly; arithmetic over names already seen is evaluated
    with those names, so `EXPECTED = OPENING + NET` is resolved the way Python
    will resolve it at runtime rather than skipped.
    """
    tree = ast.parse(path.read_text(encoding="utf-8"))
    values = {}
    for node in tree.body:
        if not isinstance(node, ast.Assign):
            continue
        if len(node.targets) != 1 or not isinstance(node.targets[0], ast.Name):
            continue
        name = node.targets[0].id
        if isinstance(node.value, ast.Constant) and isinstance(node.value.value, int):
            values[name] = node.value.value
            continue
        if not isinstance(node.value, ast.BinOp):
            continue
        try:
            expression = ast.Expression(body=node.value)
            values[name] = eval(  # noqa: S307 - a parsed integer expression from this repo
                compile(expression, str(path), "eval"), {"__builtins__": {}}, dict(values)
            )
        except Exception:
            continue
    return values


def module_source(path):
    return path.read_text(encoding="utf-8")


class GstReconciliationAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location("gst_store_audit", HERE / "check-gst-store.py")
        cls.audit_module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.audit_module)
        cls.fixture = cls.audit_module.MATH.expected_record()

    def setUp(self):
        self.row = {
            "digitalPendingPaise": "4456", "refundsPendingPaise": "0",
            "receivablesDifferencePaise": "4456", "cashDifferencePaise": "0",
            "inventoryDifferencePaise": "0", "payablesDifferencePaise": "0",
            "cashStatus": "reconciled", "inventoryStatus": "reconciled",
            "receivablesStatus": "reconciled", "payablesStatus": "reconciled",
        }

    def test_explained_nonzero_receivables_difference_passes(self):
        self.audit_module.verify_reconciliation(self.row, self.fixture)
        self.assertEqual(self.fixture["upi_tender_paise"] - self.fixture["return_refund_paise"], 4456)

    def test_each_invariant_is_enforced(self):
        for key in self.row:
            with self.subTest(key=key):
                altered = dict(self.row)
                altered[key] = "difference" if key.endswith("Status") else "1"
                with self.assertRaises(AssertionError):
                    self.audit_module.verify_reconciliation(altered, self.fixture)

    def test_consistent_but_wrong_pending_amounts_are_rejected(self):
        self.row.update(digitalPendingPaise="4457", receivablesDifferencePaise="4457")
        with self.assertRaisesRegex(AssertionError, "digital pending"):
            self.audit_module.verify_reconciliation(self.row, self.fixture)

    def test_zero_difference_is_not_accepted_when_settlements_are_pending(self):
        self.row["receivablesDifferencePaise"] = "0"
        with self.assertRaisesRegex(AssertionError, "receivables difference"):
            self.audit_module.verify_reconciliation(self.row, self.fixture)

    def test_settled_payment_interpretation_is_rejected(self):
        self.row.update(digitalPendingPaise="10000", refundsPendingPaise="5544")
        with self.assertRaisesRegex(AssertionError, "digital pending"):
            self.audit_module.verify_reconciliation(self.row, self.fixture)

    def test_return_allocation_and_obligation_are_verified(self):
        retail = {
            "payments": [{"id": "upi-1", "method": "upi", "status": "pending", "refundablePaise": 4456}],
            "pending": {"receipt": {"operationId": "return-1", "data": {"pendingRefundIds": []}},
                        "request": {"action": {"refunds": [{"paymentId": "upi-1", "amountPaise": 5544}]}}},
            "refunds": [],
        }
        ids = {"salesReturnId": "return-1"}
        self.audit_module.verify_unsettled_upi_return(retail, ids, self.fixture)
        retail["pending"]["request"]["action"]["refunds"][0]["paymentId"] = "different-payment"
        with self.assertRaisesRegex(AssertionError, "return allocated"):
            self.audit_module.verify_unsettled_upi_return(retail, ids, self.fixture)


class WorkAreaNavigation(unittest.TestCase):
    """Installed acceptance must navigate the Overview-first shell deliberately."""

    def test_every_work_area_has_a_matching_stable_nav_and_panel_id(self):
        source = (HERE / "src/main.tsx").read_text(encoding="utf-8")
        match = re.search(r"type WorkArea = ([^;]+);", source)
        self.assertIsNotNone(match, "the desktop WorkArea union is missing")
        areas = re.findall(r"'([^']+)'", match.group(1))
        self.assertEqual(areas[0], "overview", "Overview must remain the first work area")
        self.assertIn("useState<WorkArea>('overview')", source)
        for area in areas:
            with self.subTest(area=area):
                self.assertIn(f'id="area-{area}"', source)
                self.assertIn('href={`#area-${id}`}', source)
        self.assertIn('id={`nav-${id}`}', source, "rail links need stable native locators")

    def test_unlock_verification_observes_the_visible_overview_landing_panel(self):
        source = module_source(NATIVE)
        body = source.split("def workspace_unlocked():", 1)[1].split("def submit_unlock_via_password():", 1)[0]
        self.assertIn('auto_id="area-overview", visible_only=True', body)
        self.assertLess(
            body.index('auto_id="area-overview"'),
            body.index('"Business name", "Search items for sale", "Saved invoice ID"'),
            "the Overview-first landing proof must precede legacy baseline fallbacks",
        )

    def test_native_scenario_opens_overview_before_the_onboarding_editor(self):
        source = (HERE / "native_gst_scenario.py").read_text(encoding="utf-8")
        self.assertIn("ui.launch(setup=True)", source)
        self.assertLess(source.index("ui.launch(setup=True)"), source.index("Edit shop & GST profile"))
        self.assertIn("Registered / counter shop name", source)
        self.assertIn('auto_id="area-overview"', module_source(NATIVE))

    def test_native_transitions_do_not_assume_a_scroll_only_page(self):
        source = module_source(NATIVE)
        calls = re.findall(r'activate_work_area\("([^"]+)"\)', source)
        self.assertTrue(calls)
        self.assertEqual(set(calls), {
            "counter", "stock", "customers", "suppliers", "operations", "settings",
        }, "a native stage lost its explicit work-area navigation")
        self.assertIn('auto_id=f"nav-{area}"', source)
        self.assertIn('auto_id=f"area-{area}"', source)
        self.assertIn('auto_id="area-overview"', source, "launch must verify the Overview-first landing panel")
        navigation = source.split("def activate_work_area(area):", 1)[1].split("\ndef ", 1)[0]
        self.assertIn("for attempt in range(2):", navigation)
        self.assertIn('auto_id=f"area-{area}", visible_only=True', navigation)

    def test_evidence_only_overview_capture_skips_the_scroll_only_baseline(self):
        # The 0.3.0 baseline has no Overview panel and no nav-overview rail link,
        # so the evidence capture must be skipped there rather than failing the
        # genuine upgrade seed (run 49104262544 failed exactly this way).
        source = module_source(NATIVE)
        helper = source.split("def open_overview_for_evidence():", 1)[1].split("\ndef ", 1)[0]
        self.assertIn("if BASELINE:", helper)
        self.assertIn("return False", helper)
        # The captures are conditional on the helper reporting a real panel, so
        # a skipped build cannot write a mislabelled file.
        self.assertIn('if open_overview_for_evidence():\n        window.capture_as_image().save(OUTPUT / "windows-empty-overview.png")', source)
        self.assertIn('if open_overview_for_evidence():\n        window.capture_as_image().save(OUTPUT / "windows-overview.png")', source)

    def test_native_balance_assertions_read_visible_work_areas_and_restore(self):
        source = module_source(NATIVE)
        balance = source.split("def assert_balances(cash, credit, stock):", 1)[1].split("\ndef ", 1)[0]
        self.assertLess(balance.index('activate_work_area("counter")'), balance.index('Cash recorded:'))
        self.assertLess(balance.index('Credit receivable:'), balance.index('activate_work_area("stock")'))
        self.assertIn('activate_work_area("stock")', balance)
        self.assertIn('activate_work_area(original_area)', balance)
        self.assertIn("finally:", balance)
        self.assertIn("CURRENT_AREA = area", source)

    def test_balance_reads_wait_for_a_settled_read_but_never_consume_the_receipt(self):
        # The till renders the previous figures (with its own warning) while a
        # read is in flight, so the assertion gates on that having cleared.
        source = module_source(NATIVE)
        balance = source.split("def assert_balances(cash, credit, stock):", 1)[1].split("\ndef ", 1)[0]
        self.assertIn('not message_visible("Balances need refresh.")', balance)
        self.assertLess(balance.index("Balances need refresh"), balance.index("Cash recorded:"))
        # It must not acknowledge a pending confirmation, though. That is the
        # caller's own receipt: an earlier version acknowledged it here and
        # silently consumed the sale receipt the next line was verifying, which
        # is how the installed fixture failed at assert saved_invoice_id().
        self.assertNotIn("acknowledge(", balance)
        self.assertNotIn("Start next sale", balance)
        self.assertNotIn("Start next retail operation", balance)
        self.assertNotIn("def acknowledge_settled_operation", source)

    def test_directory_rows_are_opened_through_the_one_helper_that_speaks_both_builds(self):
        # The two directory panels announce rows by different fields, and the
        # field CHANGED between the immutable 0.3.0 baseline and this candidate:
        #   0.3.0  Open supplier {id}     Open customer {id}
        #   0.4.0  Open supplier {name}   Open customer {name}
        # Acceptance that hardcodes one scheme passes on one build and waits 45 s
        # for a button the other never renders — which is exactly what happened
        # in three separate stages of the Windows run. Both rows are opened
        # through one helper that tries both, and that only accepts a row whose
        # automation id carries the saved identifier, so it can never match a
        # neighbouring record with a similar name.
        source = module_source(NATIVE)
        hardcoded = re.findall(r'activate\(\s*[\'"]Open (?:supplier|customer) [^\'"]+[\'"]', source)
        self.assertEqual(
            hardcoded, [],
            "a directory row is opened by a hardcoded title instead of open_register_row()",
        )
        helper = source.split("def open_register_row(prefix, label, identifier):", 1)[1].split("\ndef ", 1)[0]
        self.assertIn('f"{prefix} {label}"', helper)
        self.assertIn('f"{prefix} {identifier}"', helper)
        self.assertIn("native_activation.invoke_button(row.wrapper_object())", helper)
        # Exact accessible-name matching: a substring match would accept a
        # neighbouring "Native credit customer 2".
        self.assertNotIn("partial=True", helper)
        # The row's automation id is React's, not the saved id: requiring the
        # saved id inside it rejected a row that was plainly on screen (run
        # 48180532942). Identity is verified on the OPENED record instead, which
        # the customer panel renders as `Account reference {id}`.
        self.assertNotIn("automation_id", helper)
        self.assertIn('identifier in "".join(ui_texts())', helper)
        panel = (ROOT / "apps/desktop/src/CustomerPanel.tsx").read_text(encoding="utf-8")
        self.assertIn("Account reference ${selected.id}", panel)
        # Every call states both the visible label and the saved identifier.
        calls = re.findall(r"(?<!def )open_register_row\(([^)]*)\)", source)
        self.assertTrue(calls)
        for call in calls:
            self.assertEqual(len(re.findall(r'"[^"]+"', call)), 3, call)
        for identifier in ("native-supplier-1", "native-customer-1"):
            self.assertIn(f'"{identifier}")', source)
        # Each value is the one the harness itself saved into that panel.
        self.assertIn('fill("Supplier ID", "native-supplier-1")', source)
        self.assertIn('fill("Customer ID", "native-customer-1")', source)

        # The search lookups are a third scheme and stay as they are: they
        # announce a result by id and are not directory rows.
        lookup = (ROOT / "apps/desktop/src/CustomerLookup.tsx").read_text(encoding="utf-8")
        self.assertIn("Use customer ${c.id", lookup)

        # And the supplier register is proven to list the row before it is chosen.
        scenario = module_source(GST_SCENARIO)
        for block in scenario.split('activate("Open supplier GST review vendor")')[:-1]:
            self.assertIn('wait("GST review vendor")', block[-400:])

    def test_controls_renamed_since_the_03_baseline_are_resolved_not_hardcoded(self):
        # 0.3.0 is immutable, and two of its controls are named differently from
        # this candidate's. Hardcoding either name passes on one build and waits
        # 45 s for a control the other never renders.
        source = module_source(NATIVE)
        refresh = source.split("def refresh_payment_register():", 1)[1].split("\ndef ", 1)[0]
        self.assertIn('"Refresh records"', refresh)
        self.assertIn('"Refresh payment records"', refresh)
        self.assertIn("activate(label)", refresh)
        self.assertEqual(re.findall(r'activate\("Refresh (?:payment )?records"\)', source), [],
                         "the refresh control must be resolved, not hardcoded")
        self.assertEqual(len(re.findall(r"^    refresh_payment_register\(\)$", source, re.M)), 5)

    def test_every_copied_since_03_control_name_tolerates_the_baselines_name(self):
        # The same audit found the saved-collection receipt: identical
        # confirmation, different heading. One helper waits for either, so a
        # future rename is a one-line change and no stage can be left waiting on
        # a title that only one build renders.
        source = module_source(NATIVE)
        helper = source.split("def wait_customer_collection_saved():", 1)[1].split("\ndef ", 1)[0]
        self.assertIn('message_visible("Customer collection saved")', helper)
        self.assertIn('message_visible("Credit entry saved")', helper)
        self.assertEqual(
            len(re.findall(r"^    wait_customer_collection_saved\(\)$", source, re.M)), 3)
        # And the baseline headings these tolerate are really in the baseline.
        # Read from a checkout of that commit when one is present (the Phase 23
        # upgrade job checks it out for this purpose), otherwise from git — and
        # skip, never fail, when neither is available: a shallow CI checkout has
        # no 0.3.0 object, and "cannot check" is not "the baseline disagrees".
        baseline_customer = baseline_source("CustomerPanel.tsx")
        baseline_retail = baseline_source("RetailPanel.tsx")
        if baseline_customer is None or baseline_retail is None:
            self.skipTest("no 0.3.0 source available in this checkout to compare against")
        self.assertIn("Credit entry saved", baseline_customer)
        self.assertIn("Refresh payment records", baseline_retail)

    def test_a_disabled_account_must_be_refused_by_both_builds(self):
        # The baseline renders no refusal sentence on the disabled-account path,
        # so requiring one asserted behaviour 0.3.0 never had. What both builds
        # must do is refuse: stay locked, with the gate idle rather than
        # mid-submission. This candidate must also say why.
        source = module_source(NATIVE)
        stage = source[source.index('activate("Disable native-cashier")'):]
        stage = stage[: stage.index("Retail operations use the real bundled IPC")]
        self.assertIn("wait_until(30, 0.5, lambda: locked_refusal_visible())", stage)
        self.assertIn("assert_locked()", stage)
        self.assertIn("if not BASELINE:", stage)
        self.assertIn("native_auth.REFUSAL", stage)
        helper = source.split("def locked_refusal_visible():", 1)[1].split("\ndef ", 1)[0]
        self.assertIn("workspace_locked()", helper)
        self.assertIn("native_auth.IDLE_BUTTON", helper)
        # One predicate decides "locked" for both the wait and the assertion.
        locked = source.split("def assert_locked():", 1)[1].split("\ndef ", 1)[0]
        self.assertIn("wait_until(15, 0.2, workspace_locked)", locked)

    def test_a_receipt_is_identified_before_its_checkpoint_is_acknowledged(self):
        # "Start next sale" exists whenever a checkpoint exists, saved or not,
        # so acknowledging it is only sound once the saved receipt has been
        # identified by fields that appear after the native write returned.
        source = module_source(NATIVE)
        stage = source[source.index('assert_saved_total("53.13")'):]
        stage = stage[: stage.index('fill("Search items for sale", "NATIVE-RICE")')]
        self.assertIn("assert saved_invoice_id() == cash_id", stage)
        self.assertLess(stage.index("assert saved_invoice_id() == cash_id"),
                        stage.index('activate("Start next sale")'))

    def test_native_purchase_order_item_selection_is_verified(self):
        source = module_source(NATIVE)
        helper = source.split("def choose_item(label, name):", 1)[1].split("\ndef ", 1)[0]
        self.assertIn("selected_text()", helper)
        self.assertIn("for _ in range(3):", helper)
        self.assertIn('choose_item("Item", "Sample native rice")\n    fill("Quantity", "2")', source)

    def test_preserved_native_receipt_is_read_after_returning_to_counter(self):
        source = module_source(NATIVE)
        self.assertIn(
            '# the product row instead of an unattributable rendered number.\n        activate_work_area("counter")\n        wait_until(30, 0.5, lambda: message_visible(\'Cash recorded: ₹701.64\'))',
            source,
            "the reinstall preservation stage must leave Settings before reading Counter balances",
        )

    def test_preserved_receipt_returns_to_settings_before_backup_controls(self):
        source = module_source(NATIVE)
        self.assertIn(
            "assert_saved_total('1,000.00')\n        window.capture_as_image().save(OUTPUT / 'windows-installed-preserved.png')\n        activate_work_area(\"settings\")\n        window.child_window(title='Restore saved copy 3'",
            source,
            "preserved Counter receipt checks must finish before Settings backup controls are read",
        )

    def test_native_goods_receipt_selection_proves_the_return_fields(self):
        source = module_source(NATIVE)
        helper = source.split("def select_goods_receipt():", 1)[1].split("\ndef ", 1)[0]
        self.assertIn("for _ in range(3):", helper)
        self.assertIn("selected_text()", helper)
        self.assertIn('title="Quantity to return"', helper)
        self.assertIn("select_goods_receipt()\n    fill(\"Quantity to return\", \"0.25\")", source)

    def test_assamese_receipt_checks_use_the_visible_counter_panel(self):
        source = module_source(NATIVE)
        receipt = source.split("def verify_assamese_receipt():", 1)[1].split("\ndef ", 1)[0]
        self.assertIn(
            'activate_work_area("counter")\n    # The business-name label belongs to Settings;',
            receipt,
        )
        self.assertNotIn(
            'activate_work_area("counter")\n    wait_until(30, 0.5, lambda: message_visible(AS_BUSINESS_NAME))',
            receipt,
        )
        self.assertIn('wait_until(30, 0.5, lambda: message_visible(AS_RECEIPT_HEADING))', receipt)
        self.assertIn('select_english()\n    activate_work_area("counter")', receipt)
        self.assertIn(
            'launch_assamese()\n    activate_work_area("settings")\n    wait_until(30, 0.5, lambda: message_visible(AS_BUSINESS_NAME))',
            source,
        )

    def test_gst_scenario_navigates_every_hidden_work_area_in_order(self):
        source = module_source(HERE / "native_gst_scenario.py")
        calls = re.findall(r'activate_work_area\("([^"]+)"\)', source)
        self.assertEqual(calls, [
            "finance", "stock", "customers", "counter", "stock", "counter",
            "operations", "suppliers", "suppliers", "suppliers",
        ])

    def test_late_native_stages_leave_the_previous_work_area_explicitly(self):
        source = module_source(NATIVE)
        self.assertIn(
            'activate_work_area("counter")\n    assert saved_invoice_id() == credit_id, "Saved invoice changed after restart"',
            source,
            "the reopened receipt must be read in Counter, not the Settings panel left by the draft check",
        )
        self.assertIn(
            'activate("Start next retail operation")\n    activate_work_area("counter")\n    activate("Refresh checkout")',
            source,
            "the mixed split sale must leave Payments & closing before using Checkout",
        )
        self.assertIn(
            'activate_work_area("customers")\n    if window.child_window(title="Cancel customer edit"',
            source,
            "the Phase 5 customer must be created in the customer work area",
        )
        self.assertIn(
            'activate_work_area("stock")\n    fill("Item name", "Phase 5 acceptance ghee")',
            source,
            "the Phase 5 item must be created in the stock work area",
        )
        self.assertIn(
            'activate_work_area("counter")\n    activate("Start next sale")\n    activate("Refresh checkout")',
            source,
            "the Phase 5 sale must return to Checkout after item creation",
        )
        self.assertIn(
            'activate_work_area("settings")\n    attach_backup_controls()\n    purchasing_backup',
            source,
            "purchasing backup controls live in Settings, not the supplier panel",
        )
        self.assertIn(
            '"sha256": digest,\n    }) + "\\n", encoding="utf-8")\n    activate_work_area("suppliers")\n'
            '    open_register_row("Open supplier", "Native supplier", "native-supplier-1")\n'
            '    activate("Open order PO-1")\n    fill("Amount (₹)", "20")',
            source,
            "post-backup supplier payment must leave Settings and reopen the order",
        )
        self.assertIn(
            'window.capture_as_image().save(OUTPUT / "windows-purchasing-settled.png")\n    activate_work_area("settings")\n    activate("Choose encrypted backup…")',
            source,
            "the purchasing restore picker must be opened from Settings",
        )


class StockArithmetic(unittest.TestCase):
    def test_audit_stock_baseline_matches_the_gui_assertions(self):
        # The GUI reads 1.5 pcs immediately before purchasing begins. That number
        # is read out of the script's own assertions rather than restated, so the
        # two files cannot drift apart again.
        source = module_source(NATIVE)
        retail_stock = re.findall(r'assert_balances\("[\d.]+", "[\d.]+", "([\d.]+)"\)', source)
        self.assertIn("1.5", retail_stock, "the retail stage no longer reads 1.5 pcs before purchasing")
        constants = module_assignments(AUDIT)
        self.assertEqual(constants["OPENING_RICE_MILLI"], 1500)
        self.assertEqual(constants["NET_STOCK_MILLI"], 1500)
        self.assertEqual(
            constants["EXPECTED_RICE_MILLI"],
            constants["OPENING_RICE_MILLI"] + constants["NET_STOCK_MILLI"],
        )

    def test_net_stock_movement_is_derived_from_the_receipts(self):
        constants = module_assignments(AUDIT)
        accepted = constants["RECEIPT_PARTIAL_GOODS"] + constants["RECEIPT_REMAINDER"]
        damaged = constants["RECEIPT_PARTIAL_DAMAGED"]
        returned = constants["RETURN"]
        # The order line the GUI creates: 2 pcs at ₹100.00 each, so the store
        # holds unit_cost_paise = 10000 and 10 paise buys one milli.
        unit_cost = 10000
        # (7500 + 10000 - 2500) paise of goods at 10000 paise per 1000 milli.
        movement = (accepted - returned) * 1000 // unit_cost
        self.assertEqual(movement, constants["NET_STOCK_MILLI"])
        # Damaged goods are excluded from the payable and from stock, so they
        # may never appear in the movement the audit derives.
        self.assertNotIn(damaged, (accepted, movement))

    def test_payable_ledger_sums_to_the_closing_balance(self):
        constants = module_assignments(AUDIT)
        ledger = (
            constants["RECEIPT_PARTIAL_GOODS"]
            + constants["INVOICE_VARIANCE"]
            - constants["PARTIAL_PAYMENT"]
            - constants["RETURN"]
            + constants["RECEIPT_REMAINDER"]
        )
        self.assertEqual(ledger, constants["CLOSING_PAYABLE"])
        # The GUI removes the final 105.00 and restores 125.00, so the fixed
        # ledger figures describe the whole pre-restore lifecycle exactly.
        self.assertEqual(constants["CLOSING_PAYABLE"] + constants["PARTIAL_PAYMENT"], 15500)


class ProductFieldNames(unittest.TestCase):
    """The audit must use the key names the product serialises (camelCase)."""

    def test_supplier_balance_is_read_by_its_serialised_name(self):
        source = module_source(AUDIT)
        self.assertIn('supplier["balancePaise"]', source)
        # Indexing the store response with the Rust field name would read a key
        # that never exists: the product serialises camelCase.
        for snake in ('["balance_paise"]', '["overdue_paise"]', '["stock_milli"]',
                      '["goods_total_paise"]', '["received_milli"]'):
            self.assertNotIn(snake, source, f"the audit indexes the store with {snake}")

    def test_audit_field_names_exist_on_the_product_structs(self):
        purchasing = (HERE.parent.parent / "packages/local-store/src/purchasing.rs").read_text(
            encoding="utf-8"
        )
        catalog = (HERE.parent.parent / "packages/local-store/src/catalog.rs").read_text(
            encoding="utf-8"
        )
        for field in ("balance_paise", "overdue_paise", "received_milli", "damaged_milli",
                      "line_subtotal_paise", "goods_total_paise", "damaged_total_paise",
                      "order_status", "unit_cost_paise", "running_balance_paise",
                      "opening_balance_paise", "closing_balance_paise", "operation_id"):
            self.assertIn(f"pub {field}:", purchasing, f"purchasing.rs has no {field}")
        self.assertIn("pub stock_milli:", catalog)


class PinnedFigures(unittest.TestCase):
    """A pinned figure must be the one the product displayed at that point."""

    def test_no_stage_pins_a_closing_balance_it_did_not_earn(self):
        source = module_source(NATIVE)
        # The restart-after-partial-receipt stage used to demand 7500 here while
        # the preceding assertions had already credited the 500 variance, so the
        # statement read 8000. The stage now re-asserts the figure the product
        # itself showed before the restart.
        stage = source[source.index("Restart and recovery in the middle"):]
        stage = stage[: stage.index("Delivery challan") if "Delivery challan" in stage else 4000]
        self.assertIn("opening_balance = message_text", stage)
        self.assertIn("assert_closing_balance(FIRST_RECEIPT_ACCRUAL)", stage)

    def test_the_accounting_after_the_restart_is_the_pinned_one(self):
        source = module_source(NATIVE)
        # These are the figures the lifecycle produces after the restart, and the
        # audit's fixed constants describe exactly them.
        self.assertIn('message_visible("Supplier statement · closing balance ₹80.00")', source)
        self.assertIn('message_visible("Supplier statement · closing balance ₹50.00")', source)
        self.assertIn('message_visible("Supplier statement · closing balance ₹25.00")', source)
        self.assertIn("assert_closing_balance(12500)", source)
        self.assertIn("assert_closing_balance(0)", source)


class DialogDriverUse(unittest.TestCase):
    def test_the_acceptance_never_presses_save_without_the_shared_driver(self):
        source = module_source(NATIVE)
        self.assertIn("import native_dialog", source)
        self.assertIn("native_dialog.close_dialog(", source)
        self.assertIn("require_verified_entry=True", source)
        self.assertIn("process_id=app.process", source)
        # The old inline loop that re-resolved a dialog and clicked blind is gone.
        self.assertNotIn("any_live_dialog", source)

    def test_every_dialog_call_names_its_mode(self):
        source = module_source(NATIVE)
        calls = re.findall(r"pick_native_file\(([^\n]*)\)", source)
        self.assertTrue(calls)
        for call in calls:
            if "Choose encrypted Sornio backup" in call:
                self.assertIn('mode="open"', call, f"open dialog called without its mode: {call}")

    def test_every_export_enters_fresh_credentials_before_activation(self):
        tree = ast.parse(module_source(NATIVE))
        helper = next(node for node in ast.walk(tree)
                      if isinstance(node, ast.FunctionDef) and node.name == "export_backup")
        calls = [node.value for node in helper.body if isinstance(node, (ast.Expr, ast.Assign))
                 and isinstance(node.value, ast.Call)]
        self.assertEqual([(call.func.id, call.args[0].value) for call in calls[:4]], [
            ("fill", "Current Owner password"), ("fill", "Recovery passphrase"),
            ("fill", "Confirm recovery passphrase for export"), ("activate", "Export encrypted backup…"),
        ])
        direct = [node for node in ast.walk(tree) if isinstance(node, ast.Call)
                  and isinstance(node.func, ast.Name) and node.func.id == "activate"
                  and isinstance(node.args[0], ast.Constant) and node.args[0].value == "Export encrypted backup…"]
        self.assertEqual(direct, [calls[3]])

    def test_the_export_open_restart_export_regression_is_present(self):
        source = module_source(NATIVE)
        for marker in ("export-before-restart", "restart", "export-after-restart", "open-after-restart"):
            self.assertIn(marker, source, f"the dialog regression no longer records {marker}")
        self.assertIn("dialog-regression-result.json", source)


class WrongPasswordRefusalWiring(unittest.TestCase):
    """The restart wrong-password refusal must stay deterministic and genuine."""

    def test_launch_uses_the_diagnosing_refusal_helper(self):
        source = module_source(NATIVE)
        self.assertIn("import native_auth", source)
        # launch() drives the shared state machine, not an opaque single timeout.
        launch = source[source.index("def launch(setup=False):"):]
        launch = launch[: launch.index("\ndef ", 1)]
        self.assertIn("refuse_wrong_password()", launch)
        self.assertNotIn('wait_until(30, 0.5, lambda: message_visible("That password did not unlock', launch)

    def test_the_wrong_password_test_is_preserved(self):
        source = module_source(NATIVE)
        # The wrong-password attempt and the locked-state re-assertion remain.
        self.assertIn('wrong_password="WrongReviewPassword"', source)
        self.assertIn("refuse_wrong_password()", source)
        self.assertIn("assert_locked()", source)

    def test_refusal_helper_never_records_a_password_value(self):
        helper = module_source(HERE / "native_auth.py")
        # The diagnostic dict must not carry the password; only the account name,
        # button state and product alert copy are recorded.
        self.assertNotIn('"password":', helper)
        self.assertNotIn("wrong_password,", helper.split("diagnostic = {")[1].split("}")[0])
        self.assertIn('"expectedAccount": account', helper)

    def test_the_refusal_contract_test_is_wired_into_ci(self):
        workflow = (HERE.parent.parent / ".github/workflows/windows-local.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("test_native_auth.py", workflow)

    def test_launch_verifies_the_correct_password_unlock(self):
        source = module_source(NATIVE)
        launch = source[source.index("def launch(setup=False):"):]
        launch = launch[: launch.index("\ndef ", 1)]
        # The correct-password unlock is verified, with one genuine recovery, so a
        # dropped submit cannot leave the gate locked behind an opaque timeout.
        self.assertIn("if not setup and not poll(20, 0.25, workspace_unlocked):", launch)
        self.assertIn("submit_unlock_via_password()", launch)
        # The recovery is guarded: it fires only while the password field still
        # exists, so an already-open (or still-decrypting) workspace is never
        # asked for a missing field (the round-10 offline-fixture timeout), and
        # the unlock gets a longer window before the Business-name assertion.
        self.assertIn('title="Local password", control_type="Edit"', launch)
        self.assertIn(".exists(timeout=2)", launch)
        self.assertLess(launch.index(".exists(timeout=2)"),
                        launch.index("submit_unlock_via_password()"))
        self.assertIn("poll(40, 0.25, workspace_unlocked)", launch)

    def test_unlock_recovery_no_ops_when_the_gate_already_opened(self):
        source = module_source(NATIVE)
        tree = ast.parse(source)
        node = next(n for n in ast.walk(tree)
                    if isinstance(n, ast.FunctionDef) and n.name == "submit_unlock_via_password")
        body = ast.get_source_segment(source, node)
        self.assertIn("if workspace_unlocked():", body)
        self.assertIn('title="Local password", control_type="Edit"', body)
        self.assertLess(body.index("if workspace_unlocked():"), body.index('focus_control("Local password"'))
        self.assertLess(body.index(".exists(timeout=2)"), body.index('focus_control("Local password"'))


class HistoricalReceiptCoverage(unittest.TestCase):
    """The installed GST scenario must reopen the original receipt after the rate
    change and prove the invoice-time snapshot is unchanged (#10)."""

    def test_scenario_reopens_the_original_receipt_after_the_rate_change(self):
        source = module_source(HERE / "native_gst_scenario.py")
        rate_change = source.index('fill("GST rate (%)", "18")')
        reopen = source.index('activate("Open saved receipt")')
        self.assertLess(rate_change, reopen, "the original receipt must be reopened after the rate change")
        self.assertIn('activate("Find saved receipt")', source)
        self.assertIn('fill("Receipt ID to reopen", sale)', source)
        # Original components, the aggregate discount, the net line totals that
        # embed the invoice-time line discounts, and tenders are asserted on the
        # rendered receipt; the rendered content is captured as evidence. The
        # per-line discount paise are pinned by the post-run audit, not this
        # Text-only capture (the line <span> is a UIA Group, not a Text node).
        for needle in ("₹318.78", "₹297.00", "₹10.89", "₹3.00", "₹99.00", "₹198.00",
                       "₹120.00", "₹100.00", "₹98.78"):
            self.assertIn(needle, source)
        self.assertIn("gst-historical-receipt.json", source)
        self.assertIn("historical-sale-punjabi", source)
        # The three layouts are captured via screenshot(f"historical-sale-{layout}").
        self.assertIn('screenshot(f"historical-sale-{layout}")', source)
        # The layouts are named and each selection is verified before capture, so
        # a dropped keystroke cannot store one layout under another's filename.
        self.assertIn('for layout in ("a4", "58mm", "80mm"):', source)
        self.assertIn('select_paper("Paper layout", layout)', source)

    def test_audit_requires_the_historical_receipt_evidence(self):
        source = module_source(HERE / "check-gst-store.py")
        self.assertIn("gst-historical-receipt.json", source)
        self.assertIn("historical-sale-punjabi", source)
        self.assertIn("historical receipt reopened after rate change", source)


class InstalledFormReadiness(unittest.TestCase):
    """Two installed-app form defects, each exposed only after an earlier P0 was
    repaired: the shop-profile datalist field is a UIA ComboBox (not an Edit), and
    a post-restart credential keystroke can be dropped while the WebView settles,
    leaving the backup export action disabled."""

    def _function(self, name):
        source = module_source(NATIVE)
        tree = ast.parse(source)
        node = next(n for n in ast.walk(tree)
                    if isinstance(n, ast.FunctionDef) and n.name == name)
        return ast.get_source_segment(source, node)

    def test_fill_resolves_the_datalist_combobox(self):
        fill = self._function("fill")
        # The shop profile's "State / UT" is an <input list=...>; Chromium exposes
        # it as a ComboBox. fill must probe the control type rather than assume Edit.
        self.assertIn('control_type="ComboBox"', fill)
        self.assertIn('control_type = "Edit"', fill)
        self.assertIn("focus_control(title, control_type)", fill)
        # It is still filled through real keyboard input, not a value injection.
        self.assertIn('send_keys(text, with_spaces=True', fill)

    def test_the_state_field_is_the_apps_only_datalist(self):
        panel = (HERE / "src/ShopOnboardingPanel.tsx").read_text(encoding="utf-8")
        datalists = re.findall(r'list="([^"]+)"', panel)
        self.assertEqual(datalists, ["indian-states-list"])
        self.assertIn('htmlFor="shop-onboard-state">State / UT', panel)

    def test_export_verifies_the_action_enabled_before_invoking(self):
        export = self._function("export_backup")
        # The readiness gate runs after the three fills and before the activation.
        self.assertIn("if not poll(20, 0.25, export_action_enabled):", export)
        self.assertIn('wait_enabled("Export encrypted backup…", timeout=20)', export)
        self.assertLess(export.index("export_action_enabled"),
                        export.index('activation = activate("Export encrypted backup…")'))
        # A dropped keystroke is recovered by re-entering the credentials once.
        self.assertEqual(export.count('fill("Recovery passphrase", recovery_secret)'), 2)

    def test_export_readiness_reads_no_password_value(self):
        helper = self._function("export_action_enabled")
        self.assertIn(".is_enabled()", helper)
        self.assertNotIn("get_value", helper)
        self.assertNotIn("window_text", helper)


class CsvImportRow(unittest.TestCase):
    """The installed GST scenario's headerless 12-column CSV row must match the
    parser's column order. A misplaced unit (the 7-column habit) puts \"pcs\" where
    the parser reads purchase_price, failing validation and blocking the atomic
    import — the hosted scenario timed out waiting for the imported item."""

    def _row(self):
        source = module_source(HERE / "native_gst_scenario.py")
        match = re.search(r'fill\("Paste CSV rows", "([^"]+)"\)', source)
        self.assertIsNotNone(match, "the scenario no longer pastes a CSV row")
        return match.group(1).split(",")

    def test_the_row_uses_the_twelve_column_tax_aware_order(self):
        cols = self._row()
        self.assertEqual(len(cols), 12)
        name, sku, _category, purchase, price, stock, unit, hsn, classification, gst, _cess, _fixed = cols
        self.assertEqual((name, sku, unit), ("GST CSV sample", "GST-CSV", "pcs"))
        # The parser reads purchase_price, selling_price and opening_stock from
        # columns 4-6; each must be numeric, never the unit string.
        for value in (purchase, price, stock):
            self.assertRegex(value, r"^\d+(\.\d+)?$")
        # The explicit zero-rate override the persisted audit asserts.
        self.assertEqual((hsn, classification, gst), ("1006", "taxable", "0"))

    def test_the_parser_order_matches_the_row(self):
        parser = (HERE / "src/csv-import.ts").read_text(encoding="utf-8")
        self.assertIn("name, sku, category, rawPurchasePrice, rawPrice, rawStock, rawUnit,", parser)


class CreditSplitOrder(unittest.TestCase):
    """For a retail/split tender the credit-customer lookup only renders after a
    credit split amount is entered; selecting the customer first timed out on a
    field that was not yet on screen."""

    def test_the_credit_split_precedes_the_customer_lookup(self):
        source = module_source(HERE / "native_gst_scenario.py")
        split = source.index('fill("Split customer credit amount (₹)", "98.78")')
        lookup = source.index('fill("Find credit customer", "gst-review-customer")')
        self.assertLess(split, lookup, "the credit split must be entered before the customer lookup appears")
        # The tender is chosen through the verified selector (a bare positional
        # keystroke could leave the sale on Cash); it must still precede the split.
        self.assertLess(source.index("\n    select_split_tender()\n"), split)

    def test_the_lookup_requires_a_positive_credit_split(self):
        panel = (HERE / "src/CheckoutPanel.tsx").read_text(encoding="utf-8")
        self.assertIn("tender === 'retail' && allocation.creditPaise > 0", panel)


class KeystrokeReliability(unittest.TestCase):
    """The hosted runner drops keystrokes while a freshly loaded WebView wires its
    input handlers. fill() must verify a plain edit received its text and re-enter
    once, and ComboBox type-ahead must send the spaces in option names."""

    def _fill(self):
        source = module_source(NATIVE)
        tree = ast.parse(source)
        node = next(n for n in ast.walk(tree)
                    if isinstance(n, ast.FunctionDef) and n.name == "fill")
        return ast.get_source_segment(source, node)

    def test_fill_verifies_and_reenters_a_plain_edit(self):
        fill = self._fill()
        self.assertIn("observed = control.get_value()", fill)
        self.assertIn("observed is not None and observed != text", fill)
        # Two type passes: the original and the verified re-entry.
        self.assertEqual(fill.count("send_keys(text, with_spaces=True, with_newlines=True, pause=0.01)"), 2)

    def test_fill_never_reads_a_password_value(self):
        fill = self._fill()
        # The value read is guarded to plain Edits and wrapped so a password input
        # (no UIA ValuePattern -> get_value raises) is skipped, never recorded.
        self.assertIn('if control_type == "Edit" and text:', fill)
        self.assertIn("except Exception:", fill)
        self.assertIn("observed = None", fill)

    def test_item_selection_uses_verified_closed_select_typeahead(self):
        source = module_source(HERE / "native_gst_scenario.py")
        self.assertIn('choose_item("Item to configure", "GST P1 sample")', source)
        self.assertIn('choose_item("Item", "GST vendor sample")', source)
        # Closed-select type-ahead sends the option-name spaces and verifies the
        # selection; the fragile Alt+Down dropdown / Enter sequence is gone.
        self.assertIn("keys(name, with_spaces=True, vk_packet=False, pause=0.05)", source)
        self.assertIn("wrapper.selected_text()", source)
        self.assertNotIn("%{DOWN}GST", source)

    def test_activate_prefers_uia_invoke_over_a_droppable_space(self):
        source = module_source(NATIVE)
        tree = ast.parse(source)
        node = next(n for n in ast.walk(tree)
                    if isinstance(n, ast.FunctionDef) and n.name == "activate")
        body = ast.get_source_segment(source, node)
        # An offscreen button is scrolled into view, then a genuine UIA Invoke is
        # attempted; keyboard SPACE remains only as the fallback for controls that
        # expose no Invoke pattern.
        self.assertIn("control.iface_scroll_item.ScrollIntoView()", body)
        self.assertIn("native_activation.invoke_button(control)", body)
        self.assertIn("except native_activation.InvocationUnavailable:", body)
        self.assertIn('send_keys("{SPACE}", pause=0.1)', body)
        self.assertLess(body.index("ScrollIntoView"), body.index("invoke_button"))
        self.assertLess(body.index("invoke_button"), body.index('send_keys("{SPACE}"'))

    def test_focus_scrolls_an_offscreen_target_into_view_before_focusing(self):
        source = module_source(NATIVE)
        tree = ast.parse(source)
        node = next(n for n in ast.walk(tree)
                    if isinstance(n, ast.FunctionDef) and n.name == "focus_control")
        body = ast.get_source_segment(source, node)
        # An offscreen field (the setup "Confirm password" edit, long-receipt
        # actions) is scrolled into view before native_focus runs: native_focus
        # only acts on a visible control and Tab cannot reach an offscreen target.
        self.assertIn("iface_scroll_item.ScrollIntoView()", body)
        self.assertIn("native_focus.focus_control(", body)
        self.assertLess(body.index("ScrollIntoView"), body.index("native_focus.focus_control"))

    def test_tax_save_is_verified_and_names_a_refusal(self):
        # The rate-change save timed out on every hosted round with the form
        # present: a dropped submit left no message, and the log-slice annotation
        # hid the editor status. The save now confirms the durable message, names
        # a terminal refusal, and re-activates once only for a dropped submit.
        source = module_source(HERE / "native_gst_scenario.py")
        tree = ast.parse(source)
        node = next(n for n in ast.walk(tree)
                    if isinstance(n, ast.FunctionDef) and n.name == "save_tax_details")
        body = ast.get_source_segment(source, node)
        self.assertIn('activate("Save GST details")', body)
        self.assertIn('ui.message_visible("GST details saved")', body)
        self.assertIn("GST details save was refused:", body)
        self.assertIn("GST details save did not confirm.", body)
        # Exactly two activations: the original and one dropped-submit recovery.
        self.assertEqual(body.count('activate("Save GST details")'), 2)
        # A refusal is raised before any retry, never retried into a conflict.
        self.assertLess(body.index("was refused"), body.rindex('activate("Save GST details")'))
        self.assertIn("save_tax_details()", source)
        self.assertNotIn('wait("GST details saved")', source)

    def test_failure_annotation_keeps_the_full_dump_in_order(self):
        # Block-buffered stdout flushed after the stderr traceback, so the old
        # 40-line tail captured a reordered middle slice and hid the editor
        # status. Focused failure markers now precede the bounded fallback dump.
        runner = (HERE / "lib" / "invoke-native-check.ps1").read_text(encoding="utf-8")
        self.assertIn("$env:PYTHONUNBUFFERED = '1'", runner)
        self.assertIn("Select-Object -Last 200", runner)
        self.assertIn("PHASE23_RESTART_AFTER_", runner)
        self.assertIn("$tracebackStart", runner)
        self.assertIn("$focused.Count -gt 0", runner)
        self.assertNotIn("Select-Object -Last 40", runner)
        # The interpreter flag must not change the forwarded argv contract.
        self.assertIn("$cmd = @('apps/desktop/check-native.py') + $stageArgs", runner)

    def test_tax_editor_prepopulates_an_explicit_zero_fixed_cess(self):
        # R23 round 10 named the refusal: "Enter percentages to 2 decimals … Use 0
        # for an explicit zero." draftFromRow rendered a saved zero fixed cess as
        # blank (formatPaiseInput's default), but saveTax requires a parseable
        # explicit zero, so loading a saved row and pressing Save failed its own
        # validation. The editor must pre-populate '0' so the row round-trips.
        source = (HERE / "src" / "InventoryPanel.tsx").read_text(encoding="utf-8")
        self.assertIn("formatPaiseInput(row.cessFixedPaise, '0')", source)
        self.assertNotIn("cessFixedRupees: row ? formatPaiseInput(row.cessFixedPaise) :", source)

    def test_supplier_order_catalogue_refreshes_with_the_panel(self):
        # R23 round 12: the new-PO "Item" select never appeared because SupplierPanel
        # loaded products only on mount. Every panel stays mounted in the single-page
        # workspace, so the mount-only load captured the empty startup catalogue and
        # the form (gated on products.length > 0) never rendered after items were
        # added in-session. The products effect must refresh with refreshToken.
        source = (HERE / "src" / "SupplierPanel.tsx").read_text(encoding="utf-8")
        effect = next(line for line in source.splitlines()
                      if "void loadProducts()" in line)
        self.assertIn("[canRead, loadProducts, refreshToken]", effect)
        self.assertIn("manageOrder && products.length > 0", source)


class AuditScheduling(unittest.TestCase):
    def test_the_audit_step_runs_even_when_the_gui_stage_failed(self):
        workflow = (HERE.parent.parent / ".github/workflows/windows-local.yml").read_text(
            encoding="utf-8"
        )
        step = workflow[workflow.index("Audit the persisted purchasing state"):]
        self.assertIn("if: always()", step[:2000])
        # It must not be softened to continue-on-error, which would hide an
        # audit failure behind a green step.
        self.assertNotIn("continue-on-error", step[:2000])

    def test_the_dialog_driver_test_is_wired_into_ci(self):
        workflow = (HERE.parent.parent / ".github/workflows/windows-local.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("test_native_dialog.py", workflow)

    def test_the_node_receipt_suite_is_wired_into_ci(self):
        # The receipt components' own Node suite was never run by CI, so a
        # required prop added to ReceiptGstSummary went unnoticed until the
        # installed fixture. It must run right after the frontend build, where
        # the desktop dependencies already exist.
        workflow = (HERE.parent.parent / ".github/workflows/windows-local.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("npm run test:split-payments", workflow)
        build = workflow.index("Build bundled frontend")
        self.assertLess(build, workflow.index("npm run test:split-payments"))


class BaselineUpgradeSeed(unittest.TestCase):
    """The shared fixture must drive the immutable 0.3.0 UI without weakening 0.4.0 checks."""

    UPGRADE = HERE / "check-upgrade.ps1"

    def test_phase23_upgrade_failure_is_checkpointed_before_failing_the_job(self):
        workflow = (HERE.parent.parent / ".github/workflows/windows-local.yml").read_text(encoding="utf-8")
        step = workflow[workflow.index("Verify genuine 0.3.0 -> 0.4.0 Windows in-place upgrade"):]
        step = step[:step.index("      - name: Audit offline Windows installation")]
        for required in (
            "upgrade-preflight: resolve installers and audit bridges",
            "-ErrorAction Stop",
            "scripts/phase23-upgrade-diagnostics.py",
            "installerEvidence",
            "Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256",
            "$env:GITHUB_STEP_SUMMARY",
            "throw $failure",
            "Sornio-Phase23-Evidence",
            "if: always()",
        ):
            self.assertIn(required, workflow if required in ("Sornio-Phase23-Evidence", "if: always()") else step)
        self.assertIn("upgrade-failure-checkpoint.json", (HERE.parent.parent / "scripts/phase23-upgrade-diagnostics.py").read_text(encoding="utf-8"))

    def test_phase23_upgrade_splats_named_script_parameters(self):
        workflow = (HERE.parent.parent / ".github/workflows/windows-local.yml").read_text(encoding="utf-8")
        step = workflow[workflow.index("Verify genuine 0.3.0 -> 0.4.0 Windows in-place upgrade"):]
        step = step[:step.index("      - name: Audit offline Windows installation")]
        # Array splatting sends literal "-ParameterName" strings positionally
        # to a PowerShell script; the keys below must be named bindings.
        match = re.search(r"\$upgradeArgs\s*=\s*@\{\s*(.*?)\n\s*\}", step, re.S)
        self.assertIsNotNone(match, "Upgrade invocation must use named hashtable splatting")
        mapping = dict(re.findall(r"^\s*(\w+)\s*=\s*(.+?)\s*$", match.group(1), re.M))
        self.assertEqual(mapping, {
            "OldInstallerPath": "$old",
            "NewInstallerPath": "$new",
            "AuditBridgePath": "'apps/desktop/src-tauri/target/release/examples/cashier_review_bridge.exe'",
            "BaselineAuditBridgePath": "'baseline-src/apps/desktop/src-tauri/target/release/examples/cashier_review_bridge.exe'",
            "OutputDir": "$evidenceDir",
        })
        params = self.UPGRADE.read_text(encoding="utf-8").split("Set-StrictMode", 1)[0]
        self.assertEqual(set(mapping), set(re.findall(r"\[string\]\s*\$(\w+)", params)))
        self.assertIn("& ./apps/desktop/check-upgrade.ps1 @upgradeArgs 2>&1 | Tee-Object", step)
        self.assertNotIn("$upgradeArgs = @(", step)

    def test_the_baseline_seed_declares_its_mode(self):
        script = self.UPGRADE.read_text(encoding="utf-8")
        seed = next(line for line in script.splitlines()
                    if "Invoke-NativeCheck 'seed 0.3.0 installed workspace'" in line)
        self.assertIn("@('--baseline')", seed,
                      "the 0.3.0 seed must declare that the build predates UI localization")

    def test_the_fixture_accepts_the_baseline_mode(self):
        source = module_source(NATIVE)
        self.assertIn("['--baseline']", source, "argv validation must accept --baseline")
        self.assertIn('BASELINE = "--baseline" in sys.argv', source)

    def test_baseline_launch_proves_counter_instead_of_requiring_overview(self):
        source = module_source(NATIVE)
        launch = source[source.index("def launch(setup=False):"):]
        launch = launch[: launch.index("\ndef ", 1)]
        self.assertIn('landing_area = "counter" if BASELINE else "overview"', launch)
        self.assertIn("CURRENT_AREA = landing_area", launch)
        self.assertIn('auto_id=f"area-{landing_area}", visible_only=True', launch)
        self.assertIn('landing_name = "baseline-counter" if BASELINE else "overview"', launch)

    def test_baseline_panels_are_visible_without_invented_navigation(self):
        source = module_source(NATIVE)
        navigation = source[source.index("def activate_work_area(area):"):]
        navigation = navigation[: navigation.index("\ndef ", 1)]
        baseline = navigation.split("if BASELINE:", 1)[1].split(
            "\n        return\n    for attempt", 1,
        )[0]
        self.assertIn('auto_id=f"area-{area}", visible_only=True', baseline)
        self.assertIn("CURRENT_AREA = area", baseline)
        self.assertIn("focus_control performs the real", baseline)
        self.assertNotIn("nav-{area}", baseline)
        self.assertNotIn("activate_link", source)

    def test_supplier_seed_waits_for_the_enabled_form_not_the_refresh_copy(self):
        # Run 51634206111 waited for a 0.4.0-only message on the genuine 0.3.0 UI.
        seed = module_source(NATIVE).split('mark_purchasing_stage("supplier-form")', 1)[1]
        before_input = seed.split('fill("Supplier ID"', 1)[0]
        self.assertRegex(
            before_input,
            r'(?s)ensure_disclosure_open\("Add supplier", "Supplier ID"\).*?wait_enabled\("Save supplier"\)',
        )
        self.assertNotIn("message_visible(", before_input)

        for version, panel in (
            ("0.4.0", module_source(HERE / "src/SupplierPanel.tsx")),
            ("0.3.0", baseline_source("SupplierPanel.tsx")),
        ):
            with self.subTest(version=version):
                if panel is None:
                    self.skipTest("Requires the pinned 0.3.0 source (checked by CI preflight)")
                # The Save control must remain disabled until the native list read succeeds.
                self.assertIn("const [ready, setReady] = useState(false);", panel)
                self.assertIn("const blocked = disabled || busy || !ready;", panel)
                form = panel.split('<form onSubmit={saveSupplier}>', 1)[1].split('</form>', 1)[0]
                self.assertRegex(
                    form,
                    r'(?s)<fieldset disabled=\{blocked\}>.*?<button type="submit">Save supplier</button>.*?</fieldset>',
                )

    def test_only_the_assamese_stages_are_skipped_on_the_baseline(self):
        tree = ast.parse(module_source(NATIVE))
        guarded = set()
        for node in ast.walk(tree):
            if not isinstance(node, ast.If):
                continue
            names = {n.func.id for n in ast.walk(node)
                     if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)}
            if "verify_assamese_receipt" in names or "verify_assamese_quantity" in names:
                self.assertIn("BASELINE", ast.unparse(node.test),
                              "the Assamese stages must be gated on the declared baseline mode")
                guarded.update(names & {"verify_assamese_receipt", "verify_assamese_quantity"})
        self.assertEqual(guarded, {"verify_assamese_receipt", "verify_assamese_quantity"})
        # The skip is explicit and announced, never a silent probe-and-pass.
        self.assertIn("predates the UI language picker", module_source(NATIVE))


class ReceiptLanguageSelection(unittest.TestCase):
    """A select that grows an option must not silently change a positional key."""

    SCENARIO = HERE / "native_gst_scenario.py"

    def option_values(self, component):
        source = (HERE / "src" / component).read_text(encoding="utf-8")
        start = source.index("Receipt language")
        markup = source[start:source.index("</select>", start)]
        return re.findall(r'<option value="([a-z]{2})">', markup)

    def test_the_harness_order_matches_both_receipt_selects(self):
        # Assamese was appended after Punjabi, so `{END}` stopped meaning Punjabi.
        # The harness now derives the position from a declared order; that order
        # must stay identical to the DOM order of BOTH receipts.
        tree = ast.parse(self.SCENARIO.read_text(encoding="utf-8"))
        declared = next(node.value for node in ast.walk(tree)
                        if isinstance(node, ast.Assign)
                        and any(isinstance(t, ast.Name) and t.id == "receipt_languages"
                                for t in node.targets))
        names = [element.value for element in declared.elts]
        for component in ("SavedInvoice.tsx", "SavedReturnReceipt.tsx"):
            values = self.option_values(component)
            self.assertEqual(values, ["en", "pa", "as"],
                             f"{component} receipt-language option order changed")
            self.assertEqual(len(names), len(values),
                             f"harness order no longer matches {component}")
        self.assertEqual(names[1], "ਪੰਜਾਬੀ", "index 1 must remain Punjabi")

    def test_no_receipt_language_is_chosen_by_a_raw_positional_keystroke(self):
        source = self.SCENARIO.read_text(encoding="utf-8")
        self.assertFalse(re.search(r'select\("Receipt language', source),
                         "receipt language must go through the verified selector")
        tree = ast.parse(source)
        helper = next(node for node in ast.walk(tree)
                      if isinstance(node, ast.FunctionDef) and node.name == "select_receipt_language")
        body = ast.unparse(helper)
        self.assertIn("selected_text()", body)
        self.assertIn("expected_text", body)
        self.assertIn("raise AssertionError", body)
        calls = [node for node in ast.walk(tree) if isinstance(node, ast.Call)
                 and isinstance(node.func, ast.Name) and node.func.id == "select_receipt_language"]
        self.assertEqual(len(calls), 6, "three receipts, each switched to Punjabi and back")

    def test_every_load_bearing_select_is_verified(self):
        """A dropped positional key must fail at the select, not at a later fill.

        Each of these has cost a full Windows run: the tender left the sale on
        Cash, the receipt language silently became Assamese, and the discount kind
        left "% off" selected so "Amount off (₹)" never rendered.
        """
        source = self.SCENARIO.read_text(encoding="utf-8")
        tree = ast.parse(source)
        helpers = (
            ("select_split_tender", "Transaction type", "Split cash amount (₹)"),
            ("select_discount_type", "Discount type", "Amount off (₹)"),
        )
        for name, label, field in helpers:
            self.assertNotIn(f'select("{label}"', source,
                             f"{name} must not be driven by a bare keystroke")
            helper = next(node for node in ast.walk(tree)
                          if isinstance(node, ast.FunctionDef) and node.name == name)
            body = ast.unparse(helper)
            self.assertIn(field, body, f"{name} must wait for the field only its option renders")
            self.assertIn("poll(", body)
            self.assertIn("raise AssertionError", body)
            calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call)
                     and isinstance(n.func, ast.Name) and n.func.id == name]
            self.assertEqual(len(calls), 1, f"{name} must be used at its call site")

    def test_no_gst_selection_is_left_unverified(self):
        """Every select in this scenario must prove its result.

        A dropped key either fails a later fill (tender, discount kind, goods
        receipt) or silently mislabels evidence (paper layouts) or changes the
        maths (inclusive vs exclusive pricing). None may be a bare keystroke.
        """
        source = self.SCENARIO.read_text(encoding="utf-8")
        bare = [n for n in ast.walk(ast.parse(source)) if isinstance(n, ast.Call)
                and isinstance(n.func, ast.Name) and n.func.id == "select"]
        self.assertEqual(bare, [], "no GST selection may be driven by a bare keystroke")
        # Paper option order must match the two components' DOM order.
        for path, marker, expected in (
                ("src/SavedInvoice.tsx", 'aria-label="Paper layout"', ["a4", "58mm", "80mm"]),
                ("src/SavedReturnReceipt.tsx", 'id="return-receipt-layout"', ["58mm", "80mm", "a4"])):
            panel = (HERE / path).read_text(encoding="utf-8")
            start = panel.index(marker)
            markup = panel[start:panel.index("</select>", start)]
            self.assertEqual(re.findall(r'<option value="([a-z0-9]+)">', markup), expected)
        helper = next(n for n in ast.walk(ast.parse(source))
                      if isinstance(n, ast.FunctionDef) and n.name == "select_paper")
        self.assertIn("paper_orders", ast.unparse(helper))
        self.assertIn("selected_text()", ast.unparse(helper))
        self.assertIn("raise AssertionError", ast.unparse(helper))

    def test_the_gst_tab_and_goods_receipt_are_verified(self):
        source = self.SCENARIO.read_text(encoding="utf-8")
        self.assertNotIn('select("Goods receipt"', source,
                         "the goods receipt must not be chosen by a bare keystroke")
        tree = ast.parse(source)
        for name, marker in (("open_gst_tab", "Edit GST settings"),
                             ("select_goods_receipt", "Quantity to return")):
            helper = next(n for n in ast.walk(tree)
                          if isinstance(n, ast.FunctionDef) and n.name == name)
            body = ast.unparse(helper)
            self.assertIn(marker, body, f"{name} must wait for what only its success renders")
            self.assertIn("poll(", body)
            self.assertIn("raise AssertionError", body)
            calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call)
                     and isinstance(n.func, ast.Name) and n.func.id == name]
            self.assertEqual(len(calls), 1, f"{name} must be used at its call site")
        # The placeholder is index 0, so "selected" must exclude it.
        helper = next(n for n in ast.walk(tree)
                      if isinstance(n, ast.FunctionDef) and n.name == "select_goods_receipt")
        self.assertIn("Choose a receipt", ast.unparse(helper))

    def test_checkboxes_are_verified_and_never_untoggled_by_a_retry(self):
        # A dropped {SPACE} on the item's GST override left "HSN / SAC …" absent
        # and the next fill timed out. The helper must prove the toggle state and
        # only press when the box is off, so a retry cannot undo a landed tick.
        tree = ast.parse(self.SCENARIO.read_text(encoding="utf-8"))
        helper = next(n for n in ast.walk(tree)
                      if isinstance(n, ast.FunctionDef) and n.name == "check")
        body = ast.unparse(helper)
        self.assertIn("get_toggle_state()", body)
        self.assertIn("if not toggled():", body)
        self.assertIn("raise AssertionError", body)
        self.assertIn("expected_field", body)
        # The two section-revealing ticks must name the field they reveal.
        calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call)
                 and isinstance(n.func, ast.Name) and n.func.id == "check"]
        with_field = {c.args[0].value: c.args[1].value for c in calls if len(c.args) > 1}
        self.assertEqual(
            with_field.get("Set GST details with this item (otherwise it inherits shop defaults)"),
            "HSN / SAC (4, 6 or 8 digits, optional)")
        self.assertEqual(
            with_field.get("Shop is GST-registered (print GSTIN on tax invoices)"),
            "15-character GSTIN")

    def test_the_discount_helper_targets_the_fixed_bill_discount(self):
        # "Amount off (₹)" exists only for invoice_fixed, the LAST option.
        panel = (HERE / "src/CheckoutPanel.tsx").read_text(encoding="utf-8")
        start = panel.index('id="discount-kind"')
        markup = panel[start:panel.index("</select>", start)]
        values = re.findall(r'<option value="([a-z_]+)">', markup)
        self.assertEqual(values, ["item_percent", "item_fixed", "invoice_percent", "invoice_fixed"])
        source = self.SCENARIO.read_text(encoding="utf-8")
        helper = next(n for n in ast.walk(ast.parse(source))
                      if isinstance(n, ast.FunctionDef) and n.name == "select_discount_type")
        options = next(n.value for n in ast.walk(helper)
                       if isinstance(n, ast.Assign)
                       and any(isinstance(t, ast.Name) and t.id == "options" for t in n.targets))
        self.assertEqual(len(options.elts), len(values),
                         "the harness option order must match the product's discount select")
        self.assertIn("Bill · ₹ off", ast.unparse(helper))


class TenderSelection(unittest.TestCase):
    """A dropped type-ahead keystroke must not read as a missing field."""

    def test_the_split_tender_is_never_selected_by_an_unverified_keystroke(self):
        source = module_source(NATIVE)
        # The hosted runner delivered 'u{TAB}' twice and dropped it once, leaving
        # the sale on Cash; the next fill then timed out 45s with no cause.
        self.assertFalse('send_keys("u{TAB"' in source,
                         "the split tender must not be selected by an unverified type-ahead keystroke")
        tree = ast.parse(source)
        selections = [node for node in ast.walk(tree) if isinstance(node, ast.Call)
                      and isinstance(node.func, ast.Name) and node.func.id == "select_tender"]
        chosen = sorted(tuple(arg.value for arg in call.args) for call in selections)
        self.assertEqual(chosen, [
            ("Credit", "Credit customer reference"),
            ("UPI / card / split", "Split cash amount (₹)"),
            ("UPI / card / split", "Split cash amount (₹)"),
            ("UPI / card / split", "Split cash amount (₹)"),
            ("UPI / card / split", "Split cash amount (₹)"),
        ], "every transaction-type selection must be verified against its own field")
        # No raw keystroke may drive that select outside the helper.
        helper = next(node for node in ast.walk(tree)
                      if isinstance(node, ast.FunctionDef) and node.name == "select_tender")
        outside = [node for node in ast.walk(tree) if isinstance(node, ast.Constant)
                   and node.value == "Transaction type" and not
                   (helper.lineno <= node.lineno <= helper.end_lineno)]
        self.assertEqual(outside, [], "Transaction type must only be driven by select_tender")

    def test_the_ui_language_is_switched_through_the_verified_helper(self):
        tree = ast.parse(module_source(NATIVE))
        helpers = {node.name: node for node in ast.walk(tree)
                   if isinstance(node, ast.FunctionDef)}
        for name in ("select_assamese", "select_english"):
            body = ast.unparse(helpers[name])
            self.assertIn("select_ui_language(", body,
                          f"{name} must use the verified language selection")
        driver = ast.unparse(helpers["select_ui_language"])
        # It re-focuses and retries rather than trusting one keystroke, and it
        # waits for copy that only renders in the target language.
        self.assertIn("focus_ui_language_picker()", driver)
        self.assertIn("expected_texts", driver)
        self.assertIn("poll(", driver)
        self.assertIn("{HOME}", driver)
        self.assertIn("{END}", driver)
        self.assertIn("raise AssertionError", driver)

    def test_selection_proves_the_tender_changed_and_has_a_deterministic_fallback(self):
        tree = ast.parse(module_source(NATIVE))
        helper = next(node for node in ast.walk(tree)
                      if isinstance(node, ast.FunctionDef) and node.name == "select_tender")
        body = ast.unparse(helper)
        # It waits for a field that only exists for the requested tender...
        self.assertIn("expected_field", body)
        self.assertIn("poll(", body)
        # ...and retries with positional navigation rather than trusting one key.
        self.assertIn("{HOME}", body)
        self.assertIn("{DOWN}", body)
        self.assertIn("raise AssertionError", body)


class InstalledAppearanceWiring(unittest.TestCase):
    """R25 installed appearance stage must survive real radio and launch contracts."""

    def test_launch_signature_is_stable_and_consumes_gate_tone_once(self):
        tree = ast.parse(module_source(NATIVE))
        launch = next(n for n in ast.walk(tree)
                      if isinstance(n, ast.FunctionDef) and n.name == "launch")
        args = [a.arg for a in launch.args.args]
        self.assertEqual(args, ["setup"])
        self.assertEqual(ast.unparse(launch.args.defaults[0]), "False")
        body = ast.unparse(launch)
        self.assertIn("global app, window, NEXT_GATE_TONE", body)
        self.assertIn("gate_tone, NEXT_GATE_TONE = (NEXT_GATE_TONE, None)", body)
        self.assertLess(body.index("capture_tone_matches(gate_png, gate_tone)"),
                        body.index("refuse_wrong_password()"))

    def test_assamese_quantity_reads_a_fresh_polled_handle(self):
        tree = ast.parse(module_source(NATIVE))
        stage = next(n for n in ast.walk(tree)
                     if isinstance(n, ast.FunctionDef) and n.name == "verify_assamese_quantity")
        body = ast.unparse(stage)
        self.assertNotIn("qty.get_value()", body)
        # R33 integration: R31's inline fresh-handle poll and R32's shared
        # native_focus.wait_for_edit_value implement the same discipline
        # (re-resolve on every poll, exact-value pass criterion); the merged
        # harness uses the shared helper, whose polling semantics are unit
        # tested in test_native_focus. Assert that form at equal strength.
        self.assertIn("native_focus.wait_for_edit_value(", body)
        self.assertIn("'1.250'", body)
        self.assertIn("observed", body)

    def test_appearance_radios_scroll_into_view_and_verify_every_saved_selection(self):
        tree = ast.parse(module_source(NATIVE))
        funcs = {n.name: ast.unparse(n) for n in ast.walk(tree) if isinstance(n, ast.FunctionDef)}
        self.assertIn("ScrollIntoView()", funcs["radio_control"])
        self.assertIn("require_selected_radio(mode)", funcs["select_appearance"])
        self.assertIn("appearance_radio_details()", funcs["require_selected_radio"])

    def test_corrupt_sidecar_recovery_never_reclicks_an_already_checked_radio(self):
        source = module_source(NATIVE)
        tree = ast.parse(source)
        stage = next(n for n in ast.walk(tree)
                     if isinstance(n, ast.FunctionDef)
                     and n.name == "verify_appearance_restart_and_recovery")
        body = ast.unparse(stage)
        self.assertIn("NEXT_GATE_TONE = 'dark'", body)
        self.assertIn("NEXT_GATE_TONE = 'light'", body)
        corrupt = body.index("sidecar.write_bytes(")
        # After corruption the picker falls back to System in-session, so System
        # is already checked; clicking it fires no React onChange. Verify UIA
        # selection, then transition System -> Dark -> System with real changes.
        self.assertLess(corrupt, body.index("selected_radio('system')"))
        self.assertLess(body.index("selected_radio('system')"),
                        body.index("select_appearance('dark')", corrupt))
        self.assertLess(body.index("select_appearance('dark')", corrupt),
                        body.index("select_appearance('system')", corrupt))



class StockActionStages(unittest.TestCase):
    """R28's stock stages must be driven as stages, not as an old disclosure.

    R28.1 replaced the stock area's stacked forms — including the
    "Bulk CSV product import (for shop setup)" <details> — with four ARIA
    stages (add, count, GST details, bulk CSV). The installed GST fixture kept
    addressing the removed summary and waited 45 s for a control the product had
    deliberately replaced. These checks keep the harness and the product's stage
    ids/names in step, and keep the last run's stale selector out.
    """

    def setUp(self):
        self.source = module_source(NATIVE)
        self.scenario = module_source(HERE / "native_gst_scenario.py")
        self.inventory = (HERE / "src/InventoryPanel.tsx").read_text(encoding="utf-8")
        self.workspace = (HERE / "src/StockWorkspace.tsx").read_text(encoding="utf-8")

    def test_the_helper_reaches_a_stage_by_stable_automation_id(self):
        tree = ast.parse(self.source)
        helper = next(n for n in ast.walk(tree)
                      if isinstance(n, ast.FunctionDef) and n.name == "open_stock_stage")
        body = ast.unparse(helper)
        self.assertIn("stock-tab-{stage}", body)
        self.assertIn("auto_id=", body)
        self.assertIn("TabItem", body)
        self.assertIn("revealed_visible()", body)
        self.assertIn("raise AssertionError", body)
        self.assertIn("BASELINE", body, "the 0.3.0 baseline has no stock stages")

    def test_every_declared_stage_exists_in_the_product_tab_list(self):
        # The harness's stage table is the single place stage ids and names live.
        tree = ast.parse(self.source)
        stages = next(n.value for n in ast.walk(tree)
                      if isinstance(n, ast.Assign)
                      and any(isinstance(t, ast.Name) and t.id == "STOCK_STAGES" for t in n.targets))
        pairs = [(e.elts[0].value, e.elts[1].value) for e in stages.elts]
        # The product derives the tab id from the same label list, so each pair
        # must appear with that exact label in the panel and that id prefix.
        self.assertIn("idPrefix=\"stock\"", self.workspace)
        tabbar = (HERE / "src/workspaceTabs.tsx").read_text(encoding="utf-8")
        self.assertIn("id={`${idPrefix}-tab-${tab.id}`}", tabbar)
        self.assertIn('role="tab"', tabbar)
        for stage_id, label in pairs:
            with self.subTest(stage=stage_id):
                self.assertIn(f"id: '{stage_id}' as const, label: '{label}'", self.inventory)
        self.assertEqual([sid for sid, _ in pairs], ["items", "receive", "gst", "import"],
                         "the stage order must match the product's tab order")

    def test_the_obsolete_csv_disclosure_is_not_addressed_any_more(self):
        self.assertNotIn("Bulk CSV product import (for shop setup)", self.scenario,
                         "the removed <summary> must not be addressed by installed acceptance")
        self.assertNotIn("open_disclosure(\"Bulk CSV", self.scenario)
        self.assertIn('open_stock_stage("import", "Paste CSV rows")', self.scenario)
        call = self.scenario.index('open_stock_stage("import", "Paste CSV rows")')
        self.assertLess(call, self.scenario.index('fill("Paste CSV rows"'),
                        "the import stage must open before its field is filled")
        self.assertLess(call, self.scenario.index('activate("Import CSV rows")'),
                        "the rows must be imported through the stage the product exposes")

    def test_the_gst_details_stage_is_opened_before_its_item_select(self):
        calls = re.findall(r'open_stock_stage\("([^"]+)", "([^"]+)"', self.source + self.scenario)
        self.assertIn(("receive", "Quantity change"), calls)
        self.assertIn(("import", "Paste CSV rows"), calls)
        self.assertIn(("gst", "Item to configure"), calls)
        # A stage that is opened must name a control only that stage renders.
        for stage, revealed in calls:
            with self.subTest(stage=stage):
                self.assertTrue(revealed)


class PaymentRecordScope(unittest.TestCase):
    """"Review manual match" repeats once per pending payment.

    The installed retail stage reconciled a split bill. A title lookup for the
    action alone finds whichever record rendered first and asserts nothing about
    which payment was matched; the register now names each record (tender and
    amount) and acceptance scopes the action to the intended one.
    """

    def setUp(self):
        self.source = module_source(NATIVE)
        self.retail = (HERE / "src/RetailPanel.tsx").read_text(encoding="utf-8")

    def test_the_register_names_each_payment_and_refund_record(self):
        self.assertIn(
            'role="group" aria-label={`${p.method.toUpperCase()} payment ${money(p.amountPaise)}`}',
            self.retail,
        )
        self.assertIn('role="group" aria-label={`Refund ${money(f.amountPaise)}`}', self.retail)

    def test_the_match_is_driven_by_the_named_record_not_a_label_prefix(self):
        self.assertNotIn('activate_prefix("Review manual match ")', self.source,
                         "a title-prefix lookup cannot say which payment was matched")
        tree = ast.parse(self.source)
        helper = next(n for n in ast.walk(tree)
                      if isinstance(n, ast.FunctionDef)
                      and n.name == "activate_payment_action")
        body = ast.unparse(helper)
        self.assertIn('control_type=\'Group\'', body)
        self.assertIn("descendants(control_type=\'Button\')", body)
        self.assertIn("poll(", body)
        self.assertIn("raise AssertionError", body)
        # The intended record is the UPI half of the ₹5.00 + ₹5.63 split.
        self.assertIn('activate_payment_action("UPI payment ₹5.63", "Review manual match")',
                      self.source)
        self.assertIn('fill("Bank statement amount (₹)", "5.63")', self.source)
        # The reconciliation assertions that follow are preserved unchanged.
        self.assertIn('retail_text("Manually matched — not externally verified")', self.source)
        self.assertIn('retail_text("Externally verified: ₹0.00")', self.source)


class NoUndefinedModuleNames(unittest.TestCase):
    """The acceptance harness must not reference a name it never defines.

    A NameError is the one breakage a static test can catch for free, and it is
    the most expensive kind here: it fires 40 minutes into a Windows run, after
    the installer has been built. Editing this file with block-level surgery
    removed PURCHASING_STAGE along with an unrelated helper, and the only
    symptom was `NameError: name 'PURCHASING_STAGE' is not defined` at the
    purchasing stage of the next run.
    """

    MODULES = (NATIVE, GST_SCENARIO, AUDIT,
               HERE / "check-purchasing-audit-regression.py", HERE / "native_auth.py")

    def test_no_module_references_an_undefined_global(self):
        import builtins
        problems = []
        for path in self.MODULES:
            tree = ast.parse(path.read_text(encoding="utf-8"))
            # __file__, __name__ and friends are module attributes, not names.
            defined = set(dir(builtins)) | {"__file__", "__name__", "__doc__", "__package__"}
            for node in ast.walk(tree):
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                    defined.add(node.name)
                elif isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
                    defined.add(node.id)
                elif isinstance(node, (ast.Import, ast.ImportFrom)):
                    for alias in node.names:
                        defined.add((alias.asname or alias.name).split(".")[0])
                elif isinstance(node, ast.arg):
                    defined.add(node.arg)
                elif isinstance(node, ast.ExceptHandler) and node.name:
                    defined.add(node.name)
                elif isinstance(node, ast.Global):
                    defined.update(node.names)
            for node in ast.walk(tree):
                if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
                    if node.id not in defined:
                        problems.append(f"{path.name}:{node.lineno}: {node.id}")
        self.assertEqual(problems, [], "undefined names in the acceptance harness")

    def test_the_stage_marker_path_is_defined_where_it_is_written(self):
        source = module_source(NATIVE)
        self.assertIn('PURCHASING_STAGE = OUTPUT / "purchasing-stage.json"', source)
        self.assertLess(source.index('PURCHASING_STAGE = OUTPUT'),
                        source.index("PURCHASING_STAGE.write_text"))


class RetailRegisterSpeaksBothBuilds(unittest.TestCase):
    """Reconciliation must run on the build that is installed.

    0.3.0's payment register has no record group and appends the payment id to
    its action; this candidate names the record and renders the bare action. The
    harness resolves both from the register's own markup instead of branching on
    the mode, because a branch is what let the baseline seed get as far as this
    stage and then fail on a selector only this build has.
    """

    def test_the_candidate_record_contract_still_exists(self):
        panel = (ROOT / "apps/desktop/src/RetailPanel.tsx").read_text(encoding="utf-8")
        self.assertIn('role="group"', panel)
        self.assertIn("aria-label", panel)
        self.assertIn("Review manual match", panel)

    def test_the_baseline_contracts_the_harness_tolerates_are_real(self):
        panel = baseline_source("RetailPanel.tsx")
        if panel is None:
            self.skipTest("no 0.3.0 source available in this checkout to compare against")
        # The baseline's own row, its action and the absence of a record group.
        self.assertIn("Review manual match {p.id}", panel)
        self.assertIn("Refund {f.id}", panel)
        self.assertNotIn('aria-label={`${p.method.toUpperCase()} payment', panel)
        types = baseline_source("retail-types.ts")
        if types is not None:
            self.assertIn("'Pending — unverified'", types)
        # And the refusal copy the disabled-account check relies on is absent
        # there, which is why that check tolerates its absence.
        gate = baseline_source("AccessGate.tsx")
        if gate is not None:
            self.assertNotIn("That password did not unlock this workspace.", gate)

    def test_the_harness_tries_the_candidate_record_then_the_baseline_action(self):
        source = module_source(NATIVE)
        self.assertIn("def baseline_record():", source)
        self.assertIn("pending_record() or baseline_record()", source)
        self.assertIn("or baseline_record() is not None", source)
        self.assertIn("pending_upi_listed", source)
        self.assertIn("legacy_payment_register_record", source)
        self.assertIn("exact_manual_match_payment_id", source)
        self.assertIn("def cashier_business_date():", source)
        self.assertIn('datetime.strptime(value, "%Y-%m-%d")', source)
        self.assertNotIn('focus_control("Cashier business date (IST)", "Edit")', source)
        self.assertIn("retail_payment_id", source)
        # The current app keeps its accessible group assertion; baseline requires
        # a same-row fragmented Text/Button correlation and native SQLCipher audit.
        self.assertIn('retail_row_ready("UPI payment ₹5.63")', source)
        self.assertIn('"Manually matched — not externally verified"', source)
        self.assertIn('audit_phase23_retail_store("pending"', source)
        self.assertIn('audit_phase23_retail_store("reconciled"', source)
        # The reconciliation itself asserts exactly as before on both builds.
        for expected in ('retail_text("Manually matched — not externally verified")',
                         'retail_text("Externally verified: ₹0.00")',
                         'assert str(UUID(match_id)) == match_id'):
            self.assertIn(expected, source)


class PurchasingCompletion(unittest.TestCase):
    """The supplier row the audit reads must be written before the audit runs.

    A failed installed lifecycle was followed by an audit that reported
    "supplier count: expected 1, store holds 0". The audit is correct and stays
    correct: purchasing has to finish. Nothing here relaxes an expectation.
    """

    def setUp(self):
        self.source = module_source(NATIVE)
        self.audit = module_source(AUDIT)

    def test_the_audit_still_requires_exactly_one_supplier(self):
        self.assertIn('expect("supplier count", len(suppliers), 1)', self.audit)

    def test_an_empty_store_is_only_excused_when_the_gui_stopped_early(self):
        # The audit keeps its own exit status and its own demand for one
        # supplier. It distinguishes an interrupted lifecycle from a store that
        # lost a row; it never turns a lost row into a pass.
        self.assertIn("read_purchasing_stage(", self.audit)
        guard = self.audit.split("if not suppliers:", 1)[1].split('expect("supplier count"', 1)[0]
        self.assertIn('stage.get("stage") not in ("supplier-saved", "complete")', guard)
        self.assertIn('return finish("BLOCKED", detail)', guard)
        # A store that never received a supplier must not be blamed on a
        # purchasing stage that never ran, nor on a stage name that was invented.
        self.assertIn('if reached in (None, "unknown")', guard)
        self.assertIn("never reached supplier creation", guard)
        self.assertIn('if reached in (None, "unknown")', guard)
        self.assertNotIn('"PASS"', guard)

    def test_the_installed_stage_runner_records_its_progress(self):
        self.assertIn('mark_purchasing_stage("supplier-form")', self.source)
        self.assertIn('mark_purchasing_stage("supplier-saved")', self.source)
        self.assertIn('mark_purchasing_stage("complete")', self.source)
        # Ordered markers: the saved marker must follow the form marker, and the
        # completed marker must follow the final restored snapshot.
        self.assertLess(self.source.index('mark_purchasing_stage("supplier-form")'),
                        self.source.index('mark_purchasing_stage("supplier-saved")'))
        self.assertLess(self.source.index('mark_purchasing_stage("supplier-saved")'),
                        self.source.index('mark_purchasing_stage("complete")'))
        # The marker records provenance and a stage name only.
        helper = self.source.split("def mark_purchasing_stage(", 1)[1].split("\ndef ", 1)[0]
        self.assertIn('"stage": stage', helper)
        self.assertIn("SOURCE_SHA", helper)
        self.assertNotIn("PASSWORD", helper)

    def test_purchasing_is_created_and_completed_inside_the_lifecycle(self):
        create = self.source.index('fill("Supplier ID", "native-supplier-1")')
        save = self.source.index('activate("Save supplier")')
        audit_tail = self.source.index('"dataset": {"suppliers": 1')
        for marker in (
            'activate("Create draft order")',
            'activate("Approve order")',
            'activate("Record invoice")',
            'activate("Record payment")',
            'activate("Record return")',
            'activate("Close order")',
        ):
            with self.subTest(marker=marker):
                self.assertLess(create, self.source.index(marker),
                                f"{marker} must follow supplier creation")
                self.assertLess(self.source.index(marker), audit_tail,
                                f"{marker} must complete before the result is written")
        self.assertLess(save, self.source.index('activate("Create draft order")'))
        # The payable reaches exactly zero through the app, then the encrypted
        # backup restores the 125.00 snapshot the audit expects.
        self.assertIn('assert_closing_balance(0)', self.source)
        self.assertIn('assert_closing_balance(12500)', self.source)
        self.assertIn('assert_closing_balance(FIRST_RECEIPT_ACCRUAL)', self.source)

    def test_a_failed_gui_stage_cannot_report_a_passing_purchasing_result(self):
        # The purchasing result file is written after the last supplier
        # assertion, so a stage that stops early leaves no PASS record behind.
        tail = self.source.index('"purchasing-installed-result.json"')
        last_assertion = self.source.index(
            'wait_until(30, 0.5, lambda: message_visible("PO-1 · Closed"))')
        self.assertLess(last_assertion, tail)
        self.assertIn('"result": "PASS"', self.source[tail:])



class RetailWindowDiscipline(unittest.TestCase):
    """The till has two RetailPanel windows; reconciliation uses one of them.

    CounterWorkspace renders six named counter jobs, and the RetailPanel it
    mounts for "Take payment" is a DIFFERENT React instance from the one the
    shell mounts in the Payments & closing work area. Both read and write the
    same encrypted store, but they do not share mounted state, so acceptance
    must reconcile a counter sale in one window rather than half in each.
    """

    def setUp(self):
        self.source = module_source(NATIVE)
        self.counter = (HERE / "src/CounterWorkspace.tsx").read_text(encoding="utf-8")
        self.shell = (HERE / "src/main.tsx").read_text(encoding="utf-8")
        self.retail = (HERE / "src/RetailPanel.tsx").read_text(encoding="utf-8")

    def test_the_counter_names_six_jobs_including_its_own_payments_stage(self):
        for label in ("'Sell'", "'Take payment'", "'Find a customer'",
                      "'Correct an item'", "'Saved copies'", "'Cashier activity'"):
            with self.subTest(label=label):
                self.assertIn(f"label: t({label})", self.counter)
        self.assertIn('<WorkspacePanel id="payments" activeId={tab}', self.counter)
        self.assertIn("<RetailPanel session={session}", self.counter)

    def test_both_windows_mount_a_retail_panel(self):
        # The two mount points are what make window discipline matter.
        self.assertIn('<section id="area-operations"', self.shell)
        self.assertIn("onChanged={retailChanged}", self.shell)

    def test_every_reconciliation_step_uses_the_shell_operations_window(self):
        # Nothing in the reconciliation stage activates the counter's stage,
        # which would hand the following steps to a second panel instance.
        start = self.source.index('retail_invoice = saved_invoice_id()')
        end = self.source.index('fill("Return quantity for line 1: Sample native rice (pcs)", "0.250")')
        stage = self.source[start:end]
        self.assertNotIn("open_counter_stage(", stage)
        # The refresh control is named differently by 0.3.0 ("Refresh payment
        # records") and this candidate ("Refresh records"), so it is reached
        # through the helper that resolves whichever name the build renders.
        self.assertIn('activate_work_area("operations")\n    fill("Invoice ID for payment records", retail_invoice)', stage)
        self.assertIn('fill("Invoice ID for payment records", retail_invoice)', stage)
        self.assertIn('activate_payment_action("UPI payment ₹5.63", "Review manual match")', stage)

    def test_lookup_precedes_refresh_on_legacy_and_current_registers(self):
        start = self.source.index('retail_invoice = saved_invoice_id()')
        end = self.source.index('fill("Return quantity for line 1: Sample native rice (pcs)", "0.250")')
        stage = self.source[start:end]
        lookups = [pos for pos in range(len(stage))
                   if stage.startswith('fill("Invoice ID for payment records", retail_invoice)', pos)]
        refreshes = [pos for pos in range(len(stage))
                     if stage.startswith("refresh_payment_register()", pos)]
        self.assertEqual(len(lookups), 3)
        self.assertEqual(len(refreshes), 3)
        for lookup, refresh in zip(lookups, refreshes):
            self.assertLess(lookup, refresh,
                            "the invoice filter clears the register view; refresh only after typing")
        acknowledge = stage.index('activate("Start next retail operation")')
        self.assertLess(acknowledge, lookups[2])
        # Both versions use the invoice filter as input state and expose an
        # explicit refresh action. The harness must enter the intended ID before
        # asking that action to read the register, independent of effect timing.
        legacy = baseline_source("RetailPanel.tsx")
        if legacy is not None:
            self.assertIn('onClick={() => void run(load)}>Refresh payment records', legacy)
            self.assertIn('setInvoiceId(e.target.value)', legacy)
        self.assertIn('setInvoiceId(e.target.value)', self.retail)
        self.assertIn('"receipt_saved_total_verified_before_lookup"', self.source)
        self.assertIn('"lookup_value_matches_expected"', self.source)
        self.assertIn('"transaction_returned_for_expected_invoice"', self.source)
        # The record is proven listed before its action is chased.
        row = self.source.index('retail_row_ready("UPI payment ₹5.63")')
        action = self.source.index('activate_payment_action("UPI payment ₹5.63", "Review manual match")')
        self.assertLess(row, action)
        self.assertIn('if not poll(45, 0.5, pending_upi_listed)', self.source)
        self.assertIn('"reconciled-lookup-refreshed"', self.source)

    def test_legacy_register_repair_keeps_downstream_financial_acceptance(self):
        # This exact historical source is part of the contract, not an optional
        # baseline comparison. Missing history must fail with a useful message;
        # CI preflights the pinned commit before any expensive build starts.
        r27 = source_at(LEGACY_REPAIR_COMMIT, "apps/desktop/check-native.py", root=ROOT)
        downstream = (
            'wait_until(30, 0.5, lambda: retail_text("Digital refund pending ₹5.63"))',
            'activate("Review invoice return")',
            'assert_balances("95.64", "0.00", "1.75")',
            'activate("Save CA settlement CSV")',
            'activate("Review cashier closing")',
            'retail_text("Manually matched — not externally verified")',
            'retail_text("Externally verified: ₹0.00")',
        )
        for assertion in downstream:
            with self.subTest(assertion=assertion):
                self.assertIn(assertion, r27)
                self.assertIn(assertion, self.source)

    def test_historical_source_preflight_and_contracts_precede_expensive_windows_builds(self):
        workflow = (ROOT / ".github/workflows/windows-local.yml").read_text(encoding="utf-8")
        self.assertIn("fetch-depth: 0", workflow)
        historical = workflow.index("Verify pinned historical source for acceptance contracts")
        contracts = workflow.index("Test source-only installed acceptance contracts")
        accessibility = workflow.index("Test native payment-register accessibility row semantics")
        release_rust = workflow.index("Test encrypted storage, Windows vault and restart behavior")
        debug_rust = workflow.index("Test encrypted storage in the debug profile")
        installer = workflow.index("Build independent Windows installer")
        self.assertLess(historical, contracts)
        self.assertLess(contracts, accessibility)
        self.assertLess(accessibility, release_rust)
        self.assertLess(release_rust, debug_rust)
        self.assertLess(debug_rust, installer)

    def test_phase23_failure_keeps_native_lookup_evidence(self):
        sale = self.source.index('retail_invoice = saved_invoice_id()')
        saved_total = self.source.index('assert_saved_total("10.63")', sale)
        first_lookup = self.source.index('fill("Invoice ID for payment records", retail_invoice)', sale)
        self.assertLess(saved_total, first_lookup,
                        "the receipt total must be proven before the register lookup")
        for evidence_field in (
            '"lookup_value_matches_expected"',
            '"current_work_area"',
            '"work_area_visible"',
            '"saved_total_returned"',
            '"legacy_payment_id_rendered"',
            '"empty_register_copy_expected": not BASELINE',
            'row_evidence.get("payment_id_label_match")',
            '"current_accessible_upi_group_returned"',
            '"transaction_returned_for_expected_invoice"',
        ):
            with self.subTest(evidence_field=evidence_field):
                self.assertIn(evidence_field, self.source)
        self.assertIn('"windows-phase23-payment-register-diagnostic.png"', self.source)
        self.assertIn('"child_control_type_counts"', self.source)
        self.assertIn('"safe_fragments"', self.source)
        self.assertIn('"phase23-retail-identity.json"', self.source)
        self.assertIn("--phase23-retail-only", self.source)
        diagnostic_workflow = (ROOT / ".github/workflows/windows-phase23-retail-diagnostic.yml").read_text(encoding="utf-8")
        self.assertIn("workflow_dispatch:", diagnostic_workflow)
        self.assertIn("workflow_call:", diagnostic_workflow)
        self.assertIn(BASELINE_COMMIT, diagnostic_workflow)
        windows_workflow = (ROOT / ".github/workflows/windows-local.yml").read_text(encoding="utf-8")
        self.assertIn("ref: 0a9ec374b3a8d877c6332f33d5ba1d23e5f8c0f9", windows_workflow)
        self.assertIn("Apply read-only overlay to the immutable 0.3.0 audit bridge", windows_workflow)
        self.assertIn("Build schema-23 read-only auditor for genuine 0.3.0 seed checks", windows_workflow)
        self.assertIn("BaselineAuditBridgePath = 'baseline-src/apps/desktop/src-tauri/target/release/examples/cashier_review_bridge.exe'", windows_workflow)
        phase23_job = windows_workflow.split("  phase23-upgrade-offline-scale:", 1)[1].split("\n  source-recovery:", 1)[0]
        staged = phase23_job.index("Verify and stage the rebuilt 0.3.0 baseline installer")
        overlay_step = phase23_job.index("Apply read-only overlay to the Phase 23 baseline audit bridge")
        bridge_step = phase23_job.index("Build Phase 23 baseline read-only audit bridge")
        upgrade_step = phase23_job.index("Verify genuine 0.3.0 -> 0.4.0 Windows in-place upgrade")
        self.assertLess(staged, overlay_step)
        self.assertLess(overlay_step, bridge_step)
        self.assertLess(bridge_step, upgrade_step)
        self.assertIn("cargo build --release --locked --manifest-path baseline-src/packages/local-store/Cargo.toml --example cashier_review_bridge --target-dir baseline-src/apps/desktop/src-tauri/target", phase23_job)
        self.assertIn("phase23_retail_diagnostic_only", windows_workflow)
        self.assertIn("uses: ./.github/workflows/windows-phase23-retail-diagnostic.yml", windows_workflow)
        self.assertIn("if: ${{ !inputs.phase23_retail_diagnostic_only }}", windows_workflow)
        self.assertIn("check-phase23-retail-diagnostic.ps1", diagnostic_workflow)
        self.assertNotIn("run-phase23-workload.py", diagnostic_workflow)
        diagnostic_ps = (HERE / "check-phase23-retail-diagnostic.ps1").read_text(encoding="utf-8")
        for failure_artifact in (
            "native-diagnostic.json", "windows-local-failure.png",
            "windows-local-failure-labels.txt",
        ):
            self.assertIn(failure_artifact, diagnostic_ps)
        audit = (HERE / "check-phase23-retail-store.py").read_text(encoding="utf-8")
        overlay = (HERE / "apply-phase23-readonly-audit-overlay.py").read_text(encoding="utf-8")
        for read_only_contract in (
            "OpenFlags::SQLITE_OPEN_READ_ONLY",
            "pub fn login_read_only",
            "initialize_read_only",
            "SORNIO_REVIEW_READONLY_AUDIT",
            "The immutable installer must be built and version-checked before this overlay is",
        ):
            self.assertIn(read_only_contract, overlay)
        for source_immutability in (
            "workspace_snapshot_hashes(source_dir)",
            "source_files_after != source_files_before",
            "tempfile.TemporaryDirectory",
            "auditReadOnly",
            "sourceWorkspaceUnchanged",
        ):
            self.assertIn(source_immutability, audit)
        self.assertLess(
            diagnostic_workflow.index("Verify and build immutable 0.3.0 baseline installer"),
            diagnostic_workflow.index("Add read-only native audit bridge overlay"),
        )
        self.assertIn("baseline-src/apps/desktop/src-tauri/target/release/examples/cashier_review_bridge.exe", diagnostic_workflow)
        self.assertNotIn("--manifest-path packages/local-store/Cargo.toml --example cashier_review_bridge", diagnostic_workflow)
        for independent_assertion in (
            'invoice.get("totalPaise") != 1063',
            'cash.get("amountPaise") != 500',
            'upi.get("amountPaise") != 563',
            'upi.get("invoiceId") != args.invoice_id',
            'upi.get("status") != expected_upi_status',
            'result["matchedPaiseDelta"] != 563',
            'result["pendingPaiseDelta"] != -563',
            'request.get("operationId") != args.operation_id',
            'receipt.get("operationId") != args.operation_id',
            'action.get("paymentId") != args.payment_id',
            'action.get("statementAmountPaise") != 563',
            'result["replayedOperationIdentityVerified"] = True',
        ):
            self.assertIn(independent_assertion, audit)
        upgrade = (HERE / "check-upgrade.ps1").read_text(encoding="utf-8")
        seed = upgrade.index("Invoke-NativeCheck 'seed 0.3.0 installed workspace'")
        capture = upgrade.index("Copy-Item -LiteralPath $diagnostic -Destination $OutputDir", seed)
        self.assertLess(seed, capture)
        self.assertIn("finally {", upgrade[seed:capture])
        self.assertIn("$env:SORNIO_REVIEW_BRIDGE = $baselineAuditBridge", upgrade)
        self.assertIn("$env:SORNIO_REVIEW_BRIDGE = $auditBridge", upgrade)
        self.assertIn("[string] $BaselineAuditBridgePath", upgrade)
        self.assertIn("schema 23", upgrade)
        for screenshot in (
            "windows-retail-pending-payment.png",
            "windows-retail-reconciliation.png",
            "windows-phase23-retail-pending.png",
            "windows-phase23-retail-reconciled.png",
        ):
            self.assertIn(screenshot, upgrade)
        # Source-level finance and reconciliation assertions remain unchanged.
        for required in (
            'retail_text("Manually matched — not externally verified")',
            'retail_text("Externally verified: ₹0.00")',
            'assert str(UUID(match_id)) == match_id',
            'assert_balances("95.64", "0.00", "1.75")',
        ):
            self.assertIn(required, self.source)


if __name__ == "__main__":
    unittest.main()
