"""Exercise the unmodified release app through Windows accessibility controls.

CI blocks outbound traffic for this app and its WebView runtime. This script
uses verified native keyboard focus, not debugging, injected JS or mocked IPC.
"""
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import traceback
from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

from pywinauto import Application, Desktop
from pywinauto.keyboard import send_keys
from pywinauto.timings import wait_until

# The OS-dialog driver is a module, not a closure: it is the one part of this
# acceptance script that runs against a modal the product does not own, it has
# failed three times on the hosted runner, and apps/desktop/test_native_dialog.py
# can therefore exercise it on any machine.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import native_dialog  # noqa: E402
import native_activation  # noqa: E402
import native_focus  # noqa: E402
import native_auth  # noqa: E402
import native_appearance  # noqa: E402
import payment_register_accessibility  # noqa: E402

EXE = Path(os.environ.get("SORNIO_REVIEW_EXE", "apps/desktop/src-tauri/target/release/sornio-desktop.exe")).resolve()
OUTPUT = Path("dist/native-review")
OUTPUT.mkdir(parents=True, exist_ok=True)
PASSWORD = "SornioReviewAccess2026"
ORIGINAL_NOTE = "Saved in the native app. Reopen without the website."
# The copy the checkout renders when a credit sale has no resolved customer.
# It is pinned here because the installed app is the only place this sentence
# can be read, and a stale expectation there fails as a 30-second locator
# timeout that says nothing about the cause.
CREDIT_CUSTOMER_REQUIRED = "Select an existing credit customer and wait for their credit details."
# The Phase 23 upgrade seeds a genuine 0.3.0 baseline through this same fixture.
# That build predates UI localization and has no `ui-language` picker at all, so
# the Assamese acceptance cannot run against it. The caller states that fact
# explicitly rather than the harness probing and silently skipping: a current
# build must still pass the Assamese stages, and it does so in the main
# installed-app fixture.
BASELINE = "--baseline" in sys.argv
sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
app = None
window = None
CURRENT_AREA = "overview"
# The immutable Phase 23 0.3.0 seed predates stable nav-{id} attributes and
# opens on Counter, not Overview. Its work-area panels coexist in one scrolling
# page, so focused input reaches them directly without a rail-link activation.


def focus_control(title, control_type):
    # Bring an offscreen target into view through the real UIA ScrollItem action
    # before focusing. WebView forms place fields below the fold (the setup
    # "Confirm password" edit and long-receipt actions reported visible=False,
    # enabled=True), and native_focus only acts on a visible control, so without
    # scrolling neither SetFocus, the pointer fallback nor Tab can reach it. A
    # genuinely hidden control stays invisible and focus still fails closed.
    try:
        target = window.child_window(title=title, control_type=control_type, visible_only=False)
        target.wait("exists", timeout=45)
        target.wrapper_object().iface_scroll_item.ScrollIntoView()
    except Exception:
        pass
    return native_focus.focus_control(
        window, title, control_type,
        lambda: send_keys("{TAB}", pause=0.05), visible_product_labels,
    )


def fill(title, text):
    # Chromium/WebView2 exposes an <input list="..."> (HTML datalist) as a UIA
    # ComboBox rather than an Edit. The shop profile's "State / UT" field is the
    # app's only datalist input, so a plain Edit lookup timed out waiting for a
    # control that never exists. Probe the control type and fill the datalist
    # through the same real keyboard input; every other field stays an Edit.
    control_type = "Edit"
    if not window.child_window(title=title, control_type="Edit", visible_only=False).exists(timeout=2):
        if window.child_window(title=title, control_type="ComboBox", visible_only=False).exists(timeout=2):
            control_type = "ComboBox"
    control = focus_control(title, control_type)
    send_keys("^a{BACKSPACE}", pause=0.1)
    send_keys(text, with_spaces=True, with_newlines=True, pause=0.01)
    # A freshly loaded WebView can drop a fill keystroke before its input handlers
    # are wired, leaving the field empty or partial (the hosted readiness and
    # credit-review failures). Verify a plain edit received the exact text and
    # re-enter it once if not. Password inputs expose no UIA ValuePattern, so
    # get_value() raises and they are skipped here — no password value is read;
    # they are verified by the caller through the enabled submit action instead.
    if control_type == "Edit" and text:
        try:
            observed = control.get_value()
        except Exception:
            observed = None
        if observed is not None and observed != text:
            control = focus_control(title, control_type)
            send_keys("^a{BACKSPACE}", pause=0.1)
            send_keys(text, with_spaces=True, with_newlines=True, pause=0.01)
    return control


def activate(title):
    # WebView2 exposes a real UIA Invoke pattern on buttons. Prefer it over a
    # synthetic SPACE: the hosted runner occasionally drops a SPACE keystroke
    # before the WebView finishes wiring its handlers (the correct-password
    # unlock, the credit-review open and the GST-details save all failed this
    # way), leaving the action untriggered. Invoke is a genuine accessibility
    # action — not IPC, JavaScript injection or a mocked result — and the
    # following dialog, file and encrypted-data checks remain mandatory. It also
    # reaches controls that Tab cannot after a long page (the export action).
    # Controls without an Invoke pattern (e.g. a <summary> disclosure) fall back
    # to verified keyboard focus and SPACE.
    target = window.child_window(title=title, control_type="Button", visible_only=False)
    target.wait("exists", timeout=45)
    control = target.wrapper_object()
    # Bring an offscreen button into view through the real UIA ScrollItem action
    # so Invoke can reach it; Tab cannot after a long page (the export and "Start
    # next sale" actions sit below the fold). A genuinely hidden control stays
    # invisible and Invoke still refuses it, preserving the fail-closed contract.
    try:
        control.iface_scroll_item.ScrollIntoView()
        control = target.wrapper_object()
    except Exception:
        pass
    try:
        native_activation.invoke_button(control)
        return "UIA Invoke"
    except native_activation.InvocationUnavailable:
        focus_control(title, "Button")
        send_keys("{SPACE}", pause=0.1)
        return "keyboard Space"


# The transaction-type <select> in CheckoutPanel, in DOM order. Index drives the
# deterministic arrow-key fallback below.
TENDER_OPTIONS = ("Cash", "UPI / card / split", "Credit")


def select_tender(option, expected_field):
    """Choose the transaction type and PROVE the app acted on it.

    Type-ahead ('u' for "UPI / card / split") is delivered inconsistently by the
    hosted runner: the identical keystroke selected the split tender twice and
    then left a third sale on "Cash", so the split fields never rendered and the
    next fill timed out 45s later with no hint of the real cause. Rather than
    trust one keystroke, try type-ahead, then deterministic HOME/DOWN navigation,
    and after each attempt wait for the field that only exists for that tender.
    Failing here names the tender and the missing field instead of a bare timeout.
    """
    if option not in TENDER_OPTIONS:
        raise AssertionError(f"Unknown transaction type: {option}")
    index = TENDER_OPTIONS.index(option)
    keys = (
        ("type-ahead", option[0].lower() + "{TAB}"),
        ("home+down", "{HOME}" + "{DOWN}" * index + "{ENTER}"),
        ("home+down retry", "{HOME}" + "{DOWN}" * index + "{ENTER}"),
    )
    for strategy, sequence in keys:
        focus_control("Transaction type", "ComboBox")
        send_keys(sequence, pause=0.2, vk_packet=False)
        if poll(8, 0.4, lambda: window.child_window(
                title=expected_field, control_type="Edit", visible_only=False).exists(timeout=0.5)):
            return
    raise AssertionError(
        f"Transaction type did not become {option!r}: {expected_field!r} never appeared "
        f"after type-ahead and arrow-key selection. Visible copy: "
        f"{' | '.join(visible_product_labels()[:60])[:1500]}"
    )


def select_goods_receipt():
    """Choose the first real receipt and prove its return lines rendered."""
    def chosen():
        try:
            wrapper = window.child_window(
                title="Goods receipt", control_type="ComboBox", visible_only=False,
            ).wrapper_object()
            text = wrapper.selected_text()
            return bool(text) and text != "Choose a receipt"
        except Exception:
            return False

    for _ in range(3):
        focus_control("Goods receipt", "ComboBox")
        send_keys("{HOME}{DOWN}{ENTER}", pause=0.15)
        if poll(8, 0.2, chosen) and poll(8, 0.4, lambda: window.child_window(
                title="Quantity to return", control_type="Edit", visible_only=False,
            ).exists(timeout=0.5)):
            return
    raise AssertionError(
        "No goods receipt was selected: 'Quantity to return' never rendered. "
        f"Visible copy: {' | '.join(visible_product_labels()[:60])[:1500]}"
    )


def choose_item(label, name):
    """Select a dynamic catalogue option and verify the native ComboBox value."""
    def selected():
        try:
            wrapper = window.child_window(
                title=label, control_type="ComboBox", visible_only=False,
            ).wrapper_object()
            text = wrapper.selected_text()
            return text is not None and (text == name or text.startswith(name + " ("))
        except Exception:
            return False

    for _ in range(3):
        combo = focus_control(label, "ComboBox")
        combo.set_focus()
        send_keys("{HOME}", pause=0.05)
        send_keys(name, with_spaces=True, vk_packet=False, pause=0.05)
        if poll(8, 0.2, selected):
            return
    raise AssertionError(f"Could not select {name!r} in {label!r}")


def ensure_disclosure_open(title, revealed_title, revealed_type="Edit"):
    """Open a collapsed <details> form only when its target field is not visible."""
    if window.child_window(
        title=revealed_title, control_type=revealed_type, visible_only=True,
    ).exists(timeout=0.3):
        return "already open"
    return open_disclosure(title, revealed_title, revealed_type)


def open_disclosure(title, revealed_title, revealed_type="Edit"):
    """Open a <details> summary via UIA ExpandCollapse (or verified SPACE) and
    confirm the revealed control is genuinely visible before continuing."""
    target = window.child_window(title=title, control_type="Button", visible_only=False)
    target.wait("exists", timeout=45)

    def resolve():
        control = target.wrapper_object()
        try:
            control.iface_scroll_item.ScrollIntoView()
            control = target.wrapper_object()
        except Exception:
            pass
        return control

    def revealed():
        return window.child_window(
            title=revealed_title, control_type=revealed_type, visible_only=True,
        ).exists(timeout=0.3)

    return native_activation.open_disclosure(
        resolve,
        lambda: poll(2, 0.25, revealed),
        lambda: (focus_control(title, "Button"), send_keys("{SPACE}", pause=0.15)),
    )


def workspace_locked():
    """The access gate is up and no workspace panel has mounted.

    The single predicate both the locked assertion and the refusal wait use, so
    "refused" and "locked" can never disagree.
    """
    if not window.child_window(title="Local password", control_type="Edit",
                              visible_only=False).exists(timeout=0.2):
        return False
    return not any(
        window.child_window(title=title, control_type="Edit",
                            visible_only=False).exists(timeout=0.1)
        for title in ("Business name", "Search items for sale", "Saved invoice ID")
    )


def locked_refusal_visible():
    """The workspace is locked AND the gate has answered the submission.

    "Locked" alone is also what a dropped keystroke looks like, so the gate's
    submit button has to be back in its idle state (not mid-submission) before
    the refusal is called observed. This holds for both builds.
    """
    return workspace_locked() and window.child_window(
        title=native_auth.IDLE_BUTTON, control_type="Button", visible_only=False
    ).exists(timeout=0.2)


def wait_customer_collection_saved():
    """Wait for the saved-collection receipt, by the heading that build renders.

    The receipt is the same confirmation in both builds, but 0.3.0 titles it
    "Credit entry saved" and this candidate "Customer collection saved". Both
    carry the saved operation, so the receipt — not a message that a dropped
    submit also produces — is what this waits for.
    """
    wait_until(30, 0.5, lambda: message_visible("Customer collection saved") or
               message_visible("Credit entry saved"))


def refresh_payment_register():
    """Ask the payment register to re-read, by the name that build gives it.

    The control is the same button in both builds; only its accessible name
    changed. 0.3.0 calls it "Refresh payment records", this candidate "Refresh
    records", and 0.3.0 is immutable. Probing for the label rather than
    branching on BASELINE keeps the harness honest about what it found.
    """
    for label in ("Refresh records", "Refresh payment records"):
        if window.child_window(title=label, control_type="Button",
                              visible_only=False).exists(timeout=0.5):
            return activate(label)
    raise AssertionError(
        "The payment register offered no refresh control; visible copy: "
        + " | ".join(visible_product_labels()[:60])[:1500]
    )


def open_overview_for_evidence():
    """Evidence-only Overview navigation that leaves the guarded sequence alone.

    `test_acceptance_contracts.py` pins the exact set of `activate_work_area`
    calls in this file (and the exact order in native_gst_scenario.py) so a
    WebView re-render cannot silently skip a work area the acceptance depends
    on. These extra Overview captures are evidence, not acceptance, so they
    drive the same stable rail id directly instead of extending that guarded
    list. Do not convert this into an acceptance assertion.

    Returns True when the Overview panel was opened and may be captured, and
    False when this build has no Overview surface (the 0.3.0 baseline), so the
    caller can skip the capture instead of writing a mislabelled file.
    """
    # Mirror activate_work_area's gesture exactly: scroll into view, focus, then
    # the real ENTER/SPACE activation. A bare `.click()` is not the same
    # interaction, and the guarded helper's own retries are what make a dropped
    # keystroke recoverable while WebView re-renders. `poll` is used rather than
    # `wait_until` because wait_until raises on timeout, which would abort on the
    # first attempt instead of retrying.
    if BASELINE:
        # The immutable 0.3.0 baseline predates the Overview panel entirely: it
        # renders every work area in one scrolling page and has no `nav-overview`
        # rail link. There is no Overview surface to photograph there, so report
        # "nothing captured" rather than inventing a capture or failing the
        # upgrade seed. The 0.4.0 captures are taken by the non-baseline runs.
        return False
    for _ in range(3):
        for control_type in ("Hyperlink", "Button"):
            target = window.child_window(auto_id="nav-overview",
                                         control_type=control_type,
                                         visible_only=False)
            if not target.exists(timeout=1.0):
                continue
            try:
                control = target.wrapper_object()
                try:
                    control.iface_scroll_item.ScrollIntoView()
                    control = target.wrapper_object()
                except Exception:
                    pass
                control.set_focus()
                send_keys("{ENTER}" if control_type == "Hyperlink" else "{SPACE}",
                          pause=0.1)
            except Exception:
                pass
            if poll(10, 0.25, lambda: window.child_window(
                    auto_id="area-overview", visible_only=True).exists(timeout=0.2)):
                return
    raise AssertionError(
        "The Overview rail link did not open the Overview panel. "
        f"Visible copy: {' | '.join(ui_texts()[:60])[:1200]}"
    )


def activate_work_area(area):
    """Navigate by the rail link's stable DOM id, then prove its panel is visible.

    The accessible name remains the primary product contract. The id is used by
    installed acceptance after a UI-language change, when translating the link
    name in the harness would itself become a second localization to maintain.
    A real keyboard activation can occasionally be dropped while WebView is
    re-rendering; retry the input, never the visibility requirement.
    """
    global CURRENT_AREA
    if BASELINE:
        # 0.3.0 renders every work area in one scrolling page. The original
        # fixture reached each field directly; focus_control performs the real
        # ScrollItem action. Do not invent a navigation contract this version
        # does not expose.
        wait_until(15, 0.2, lambda: window.child_window(
            auto_id=f"area-{area}", visible_only=True,
        ).exists(timeout=0.2))
        CURRENT_AREA = area
        return
    for attempt in range(2):
        for control_type in ("Hyperlink", "Button"):
            target = window.child_window(auto_id=f"nav-{area}", control_type=control_type,
                                         visible_only=False)
            if not target.exists(timeout=1.0):
                continue
            try:
                control = target.wrapper_object()
                try:
                    control.iface_scroll_item.ScrollIntoView()
                    control = target.wrapper_object()
                except Exception:
                    pass
                control.set_focus()
                send_keys("{ENTER}" if control_type == "Hyperlink" else "{SPACE}", pause=0.1)
                wait_until(15, 0.2, lambda: window.child_window(
                    auto_id=f"area-{area}", visible_only=True,
                ).exists(timeout=0.2))
                CURRENT_AREA = area
                return
            except Exception:
                if attempt == 1 and control_type == "Button":
                    raise
    raise AssertionError(f"Navigation link not found for work area: {area}")


# The stock workspace's four action stages, in the order WorkspaceTabs renders
# them. The tab's accessible name and its DOM id are both derived from this
# list; see apps/desktop/src/StockWorkspace.tsx and InventoryPanel.tsx.
STOCK_STAGES = (
    ("items", "Add an item"),
    ("receive", "Count or delivery"),
    ("gst", "GST details"),
    ("import", "Bulk CSV import"),
)


