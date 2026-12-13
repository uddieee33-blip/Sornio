#!/usr/bin/env python3
"""Classify and publish the genuine installed-Windows capture set.

Every PNG this indexes was produced by driving the PACKAGED application on a
GitHub-hosted Windows runner (pywinauto against the installed executable, or the
packaged app's own UI). Nothing here is a browser render: the browser review
gallery lives in docs/reviews/r29-evidence/ and is labelled simulation.

This script does not capture anything. It reads the capture directory, matches
each file against a known surface table, and writes a classified index plus a
human-readable gallery. A capture that does not match the table is listed as
"unclassified" rather than silently dropped, so a new capture cannot be mistaken
for something it is not.

    python apps/desktop/render-native-gallery.py \
        --evidence dist/native-review \
        --run 48988937738 --commit efaf0a3b \
        --output dist/native-review
"""
import argparse
import hashlib
import html
import json
import sys
from pathlib import Path

# (filename substring, surface, what it proves, honest caveat)
TABLE = (
    ("windows-first-setup", "Fresh install onboarding",
     "The packaged installer's first-run setup screen on a clean device profile."),
    ("windows-unlock", "Workspace authentication",
     "The unlock screen on a configured workspace."),
    ("windows-gate", "Workspace authentication",
     "The access gate before the workspace opens."),
    ("windows-local-locked", "Workspace authentication",
     "A deliberately locked workspace."),
    ("windows-local-reopened", "Workspace authentication",
     "The workspace reopened after a restart with its data intact."),
    ("windows-local-saved", "Workspace setup",
     "A saved local workspace draft."),
    ("windows-local-restored", "Workspace setup",
     "A restored saved copy."),
    ("windows-product-creation", "Inventory",
     "Creating an item on the installed app."),
    ("windows-local-stock", "Inventory",
     "The stock screen with items present."),
    ("windows-local-checkout", "Counter",
     "The counter before a sale."),
    ("windows-local-cash-receipt", "Counter",
     "A completed cash sale and its receipt."),
    ("windows-customer-credit-sale", "Counter",
     "A credit sale recorded against a customer."),
    ("windows-customer-ledger", "Customers",
     "A customer ledger with its balance."),
    ("windows-customer-partial-repayment", "Customers",
     "A part repayment against a customer balance."),
    ("windows-supplier-created", "Suppliers",
     "A supplier record created on the installed app."),
    ("windows-suppliers", "Suppliers",
     "The supplier directory."),
    ("windows-purchasing-lifecycle", "Purchasing",
     "The order -> receive -> invoice -> pay lifecycle."),
    ("windows-purchasing-settled", "Purchasing",
     "A settled purchase."),
    ("windows-purchasing-restored", "Purchasing",
     "A purchase restored after a restart."),
    ("windows-purchasing-restart-partial", "Purchasing",
     "A partially completed purchase surviving a restart."),
    ("windows-purchasing-reopened", "Purchasing",
     "A purchase reopened on the installed app."),
    ("windows-backup-preview", "Backup and recovery",
     "A verified backup preview before restore."),
    ("windows-backup-restored", "Backup and recovery",
     "The workspace after a restore."),
    ("windows-owner-staff", "Access control",
     "Staff accounts and roles."),
    ("windows-staff-disabled", "Access control",
     "A disabled staff account."),
    ("windows-retail-pending-payment", "Payments and closing",
     "A pending payment."),
    ("windows-retail-reconciliation", "Payments and closing",
     "Cash reconciliation."),
    ("windows-retail-return-refund", "Payments and closing",
     "A sales return and refund."),
    ("windows-retail-closing", "Payments and closing",
     "Day closing."),
    ("windows-mixed-cash-credit-sale", "Payments",
     "A sale split between cash and customer credit."),
    ("windows-mixed-split-reopened", "Payments",
     "A split sale reopened after a restart."),
    ("windows-thousand-split-sale", "Payments",
     "A 1,000.00 rupee split tender."),
    ("windows-thousand-split-reopened", "Payments",
     "The split sale reopened with its allocation intact."),
    ("windows-appearance-dark", "Appearance",
     "Dark appearance."),
    ("windows-appearance-light", "Appearance",
     "Light appearance."),
    ("windows-appearance-restart-dark", "Appearance",
     "Dark appearance surviving a restart."),
    ("windows-appearance-restart-light", "Appearance",
     "Light appearance surviving a restart."),
    ("windows-appearance-recovered-dark", "Appearance",
     "Dark appearance after recovery."),
    ("windows-assamese-gate", "Language",
     "The access gate in an Indian language."),
    ("windows-assamese-selected", "Language",
     "A selected Indian interface language."),
    ("windows-assamese-restarted", "Language",
     "The language choice surviving a restart."),
    ("windows-assamese-quantity", "Language",
     "Receipt quantity copy in an Indian language."),
    ("windows-empty-overview", "Overview",
     "A configured workspace with no items, customers or sales yet — the state a fresh install lands in."),
    ("windows-overview-", "Overview",
     "The overview at a representative window size. Display scaling is recorded separately; it cannot be changed on a hosted runner without an interactive logon."),
    ("windows-overview", "Overview",
     "The morning overview with the day's sales, stock and customers behind it."),
    ("windows-gst-finance-profit", "Financial reporting",
     "Profit and loss with the scenario's real figures."),
    ("windows-gst-finance-cashbook", "Financial reporting",
     "Cashbook with the scenario's real figures."),
    ("windows-gst-finance-parties", "Financial reporting",
     "Supplier payables and customer credit."),
    ("windows-gst-finance-reconciliation", "Financial reporting",
     "Cash reconciliation."),
    ("windows-gst-finance-gst-report", "Financial reporting",
     "GST report with the scenario's real figures."),
    ("windows-local-failure", "Failure states",
     "A refused action and its message."),
    ("windows-phase23-payment-register-diagnostic", "Failure states",
     "The payment register diagnostic surface."),
    ("windows-phase23-retail-pending", "Failure states",
     "A pending retail state."),
    ("windows-phase23-retail-reconciled", "Failure states",
     "A reconciled retail state."),
    ("windows-installed-preserved", "Upgrade",
     "Data preserved across a reinstall."),
    ("windows-purchasing-reinstalled", "Upgrade",
     "A purchase preserved across a reinstall."),
    ("windows-gst-settings", "GST and finance",
     "GST settings on the installed app."),
    ("windows-gst-reviewed-sale", "GST and finance",
     "A reviewed sale with GST."),
    ("windows-gst-sale-receipt", "GST and finance",
     "A GST sale receipt."),
    ("windows-gst-sale-", "GST and finance",
     "A GST sale receipt in a chosen paper layout."),
    ("windows-gst-sale-punjabi", "GST and finance",
     "A GST sale receipt in Punjabi."),
    ("windows-gst-historical-sale-", "GST and finance",
     "A historical GST sale receipt in a chosen paper layout."),
    ("windows-gst-historical-sale-punjabi", "GST and finance",
     "A historical GST sale receipt in Punjabi."),
    ("windows-gst-sales-return", "GST and finance",
     "A GST sales return."),
    ("windows-gst-return-", "GST and finance",
     "A GST return receipt in a chosen paper layout."),
    ("windows-gst-return-punjabi", "GST and finance",
     "A GST return receipt in Punjabi."),
    ("windows-gst-supplier-tax-pending", "GST and finance",
     "A supplier invoice awaiting GST details."),
    ("windows-gst-supplier-return", "GST and finance",
     "A supplier return."),
)

