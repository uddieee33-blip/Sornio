"""Regression tests for the installed-app wrong-password refusal state machine.

These run on any machine (no Windows, no pywinauto): a fake UIA surface models
the exact failure the hosted runner hit — a focused, enabled Unlock button whose
submit keypress was dropped — plus the other distinguishable outcomes. They also
pin the non-sensitive-evidence contract: no password value may reach the record.
"""
import unittest

import native_auth


class FakeUI:
    """A deterministic model of the locked workspace's observable UIA state."""

    def __init__(self, *, account="owner", drop_button_press=False,
                 native_error=None, accept_wrong=False, never_ready=False,
                 stuck=False, fallback_fails=False, drop_first_fill=False):
        self.account_value = account
        self.drop_button_press = drop_button_press
        self.native_error = native_error
        self.accept_wrong = accept_wrong
        self.never_ready = never_ready
        self.stuck = stuck
        self.fallback_fails = fallback_fails
        self.drop_first_fill = drop_first_fill
        self.fills = 0
        self.password = None
        self.button = {"exists": True, "enabled": False, "text": native_auth.IDLE_BUTTON}
        self.alert = None
        self.unlocked_flag = False
        self.submitting = False
        self.countdown = 0
        self.activations = 0
        self.fallbacks = 0

    # adapters -----------------------------------------------------------------
    def read_account(self):
        return self.account_value

    def fill_password(self, text):
        self.password = text
        self.fills += 1
        if self.never_ready:
            return
        if self.drop_first_fill and self.fills == 1:
            return  # the first fill keystroke was dropped; the button stays disabled
        self.button["enabled"] = True

    def button_state(self):
        return dict(self.button)

    def _begin_submission(self):
        self.submitting = True
        self.button = {"exists": True, "enabled": False, "text": "Opening…"}
        self.countdown = 3

    def activate_button(self):
        self.activations += 1
        if not self.drop_button_press:
            self._begin_submission()

    def submit_via_password(self):
        self.fallbacks += 1
        if not self.fallback_fails:
            self._begin_submission()

    def refusal_visible(self):
        return self.alert == native_auth.REFUSAL

    def alert_text(self):
        return self.alert

    def unlocked(self):
        return self.unlocked_flag

    # simulated asynchronous native response -----------------------------------
    def tick(self):
        if not self.submitting:
            return
        if self.stuck:
            return  # a submission that never renders a response
        self.countdown -= 1
        if self.countdown <= 0:
            self.submitting = False
            self.button = {"exists": True, "enabled": True, "text": native_auth.IDLE_BUTTON}
            if self.accept_wrong:
                self.unlocked_flag = True
            elif self.native_error:
                self.alert = self.native_error
            else:
                self.alert = native_auth.REFUSAL

    def poll(self, timeout, interval, predicate):
        for _ in range(max(1, int(timeout / interval))):
            if predicate():
                return True
            self.tick()
        return bool(predicate())

    def run(self, wrong_password="WrongReviewPassword"):
        self.recorded = None
        return native_auth.expect_wrong_password_refusal(
            account="owner",
            wrong_password=wrong_password,
            read_account=self.read_account,
            fill_password=self.fill_password,
            button_state=self.button_state,
            activate_button=self.activate_button,
            submit_via_password=self.submit_via_password,
            refusal_visible=self.refusal_visible,
            alert_text=self.alert_text,
            unlocked=self.unlocked,
            poll=self.poll,
            record=lambda d: setattr(self, "recorded", dict(d)),
        )


class WrongPasswordRefusal(unittest.TestCase):
    def test_genuine_refusal_without_fallback(self):
        ui = FakeUI()
        diag = ui.run()
        self.assertEqual(diag["result"], "refused")
        self.assertFalse(diag["fallbackUsed"])
        self.assertFalse(diag["refillUsed"])
        self.assertTrue(diag["submissionStarted"])
        self.assertEqual(ui.fills, 1)
        self.assertEqual(ui.activations, 1)
        self.assertEqual(ui.fallbacks, 0)
        self.assertEqual(ui.recorded["result"], "refused")

    def test_dropped_password_fill_is_reentered_once(self):
        # The hosted readiness failure: the gate is rendered and the account is
        # correct, but the first password fill keystroke was dropped so the Unlock
        # button never enabled. One verified re-entry recovers it; the wrong
        # password is still refused (no bypass).
        ui = FakeUI(drop_first_fill=True)
        diag = ui.run()
        self.assertEqual(diag["result"], "refused")
        self.assertTrue(diag["refillUsed"])
        self.assertTrue(diag["readiness"])
        self.assertEqual(ui.fills, 2)
        self.assertEqual(ui.recorded["result"], "refused")

    def test_dropped_button_press_uses_one_verified_fallback(self):
        ui = FakeUI(drop_button_press=True)
        diag = ui.run()
        self.assertEqual(diag["result"], "refused")
        self.assertTrue(diag["fallbackUsed"])
        self.assertEqual(ui.activations, 1)
        self.assertEqual(ui.fallbacks, 1)

    def test_account_initialization_failure_is_named(self):
        ui = FakeUI(account="someone-else")
        with self.assertRaises(native_auth.WrongPasswordFailure) as ctx:
            ui.run()
        self.assertEqual(ctx.exception.mode, "account-initialization")
        self.assertEqual(ui.recorded["observedAccount"], "someone-else")

    def test_readiness_failure_is_named(self):
        ui = FakeUI(never_ready=True)
        with self.assertRaises(native_auth.WrongPasswordFailure) as ctx:
            ui.run()
        self.assertEqual(ctx.exception.mode, "readiness")

    def test_different_native_error_is_named_not_masked(self):
        ui = FakeUI(native_error="Too many attempts. Wait 60 seconds before trying again.")
        with self.assertRaises(native_auth.WrongPasswordFailure) as ctx:
            ui.run()
        self.assertEqual(ctx.exception.mode, "native-auth-error")
        self.assertIn("Too many attempts", ui.recorded["alertText"])

    def test_wrong_password_accepted_is_a_security_failure(self):
        ui = FakeUI(accept_wrong=True)
        with self.assertRaises(native_auth.WrongPasswordFailure) as ctx:
            ui.run()
        self.assertEqual(ctx.exception.mode, "wrong-password-accepted")

    def test_stuck_submission_is_named(self):
        ui = FakeUI(stuck=True)
        with self.assertRaises(native_auth.WrongPasswordFailure) as ctx:
            ui.run()
        self.assertEqual(ctx.exception.mode, "submission-stuck")

    def test_submission_never_started_even_with_fallback_is_named(self):
        ui = FakeUI(drop_button_press=True, fallback_fails=True)
        with self.assertRaises(native_auth.WrongPasswordFailure) as ctx:
            ui.run()
        self.assertEqual(ctx.exception.mode, "submission-not-started")
        self.assertTrue(ui.recorded["fallbackUsed"])

    def test_no_password_value_reaches_the_evidence(self):
        secret = "WrongReviewPassword-SECRET-123"
        for kwargs in ({}, {"drop_button_press": True}, {"native_error": "rate_limited"},
                       {"accept_wrong": True}, {"stuck": True}, {"never_ready": True},
                       {"drop_first_fill": True}):
            ui = FakeUI(**kwargs)
            try:
                ui.run(wrong_password=secret)
            except native_auth.WrongPasswordFailure:
                pass
            blob = repr(ui.recorded)
            self.assertNotIn(secret, blob, f"password leaked into evidence for {kwargs}")
            self.assertNotIn("password", {k.lower() for k in ui.recorded} & {"password"})


if __name__ == "__main__":
    unittest.main()