def open_stock_stage(stage, revealed, revealed_type="Edit"):
    """Open one stock action stage and prove its panel is the one on screen.

    R28.1 turned the stock area into four stages (add, count, GST details, bulk
    CSV) behind a real ARIA tablist: only the selected stage is mounted, so every
    field belonging to the other three is gone from the accessibility tree. The
    previous harness addressed a <summary> disclosure that no longer exists —
    "Bulk CSV product import (for shop setup)" — and waited 45 s for a control
    that the product had deliberately replaced. That is a stale test assumption,
    not a discoverability defect: the import stage is a visible, named tab.

    The tab is addressed by its stable DOM id (`stock-tab-<stage>`, exposed by
    WebView2 as the UIA AutomationId), because the visible label is product copy
    that may be translated. Success is never assumed: the caller names a control
    only that stage renders, and this helper waits for it.
    """
    if BASELINE:
        raise AssertionError("The 0.3.0 baseline has no stock action stages")
    known = dict(STOCK_STAGES)
    if stage not in known:
        raise AssertionError(f"Unknown stock stage: {stage}")
    label = known[stage]
    tab = window.child_window(auto_id=f"stock-tab-{stage}", control_type="TabItem",
                              visible_only=False)
    tab.wait("exists", timeout=45)

    def revealed_visible():
        return window.child_window(title=revealed, control_type=revealed_type,
                                   visible_only=True).exists(timeout=0.3)

    for _ in range(3):
        if revealed_visible():
            return "already open"
        control = tab.wrapper_object()
        try:
            control.iface_scroll_item.ScrollIntoView()
            control = tab.wrapper_object()
        except Exception:
            pass
        try:
            if control.is_enabled():
                control.select()
        except Exception:
            pass
        if revealed_visible():
            return "UIA SelectionItem"
        # A real keyboard activation can be dropped while the WebView is
        # re-rendering; retry the input, never the visibility requirement.
        try:
            focus_control(label, "TabItem")
            send_keys("{SPACE}", pause=0.2)
        except Exception:
            pass
        if revealed_visible():
            return "keyboard Space"
    raise AssertionError(
        f"The {label!r} stock stage did not open: {revealed!r} never rendered. "
        f"Visible copy: {' | '.join(visible_product_labels()[:60])[:1500]}"
    )


def ui_descendants(control_type=None):
    """Descendants tolerating transient UIA enumeration failures (see ui_texts)."""
    try:
        if control_type:
            return window.descendants(control_type=control_type)
        return window.descendants()
    except Exception:
        return []


def ui_texts():
    """All descendant texts, tolerating transient UIA enumeration failures.

    While the WebView re-renders, descendants() can raise (observed:
    KeyError: None for an element with a null control type) and individual
    window_text() calls can hit stale elements. Callers poll these helpers in
    wait_until loops, so a transient error must be an empty result, not a
    crash.
    """
    try:
        controls = window.descendants()
    except Exception:
        return []
    texts = []
    for control in controls:
        try:
            texts.append(control.window_text())
        except Exception:
            continue
    return texts


def message_visible(text):
    return any(text in t for t in ui_texts())


def message_visible_across_fragments(text):
    return payment_register_accessibility.contains_accessible_phrase(ui_texts(), text)


def _control_type(control):
    try:
        return control.element_info.control_type or "Unknown"
    except Exception:
        return "Unknown"


def _control_text(control):
    # Never read edit/value patterns here. In particular, the bank reference,
    # customer fields and credentials are not eligible for diagnostic capture.
    if _control_type(control) not in ("Text", "Button", "Group", "Header", "ListItem"):
        return ""
    try:
        return control.window_text().strip()
    except Exception:
        return ""


def _subtree_controls(control):
    """A bounded UIA subtree including its root, with stale-element tolerance."""
    controls = [control]
    try:
        controls.extend(control.descendants()[:250])
    except Exception:
        pass
    return controls


def _parent_control(control):
    try:
        return control.parent()
    except Exception:
        return None


def _safe_payment_fragments(texts, invoice_id=None):
    """Allowlist native payment evidence; never log arbitrary visible copy."""
    safe = set()
    payment_id_pattern = r"(?i)payment\s*id\s*:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"
    action_pattern = r"(?i)^review manual match\s+([0-9a-f-]{36})$"
    amount_pattern = r"₹\s*([0-9]+(?:\.[0-9]{2})?)"
    joined = " ".join(str(raw or "") for raw in texts)
    if invoice_id and invoice_id in joined:
        safe.add("Invoice ID " + invoice_id)
    for match in re.finditer(payment_id_pattern, joined):
        safe.add("Payment ID: " + match.group(1).lower())
    for raw in texts:
        text = str(raw or "")
        action = re.fullmatch(action_pattern, text.strip())
        if action:
            safe.add("Review manual match " + action.group(1).lower())
    if re.search(r"\bUPI\b", joined, re.IGNORECASE):
        safe.add("UPI")
    for match in re.finditer(amount_pattern, joined):
        safe.add("₹" + match.group(1))
    compact = payment_register_accessibility.compact_accessible_text([joined])
    for phrase, token in (
        ("Pending — unverified", "pending—unverified"),
        ("Manually matched — not externally verified", "manuallymatched—notexternallyverified"),
        ("Externally verified: ₹0.00", "externallyverified:₹0.00"),
    ):
        if token in compact:
            safe.add(phrase)
    if "Invoice payment register" in joined:
        safe.add("Invoice payment register")
    return sorted(safe)


def _legacy_payment_row_context(payment_id, expected_status, require_manual_match_action,
                                expected_invoice, expected_total_paise):
    """Find the nearest UIA ancestor that proves one exact legacy payment row.

    0.3.0 exposes payment copy as individual Text descendants and names its
    action with the payment UUID. We climb only from that UUID/action to the
    nearest subtree that contains exactly one Payment ID label and all expected
    row fields. A larger ancestor containing several rows is rejected by the
    one-label / one-action checks in the pure evaluator.
    """
    expected_action = f"Review manual match {payment_id}"
    anchors = []
    for control in ui_descendants():
        name = _control_text(control)
        kind = _control_type(control)
        if (kind == "Button" and name == expected_action) or (
                kind == "Text" and (payment_id in name or "Payment ID:" in name)):
            anchors.append(control)
    candidates = []
    diagnostics = []
    for anchor in anchors[:60]:
        current = anchor
        chain = []
        seen_controls = set()
        for _ in range(9):
            if current is None:
                break
            try:
                identity = tuple(current.element_info.runtime_id)
            except Exception:
                identity = id(current)
            if identity in seen_controls:
                break
            seen_controls.add(identity)
            chain.append(_control_type(current))
            controls = _subtree_controls(current)
            pairs = [(item, _control_text(item)) for item in controls]
            texts = [text for _, text in pairs if text]
            actions = [text for item, text in pairs
                       if _control_type(item) == "Button" and text.startswith("Review manual match ")]
            evidence = payment_register_accessibility.allocation_row_evidence(
                texts,
                actions,
                payment_id=payment_id,
                amount_paise=563,
                expected_status=expected_status,
                require_manual_match_action=require_manual_match_action,
            )
            child_type_counts = {}
            for item in controls[:250]:
                kind = _control_type(item)
                child_type_counts[kind] = child_type_counts.get(kind, 0) + 1
            if evidence["complete"]:
                candidates.append({
                    "control_count": len(controls),
                    "ancestor_control_types": list(chain),
                    "child_control_type_counts": child_type_counts,
                    "evidence": evidence,
                    "safe_fragments": _safe_payment_fragments(texts, expected_invoice),
                })
                break
            if len(diagnostics) < 12:
                diagnostics.append({
                    "ancestor_control_types": list(chain),
                    "child_control_type_counts": child_type_counts,
                    "evidence": evidence,
                    "safe_fragments": _safe_payment_fragments(texts, expected_invoice),
                })
            parent = _parent_control(current)
            if parent is None or parent is current:
                break
            current = parent

    # Multiple anchors in the same native row can produce equivalent snapshots.
    # Select the smallest proved subtree; different equally-small matches are
    # ambiguous and fail closed.
    candidates.sort(key=lambda row: row["control_count"])
    best = candidates[0] if candidates else None
    if best and sum(row["control_count"] == best["control_count"] for row in candidates) > 1:
        signatures = {tuple(row["safe_fragments"]) for row in candidates
                      if row["control_count"] == best["control_count"]}
        if len(signatures) > 1:
            best = None
    return best, diagnostics


def _invoice_filter_evidence(invoice_id, expected_total_paise):
    try:
        lookup = window.child_window(
            title="Invoice ID for payment records", control_type="Edit",
            visible_only=False,
        ).wrapper_object().get_value()
    except Exception:
        lookup = None
    return payment_register_accessibility.invoice_lookup_evidence(
        lookup, invoice_id, ui_texts(), invoice_total_paise=expected_total_paise,
    )


def cashier_business_date():
    """Read only the named, non-sensitive date value; it need not take focus."""
    try:
        value = window.child_window(
            title="Cashier business date (IST)", control_type="Edit",
            visible_only=False,
        ).wrapper_object().get_value().strip()
        datetime.strptime(value, "%Y-%m-%d")
    except Exception as error:
        raise AssertionError("Could not read the cashier's ISO business date from its named field") from error
    return value


def audit_phase23_retail_store(stage, invoice_id, payment_id, business_date, operation_id=None):
    """Run the read-only native bridge audit with the installed app stopped."""
    if not BASELINE:
        return
    bridge = os.environ.get("SORNIO_REVIEW_BRIDGE")
    device_dir = os.environ.get("SORNIO_REVIEW_DEVICE_DIR")
    if not bridge or not device_dir:
        raise AssertionError("Phase 23 native payment audit needs the authorized device-mode bridge")
    output = OUTPUT / f"phase23-payment-store-{stage}.json"
    command = [
        sys.executable, "apps/desktop/check-phase23-retail-store.py",
        "--bridge", bridge,
        "--device-dir", device_dir,
        "--invoice-id", invoice_id,
        "--payment-id", payment_id,
        "--business-date", business_date,
        "--stage", stage,
        "--output", str(output),
    ]
    if stage == "reconciled":
        if not operation_id:
            raise AssertionError("Reconciled native audit requires the saved match operation ID")
        command.extend([
            "--prior-pending", str(OUTPUT / "phase23-payment-store-pending.json"),
            "--operation-id", operation_id,
        ])
    env = {**os.environ, "SORNIO_REVIEW_OWNER_PASSWORD": PASSWORD}
    result = subprocess.run(command, env=env, check=False)
    if result.returncode != 0:
        raise AssertionError(f"Independent native {stage} payment-store audit failed ({result.returncode})")


def legacy_payment_register_record(invoice_id, expected_total_paise, payment_id,
                                   expected_status, require_manual_match_action):
    """Return a single baseline payment proven by fragmented native UIA text."""
    invoice_evidence = _invoice_filter_evidence(invoice_id, expected_total_paise)
    if not (invoice_evidence["lookup_matches_expected_invoice"] and
            invoice_evidence["saved_total_visible_for_filtered_invoice"]):
        return None, {"invoice": invoice_evidence, "candidate_rows": []}

    if payment_id is None:
        possible_ids = []
        for button in ui_descendants(control_type="Button"):
            name = _control_text(button)
            parsed = payment_register_accessibility.exact_manual_match_payment_id(name)
            if parsed:
                possible_ids.append(parsed)
    else:
        possible_ids = [str(UUID(payment_id))]

    matches = []
    candidate_rows = []
    for candidate_id in sorted(set(possible_ids))[:12]:
        context, diagnostics = _legacy_payment_row_context(
            candidate_id, expected_status, require_manual_match_action,
            invoice_id, expected_total_paise,
        )
        candidate_rows.extend(diagnostics[:3])
        if context:
            matches.append((candidate_id, context))
    # R27's unique-action requirement is retained and strengthened: the exact
    # payment ID must be the only matching native row, never the first button.
    if len(matches) != 1:
        return None, {
            "invoice": invoice_evidence,
            "candidate_payment_ids": sorted(set(possible_ids)),
            "matching_row_count": len(matches),
            "candidate_rows": candidate_rows[:8],
        }
    candidate_id, context = matches[0]
    return {"payment_id": candidate_id, **context,
            "invoice_evidence": invoice_evidence}, {
        "invoice": invoice_evidence,
        "candidate_payment_ids": [candidate_id],
        "matching_row_count": 1,
        "selected_row": context,
    }


PAYMENT_REGISTER_DIAGNOSTICS = []


def record_payment_register_diagnostic(stage, invoice_id, expected_total,
                                       receipt_total_verified):
    """Persist native evidence for a payment-register lookup without reading secrets.

    Invoice IDs here are generated by this fixture. Edit controls are queried
    only for the named invoice filter; other input values (including credentials,
    references and customer data) are never enumerated or written to evidence.
    """
    texts = ui_texts()
    rendered = " ".join(text for text in texts if text)
    expected_total_paise = int(Decimal(expected_total) * 100)
    invoice_evidence = _invoice_filter_evidence(invoice_id, expected_total_paise)
    legacy_status = (
        "Manually matched — not externally verified"
        if "reconciled" in stage else "Pending — unverified"
    )
    legacy_record, legacy_accessibility = (None, {})
    if BASELINE:
        legacy_record, legacy_accessibility = legacy_payment_register_record(
            invoice_id, 1063, None, legacy_status,
            require_manual_match_action="reconciled" not in stage,
        )
    lookup = None
    try:
        lookup = window.child_window(
            title="Invoice ID for payment records", control_type="Edit",
            visible_only=False,
        ).wrapper_object().get_value()
    except Exception:
        pass
    try:
        work_area_visible = window.child_window(
            auto_id=f"area-{CURRENT_AREA}", visible_only=True,
        ).exists(timeout=0.2)
    except Exception:
        work_area_visible = False
    try:
        candidate_payment_group = window.child_window(
            title="UPI payment ₹5.63", control_type="Group", visible_only=False,
        ).exists(timeout=0.2)
    except Exception:
        candidate_payment_group = False

    legacy_row = bool(legacy_record)
    selected_row = legacy_accessibility.get("selected_row", {})
    row_evidence = selected_row.get("evidence", {})
    legacy_payment_id = bool(
        legacy_record
        and row_evidence.get("payment_id_label_match")
        and row_evidence.get("payment_id_match")
    )
    invoice_line = invoice_evidence["invoice_id_visible_in_register_copy"]
    saved_total_line = invoice_evidence["saved_total_visible_for_filtered_invoice"]
    empty_register = "No payment details match this invoice" in rendered
    evidence = {
        "stage": stage,
        "baseline_mode": BASELINE,
        "current_work_area": CURRENT_AREA,
        "work_area_visible": work_area_visible,
        "payment_register_heading_visible": "Invoice payment register" in rendered,
        "expected_invoice_id": invoice_id,
        "lookup_value_matches_expected": lookup == invoice_id,
        "lookup_value_present": bool(lookup),
        "invoice_filter_evidence": invoice_evidence,
        "legacy_payment_row_evidence": legacy_accessibility,
        "receipt_saved_total_verified_before_lookup": bool(receipt_total_verified),
        "invoice_line_returned": invoice_line,
        "saved_total_returned": saved_total_line,
        "legacy_upi_row_returned": legacy_row,
        "legacy_payment_id_rendered": legacy_payment_id,
        "current_accessible_upi_group_returned": candidate_payment_group,
        "empty_register_copy_visible": empty_register,
        "empty_register_copy_expected": not BASELINE,
        "transaction_returned_for_expected_invoice": (
            invoice_evidence["lookup_matches_expected_invoice"]
            and invoice_evidence["saved_total_visible_for_filtered_invoice"]
            and (legacy_row or candidate_payment_group)
        ),
    }
    PAYMENT_REGISTER_DIAGNOSTICS.append(evidence)
    diagnostic_path = OUTPUT / "phase23-payment-register-diagnostic.json"
    diagnostic_path.write_text(
        json.dumps({"snapshots": PAYMENT_REGISTER_DIAGNOSTICS}, indent=2) + "\n",
        encoding="utf-8",
    )
    print("PHASE23_PAYMENT_REGISTER_DIAGNOSTIC " + json.dumps({
        key: evidence[key] for key in (
            "stage", "baseline_mode", "current_work_area", "work_area_visible",
            "expected_invoice_id", "lookup_value_matches_expected",
            "invoice_line_returned", "saved_total_returned", "legacy_upi_row_returned",
            "legacy_payment_id_rendered", "empty_register_copy_visible",
            "empty_register_copy_expected", "transaction_returned_for_expected_invoice",
        )
    }, sort_keys=True))
    return evidence


