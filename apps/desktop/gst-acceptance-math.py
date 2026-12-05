"""Independent paise arithmetic for the disposable R21 installed GST scenario.

These are synthetic acceptance rates and amounts, not statutory advice.  The
UI scenario and the post-run SQLCipher audit consume the same immutable expected
record, but the values below are independently derived from the transaction
inputs rather than read back from the product.
"""
from dataclasses import asdict, dataclass
import json
from pathlib import Path


@dataclass(frozen=True)
class Expected:
    # Exclusive shelf prices, one unit each; P1 overrides the 5% shop default.
    subtotal_paise: int = 30_000
    discount_paise: int = 300
    p1_discount_paise: int = 100
    p2_discount_paise: int = 200
    taxable_paise: int = 29_700
    p1_taxable_paise: int = 9_900
    p2_taxable_paise: int = 19_800
    p1_gst_paise: int = 1_188
    p2_gst_paise: int = 990
    cgst_paise: int = 1_089
    sgst_paise: int = 1_089
    igst_paise: int = 0
    sale_total_paise: int = 31_878
    cash_tender_paise: int = 12_000
    upi_tender_paise: int = 10_000
    customer_credit_paise: int = 9_878
    # Half of P1 is returned, including its allocated discount and GST.
    return_quantity_milli: int = 500
    return_taxable_paise: int = 4_950
    return_cgst_paise: int = 297
    return_sgst_paise: int = 297
    return_refund_paise: int = 5_544
    p1_stock_after_sale_milli: int = 1_000
    p1_stock_after_return_milli: int = 1_500
    p2_stock_after_sale_milli: int = 1_000
    # Supplier purchase: 2 units x 5,000 paise, 18% input GST; return 0.5.
    purchase_goods_paise: int = 10_000
    input_gst_paise: int = 1_800
    purchase_invoice_paise: int = 11_800
    supplier_payment_paise: int = 4_000
    purchase_return_goods_paise: int = 2_500
    purchase_return_gst_paise: int = 450
    supplier_closing_payable_paise: int = 4_850
    inventory_carrying_paise: int = 8_850
    economic_purchase_variance_paise: int = 0
    financial_journal_imbalance_paise: int = 0


def half_up(numerator: int, denominator: int) -> int:
    if numerator < 0 or denominator <= 0:
        raise ValueError("expected nonnegative amounts and a positive denominator")
    return (numerator + denominator // 2) // denominator


def expected_record() -> dict:
    """Calculate every tax and return amount using integer paise only."""
    subtotal = 10_000 + 20_000
    discount = 300
    # Largest-remainder allocation proportional to the two 10,000:20,000 shelves.
    p1_discount = discount * 10_000 // subtotal
    p2_discount = discount - p1_discount
    p1_base, p2_base = 10_000 - p1_discount, 20_000 - p2_discount
    p1_tax = half_up(p1_base * 1_200, 10_000)
    p2_tax = half_up(p2_base * 500, 10_000)
    p1_half_base = p1_base // 2
    p1_half_tax = half_up(p1_half_base * 1_200, 10_000)
    # Supplier purchase input tax and credit are likewise independently derived.
    purchase_goods = 2 * 5_000
    purchase_tax = half_up(purchase_goods * 1_800, 10_000)
    returned_goods = 5_000 // 2
    returned_tax = half_up(returned_goods * 1_800, 10_000)
    values = Expected(
        subtotal_paise=subtotal,
        discount_paise=discount,
        p1_discount_paise=p1_discount,
        p2_discount_paise=p2_discount,
        taxable_paise=p1_base + p2_base,
        p1_taxable_paise=p1_base,
        p2_taxable_paise=p2_base,
        p1_gst_paise=p1_tax,
        p2_gst_paise=p2_tax,
        cgst_paise=(p1_tax // 2) + (p2_tax // 2),
        sgst_paise=(p1_tax // 2) + (p2_tax // 2),
        igst_paise=0,
        sale_total_paise=p1_base + p2_base + p1_tax + p2_tax,
        return_quantity_milli=500,
        return_taxable_paise=p1_half_base,
        return_cgst_paise=p1_half_tax // 2,
        return_sgst_paise=p1_half_tax // 2,
        return_refund_paise=p1_half_base + p1_half_tax,
        purchase_goods_paise=purchase_goods,
        input_gst_paise=purchase_tax,
        purchase_invoice_paise=purchase_goods + purchase_tax,
        purchase_return_goods_paise=returned_goods,
        purchase_return_gst_paise=returned_tax,
        supplier_closing_payable_paise=(purchase_goods + purchase_tax)
        - 4_000 - returned_goods - returned_tax,
        # Unverified input GST is capitalized into inventory cost.
        inventory_carrying_paise=(purchase_goods + purchase_tax)
        - returned_goods - returned_tax,
        economic_purchase_variance_paise=0,
        financial_journal_imbalance_paise=0,
    )
    record = asdict(values)
    # Assert derivation invariants instead of trusting the literal dataclass defaults.
    assert record["cgst_paise"] + record["sgst_paise"] == record["p1_gst_paise"] + record["p2_gst_paise"]
    assert record["sale_total_paise"] == record["subtotal_paise"] - record["discount_paise"] + record["p1_gst_paise"] + record["p2_gst_paise"]
    assert record["cash_tender_paise"] + record["upi_tender_paise"] + record["customer_credit_paise"] == record["sale_total_paise"]
    assert record["supplier_closing_payable_paise"] == 4_850
    return record


def write_expected(path: str | Path) -> dict:
    record = {
        "status": "EXPECTED_ONLY",
        "taxRatesAreSynthetic": True,
        "statutoryClassification": False,
        "amountUnit": "integer paise",
        "values": expected_record(),
    }
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    return record


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    record = write_expected(args.output)
    print(json.dumps(record, indent=2))
