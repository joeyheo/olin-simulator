#!/usr/bin/env python3
"""Query the shipped-menu research in data/menus.json. Standard library only.

  find_menus.py --layout top-tab-bar
  find_menus.py --layout bottom-sheet --touch
  find_menus.py --light --exploration --screen pause
  find_menus.py --text "confirm"            # search what_works / borrow / avoid / button_order
  find_menus.py --id ghost-of-tsushima      # one game in full
  find_menus.py --layouts                   # list layout types with counts
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from colorlib import load_json  # noqa: E402


ALIASES = {
    "top bar": "top-tab-bar", "top-bar": "top-tab-bar", "tabs": "top-tab-bar", "tab bar": "top-tab-bar",
    "top tabs": "top-tab-bar", "left": "left-list", "list": "left-list", "vertical list": "left-list",
    "centered": "centered-stack", "centred": "centered-stack", "centered stack": "centered-stack", "stack": "centered-stack",
    "grid": "tiles-grid", "tiles": "tiles-grid", "split": "split-list-detail", "list detail": "split-list-detail",
    "master detail": "split-list-detail", "sheet": "bottom-sheet", "bottom sheet": "bottom-sheet",
    "drawer": "side-drawer", "side panel": "side-drawer", "bottom nav": "bottom-nav-bar", "nav bar": "bottom-nav-bar",
    "carousel": "card-carousel", "cards": "card-carousel", "wheel": "radial", "ring": "radial",
    "in world": "diegetic", "map": "fullscreen-map", "full map": "fullscreen-map", "hud": "corner-cluster-hud",
}


def resolve_layout(name, games):
    known = sorted({t for g in games for t in g["layout_types"]})
    key = name.strip().lower().replace("_", " ")
    if key.replace(" ", "-") in known:
        return key.replace(" ", "-")
    if key in ALIASES:
        return ALIASES[key]
    sys.exit(f"unknown layout {name!r}. Known: {', '.join(known)}. Aliases: {', '.join(sorted(ALIASES))}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--layout")
    ap.add_argument("--screen")
    ap.add_argument("--text")
    ap.add_argument("--id")
    ap.add_argument("--touch", action="store_true", help="touch or browser games only")
    ap.add_argument("--light", action="store_true", help="light or brightly colored UIs only")
    ap.add_argument("--exploration", action="store_true", help="exploration games with minimap + collectibles")
    ap.add_argument("--viewed", action="store_true", help="only entries whose screenshots were actually viewed")
    ap.add_argument("--layouts", action="store_true", help="list layout types with counts")
    ap.add_argument("--screens", action="store_true", help="list screen names used in the data")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    games = load_json("menus.json")["games"]

    if a.layouts:
        counts = {}
        for g in games:
            for t in g["layout_types"]:
                counts[t] = counts.get(t, 0) + 1
        for t, n in sorted(counts.items(), key=lambda x: -x[1]):
            print(f"{n:3}  {t}")
        return 0

    if a.screens:
        counts = {}
        for g in games:
            for t in g["screens"]:
                counts[t] = counts.get(t, 0) + 1
        print("  ".join(f"{t} ({n})" for t, n in sorted(counts.items(), key=lambda x: -x[1])))
        return 0
    sel = games
    if a.id:
        sel = [g for g in sel if g["id"] == a.id or a.id.lower() in g["game"].lower()]
        if not sel:
            sys.exit(f"no game with id or name {a.id!r}. Ids: {', '.join(g['id'] for g in games)}")
    if a.layout:
        lay = resolve_layout(a.layout, games)
        sel = [g for g in sel if lay in g["layout_types"]]
    if a.screen:
        sel = [g for g in sel if any(a.screen.lower() in s.lower() for s in g["screens"])]
    if a.touch:
        sel = [g for g in sel if g["flags"]["touch_or_browser"]]
    if a.light:
        sel = [g for g in sel if g["flags"]["light_or_bright_ui"]]
    if a.exploration:
        sel = [g for g in sel if g["flags"]["exploration_minimap_collectibles"]]
    if a.viewed:
        sel = [g for g in sel if g["evidence"] == "screenshot viewed"]
    if a.text:
        t = a.text.lower()
        sel = [g for g in sel if t in " ".join(str(g.get(k) or "") for k in
                                               ("what_works", "borrow", "avoid", "button_order", "phone_portrait")).lower()]
    if a.json or a.id:
        print(json.dumps(sel, indent=1, ensure_ascii=False))
        return 0
    for g in sel:
        print(f"{g['game']}  [{g['id']}]  {', '.join(g['layout_types'])}  ({g['evidence']})")
        print(f"   borrow: {g['borrow']}")
        print(f"   avoid:  {g['avoid']}")
        print(f"   source: {g['sources'][0] if g['sources'] else '-'}")
    print(f"\n{len(sel)} match(es)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
