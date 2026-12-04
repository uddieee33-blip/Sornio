"""Verify the installed GST workspace through the read-only review calls."""

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess

SPEC = importlib.util.spec_from_file_location(
    "gst_acceptance_math", Path(__file__).with_name("gst-acceptance-math.py"))
MATH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MATH)


def equal(observed, expected, label):
    if observed != expected:
        raise AssertionError(f"{label}: observed {observed!r}, expected {expected!r}")


def verify_reconciliation(reconciliation, fixture):
    """Check the fixture and explain the receivables difference, not erase it."""
    digital = int(reconciliation["digitalPendingPaise"])
    refunds = int(reconciliation["refundsPendingPaise"])
    difference = int(reconciliation["receivablesDifferencePaise"])
    # This fixture returns against an unsettled UPI payment. The return reduces
    # its outstanding receivable; only a return against a settled payment
    # creates a separate pending digital refund obligation.
    equal(digital, fixture["upi_tender_paise"] - fixture["return_refund_paise"], "digital pending")
    equal(refunds, 0, "refunds pending")
    equal(difference, digital - refunds, "receivables difference versus pending settlements")
    equal(difference, fixture["upi_tender_paise"] - fixture["return_refund_paise"],
          "fixture receivables difference")
    for key in ("cashDifferencePaise", "inventoryDifferencePaise", "payablesDifferencePaise"):
        equal(reconciliation[key], "0", key)
    for key in ("cashStatus", "inventoryStatus", "receivablesStatus", "payablesStatus"):
        equal(reconciliation[key], "reconciled", key)
    print("::notice::GST reconciliation verified: " + json.dumps({
        key: reconciliation[key] for key in (
            "digitalPendingPaise", "refundsPendingPaise", "receivablesDifferencePaise",
            "cashDifferencePaise", "inventoryDifferencePaise", "payablesDifferencePaise",
            "cashStatus", "inventoryStatus", "receivablesStatus", "payablesStatus")
    }, separators=(",", ":")))


def verify_unsettled_upi_return(retail, ids, fixture):
    upi = next(row for row in retail["payments"] if row["method"] == "upi")
    equal(upi["status"], "pending", "UPI settlement status")
    equal(upi["refundablePaise"], fixture["upi_tender_paise"] - fixture["return_refund_paise"],
          "remaining UPI payment")
    pending_return = retail["pending"]
    equal(pending_return["receipt"]["operationId"], ids["salesReturnId"], "return operation identity")
    equal(pending_return["request"]["action"]["refunds"],
          [{"paymentId": upi["id"], "amountPaise": fixture["return_refund_paise"]}],
          "return allocated to unsettled UPI")
    equal(pending_return["receipt"]["data"]["pendingRefundIds"], [], "return refund obligations")
    equal(retail["refunds"], [], "persisted refund obligations")


