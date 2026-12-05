"""Deterministic wrong-password refusal for the installed-app acceptance harness.

The first restart after a fresh process launch previously timed out waiting for
the wrong-password refusal (check-native.py launch, job 144260752129): the Unlock
button was focused and enabled, yet the synthetic SPACE that submits the form was
occasionally dropped by a WebView that had not finished wiring its input handlers,
so no native authentication response was ever rendered. A single opaque
``wait_until`` could not say which of the four very different things happened.

This module makes the submission observable and separates the failure modes:

  * account-initialization  — the Account name field is not the expected account;
  * readiness               — the password never enabled the Unlock button;
  * submission-not-started  — the keypress never began a submission (focus race);
  * submission-stuck        — a submission began but no response was rendered;
  * native-auth-error       — the native layer answered with a different message;
  * wrong-password-accepted — the workspace unlocked on a wrong password (a
                              security failure, never tolerated).

It never reads or logs a password value. The only control value it reads is the
Account name, which is not a secret. When the button press demonstrably did not
start a submission it performs ONE verified fallback — Enter in the password
field, the same implicit form submission a cashier uses — and records that it did
so. It does not sleep arbitrarily and does not loop blindly.
"""

REFUSAL = "That password did not unlock this workspace."
IDLE_BUTTON = "Unlock workspace"


class WrongPasswordFailure(AssertionError):
    """The wrong-password refusal was not observed; ``diagnostic`` says why."""

    def __init__(self, mode, diagnostic):
        self.mode = mode
        self.diagnostic = diagnostic
        super().__init__(
            f"Wrong-password refusal not observed ({mode}). "
            f"See native-auth-diagnostic.json for the non-sensitive state."
        )


def expect_wrong_password_refusal(
    *,
    account,
    wrong_password,
    read_account,
    fill_password,
    button_state,
    activate_button,
    submit_via_password,
    refusal_visible,
    alert_text,
    unlocked,
    poll,
    record=None,
):
    """Drive a genuine wrong-password attempt and assert the native refusal.

    ``poll(timeout, interval, predicate)`` returns True when the predicate became
    true within the timeout and False otherwise (the caller wraps pywinauto's
    wait_until). Every other argument is a small adapter over the real UIA UI; the
    regression test supplies fakes. ``record`` (optional) persists the diagnostic
    dict before this function returns or raises, so a failed run keeps evidence.
    """
    diagnostic = {
        "expectedAccount": account,
        "observedAccount": None,
        "readiness": None,
        "refillUsed": False,
        "submissionStarted": False,
        "fallbackUsed": False,
        "buttonBeforeActivate": None,
        "buttonAfterActivate": None,
        "alertText": None,
        "unlocked": False,
        "result": "in-progress",
    }

    def finish(mode):
        diagnostic["result"] = mode
        diagnostic["alertText"] = _safe(alert_text)
        diagnostic["unlocked"] = _safe(unlocked, default=False)
        diagnostic["buttonAfterActivate"] = _safe(button_state)
        if record is not None:
            record(diagnostic)
        if mode == "refused":
            return diagnostic
        raise WrongPasswordFailure(mode, diagnostic)

    # 1. Account initialization. The wrong-password attempt relies on the account
    #    field already naming the original owner; verify it rather than assume it.
    observed_account = _safe(read_account)
    diagnostic["observedAccount"] = observed_account
    if observed_account != account:
        return finish("account-initialization")

    # 2. Type the wrong password and wait for the button to become enabled. An
    #    enabled Unlock button is the product's own proof the password state was
    #    set, i.e. the form is ready to submit. A freshly loaded WebView can drop
    #    the fill keystroke before its input handlers are wired, leaving the field
    #    empty and the button disabled; if so, re-enter the password once (the
    #    same retyping a cashier does) and re-check. The enabled button — never a
    #    read password value — is the verification.
    fill_password(wrong_password)
    ready = poll(15, 0.2, lambda: _safe(button_state, default={}).get("enabled", False))
    if not ready:
        diagnostic["refillUsed"] = True
        fill_password(wrong_password)
        ready = poll(15, 0.2, lambda: _safe(button_state, default={}).get("enabled", False))
    diagnostic["readiness"] = bool(ready)
    diagnostic["buttonBeforeActivate"] = _safe(button_state)
    if not ready:
        return finish("readiness")

    # 3. Activate the button and observe whether a submission actually begins.
    #    A focus failure here is not fatal: it falls through to the verified
    #    fallback and, failing that, the submission-not-started classification.
    _safe(activate_button)

    def submitted_or_terminal():
        state = _safe(button_state, default={})
        if state.get("text") and state.get("text") != IDLE_BUTTON:
            return True
        if state.get("exists") and not state.get("enabled", True):
            return True
        return _safe(refusal_visible, default=False) or _safe(alert_text) is not None \
            or _safe(unlocked, default=False)

    started = poll(10, 0.1, submitted_or_terminal)
    diagnostic["submissionStarted"] = bool(started)
    if not started:
        # The press demonstrably did not begin a submission. Use the genuine
        # implicit-submission gesture once, and record that the fallback was used.
        diagnostic["fallbackUsed"] = True
        _safe(submit_via_password)
        started = poll(10, 0.1, submitted_or_terminal)
        diagnostic["submissionStarted"] = bool(started)

    # 4. Wait for the specific native refusal, then classify any other outcome.
    if poll(30, 0.5, refusal_visible):
        return finish("refused")
    if _safe(unlocked, default=False):
        return finish("wrong-password-accepted")
    if _safe(alert_text) is not None:
        return finish("native-auth-error")
    state = _safe(button_state, default={})
    if state.get("text") == "Opening…" or (state.get("exists") and not state.get("enabled", True)):
        return finish("submission-stuck")
    return finish("submission-not-started")


def _safe(fn, default=None):
    try:
        return fn()
    except Exception:
        return default