CLASS_LABEL = "Genuine installed Windows capture"
CLASS_NOTE = ("Captured by driving the packaged application on a GitHub-hosted "
              "Windows runner. Not a browser render.")


def classify(name):
    for needle, surface, note in TABLE:
        if needle in name:
            return surface, note
    return "Unclassified", "Not matched by the surface table; review before publishing."


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--run", default="")
    parser.add_argument("--commit", default="")
    args = parser.parse_args()

    if not args.evidence.is_dir():
        print(f"evidence directory not found: {args.evidence}", file=sys.stderr)
        return 2

    entries = []
    for path in sorted(args.evidence.glob("windows-*.png")):
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        surface, note = classify(path.name)
        entries.append({
            "file": path.name,
            "surface": surface,
            "note": note,
            "class": CLASS_LABEL,
            "bytes": path.stat().st_size,
            "sha256": digest,
        })

    unclassified = [entry["file"] for entry in entries if entry["surface"] == "Unclassified"]
    index = {
        "schema": "sornio-native-capture-index/v1",
        "class": CLASS_LABEL,
        "classNote": CLASS_NOTE,
        "workflowRun": args.run or "not recorded",
        "sourceCommit": args.commit or "not recorded",
        "captureCount": len(entries),
        "unclassified": unclassified,
        "captures": entries,
    }
    (args.output / "native-evidence-index.json").write_text(
        json.dumps(index, indent=2) + "\n", encoding="utf-8")

    rows = "".join(
        f"<tr><td><code>{html.escape(entry['file'])}</code></td>"
        f"<td>{html.escape(entry['surface'])}</td>"
        f"<td>{html.escape(entry['note'])}</td>"
        f"<td>{entry['bytes']}</td>"
        f"<td><code>{entry['sha256'][:16]}…</code></td></tr>"
        for entry in entries
    )
    warning = ""
    if unclassified:
        warning = ("<p class=\"warn\"><strong>Unclassified captures present:</strong> "
                   + ", ".join(html.escape(name) for name in unclassified)
                   + ". They are listed, not omitted.</p>")
    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sornio native installed-Windows capture gallery</title>
<style>body{{font:16px/1.55 system-ui,sans-serif;max-width:1320px;margin:2rem auto;padding:0 1rem;color:#17231e;background:#f7f7f3}}
table{{border-collapse:collapse;width:100%}}th,td{{border:1px solid #bbb;padding:6px 10px;text-align:left;font-size:14px;vertical-align:top}}
th{{background:#eee}}code{{font-size:13px}}.warn{{background:#7a2020;color:#ffd9d9;padding:10px 14px;border-radius:8px}}
figure{{margin:0 0 1.4rem}}img{{width:100%;height:auto;border:1px solid #aaa}}</style></head><body>
<h1>Sornio — genuine installed-Windows capture gallery</h1>
<p><strong>{CLASS_LABEL}.</strong> {CLASS_NOTE} Workflow run <code>{html.escape(args.run or 'not recorded')}</code>,
source commit <code>{html.escape(args.commit or 'not recorded')}</code>, {len(entries)} captures.</p>
<p>These are <em>not</em> the browser review captures. That gallery is separately labelled as simulation in <code>docs/reviews/r29-evidence/</code>.</p>
{warning}
<h2>Index</h2>
<table><tr><th>File</th><th>Surface</th><th>What it shows</th><th>Bytes</th><th>SHA-256 (16)</th></tr>{rows}</table>
<h2>Captures</h2>
{''.join(f'<figure><img loading="lazy" src="{html.escape(entry["file"])}" alt="{html.escape(entry["file"])}"><figcaption>{html.escape(entry["file"])} · {html.escape(entry["surface"])}</figcaption></figure>' for entry in entries)}
</body></html>"""
    (args.output / "native-evidence-index.html").write_text(page, encoding="utf-8")

    print(f"native capture index: {len(entries)} captures, {len(unclassified)} unclassified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
