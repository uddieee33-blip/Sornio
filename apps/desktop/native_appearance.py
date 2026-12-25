"""Pure helpers for installed-Windows appearance verification.

UIA does not expose computed CSS colours, so restart persistence is verified
visually from the genuine window capture (`PIL.Image`): the left navigation
rail spans every unlocked/locked screen and resolves to Porcelain/White in
Light (>230) and Obsidian/Graphite in Dark (<40). The median pixel across the
rail strip ignores text glyphs and icons, which cover a small minority of
pixels. No screenshot is fabricated; this only classifies a real capture.
"""


def median_luminance(pixels):
    """Median Rec.601 luma (0..255) of an iterable of (r, g, b[, a]) tuples."""
    values = sorted(
        round(0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2]) for px in pixels
    )
    if not values:
        raise ValueError("no pixels sampled")
    return values[len(values) // 2]


def classify_luminance(luma):
    """Map median rail luma to 'dark' or 'light'; refuse ambiguous midtones."""
    if luma < 90:
        return "dark"
    if luma > 180:
        return "light"
    raise AssertionError(f"Ambiguous rail luminance {luma}: neither Obsidian Dark nor Porcelain Light")


def rail_sample_box(width, height):
    """Crop box (left, top, right, bottom) inside the left rail, below the title
    bar/wordmark and above the window edge, valid at 1024x768 and larger."""
    if width < 200 or height < 400:
        raise ValueError(f"window too small for rail sample: {width}x{height}")
    return (6, int(height * 0.30), min(56, width // 4), int(height * 0.85))
