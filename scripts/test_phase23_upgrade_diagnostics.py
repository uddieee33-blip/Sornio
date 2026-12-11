from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

MODULE_PATH = Path(__file__).with_name("phase23-upgrade-diagnostics.py")
SPEC = importlib.util.spec_from_file_location("phase23_upgrade_diagnostics", MODULE_PATH)
assert SPEC and SPEC.loader
DIAGNOSTICS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DIAGNOSTICS)


class UpgradeFailureEvidenceTests(unittest.TestCase):
    def test_injected_failure_writes_sanitized_checkpoint_log_annotation_and_summary(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            output_dir = root / "evidence"
            summary = root / "summary.md"
            secret = "password=very-sensitive-value"
            try:
                raise AssertionError(f"stage assertion failed; {secret}")
            except AssertionError as exc:
                payload = {
                    "stage": "upgrade-4: offline reopen",
                    "exceptionType": type(exc).__name__,
                    "message": str(exc),
                    "stackTrace": "at C:\\Users\\runner\\work\\Sornio\\check-upgrade.ps1:line 42",
                    "console": ["::notice::installer lifecycle stage: upgrade-4", f"audit detail {secret}", '{"token": "json-secret-value"}'],
                    "screenshots": ["upgrade-failure.png", "not-an-image.json"],
                    "installers": [{"role": "candidate-0.4.0", "fileName": "Sornio-setup.exe", "bytes": 12, "productVersion": "0.4.0", "sha256": "b" * 64}],
                    "sourceSha": "a" * 40,
                    "runId": "12345",
                }

            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                evidence = DIAGNOSTICS.write_failure_evidence(payload, output_dir, summary)

            checkpoint = json.loads((output_dir / "upgrade-failure-checkpoint.json").read_text(encoding="utf-8"))
            console = (output_dir / "upgrade-console.log").read_text(encoding="utf-8")
            summary_text = summary.read_text(encoding="utf-8")
            self.assertEqual(evidence["result"], "FAIL")
            self.assertEqual(checkpoint["stage"], "upgrade-4: offline reopen")
            self.assertEqual(checkpoint["exceptionType"], "AssertionError")
            self.assertEqual(checkpoint["screenshots"], ["upgrade-failure.png"])
            self.assertEqual(checkpoint["installers"][0]["sha256"], "b" * 64)
            self.assertIn("[REDACTED]", checkpoint["message"])
            self.assertIn("[RUNNER-USER]", checkpoint["stackTrace"])
            self.assertNotIn("very-sensitive-value", console + summary_text + stdout.getvalue())
            self.assertNotIn("json-secret-value", console)
            self.assertIn("::error title=Phase 23 upgrade failure::", stdout.getvalue())
            self.assertIn("upgrade-console.log", summary_text)

    def test_recorder_returns_nonzero_on_malformed_payload(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, patch("sys.stdin", io.StringIO("[]")), patch(
            "sys.argv", ["phase23-upgrade-diagnostics.py", "--output-dir", tmp]
        ), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(DIAGNOSTICS.main(), 2)


if __name__ == "__main__":
    unittest.main()
