"""Bounded UIA focus attempts for the installed-app acceptance harness.

No control values are included in diagnostics: controls may contain secrets.
"""

import time


def _resolve(window, title, control_type):
    # Re-resolve the UIA wrapper: a WebView re-render may replace its element.
    control = window.child_window(title=title, control_type=control_type,
                                  visible_only=False).wrapper_object()
    info = control.element_info
    if info.name != title or info.control_type != control_type:
        raise RuntimeError("resolved control identity changed")
    return control


def focus_control(window, title, control_type, send_tab, labels, max_tabs=600):
    target = window.child_window(title=title, control_type=control_type, visible_only=False)
    target.wait("exists", timeout=45)
    window.set_focus()
    errors = []

    def resolve():
        return _resolve(window, title, control_type)

    def ready(control):
        return control.is_visible() and control.is_enabled()

    for _ in range(3):
        try:
            control = resolve()
            if ready(control):
                control.set_focus()
                # Re-resolve after SetFocus because that operation may trigger a render.
                control = resolve()
                if ready(control) and control.has_keyboard_focus():
                    return control
        except Exception as error:
            errors.append(type(error).__name__)

    # A native pointer click can bring an exposed WebView edit into focus.
    # Limit this to edits: clicking a button here would run its action twice.
    if control_type == "Edit":
        try:
            control = resolve()
            if ready(control):
                control.click_input()
                control = resolve()
                if ready(control) and control.has_keyboard_focus():
                    return control
        except Exception as error:
            errors.append(type(error).__name__)

    for _ in range(max_tabs):
        try:
            control = resolve()
            if ready(control) and control.has_keyboard_focus():
                return control
        except Exception as error:
            errors.append(type(error).__name__)
        send_tab()

    try:
        control = resolve()
        state = (f"visible={control.is_visible()} enabled={control.is_enabled()} "
                 f"keyboard_focus={control.has_keyboard_focus()}")
    except Exception as error:
        state = f"unavailable={type(error).__name__}"
    try:
        foreground = window.is_active()
    except Exception:
        foreground = "unknown"
    try:
        hint = " | ".join(labels()[:80])[:2000]
    except Exception:
        hint = "unavailable"
    raise AssertionError(
        f"Keyboard focus did not reach {control_type}: {title} after {max_tabs} tabs. "
        f"target {state}; application_active={foreground}; "
        f"UIA exception types={sorted(set(errors))}; visible product copy: {hint}"
    )


def wait_for_edit_value(window, title, control_type, expected, timeout=30.0, interval=0.25):
    """Poll a freshly resolved edit until its value equals ``expected``.

    WebView2's UIA tree can lag the DOM by a render cycle after synthetic
    keystrokes, and a re-render may replace the element an earlier wrapper
    points at; reading one pre-typing wrapper exactly once therefore races
    the render it just caused (the installed Assamese quantity acceptance
    failed this way on runners where the lag won). Re-resolving on every
    poll -- the discipline focus_control already applies after SetFocus --
    makes the observation deterministic without changing the pass criterion:
    the caller still asserts exact equality on the returned value, so a
    value that never becomes ``expected`` (for example localized digits in
    an editable field) still fails closed after the bounded wait. Returns
    the last observed value, or None if it was never readable. No value is
    logged; callers compare locally.
    """
    deadline = time.monotonic() + timeout
    observed = None
    while True:
        try:
            observed = _resolve(window, title, control_type).get_value()
        except Exception:
            pass
        if observed == expected:
            return observed
        if time.monotonic() >= deadline:
            return observed
        time.sleep(interval)
