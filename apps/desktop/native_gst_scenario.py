"""Run a disposable GST scenario through the packaged application's UI."""

import json
from pathlib import Path


def run(ui):
    fill, activate, keys = ui.fill, ui.activate, ui.send_keys

    def wait(text):
        # UIA may expose one visually contiguous sentence as several text nodes.
        ui.wait_until(40, 0.25, lambda: ui.message_visible(text) or
                      text in "".join(ui.ui_texts()))

    def select(label, key):
        ui.focus_control(label, "ComboBox")
        keys(key + "{ENTER}", pause=0.15)

    def check(label):
        ui.focus_control(label, "CheckBox")
        keys("{SPACE}", pause=0.15)

    def screenshot(name):
        ui.window.capture_as_image().save(ui.OUTPUT / f"windows-gst-{name}.png")

    receipt_evidence = {}

    def capture_receipt(name, heading, expected, previous_width=None):
        # Use the nearest receipt article in the WebView accessibility tree.
        # Looking at the whole window could match a total in another panel.
        result = {}
        diagnostic = {"stage": "locating heading"}

        def ready():
            try:
                header = ui.window.child_window(title=heading, control_type="Header", visible_only=False)
                control = header.wrapper_object()
                diagnostic["ancestorTypes"] = []
                for _ in range(5):
                    control = control.parent()
                    element = control.element_info.element
                    roles = (element.CurrentLocalizedControlType.lower(), (element.CurrentAriaRole or "").lower())
                    diagnostic["ancestorTypes"].append(roles)
                    if "article" in roles:
                        break
                else:
                    return False
                nodes = [node.window_text() for node in control.descendants(control_type="Text")]
                content = " ".join(" ".join(nodes).split())
                bounds = control.rectangle()
                width = bounds.width()
                diagnostic.update(widthPx=width, missingFragments=[value for value in expected if value not in content])
                if diagnostic["missingFragments"] or width <= 0:
                    return False
                if previous_width is not None and width <= previous_width + 5:
                    return False
                result.update(control=control, width=width)
                return True
            except Exception as error:
                diagnostic["uiaError"] = type(error).__name__
                return False

        try:
            ui.wait_until(30, 0.25, ready)
        except Exception as error:
            raise AssertionError(f"Receipt preview {name} did not qualify: {diagnostic}") from error
        result["control"].capture_as_image().save(ui.OUTPUT / f"windows-gst-{name}.png")
        receipt_evidence[name] = {"heading": heading, "widthPx": result["width"]}
        return result["width"]

    def preview_layouts(kind, label, heading, values, order):
        activate("Show print preview")
        width = None
        for layout, key in order:
            select(label, key)
            width = capture_receipt(f"{kind}-{layout}", heading, values, width)

    def add_item(name, sku, price, stock, cost, override=False):
        fill("Item name", name)
        fill("Item code (optional)", sku)
        fill("Unit price (₹)", price)
        fill("Opening stock", stock)
        if cost is not None:
            fill("Purchase / cost price (₹, optional)", cost)
        if override:
            check("Set GST details with this item (otherwise it inherits shop defaults)")
            fill("HSN / SAC (4, 6 or 8 digits, optional)", "1006")
            fill("GST rate (%)", "12")
            fill("Cess (%)", "0")
            fill("Fixed cess per unit (₹)", "0")
        activate("Save item on this PC")
        wait("Saved item changes to this PC.")
        activate("Acknowledge item save")

    ui.launch(setup=True)
    activate("Edit shop & GST profile")
    fill("Registered / counter shop name", "Sornio synthetic GST shop")
    fill("Shop / Owner phone (India)", "9876543210")
    fill("Shop street / market address", "Review only")
    fill("City / town", "Ludhiana")
    fill("State / UT", "Punjab")
    fill("PIN code (6 digits)", "141001")
    check("Shop is GST-registered (print GSTIN on tax invoices)")
    fill("15-character GSTIN", "03AABCU9603R1ZX")
    activate("Save shop profile")
    wait("Saved shop profile & checkpoint")
    ui.activate_link("Finance")
    for control_type in ("TabItem", "Button"):
        target = ui.window.child_window(title="GST", control_type=control_type, visible_only=False)
        if target.exists(timeout=1):
            ui.focus_control("GST", control_type)
            keys("{SPACE}", pause=0.15)
            break
    activate("Edit GST settings")
    check("Record GST components at checkout")
    select("Catalogue prices", "{HOME}")
    fill("Default GST (%)", "5")
    fill("Default cess (%)", "0")
    fill("Default fixed cess per unit (₹)", "0")
    activate("Save GST settings")
    wait("GST settings saved.")
    screenshot("settings")

    add_item("GST P1 sample", "GST-P1", "100", "2", "30", override=True)
    add_item("GST P2 sample", "GST-P2", "200", "2", "60")
    add_item("GST vendor sample", "GST-VENDOR", "80", "0", None)
    # The native details summary is a real expandable WebView UIA button.
    activate("Bulk CSV product import (for shop setup)")
    fill("Paste CSV rows", "GST CSV sample,GST-CSV,Review,pcs,2.00,3.00,1,1006,taxable,0,0,0")
    activate("Import CSV rows")
    wait("GST CSV sample")

    fill("Customer ID", "gst-review-customer")
    fill("Customer name", "GST review customer")
    activate("Save customer")
    wait("Customer saved.")
    for sku in ("GST-P1", "GST-P2"):
        fill("Search items for sale", sku)
        keys("{ENTER}", pause=0.2)
    select("Discount type", "{END}")
    fill("Amount off (₹)", "3")
    fill("Reason (required)", "Synthetic GST acceptance discount")
    activate("Add discount")
    select("Transaction type", "{HOME}{DOWN}")
    fill("Find credit customer", "gst-review-customer")
    activate("Use customer gst-review-customer")
    fill("Split cash amount (₹)", "120")
    fill("Split UPI amount (₹)", "100")
    fill("Split customer credit amount (₹)", "98.78")
    ui.wait_enabled("Review sale")
    activate("Review sale")
    screenshot("reviewed-sale")
    activate("Confirm sale")
    sale = ui.saved_invoice_id()
    ui.assert_saved_total("318.78")
    screenshot("sale-receipt")
    activate("Start next sale")

    # Change the current rate through the item settings before opening its return.
    ui.focus_control("Item to configure", "ComboBox")
    keys("%{DOWN}GST P1{ENTER}", pause=0.1, vk_packet=False)
    # HSN and rate assertions in the post-run audit ensure the selected item was P1.
    fill("GST rate (%)", "18")
    activate("Save GST details")
    wait("GST details saved")
    ui.activate_link("Counter")
    activate("Find saved receipt")
    fill("Receipt ID to reopen", sale)
    activate("Open saved receipt")
    assert ui.saved_invoice_id() == sale, "Historical receipt must reopen the original sale"
    ui.assert_saved_total("318.78")
    historical_sale = ("REPRINT — Copy of original saved receipt", "GST P1 sample",
                       "GST P2 sample", "Taxable value: ₹297.00", "CGST: ₹10.89",
                       "SGST: ₹10.89", "₹318.78",
                       "₹120.00", "₹100.00", "₹98.78")
    preview_layouts("sale", "Paper layout", "Sale saved on this PC", historical_sale,
                    [("58mm", "{HOME}{DOWN}"), ("80mm", "{END}"), ("a4", "{HOME}")])
    select("Receipt language / ਰਸੀਦ ਦੀ ਭਾਸ਼ਾ", "{END}")
    capture_receipt("sale-punjabi", "ਵਿਕਰੀ ਇਸ ਕੰਪਿਊਟਰ ਉੱਤੇ ਸੰਭਾਲੀ ਗਈ",
                    ("ਦੁਬਾਰਾ ਛਪਾਈ", "ਸੰਭਾਲਿਆ ਕੁੱਲ:", "₹318.78", "₹10.89"))
    select("Receipt language / ਰਸੀਦ ਦੀ ਭਾਸ਼ਾ", "{HOME}")
    activate("Back to checkout")
    ui.activate_link("Payments & closing")
    fill("Invoice ID for payment records", sale)
    fill("Return quantity for line 1: GST P1 sample (pcs)", "0.500")
    fill("Return or correction reason", "Synthetic GST acceptance return")
    activate("Calculate native return")
    wait("₹55.44")
    activate("Review invoice return")
    activate("Confirm retail operation")
    sales_return = ui.focus_control("Saved retail operation ID", "Edit").get_value()
    screenshot("sales-return")
    preview_layouts("return", "Paper size", "Sales return / Credit note",
                    ("GST P1 sample", "Total return value: ₹55.44", "CGST: ₹2.97", "SGST: ₹2.97"),
                    [("58mm", "{HOME}"), ("80mm", "{HOME}{DOWN}"), ("a4", "{END}")])
    select("Receipt language / ਰਸੀਦ ਦੀ ਭਾਸ਼ਾ", "{END}")
    capture_receipt("return-punjabi", "ਵਿਕਰੀ ਵਾਪਸੀ / ਕ੍ਰੈਡਿਟ ਨੋਟ",
                    ("ਕੁੱਲ ਵਾਪਸੀ ਰਕਮ:", "₹55.44", "₹2.97"))
    select("Receipt language / ਰਸੀਦ ਦੀ ਭਾਸ਼ਾ", "{HOME}")

    ui.activate_link("Suppliers & purchases")
    fill("Supplier ID", "gst-review-vendor")
    fill("Supplier name", "GST review vendor")
    fill("GSTIN", "22AAACL6442L1ZK")
    activate("Save supplier")
    wait("Supplier saved.")
    ui.focus_control("Item", "ComboBox")
    keys("%{DOWN}GST vendor{ENTER}", pause=0.1, vk_packet=False)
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
    ui.activate_link("Suppliers & purchases")
    activate("Open supplier gst-review-vendor")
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
    select("Goods receipt", "{HOME}{DOWN}")
    fill("Quantity to return", "0.500")
    fill("Reason for the return", "Synthetic supplier GST credit")
    activate("Record return")
    ui.assert_closing_balance(4850)
    screenshot("supplier-return")
    ui.stop()
    ui.launch()
    ui.activate_link("Suppliers & purchases")
    activate("Open supplier gst-review-vendor")
    ui.assert_closing_balance(4850)
    ui.stop()
    (Path(ui.OUTPUT) / "gst-ui-ids.json").write_text(json.dumps({
        "saleId": sale, "salesReturnId": sales_return, "receiptEvidence": receipt_evidence,
    }) + "\n", encoding="utf-8")
