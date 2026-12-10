"""Shared color helpers for the olin-menu-ui skill. Python 3 standard library only.

- parse(): '#RGB', '#RRGGBB', '#RRGGBBAA', 'rgb(...)', 'rgba(...)' -> (r, g, b, a) with r,g,b in 0..255, a in 0..1
- composite(): source-over alpha blend in sRGB space (what browsers do for CSS colors)
- contrast(): WCAG 2.x contrast ratio
- oklab(), delta_e(): perceptual distance (OKLab, Björn Ottosson 2020), scaled x100
"""
from __future__ import annotations

import json
import math
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.dirname(HERE)
DATA = os.path.join(SKILL, "data")

# ---------------------------------------------------------------- brand
# Olin Branding Guidelines p.14. Names are this skill's labels, not Olin's.
BRAND = {
    "olin-blue": "#009BDF",
    "navy": "#00458C",
    "silver": "#A7A9AC",
    "black": "#000000",
    "red": "#E31D3C",
    "orange": "#F47920",
    "yellow": "#FFC20E",
    "lime": "#C0D028",
    "light-green": "#8EBE3F",
    "green": "#349E49",
    "teal": "#26AAA5",
    "sky": "#6BC1D3",
    "purple": "#7B5AA6",
    "orchid": "#C77EB5",
    "magenta": "#ED037C",
    "maroon": "#750324",
    "forest": "#00653E",
    "deep-teal": "#00677E",
    "deep-purple": "#511C74",
}
WHITE = "#FFFFFF"
# Hue family used for the "Olin Blue + ~3 others" count (monochromatic pairs count once).
FAMILY = {
    "olin-blue": "olin-blue", "navy": "navy", "silver": "neutral", "black": "neutral",
    "red": "red", "maroon": "red", "orange": "orange", "yellow": "yellow", "lime": "lime",
    "light-green": "light-green", "forest": "light-green", "green": "green",
    "teal": "teal", "deep-teal": "teal", "sky": "sky", "purple": "purple",
    "orchid": "orchid", "deep-purple": "orchid", "magenta": "magenta",
}
# Scene backdrops used to test translucent panels and scrims. Test values, not palette colors:
# fog colors from src/scene/skyAndLighting.ts plus the brightest / darkest extremes.
BACKDROPS = {
    "snow-midday": "#F7FAFC",   # snow ground at midday (near white, test extreme)
    "day-sky": "#C6E2F5",       # day fog color
    "golden": "#ECCBA6",        # golden-hour fog color
    "night-2am": "#12203B",     # night fog color
    "night-deep": "#05070D",    # darkest night sky (test extreme)
}

# ---------------------------------------------------------------- parsing
_HEX = re.compile(r"^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
_RGB = re.compile(r"^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+%?)\s*)?\)$")


def parse(c: str):
    c = c.strip()
    m = _HEX.match(c)
    if m:
        h = m.group(1)
        if len(h) == 3:
            h = "".join(ch * 2 for ch in h)
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
        return (r, g, b, a)
    m = _RGB.match(c)
    if m:
        a = m.group(4)
        if a is None:
            av = 1.0
        elif a.endswith("%"):
            av = float(a[:-1]) / 100
        else:
            av = float(a)
        return (float(m.group(1)), float(m.group(2)), float(m.group(3)), av)
    raise ValueError(f"unparseable color: {c!r}")


def to_hex(rgb) -> str:
    r, g, b = (max(0, min(255, round(v))) for v in rgb[:3])
    return f"#{r:02X}{g:02X}{b:02X}"


def is_hex(c: str) -> bool:
    return bool(_HEX.match(c.strip()))


def composite(fg: str, bg: str) -> str:
    """Blend fg (may carry alpha) over bg; returns opaque hex."""
    fr, fg_, fb, fa = parse(fg)
    br, bgc, bb, ba = parse(bg)
    if ba < 1:
        raise ValueError("backdrop must be opaque")
    return to_hex((fr * fa + br * (1 - fa), fg_ * fa + bgc * (1 - fa), fb * fa + bb * (1 - fa)))


def alpha(c: str) -> float:
    return parse(c)[3]


# ---------------------------------------------------------------- WCAG
def _lin(v: float) -> float:
    v /= 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def luminance(c: str) -> float:
    r, g, b, _ = parse(c)
    return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)


def contrast(a: str, b: str) -> float:
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


# ---------------------------------------------------------------- OKLab
def oklab(c: str):
    r, g, b, _ = parse(c)
    r, g, b = _lin(r), _lin(g), _lin(b)
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l, m, s = (math.copysign(abs(x) ** (1 / 3), x) for x in (l, m, s))
    return (
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    )


def oklch(c: str):
    L, a, b = oklab(c)
    C = math.hypot(a, b)
    H = math.degrees(math.atan2(b, a)) % 360
    return (L, C, H)


def delta_e(a: str, b: str) -> float:
    """OKLab Euclidean distance x100 (about 2 = just noticeable, 5 = clearly different)."""
    A, B = oklab(a), oklab(b)
    return 100 * math.dist(A, B)


def mix(a: str, b: str, t: float) -> str:
    """Linear sRGB-space mix: t=0 -> a, t=1 -> b. Used to make documented tints/shades."""
    ar, ag, ab, _ = parse(a)
    br, bg, bb, _ = parse(b)
    return to_hex((ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t))


def hue_name(c: str) -> str:
    """Coarse hue family name, for tagging."""
    L, C, H = oklch(c)
    if C < 0.035:
        if L > 0.85:
            return "white"
        if L < 0.25:
            return "black"
        return "gray"
    if L < 0.55 and 30 <= H < 90 and C < 0.12:
        return "brown"
    bands = [
        (20, "pink"), (40, "red"), (70, "orange"), (105, "yellow"), (135, "lime"),
        (165, "green"), (200, "teal"), (230, "cyan"), (275, "blue"), (310, "purple"),
        (350, "magenta"), (360, "pink"),
    ]
    for edge, name in bands:
        if H < edge:
            return name
    return "pink"


def nearest_brand(c: str, allow=None):
    """Nearest brand color by OKLab distance. Returns (name, hex, deltaE)."""
    best = None
    for name, hx in BRAND.items():
        if allow and name not in allow:
            continue
        d = delta_e(c, hx)
        if best is None or d < best[2]:
            best = (name, hx, d)
    return best


def load_json(name: str):
    with open(os.path.join(DATA, name), encoding="utf-8") as f:
        return json.load(f)
