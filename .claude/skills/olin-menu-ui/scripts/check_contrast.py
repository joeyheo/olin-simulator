#!/usr/bin/env python3
"""WCAG contrast + brand checker for olin-menu-ui color schemes. Standard library only.

Usage
  check_contrast.py                         # every scheme in data/olin-schemes.json (summary)
  check_contrast.py --id c2-light -v        # one scheme, every pair
  check_contrast.py --palettes              # also every outside palette in data/palettes.json
  check_contrast.py --file my-scheme.json   # a scheme object (or list) you wrote for a design
  check_contrast.py --pair "#FFFFFF" "#009BDF" [--over "#F7FAFC"]
  add --json for machine-readable output. Exit code 1 if anything fails.

Thresholds (WCAG 2.2): body text 4.5:1; large text (>=24px, or >=18.66px bold) 3:1;
UI parts and graphical objects (focus ring, control boundary, stroke indicators) 3:1.

Translucent colors are composited the way the browser would draw them:
  menu context: surface over scrim over each scene backdrop
  hud context:  surface directly over each scene backdrop
Scene backdrops (colorlib.BACKDROPS) are the brightest and darkest scenes in the game
(snow at midday ... 2 AM night), so a pass here means legible in every time/season preset.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import re  # noqa: E402

from colorlib import (  # noqa: E402
    BACKDROPS, BRAND, FAMILY, WHITE, alpha, composite, contrast, delta_e, load_json, mix, oklch, parse, to_hex,
)

TEXT, LARGE, UI = 4.5, 3.0, 3.0
KNOWN_ROLES = {
    "background", "surface", "primary", "on_primary", "secondary", "on_secondary", "accent", "on_accent",
    "text", "muted", "danger", "on_danger", "success", "focus", "disabled", "border", "scrim", "scrim_text",
}
# roles that never count toward the "Olin Blue + 3" limit (status, neutral plumbing)
UNCOUNTED_ROLES = {"danger", "on_danger", "success", "disabled", "border", "scrim"}
REQUIRED_ROLES = [
    "background", "surface", "primary", "secondary", "accent", "text", "muted",
    "danger", "success", "focus", "disabled", "border", "scrim",
]


def _layers(scheme, role):
    """Every opaque color a role's backdrop can resolve to, with a label."""
    r = scheme["roles"]
    ctx = scheme.get("context", "menu")
    out = []
    for bname, bhex in BACKDROPS.items():
        if role == "background":
            base = r["background"]
            col = composite(base, bhex) if alpha(base) < 1 else to_hex(parse(base))
            out.append((bname if alpha(base) < 1 else "opaque", col))
        elif role == "surface":
            under = bhex
            if ctx == "menu" and r.get("scrim"):
                under = composite(r["scrim"], bhex)
            base = r["surface"]
            col = composite(base, under) if alpha(base) < 1 else to_hex(parse(base))
            out.append((bname if alpha(base) < 1 else "opaque", col))
        elif role == "scrim":
            out.append((bname, composite(r["scrim"], bhex)))
    # de-duplicate opaque cases
    seen, uniq = set(), []
    for lab, col in out:
        if (lab, col) not in seen:
            seen.add((lab, col))
            uniq.append((lab, col))
    return uniq


def _opaque(c):
    return to_hex(parse(c))


