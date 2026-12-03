"""Identity-chain contract for the installed-GST executable verification.

Job 144286892802 failed because the expected installed executable hash was taken
from the loose build output, which differed from the bytes NSIS actually
installed. The repair derives the expected identity from the GENUINE installer
payload at packaging time and verifies the installed executable against THAT.

These tests pin the relationship two ways:
  * a pure-Python reference validator of the identity chain (the exact rule the
    PowerShell implements), exercised with genuine pass/fail cases; and
  * static guards on the packaging script, the GST verification script and the
    workflow, so the fail-closed SHA-256 guard, the payload-derived expectation,
    the evidence directory and the FAIL-preserving record cannot silently regress.

No Windows, 7-Zip or product install is required to run these.
"""
import re
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
PACKAGING = ROOT / "scripts" / "record-gst-installer-identity.ps1"
VERIFY = HERE / "check-installer-gst.ps1"
WORKFLOW = ROOT / ".github" / "workflows" / "windows-local.yml"


class IdentityError(ValueError):
    pass


def verify_chain(manifest, downloaded_installer_sha, installed_exe_sha, source_sha):
    """Reference implementation of the installed-GST identity chain.

    The expected installed identity is ``packagedExeSha256`` — extracted from the
    genuine NSIS payload on the trusted build runner. The loose build hash is a
    diagnostic only and is NEVER the acceptance criterion. Comparison is SHA-256,
    case-insensitive; a version string is never substituted.
    """
    packaged = (manifest.get("packagedExeSha256") or "").lower()
    if not re.fullmatch(r"[0-9a-f]{64}", packaged):
        raise IdentityError("missing-packaged-identity")
    if manifest.get("commitSha") != source_sha:
        raise IdentityError("source-mismatch")
    if (manifest.get("installerSha256") or "").lower() != downloaded_installer_sha.lower():
        raise IdentityError("installer-mismatch")
    if installed_exe_sha.lower() != packaged:
        raise IdentityError("installed-mismatch")
    return {
        "installedMatchesPackaged": True,
        "packagedMatchesLoose": packaged == (manifest.get("looseBuildExeSha256") or "").lower(),
        "expectedIdentitySource": "nsis-payload",
        "identityMethod": "sha256",
    }


A = "a" * 64
B = "b" * 64
C = "c" * 64


def manifest(packaged=A, loose=B, installer=C, source="src-sha"):
    return {
        "packagedExeSha256": packaged,
        "looseBuildExeSha256": loose,
        "installerSha256": installer,
        "commitSha": source,
    }


class IdentityChainReference(unittest.TestCase):
    def test_valid_chain_passes_and_reports_loose_diagnostic(self):
        result = verify_chain(manifest(), C, A, "src-sha")
        self.assertTrue(result["installedMatchesPackaged"])
        self.assertFalse(result["packagedMatchesLoose"])
        self.assertEqual(result["identityMethod"], "sha256")

    def test_installed_equal_to_loose_but_not_packaged_is_rejected(self):
        # The crux of the repair: matching the loose build hash is NOT acceptance.
        with self.assertRaises(IdentityError) as ctx:
            verify_chain(manifest(packaged=A, loose=B), C, B, "src-sha")
        self.assertEqual(str(ctx.exception), "installed-mismatch")

    def test_missing_packaged_identity_fails_closed(self):
        with self.assertRaises(IdentityError) as ctx:
            verify_chain(manifest(packaged=""), C, A, "src-sha")
        self.assertEqual(str(ctx.exception), "missing-packaged-identity")

    def test_source_mismatch_fails_closed(self):
        with self.assertRaises(IdentityError) as ctx:
            verify_chain(manifest(), C, A, "other-sha")
        self.assertEqual(str(ctx.exception), "source-mismatch")

    def test_installer_checksum_mismatch_fails_closed(self):
        with self.assertRaises(IdentityError) as ctx:
            verify_chain(manifest(), B, A, "src-sha")
        self.assertEqual(str(ctx.exception), "installer-mismatch")

    def test_hex_comparison_is_case_insensitive(self):
        result = verify_chain(manifest(packaged=A.upper()), C.upper(), A, "src-sha")
        self.assertTrue(result["installedMatchesPackaged"])

    def test_packaged_matches_loose_when_identical(self):
        result = verify_chain(manifest(packaged=A, loose=A), C, A, "src-sha")
        self.assertTrue(result["packagedMatchesLoose"])