def visible_product_labels():
    """The product copy on screen, without any input value.

    Edit controls are skipped entirely, so a password can never be read out
    of the form, and long digit runs are masked so a phone number cannot
    reach a log. What remains is the copy a cashier sees, which is exactly
    what a stale expectation needs to be compared against.
    """
    labels = []
    for control in ui_descendants():
        try:
            kind = control.element_info.control_type
            if kind not in ("Button", "Header", "Text"):
                continue
            text = control.window_text()
        except Exception:
            continue
        if not text or len(text) > 160:
            continue
        text = re.sub(r"\d{6,}", "[digits]", text)
        if text.strip():
            labels.append(text.strip())
    return sorted(set(labels))


def message_text(substr):
    """Full text of the first UIA control containing substr (may span lines)."""
    for text in ui_texts():
        if substr in text:
            return text
    return None


def list_sorniobackups():
    """Top-level *.sorniobackup files in likely save locations (diagnostics only)."""
    home = os.path.expanduser("~")
    roots = {
        os.environ.get("TEMP", ""),
        os.path.join(home, "Documents"),
        os.path.join(home, "Downloads"),
        os.getcwd(),
        str(EXE.parent),
    }
    found = []
    for root in roots:
        if root and os.path.isdir(root):
            try:
                for p in Path(root).glob("*.sorniobackup"):
                    found.append(f"{p} ({p.stat().st_size} bytes)")
            except OSError:
                pass
    return found


def assert_locked():
    window.set_focus()
    window.child_window(title="Local password", control_type="Edit").wait("visible enabled", timeout=60)
    wait_until(15, 0.2, workspace_locked)


def assert_balances(cash, credit, stock):
    """Assert the ledger figures the till is displaying RIGHT NOW, once settled.

    While a read is in flight the till keeps the previous figures on screen with
    "Balances need refresh." underneath, so reading without this gate could
    attribute the old number to the new operation. The gate relaxes nothing: the
    expected figures are still required exactly.

    A pending confirmation is deliberately NOT acknowledged here. It is the
    operation's own receipt, and the caller may still need it — reading its id,
    capturing it, or acknowledging it on purpose. An earlier version of this
    helper acknowledged it to force a fresh read, and silently consumed the
    receipt the very next line was about to verify.
    """
    global CURRENT_AREA
    original_area = CURRENT_AREA
    try:
        # UIA does not reliably expose hidden WebView panels. Read each figure
        # in the work area that actually renders it, then leave the caller on
        # its original panel so the next installed-app action stays valid.
        activate_work_area("counter")
        wait_until(30, 0.5, lambda: not message_visible("Balances need refresh."))
        wait_until(30, 0.5, lambda: message_visible(f"Cash recorded: ₹{cash}"))
        wait_until(30, 0.5, lambda: message_visible(f"Credit receivable: ₹{credit}"))
        activate_work_area("stock")
        wait_until(30, 0.5, lambda: message_visible(f"{stock} pcs"))
    finally:
        if CURRENT_AREA != original_area:
            activate_work_area(original_area)


def open_register_row(prefix, label, identifier):
    """Open the directory row for one saved record, in either build's scheme.

    The two directory panels announce their rows by different fields, and the
    field changed between the immutable 0.3.0 baseline and this candidate:

        0.3.0   Open supplier {id}      Open customer {id}
        0.4.0   Open supplier {name}    Open customer {name}

    Both titles are tried, so one harness can drive either build. The accessible
    name is an exact match — a substring match would accept a neighbouring
    "Native credit customer 2" — and the row's automation id is NOT usable for
    identity: React assigns its own, so requiring the saved id inside it (as an
    earlier version of this helper did) rejected rows that were plainly on
    screen.

    Because the 0.4.0 name carries no id, opening by name is then verified
    against the opened record: the customer panel renders `Account reference
    {id}` for the selected account, so the id must appear there. A same-named
    customer can therefore never stand in for the one the harness saved. For
    suppliers the id is rendered nowhere; the callers verify that record by its
    statement figures, which are unique to it.
    """
    tried = []
    for title in (f"{prefix} {label}", f"{prefix} {identifier}"):
        row = window.child_window(title=title, control_type="Button", visible_only=False)
        if not row.exists(timeout=1.0):
            tried.append(f"{title!r} (no row)")
            continue
        try:
            native_activation.invoke_button(row.wrapper_object())
        except native_activation.InvocationUnavailable:
            focus_control(title, "Button")
            send_keys("{SPACE}", pause=0.1)
        if title.endswith(label):
            # Opened by name: prove the open record is the saved one.
            wait_until(20, 0.25, lambda: identifier in "".join(ui_texts()) or
                       not any("Account reference" in text for text in ui_texts()))
        return
    raise AssertionError(
        f"The register did not offer a row for {label!r} ({identifier}). "
        "Titles tried: " + "; ".join(tried)
    )


# Where the installed stage runner records how far purchasing got, so the
# persisted-store audit can tell "stopped early" from "lost data".
PURCHASING_STAGE = OUTPUT / "purchasing-stage.json"


def mark_purchasing_stage(stage):
    """Record the installed purchasing step the UI has reached."""
    record = {
        "stage": stage,
        "recordedAtUtc": datetime.now(timezone.utc).isoformat(),
        "sourceCommit": os.environ.get("SORNIO_ACCEPTANCE_SOURCE_SHA") or os.environ.get("GITHUB_SHA"),
        "runId": os.environ.get("GITHUB_RUN_ID"),
    }
    try:
        PURCHASING_STAGE.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    except OSError as error:
        print(f"::warning::could not record purchasing stage {stage!r}: {error}")


def assert_closing_balance(paise):
    """Assert the supplier statement's own closing-balance figure."""
    wait_until(30, 0.5, lambda: message_visible(f"Supplier statement · closing balance {money(paise)}"))


def money(paise):
    """The app's `money()`: paise rendered as rupees with Indian grouping."""
    sign = "-" if paise < 0 else ""
    whole, fraction = divmod(abs(paise), 100)
    digits = str(whole)
    if len(digits) > 3:
        head, tail = digits[:-3], digits[-3:]
        head = f"{int(head):,}"
        digits = f"{head},{tail}"
    return f"{sign}₹{digits}.{fraction:02d}"


def assert_no_receipt():
    wait_until(15, 0.2, lambda: not window.child_window(
        title="Saved invoice ID", control_type="Edit", visible_only=False
    ).exists(timeout=0.1))


def assert_review_blocked(reason):
    """The checkout gate must refuse this operation before any receipt exists.

    `reason` is the validation copy the app renders. It is matched as a
    substring of the visible UI text, so a longer sentence still matches.
    """
    review = window.child_window(title="Review sale", control_type="Button", visible_only=False)
    wait_until(15, 0.2, lambda: not review.wrapper_object().is_enabled())
    try:
        wait_until(15, 0.2, lambda: message_visible(reason))
    except Exception as timeout_error:
        # A timeout here means the app showed a different sentence than the
        # one this check expects. Name the copy that was actually on screen,
        # so the failure says "the wording moved" instead of "timed out".
        visible = " | ".join(visible_product_labels()[:40])
        raise AssertionError(
            f"The checkout gate did not show {reason!r}. Visible copy: {visible}"
        ) from timeout_error
    assert_no_receipt()
    assert not window.child_window(
        title="Confirm sale", control_type="Button", visible_only=False
    ).exists(timeout=0.1), "Invalid checkout reached confirmation"


def wait_enabled(title, control_type="Button", timeout=30):
    """Wait until a control is present and enabled, and return it.

    The checkout enables "Review sale" only once the native store has read
    the selected credit customer back, and that read is asynchronous. Tabbing
    until a control takes focus (what activate() does) would race it, so wait
    for the enabled state first and only then press the control.
    """
    control = window.child_window(title=title, control_type=control_type, visible_only=False)
    wait_until(timeout, 0.2, lambda: control.exists(timeout=0.1) and control.wrapper_object().is_enabled())
    return control.wrapper_object()


def export_action_enabled():
    """Whether the backup export action is currently enabled (no value is read).

    The action enables only once all three backup credentials are present, so a
    disabled action after filling means a credential keystroke did not register.
    """
    target = window.child_window(title="Export encrypted backup…", control_type="Button", visible_only=False)
    try:
        return target.exists(timeout=0.1) and target.wrapper_object().is_enabled()
    except Exception:
        return False


def saved_invoice_id():
    value = focus_control("Saved invoice ID", "Edit").get_value()
    assert str(UUID(value)) == value, "Saved invoice did not return its stable UUID"
    return value


def assert_saved_total(value):
    # WebView exposes the label and interpolated amount as separate UIA nodes.
    # Scope to this receipt so matching a ledger or line amount cannot pass.
    receipt = window.child_window(
        title="Sale saved on this PC", control_type="Group", visible_only=False
    )
    wait_until(30, 0.5, lambda: f"Saved total: ₹{value}" in "".join(
        control.window_text() for control in receipt.descendants(control_type="Text")
    ))


# Assamese copy read back from the installed binary (never fabricated approval).
AS_SAVED_NOTICE = "ভাষা এই কম্পিউটাৰত সংৰক্ষিত হ'ল।"
AS_BUSINESS_NAME = "ব্যৱসায়ৰ নাম"
AS_RECEIPT_HEADING = "বিক্ৰী এই কম্পিউটাৰত সংৰক্ষিত হ'ল"
AS_SAVED_TOTAL = "সংৰক্ষিত মুঠ:"
AS_LANGUAGE_LABEL = "ভাষা"
AS_ACCOUNT_NAME = "একাউণ্টৰ নাম"
AS_LOCAL_PASSWORD = "স্থানীয় পাছৱৰ্ড"
AS_UNLOCK = "কৰ্মস্থান আনলক কৰক"


def focus_ui_language_picker():
    """Focus the UI language picker by its unique AutomationId (ui-language).

    The Finance panel's report-language select is ALSO named "Language" (a
    hardcoded label) and is always mounted for owners, so a title lookup for
    "Language" is ambiguous (two ComboBoxes). The ui-language id is unique to the
    picker; Chromium/WebView2 exposes the DOM id as the UIA AutomationId. This
    mirrors native_focus's SetFocus + bounded-Tab fallback, keyed on the id.
    """
    def resolve():
        return window.child_window(auto_id="ui-language", control_type="ComboBox",
                                   visible_only=False).wrapper_object()

    window.child_window(auto_id="ui-language", control_type="ComboBox",
                        visible_only=False).wait("exists", timeout=45)
    window.set_focus()
    try:
        resolve().iface_scroll_item.ScrollIntoView()
    except Exception:
        pass
    for _ in range(3):
        try:
            control = resolve()
            if control.is_visible() and control.is_enabled():
                control.set_focus()
                control = resolve()
                if control.is_visible() and control.is_enabled() and control.has_keyboard_focus():
                    return control
        except Exception:
            pass
    for _ in range(600):
        try:
            control = resolve()
            if control.is_visible() and control.is_enabled() and control.has_keyboard_focus():
                return control
        except Exception:
            pass
        send_keys("{TAB}", pause=0.05)
    raise AssertionError("Keyboard focus did not reach the UI language picker (ui-language)")


def select_ui_language(position, expected_texts):
    """Drive the real LanguagePicker and PROVE the UI language changed.

    A single {HOME}/{END} + {ENTER} is delivered inconsistently by the hosted
    runner: one run switched back to English, the next left the UI Assamese (the
    balance still read ₹৫৩.১৩), so the wait for English copy timed out 30s later
    naming a label rather than the cause. Re-focus and retry with the packet
    variant and positional arrows, and after each attempt wait for copy that
    only renders in the target language.
    """
    arrow = "{END}" if position == "last" else "{HOME}"
    step = "{DOWN}" if position == "last" else "{UP}"
    attempts = (
        (arrow + "{ENTER}", True),
        (arrow + "{ENTER}", False),
        (step * 3 + "{ENTER}", False),
    )
    for sequence, vk_packet in attempts:
        focus_ui_language_picker()
        send_keys(sequence, pause=0.2, vk_packet=vk_packet)
        if all(poll(12, 0.5, lambda text=text: message_visible(text)) for text in expected_texts):
            return
    raise AssertionError(
        f"UI language did not become {position!r}: missing copy {expected_texts!r}. "
        f"Visible copy: {' | '.join(visible_product_labels()[:60])[:1500]}"
    )


def select_assamese():
    """Drive the real LanguagePicker to Assamese (the last bundled option)."""
    activate_work_area("settings")
    select_ui_language("last", (AS_SAVED_NOTICE, AS_BUSINESS_NAME))


def select_english():
    """Restore English so the surrounding acceptance runs against English copy."""
    activate_work_area("settings")
    select_ui_language("first", ("Business name",))


def launch_assamese():
    """Restart into the persisted Assamese UI and unlock through the LOCALIZED
    gate. The sidecar language is read back through workspace_access_status
    before unlock, so the gate itself must already render Assamese — that is the
    restart-persistence proof, and the English launch() helpers cannot be used
    here because their gate labels are English. Mirrors launch()'s unlock and
    one dropped-submit recovery with the Assamese labels; the wrong-password
    refusal state machine is exercised by the English flow and not repeated.
    workspace_unlocked() still applies: the checkout search label is stable
    English copy even under the Assamese UI.
    """
    global app, window
    app = Application(backend="uia").start(str(EXE), timeout=60)
    window = Desktop(backend="uia").window(title_re="Sornio.*Local workspace review")
    window.wait("visible", timeout=60)
    window.set_focus()
    window.child_window(title=AS_LOCAL_PASSWORD, control_type="Edit").wait("visible enabled", timeout=60)
    assert not window.child_window(title="Local password", control_type="Edit",
                                   visible_only=False).exists(timeout=0.1), \
        "Access gate did not persist Assamese across restart"
    window.capture_as_image().save(OUTPUT / "windows-assamese-gate.png")
    fill(AS_ACCOUNT_NAME, "owner")
    fill(AS_LOCAL_PASSWORD, PASSWORD)
    activate(AS_UNLOCK)
    if not poll(20, 0.25, workspace_unlocked):
        # Recover one dropped submit exactly like the English launch(): the
        # genuine implicit-submission gesture is Enter in the password field.
        if window.child_window(title=AS_LOCAL_PASSWORD, control_type="Edit",
                               visible_only=False).exists(timeout=2):
            focus_control(AS_LOCAL_PASSWORD, "Edit")
            send_keys("{ENTER}", pause=0.1)
        poll(40, 0.25, workspace_unlocked)
    if not workspace_unlocked():
        raise AssertionError("The installed application did not open its localized workspace")
    return None


def verify_assamese_receipt():
    """Installed-desktop Assamese: language selection, native restart persistence
    and receipt rendering with Bengali digits. Runs while a saved receipt is on
    screen and leaves the workspace exactly as it found it (receipt shown,
    English), so the following 'Start next sale' step is unaffected.

    Key parity is insufficient: this reads the Assamese copy back through
    accessibility from the installed binary and forces a restart to prove the
    choice was persisted natively (the sidecar read back through
    workspace_access_status). The receipt renders Assamese only after the remount,
    because SavedInvoice seeds its language from the active UI language on mount.
    The bundled Bengali font's glyph coverage is verified by verify-desktop-i18n.mjs.
    """
    select_assamese()
    window.capture_as_image().save(OUTPUT / "windows-assamese-selected.png")
    stop()
    # Persistence: the gate itself must already be Assamese before unlock (the
    # native sidecar is read back through workspace_access_status on launch).
    launch_assamese()
    activate_work_area("counter")
    # The business-name label belongs to Settings; the localized receipt is the
    # visible Counter evidence after this restart.
    wait_until(30, 0.5, lambda: message_visible(AS_RECEIPT_HEADING))
    # WebView exposes the label and the interpolated amount as separate UIA nodes
    # (see assert_saved_total), and Bengali digits with a Latin decimal point can
    # split into further text runs. Join this receipt's Text nodes so the amount
    # is reassembled, then require Bengali digits and forbid the Latin total.
    # Scoping to the receipt Group keeps a ledger or line amount from passing.
    receipt = window.child_window(title=AS_RECEIPT_HEADING, control_type="Group",
                                  visible_only=False)

    def assamese_total_rendered():
        joined = "".join(control.window_text()
                         for control in receipt.descendants(control_type="Text"))
        return AS_SAVED_TOTAL in joined and "৩১.৮৮" in joined and "₹31.88" not in joined

    if not poll(30, 0.5, assamese_total_rendered):
        # Surface the receipt's actual digit form so a stale expectation is
        # distinguishable from a scoping/read failure (no input values are read).
        bengali = message_visible("৩১.৮৮")
        latin = message_visible("₹31.88")
        try:
            nodes = [c.window_text() for c in receipt.descendants(control_type="Text")]
            joined = "".join(nodes)
            idx = joined.find(AS_SAVED_TOTAL)
            snippet = joined[idx:idx + 80] if idx >= 0 else "(no total label) " + joined[:160]
            print("::error::Assamese receipt diag: text_nodes=%d bengali_visible=%s latin_visible=%s snippet=%r"
                  % (len(nodes), bengali, latin, snippet))
        except Exception as diag_error:
            print("::error::Assamese receipt Group unreadable: %s bengali_visible=%s latin_visible=%s"
                  % (type(diag_error).__name__, bengali, latin))
        raise AssertionError("Assamese receipt total must use Bengali digits (₹৩১.৮৮), not Latin")
    window.capture_as_image().save(OUTPUT / "windows-assamese-restarted.png")
    select_english()
    activate_work_area("counter")
    print("Installed-desktop Assamese passed: language selection, native restart persistence, "
          "and a saved receipt rendered in Assamese with Bengali digits.")


