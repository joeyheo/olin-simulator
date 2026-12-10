#!/usr/bin/env python3
"""Merges notes/menus-a.json + notes/menus-b.json into data/menus.json, then regenerates the
generated blocks in references/layouts.md (<!-- examples:TYPE --> ... <!-- /examples -->) and
references/menus.md (<!-- catalog --> ... <!-- /catalog -->). Standard library only."""
from __future__ import annotations

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from colorlib import DATA, SKILL  # noqa: E402

NOTES = os.path.join(SKILL, "notes")
REFS = os.path.join(SKILL, "references")
MAX_LIST = 8


def load():
    games = []
    for name in ("menus-a.json", "menus-b.json"):
        with open(os.path.join(NOTES, name), encoding="utf-8") as f:
            for g in json.load(f):
                g["batch"] = name[6]
                games.append(g)
    ids = [g["id"] for g in games]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        sys.exit(f"duplicate ids: {dup}")
    return games


def one_line(s, n=150):
    s = re.sub(r"\s+", " ", s or "").strip()
    return s if len(s) <= n else s[: n - 1].rsplit(" ", 1)[0] + "…"


def examples_block(games, layout):
    hits = [g for g in games if layout in g["layout_types"]]
    # touch/browser and light first: they're the closest fit for this game
    hits.sort(key=lambda g: (not g["flags"]["touch_or_browser"], not g["flags"]["light_or_bright_ui"], g["game"]))
    if len(hits) > MAX_LIST:
        lines = [f"- {len(hits)} games; showing the {MAX_LIST} closest to this game (touch/browser and bright UIs first). "
                 f"Full list: `python3 scripts/find_menus.py --layout {layout}`."]
        hits = hits[:MAX_LIST]
    else:
        lines = []
    for g in hits:
        tags = []
        if g["flags"]["touch_or_browser"]:
            tags.append("touch/web")
        if g["flags"]["light_or_bright_ui"]:
            tags.append("bright")
        if g["flags"]["exploration_minimap_collectibles"]:
            tags.append("explore")
        lines.append(f"- **{g['game']}** ({g['evidence']}; {', '.join(tags) or 'console'}): {one_line(g['borrow'], 110)}")
    return "\n".join(lines) if lines else "- (no examples in the dataset)"


def catalog(games):
    out = []
    for g in sorted(games, key=lambda g: g["game"].lower()):
        flags = [k for k, v in g["flags"].items() if v]
        out.append(f"### {g['game']}  `{g['id']}`")
        out.append(f"*{', '.join(g['platforms'])}* · screens: {', '.join(g['screens'])} · layouts: "
                   f"{', '.join(g['layout_types'])} · {', '.join(flags) or 'no flags'} · **evidence: {g['evidence']}**")
        out.append(f"- **Works:** {one_line(g['what_works'], 600)}")
        out.append(f"- **Borrow:** {one_line(g['borrow'], 400)}")
        out.append(f"- **Avoid:** {one_line(g['avoid'], 300)}")
        if g.get("phone_portrait"):
            out.append(f"- **Phone portrait:** {one_line(g['phone_portrait'], 250)}")
        if g.get("button_order"):
            out.append(f"- **Order seen:** {one_line(g['button_order'], 300)}")
        out.append(f"- Sources: " + " · ".join(f"<{u}>" for u in g["sources"][:4])
                   + (f" (+{len(g['sources']) - 4} more in data/menus.json)" if len(g["sources"]) > 4 else ""))
        out.append("")
    return "\n".join(out).rstrip()


def replace_blocks(path, games):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    text = re.sub(r"(<!-- examples:([a-z-]+) -->\n).*?(<!-- /examples -->)",
                  lambda m: m.group(1) + examples_block(games, m.group(2)) + "\n" + m.group(3), text, flags=re.S)
    text = re.sub(r"(<!-- catalog -->\n).*?(<!-- /catalog -->)",
                  lambda m: m.group(1) + catalog(games) + "\n" + m.group(2), text, flags=re.S)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def main():
    games = load()
    flags = {k: sum(g["flags"][k] for g in games) for k in games[0]["flags"]}
    ev = {}
    for g in games:
        ev[g["evidence"]] = ev.get(g["evidence"], 0) + 1
    doc = {"about": "Shipped game menus/HUDs analysed for olin-menu-ui. evidence = what the researcher actually "
                    "looked at. Query with scripts/find_menus.py.",
           "counts": {"games": len(games), "flags": flags, "evidence": ev}, "games": games}
    with open(os.path.join(DATA, "menus.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
        f.write("\n")
    for name in ("layouts.md", "menus-catalog.md"):
        p = os.path.join(REFS, name)
        if os.path.exists(p):
            replace_blocks(p, games)
    print(f"{len(games)} games; flags {flags}; evidence {ev}")


if __name__ == "__main__":
    main()
