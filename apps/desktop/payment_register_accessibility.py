"""Fail-closed matching for fragmented legacy payment-register UIA text.

The 0.3.0 WebView can expose one visual payment row as several UI Automation
Text children. This module deliberately operates on one row/container's text,
not a page-wide text blob, and requires the exact payment ID and action identity.
"""
from __future__ import annotations

import re
import unicodedata
from uuid import UUID


def compact_accessible_text(parts: list[str] | tuple[str, ...]) -> str:
    """Join fragmented accessible names while normalizing whitespace/dashes."""
    text = unicodedata.normalize("NFKC", " ".join(str(part) for part in parts if part))
    text = text.replace("\u00a0", " ").replace("–", "—").replace("−", "—")
    return re.sub(r"\s+", "", text).casefold()


def contains_accessible_phrase(
    fragments: list[str] | tuple[str, ...], phrase: str,
) -> bool:
    """Match expected visible copy even when WebView2 splits UIA text nodes."""
    return compact_accessible_text([phrase]) in compact_accessible_text(fragments)


def invoice_lookup_evidence(
    lookup_value: str | None,
    expected_invoice_id: str,
    accessible_fragments: list[str] | tuple[str, ...],
    *,
    invoice_total_paise: int,
) -> dict[str, object]:
    """Require exact filter identity plus the matching persisted-total display."""
    compact = compact_accessible_text(accessible_fragments)
    expected_total = compact_accessible_text([
        f"₹{invoice_total_paise // 100}.{invoice_total_paise % 100:02d}"
    ])
    exact_filter = lookup_value == expected_invoice_id
    saved_total = "savedtotal" in compact and expected_total in compact
    invoice_visible = (
        "invoice" in compact and
        expected_invoice_id.replace("-", "").casefold() in compact.replace("-", "")
    )
    return {
        "lookup_matches_expected_invoice": exact_filter,
        "invoice_filter_value_present": bool(lookup_value),
        "saved_total_visible_for_filtered_invoice": saved_total,
        "invoice_id_visible_in_register_copy": invoice_visible,
        "complete": exact_filter and saved_total,
    }


def exact_manual_match_payment_id(action_name: str) -> str | None:
    """Return the UUID only for a complete legacy manual-match action name."""
    match = re.fullmatch(r"Review manual match\s+([0-9a-fA-F-]{36})", action_name.strip())
    if not match:
        return None
    try:
        parsed = str(UUID(match.group(1)))
    except ValueError:
        return None
    return parsed if parsed == match.group(1).lower() else None


def allocation_row_evidence(
    text_fragments: list[str] | tuple[str, ...],
    action_names: list[str] | tuple[str, ...],
    *,
    payment_id: str,
    amount_paise: int,
    expected_status: str,
    require_manual_match_action: bool,
) -> dict[str, object]:
    """Evaluate one candidate row assembled from a bounded UIA ancestor.

    Invoice association is verified separately by the exact native filter and
    the independent SQLCipher audit. The row itself must bind the Payment ID
    label and identifier, tender, exact paise amount, status, and (when pending)
    the manual-match action carrying that same identifier.
    """
    compact = compact_accessible_text(text_fragments)
    expected_id = str(UUID(payment_id))
    amount = f"₹{amount_paise // 100}.{amount_paise % 100:02d}"
    amount_compact = compact_accessible_text([amount])
    expected_status_compact = compact_accessible_text([expected_status])

    amount_match = bool(re.search(re.escape(amount_compact) + r"(?![\d.])", compact))
    tender_match = "upi" in compact
    payment_label_match = compact.count("paymentid:") == 1
    payment_id_match = expected_id.replace("-", "") in compact.replace("-", "")
    status_match = expected_status_compact in compact
    exact_action_names = [
        name for name in action_names
        if exact_manual_match_payment_id(name) == expected_id
    ]
    review_actions = [
        name for name in action_names
        if name.strip().startswith("Review manual match ")
    ]
    action_match = (
        len(exact_action_names) == 1 and len(review_actions) == 1
        if require_manual_match_action else not review_actions
    )
    return {
        "payment_id": expected_id,
        "payment_id_label_match": payment_label_match,
        "payment_id_match": payment_id_match,
        "tender_upi_match": tender_match,
        "amount_paise": amount_paise,
        "amount_match": amount_match,
        "expected_status": expected_status,
        "status_match": status_match,
        "manual_match_action_match": action_match,
        "complete": all((payment_label_match, payment_id_match, tender_match,
                          amount_match, status_match, action_match)),
    }