def verify_assamese_quantity():
    """Installed-desktop Assamese: an editable quantity stays Latin ASCII (parser
    safe) while the UI is Assamese. Runs with the checkout enabled and an empty
    cart; the forced restart both proves persistence again and discards the
    uncommitted cart, leaving the workspace empty and English for the backup
    stage that follows. Display localization must never reach the quantity parser.
    """
    select_assamese()
    activate_work_area("counter")
    # The search and quantity labels are stable English copy; only the surrounding
    # chrome and the receipt localize, so these locators work under Assamese.
    fill("Search items for sale", "NATIVE-RICE")
    send_keys("{ENTER}", pause=0.2)
    def quantity_value():
        # Re-resolve a fresh UIA handle: a wrapper captured before ScrollIntoView
        # or a trailing keystroke still dispatching can read back stale text.
        try:
            control = window.child_window(
                title="Quantity for Sample native rice (pcs)", control_type="Edit",
                visible_only=False,
            ).wrapper_object()
            return control.get_value()
        except Exception:
            return None

    # fill() retries only once without polling; under the full-script Assamese
    # font/digit relayout WebView2 can lag a trailing keystroke behind get_value().
    for _ in range(3):
        fill("Quantity for Sample native rice (pcs)", "1.250")
        if poll(5, 0.25, lambda: quantity_value() == "1.250"):
            break
    observed = quantity_value()
    assert observed == "1.250", (
        f"Editable quantity must stay Latin ASCII under Assamese UI (observed {observed!r})"
    )
    window.capture_as_image().save(OUTPUT / "windows-assamese-quantity.png")
    stop()
    launch_assamese()
    activate_work_area("settings")
    wait_until(30, 0.5, lambda: message_visible(AS_BUSINESS_NAME))
    select_english()
    print("Installed-desktop Assamese passed: an editable quantity accepted Latin input (1.250) "
          "under the Assamese UI and the choice persisted across a second restart.")


def device_data_dir():
    return Path(os.environ["LOCALAPPDATA"]) / "com.sornio.localreview"


def business_file_digests():
    digests = {}
    for name in ("workspace.db", "workspace.db-wal"):
        path = device_data_dir() / name
        if path.exists():
            digests[name] = (path.stat().st_size, hashlib.sha256(path.read_bytes()).hexdigest())
    assert "workspace.db" in digests, "workspace.db missing from device data dir"
    return digests


def select_appearance(mode):
    """Drive the real AppearancePicker radio input by AutomationId + SPACE and
    verify the native sidecar landed on disk (never just a transient notice)."""
    sidecar = device_data_dir() / "ui-appearance.txt"
    target = window.child_window(
        auto_id=f"appearance-{mode}", control_type="RadioButton", visible_only=False,
    )
    target.wait("exists", timeout=45)

    def saved():
        try:
            return sidecar.read_bytes() == mode.encode("ascii")
        except OSError:
            return False

    for _ in range(3):
        if saved():
            break
        control = target.wrapper_object()
        try:
            control.iface_scroll_item.ScrollIntoView()
            control = target.wrapper_object()
        except Exception:
            pass
        try:
            control.set_focus()
            if control.has_keyboard_focus():
                send_keys("{SPACE}", pause=0.15)
            else:
                control.click_input()
        except Exception:
            control.click_input()
        if poll(10, 0.25, saved):
            break
    assert poll(5, 0.25, saved), f"Appearance {mode!r} was not written to ui-appearance.txt"
    wait_until(15, 0.25, lambda: message_visible("Appearance saved on this PC."))
    require_selected_radio(mode)


def assert_capture_tone(image_path, expected):
    from PIL import Image
    with Image.open(image_path) as image:
        rgb = image.convert("RGB")
        box = native_appearance.rail_sample_box(*rgb.size)
        luma = native_appearance.median_luminance(rgb.crop(box).getdata())
        actual = native_appearance.classify_luminance(luma)
    assert actual == expected, (
        f"{image_path.name}: expected {expected} appearance after restart, "
        f"got {actual} (median luma {luma})"
    )


def capture_tone_matches(image_path, expected):
    window.capture_as_image().save(image_path)
    try:
        assert_capture_tone(image_path, expected)
        return True
    except AssertionError:
        return False


def radio_control(mode):
    """Resolve an AppearancePicker radio and realize it on screen first:
    WebView2 sits Settings far below Checkout, and offscreen UIA nodes do not
    reliably populate TogglePattern/SelectionItem state until scrolled in."""
    target = window.child_window(
        auto_id=f"appearance-{mode}", control_type="RadioButton", visible_only=False,
    )
    control = target.wrapper_object()
    try:
        control.iface_scroll_item.ScrollIntoView()
        control = target.wrapper_object()
    except Exception:
        pass
    return control


def appearance_radio_details():
    details = {}
    for mode in ("system", "light", "dark"):
        try:
            details[mode] = native_activation.radio_selection_details(radio_control(mode))
        except Exception as error:
            details[mode] = f"{type(error).__name__}: {error}"
    return details


def selected_radio(mode):
    try:
        return native_activation.radio_is_selected(radio_control(mode))
    except Exception:
        return False


def require_selected_radio(mode):
    if not poll(15, 0.25, lambda: selected_radio(mode)):
        raise AssertionError(
            f"Appearance radio {mode!r} did not report checked in UIA; "
            f"all radio probes={appearance_radio_details()}"
        )


def verify_appearance_restart_and_recovery():
    """Installed Windows appearance acceptance: Dark and Light survive process
    restart and paint before unlock; saving preferences leaves workspace.db and
    workspace.db-wal byte-identical; a corrupted sidecar recovers to System on
    launch with original credentials and financial balances intact; a valid
    save recovers from corruption. Leaves the workspace empty, English, System.
    """
    global NEXT_GATE_TONE
    sidecar = device_data_dir() / "ui-appearance.txt"

    # login()/refuse_wrong_password() legitimately append auth audit rows on each
    # launch, so re-baseline after unlock: between unlock and stop(), only an
    # appearance save happens, and it must leave both DB and WAL byte-identical.
    before = business_file_digests()
    select_appearance("dark")
    assert business_file_digests() == before, "Saving Dark appearance modified the encrypted database/WAL"
    window.capture_as_image().save(OUTPUT / "windows-appearance-dark.png")
    assert_capture_tone(OUTPUT / "windows-appearance-dark.png", "dark")

    stop()
    assert business_file_digests() == before, "Termination after Dark save altered database/WAL"
    NEXT_GATE_TONE = "dark"
    launch()
    activate_work_area("settings")
    restart_dark = OUTPUT / "windows-appearance-restart-dark.png"
    window.capture_as_image().save(restart_dark)
    assert_capture_tone(restart_dark, "dark")
    assert_balances("53.13", "31.88", "2")

    after_unlock = business_file_digests()
    select_appearance("light")
    assert business_file_digests() == after_unlock, "Saving Light appearance modified the encrypted database/WAL"
    window.capture_as_image().save(OUTPUT / "windows-appearance-light.png")
    assert_capture_tone(OUTPUT / "windows-appearance-light.png", "light")
    stop()
    assert business_file_digests() == after_unlock, "Termination after Light save altered database/WAL"
    NEXT_GATE_TONE = "light"
    launch()
    activate_work_area("settings")
    restart_light = OUTPUT / "windows-appearance-restart-light.png"
    window.capture_as_image().save(restart_light)
    assert_capture_tone(restart_light, "light")
    assert_balances("53.13", "31.88", "2")

    # Corrupted sidecar while stopped: invalid UTF-8 + unknown code. The gate
    # must fall back to System (never crash or lock the operator out), and a
    # subsequent valid save must replace the corrupted file cleanly.
    after_unlock = business_file_digests()
    stop()
    sidecar.write_bytes(b"\xff\xfe\x00midnight\n" * 16)
    launch()
    activate_work_area("settings")
    assert_balances("53.13", "31.88", "2")
    after_unlock = business_file_digests()
    # Corrupt read falls back to System in-session without rewriting the file.
    require_selected_radio("system")
    assert sidecar.read_bytes() == b"\xff\xfe\x00midnight\n" * 16, "Corrupt sidecar was rewritten on read"
    # Space/click on an already-checked radio fires no React onChange, so save
    # Dark first (proving a valid write replaces the corrupt bytes), then System
    # so the backup stage that follows starts from a clean System preference.
    select_appearance("dark")
    window.capture_as_image().save(OUTPUT / "windows-appearance-recovered-dark.png")
    assert_capture_tone(OUTPUT / "windows-appearance-recovered-dark.png", "dark")
    select_appearance("system")
    assert sidecar.read_bytes() == b"system"
    assert business_file_digests() == after_unlock, "Appearance recovery modified the encrypted database/WAL"
    print("Installed-desktop appearance passed: Dark/Light painted at the pre-unlock gate and after restart, "
          "corrupted sidecar recovered safely, workspace.db and WAL byte-identical throughout.")


def enter_password(setup=False, account="owner"):
    if setup:
        fill("Business name for setup", "Sample local store")
        fill("Owner name", "Review owner")
    fill("Account name", account)
    fill("Local password", PASSWORD)
    if setup:
        fill("Confirm password", PASSWORD)
    activate("Set up local access" if setup else "Unlock workspace")


# --- Wrong-password refusal adapters (non-sensitive) -------------------------
# The access submit button renames itself to "Opening…" while a submission is in
# flight, so track it under both names. Only product copy and the (non-secret)
# account name are read; no password value is ever read or recorded.
ACCESS_ERROR_COPY = (
    native_auth.REFUSAL,
    "Too many attempts. Wait 60 seconds before trying again.",
    "Local access could not be opened. Try again.",
    "Local access could not be opened. Keep the original database and device profile.",
    "The passwords do not match.",
)


def account_name_value():
    control = window.child_window(title="Account name", control_type="Edit",
                                  visible_only=False).wrapper_object()
    return control.get_value()


def unlock_button_state():
    for title in (native_auth.IDLE_BUTTON, "Opening…"):
        target = window.child_window(title=title, control_type="Button", visible_only=False)
        if target.exists(timeout=0.1):
            control = target.wrapper_object()
            try:
                enabled = control.is_enabled()
            except Exception:
                enabled = False
            return {"exists": True, "enabled": enabled, "text": title}
    return {"exists": False, "enabled": False, "text": ""}


def access_alert_text():
    texts = ui_texts()
    for copy in ACCESS_ERROR_COPY:
        if any(copy in text for text in texts):
            return copy
    return None


def workspace_unlocked():
    # R26+ unlocks on Overview, where none of the legacy editor/search/receipt
    # controls is visible. Prove the actual landing panel first; retain the
    # control fallback for the immutable 0.3.0 upgrade baseline.
    if window.child_window(auto_id="area-overview", visible_only=True).exists(timeout=0.1):
        return True
    for title in ("Business name", "Search items for sale", "Saved invoice ID"):
        if window.child_window(title=title, control_type="Edit", visible_only=False).exists(timeout=0.1):
            return True
    return False


def submit_unlock_via_password():
    # The genuine implicit-submission gesture: Enter in the password field. Used
    # only when the button press demonstrably did not start a submission. If the
    # workspace already opened (or is still decrypting), the field is gone and
    # there is nothing to submit — focusing a missing field would time out.
    if workspace_unlocked():
        return
    if not window.child_window(title="Local password", control_type="Edit",
                               visible_only=False).exists(timeout=2):
        return
    focus_control("Local password", "Edit")
    send_keys("{ENTER}", pause=0.1)


def poll(timeout, interval, predicate):
    try:
        wait_until(timeout, interval, predicate)
        return True
    except Exception:
        return False


def refuse_wrong_password():
    native_auth.expect_wrong_password_refusal(
        account="owner",
        wrong_password="WrongReviewPassword",
        read_account=account_name_value,
        fill_password=lambda text: fill("Local password", text),
        button_state=unlock_button_state,
        activate_button=lambda: activate("Unlock workspace"),
        submit_via_password=submit_unlock_via_password,
        refusal_visible=lambda: message_visible(native_auth.REFUSAL),
        alert_text=access_alert_text,
        unlocked=workspace_unlocked,
        poll=poll,
        record=lambda diagnostic: (OUTPUT / "native-auth-diagnostic.json").write_text(
            json.dumps(diagnostic, indent=2, default=str) + "\n", encoding="utf-8"),
    )


# Optional one-shot pre-unlock gate tone consumed by the next launch() call.
# Keeps launch(setup=False)'s signature stable for acceptance-contract checks.
NEXT_GATE_TONE = None


def launch(setup=False):
    global app, window, NEXT_GATE_TONE, CURRENT_AREA
    gate_tone, NEXT_GATE_TONE = NEXT_GATE_TONE, None
    app = Application(backend="uia").start(str(EXE), timeout=60)
    # WebView accessibility nodes have different PIDs from their native window.
    window = Desktop(backend="uia").window(title_re="Sornio.*Local workspace review")
    window.wait("visible", timeout=60)
    assert_locked()
    if gate_tone is not None:
        # applyAppearance runs before setAccess renders the gate, but WebView2
        # may composite one initial frame behind the DOM: poll a real capture
        # BEFORE any password is entered so pre-unlock paint is truly proven.
        gate_png = OUTPUT / f"windows-gate-{gate_tone}.png"
        if not poll(15, 0.5, lambda: capture_tone_matches(gate_png, gate_tone)):
            assert_capture_tone(gate_png, gate_tone)
    window.capture_as_image().save(OUTPUT / ("windows-first-setup.png" if setup else "windows-unlock.png"))
    if not setup:
        # Deterministic, self-diagnosing wrong-password refusal. A dropped submit
        # keypress on the first post-restart interaction is recovered with one
        # verified Enter-in-password gesture; every other outcome is named and
        # recorded rather than hidden behind a single opaque timeout.
        refuse_wrong_password()
        assert_locked()
    enter_password(setup=setup)
    # Verify the workspace actually opened. The submit is a genuine UIA Invoke,
    # but if the gate is still locked after it, recover one dropped submit with
    # the implicit Enter-in-password gesture before the final focus assertion.
    if not setup and not poll(20, 0.25, workspace_unlocked):
        # Recover a dropped submit only while the gate is still locked. A
        # workspace that already opened — or is still decrypting a large
        # SQLCipher database after the purchasing/retail lifecycle — has no
        # "Local password" field; blindly focusing it timed out the installed
        # offline fixture (round 10). Guard on the field's presence and give the
        # unlock a longer window before the final workspace assertion.
        if window.child_window(title="Local password", control_type="Edit",
                               visible_only=False).exists(timeout=2):
            submit_unlock_via_password()
    if not poll(40, 0.25, workspace_unlocked):
        raise AssertionError("The installed application did not open its local workspace after unlock")
    # R26+ deliberately opens on Overview. The declared 0.3.0 upgrade seed
    # predates that panel and opens on Counter instead. Prove the actual
    # landing state for each build, and reset the tracked area on every launch
    # so later balance checks restore the panel the user is really viewing.
    landing_area = "counter" if BASELINE else "overview"
    wait_until(20, 0.25, lambda: window.child_window(
        auto_id=f"area-{landing_area}", visible_only=True,
    ).exists(timeout=0.2))
    CURRENT_AREA = landing_area
    landing_name = "baseline-counter" if BASELINE else "overview"
    window.capture_as_image().save(
        OUTPUT / (f"windows-{landing_name}-setup.png" if setup else f"windows-{landing_name}.png")
    )
    return None


def attach_backup_controls():
    """Open the backup panel, whose toggle label depends on its current state.

    After a restart the panel is closed and reads "Open backup controls"; after
    an export in the same process it is open and reads "Close backup controls".
    Pressing only the first form made a same-process re-export impossible to
    write, which is why the export -> export -> restart -> export sequence had
    never been exercised.
    """
    for label in ("Open backup controls", "Close backup controls"):
        control = window.child_window(title=label, control_type="Button", visible_only=False)
        if control.exists(timeout=0.1):
            if label == "Open backup controls":
                activate(label)
            return
    raise AssertionError("The backup panel toggle was not found on the installed application")


def stop():
    global app, window
    if app is not None:
        subprocess.run(["taskkill", "/pid", str(app.process), "/T", "/F"], check=False, capture_output=True)
        app = None
        window = None
        time.sleep(1)


