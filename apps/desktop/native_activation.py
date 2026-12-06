"""UIA accessibility action for a real native WebView2 button.

This module knows nothing about product state; installed-app acceptance must
still prove the expected OS dialog, on-disk encrypted output and store data.
"""


class InvocationUnavailable(RuntimeError):
    """UIA cannot invoke this button; caller may use a keyboard fallback."""


def invoke_button(control):
    """Request a genuine UIA Invoke only for a visible, enabled control.

    The control's InvokePattern is an accessibility interface exposed by the
    installed application, not a direct API into Sornio's business logic.
    """
    if not control.is_visible() or not control.is_enabled():
        raise InvocationUnavailable("button is not visible and enabled")
    try:
        pattern = control.iface_invoke
        if pattern is None:
            raise InvocationUnavailable("UIA Invoke pattern is absent")
        pattern.Invoke()
    except InvocationUnavailable:
        raise
    except Exception as exc:
        raise InvocationUnavailable(f"UIA Invoke failed: {type(exc).__name__}") from exc


# UIA ExpandCollapseState constants (MSAA/UIA core): LeafNode controls (ordinary
# buttons) do not expand; Collapsed/PartiallyExpanded controls accept Expand().
_EXPANDED = 1
_LEAF_NODE = 3


def expand_disclosure(control):
    """Expand a <summary> disclosure via UIA ExpandCollapsePattern.

    Returns True when the control exposes an expandable disclosure pattern,
    False when it is an ordinary button/LeafNode (caller should use keyboard).
    WebView2 exposes both Invoke and ExpandCollapse on <summary>, and Invoke()
    can return successfully without toggling the underlying <details> element.
    """
    if not control.is_visible() or not control.is_enabled():
        raise InvocationUnavailable("disclosure is not visible and enabled")
    try:
        pattern = control.iface_expand_collapse
        if pattern is None:
            return False
        state = pattern.CurrentExpandCollapseState
        if state == _LEAF_NODE:
            return False
        if state != _EXPANDED:
            pattern.Expand()
        return True
    except InvocationUnavailable:
        raise
    except Exception:
        return False


def open_disclosure(resolve_control, is_revealed, focus_and_space, attempts=4):
    """Open a native <details> disclosure and verify its content appeared.

    `resolve_control()` returns the current UIA wrapper (re-resolved each
    attempt because a WebView re-render invalidates stale elements).
    `is_revealed()` returns True only once the disclosed child is visible.
    `focus_and_space()` focuses the summary and sends SPACE.

    Never returns until `is_revealed()` is True, so a silently ignored Invoke
    or dropped keystroke cannot slip through to a 45-second downstream timeout.
    """
    if is_revealed():
        return "already open"
    errors = []
    for _ in range(attempts):
        try:
            if expand_disclosure(resolve_control()) and is_revealed():
                return "UIA Expand"
        except Exception as error:
            errors.append(type(error).__name__)
        if is_revealed():
            return "UIA Expand"
        try:
            focus_and_space()
        except Exception as error:
            errors.append(type(error).__name__)
        if is_revealed():
            return "keyboard Space"
    raise AssertionError(
        f"Disclosure did not reveal its content after {attempts} attempts; "
        f"exception types={sorted(set(errors))}"
    )


# MSAA STATE_SYSTEM_CHECKED on IAccessible.get_accState / LegacyIAccessible.State.
STATE_SYSTEM_CHECKED = 0x10


def radio_is_selected(control) -> bool:
    """Read a WebView2 <input type="radio"> checked state across UIA providers.

    Chromium exposes radio checkedness through TogglePattern or
    SelectionItemPattern depending on grouping, and always through
    LegacyIAccessible (MSAA STATE_SYSTEM_CHECKED). Querying only one pattern
    raises NoPatternInterfaceError/COMError on the others and previously looked
    identical to an unchecked radio. Unsupported patterns are skipped; a
    supported pattern reporting unchecked returns False unless another
    supported pattern reports checked.
    """
    probes = (
        lambda: control.get_toggle_state() == 1,
        lambda: bool(control.iface_selection_item.IsSelected),
        lambda: bool(control.iface_legacy_accessible.State & STATE_SYSTEM_CHECKED),
    )
    for probe in probes:
        try:
            if probe():
                return True
        except Exception:
            continue
    return False
