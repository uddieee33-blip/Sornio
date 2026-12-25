import unittest
from types import SimpleNamespace

import native_focus


class Control:
    def __init__(self, focused=False, stale=False, value=None, value_raises=False):
        self.element_info = SimpleNamespace(name="Workspace note", control_type="Edit")
        self.focused = focused
        self.stale = stale
        self.value = value
        self.value_raises = value_raises

    def is_visible(self):
        if self.stale:
            raise RuntimeError("stale wrapper")
        return True

    def is_enabled(self): return True
    def set_focus(self): pass
    def click_input(self): pass
    def has_keyboard_focus(self): return self.focused

    def get_value(self):
        if self.value_raises:
            raise RuntimeError("value pattern unavailable")
        return self.value


class Window:
    def __init__(self, controls):
        self.controls = iter(controls)
        self.last = None
        self.resolves = 0

    def child_window(self, **kwargs): return self
    def wait(self, *args, **kwargs): pass
    def set_focus(self): pass
    def is_active(self): return True
    def wrapper_object(self):
        self.resolves += 1
        self.last = next(self.controls, self.last)
        return self.last


class FocusTests(unittest.TestCase):
    def test_refetches_after_stale_wrapper(self):
        fresh = Control(focused=True)
        window = Window([Control(stale=True), fresh, fresh])
        self.assertIs(native_focus.focus_control(window, "Workspace note", "Edit", lambda: None, lambda: []), fresh)

    def test_does_not_treat_set_focus_as_success(self):
        unfocused, focused = Control(), Control(focused=True)
        window = Window([unfocused] * 9 + [focused])
        tabs = []
        result = native_focus.focus_control(window, "Workspace note", "Edit", lambda: tabs.append(1), lambda: [], max_tabs=2)
        self.assertIs(result, focused)
        self.assertEqual(tabs, [1])

    def test_edit_pointer_fallback_verifies_focus(self):
        unfocused = Control()
        focused = Control(focused=True)
        clicked = []
        unfocused.click_input = lambda: clicked.append(True)
        window = Window([unfocused] * 7 + [focused])
        result = native_focus.focus_control(window, "Workspace note", "Edit", lambda: self.fail("unexpected Tab"), lambda: [])
        self.assertIs(result, focused)
        self.assertEqual(clicked, [True])

    def test_wrong_identity_fails_closed(self):
        wrong = Control(focused=True)
        wrong.element_info.name = "Another control"
        with self.assertRaisesRegex(AssertionError, "RuntimeError"):
            native_focus.focus_control(Window([wrong]), "Workspace note", "Edit", lambda: None, lambda: [], max_tabs=1)


class ValueWaitTests(unittest.TestCase):
    def test_waits_past_stale_reads_for_the_typed_value(self):
        window = Window([Control(value="১"), Control(value="1.25"), Control(value="1.250")])
        observed = native_focus.wait_for_edit_value(
            window, "Workspace note", "Edit", "1.250", timeout=5, interval=0.01)
        self.assertEqual(observed, "1.250")
        self.assertGreaterEqual(window.resolves, 3)

    def test_returns_last_observed_when_value_never_matches(self):
        window = Window([Control(value="১.")])
        observed = native_focus.wait_for_edit_value(
            window, "Workspace note", "Edit", "1.250", timeout=0.15, interval=0.05)
        self.assertEqual(observed, "১.")

    def test_retries_after_transient_value_errors(self):
        window = Window([Control(value_raises=True), Control(value="1.250")])
        observed = native_focus.wait_for_edit_value(
            window, "Workspace note", "Edit", "1.250", timeout=5, interval=0.01)
        self.assertEqual(observed, "1.250")

    def test_wrong_identity_is_never_accepted_as_the_target(self):
        wrong = Control(value="1.250")
        wrong.element_info.name = "Another control"
        window = Window([wrong, Control(value="1.250")])
        observed = native_focus.wait_for_edit_value(
            window, "Workspace note", "Edit", "1.250", timeout=5, interval=0.01)
        self.assertEqual(observed, "1.250")
        self.assertEqual(window.resolves, 2)


if __name__ == "__main__":
    unittest.main()
