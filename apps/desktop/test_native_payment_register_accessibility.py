import unittest
from uuid import UUID

from payment_register_accessibility import (
    allocation_row_evidence,
    contains_accessible_phrase,
    exact_manual_match_payment_id,
    invoice_lookup_evidence,
)


PAYMENT_ID = "9dfb490d-40d9-478d-900c-57a46b05f891"
OTHER_PAYMENT_ID = "598cf326-8321-45a2-a575-dece6d53c0fa"


class LegacyPaymentRegisterAccessibility(unittest.TestCase):
    def test_visible_summary_copy_can_be_split_across_webview_text_nodes(self):
        self.assertTrue(contains_accessible_phrase(
            ["Externally verified:", "₹", "0.00"],
            "Externally verified: ₹0.00",
        ))
        self.assertFalse(contains_accessible_phrase(
            ["Externally verified:", "₹", "5.63"],
            "Externally verified: ₹0.00",
        ))

    def test_invoice_filter_requires_exact_identity_and_fragmented_total(self):
        evidence = invoice_lookup_evidence(
            "invoice-expected", "invoice-expected",
            ["Invoice", "payment register", "Saved", "total", "₹", "10.63"],
            invoice_total_paise=1063,
        )
        self.assertTrue(evidence["complete"], evidence)
        self.assertFalse(invoice_lookup_evidence(
            "invoice-other", "invoice-expected",
            ["Saved total ₹10.63"], invoice_total_paise=1063,
        )["complete"])
        self.assertFalse(invoice_lookup_evidence(
            "invoice-expected", "invoice-expected",
            ["Saved total ₹10.62"], invoice_total_paise=1063,
        )["complete"])

    def row(self, *, fragments=None, action=None, payment_id=PAYMENT_ID,
            amount_paise=563, status="Pending — unverified",
            require_action=True):
        if fragments is None:
            fragments = [
                "UPI", "·", "₹", "5.63", "·", "Pending", "—", "unverified",
                "Refundable allocation ₹5.63", "Payment ID:", payment_id,
            ]
        if action is None and require_action:
            action = f"Review manual match {payment_id}"
        actions = [action] if action else []
        return allocation_row_evidence(
            fragments,
            actions,
            payment_id=payment_id,
            amount_paise=amount_paise,
            expected_status=status,
            require_manual_match_action=require_action,
        )

    def test_fragmented_legacy_pending_row_is_identified_by_its_exact_action_id(self):
        evidence = self.row()
        self.assertTrue(evidence["complete"], evidence)
        self.assertEqual(evidence["payment_id"], str(UUID(PAYMENT_ID)))

    def test_wrong_payment_identity_fails_closed(self):
        evidence = self.row(action=f"Review manual match {OTHER_PAYMENT_ID}")
        self.assertFalse(evidence["manual_match_action_match"])
        self.assertFalse(evidence["complete"])

    def test_wrong_amount_fails_closed_in_both_payment_stages(self):
        stages = (
            ("Pending — unverified", True),
            ("Manually matched — not externally verified", False),
        )
        for status, require_action in stages:
            with self.subTest(status=status):
                fragments = [
                    "UPI", "₹5.63", status, "Payment ID:", PAYMENT_ID,
                ]
                evidence = self.row(
                    fragments=fragments,
                    action=f"Review manual match {PAYMENT_ID}" if require_action else None,
                    amount_paise=562,
                    status=status,
                    require_action=require_action,
                )
                self.assertFalse(evidence["amount_match"])
                self.assertFalse(evidence["complete"])

    def test_wrong_payment_identity_fails_closed_after_reconciliation(self):
        evidence = self.row(
            fragments=[
                "UPI", "₹5.63", "Manually matched — not externally verified",
                "Payment ID:", OTHER_PAYMENT_ID,
            ],
            action=None,
            status="Manually matched — not externally verified",
            require_action=False,
        )
        self.assertFalse(evidence["payment_id_match"])
        self.assertFalse(evidence["complete"])

    def test_wrong_invoice_identity_fails_in_pending_and_reconciled_register_stages(self):
        for stage in ("pending", "reconciled"):
            with self.subTest(stage=stage):
                evidence = invoice_lookup_evidence(
                    "invoice-other", "invoice-expected",
                    ["Invoice", "Saved total ₹10.63", stage],
                    invoice_total_paise=1063,
                )
                self.assertFalse(evidence["lookup_matches_expected_invoice"])
                self.assertFalse(evidence["complete"])

    def test_wrong_tender_or_payment_label_fails_closed(self):
        fragments = [
            "Card", "₹5.63", "Pending — unverified", "Payment ID:", PAYMENT_ID,
        ]
        evidence = self.row(fragments=fragments)
        self.assertFalse(evidence["tender_upi_match"])
        self.assertFalse(evidence["complete"])

    def test_wrong_state_fails_closed(self):
        evidence = self.row(fragments=[
            "UPI", "₹5.63", "Manually matched — not externally verified",
            "Payment ID:", PAYMENT_ID,
        ])
        self.assertFalse(evidence["status_match"])
        self.assertFalse(evidence["complete"])

    def test_reconciled_legacy_row_requires_same_identity_and_no_pending_action(self):
        evidence = self.row(
            fragments=[
                "UPI", "·", "₹5.63", "·", "Manually matched", "—",
                "not externally verified", "Payment ID:", PAYMENT_ID,
            ],
            action=None,
            status="Manually matched — not externally verified",
            require_action=False,
        )
        self.assertTrue(evidence["complete"], evidence)

    def test_reconciled_row_with_stale_review_action_fails_closed(self):
        evidence = self.row(
            fragments=[
                "UPI", "₹5.63", "Manually matched — not externally verified",
                "Payment ID:", PAYMENT_ID,
            ],
            action=f"Review manual match {PAYMENT_ID}",
            status="Manually matched — not externally verified",
            require_action=False,
        )
        self.assertFalse(evidence["manual_match_action_match"])
        self.assertFalse(evidence["complete"])

    def test_action_name_must_be_exact_and_have_a_valid_uuid(self):
        self.assertEqual(exact_manual_match_payment_id(
            f"Review manual match {PAYMENT_ID}"), PAYMENT_ID)
        for label in (
            "Review manual match",
            f"Review manual match {PAYMENT_ID} extra",
            "Review manual match 00000000-0000-0000-0000-000000000000",
        ):
            with self.subTest(label=label):
                self.assertNotEqual(exact_manual_match_payment_id(label), PAYMENT_ID)


if __name__ == "__main__":
    unittest.main()