def check_scheme(s, brand=True):
    """Returns list of result dicts: pair, fg, bg, ratio, need, ok, kind, where."""
    r = s["roles"]
    res = []
    missing = [k for k in REQUIRED_ROLES if k not in r]
    if missing:
        res.append({"pair": "roles present", "ok": False, "kind": "schema", "detail": f"missing {missing}"})
        return res
    unknown = sorted(set(r) - KNOWN_ROLES)
    if unknown:
        res.append({"pair": "roles known", "ok": False, "kind": "schema",
                    "detail": f"unknown roles {unknown} would be ignored; known: {sorted(KNOWN_ROLES)}"})
    large = set(s.get("large_labels", []))
    accent_use = s.get("accent_use", "fill")
    secondary_use = s.get("secondary_use", "outline")

    def add(pair, fg, bg_role_or_hex, need, kind):
        if bg_role_or_hex in ("background", "surface", "scrim"):
            bgs = _layers(s, bg_role_or_hex)
        else:
            bgs = [("opaque", _opaque(bg_role_or_hex))]
        for where, bg in bgs:
            fgc = composite(fg, bg) if alpha(fg) < 1 else _opaque(fg)
            ratio = contrast(fgc, bg)
            res.append({"pair": pair, "fg": fgc, "bg": bg, "ratio": round(ratio, 2), "need": need,
                        "ok": ratio + 1e-9 >= need, "kind": kind, "where": where})

    # text on panels
    for fg in ("text", "muted"):
        for bg in ("surface", "background"):
            add(f"{fg}/{bg}", r[fg], bg, TEXT, "text")
    for fg in ("danger", "success"):
        add(f"{fg}/surface", r[fg], "surface", TEXT, "text")
        add(f"{fg}/background", r[fg], "background", TEXT, "text")
    # destructive buttons are filled with danger: their label must pass on it
    add("on_danger/danger (destructive button)", r.get("on_danger", WHITE), r["danger"],
        LARGE if "danger" in large else TEXT, "text")
    # labels on fills
    add("on_primary/primary", r.get("on_primary", WHITE), r["primary"], LARGE if "primary" in large else TEXT, "text")
    if secondary_use == "fill":
        add("on_secondary/secondary", r.get("on_secondary", WHITE), r["secondary"],
            LARGE if "secondary" in large else TEXT, "text")
    else:
        add("secondary/surface (outline label)", r["secondary"], "surface",
            LARGE if "secondary" in large else TEXT, "text")
    if accent_use == "fill":
        add("on_accent/accent", r.get("on_accent", "#000000"), r["accent"], LARGE if "accent" in large else TEXT, "text")
    else:
        add("accent/surface (stroke)", r["accent"], "surface", UI, "ui")
    # UI parts
    add("primary/surface (control)", r["primary"], "surface", UI, "ui")
    add("focus/surface", r["focus"], "surface", UI, "ui")
    add("focus/background", r["focus"], "background", UI, "ui")
    # unselected control edges (toggle track, slider rail, checkbox) are drawn in muted: must reach 3:1
    add("muted/surface (control edge)", r["muted"], "surface", UI, "ui")
    if r.get("scrim_text"):
        add("scrim_text/scrim", r["scrim_text"], "scrim", LARGE if "scrim_text" in large else TEXT, "text")
    # informational (never fails): decorative border, disabled
    for fg in ("border", "disabled"):
        for where, bg in _layers(s, "surface"):
            fgc = composite(r[fg], bg) if alpha(r[fg]) < 1 else _opaque(r[fg])
            res.append({"pair": f"{fg}/surface", "fg": fgc, "bg": bg, "ratio": round(contrast(fgc, bg), 2),
                        "need": 0, "ok": True, "kind": "info", "where": where})
    if brand:
        res.extend(check_brand(s))
    return res


_GLOBAL_DERIVED = None


def _global_derived():
    global _GLOBAL_DERIVED
    if _GLOBAL_DERIVED is None:
        try:
            doc = load_json("olin-schemes.json")
            _GLOBAL_DERIVED = {v["value"].upper(): (k, v["from"]) for k, v in doc["derived_values"].items()}
        except (FileNotFoundError, KeyError):
            _GLOBAL_DERIVED = {}
    return _GLOBAL_DERIVED


_RECIPE = re.compile(r"mix\(\s*([a-z-]+)\s*,\s*(white|black|#[0-9A-Fa-f]{6})\s*,\s*([0-9.]+)\s*\)")


def _recipe_ok(value, how):
    """A derived value declared in a scheme file is accepted only if its recipe recomputes it."""
    m = _RECIPE.search(how or "")
    if not m or m.group(1) not in BRAND:
        return None
    other = {"white": WHITE, "black": "#000000"}.get(m.group(2), m.group(2))
    calc = mix(BRAND[m.group(1)], other, float(m.group(3)))
    return m.group(1) if delta_e(calc, _opaque(value)) <= 1.5 else None


def _family_of(hexv, file_derived):
    """Brand family a color belongs to, or None for neutrals/white. Uses parents of derived values."""
    base = _opaque(hexv)
    if base == WHITE or oklch(base)[1] < 0.03:
        return None
    for name, h in BRAND.items():
        if h.upper() == base:
            return FAMILY[name]
    g = _global_derived().get(base)
    if g:
        return FAMILY.get(g[1], g[1])
    if base in file_derived:
        return FAMILY.get(file_derived[base], file_derived[base])
    return "unknown"


