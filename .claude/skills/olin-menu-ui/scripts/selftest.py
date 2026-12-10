#!/usr/bin/env python3
"""Runs every check over all the skill's data. Exit 1 on any failure. Standard library only.

  1. every on-brand scheme passes contrast + brand rules
  2. every outside palette's role assignment passes contrast
  3. every outside palette snaps to an on-brand version that passes
  4. the finder answers the standard requests on-brand
  5. menus.json meets the coverage minimums
  6. the sample HTML's scheme blocks use only brand / documented derived colors
"""
from __future__ import annotations

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import find_palette as F  # noqa: E402
from check_contrast import check_palette, check_scheme  # noqa: E402
from colorlib import BRAND, SKILL, WHITE, load_json, parse, to_hex  # noqa: E402

fails = []


def ok(cond, msg):
    print(("  ok    " if cond else "  FAIL  ") + msg)
    if not cond:
        fails.append(msg)


doc = load_json("olin-schemes.json")
schemes = doc["schemes"]
bad = [s["id"] for s in schemes if any(not x["ok"] for x in check_scheme(s))]
ok(not bad and len(schemes) >= 30, f"{len(schemes)} on-brand schemes, failing: {bad or 'none'}")

pals = load_json("palettes.json")["palettes"]
bad = [p["id"] for p in pals if any(not x["ok"] for x in check_palette(p))]
ok(not bad and len(pals) >= 100, f"{len(pals)} outside palettes, failing: {bad or 'none'}")
hues = {p["tags"]["dominant_hue"] for p in pals}
ok(len(hues) >= 9, f"hue families covered: {sorted(hues)}")

bad = []
for p in pals:
    roles, der, ch, hs, mode = F.snap_palette(p)
    s = {"id": "t", "mode": mode, "context": "menu", "hues": hs, "roles": roles, "derived": dict(der),
         "accent_use": "stroke" if F.contrast(roles["accent"], roles["surface"]) >= 3 else "fill",
         "secondary_use": "outline", "large_labels": ["primary"], "decor": []}
    if any(not x["ok"] for x in F.autofix(s, ch)):
        bad.append(p["id"])
ok(not bad, f"all outside palettes snap to a passing on-brand scheme, failing: {bad or 'none'}")

for q, want in [("a mainly purple menu with gold accents", "purple-gold-dark"), ("design a pause menu", ("menu-over-scene-light", "c1-light")),
                ("dark teal settings screen", "teal-dark"), ("calm navy menu", ("c1-dark", "menu-over-scene-dark", "navy-website-dark")),
                ("warm autumn orange", "orange-warm")]:
    qq = F.parse_description(q)
    qq["raw"] = q
    best = min(schemes, key=lambda s: F.score_scheme(s, qq)[0])
    ok(best["id"].startswith(want if isinstance(want, str) else tuple(want)), f"finder: {q!r} -> {best['id']}")

m = load_json("menus.json")
c = m["counts"]
ok(c["games"] >= 50, f"{c['games']} games analysed")
ok(c["flags"]["touch_or_browser"] >= 15, f"{c['flags']['touch_or_browser']} touch/browser (>= 15)")
ok(c["flags"]["exploration_minimap_collectibles"] >= 10, f"{c['flags']['exploration_minimap_collectibles']} exploration (>= 10)")
ok(c["flags"]["light_or_bright_ui"] >= 10, f"{c['flags']['light_or_bright_ui']} light/bright (>= 10)")
ok(all(g["sources"] for g in m["games"]), "every game has a source link")
ok("from memory, unverified" not in c["evidence"], f"evidence levels: {c['evidence']}")

allowed = {h.upper() for h in BRAND.values()} | {WHITE} | {v["value"].upper() for v in doc["derived_values"].values()}
html = open(os.path.join(SKILL, "samples", "pause-menu.html"), encoding="utf-8").read()
blocks = re.findall(r"\.scheme-[a-z0-9-]+ \{(.*?)\n\}", html, flags=re.S)
stray = set()
for b in blocks:
    for col in re.findall(r"#[0-9A-Fa-f]{6}\b|rgba?\([^)]*\)", b):
        if to_hex(parse(col)).upper() not in allowed:
            stray.add(col)
ok(blocks and not stray, f"sample scheme blocks use brand/derived colors only{(': stray ' + str(sorted(stray))) if stray else ''}")

print(f"\n{'ALL PASS' if not fails else f'{len(fails)} FAILURE(S)'}")
sys.exit(1 if fails else 0)
