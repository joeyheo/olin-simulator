#!/usr/bin/env python3
"""Builds data/palettes.json (outside research palettes) from notes/palettes-raw.json.

- Drops near-duplicates (every color of one palette within ΔE 5 of a color in another, any mode).
- Keeps each palette's source `colors` untouched (that's the research record).
- Makes role assignments pass the same WCAG pairs as on-brand schemes: label colors on fills are
  re-picked (white / near-black); any other failing role has its OKLab lightness nudged until it
  passes. Every change is recorded under `adjusted` with the original value.
These palettes teach proportion and give find_palette.py vocabulary. They never ship as-is.
Standard library only.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_contrast import check_scheme  # noqa: E402
from colorlib import DATA, SKILL, contrast, delta_e, luminance, mix, parse, to_hex  # noqa: E402

RAW = os.path.join(SKILL, "notes", "palettes-raw.json")
INK_DARK = "#111111"


def near_dup(a, b):
    if a["tags"].get("mode") != b["tags"].get("mode"):
        return False  # same colors with roles flipped (Nord light vs dark) teach different proportions
    ca, cb = a["colors"], b["colors"]
    if not ca or not cb:
        return False
    return all(min(delta_e(x, y) for y in cb) <= 5 for x in ca) and all(min(delta_e(y, x) for x in ca) <= 5 for y in cb)


def nudge(fg, bg, need):
    """Move fg lightness away from bg until contrast >= need. Returns (hex, t, toward)."""
    toward = "#000000" if luminance(bg) > 0.18 else "#FFFFFF"
    for i in range(1, 51):
        t = i / 50
        c = mix(fg, toward, t)
        if contrast(c, bg) >= need + 0.02:
            return c, t, toward
    return toward, 1.0, toward


def fix(p):
    s = dict(p)
    s["context"] = "menu"
    r = s["roles"] = dict(p["roles"])
    adjusted = {}
    s.setdefault("accent_use", "fill" if contrast(r["accent"], to_hex(parse(r["surface"]))) < 3 else "stroke")
    s.setdefault("secondary_use", "outline" if contrast(r["secondary"], to_hex(parse(r["surface"]))) >= 4.5 else "fill")
    s.setdefault("large_labels", ["primary"])
    for role in ("primary", "secondary", "accent", "danger"):
        on = f"on_{role}"
        if on not in r:
            r[on] = max(["#FFFFFF", INK_DARK], key=lambda c: contrast(c, r[role]))
            adjusted[on] = {"from": None, "to": r[on], "why": "label color picked for best contrast (white / near-black)"}
    for _ in range(4):
        bad = [x for x in check_scheme(s, brand=False) if not x["ok"]]
        if not bad:
            break
        for x in bad:
            pair = x["pair"]
            role = pair.split("/")[0].split(" ")[0]
            if role.startswith("on_"):
                base = role[3:]
                best = max(["#FFFFFF", INK_DARK], key=lambda c: contrast(c, r[base]))
                if contrast(best, r[base]) >= x["need"]:
                    adjusted[role] = {"from": r[role], "to": best, "why": f"{pair} {x['ratio']}:1 < {x['need']}"}
                    r[role] = best
                    continue
                # label can't reach it on this fill: nudge the fill away from the label
                new, t, tw = nudge(r[base], best, x["need"])
                adjusted[base] = {"from": r[base], "to": new, "why": f"{pair} could not pass; fill mixed {t} toward {tw}"}
                r[base], r[role] = new, best
                continue
            if role not in r or role in ("background", "surface"):
                continue
            new, t, tw = nudge(r[role], x["bg"], x["need"])
            adjusted.setdefault(role, {"from": r[role]})
            adjusted[role].update({"to": new, "why": f"{pair} {x['ratio']}:1 < {x['need']}; mixed {t} toward {tw}"})
            r[role] = new
    s["adjusted"] = adjusted
    return s


def main():
    with open(RAW, encoding="utf-8") as f:
        raw = json.load(f)
    kept, dropped = [], []
    for p in raw:
        if p.get("verified") != "opened":
            dropped.append((p["id"], "not verified"))
            continue
        dup = next((k for k in kept if near_dup(p, k)), None)
        if dup:
            dropped.append((p["id"], f"near-duplicate of {dup['id']}"))
            continue
        kept.append(p)
    out = []
    for p in kept:
        s = fix(p)
        d = s.get("derived", [])
        s["derived"] = d if isinstance(d, list) else list(d)
        out.append(s)
    fails = [s["id"] for s in out if any(not x["ok"] for x in check_scheme(s, brand=False))]
    doc = {"about": "Outside palettes collected for proportion and vocabulary. Off-brand by design: never ship "
                    "these colors; find_palette.py snaps them to brand colors. Source colors are in `colors`; "
                    "role values changed for contrast are listed in `adjusted`.",
           "dropped": [{"id": i, "why": w} for i, w in dropped], "palettes": out}
    with open(os.path.join(DATA, "palettes.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
        f.write("\n")
    n_adj = sum(1 for s in out if s["adjusted"])
    print(f"kept {len(out)}, dropped {len(dropped)}, {n_adj} with role adjustments, {len(fails)} still failing {fails}")


if __name__ == "__main__":
    main()
