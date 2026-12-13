"""Run a disposable GST scenario through the packaged application's UI."""

import json
from pathlib import Path


def run(ui):
    fill, activate, keys = ui.fill, ui.activate, ui.send_keys

    def wait(text):
        # UIA may expose one visually contiguous sentence as several text nodes.
        ui.wait_until(40, 0.25, lambda: ui.message_visible(text) or
                      text in "".join(ui.ui_texts()))

    def select_catalogue_prices():
        """Pin catalogue pricing to "Exclude GST" and prove it.

        Every expected GST figure below assumes exclusive pricing, so a dropped
        keystroke that left inclusive selected would quietly change the maths
        rather than fail at the control.
        """
        name = "Exclude GST"
        for _ in range(3):
            ui.focus_control("Catalogue prices", "ComboBox")
            keys("{HOME}{ENTER}", pause=0.15)
            try:
                wrapper = ui.window.child_window(
                    title="Catalogue prices", control_type="ComboBox",
                    visible_only=False).wrapper_object()
                if wrapper.selected_text() == name:
                    return
            except Exception:
                pass
        raise AssertionError(f"Catalogue prices did not become {name!r}")

    def check(label, expected_field=None):
        """Tick a checkbox and prove it is actually on.

        A bare {SPACE} is dropped by the hosted runner like any other keystroke,
        and these checkboxes reveal whole sections: losing the item's GST override
        tick left "HSN / SAC …" absent, so the next fill waited 45s for a field that
        was never going to appear. Verify the UIA toggle state, retry, and wait for
        the revealed field when one is named. Already-on is a success, so a retry
        can never untoggle what a previous attempt set.
        """
        def toggled():
            try:
                wrapper = ui.window.child_window(
                    title=label, control_type="CheckBox",
                    visible_only=False).wrapper_object()
                return wrapper.get_toggle_state() == 1
            except Exception:
                return False

        def revealed():
            return expected_field is None or ui.window.child_window(
                title=expected_field, control_type="Edit",
                visible_only=False).exists(timeout=0.5)

        for _ in range(4):
            # Only press when it is currently off, so a retry can never untoggle.
            if not toggled():
                ui.focus_control(label, "CheckBox")
                keys("{SPACE}", pause=0.15)
            if ui.poll(8, 0.2, toggled) and ui.poll(8, 0.4, revealed):
                return
        raise AssertionError(
            f"Checkbox {label!r} did not turn on"
            + (f": {expected_field!r} never rendered" if expected_field else "")
            + f". Visible copy: {' | '.join(ui.ui_texts()[:60])[:1200]}"
        )

    # Paper selects, in DOM order: the sale receipt lists A4 first, the return
    # receipt lists 58mm first. A dropped keystroke here does not fail a fill — it
    # silently captures one layout under a filename claiming another, which is
    # exactly how the "…-punjabi" screenshots came to show Assamese receipts.
    paper_orders = {"Paper layout": ("a4", "58mm", "80mm"),
                    "Paper size": ("58mm", "80mm", "a4")}
    paper_markers = {"a4": "A4", "58mm": "58", "80mm": "80"}

    def select_paper(label, layout):
        """Choose a paper layout and prove it, so the screenshot name is true."""
        index = paper_orders[label].index(layout)
        marker = paper_markers[layout]

        def selected():
            try:
                wrapper = ui.window.child_window(
                    title=label, control_type="ComboBox",
                    visible_only=False).wrapper_object()
                text = wrapper.selected_text()
                return text is not None and marker in text
            except Exception:
                return False

        for _ in range(3):
            ui.focus_control(label, "ComboBox")
            keys("{HOME}" + "{DOWN}" * index + "{ENTER}", pause=0.15)
            if ui.poll(8, 0.2, selected):
                return
        raise AssertionError(
            f"{label} did not become {layout!r}: the screenshot would be mislabelled")

    def open_gst_tab():
        """Open the Finance GST tab and prove its panel rendered.

        The tab is driven by {SPACE}; a dropped keystroke leaves the previous tab
        selected, so "Edit GST settings" never appears and the next activation
        times out on a button rather than naming the tab.
        """
        for _ in range(3):
            for control_type in ("TabItem", "Button"):
                if ui.window.child_window(title="GST", control_type=control_type,
                                          visible_only=False).exists(timeout=1):
                    ui.focus_control("GST", control_type)
                    keys("{SPACE}", pause=0.15)
                    break
            if ui.poll(8, 0.4, lambda: ui.window.child_window(
                    title="Edit GST settings", control_type="Button",
                    visible_only=False).exists(timeout=0.5)):
                return
        raise AssertionError(
            "The Finance GST tab did not open: 'Edit GST settings' never appeared. "
            f"Visible copy: {' | '.join(ui.ui_texts()[:60])[:1200]}"
        )

    def open_finance_tab(title):
        """Open a Finance report tab and prove that tab's own report loaded.

        Same discipline as open_gst_tab: the tab is driven by {SPACE} and the
        proof is the status line only that tab writes ("<label> loaded for ..."),
        so a dropped keystroke fails here rather than capturing the previous
        tab under a new filename.
        """
        for _ in range(3):
            for control_type in ("TabItem", "Button"):
                if ui.window.child_window(title=title, control_type=control_type,
                                          visible_only=False).exists(timeout=1):
                    ui.focus_control(title, control_type)
                    keys("{SPACE}", pause=0.15)
                    break
            if ui.poll(10, 0.4, lambda: ui.message_visible(f"{title} loaded for")):
                return
        raise AssertionError(
            f"The Finance {title!r} tab did not load its report. "
            f"Visible copy: {' | '.join(ui.ui_texts()[:60])[:1200]}"
        )

    def capture_financial_reports():
        """Photograph the reporting surfaces with the scenario's real figures.

        Captured at the end of the run, after sales, a return, a supplier
        payment and a supplier return, so the reports show the day's actual
        numbers rather than empty placeholders.
        """
        ui.activate_work_area("finance")
        open_finance_tab("Profit & loss")
        screenshot("finance-profit")
        open_finance_tab("Cashbook")
        screenshot("finance-cashbook")
        open_finance_tab("Payables & credit")
        screenshot("finance-parties")
        open_finance_tab("Reconciliation")
        screenshot("finance-reconciliation")
        open_gst_tab()
        screenshot("finance-gst-report")

    def select_goods_receipt():
        """Choose the first real goods receipt and prove its lines rendered.

        Index 0 is the "Choose a receipt" placeholder, so a dropped {HOME}{DOWN}
        leaves no receipt selected and "Quantity to return" never renders.
        """
        def chosen():
            try:
                wrapper = ui.window.child_window(
                    title="Goods receipt", control_type="ComboBox",
                    visible_only=False).wrapper_object()
                text = wrapper.selected_text()
                return bool(text) and text != "Choose a receipt"
            except Exception:
                return False

        for _ in range(3):
            ui.focus_control("Goods receipt", "ComboBox")
            keys("{HOME}{DOWN}{ENTER}", pause=0.15)
            if ui.poll(8, 0.2, chosen) and ui.poll(
                    8, 0.4, lambda: ui.window.child_window(
                        title="Quantity to return", control_type="Edit",
                        visible_only=False).exists(timeout=0.5)):
                return
        raise AssertionError(
            "No goods receipt was selected: 'Quantity to return' never rendered. "
            f"Visible copy: {' | '.join(ui.ui_texts()[:60])[:1200]}"
        )

    def select_discount_type():
        """Choose the bill-level fixed discount and prove its field rendered.

        "Amount off (₹)" only exists for the `invoice_fixed` kind; the other three
        kinds render "Percent off (%)" instead. A dropped `{END}` therefore left
        the default kind selected and the next fill timed out on a field that was
        never going to appear. Retry, verify the ComboBox's own selected text, and
        wait for the dependent field.
        """
        options = ("Item · % off", "Item · ₹ off", "Bill · % off", "Bill · ₹ off")
        name = "Bill · ₹ off"
        index = options.index(name)

        def selected():
            try:
                wrapper = ui.window.child_window(
                    title="Discount type", control_type="ComboBox",
                    visible_only=False).wrapper_object()
                return wrapper.selected_text() == name
            except Exception:
                return False

        for _ in range(3):
            ui.focus_control("Discount type", "ComboBox")
            keys("{HOME}" + "{DOWN}" * index + "{ENTER}", pause=0.15)
            if ui.poll(10, 0.2, selected) and ui.poll(
                    8, 0.4, lambda: ui.window.child_window(
                        title="Amount off (₹)", control_type="Edit",
                        visible_only=False).exists(timeout=0.5)):
                return
        raise AssertionError(
            f"Discount type did not become {name!r}: 'Amount off (₹)' never rendered. "
            f"Visible copy: {' | '.join(ui.ui_texts()[:60])[:1200]}"
        )

    def select_split_tender():
        """Choose the split tender and prove its fields rendered.

        Same defect class as the receipt language: a lone positional keystroke can
        be dropped by the hosted runner, leaving the sale on Cash so the split
        fields never appear and the next fill times out naming a field, not the
        cause. Retry and wait for a field only this tender renders.
        """
        for sequence in ("{HOME}{DOWN}", "{HOME}{DOWN}", "u"):
            ui.focus_control("Transaction type", "ComboBox")
            keys(sequence + "{ENTER}", pause=0.15)
            if ui.poll(8, 0.4, lambda: ui.window.child_window(
                    title="Split cash amount (₹)", control_type="Edit",
                    visible_only=False).exists(timeout=0.5)):
                return
        raise AssertionError(
            "Transaction type did not become the split tender: "
            f"'Split cash amount (₹)' never rendered. Visible copy: "
            f"{' | '.join(ui.ui_texts()[:60])[:1200]}"
        )

    # The receipt-language selects, in DOM order. Assamese was appended AFTER
    # Punjabi, so the positional `{END}` that used to mean Punjabi silently began
    # selecting Assamese: the Punjabi total never rendered (a 40s timeout naming a
    # label rather than the cause) and two "…-punjabi" screenshots recorded
    # Assamese receipts as Punjabi evidence.
    receipt_language_label = "Receipt language / ਰਸੀਦ ਦੀ ਭਾਸ਼ਾ"
    receipt_languages = ("English", "ਪੰਜਾਬੀ", "অসমীয়া")

    def select_receipt_language(name, expected_text):
        """Choose the receipt language by name and prove the app rendered it.

        Position is derived from the declared option order instead of a hardcoded
        {END}, and the ComboBox's own selected text is verified before waiting for
        copy only that language renders. The sale and return receipts label the
        same option differently ("ਪੰਜਾਬੀ" vs "ਪੰਜਾਬੀ (Punjabi)"), so the check is a
        prefix match.
        """
        if name not in receipt_languages:
            raise AssertionError(f"Unknown receipt language: {name}")
        index = receipt_languages.index(name)

        def selected():
            try:
                wrapper = ui.window.child_window(
                    title=receipt_language_label, control_type="ComboBox",
                    visible_only=False).wrapper_object()
                text = wrapper.selected_text()
                return text is not None and text.startswith(name)
            except Exception:
                return False

        for _ in range(3):
            ui.focus_control(receipt_language_label, "ComboBox")
            keys("{HOME}" + "{DOWN}" * index + "{ENTER}", pause=0.15)
            if ui.poll(10, 0.2, selected) and ui.poll(
                    20, 0.25, lambda: ui.message_visible(expected_text)
                    or expected_text in "".join(ui.ui_texts())):
                return
        raise AssertionError(
            f"Receipt language did not become {name!r}: {expected_text!r} never rendered. "
            f"Visible copy: {' | '.join(ui.ui_texts()[:60])[:1200]}"
        )

    def choose_item(label, name):
        # Select a dynamic item option by type-ahead on the CLOSED select. This
        # fires the change event per keystroke (so the dependent form renders) and
        # avoids the Alt+Down dropdown / Enter race — Enter inside the form could
        # submit it, and an open dropdown's type-ahead was unreliable on WebView2.
        # Some selects append stock/unit to the option text, so verify by prefix.
        combo = ui.focus_control(label, "ComboBox")
        combo.set_focus()
        keys("{HOME}", pause=0.05)
        keys(name, with_spaces=True, vk_packet=False, pause=0.05)

        def selected():
            try:
                wrapper = ui.window.child_window(
                    title=label, control_type="ComboBox", visible_only=False).wrapper_object()
                text = wrapper.selected_text()
                return text is not None and (text == name or text.startswith(name + " ("))
            except Exception:
                return False

        if not ui.poll(15, 0.2, selected):
            raise AssertionError(f"Could not select {name!r} in {label!r}")

    def tax_editor_status():
        # The config form's own status line and conflict action, named so a
        # refused save is decisive rather than an opaque timeout. The failure
        # annotation is only a log slice, so the reason must ride in the raised
        # error itself. No input value is read — these are product paragraphs.
        markers = ("GST details", "revision", "Retry loading", "changed elsewhere",
                   "percentages", "not saved", "cannot change GST", "Saving GST")
        return " | ".join(t for t in ui.ui_texts()
                          if any(k in t for k in markers))[:1200]

    def save_tax_details():
        # A genuine activation, then verify the durable confirmation. The WebView
        # wiring race can drop a submit (the GST-details save was a named victim
        # of the dropped-SPACE defect); one re-activation recovers a dropped
        # submit, while a terminal refusal is named and never retried into a
        # revision conflict. The success assertion stays mandatory.
        activate("Save GST details")
        if ui.poll(10, 0.25, lambda: ui.message_visible("GST details saved")):
            return
        status = tax_editor_status()
        if any(k in status for k in ("changed elsewhere", "Retry loading", "not saved",
                                     "cannot change GST", "percentages")):
            raise AssertionError("GST details save was refused: " + status)
        if "Saving GST" not in status:
            # No confirmation and no in-flight save: the submit was dropped.
            # Re-activate once. (An in-flight save disables the button, so it is
            # waited out below instead of re-invoked.)
            activate("Save GST details")
        if not ui.poll(30, 0.25, lambda: ui.message_visible("GST details saved")):
            raise AssertionError("GST details save did not confirm. Editor status: "
                                 + tax_editor_status())

    def screenshot(name):
        ui.window.capture_as_image().save(ui.OUTPUT / f"windows-gst-{name}.png")

    def add_item(name, sku, price, stock, cost, override=False):
        fill("Item name", name)
        fill("Item code (optional)", sku)
        fill("Unit price (₹)", price)
        fill("Opening stock", stock)
        if cost is not None:
            fill("Purchase / cost price (₹, optional)", cost)
        if override:
            check("Set GST details with this item (otherwise it inherits shop defaults)",
                  "HSN / SAC (4, 6 or 8 digits, optional)")
            fill("HSN / SAC (4, 6 or 8 digits, optional)", "1006")
            fill("GST rate (%)", "12")
            fill("Cess (%)", "0")
            fill("Fixed cess per unit (₹)", "0")
        activate("Save item on this PC")
        wait("Saved item changes to this PC.")
        activate("Acknowledge item save")

    ui.launch(setup=True)
    # R26 is Overview-first. Open the real onboarding disclosure from the home
    # screen instead of assuming the shop editor is already on screen.
    wait("Set up your Indian retail shop on this PC")
    activate("Edit shop & GST profile")
    wait("Registered / counter shop name")
    fill("Registered / counter shop name", "Sornio synthetic GST shop")
    fill("Shop / Owner phone (India)", "9876543210")
    fill("Shop street / market address", "Review only")
    fill("City / town", "Ludhiana")
    fill("State / UT", "Punjab")
    fill("PIN code (6 digits)", "141001")
    check("Shop is GST-registered (print GSTIN on tax invoices)", "15-character GSTIN")
    fill("15-character GSTIN", "03AABCU9603R1ZX")
    activate("Save shop profile")
    wait("Saved shop profile & checkpoint")
    ui.activate_work_area("finance")
    open_gst_tab()
    activate("Edit GST settings")
    check("Record GST components at checkout")
    select_catalogue_prices()
    fill("Default GST (%)", "5")
    fill("Default cess (%)", "0")
    fill("Default fixed cess per unit (₹)", "0")
    activate("Save GST settings")
    wait("GST settings saved.")
    screenshot("settings")

    ui.activate_work_area("stock")
    ui.wait_enabled("Save item on this PC")
    add_item("GST P1 sample", "GST-P1", "100", "2", "30", override=True)
    add_item("GST P2 sample", "GST-P2", "200", "2", "60")
    add_item("GST vendor sample", "GST-VENDOR", "80", "0", None)
    # Bulk import is a named stage of the stock workspace, not a <details>
    # disclosure. R28.1 replaced the old summary ("Bulk CSV product import (for
    # shop setup)") with an ARIA tablist so only one stock action is on screen at
    # a time; addressing the removed summary timed out for 45 s on the installed
    # GST fixture. This drives the same user-facing workflow through the tab the
    # product actually exposes and proves "Paste CSV rows" rendered in it.
    ui.open_stock_stage("import", "Paste CSV rows")
    # Headerless 12-column tax-aware layout (csv-import.ts): name,sku,category,
    # purchase_price,selling_price,opening_stock,unit,hsn_sac,tax_classification,
    # gst_rate,cess_rate,cess_fixed_rupees. The unit belongs in column 7, not 4;
    # the earlier order put "pcs" where the parser reads purchase_price, which
    # failed validation and blocked the atomic import. Explicit zero GST rate.
    fill("Paste CSV rows", "GST CSV sample,GST-CSV,Review,2.00,3.00,1,pcs,1006,taxable,0,0,0")
    activate("Import CSV rows")
    wait("GST CSV sample")

    ui.activate_work_area("customers")
    # The customer profile form is a real <details> disclosure ("Add customer").
    # Only its summary is on screen until it is expanded, so the ID field is not
    # in the accessibility tree and wait_enabled() used to sit here for 30 s.
    ui.ensure_disclosure_open("Add customer", "Customer ID")
    ui.wait_enabled("Save customer")
    fill("Customer ID", "gst-review-customer")
    fill("Customer name", "GST review customer")
    activate("Save customer")
    wait("Customer saved.")
    ui.activate_work_area("counter")
    ui.wait_enabled("Search items for sale", "Edit")
    for sku in ("GST-P1", "GST-P2"):
        fill("Search items for sale", sku)
        keys("{ENTER}", pause=0.2)
    # R28.5 progressive disclosure: the optional discount form is collapsed
    # until the cashier asks for it. Open it before choosing the discount type.
    activate("Add discount")
    select_discount_type()
    fill("Amount off (₹)", "3")
    fill("Reason (required)", "Synthetic GST acceptance discount")
    activate("Apply discount")
    select_split_tender()
    # For a retail/split tender the credit-customer lookup only renders once a
    # credit split amount is present (CheckoutPanel needsCreditCustomer requires
    # allocation.creditPaise > 0). Enter the three tenders first, then search for
    # and select the credit customer; selecting before the split exists timed out
    # waiting for a "Find credit customer" field that was not yet on screen.
    fill("Split cash amount (₹)", "120")
    fill("Split UPI amount (₹)", "100")
    fill("Split customer credit amount (₹)", "98.78")
    fill("Find credit customer", "gst-review-customer")
    activate("Use customer gst-review-customer")
    ui.wait_enabled("Review sale")
    # R25 reconciled counter breakdown: gross ₹300.00 − ₹3.00 discount = ₹297.00
    # taxable (never subtotal − discount again), + ₹21.78 GST = ₹318.78 payable.
    # WebView exposes labels and interpolated amounts as separate UIA Text nodes
    # (see assert_saved_total), so join adjacent text nodes before comparing.
    ui.wait_until(30, 0.5, lambda: all(
        needle in "".join("".join(ui.ui_texts()).split())
        for needle in (
            "Itemstotal₹300.00",
            "Discounttotal−₹3.00",
            "Taxablevalue₹297.00",
            "PayablenowTotal:₹318.78",
        )
    ))
    activate("Review sale")
    screenshot("reviewed-sale")
    activate("Confirm sale")
    sale = ui.saved_invoice_id()
    ui.assert_saved_total("318.78")
    screenshot("sale-receipt")
    for layout in ("a4", "58mm", "80mm"):
        select_paper("Paper layout", layout)
        screenshot(f"sale-{layout}")
    select_receipt_language("ਪੰਜਾਬੀ", "ਸੰਭਾਲਿਆ ਕੁੱਲ:")
    screenshot("sale-punjabi")
    select_receipt_language("English", "Saved total:")
    activate("Start next sale")

    # Change the current rate through the item settings before opening its return.
    ui.activate_work_area("stock")
    ui.open_stock_stage("gst", "Item to configure", "ComboBox")
    choose_item("Item to configure", "GST P1 sample")
    # HSN and rate assertions in the post-run audit ensure the selected item was P1.
    fill("GST rate (%)", "18")
    save_tax_details()

    ui.activate_work_area("counter")
    # --- Historical receipt immutability (R23 #10) ---------------------------
    # Reopen the ORIGINAL saved sales receipt through the installed app AFTER the
    # current P1 rate changed to 18%. The invoice-time GST snapshot, line
    # discounts, tenders and total must be unchanged — never recomputed at the new
    # rate. Capture the rendered receipt content (not just dropdown values) across
    # English/Punjabi and the 58 mm / 80 mm / A4 layouts.
    activate("Find saved receipt")
    fill("Receipt ID to reopen", sale)
    activate("Open saved receipt")
    wait("₹318.78")
    wait("₹297.00")  # the GST summary has loaded from the persisted snapshot

    def historical_receipt_text():
        group = ui.window.child_window(title="Sale saved on this PC", control_type="Group", visible_only=False)
        return "".join(control.window_text() for control in group.descendants(control_type="Text"))

    rendered = historical_receipt_text()
    # Original total, taxable base, CGST/SGST (the invoice-time 12%/5% rates, not
    # the new 18%), the aggregate discount, the net line totals that embed the
    # invoice-time line discounts (P1 ₹100−₹1=₹99.00; P2 ₹200−₹2=₹198.00), and the
    # three tenders. The per-line discount breakdown renders inside a line <span>
    # that UIA exposes as a Group rather than a Text node, so it is not in this
    # Text-only capture; the post-run audit independently pins the exact per-line
    # discount paise ([100, 200]) and historical rates ([1200, 500]) from storage.
    for needle in ("₹318.78", "₹297.00", "₹10.89", "₹3.00", "₹99.00", "₹198.00",
                   "₹120.00", "₹100.00", "₹98.78"):
        if needle not in rendered:
            raise AssertionError(f"Historical receipt lost original value {needle}: {rendered[:1500]}")
    (Path(ui.OUTPUT) / "gst-historical-receipt.json").write_text(json.dumps({
        "saleId": sale,
        "currentP1RateBps": 1800,
        "renderedReceiptText": rendered,
        "assertedOriginalValues": {
            "totalPaise": 31878, "taxablePaise": 29700, "cgstPaise": 1089, "sgstPaise": 1089,
            "discountPaise": 300, "p1DiscountPaise": 100, "p2DiscountPaise": 200,
            "cashPaise": 12000, "upiPaise": 10000, "creditPaise": 9878,
        },
        "note": "Rendered installed-app receipt after the current P1 rate changed to 18%; the original invoice-time snapshot is unchanged.",
    }, indent=2) + "\n", encoding="utf-8")
    for layout in ("a4", "58mm", "80mm"):
        select_paper("Paper layout", layout)
        screenshot(f"historical-sale-{layout}")
    select_paper("Paper layout", "80mm")
    select_receipt_language("ਪੰਜਾਬੀ", "ਸੰਭਾਲਿਆ ਕੁੱਲ:")
    screenshot("historical-sale-punjabi")
    select_receipt_language("English", "Saved total:")
    activate("Back to checkout")

    ui.activate_work_area("operations")
    fill("Invoice ID for payment records", sale)
    fill("Return quantity for line 1: GST P1 sample (pcs)", "0.500")
    fill("Return or correction reason", "Synthetic GST acceptance return")
    activate("Calculate native return")
    wait("₹55.44")
    activate("Review invoice return")
    activate("Confirm retail operation")
    sales_return = ui.focus_control("Saved retail operation ID", "Edit").get_value()
    screenshot("sales-return")
    for layout in ("58mm", "80mm", "a4"):
        select_paper("Paper size", layout)
        screenshot(f"return-{layout}")
    select_receipt_language("ਪੰਜਾਬੀ", "ਕੁੱਲ ਵਾਪਸੀ ਰਕਮ:")
    screenshot("return-punjabi")
    select_receipt_language("English", "Total return value:")

    ui.activate_work_area("suppliers")
    # Same disclosure contract as the customer form: the supplier profile form
    # is collapsed until "Add supplier" is expanded.
    ui.ensure_disclosure_open("Add supplier", "Supplier ID")
    fill("Supplier ID", "gst-review-vendor")
    fill("Supplier name", "GST review vendor")
    fill("GSTIN", "22AAACL6442L1ZK")
    activate("Save supplier")
    wait("Supplier saved.")
    choose_item("Item", "GST vendor sample")
    fill("Quantity", "2")
    fill("Unit cost (₹)", "50")
    activate("Create draft order")
    wait("PO-1 · Draft")
    activate("Submit for approval")
    wait("PO-1 · Awaiting approval")
    activate("Approve order")
    wait("PO-1 · Approved")
    fill("Good quantity received", "2")
    fill("Delivery challan / note reference", "GST-RECEIVE-1")
    activate("Receive goods")
    wait("PO-1 · Received")
    fill("Invoice reference", "GST-INVOICE-1")
    fill("Invoice total (₹)", "118")
    check("Record GST details for this invoice")
    activate("Record invoice")
    wait("Supplier invoice recorded. GST details are pending.")
    screenshot("supplier-tax-pending")
    ui.stop()
    ui.launch()
    ui.activate_work_area("suppliers")
    # The register is keyed and announced by the supplier's NAME, not its id
    # (`Open supplier {name}`, which is also the visible copy). Nothing proves
    # the row is listed before it is chosen, so name the row first: a register
    # that has not re-read yet then says so, instead of timing out on a button
    # that was never rendered.
    wait("GST review vendor")
    activate("Open supplier GST review vendor")
    activate("Record GST for GST-INVOICE-1")
    fill("Taxable amount (₹)", "100")
    fill("IGST (₹)", "18")
    activate("Save supplier GST details")
    wait("GST details recorded")
    activate("Open order PO-1")
    fill("Amount (₹)", "40")
    fill("Payment reference", "GST-PAY-1")
    activate("Record payment")
    ui.assert_closing_balance(7800)
    select_goods_receipt()
    fill("Quantity to return", "0.500")
    fill("Reason for the return", "Synthetic supplier GST credit")
    activate("Record return")
    ui.assert_closing_balance(4850)
    screenshot("supplier-return")
    capture_financial_reports()
    ui.stop()
    ui.launch()
    ui.activate_work_area("suppliers")
    # Same name-keyed register as above: this is the restart that must prove the
    # recorded GST survived, so name the row before choosing it.
    wait("GST review vendor")
    activate("Open supplier GST review vendor")
    ui.assert_closing_balance(4850)
    ui.stop()
    (Path(ui.OUTPUT) / "gst-ui-ids.json").write_text(json.dumps({
        "saleId": sale, "salesReturnId": sales_return,
    }) + "\n", encoding="utf-8")