def audit(args, result):
    ids = json.loads((args.evidence / "gst-ui-ids.json").read_text(encoding="utf-8"))
    manifest = json.loads(args.manifest.read_text(encoding="utf-8-sig"))
    with args.installer.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()
    equal(checksum, manifest["installerSha256"], "actual installer file checksum")
    equal(manifest["commitSha"], os.environ["SORNIO_ACCEPTANCE_SOURCE_SHA"], "source SHA")
    if not (args.device_dir / "workspace.db").is_file():
        raise AssertionError("No installed workspace found, refusing to initialize an empty store.")
    result["installer"] = {"sha256": checksum, "sourceSha": manifest["commitSha"]}
    result["observed"] = observed = {}

    process = subprocess.Popen(
        [str(args.bridge.resolve()), "installed-gst-audit"],
        env={**os.environ, "SORNIO_REVIEW_DEVICE_DIR": str(args.device_dir.resolve())},
        text=True, encoding="utf-8", stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    )
    scope = None

    def call(command, **arguments):
        if scope is not None:
            arguments["scope"] = scope
        process.stdin.write(json.dumps({"command": command, "args": arguments}) + "\n")
        process.stdin.flush()
        reply = json.loads(process.stdout.readline())
        if not reply["ok"]:
            raise AssertionError(f"{command}: {reply['error']}")
        return reply["value"]

    try:
        equal(call("unlock_workspace", username="owner",
                   password="SornioReviewAccess2026")["unlocked"], True, "owner unlock")
        scope = call("read_local_session")["scope"]
        observed["gstConfig"] = config = call("read_gst_config")
        observed["saleInvoice"] = invoice = call("read_local_invoice", invoiceId=ids["saleId"])
        observed["saleGst"] = sale = call("read_gst_document", documentId=ids["saleId"])
        observed["salesReturnGst"] = returned = call("read_gst_document", documentId=ids["salesReturnId"])
        day = datetime.now(timezone(timedelta(hours=5, minutes=30))).date().isoformat()
        observed["retail"] = retail = call("read_local_retail", day=day, username="owner",
                                             invoiceId=ids["saleId"])
        observed["supplierInvoices"] = invoices = call("list_supplier_invoice_tax",
                                                          supplierId="gst-review-vendor")
        equal(len(invoices), 1, "supplier invoice count")
        observed["supplierGst"] = input_tax = call("read_gst_document", documentId="purchase:" + invoices[0]["id"])
        observed["purchaseReturns"] = returns = call("list_purchase_returns", supplierId="gst-review-vendor")
        equal(len(returns), 1, "purchase return count")
        observed["purchaseReturnGst"] = purchase_return = call("read_gst_document", documentId=returns[0]["id"])
        observed["supplierStatement"] = statement = call("read_supplier_statement", supplierId="gst-review-vendor",
                                                            after=0, through=None)
        observed["inventory"] = inventory = call("read_finance_inventory_valuation", through=day)
        observed["inventoryHistory"] = history = call(
            "read_finance_inventory_history",
            productId=next(row["productId"] for row in inventory["rows"] if row["sku"] == "GST-VENDOR"),
            **{"from": "2000-01-01", "to": day})
        observed["reconciliation"] = reconciliation = call("read_finance_reconciliation", **{"from": "2000-01-01", "to": day})
        observed["products"] = products = call("list_local_products")
        observed["productTax"] = taxes = call("list_product_tax")
        observed["invoices"] = all_invoices = call("list_local_invoices", after=0)
        fixture = result["expected"]

        equal((config["enabled"], config["pricingMode"], config["defaultRateBps"]), (True, "exclusive", 500), "GST config")
        equal(len(all_invoices), 1, "committed sales")
        equal(invoice["id"], ids["saleId"], "sale identity")
        equal(invoice["subtotalPaise"], result["expected"]["taxable_paise"], "net invoice subtotal")
        equal(sale["documentId"], ids["saleId"], "sale GST identity")
        equal(returned["documentId"], ids["salesReturnId"], "sales return GST identity")
        equal(input_tax["sourceId"], invoices[0]["id"], "supplier GST invoice identity")
        equal(purchase_return["documentId"], returns[0]["id"], "purchase return GST identity")
        equal(purchase_return["sourceId"], invoices[0]["receiptId"], "purchase return invoice receipt")
        equal(input_tax["itcEligibility"], "unverified", "supplier input tax")
        equal(invoices[0]["taxStatus"], "recorded", "supplier GST status")
        equal(retail["invoice"]["id"], ids["saleId"], "reopened sale")
        equal(sale["shopGstin"], "03AABCU9603R1ZX", "stored sale registration")
        equal([row["rateBps"] for row in sale["lines"]], [1200, 500], "historical line rates")
        equal([row["discountPaise"] for row in sale["lines"]],
              [fixture["p1_discount_paise"], fixture["p2_discount_paise"]], "historical line discounts")
        amounts = {row["method"]: row["amountPaise"] for row in retail["payments"]}
        equal(sum(row["amountPaise"] for row in retail["payments"]), fixture["sale_total_paise"], "tender sum")
        verify_unsettled_upi_return(retail, ids, fixture)
        p1 = next(row for row in products if row["sku"] == "GST-P1")
        p2 = next(row for row in products if row["sku"] == "GST-P2")
        csv = next(row for row in products if row["sku"] == "GST-CSV")
        tax_by_product = {row["productId"]: row for row in taxes}
        equal((tax_by_product[p1["id"]]["rateBps"], tax_by_product[p1["id"]]["hsnSac"]),
              (1800, "1006"), "current P1 rate and HSN")
        equal(p2["id"] in tax_by_product, False, "P2 inherits GST")
        equal(tax_by_product[csv["id"]]["rateBps"], 0, "CSV explicit zero override")
        supplier_inventory = next(row for row in inventory["rows"] if row["sku"] == "GST-VENDOR")
        equal(supplier_inventory["onHandMilli"], 1500, "remaining supplier stock")
        equal(input_tax["taxablePaise"], fixture["purchase_goods_paise"], "taxable goods received")
        equal(purchase_return["grossPaise"], 2950, "supplier return gross relief")
        payment_entries = [int(row["amountPaise"]) for row in statement["entries"] if row["kind"] == "payment"]
        equal(payment_entries, [-fixture["supplier_payment_paise"]], "supplier payment")
        verify_reconciliation(reconciliation, fixture)

        cost_events = [event for event in history
                       if event["operationId"] == "purchase-return:" + returns[0]["id"]]
        equal(len(cost_events), 1, "supplier return costing event count")
        equal(cost_events[0]["quantityMilli"], -500, "supplier return costing quantity")
        for name in ("settings", "reviewed-sale", "sale-receipt", "sales-return",
                     "supplier-tax-pending", "supplier-return",
                     "sale-a4", "sale-58mm", "sale-80mm", "sale-punjabi",
                     "return-58mm", "return-80mm", "return-a4", "return-punjabi",
                     "historical-sale-a4", "historical-sale-58mm", "historical-sale-80mm",
                     "historical-sale-punjabi"):
            if not (args.evidence / f"windows-gst-{name}.png").is_file():
                raise AssertionError(f"Missing installed GST screenshot: {name}")
        # The original sales receipt was reopened through the installed app after
        # the current P1 rate changed to 18%; its rendered content must still carry
        # the original invoice-time total and components (immutability evidence).
        historical = json.loads((args.evidence / "gst-historical-receipt.json").read_text(encoding="utf-8"))
        equal(historical["saleId"], ids["saleId"], "historical receipt identity")
        equal(historical["currentP1RateBps"], 1800, "historical receipt reopened after rate change")
        equal(historical["assertedOriginalValues"]["totalPaise"], fixture["sale_total_paise"], "historical receipt total")
        equal(historical["assertedOriginalValues"]["taxablePaise"], fixture["taxable_paise"], "historical receipt taxable")
        equal(historical["assertedOriginalValues"]["cgstPaise"], fixture["cgst_paise"], "historical receipt CGST")
        equal(historical["assertedOriginalValues"]["sgstPaise"], fixture["sgst_paise"], "historical receipt SGST")
        if "₹318.78" not in historical["renderedReceiptText"]:
            raise AssertionError("Historical receipt rendered content lost the original total")
        comparisons = {
            "subtotal_paise": sum(row["shelfPaise"] for row in sale["lines"]),
            "discount_paise": sale["discountPaise"],
            "taxable_paise": sale["taxablePaise"],
            "cgst_paise": sale["cgstPaise"],
            "sgst_paise": sale["sgstPaise"],
            "sale_total_paise": invoice["totalPaise"],
            "cash_tender_paise": amounts["cash"],
            "upi_tender_paise": amounts["upi"],
            "customer_credit_paise": amounts["credit"],
            "return_taxable_paise": returned["taxablePaise"],
            "return_cgst_paise": returned["cgstPaise"],
            "return_sgst_paise": returned["sgstPaise"],
            "return_refund_paise": returned["grossPaise"],
            "p1_stock_after_return_milli": p1["stockMilli"],
            "p2_stock_after_sale_milli": p2["stockMilli"],
            "purchase_invoice_paise": invoices[0]["totalPaise"],
            "input_gst_paise": input_tax["igstPaise"],
            "purchase_return_goods_paise": returns[0]["totalPaise"],
            "purchase_return_gst_paise": purchase_return["igstPaise"],
            "supplier_closing_payable_paise": int(statement["closingBalancePaise"]),
            "inventory_carrying_paise": int(supplier_inventory["valuePaise"]),
            "economic_purchase_variance_paise": purchase_return["grossPaise"] + cost_events[0]["valuePaise"],
            "financial_journal_imbalance_paise": reconciliation["unbalancedOperations"],
        }
        result["observedValues"] = comparisons
        for key, value in comparisons.items():
            equal(value, fixture[key], key)
    finally:
        process.stdin.close()
        if process.wait(timeout=15):
            raise AssertionError("Audit bridge failed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("bridge", "device-dir", "installer", "manifest", "evidence"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=True)
    report = {"status": "FAIL", "testExitStatus": 1, "startedAt": datetime.now(timezone.utc).isoformat(),
              "expected": MATH.expected_record()}
    try:
        audit(args, report)
        report.update(status="PASS", testExitStatus=0)
    except Exception as exc:
        report["failure"] = str(exc)
        # Surface the exact failed comparison in the check record. The structured
        # report only lives in the uploaded artifact, which expires; without this
        # annotation a persisted-audit failure is an opaque "exit code 1" and the
        # observed-vs-expected reason is invisible (R23 round 13).
        print(f"::error::GST persisted audit failed: {exc}")
        raise
    finally:
        report["finishedAt"] = datetime.now(timezone.utc).isoformat()
        (args.evidence / "gst-observed-audit.json").write_text(
            json.dumps(report, indent=2) + "\n", encoding="utf-8")
