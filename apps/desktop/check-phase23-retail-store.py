"""Read-only SQLCipher audit of the Phase 23 baseline retail split payment.

A byte-for-byte snapshot of the quiescent encrypted workspace is opened by the
immutable 0.3.0 native store in SQLite READONLY mode. The installed workspace,
its SQLCipher files, the OS credential vault, and login audit counters are never
written. Authentication uses the real owner Argon2 hash and Sell permission.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def fail(message):
    raise AssertionError(message)


def file_sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def workspace_snapshot_hashes(directory):
    hashes = {}
    for name in ("workspace.db", "workspace.db-wal"):
        path = directory / name
        if path.is_file():
            hashes[name] = file_sha256(path)
    if "workspace.db" not in hashes:
        fail(f"installed encrypted workspace is missing: {directory / 'workspace.db'}")
    return hashes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bridge", required=True)
    parser.add_argument("--device-dir", required=True)
    parser.add_argument("--invoice-id", required=True)
    parser.add_argument("--payment-id", required=True)
    parser.add_argument("--business-date", required=True)
    parser.add_argument("--stage", choices=("pending", "reconciled"), required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--prior-pending", default="")
    parser.add_argument("--operation-id", default="")
    args = parser.parse_args()

    password = os.environ.get("SORNIO_REVIEW_OWNER_PASSWORD")
    if not password:
        fail("authorized native audit requires the fixture owner password in the process environment")
    source_dir = Path(args.device_dir)
    source_files_before = workspace_snapshot_hashes(source_dir)
    source_db = source_dir / "workspace.db"
    with source_db.open("rb") as handle:
        if handle.read(16).startswith(b"SQLite format 3"):
            fail("installed workspace is plaintext SQLite, not SQLCipher")

    # The desktop process is stopped before the caller runs this audit. Snapshot
    # the database plus any committed WAL frames so the native auditor can use
    # its required SQLite shared-memory sidecar only in this disposable copy.
    # The production workspace and its files remain untouched.
    with tempfile.TemporaryDirectory(prefix="sornio-phase23-readonly-") as temporary:
        snapshot = Path(temporary)
        for filename in source_files_before:
            shutil.copyfile(source_dir / filename, snapshot / filename)
        snapshot_files_before = workspace_snapshot_hashes(snapshot)
        process = subprocess.Popen(
            [str(Path(args.bridge).resolve()), "--phase23-readonly-audit"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            encoding="utf-8",
            env={
                **os.environ,
                "SORNIO_REVIEW_DEVICE_DIR": str(snapshot),
                "SORNIO_REVIEW_READONLY_AUDIT": "1",
            },
        )

        def call(command, **values):
            request = {"command": command, "args": values}
            process.stdin.write(json.dumps(request) + "\n")
            process.stdin.flush()
            line = process.stdout.readline()
            if not line:
                detail = process.stderr.read() if process.poll() is not None else ""
                fail(f"native read-only bridge stopped during {command}: {detail.strip()[:800]}")
            response = json.loads(line)
            if not response.get("ok"):
                fail(f"native {command} refused the read-only audit: {response.get('error')}")
            return response.get("value")

        try:
            access = call("workspace_access_status")
            if access.get("configured") is not True:
                fail("the installed workspace is not configured")
            unlocked = call("unlock_workspace", username="owner", password=password)
            if unlocked.get("unlocked") is not True:
                fail("the authorized read-only owner authentication was refused")
            session = call("read_local_session")
            view = call(
                "read_local_retail",
                scope=session["scope"],
                day=args.business_date,
                username="owner",
                invoiceId=args.invoice_id,
            )
        finally:
            try:
                process.stdin.close()
                process.wait(timeout=10)
            except Exception:
                process.terminate()
                process.wait(timeout=10)

        snapshot_files_after = workspace_snapshot_hashes(snapshot)
        if snapshot_files_after.get("workspace.db") != snapshot_files_before.get("workspace.db"):
            fail("native read-only bridge changed the encrypted snapshot database")
        # SQLite may create/update only the snapshot's WAL index during a
        # read-only WAL session; no such sidecar is ever copied back to source.
        source_files_after = workspace_snapshot_hashes(source_dir)
        if source_files_after != source_files_before:
            fail("native audit changed the installed workspace or SQLCipher sidecar bytes")

    invoice = view.get("invoice")
    if not invoice or invoice.get("id") != args.invoice_id:
        fail("native invoice query did not return the exact requested invoice")
    if invoice.get("totalPaise") != 1063:
        fail(f"invoice total mismatch: expected 1063 paise, got {invoice.get('totalPaise')!r}")
    payments = view.get("payments", [])
    if len(payments) != 2:
        fail(f"expected exactly two persisted allocations, found {len(payments)}")
    ids = [payment.get("id") for payment in payments]
    if len(set(ids)) != 2:
        fail("duplicate payment identity found for the invoice")
    cash = [p for p in payments if p.get("method") == "cash"]
    upi = [p for p in payments if p.get("method") == "upi"]
    if len(cash) != 1 or len(upi) != 1:
        fail(f"expected one cash and one UPI allocation; methods were {[p.get('method') for p in payments]!r}")
    cash, upi = cash[0], upi[0]
    if cash.get("invoiceId") != args.invoice_id or upi.get("invoiceId") != args.invoice_id:
        fail("a payment allocation does not belong to the expected invoice")
    if cash.get("amountPaise") != 500 or upi.get("amountPaise") != 563:
        fail(f"allocation mismatch: cash={cash.get('amountPaise')!r}, UPI={upi.get('amountPaise')!r}")
    if cash.get("amountPaise") + upi.get("amountPaise") != invoice.get("totalPaise"):
        fail("persisted split allocations do not sum to the invoice total")
    if upi.get("id") != args.payment_id:
        fail("the UIA manual-match action ID does not equal the native UPI payment ID")
    if any(payment.get("externallyVerified") is not False for payment in payments):
        fail("a local retail allocation is incorrectly marked externally verified")

    expected_upi_status = "pending" if args.stage == "pending" else "manually_reconciled"
    expected_cash_status = "recorded"
    if upi.get("status") != expected_upi_status:
        fail(f"UPI status mismatch at {args.stage}: {upi.get('status')!r}")
    if cash.get("status") != expected_cash_status:
        fail(f"cash status mismatch at {args.stage}: {cash.get('status')!r}")
    summary = view.get("summary", {})
    if summary.get("externallyVerifiedPaise") != "0":
        fail(f"externally verified paise must remain zero, got {summary.get('externallyVerifiedPaise')!r}")
    if args.stage == "pending" and int(summary.get("digitalPendingPaise", "0")) < 563:
        fail("the pending UPI allocation is not included in the native digital-pending total")
    if args.stage == "reconciled" and int(summary.get("manuallyMatchedPaise", "0")) < 563:
        fail("the reconciled UPI allocation is not included in the native manually-matched total")

    result = {
        "status": "PASS",
        "stage": args.stage,
        "auditReadOnly": True,
        "sourceWorkspaceUnchanged": True,
        "sourceWorkspaceSha256": source_files_before,
        "databaseEncryptedAtRest": True,
        "auditPath": "SQLCipher READONLY snapshot -> OS credential key -> owner Argon2 authentication -> read_local_retail",
        "invoiceId": invoice["id"],
        "invoiceTotalPaise": invoice["totalPaise"],
        "paymentCount": len(payments),
        "paymentIdsUnique": True,
        "cash": {"paymentId": cash["id"], "invoiceId": cash["invoiceId"],
                 "amountPaise": cash["amountPaise"], "status": cash["status"]},
        "upi": {"paymentId": upi["id"], "invoiceId": upi["invoiceId"],
                "amountPaise": upi["amountPaise"], "status": upi["status"],
                "externallyVerified": upi["externallyVerified"]},
        "summary": {key: summary.get(key) for key in (
            "digitalPendingPaise", "manuallyMatchedPaise", "externallyVerifiedPaise",
        )},
        "sourceCommit": os.environ.get("SORNIO_ACCEPTANCE_SOURCE_SHA") or os.environ.get("GITHUB_SHA"),
        "auditBridgeSourceCommit": os.environ.get("SORNIO_PHASE23_AUDIT_SOURCE_SHA"),
        "runId": os.environ.get("GITHUB_RUN_ID"),
    }
    if args.stage == "reconciled":
        if not args.operation_id:
            fail("reconciled audit requires the saved manual-match operation identity")
        pending = view.get("pending")
        request = pending.get("request") if pending else None
        receipt = pending.get("receipt") if pending else None
        action = request.get("action") if request else None
        if not request or request.get("operationId") != args.operation_id:
            fail("persisted native retail request does not retain the saved match operation identity")
        if not receipt or receipt.get("operationId") != args.operation_id:
            fail("native replay receipt does not retain the saved match operation identity")
        if (action or {}).get("kind") != "match" or action.get("paymentId") != args.payment_id:
            fail("persisted retail operation is not the exact manual match for the UPI payment")
        if action.get("statementAmountPaise") != 563:
            fail("persisted manual-match operation is not for exactly 563 paise")
        result["matchOperationId"] = args.operation_id
        result["replayedOperationIdentityVerified"] = True
        if not args.prior_pending:
            fail("reconciled audit requires the independent pending snapshot")
        before = json.loads(Path(args.prior_pending).read_text(encoding="utf-8"))
        if before.get("stage") != "pending" or before.get("invoiceId") != args.invoice_id:
            fail("pending audit snapshot is absent or belongs to a different invoice")
        if before.get("upi", {}).get("paymentId") != args.payment_id:
            fail("payment identity changed between pending and reconciled audits")
        matched_before = int(before["summary"]["manuallyMatchedPaise"])
        matched_after = int(summary["manuallyMatchedPaise"])
        pending_before = int(before["summary"]["digitalPendingPaise"])
        pending_after = int(summary["digitalPendingPaise"])
        result["matchedPaiseDelta"] = matched_after - matched_before
        result["pendingPaiseDelta"] = pending_after - pending_before
        if result["matchedPaiseDelta"] != 563 or result["pendingPaiseDelta"] != -563:
            fail("native persisted totals do not show exactly one 563-paise match transition")

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print("PHASE23_PERSISTED_RETAIL_AUDIT " + json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"PHASE23_PERSISTED_RETAIL_AUDIT_FAIL: {type(error).__name__}: {error}", file=sys.stderr)
        raise