def run_phase23_retail_diagnostic():
    """Focused baseline split-payment registration/match/restart diagnostic."""
    if not BASELINE:
        raise AssertionError("The targeted Phase 23 diagnostic must use immutable 0.3.0")
    activate_work_area("counter")
    fill("Search items for sale", "NATIVE-RICE")
    activate("Add Sample native rice to sale")
    fill("Quantity for Sample native rice (pcs)", "0.250")
    fill("Tax (%)", "0")
    select_tender("UPI / card / split", "Split cash amount (₹)")
    fill("Split cash amount (₹)", "5.00")
    fill("Split UPI amount (₹)", "5.63")
    wait_enabled("Review sale")
    activate("Review sale")
    activate("Confirm sale")
    invoice_id = saved_invoice_id()
    assert str(UUID(invoice_id)) == invoice_id
    assert_saved_total("10.63")
    activate("Start next sale")
    activate_work_area("operations")
    fill("Invoice ID for payment records", invoice_id)
    record_payment_register_diagnostic(
        "diagnostic-lookup-entered-before-refresh", invoice_id, "10.63",
        receipt_total_verified=True,
    )
    refresh_payment_register()
    retail_day = cashier_business_date()

    def find_pending():
        return legacy_payment_register_record(
            invoice_id, 1063, None, "Pending — unverified",
            require_manual_match_action=True,
        )

    pending_state = {"record": None, "diagnostic": {}}
    def pending_ready():
        pending_state["record"], pending_state["diagnostic"] = find_pending()
        return pending_state["record"] is not None
    if not poll(45, 0.5, pending_ready):
        (OUTPUT / "windows-phase23-payment-register-diagnostic.png").parent.mkdir(
            parents=True, exist_ok=True,
        )
        window.capture_as_image().save(OUTPUT / "windows-phase23-payment-register-diagnostic.png")
        record_payment_register_diagnostic(
            "diagnostic-pending-row-timeout", invoice_id, "10.63",
            receipt_total_verified=True,
        )
        raise AssertionError("The fragmented native UIA tree did not prove the exact pending UPI allocation: "
                             + json.dumps(pending_state["diagnostic"], sort_keys=True))
    payment_id = pending_state["record"]["payment_id"]
    print("PHASE23_LEGACY_UIA_ROW " + json.dumps({
        "stage": "pending",
        "invoiceFilter": invoice_id,
        "row": pending_state["record"],
    }, sort_keys=True))
    window.capture_as_image().save(OUTPUT / "windows-phase23-retail-pending.png")
    stop()
    audit_phase23_retail_store("pending", invoice_id, payment_id, retail_day)
    try:
        launch()
    except Exception as error:
        try:
            copy = visible_product_labels()[:24] if window is not None else []
        except Exception:
            copy = []
        print("PHASE23_RESTART_AFTER_PENDING_AUDIT " + json.dumps({
            "errorType": type(error).__name__,
            "message": str(error)[:1200],
            "visibleCopy": copy,
        }, sort_keys=True))
        raise
    activate_work_area("operations")
    fill("Invoice ID for payment records", invoice_id)
    refresh_payment_register()
    same_pending, same_pending_diagnostic = find_pending()
    if not same_pending or same_pending["payment_id"] != payment_id:
        raise AssertionError("The same exact pending UPI allocation did not survive restart: "
                             + json.dumps(same_pending_diagnostic, sort_keys=True))

    fill("Bank or terminal reference (never card number)", "WINUPI123456")
    fill("Bank statement amount (₹)", "5.63")
    fill("Manual statement check note", "Manually compared synthetic bank statement")
    action_name = f"Review manual match {payment_id}"
    action_buttons = [button for button in ui_descendants(control_type="Button")
                      if _control_text(button) == action_name]
    if len(action_buttons) != 1:
        raise AssertionError(f"Expected exactly one action for native payment {payment_id}; found {len(action_buttons)}")
    native_activation.invoke_button(action_buttons[0])
    activate("Confirm retail operation")
    match_id = focus_control("Saved retail operation ID", "Edit").get_value()
    assert str(UUID(match_id)) == match_id
    stop()
    audit_phase23_retail_store("reconciled", invoice_id, payment_id, retail_day, match_id)
    try:
        launch()
    except Exception as error:
        try:
            copy = visible_product_labels()[:24] if window is not None else []
        except Exception:
            copy = []
        print("PHASE23_RESTART_AFTER_RECONCILED_AUDIT " + json.dumps({
            "errorType": type(error).__name__,
            "message": str(error)[:1200],
            "visibleCopy": copy,
        }, sort_keys=True))
        raise
    saved_match_id = focus_control("Saved retail operation ID", "Edit").get_value()
    if saved_match_id != match_id:
        raise AssertionError("Manual-match operation identity changed after restart")
    activate("Start next retail operation")
    activate_work_area("operations")
    fill("Invoice ID for payment records", invoice_id)
    record_payment_register_diagnostic(
        "diagnostic-reconciled-lookup-entered-before-refresh", invoice_id, "10.63",
        receipt_total_verified=True,
    )
    refresh_payment_register()
    reconciled_state = {"record": None, "diagnostic": {}}
    def reconciled_ready():
        reconciled_state["record"], reconciled_state["diagnostic"] = legacy_payment_register_record(
            invoice_id, 1063, payment_id,
            "Manually matched — not externally verified",
            require_manual_match_action=False,
        )
        return reconciled_state["record"] is not None
    if not poll(45, 0.5, reconciled_ready):
        record_payment_register_diagnostic(
            "diagnostic-reconciled-row-timeout", invoice_id, "10.63",
            receipt_total_verified=True,
        )
        raise AssertionError("The same payment did not return in its persisted reconciled state: "
                             + json.dumps(reconciled_state["diagnostic"], sort_keys=True))
    wait_until(30, 0.5, lambda: message_visible_across_fragments("Externally verified: ₹0.00"))
    print("PHASE23_LEGACY_UIA_ROW " + json.dumps({
        "stage": "reconciled",
        "invoiceFilter": invoice_id,
        "row": reconciled_state["record"],
    }, sort_keys=True))
    window.capture_as_image().save(OUTPUT / "windows-phase23-retail-reconciled.png")
    result = {
        "status": "PASS",
        "invoiceId": invoice_id,
        "invoiceTotalPaise": 1063,
        "paymentId": payment_id,
        "cashAllocationPaise": 500,
        "upiAllocationPaise": 563,
        "matchOperationId": match_id,
        "businessDate": retail_day,
        "sourceCommit": os.environ.get("SORNIO_ACCEPTANCE_SOURCE_SHA") or os.environ.get("GITHUB_SHA"),
        "candidate": "immutable 0.3.0 installed baseline",
    }
    (OUTPUT / "phase23-retail-identity.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf-8",
    )
    print("PHASE23_TARGETED_RETAIL_DIAGNOSTIC " + json.dumps(result, sort_keys=True))