class PackagingScriptContract(unittest.TestCase):
    def setUp(self):
        self.source = PACKAGING.read_text(encoding="utf-8")

    def test_expected_identity_comes_from_the_nsis_payload(self):
        self.assertIn("7-Zip", self.source)
        self.assertIn("packagedExeSha256", self.source)
        self.assertIn("nsis-payload-extracted-at-packaging-time", self.source)
        # It extracts the installer payload; it does not install or launch.
        self.assertIn("x -y", self.source)
        self.assertNotIn("Start-Process", self.source)

    def test_loose_hash_is_diagnostic_only(self):
        self.assertIn("looseBuildExeSha256", self.source)
        self.assertIn("packagedMatchesLoose", self.source)
        # The expected identity field is the packaged hash, not the loose hash.
        self.assertIn("packagedExeSha256       = $packagedHash", self.source)

    def test_extraction_fails_closed(self):
        self.assertIn("found $($packaged.Count)", self.source)
        self.assertIn("not a valid PE executable", self.source)
        self.assertIn("SHA256", self.source)


class VerificationScriptContract(unittest.TestCase):
    def setUp(self):
        self.source = VERIFY.read_text(encoding="utf-8")

    def test_evidence_directory_is_created_before_verification(self):
        create = self.source.index("New-Item -ItemType Directory -Force -Path $evidence")
        first_hash = self.source.index("Get-FileHash")
        self.assertLess(create, first_hash)

    def test_installed_is_compared_to_packaged_not_loose(self):
        self.assertIn("$record.installedExeSha256 -ieq $record.packagedExeSha256", self.source)
        self.assertIn("Installed executable checksum differs from the packaged installer payload.", self.source)
        # The loose hash is never the acceptance criterion.
        self.assertNotIn("-ieq $record.looseBuildExeSha256", self.source)
        self.assertNotIn("-ine $manifest.installedExeSha256", self.source)

    def test_checksum_guard_is_present_and_fail_closed(self):
        self.assertIn("Get-FileHash", self.source)
        self.assertIn("SHA256", self.source)
        self.assertIn("throw", self.source)
        # No version-string-only acceptance.
        self.assertNotIn("FileVersion -eq", self.source)

    def test_failure_record_preserves_fail_and_is_written_on_error(self):
        self.assertIn("gst-install-identity.json", self.source)
        self.assertIn("result                 = 'FAIL'", self.source)
        self.assertIn("failureStage", self.source)
        # The catch writes the record and re-throws; it never sets PASS on error.
        catch = self.source[self.source.index("} catch {"):]
        self.assertIn("Save-IdentityRecord", catch)
        self.assertIn("throw", catch)
        self.assertNotIn("'PASS'", catch)

    def test_installer_source_and_checksum_are_still_verified(self):
        self.assertIn("$manifest.commitSha -cne $env:SORNIO_ACCEPTANCE_SOURCE_SHA", self.source)
        self.assertIn("$manifest.installerSha256 -ine $record.downloadedInstallerSha256", self.source)


class WorkflowContract(unittest.TestCase):
    def setUp(self):
        self.source = WORKFLOW.read_text(encoding="utf-8")

    def test_packaging_step_uses_the_payload_identity_script(self):
        self.assertIn("record-gst-installer-identity.ps1", self.source)
        self.assertIn("-LooseExePath", self.source)

    def test_gst_evidence_upload_runs_always(self):
        gst = self.source[self.source.index("  installed-gst:"):]
        upload = gst[gst.rindex("- uses: actions/upload-artifact"):]
        self.assertIn("if: always()", upload[:400])
        self.assertIn("Sornio-Installed-GST-Evidence", upload)


if __name__ == "__main__":
    unittest.main()
