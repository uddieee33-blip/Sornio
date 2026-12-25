"""Platform-independent tests for native_activation UIA disclosure handling."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import native_activation as na  # noqa: E402


class FakePattern:
    def __init__(self, state=0, on_expand=None):
        self.CurrentExpandCollapseState = state
        self.expands = 0
        self._on_expand = on_expand

    def Expand(self):
        self.expands += 1
        if self._on_expand:
            self._on_expand()


class FakeControl:
    def __init__(self, pattern, visible=True, enabled=True):
        self.iface_expand_collapse = pattern
        self._visible = visible
        self._enabled = enabled

    def is_visible(self):
        return self._visible

    def is_enabled(self):
        return self._enabled


class DisclosureTests(unittest.TestCase):
    def test_ordinary_leaf_button_returns_false_without_expanding(self):
        pattern = FakePattern(state=3)
        self.assertFalse(na.expand_disclosure(FakeControl(pattern)))
        self.assertEqual(pattern.expands, 0)

    def test_missing_pattern_returns_false(self):
        self.assertFalse(na.expand_disclosure(FakeControl(None)))

    def test_invisible_disclosure_raises_invocation_unavailable(self):
        with self.assertRaises(na.InvocationUnavailable):
            na.expand_disclosure(FakeControl(FakePattern(0), visible=False))

    def test_collapsed_summary_expands_via_uia(self):
        state = {"revealed": False}

        def expand():
            state["revealed"] = True

        pattern = FakePattern(0, on_expand=expand)
        spaces = []
        result = na.open_disclosure(
            lambda: FakeControl(pattern),
            lambda: state["revealed"],
            lambda: spaces.append("SPACE"),
        )
        self.assertEqual(result, "UIA Expand")
        self.assertEqual(pattern.expands, 1)
        self.assertEqual(spaces, [])

    def test_noop_expand_falls_back_to_keyboard_space(self):
        # Reproduces the PR #218 Windows failure: WebView2 accepted the UIA
        # action on <summary> without opening <details>; SPACE must be tried and
        # the revealed child verified before returning.
        state = {"revealed": False}
        pattern = FakePattern(0)  # Expand() does nothing

        def space():
            spaces.append("SPACE")
            state["revealed"] = True

        spaces = []
        result = na.open_disclosure(
            lambda: FakeControl(pattern),
            lambda: state["revealed"],
            space,
        )
        self.assertEqual(result, "keyboard Space")
        self.assertEqual(spaces, ["SPACE"])

    def test_dropped_first_space_is_retried_until_revealed(self):
        state = {"revealed": False}
        spaces = []

        def space():
            spaces.append("SPACE")
            if len(spaces) == 2:
                state["revealed"] = True

        result = na.open_disclosure(
            lambda: FakeControl(None),
            lambda: state["revealed"],
            space,
        )
        self.assertEqual(result, "keyboard Space")
        self.assertEqual(len(spaces), 2)

    def test_never_revealed_raises_instead_of_silently_passing(self):
        with self.assertRaises(AssertionError):
            na.open_disclosure(
                lambda: FakeControl(None),
                lambda: False,
                lambda: None,
                attempts=2,
            )

    def test_already_open_disclosure_is_untouched(self):
        spaces = []
        result = na.open_disclosure(
            lambda: self.fail("must not resolve when already open"),
            lambda: True,
            lambda: spaces.append("SPACE"),
        )
        self.assertEqual(result, "already open")
        self.assertEqual(spaces, [])


if __name__ == "__main__":
    unittest.main()


class AppearanceLuminanceTests(unittest.TestCase):
    def test_obsidian_graphite_and_accent_soft_classify_dark(self):
        import native_appearance as nap
        for rgb in [(11, 13, 16), (26, 30, 37), (35, 47, 78)]:
            luma = nap.median_luminance([rgb] * 9 + [(230, 235, 245)])
            self.assertLess(luma, 90)
            self.assertEqual(nap.classify_luminance(luma), "dark")

    def test_porcelain_and_white_classify_light(self):
        import native_appearance as nap
        for rgb in [(245, 246, 248), (255, 255, 255), (233, 237, 255)]:
            self.assertEqual(nap.classify_luminance(nap.median_luminance([rgb] * 9 + [(19, 24, 32)])), "light")

    def test_ambiguous_midtone_is_refused(self):
        import native_appearance as nap
        with self.assertRaises(AssertionError):
            nap.classify_luminance(130)

    def test_rail_box_stays_inside_narrow_windows(self):
        import native_appearance as nap
        box = nap.rail_sample_box(1024, 768)
        self.assertEqual(box, (6, 230, 56, 652))
        with self.assertRaises(ValueError):
            nap.rail_sample_box(100, 300)


class FakeToggle:
    def __init__(self, state):
        self.CurrentToggleState = state


class UnsupportedPattern:
    def __getattr__(self, _name):
        raise RuntimeError("pattern not supported")


def fake_radio(toggle=None, selected=None, legacy=None):
    return type("C", (), {
        "iface_toggle": UnsupportedPattern() if toggle is None else FakeToggle(toggle),
        "iface_selection_item": UnsupportedPattern() if selected is None else type("S", (), {"CurrentIsSelected": selected})(),
        "element_info": UnsupportedPattern() if legacy is None else type("E", (), {"CurrentState": legacy})(),
    })()


class RadioSelectionTests(unittest.TestCase):
    def test_toggle_pattern_reports_checked_even_without_other_patterns(self):
        self.assertTrue(na.radio_is_selected(fake_radio(toggle=1)))

    def test_toggle_pattern_unchecked_returns_false(self):
        self.assertFalse(na.radio_is_selected(fake_radio(toggle=0)))

    def test_selection_item_fallback_when_toggle_pattern_missing(self):
        self.assertTrue(na.radio_is_selected(fake_radio(selected=1)))
        self.assertFalse(na.radio_is_selected(fake_radio(selected=0)))

    def test_legacy_msaa_checked_bit_fallback_when_uia_patterns_missing(self):
        import types
        from unittest import mock
        control = fake_radio()
        fake_module = types.ModuleType("pywinauto.windows.uia_defines")
        fake_module.IUIA = mock.MagicMock()
        client = fake_module.IUIA.return_value.ui_automation_client
        client.UIA_LegacyIAccessiblePatternId = 10018
        control.element_info = mock.MagicMock()
        legacy = control.element_info._element.GetCurrentPattern.return_value.QueryInterface.return_value
        with mock.patch.dict("sys.modules", {"pywinauto.windows.uia_defines": fake_module}):
            legacy.CurrentState = 0x10 | 0x04
            self.assertTrue(na.radio_is_selected(control))
            legacy.CurrentState = 0x04
            self.assertFalse(na.radio_is_selected(control))
        control.element_info._element.GetCurrentPattern.assert_called_with(10018)

    def test_all_patterns_unsupported_returns_false_with_diagnostics(self):
        control = fake_radio()
        self.assertFalse(na.radio_is_selected(control))
        details = na.radio_selection_details(control)
        self.assertEqual(set(details), {"toggle", "selection_item", "legacy_state"})
        self.assertIn("RuntimeError: pattern not supported", details["selection_item"])
        self.assertIn("RuntimeError: pattern not supported", details["toggle"])
        self.assertTrue("pattern not supported" in details["legacy_state"]
                        or "No module named 'pywinauto'" in details["legacy_state"])

    def test_unsupported_control_is_reported_before_windows_com_initialization(self):
        # Windows installs pywinauto. Its IUIA() constructor can fail before the
        # probe reaches the fake control, replacing the actionable diagnostic
        # with an unrelated COM error. The control contract must be observed
        # first; fail-closed behavior is unchanged.
        import types
        from unittest import mock

        class UnavailableClient:
            def __init__(self):
                raise AssertionError("COM client must not be initialized")

        fake_module = types.ModuleType("pywinauto.windows.uia_defines")
        fake_module.IUIA = UnavailableClient
        with mock.patch.dict("sys.modules", {"pywinauto.windows.uia_defines": fake_module}):
            details = na.radio_selection_details(fake_radio())
        self.assertIn("RuntimeError: pattern not supported", details["legacy_state"])