def check_brand(s):
    """Every color must be a brand hex, a global derived value, or a file-declared derived value whose
    mix() recipe recomputes it. Hue families are computed from the actual colors (not the declared list)."""
    out = []
    brand_hex = {v.upper() for v in BRAND.values()} | {WHITE, "#000000"}
    glob = _global_derived()
    file_derived = {}
    for role, d in s.get("derived", {}).items():
        if isinstance(d, dict):
            parent = _recipe_ok(d.get("value", ""), d.get("how", ""))
            if parent:
                file_derived[_opaque(d["value"])] = parent
    items = list(s["roles"].items()) + [(f"decor[{i}]", c) for i, c in enumerate(s.get("decor", []))]
    if s.get("shows_categories"):
        items += [("category:traditions", BRAND["orange"]), ("category:hoppers", BRAND["yellow"]),
                  ("category:landmarks", BRAND["olin-blue"])]
    families = set()
    for role, val in items:
        base = _opaque(val)
        if base not in brand_hex and base not in glob and base not in file_derived:
            out.append({"pair": f"brand: {role}", "ok": False, "kind": "brand",
                        "detail": f"{val} is not a brand color, a documented derived value, or a derived value "
                                  f"with a recomputable recipe like 'mix(navy, white, 0.70)'"})
            continue
        if role in UNCOUNTED_ROLES:
            continue
        fam = _family_of(val, file_derived)
        if fam:
            families.add(fam)
    counted = families - {"olin-blue", "neutral"}
    limit = 4 if s.get("celebratory") else 3
    if "olin-blue" not in families:
        out.append({"pair": "brand: Olin Blue present", "ok": False, "kind": "brand",
                    "detail": "no role or decor uses Olin Blue (or a modal must sit over a screen that does: set "
                              "'over_screen': true)"} if not s.get("over_screen") else
                   {"pair": "brand: Olin Blue present", "ok": True, "kind": "brand",
                    "detail": "modal over a screen that carries Olin Blue"})
    declared = {FAMILY.get(h, h) for h in s.get("hues", [])} - {"olin-blue", "neutral"}
    note = "" if not s.get("hues") or declared == counted else f" (declared hues {sorted(declared)} differ: computed wins)"
    if s.get("shows_categories") and s["roles"].get("accent", "").upper() in (BRAND["yellow"], BRAND["orange"]):
        out.append({"pair": "brand: categories", "ok": False, "kind": "brand",
                    "detail": "accent reuses a category color (orange/yellow) on a screen that shows categories"})
    ok = len(counted) <= limit
    out.append({"pair": "brand: color count", "ok": ok, "kind": "brand",
                "detail": f"Olin Blue + {len(counted)} {sorted(counted)}{'' if ok else f' > {limit}'}{note}"})
    return out


def check_palette(p):
    """Outside palettes: same contrast pairs, no brand check (they are off-brand by design)."""
    s = dict(p)
    s.setdefault("context", "menu")
    return check_scheme(s, brand=False)


def fmt(results, verbose):
    lines = []
    for x in results:
        if not verbose and x["ok"]:
            continue
        if x["kind"] in ("brand", "schema"):
            lines.append(f"  {'PASS' if x['ok'] else 'FAIL'}  {x['pair']}: {x.get('detail', '')}")
        else:
            tag = "info" if x["kind"] == "info" else ("PASS" if x["ok"] else "FAIL")
            need = f">= {x['need']}" if x["need"] else ""
            lines.append(f"  {tag:4}  {x['pair']:<34} {x['fg']} on {x['bg']}  {x['ratio']:>5}:1 {need:<7} [{x['where']}]")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--id", help="check one scheme id")
    ap.add_argument("--file", help="JSON file with a scheme object or list of schemes")
    ap.add_argument("--palettes", action="store_true", help="also check data/palettes.json")
    ap.add_argument("--only-palettes", action="store_true")
    ap.add_argument("--pair", nargs=2, metavar=("FG", "BG"))
    ap.add_argument("--over", help="opaque backdrop for a translucent --pair BG")
    ap.add_argument("-v", "--verbose", action="store_true")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)

    if a.pair:
        fg, bg = a.pair
        if alpha(bg) < 1:
            bg = composite(bg, a.over or "#FFFFFF")
        if alpha(fg) < 1:
            fg = composite(fg, bg)
        ratio = contrast(fg, bg)
        verdict = "body text OK" if ratio >= 4.5 else ("large text / UI only" if ratio >= 3 else "fails")
        print(json.dumps({"fg": fg, "bg": bg, "ratio": round(ratio, 2), "verdict": verdict}) if a.json
              else f"{fg} on {bg}: {ratio:.2f}:1  ({verdict})")
        return 0 if ratio >= 3 else 1

    items = []
    if a.file:
        with open(a.file, encoding="utf-8") as f:
            d = json.load(f)
        for s in (d if isinstance(d, list) else [d]):
            items.append(("scheme", s))
    elif not a.only_palettes:
        for s in load_json("olin-schemes.json")["schemes"]:
            if a.id and s["id"] != a.id:
                continue
            items.append(("scheme", s))
    if a.palettes or a.only_palettes:
        for p in load_json("palettes.json")["palettes"]:
            if a.id and p["id"] != a.id:
                continue
            items.append(("palette", p))

    report, failed = [], 0
    for kind, s in items:
        res = check_scheme(s) if kind == "scheme" else check_palette(s)
        bad = [x for x in res if not x["ok"]]
        failed += bool(bad)
        report.append({"id": s["id"], "kind": kind, "ok": not bad, "results": res})
    if a.json:
        print(json.dumps(report, indent=1))
    else:
        for rep in report:
            print(f"{'ok  ' if rep['ok'] else 'FAIL'} {rep['kind']:7} {rep['id']}")
            body = fmt(rep["results"], a.verbose or bool(a.id) or bool(a.file))
            if body:
                print(body)
        n = len(report)
        print(f"\n{n - failed}/{n} passed" + (f", {failed} failing" if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
