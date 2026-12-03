"""Independent expected-value checks for the R21 synthetic GST scenario."""
import importlib.util
from pathlib import Path
import unittest

MODULE_PATH = Path(__file__).with_name("gst-acceptance-math.py")
SPEC = importlib.util.spec_from_file_location("gst_acceptance_math", MODULE_PATH)
MATH = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MATH)


class SyntheticGstExpectedValues(unittest.TestCase):
    def test_mixed_rate_discount_and_split_tender_are_integer_paise(self):
        values = MATH.expected_record()
        self.assertEqual((values["subtotal_paise"], values["discount_paise"]), (30_000, 300))
        self.assertEqual((values["p1_discount_paise"], values["p2_discount_paise"]), (100, 200))
        self.assertEqual((values["taxable_paise"], values["cgst_paise"], values["sgst_paise"]),
                         (29_700, 1_089, 1_089))
        self.assertEqual(values["sale_total_paise"], 31_878)
        self.assertEqual((values["cash_tender_paise"], values["upi_tender_paise"],
                          values["customer_credit_paise"]), (12_000, 10_000, 9_878))

    def test_partial_return_reverses_original_document_amounts(self):
        values = MATH.expected_record()
        self.assertEqual((values["return_taxable_paise"], values["return_cgst_paise"],
                          values["return_sgst_paise"], values["return_refund_paise"]),
                         (4_950, 297, 297, 5_544))
        self.assertEqual(values["p1_stock_after_sale_milli"], 1_000)
        self.assertEqual(values["p1_stock_after_return_milli"], 1_500)
        self.assertEqual(values["p2_stock_after_sale_milli"], 1_000)

    def test_input_gst_purchase_partial_payment_and_return_reconcile(self):
        values = MATH.expected_record()
        self.assertEqual((values["purchase_goods_paise"], values["input_gst_paise"],
                          values["purchase_invoice_paise"]), (10_000, 1_800, 11_800))
        self.assertEqual((values["purchase_return_goods_paise"], values["purchase_return_gst_paise"]),
                         (2_500, 450))
        self.assertEqual(values["supplier_closing_payable_paise"], 4_850)
        self.assertEqual(values["inventory_carrying_paise"], 7_500)
        self.assertEqual(values["economic_purchase_variance_paise"], 0)
        self.assertEqual(values["financial_journal_imbalance_paise"], 0)

    def test_expected_record_is_explicitly_not_statutory_or_executed_evidence(self):
        record = MATH.write_expected(Path(__file__).with_name("gst-expected-smoke.json"))
        self.assertEqual(record["status"], "EXPECTED_ONLY")
        self.assertTrue(record["taxRatesAreSynthetic"])
        self.assertFalse(record["statutoryClassification"])
        Path(__file__).with_name("gst-expected-smoke.json").unlink()


if __name__ == "__main__":
    unittest.main()