try:
    allowed_modes = ([], ['--verify-preserved'], ['--gst'], ['--baseline'],
                     ['--baseline', '--phase23-retail-only'])
    if sys.argv[1:] not in allowed_modes:
        raise ValueError('Unknown native acceptance mode')
    if '--gst' in sys.argv:
        from native_gst_scenario import run
        run(sys.modules[__name__])
        sys.exit(0)
    if '--verify-preserved' in sys.argv:
        print('mode: --verify-preserved (the reinstalled workspace must unlock with the original credentials; a fresh-setup screen is forbidden)')
        launch()
        activate_work_area("settings")
        field = focus_control('Business name', 'Edit')
        if window.child_window(title='Business name for setup', control_type='Edit', visible_only=False).exists(timeout=0.1):
            raise AssertionError('--verify-preserved reached a fresh-setup screen: the preserved workspace was '
                                 'not found (argument forwarding or data preservation is broken)')
        assert field.get_value() == 'Sample local store'
        assert focus_control('Workspace note', 'Edit').get_value() == ORIGINAL_NOTE
        # The Phase 5 ₹1,000.00 split (₹600 cash + ₹400 credit on top of the
        # Phase 4 ₹10.63 split) must be the preserved ledger after reinstall.
        #
        # Cash and credit are untouched by purchasing, so they are still pinned
        # here. Stock is not: the installed-app purchasing lifecycle received
        # 1.750 and returned 0.250 between these two stages, so the figure this
        # line used to demand (1.5) belonged to the pre-purchasing workspace and
        # would fail on every preserved workspace the lifecycle produces. The
        # preserved stock is asserted by check-purchasing-store.py, which reads
        # the product row instead of an unattributable rendered number.
        activate_work_area("counter")
        wait_until(30, 0.5, lambda: message_visible('Cash recorded: ₹701.64'))
        wait_until(30, 0.5, lambda: message_visible('Credit receivable: ₹404.63'))
        # The last posted sale (the Phase 5 ₹1,000.00 mixed cash+credit split)
        # must be the preserved receipt after reinstall; it is a checkout
        # receipt, not a retail-panel operation.
        assert saved_invoice_id(), 'Preserved sale receipt missing after reinstall'
        assert_saved_total('1,000.00')
        window.capture_as_image().save(OUTPUT / 'windows-installed-preserved.png')
        activate_work_area("settings")
        window.child_window(title='Restore saved copy 3', control_type='Button', visible_only=False).wait('exists', timeout=30)
        activate_work_area("suppliers")
        open_register_row("Open supplier", "Native supplier", "native-supplier-1")
        wait_until(30, 0.5, lambda: message_visible('Supplier statement · closing balance ₹125.00'))
        activate('Open order PO-1')
        wait_until(30, 0.5, lambda: message_visible('PO-1 · Closed'))
        window.capture_as_image().save(OUTPUT / 'windows-purchasing-reinstalled.png')
        print('Installed-app reopen preserved original credentials, draft/history, stock, balances and the ₹1,000.00 saved closing receipt.')
        sys.exit(0)
    launch(setup=True)
    activate_work_area("settings")
    fill("Business name", "Sample local store")
    fill("Workspace note", ORIGINAL_NOTE)
    activate("Save local draft")
    wait_until(30, 0.5, lambda: message_visible("Saved to this PC. You can close and reopen Sornio."))
    window.capture_as_image().save(OUTPUT / "windows-local-saved.png")
    # The empty workspace: a configured shop with no items, customers, sales or
    # purchases yet. This is the state a new installer actually lands in, which
    # the populated captures below cannot show.
    if open_overview_for_evidence():
        window.capture_as_image().save(OUTPUT / "windows-empty-overview.png")
    activate_work_area("settings")

    fill("Workspace note", "A second saved draft to undo.")
    activate("Save local draft")
    window.child_window(title="Restore saved copy 2", control_type="Button", visible_only=False).wait("exists", timeout=30)
    activate("Restore saved copy 1")
    wait_until(30, 0.5, lambda: message_visible("Restored saved copy 1 as revision 3."))
    window.capture_as_image().save(OUTPUT / "windows-local-restored.png")

    activate_work_area("stock")
    fill("Item name", "Sample native rice")
    fill("Item code (optional)", "NATIVE-RICE")
    fill("Unit price (₹)", "42.50")
    fill("Opening stock", "1.250")
    window.capture_as_image().save(OUTPUT / "windows-product-creation.png")
    activate("Save item on this PC")
    wait_until(30, 0.5, lambda: message_visible("Saved item changes to this PC."))
    wait_until(30, 0.5, lambda: message_visible("1.25 pcs"))
    activate("Acknowledge item save")
    # R28 exposes one stock action at a time; 0.3.0 renders every form on one
    # scrolling page and has no action stages. The stage is opened by its stable
    # AutomationId and proven by the field only it renders.
    if not BASELINE:
        open_stock_stage("receive", "Quantity change")
    # Select the first saved item using native keyboard input on the actual combo.
    focus_control("Item to adjust", "ComboBox")
    send_keys("{HOME}{DOWN}{ENTER}", pause=0.2)
    fill("Quantity change", "2.750")
    fill("Reason for stock change", "Counted delivery")
    activate("Save stock change")
    wait_until(30, 0.5, lambda: message_visible("4 pcs"))
    activate("Acknowledge item save")
    window.capture_as_image().save(OUTPUT / "windows-local-stock.png")
    # The populated overview: the same screen a shop owner opens each morning
    # once the day has sales, stock and customers behind it.
    if open_overview_for_evidence():
        window.capture_as_image().save(OUTPUT / "windows-overview.png")
    # Representative window sizes are deliberately NOT produced by resizing the
    # packaged window. An earlier R29 attempt swept 1365x1000 / 1280x800 /
    # 1920x1080 here; resizing a WebView2 window re-renders it and disrupted the
    # later installed stages (the persisted purchasing audit failed on run
    # 49095756950). The captures above are taken at the runner's native window,
    # and display-metrics.json records that size. Browser-rendered evidence
    # covers 1365x1000, 1024x768 and the iPad viewport.
    activate_work_area("stock")
    if "--phase23-retail-only" in sys.argv:
        run_phase23_retail_diagnostic()
        sys.exit(0)

    # Actual bundled cashier -> authorized native posting -> encrypted SQLite.
    activate_work_area("counter")
    fill("Search items for sale", "NATIVE-RICE")
    send_keys("{ENTER}", pause=0.2)
    fill("Quantity for Sample native rice (pcs)", "4.001")
    assert_review_blocked("Check quantities against available stock.")
    activate("Refresh checkout")
    assert_balances("0.00", "0.00", "4")
    assert_no_receipt()
    fill("Quantity for Sample native rice (pcs)", "1.250")
    wait_enabled("Review sale")
    activate("Review sale")
    # Leaving the review is not a sale and must not change durable balances.
    activate("Edit sale")
    activate("Refresh checkout")
    assert_balances("0.00", "0.00", "4")
    assert_no_receipt()
    wait_enabled("Review sale")
    activate("Review sale")
    activate("Confirm sale")
    wait_until(30, 0.5, lambda: message_visible("Sale saved on this PC"))
    cash_id = saved_invoice_id()
    assert_saved_total("53.13")
    # The receipt is still on screen: this assertion is about the sale that was
    # just posted, and the acknowledgement below comes after it.
    assert_balances("53.13", "0.00", "2.75")
    window.capture_as_image().save(OUTPUT / "windows-local-cash-receipt.png")
    # Only a receipt that really saved may be acknowledged. "Start next sale" is
    # rendered on the mere existence of a pending checkpoint, so a dropped
    # Confirm would otherwise clear the checkpoint and behave as though the sale
    # had posted — while assert_balances, which honors a pending confirmation,
    # kept reporting the previous figures that happen to equal the expected
    # ones. The saved receipt is identified by its own fields, which only exist
    # after the native write returned (the UI text is unchanged either way).
    assert saved_invoice_id() == cash_id
    assert_saved_total("53.13")
    activate("Start next sale")
    fill("Search items for sale", "NATIVE-RICE")
    activate("Add Sample native rice to sale")
    fill("Quantity for Sample native rice (pcs)", "0.750")
    select_tender("Credit", "Credit customer reference")
    # A credit sale must name a customer the native store has actually read
    # back, so the store knows the limit and the balance before it posts the
    # debt. A typed reference is not enough any more, and the app says so.
    assert_review_blocked(CREDIT_CUSTOMER_REQUIRED)
    activate("Refresh checkout")
    assert_balances("53.13", "0.00", "2.75")
    assert_no_receipt()
    activate_work_area("customers")
    ensure_disclosure_open("Add customer", "Customer ID")
    fill("Customer ID", "native-customer-1")
    fill("Customer name", "Native credit customer")
    fill("Customer phone (optional)", "+91 98765 43210")
    fill("Credit limit (₹, blank for no limit)", "50.00")
    activate("Save customer")
    wait_until(30, 0.5, lambda: message_visible("Customer saved."))
    activate_work_area("counter")
    fill("Find credit customer", "native-customer-1")
    activate("Use customer native-customer-1")
    # The store reads the customer back before the sale may be reviewed.
    wait_enabled("Review sale")
    activate("Review sale")
    activate("Confirm sale")
    wait_until(30, 0.5, lambda: message_visible("Sale saved on this PC"))
    credit_id = saved_invoice_id()
    assert credit_id != cash_id, "Distinct sales returned the same invoice ID"
    assert_saved_total("31.88")
    assert_balances("53.13", "31.88", "2")
    window.capture_as_image().save(OUTPUT / "windows-customer-credit-sale.png")
    window.capture_as_image().save(OUTPUT / "windows-local-checkout.png")

    activate("Lock workspace")
    assert_locked()
    window.capture_as_image().save(OUTPUT / "windows-local-locked.png")
    enter_password()
    activate_work_area("settings")
    focus_control("Business name", "Edit")
    stop()

    launch()
    activate_work_area("settings")
    field = focus_control("Business name", "Edit")
    assert field.get_value() == "Sample local store", "Business draft changed after termination"
    note = focus_control("Workspace note", "Edit")
    assert note.get_value() == ORIGINAL_NOTE, "Restored note changed after unlock/reopen"
    window.child_window(title="Restore saved copy 3", control_type="Button", visible_only=False).wait("exists", timeout=30)
    activate_work_area("counter")
    assert saved_invoice_id() == credit_id, "Saved invoice changed after restart"
    assert_balances("53.13", "31.88", "2")
    window.capture_as_image().save(OUTPUT / "windows-local-reopened.png")

    # Installed-desktop Assamese acceptance while the saved receipt is on screen.
    if BASELINE:
        print('baseline mode: 0.3.0 predates the UI language picker; Assamese acceptance '
              'is asserted by the current-build installed fixture instead.')
    else:
        verify_assamese_receipt()

    # Acknowledgement clears the checkpoint, not the committed financial data.
    activate("Start next sale")
    assert_no_receipt()
    assert_balances("53.13", "31.88", "2")
    stop()
    launch()
    activate_work_area("counter")
    focus_control("Search items for sale", "Edit")
    assert_no_receipt()
    assert not window.child_window(
        title="Retry same sale", control_type="Button", visible_only=False
    ).exists(timeout=0.1), "Acknowledged checkout returned after restart"
    assert_balances("53.13", "31.88", "2")
    window.capture_as_image().save(OUTPUT / "windows-local-next-sale-reopened.png")

    # Installed-desktop Assamese: editable quantities stay Latin under the
    # Assamese UI. The checkout is enabled here; the section restores an empty,
    # English workspace before the backup stage. On the 0.3.0 baseline there is
    # no picker, and the workspace is already empty and English.
    if not BASELINE:
        verify_assamese_quantity()
        verify_appearance_restart_and_recovery()

    # Real OS file picker, actual encrypted file, wrong-passphrase refusal and full restore.
    recovery_secret = "IndependentBackupPassphrase2026"
    chosen = Path(os.environ["TEMP"]) / ("sornio-native-" + str(uuid4()) + ".sorniobackup")

    def pick_native_file(title, path, mode="save", activation=""):
        """Drive the real OS Save/Open dialog towards an exact path.

        The logic lives in native_dialog.py so it can be tested without a
        Windows runner, and so each attempt emits an evidence record. See that
        module's docstring for the measured failure this replaces: the third
        dialog in a run (the first after a restart) stayed visible through six
        presses of its Save button, while the retail export and retail open in
        the same process both completed.

        Returns True only when real keystrokes verifiably put the requested
        path into the dialog's "File name:" field before its own button was
        pressed. Nothing is weakened by retrying: `close_dialog` cannot return
        while a dialog with this title is visible, and the caller independently
        asserts that the app reported saving the exact path verified here.
        """
        evidence = native_dialog.DialogEvidence(title=title, mode=mode, activation=activation)
        try:
            verified = native_dialog.close_dialog(
                title,
                path,
                desktop=Desktop(backend="uia"),
                send_keys=send_keys,
                mode=mode,
                wait_until=wait_until,
                evidence=evidence,
                require_verified_entry=True,
                process_id=app.process,
                known_titles=(
                    "Export encrypted Sornio backup",
                    "Choose encrypted Sornio backup",
                ),
            )
        except (native_dialog.DialogNeverAppeared, native_dialog.DialogNotClosed,
                native_dialog.DialogSelectionUnverified) as failure:
            # A modal that will not close is a failure of this harness, not of
            # the product: while it is open the product's handler has not run.
            # Record everything measured, then fail — never treat it as a pass.
            failure.evidence.record()
            print("::error::native Save/Open selection failed: "
                  + json.dumps(native_dialog.asdict(failure.evidence), sort_keys=True)[:1500])
            raise
        evidence.record()
        return verified

    def export_backup(destination):
        assert not destination.exists(), f"Export destination already exists: {destination}"
        # BackupPanel clears all three credentials after each operation.
        fill("Current Owner password", PASSWORD)
        fill("Recovery passphrase", recovery_secret)
        fill("Confirm recovery passphrase for export", recovery_secret)
        # After a restart the freshly loaded WebView can drop a credential
        # keystroke while it settles, leaving the export action disabled. Verify
        # the form actually enabled the action before invoking it; if a field did
        # not register, re-enter the credentials once. No password value is read.
        if not poll(20, 0.25, export_action_enabled):
            fill("Current Owner password", PASSWORD)
            fill("Recovery passphrase", recovery_secret)
            fill("Confirm recovery passphrase for export", recovery_secret)
            wait_enabled("Export encrypted backup…", timeout=20)
        activation = activate("Export encrypted backup…")
        verified_entry = pick_native_file("Export encrypted Sornio backup", destination, mode="save", activation=activation)
        assert verified_entry, "The native Save dialog did not confirm the requested path"
        wait_until(60, 0.5, lambda: message_visible("Encrypted backup saved and verified."))
        message = message_text("Encrypted backup saved and verified.") or ""
        receipt = re.search(r"Saved to: (.+?)\. Backup ID ([a-f0-9]{64})\. SHA-256 ([a-f0-9]{64})\.", message)
        assert receipt, f"Export did not show a complete backup receipt: {message!r}"
        archive = Path(receipt[1])
        assert archive.is_file() and archive.suffix == ".sorniobackup", archive
        assert archive.samefile(destination), f"Expected {destination}, app reported {archive}"
        assert archive.stat().st_size >= 4096, archive
        with archive.open("rb") as stream:
            assert not stream.read(16).startswith(b"SQLite format 3"), archive
            stream.seek(0)
            assert hashlib.file_digest(stream, "sha256").hexdigest() == receipt[3], archive
        return archive, receipt[2], receipt[3]

    original_note = focus_control("Workspace note", "Edit").get_value()
    attach_backup_controls()
    backup, _, _ = export_backup(chosen)
    regression = ["export"]
    regression_path = Path(os.environ["TEMP"]) / ("regression-" + str(uuid4()) + ".sorniobackup")
    second_export, _, _ = export_backup(regression_path)
    assert second_export != backup, f"Second export reused the first archive: {backup}"
    regression.append("export-before-restart")
    stop()
    launch()
    activate_work_area("settings")
    regression.append("restart")
    attach_backup_controls()
    after_restart_path = Path(os.environ["TEMP"]) / ("regression-" + str(uuid4()) + ".sorniobackup")
    after_restart, _, _ = export_backup(after_restart_path)
    regression.append("export-after-restart")
    regression.append("open-after-restart")
    activate("Choose encrypted backup…")
    pick_native_file("Choose encrypted Sornio backup", after_restart, mode="open")
    wait_until(60, 0.5, lambda: any(
        os.path.normcase(t.rstrip()).endswith(os.path.normcase(after_restart.name)) for t in ui_texts()))
    # Three real archives, each written when it was asked for, none reused.
    assert len({backup, second_export, after_restart}) == 3
    (OUTPUT / "dialog-regression-result.json").write_text(json.dumps({
        "result": "PASS",
        "sequence": regression,
        "exports": [str(backup), str(second_export), str(after_restart)],
        "sizes": [backup.stat().st_size, second_export.stat().st_size, after_restart.stat().st_size],
        "note": "export -> export again -> restart -> export -> open, each asserting its own file on disk",
    }, indent=2) + "\n", encoding="utf-8")
    print("Dialog regression: export, second export, restart, export after restart and open after "
          "restart all completed with three distinct encrypted archives on disk.")

    if not (backup.exists() and backup.stat().st_size >= 4096):
        found = list_sorniobackups()
        raise AssertionError(
            f"Backup missing or smaller than 4096 bytes at the app-stated path {backup}; "
            f"*.sorniobackup found: {found or 'none'}")
    payload = backup.read_bytes()
    for secret in (PASSWORD, recovery_secret, original_note):
        assert secret.encode() not in payload, "Backup leaked plaintext"
    assert not payload.startswith(b"SQLite format 3")
    fill("Workspace note", "This note was saved after the backup.")
    activate("Save local draft")
    wait_until(30, 0.5, lambda: message_visible("Saved to this PC. You can close and reopen Sornio."))
    activate("Choose encrypted backup…")
    pick_native_file("Choose encrypted Sornio backup", backup, mode="open")
    shown = [t for t in ui_texts() if t.rstrip().endswith(".sorniobackup")]
    # Compare by filename: WebView2 may split the displayed path into several
    # text runs, so a shown run can carry just the file name.
    assert any(os.path.normcase(t.rstrip()).endswith(os.path.normcase(backup.name)) for t in shown), (
        f"Choose dialog did not show the exported backup {backup!r}; texts ending in .sorniobackup: {shown!r}")
    fill("Current Owner password", PASSWORD)
    fill("Recovery passphrase", "WrongRecoveryPassphrase2026")
    fill("Original Owner password from backup", PASSWORD)
    activate("Verify and preview backup")
    wait_until(60, 0.5, lambda: message_visible("Backup could not be verified."))
    fill("Current Owner password", PASSWORD)
    fill("Recovery passphrase", recovery_secret)
    fill("Original Owner password from backup", PASSWORD)
    activate("Verify and preview backup")
    wait_until(60, 0.5, lambda: message_visible("Backup verified. Re-enter the passwords"))
    preview = window.child_window(title="Verified backup preview", control_type="Group", visible_only=False)
    preview.wait("exists", timeout=30)
    phrase_title = None
    for candidate in ui_descendants(control_type="Edit"):
        try:
            candidate_text = candidate.window_text()
        except Exception:
            continue
        if re.match(r"^Type RESTORE [a-f0-9]{12} to restore$", candidate_text):
            phrase_title = candidate_text
            break
    assert phrase_title, "Restore confirmation phrase field not found in the backup preview"
    phrase = re.match(r"^Type (RESTORE [a-f0-9]{12}) to restore$", phrase_title).group(1)
    for title in ("Current Owner password", "Recovery passphrase", "Original Owner password from backup"):
        assert focus_control(title, "Edit").get_value() == "", "Preview retained a password"
    focus_control(phrase_title, "Edit")
    window.capture_as_image().save(OUTPUT / "windows-backup-preview.png")
    fill("Current Owner password", PASSWORD)
    fill("Recovery passphrase", recovery_secret)
    fill("Original Owner password from backup", PASSWORD)
    fill(phrase_title, phrase)
    activate("Create safety backup and restore")
    assert_locked()
    enter_password()
    activate_work_area("settings")
    wait_until(30, 0.5, lambda: focus_control("Workspace note", "Edit").get_value() == original_note)
    assert_balances("53.13", "31.88", "2")
    window.capture_as_image().save(OUTPUT / "windows-backup-restored.png")
    stop()
    launch()
    activate_work_area("settings")
    assert focus_control("Workspace note", "Edit").get_value() == original_note
    assert_balances("53.13", "31.88", "2")
    print("Native Windows backup: OS-picked encrypted export, real ciphertext, wrong passphrase refusal, authenticated preview, cleared password controls, safety-backed restore, original note/financial balances and restart persistence passed.")
    # Native customer cash collections: partial repayment, forced restart,
    # exact saved receipt recovery, acknowledgement, full settlement and print.
    activate_work_area("customers")
    # The customer and supplier registers name their rows by different fields,
    # and the field changed between the 0.3.0 baseline (id) and this candidate
    # (name). This opened by display name and waited 45 s for a button that
    # neither build renders.
    open_register_row("Open customer", "Native credit customer", "native-customer-1")
    fill("Credit entry amount (₹)", "10.00")
    activate("Review credit entry")
    activate("Cancel credit review")
    assert_balances("53.13", "31.88", "2")
    activate("Review credit entry")
    activate("Confirm credit entry")
    wait_customer_collection_saved()
    assert_balances("63.13", "21.88", "2")
    window.capture_as_image().save(OUTPUT / "windows-customer-partial-repayment.png")
    stop()
    launch()
    activate_work_area("customers")
    wait_customer_collection_saved()
    assert_balances("63.13", "21.88", "2")
    activate("Start next credit entry")
    fill("Credit entry amount (₹)", "21.88")
    activate("Review credit entry")
    activate("Confirm credit entry")
    wait_customer_collection_saved()
    assert_balances("85.01", "0.00", "2")
    activate("Start next credit entry")
    activate("Prepare full customer statement")
    window.child_window(title="Print customer statement", control_type="Button", visible_only=False).wait("exists", timeout=30)
    wait_until(30, 0.5, lambda: message_visible("Customer statement"))
    window.capture_as_image().save(OUTPUT / "windows-customer-ledger.png")
    # Owner provisions a real staff account, then native access is tested under
    # that account. This uses only keyboard/UIA on the packaged release binary.
    activate_work_area("settings")
    fill("Staff name", "Native cashier")
    fill("Staff account name", "native-cashier")
    fill("Staff password", PASSWORD)
    activate("Create staff account")
    window.capture_as_image().save(OUTPUT / "windows-owner-staff.png")
    window.child_window(title="Disable native-cashier", control_type="Button", visible_only=False).wait("exists", timeout=30)
    activate("Lock workspace")
    assert_locked()
    enter_password(account="native-cashier")
    activate_work_area("counter")
    focus_control("Search items for sale", "Edit")
    for title in ("Business name", "Staff password", "Quantity change", "Item name", "Customer name", "Existing credit invoice ID"):
        assert not window.child_window(title=title, control_type="Edit", visible_only=False).exists(timeout=0.1), title
    assert not message_visible("Cash recorded:"), "Cashier received aggregate reports"
    fill("Search items for sale", "NATIVE-RICE")
    activate("Add Sample native rice to sale")
    fill("Quantity for Sample native rice (pcs)", "0.250")
    wait_enabled("Review sale")
    activate("Review sale")
    activate("Confirm sale")
    saved_invoice_id()
    assert_saved_total("10.63")
    activate("Start next sale")
    activate("Lock workspace")
    assert_locked()
    enter_password()
    activate_work_area("settings")
    assert_balances("95.64", "0.00", "1.75")
    focus_control("Role for native-cashier", "ComboBox")
    # Select by the option label. Positional navigation saved Assistant Manager
    # on Windows job 136955652688, which correctly hid stock corrections.
    send_keys("m{TAB}", pause=0.2, vk_packet=False)
    activate("Save role for native-cashier")
    wait_until(30, 0.5, lambda: message_visible("Staff updated."))
    activate("Lock workspace")
    enter_password(account="native-cashier")
    activate_work_area("stock")
    wait_until(30, 0.5, lambda: any(text.rsplit(" · ", 1)[-1].strip() == "manager" for text in ui_texts()))
    if not BASELINE:
        open_stock_stage("receive", "Quantity change")
    focus_control("Quantity change", "Edit")
    assert_balances("95.64", "0.00", "1.75")
    activate("Lock workspace")
    enter_password()
    activate_work_area("settings")
    activate("Disable native-cashier")
    window.child_window(title="Enable native-cashier", control_type="Button", visible_only=False).wait("exists", timeout=30)
    activate("Lock workspace")
    enter_password(account="native-cashier")
    # A disabled account must be refused. The 0.3.0 baseline renders no refusal
    # sentence at all — its gate clears any message on this path — so requiring
    # a specific string asserted a behaviour that build never had. What both
    # builds must do is refuse: the workspace stays locked and no session opens,
    # and on this candidate the refusal sentence must also be shown.
    wait_until(30, 0.5, lambda: locked_refusal_visible())
    assert_locked()
    if not BASELINE:
        assert message_visible(native_auth.REFUSAL), "The disabled account was refused without saying why"
    window.capture_as_image().save(OUTPUT / "windows-staff-disabled.png")
    # Retail operations use the real bundled IPC and encrypted transaction engine.
    enter_password()
    activate_work_area("counter")
    fill("Search items for sale", "NATIVE-RICE")
    activate("Add Sample native rice to sale")
    fill("Quantity for Sample native rice (pcs)", "0.250")
    fill("Tax (%)", "0")
    select_tender("UPI / card / split", "Split cash amount (₹)")
    fill("Split cash amount (₹)", "5.00")
    fill("Split UPI amount (₹)", "5.63")
    wait_enabled("Review sale")
    activate("Review sale")
    activate("Confirm sale")
    retail_invoice = saved_invoice_id()
    assert_saved_total("10.63")
    assert_balances("100.64", "0.00", "1.5")
    activate("Start next sale")
    # The shell's Payments & closing work area mounts its OWN RetailPanel, a
    # second instance on the same encrypted store. Reconciling here rather than
    # in the counter's "Take payment" stage keeps every registered view and write
    # in one window, so a confirmation cannot be lost to the instance that is not
    # on screen. (See test_acceptance_contracts: the two instances share durable
    # state but not mounted React state.)
    # 0.3.0's Payments & closing panel lives inside the single scrolling page and
    # has no nav-operations link (activate_work_area only checks that area-
    # operations is visible there), so the lookup below is driven by the fields
    # themselves and both builds reach the same register.
    activate_work_area("operations")
    fill("Invoice ID for payment records", retail_invoice)
    before_register_refresh = record_payment_register_diagnostic(
        "lookup-entered-before-refresh", retail_invoice, "10.63",
        receipt_total_verified=True,
    )
    if not before_register_refresh["lookup_value_matches_expected"]:
        raise AssertionError(
            "The invoice filter did not retain the saved split-sale ID before refresh: "
            + json.dumps(before_register_refresh, sort_keys=True)
        )
    refresh_payment_register()
    after_register_refresh = record_payment_register_diagnostic(
        "lookup-refreshed", retail_invoice, "10.63", receipt_total_verified=True,
    )

    def retail_text(text):
        return text in "".join(c.window_text() for c in window.descendants(control_type="Text"))

    def retail_row_ready(label):
        """The register has rendered a row for this payment and it is readable.

        A record's status and its action appear from the same native read, but a
        dropped keystroke in the invoice field leaves the register empty and the
        harness waiting on an action that no record offered. Naming the row
        first makes that distinction visible in the failure.
        """
        return window.child_window(title=label, control_type="Group",
                                   visible_only=False).exists(timeout=0.5)

    retail_payment_id = None

    def activate_payment_action(record_label, action):
        """Activate one action inside one named payment record.

        The split sale above posted a ₹5.00 cash allocation and a ₹5.63 UPI
        allocation. Only the UPI allocation is pending, so only it renders a
        "Review manual match" action — but a bare title lookup would find
        whichever record rendered first and says nothing about which payment it
        reconciled. This candidate names each record itself (`aria-label` =
        tender + amount, exposed by WebView2 as the group's accessible name), so
        the action is resolved inside that record and the caller can keep
        asserting the exact payment the match belongs to.

        The immutable 0.3.0 baseline renders no such group and appends the
        payment id to the action instead ("Review manual match {id}"). Rather
        than branch on the build, the record group is tried first and the
        baseline's own contract second, so the flow ran on whichever build is
        actually installed. The caller still names the payment and the action.
        """
        def pending_record():
            try:
                group = window.child_window(
                    title=record_label, control_type="Group", visible_only=False,
                ).wrapper_object()
            except Exception:
                return None
            for child in group.descendants(control_type="Button"):
                try:
                    if child.window_text().strip() == action:
                        return child
                except Exception:
                    continue
            return None

        def baseline_record():
            """Resolve only the exact legacy action proven for this payment row."""
            if retail_payment_id is None:
                return None
            exact_name = f"{action} {retail_payment_id}"
            matches = []
            for button in ui_descendants(control_type="Button"):
                try:
                    if button.window_text().strip() == exact_name:
                        matches.append(button)
                except Exception:
                    continue
            return matches[0] if len(matches) == 1 else None

        if not poll(45, 0.5, lambda: pending_record() is not None or baseline_record() is not None):
            visible = " | ".join(visible_product_labels()[:60])
            raise AssertionError(
                f"The payment record {record_label!r} did not offer {action!r}. "
                f"Visible copy: {visible[:1500]}"
            )
        control = pending_record() or baseline_record()
        try:
            native_activation.invoke_button(control)
        except native_activation.InvocationUnavailable:
            focus_control(action, "Button")
            send_keys("{SPACE}", pause=0.1)
        wait_until(30, 0.5, lambda: message_visible(
            "Record this action with its reason and reference. Manual matches do not verify"
            " a payment externally."))

    # The record group is this candidate's contract. 0.3.0 has no group, and its
    # own row reads "UPI · ₹5.63 · Pending — unverified · Refundable allocation
    # ₹5.63", so the same payment is identified there by that row.
    def pending_upi_listed():
        global retail_payment_id
        if not BASELINE:
            return retail_row_ready("UPI payment ₹5.63")
        record, _diagnostic = legacy_payment_register_record(
            retail_invoice, 1063, None, "Pending — unverified",
            require_manual_match_action=True,
        )
        if record:
            retail_payment_id = record["payment_id"]
            return True
        return False

    if not poll(45, 0.5, pending_upi_listed):
        failed_lookup = record_payment_register_diagnostic(
            "upi-row-timeout-after-refresh", retail_invoice, "10.63",
            receipt_total_verified=True,
        )
        window.capture_as_image().save(
            OUTPUT / "windows-phase23-payment-register-diagnostic.png"
        )
        raise AssertionError(
            "The payment register did not list the UPI allocation of the split "
            "sale. Native lookup evidence: "
            + json.dumps(failed_lookup, sort_keys=True)
            + ". Visible copy: "
            + " | ".join(visible_product_labels()[:60])[:1500]
        )
    if BASELINE:
        proved_pending, pending_details = legacy_payment_register_record(
            retail_invoice, 1063, retail_payment_id, "Pending — unverified",
            require_manual_match_action=True,
        )
        print("PHASE23_LEGACY_UIA_ROW " + json.dumps({
            "stage": "pending",
            "invoiceFilter": retail_invoice,
            "row": proved_pending,
            "diagnostic": pending_details,
        }, sort_keys=True))
    wait_until(30, 0.5, lambda: retail_text("Pending — unverified"))
    window.capture_as_image().save(OUTPUT / "windows-retail-pending-payment.png")
    retail_day = cashier_business_date()
    if BASELINE:
        pending_payment_identity = retail_payment_id
        stop()
        audit_phase23_retail_store("pending", retail_invoice, pending_payment_identity, retail_day)
        launch()
        activate_work_area("operations")
        fill("Invoice ID for payment records", retail_invoice)
        refresh_payment_register()
        if (not poll(45, 0.5, pending_upi_listed)
                or retail_payment_id != pending_payment_identity):
            raise AssertionError(
                "The exact pending UPI allocation did not survive the audited baseline restart"
            )
    fill("Bank or terminal reference (never card number)", "WINUPI123456")
    fill("Bank statement amount (₹)", "5.63")
    fill("Manual statement check note", "Manually compared synthetic bank statement")
    # The UPI half of the split is the pending, unverified allocation; the cash
    # half was recorded at the counter and is never a match candidate.
    activate_payment_action("UPI payment ₹5.63", "Review manual match")
    activate("Confirm retail operation")
    match_id = focus_control("Saved retail operation ID", "Edit").get_value()
    assert str(UUID(match_id)) == match_id
    stop()
    if BASELINE:
        audit_phase23_retail_store(
            "reconciled", retail_invoice, retail_payment_id, retail_day, match_id,
        )
    launch()
    activate_work_area("operations")
    assert focus_control("Saved retail operation ID", "Edit").get_value() == match_id
    activate("Start next retail operation")
    # The acknowledgement re-reads the register with its prior filter. Enter
    # the exact invoice ID only after its panel is settled, then explicitly
    # refresh so the returned rows correspond to this lookup rather than the
    # acknowledgement's earlier read.
    activate_work_area("operations")
    fill("Invoice ID for payment records", retail_invoice)
    if not record_payment_register_diagnostic(
            "reconciled-lookup-entered-before-refresh", retail_invoice, "10.63",
            receipt_total_verified=True,
    )["lookup_value_matches_expected"]:
        raise AssertionError("The reconciled invoice ID did not reach the payment-register filter")
    refresh_payment_register()
    reconciled_snapshot = record_payment_register_diagnostic(
        "reconciled-lookup-refreshed", retail_invoice, "10.63",
        receipt_total_verified=True,
    )
    if BASELINE:
        if retail_payment_id is None:
            raise AssertionError("The baseline payment ID was not pinned before manual reconciliation")
        reconciled_state = {"record": None, "diagnostic": {}}
        def reconciled_legacy_row_ready():
            record, diagnostic = legacy_payment_register_record(
                retail_invoice, 1063, retail_payment_id,
                "Manually matched — not externally verified",
                require_manual_match_action=False,
            )
            reconciled_state["record"] = record
            reconciled_state["diagnostic"] = diagnostic
            return record is not None
        reconciled_row_found = poll(45, 0.5, reconciled_legacy_row_ready)
        reconciled_diagnostic = reconciled_state["diagnostic"]
    else:
        reconciled_row_found = poll(30, 0.5,
                                    lambda: retail_row_ready("UPI payment ₹5.63"))
        reconciled_diagnostic = reconciled_snapshot
    if not reconciled_row_found:
        raise AssertionError(
            "The same payment allocation did not return in its reconciled state after "
            "restart and acknowledgement: "
            + json.dumps(reconciled_diagnostic, sort_keys=True)
        )
    wait_until(30, 0.5, lambda: retail_text("Manually matched — not externally verified"))
    wait_until(30, 0.5, lambda: retail_text("Externally verified: ₹0.00"))
    if BASELINE:
        print("PHASE23_LEGACY_UIA_ROW " + json.dumps({
            "stage": "reconciled",
            "invoiceFilter": retail_invoice,
            "row": reconciled_state["record"],
            "diagnostic": reconciled_diagnostic,
        }, sort_keys=True))
    window.capture_as_image().save(OUTPUT / "windows-retail-reconciliation.png")
    if BASELINE:
        if retail_payment_id is None:
            raise AssertionError("The exact pending UPI payment identity was not retained")
        retail_day = cashier_business_date()
        phase23_identity = {
            "invoiceId": retail_invoice,
            "invoiceTotalPaise": 1063,
            "paymentId": retail_payment_id,
            "paymentMethod": "upi",
            "paymentAmountPaise": 563,
            "cashAllocationPaise": 500,
            "matchOperationId": match_id,
            "businessDate": retail_day,
            "sourceCommit": os.environ.get("SORNIO_ACCEPTANCE_SOURCE_SHA") or os.environ.get("GITHUB_SHA"),
        }
        (OUTPUT / "phase23-retail-identity.json").write_text(
            json.dumps(phase23_identity, indent=2) + "\n", encoding="utf-8",
        )
        print("PHASE23_RETAIL_IDENTITY " + json.dumps(phase23_identity, sort_keys=True))
    fill("Return quantity for line 1: Sample native rice (pcs)", "0.250")
    fill("Return or correction reason", "Native returned goods inspected")
    activate("Calculate native return")
    wait_until(30, 0.5, lambda: retail_text("Digital refund pending ₹5.63"))
    activate("Review invoice return")
    activate("Confirm retail operation")
    return_id = focus_control("Saved retail operation ID", "Edit").get_value()
    assert return_id != match_id
    window.capture_as_image().save(OUTPUT / "windows-retail-return-refund.png")
    assert_balances("95.64", "0.00", "1.75")
    activate("Start next retail operation")
    activate("Save CA settlement CSV")
    export_path = focus_control("Saved settlement CSV path", "Edit").get_value()
    assert Path(export_path).is_file(), "Native settlement CSV was not saved"
    csv_text = Path(export_path).read_text(encoding="utf-8")
    assert csv_text.startswith("record_type,") and "refund_obligation" in csv_text
    assert PASSWORD not in csv_text
    assert all(line.endswith(",false") for line in csv_text.splitlines()[1:])
    fill("Counted drawer cash (₹)", "85.00")
    activate("Review cashier closing")
    activate("Confirm retail operation")
    focus_control("Saved retail operation ID", "Edit")
    wait_until(30, 0.5, lambda: retail_text("Closing expected cash ₹85.01 · Counted ₹85.00 · Variance -₹0.01"))
    window.capture_as_image().save(OUTPUT / "windows-retail-closing.png")
    # Phase 4 acceptance: a mixed cash + customer-credit split driven only through
    # the installed UI, with repeated submit keys to prove a single operation id.
    activate("Start next retail operation")
    # The closing above shut the cashier day; reopen it through the owner UI first.
    fill("Return or correction reason", "Phase 4 acceptance: reopen day for the mixed split sale")
    activate("Review cashier day reopening")
    activate("Confirm retail operation")
    window.child_window(title="Start next retail operation", control_type="Button", visible_only=False).wait("exists", timeout=30)
    activate("Start next retail operation")
    activate_work_area("counter")
    activate("Refresh checkout")
    assert_balances("95.64", "0.00", "1.75")
    fill("Search items for sale", "NATIVE-RICE")
    activate("Add Sample native rice to sale")
    fill("Quantity for Sample native rice (pcs)", "0.250")
    fill("Tax (%)", "0")
    select_tender("UPI / card / split", "Split cash amount (₹)")
    fill("Split cash amount (₹)", "6.00")
    fill("Split customer credit amount (₹)", "4.63")
    # A split that includes customer credit must name a customer the store has
    # read back, exactly like a plain credit sale: typing a reference into the
    # optional field is not enough, and the field is filled by the lookup.
    fill("Find credit customer", "native-customer-1")
    activate("Use customer native-customer-1")
    wait_enabled("Review sale")
    activate("Review sale")
    confirm_button = window.child_window(title="Confirm sale", control_type="Button", visible_only=False)
    confirm_button.wait("exists enabled", timeout=30)
    # Repeated submission of the same review must not create a second sale: the
    # busy guard locks the UI and the native layer replays one operation id.
    activate("Confirm sale")
    send_keys("{ENTER}{ENTER}{SPACE}", pause=0.05)
    try:
        wait_until(30, 0.5, lambda: message_visible("Sale saved on this PC"))
    except Exception:
        texts = " | ".join(ui_texts())
        raise AssertionError(f"Mixed split sale did not save. Visible UI texts: {texts[:4000]}")
    split_id = saved_invoice_id()
    assert split_id not in (cash_id, credit_id, retail_invoice), "Mixed split sale reused an existing invoice ID"
    assert_saved_total("10.63")
    assert_balances("101.64", "4.63", "1.5")
    window.capture_as_image().save(OUTPUT / "windows-mixed-cash-credit-sale.png")
    # Forced termination and relaunch of the installed app: the committed split
    # sale, its cash and its receivable must survive exactly once.
    stop()
    launch()
    activate_work_area("counter")
    assert saved_invoice_id() == split_id, "Mixed split sale changed after restart"
    assert_balances("101.64", "4.63", "1.5")
    window.capture_as_image().save(OUTPUT / "windows-mixed-split-reopened.png")
    print("Phase 4 installed-UI acceptance: mixed ₹6.00 cash + ₹4.63 customer-credit sale through the packaged app under repeated submit keys produced exactly one invoice (₹10.63), correct cash/credit balances and one stock deduction, and survived a forced restart.")
    # Phase 5 release-blocking regression: the original ₹1,000.00 acceptance
    # scenario — invoice 100000 paise = 60000 cash + 40000 customer credit —
    # driven only through the installed UI of the packaged application.
    # The ₹400.00 credit part needs headroom: native-customer-1 has a ₹50.00
    # limit, so create a fresh customer through the owner UI with NO credit
    # limit (blank means no limit) and use it for this sale.
    activate_work_area("customers")
    if window.child_window(title="Cancel customer edit", control_type="Button", visible_only=False).exists(timeout=0.1):
        activate("Cancel customer edit")
    ensure_disclosure_open("Add customer", "Customer ID")
    fill("Customer ID", "native-customer-2")
    fill("Customer name", "Phase 5 credit customer")
    fill("Customer phone (optional)", "+91 98765 43211")
    # Blank (not "0") means no credit limit; clear the field without send_keys("").
    focus_control("Credit limit (₹, blank for no limit)", "Edit")
    send_keys("^a{BACKSPACE}", pause=0.1)
    activate("Save customer")
    wait_until(30, 0.5, lambda: message_visible("Customer saved."))
    # A ₹1,000.00-priced item so the invoice total is exact at 0% tax.
    activate_work_area("stock")
    fill("Item name", "Phase 5 acceptance ghee")
    fill("Item code (optional)", "P5-GHEE-1000")
    fill("Unit price (₹)", "1000.00")
    fill("Opening stock", "2.000")
    activate("Save item on this PC")
    wait_until(30, 0.5, lambda: message_visible("Saved item changes to this PC."))
    wait_until(30, 0.5, lambda: message_visible("2 pcs"))
    activate("Acknowledge item save")
    # After the restart the checkout panel shows the last saved receipt, so the
    # fresh-sale button is "Start next sale" (the retail panel's own button only
    # exists while a retail-operation receipt is pending).
    activate_work_area("counter")
    activate("Start next sale")
    activate("Refresh checkout")
    assert_balances("101.64", "4.63", "1.5")
    fill("Search items for sale", "P5-GHEE-1000")
    activate("Add Phase 5 acceptance ghee to sale")
    fill("Quantity for Phase 5 acceptance ghee (pcs)", "1.000")
    fill("Tax (%)", "0")
    select_tender("UPI / card / split", "Split cash amount (₹)")
    fill("Split cash amount (₹)", "600.00")
    fill("Split customer credit amount (₹)", "400.00")
    # The same rule as the Phase 4 split: the credit part of a split needs a
    # customer the store has read back, not a typed reference.
    fill("Find credit customer", "native-customer-2")
    activate("Use customer native-customer-2")
    wait_enabled("Review sale")
    activate("Review sale")
    confirm_button = window.child_window(title="Confirm sale", control_type="Button", visible_only=False)
    confirm_button.wait("exists enabled", timeout=30)
    # Burst of repeated submit keys: the busy guard locks the UI and the native
    # layer replays one operation id, so this must stay exactly one invoice.
    activate("Confirm sale")
    send_keys("{ENTER}{ENTER}{SPACE}", pause=0.05)
    try:
        wait_until(30, 0.5, lambda: message_visible("Sale saved on this PC"))
    except Exception:
        texts = " | ".join(ui_texts())
        raise AssertionError(f"₹1,000.00 split sale did not save. Visible UI texts: {texts[:4000]}")
    thousand_id = saved_invoice_id()
    assert thousand_id not in (cash_id, credit_id, retail_invoice, split_id), "₹1,000.00 sale reused an existing invoice ID"
    # money() groups rupees en-IN style, so ₹100000 renders as ₹1,000.00.
    assert_saved_total("1,000.00")
    # The receipt must display the exact split: ₹600.00 cash + ₹400.00 credit
    # for customer native-customer-2.
    receipt_texts = "".join(
        control.window_text() for control in window.child_window(
            title="Sale saved on this PC", control_type="Group", visible_only=False
        ).descendants(control_type="Text")
    )
    assert "₹600.00" in receipt_texts, f"Receipt does not show the ₹600.00 cash part: {receipt_texts[:2000]}"
    assert "₹400.00" in receipt_texts, f"Receipt does not show the ₹400.00 credit part: {receipt_texts[:2000]}"
    assert "native-customer-2" in receipt_texts, "Receipt does not name the credit customer"
    # One invoice, one stock deduction: cash ₹101.64+₹600.00, credit
    # ₹4.63+₹400.00, rice stock untouched at 1.5 pcs (ghee went 2 → 1).
    assert_balances("701.64", "404.63", "1.5")
    window.capture_as_image().save(OUTPUT / "windows-thousand-split-sale.png")
    # Forced termination and relaunch of the installed app: the committed
    # ₹1,000.00 split sale survives exactly once (reinstall preservation is
    # asserted separately by the --verify-preserved run after reinstallation).
    stop()
    launch()
    activate_work_area("counter")
    assert saved_invoice_id() == thousand_id, "₹1,000.00 split sale changed after restart"
    assert_saved_total("1,000.00")
    assert_balances("701.64", "404.63", "1.5")
    window.capture_as_image().save(OUTPUT / "windows-thousand-split-reopened.png")
    print("Phase 5 installed-UI regression: ₹1,000.00 = ₹600.00 cash + ₹400.00 customer credit (100000/60000/40000 paise) through the packaged app under a burst of repeated submit keys produced exactly one invoice, a receipt showing ₹600.00 + ₹400.00 for native-customer-2, balances ₹701.64 cash / ₹404.63 credit / 1.5 pcs stock, and survived a forced restart; reinstall preservation is asserted by --verify-preserved.")
    print("Native retail release: real cash/UPI split, pending/unverified separation, explicit manual statement match, forced match receipt recovery, authorized return, cash refund, pending digital refund, atomic stock restoration, saved CA CSV and exact cashier variance passed.")
    # Phase 22: operate the full lifecycle through the installed release app.
    purchasing_started = time.monotonic()
    activate_work_area("suppliers")
    # Stage marker read by apps/desktop/check-purchasing-store.py. That audit is
    # scheduled with `if: always()` so a GUI failure cannot conceal a persisted
    # store defect — the inverse must also hold: a missing supplier row caused by
    # the GUI stopping short must not be reported as a store that lost data.
    # Safe to (re)write during the stage: no credential, key or input value is
    # recorded, only which step the installed UI had reached.
    mark_purchasing_stage("supplier-form")
    ensure_disclosure_open("Add supplier", "Supplier ID")
    # Both versions enable Save supplier only once the native list has loaded.
    # The 0.3.0 seed uses different status copy; wait for UIA readiness before typing.
    wait_enabled("Save supplier")
    fill("Supplier ID", "native-supplier-1")
    fill("Supplier name", "Native supplier")
    window.capture_as_image().save(OUTPUT / "windows-supplier-created.png")
    activate("Save supplier")
    wait_until(30, 0.5, lambda: message_visible("Supplier saved."))
    mark_purchasing_stage("supplier-saved")
    # Saving selects the new supplier, so the account section renders with the
    # archive toggle. Archive and restore it, both directions against the native store.
    activate("Archive supplier")
    wait_until(30, 0.5, lambda: message_visible("Supplier archived."))
    activate("Restore supplier")
    wait_until(30, 0.5, lambda: message_visible("Supplier restored."))
    window.capture_as_image().save(OUTPUT / "windows-suppliers.png")
    # Catalogue order changes when the mixed-tender fixture adds ghee.
    choose_item("Item", "Sample native rice")
    fill("Quantity", "2")
    fill("Unit cost (₹)", "100")
    activate("Create draft order")
    wait_until(30, 0.5, lambda: message_visible("Draft order created."))
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Draft"))
    wait_until(30, 0.5, lambda: message_visible("Sample native rice (NATIVE-RICE)"))
    activate("Submit for approval")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Awaiting approval"))
    activate("Approve order")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Approved"))
    fill("Good quantity received", "1")
    fill("Damaged within that quantity", "0.25")
    fill("Delivery challan / note reference", "NATIVE-PARTIAL")
    activate("Receive goods")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Partially received"))
    assert_closing_balance(7500)
    # Stock is deliberately NOT asserted from the UI here. Two runs
    # (43766147809, 43771459825) established that WebView2 exposes a product's
    # quantity as a bare number with no item name attached, and the saved-item
    # rows and the item dropdown split the name and the figure into separate
    # accessibility nodes. A rendered figure therefore cannot be attributed to
    # a product, and asserting one would be asserting that *some* item holds it.
    # Inventory reconciliation is instead read from the store by
    # check-purchasing-store.py, which sees the product row itself.
    # Restart and recovery in the middle of the lifecycle, before the invoice is
    # anchored to the receipt. The partially received order and the 75.00 it
    # accrued must both come back exactly once: a receipt replayed on reopen
    # would show 150.00, and a lost one would show nothing.
    #
    # The expected figures are the ones the product itself displayed before the
    # restart, not figures written down alongside this script. The authoritative
    # store audit asserts the exact values (7500 receipt, +500 variance, -3000
    # payment, -2500 return, +10000 remainder = 12500); this stage's job is the
    # restart, and pinning numbers here has already caught this report twice for
    # a figure that was never the product's.
    opening_balance = message_text("Supplier statement · closing balance ")
    assert opening_balance, "The supplier statement did not show a closing balance before the restart"
    # "Supplier statement · closing balance ₹75.00" -> 7500 paise. The supplier
    # is created by this run, so the figure is exactly the first receipt.
    parsed = re.search(r"closing balance ₹([\d,]+)\.(\d{2})", opening_balance)
    assert parsed, f"The closing balance was not a rupee figure: {opening_balance!r}"
    FIRST_RECEIPT_ACCRUAL = int(parsed.group(1).replace(",", "")) * 100 + int(parsed.group(2))
    stop()
    launch()
    activate_work_area("suppliers")
    open_register_row("Open supplier", "Native supplier", "native-supplier-1")
    wait_until(30, 0.5, lambda: message_visible(opening_balance))
    assert_closing_balance(FIRST_RECEIPT_ACCRUAL)
    activate("Open order PO-1")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Partially received"))
    window.capture_as_image().save(OUTPUT / "windows-purchasing-restart-partial.png")
    fill("Invoice reference", "NATIVE-INVOICE-1")
    fill("Invoice total (₹)", "80")
    activate("Record invoice")
    wait_until(30, 0.5, lambda: message_visible("Supplier invoice recorded."))
    wait_until(30, 0.5, lambda: message_visible("Supplier statement · closing balance ₹80.00"))
    fill("Amount (₹)", "30")
    fill("Payment reference", "NATIVE-BANK-PARTIAL")
    activate("Record payment")
    wait_until(30, 0.5, lambda: message_visible("Supplier statement · closing balance ₹50.00"))
    select_goods_receipt()
    fill("Quantity to return", "0.25")
    fill("Reason for the return", "Native accepted-stock return")
    activate("Record return")
    wait_until(30, 0.5, lambda: message_visible("Return recorded for ₹25.00"))
    wait_until(30, 0.5, lambda: message_visible("Supplier statement · closing balance ₹25.00"))
    fill("Good quantity received", "1")
    fill("Delivery challan / note reference", "NATIVE-REMAINDER")
    activate("Receive goods")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Received"))
    assert_closing_balance(12500)
    activate("Close order")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Closed"))
    window.capture_as_image().save(OUTPUT / "windows-purchasing-lifecycle.png")
    stop()
    launch()
    activate_work_area("suppliers")
    open_register_row("Open supplier", "Native supplier", "native-supplier-1")
    wait_until(30, 0.5, lambda: message_visible("Supplier statement · closing balance ₹125.00"))
    activate("Open order PO-1")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Closed"))
    window.capture_as_image().save(OUTPUT / "windows-purchasing-reopened.png")
    # Export and restore the actual purchasing records through the OS pickers.
    activate_work_area("settings")
    attach_backup_controls()
    purchasing_backup, backup_id, digest = export_backup(
        Path(os.environ["TEMP"]) / ("purchasing-" + str(uuid4()) + ".sorniobackup"))
    (OUTPUT / "purchasing-backup-receipt.json").write_text(json.dumps({
        "path": str(purchasing_backup), "backupId": backup_id, "sha256": digest,
    }) + "\n", encoding="utf-8")
    activate_work_area("suppliers")
    open_register_row("Open supplier", "Native supplier", "native-supplier-1")
    activate("Open order PO-1")
    fill("Amount (₹)", "20")
    fill("Payment reference", "NATIVE-AFTER-BACKUP")
    activate("Record payment")
    wait_until(30, 0.5, lambda: message_visible("Supplier statement · closing balance ₹105.00"))
    # Full settlement: pay the whole remaining 105.00 and require the payable to
    # reach exactly zero through the installed app. The restore below returns the
    # workspace to the 125.00 snapshot, so the later preserved-data stage still
    # sees a live payable.
    fill("Amount (₹)", "105")
    fill("Payment reference", "NATIVE-SETTLE-IN-FULL")
    activate("Record payment")
    assert_closing_balance(0)
    window.capture_as_image().save(OUTPUT / "windows-purchasing-settled.png")
    activate_work_area("settings")
    activate("Choose encrypted backup…")
    pick_native_file("Choose encrypted Sornio backup", purchasing_backup, mode="open")
    fill("Current Owner password", PASSWORD)
    fill("Recovery passphrase", recovery_secret)
    fill("Original Owner password from backup", PASSWORD)
    activate("Verify and preview backup")
    wait_until(60, 0.5, lambda: message_visible("Backup verified. Re-enter the passwords"))
    phrase_titles = [control.window_text() for control in ui_descendants(control_type="Edit")
                     if re.match(r"^Type RESTORE [a-f0-9]{12} to restore$", control.window_text())]
    assert len(phrase_titles) == 1
    phrase_title = phrase_titles[0]
    phrase = re.match(r"^Type (RESTORE [a-f0-9]{12}) to restore$", phrase_title).group(1)
    fill("Current Owner password", PASSWORD)
    fill("Recovery passphrase", recovery_secret)
    fill("Original Owner password from backup", PASSWORD)
    fill(phrase_title, phrase)
    activate("Create safety backup and restore")
    assert_locked()
    enter_password()
    activate_work_area("suppliers")
    open_register_row("Open supplier", "Native supplier", "native-supplier-1")
    wait_until(30, 0.5, lambda: message_visible("Supplier statement · closing balance ₹125.00"))
    activate("Open order PO-1")
    wait_until(30, 0.5, lambda: message_visible("PO-1 · Closed"))
    window.capture_as_image().save(OUTPUT / "windows-purchasing-restored.png")
    mark_purchasing_stage("complete")
    (OUTPUT / "purchasing-installed-result.json").write_text(json.dumps({
        # GITHUB_SHA on a pull_request event is the synthetic merge commit, which
        # names no tree that can be checked out. The workflow passes the real head
        # commit as SORNIO_ACCEPTANCE_SOURCE_SHA; prefer it, and keep the merge
        # commit visible under its own key so the two can never be confused.
        "result": "PASS",
        "source_commit": os.environ.get("SORNIO_ACCEPTANCE_SOURCE_SHA") or os.environ.get("GITHUB_SHA"),
        "merge_commit": os.environ.get("GITHUB_SHA"),
        "executable": str(EXE), "environment": "installed Windows release application; UIA keyboard; outbound blocked",
        "duration_seconds": time.monotonic() - purchasing_started,
        "dataset": {"suppliers": 1, "purchase_orders": 1, "receipts": 2, "invoices": 1, "payments": 1, "returns": 1},
        "scenarios_executed": [
            "supplier creation, archive and restore",
            "purchase order creation, submit, approve",
            "partial receiving with damaged quantity excluded from stock and payable",
            "forced restart immediately after partial receiving, recovered exactly once",
            "supplier invoice anchored to the receipt with the variance booked",
            "supplier partial payment",
            "supplier return reducing both the payable and available stock",
            "full receiving completing the order",
            "order close",
            "payable settled to exactly zero and then restored from the encrypted backup",
            "Assamese UI localization: language selection, native restart persistence, Bengali-digit receipt rendering, Latin editable quantities",
        ],
        "financial_reconciliation": "7500 receipt + 500 invoice variance - 3000 bank payment - 2500 return + 10000 receipt = 12500 paise; preserved after a forced restart in the middle of the lifecycle; then 2000 paid (10500) and a further 10500 settled it to 0, and the encrypted backup restored 12500",
        "inventory_reconciliation": "1.5 pcs + 0.75 accepted of a 1.0 receipt (0.25 damaged) - 0.25 returned + 1.0 remainder = 3 pcs, checked by the independent persisted-store audit",
        "assertion_style": "rendered product state from the installed binary; independently re-read from the encrypted workspace by apps/desktop/check-purchasing-store.py",
        "limitations": "unsigned engineering installer; same-version reinstall checked by the separate preserved-data stage; no physical printer, scanner or power-loss coverage"
    }, indent=2) + "\n", encoding="utf-8")
    print("Phase 22 installed purchasing lifecycle passed: 12500-paise payable settled to zero and restored; a forced restart mid-lifecycle recovered the partial receipt exactly once.")
    print("Native Windows release: offline password setup, two saves, restore, lock/unlock, forced termination, wrong-password refusal, fractional item/stock saves, overselling and missing-credit-reference guards, review cancellation, real cash/credit checkout, committed receipt UUIDs/totals, ledger balances, deductions, receipt recovery, durable acknowledgement, owner staff creation, cashier restrictions/sale, role changes, disabled-account refusal, customer creation/phone lookup, partial and full cash collection, forced repayment receipt recovery, ledger balances and native printable statement passed.")
except Exception:
    traceback.print_exc()
    # Bounded diagnostic evidence for the failing action (Task 22D). Records
    # identity and state only: process, window class, owner, foreground, which
    # windows were visible, and whether a requested path appeared on disk.
    # No passphrase, key, token or typed input value is written.
    try:
        diagnostic = {
            "sourceCommit": os.environ.get("SORNIO_ACCEPTANCE_SOURCE_SHA") or os.environ.get("GITHUB_SHA"),
            "capturedAt": datetime.now(timezone.utc).isoformat(),
            "error": type(sys.exc_info()[1]).__name__ if sys.exc_info()[1] else "",
            "message": str(sys.exc_info()[1])[:2000] if sys.exc_info()[1] else "",
            "applicationPid": getattr(app, "process", None),
            "exe": str(EXE),
            "windows": [native_dialog.describe_window(candidate)
                        for candidate in list(Desktop(backend="uia").windows())[:40]],
            "foreground": native_dialog.foreground_window(Desktop(backend="uia")),
        }
        (OUTPUT / "native-diagnostic.json").write_text(
            json.dumps(diagnostic, indent=2, default=str) + "\n", encoding="utf-8")
        print("::error::native diagnostic wrote identity and window state (no input values)")
    except Exception as diagnostic_error:
        print("Could not capture native diagnostics:", type(diagnostic_error).__name__)
    if window is not None:
        try:
            window.capture_as_image().save(OUTPUT / "windows-local-failure.png")
            # The visible copy is what a stale assertion turns on: the check
            # waits for one product string and the app shows another. Record
            # the labels and paragraphs that were on screen, never input
            # values, and mask long digit runs so a phone number cannot reach
            # a log.
            labels = visible_product_labels()
            (OUTPUT / "windows-local-failure-labels.txt").write_text(
                "\n".join(labels), encoding="utf-8"
            )
            print("Visible product copy at the moment of failure:")
            for label in labels[:160]:
                print("   ", label)
        except Exception as capture_error:
            print("Could not capture the failing native window:", type(capture_error).__name__)
    raise
finally:
    stop()
