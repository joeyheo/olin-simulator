#!/usr/bin/env python3
"""Find an on-brand color scheme from a plain-language description. Standard library only.

  find_palette.py "a mainly purple menu with gold accents"
  find_palette.py "dark teal settings screen" --top 3
  find_palette.py "neon pink and cyan arcade" --raw      # also show the raw off-brand palette
  find_palette.py "..." --json

How it works
 1. Parses the description: dominant color ("mainly/mostly X", or the first color word), accent color
    ("with Y accents", "Y highlights", "pops of Y", or the second color word), mode (light/dark), mood words.
 2. Ranks the on-brand schemes in data/olin-schemes.json by OKLab distance to those targets.
 3. If no on-brand scheme is close, takes the nearest outside palette from data/palettes.json, snaps every
    role to the nearest brand color (surfaces/text keep their lightness via a documented tint/shade of the
    snapped hue), forces danger/success/Olin Blue rules, re-checks contrast, auto-fixes what fails,
    and reports every change.
 It never returns raw off-brand colors unless --raw is passed, and then labels them as off-brand.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_contrast import check_scheme  # noqa: E402
from colorlib import BRAND, FAMILY, WHITE, contrast, delta_e, load_json, mix, oklab, oklch, parse, to_hex  # noqa: E402

# Generic color vocabulary (targets in plain language; NOT brand colors)
WORDS = {
    "purple": "#7A4FB0", "violet": "#7F3FBF", "lavender": "#B9A3E3", "lilac": "#C8A2C8", "plum": "#5E2A6E",
    "grape": "#5B2C83", "indigo": "#3F2A8C", "mauve": "#B784A7",
    "gold": "#F2B705", "golden": "#F2B705", "amber": "#FFB300", "yellow": "#FFD60A", "mustard": "#D9A404",
    "lemon": "#FFF44F", "butter": "#FFE89A",
    "navy": "#0B2E6B", "blue": "#1E73D8", "azure": "#2F8FEF", "cobalt": "#0047AB", "royal": "#2B4BC9",
    "sky": "#7CC6E8", "cyan": "#20C4E0", "aqua": "#3FD0D4", "teal": "#159A9C", "turquoise": "#30C5B5",
    "green": "#2FA84F", "lime": "#B8D430", "forest": "#1F5E3A", "mint": "#9FE2BF", "olive": "#7A8B2B",
    "sage": "#9CAF88", "emerald": "#1E9E62", "jade": "#00A86B",
    "red": "#E02A3B", "crimson": "#C8102E", "scarlet": "#F12B1B", "maroon": "#6E1028", "burgundy": "#7A1F35",
    "wine": "#6B1E2E", "cherry": "#D2042D",
    "orange": "#F57C1F", "coral": "#FF7F6B", "peach": "#FFB38A", "tangerine": "#F28500", "rust": "#B7410E",
    "pink": "#F06292", "magenta": "#E2007A", "fuchsia": "#E536AB", "rose": "#E8798C", "hot pink": "#FF3E9A",
    "blush": "#F4C2C2",
    "brown": "#7B4B2A", "tan": "#C9A27A", "beige": "#E8DCC4", "cream": "#F7F1E1", "sand": "#DCC9A3",
    "chocolate": "#4E2A1E", "coffee": "#6F4E37",
    "black": "#111111", "charcoal": "#2E3438", "gray": "#8C9299", "grey": "#8C9299", "silver": "#B8BCC2",
    "white": "#FAFAFA", "slate": "#5A6B7B",
}
LIGHT_WORDS = {"light", "bright", "white", "pastel", "airy", "sunny", "day", "daytime", "clean", "soft", "pale"}
DARK_WORDS = {"dark", "night", "moody", "deep", "midnight", "black", "noir", "shadowy", "gloomy", "2am"}
MOOD_WORDS = {
    "playful", "calm", "techy", "warm", "retro", "pastel", "neon", "earthy", "corporate", "luxe", "regal",
    "festive", "fresh", "natural", "minimal", "bold", "serious", "editorial", "winter", "autumn", "spring",
    "cinematic", "mysterious", "sporty", "energetic", "accessible", "celebratory", "aquatic", "airy", "soft",
    "pop", "sunny", "dramatic", "night", "clean", "neutral",
}
CLOSE_DOM, CLOSE_ACC = 14.0, 16.0      # OKLab x100 thresholds for "close enough on-brand"


def parse_description(text: str):
    t = text.lower().replace("-", " ")
    found = []  # (position, word)
    for w in sorted(WORDS, key=len, reverse=True):
        for m in re.finditer(rf"\b{re.escape(w)}s?\b", t):
            if not any(p <= m.start() < p + len(x) for p, x in found):
                found.append((m.start(), w))
    found.sort()
    dom = acc = None
    m = re.search(r"\b(mainly|mostly|primarily|predominantly|largely|dominant(?:ly)?|all)\s+([a-z ]+?)\b", t)
    if m:
        for p, w in found:
            if p >= m.start(2):
                dom = w
                break
    m = re.search(r"(with|and)\s+([a-z ]+?)\s+(accent|accents|highlight|highlights|details|trim|buttons)", t) or \
        re.search(r"(pops? of|touches? of|hints? of|accented with|accent(?:s)? of)\s+([a-z ]+)", t)
    if m:
        for p, w in found:
            if m.start(2) <= p <= m.end(2):
                acc = w
                break
    words = [w for _, w in found]
    if dom is None and words:
        dom = next((w for w in words if w != acc), None)
    if acc is None:
        acc = next((w for w in words if w != dom), None)
    toks = set(re.findall(r"[a-z0-9]+", t))
    mode = None
    if toks & DARK_WORDS and not (toks & LIGHT_WORDS - {"white"}):
        mode = "dark"
    elif toks & LIGHT_WORDS:
        mode = "light"
    if dom in ("black", "charcoal", "navy") and mode is None:
        mode = "dark"
    moods = sorted(toks & MOOD_WORDS)
    return {"dominant": dom, "accent": acc, "mode": mode, "moods": moods,
            "dominant_hex": WORDS.get(dom), "accent_hex": WORDS.get(acc)}


def _hue_distance(target, colors):
    """OKLab distance with lightness half-weighted: 'teal' should find deep teal as well as bright teal."""
    def dist(c):
        A, B_ = oklab(target), oklab(to_hex(parse(c)))
        return 100 * (((A[0] - B_[0]) * 0.5) ** 2 + (A[1] - B_[1]) ** 2 + (A[2] - B_[2]) ** 2) ** 0.5
    if not colors:
        return 99.0
    best = min(colors, key=dist)
    _hue_distance.last = to_hex(parse(best))
    return dist(best)


def score_scheme(s, q):
    # "mainly X" is about AREA: surface and background dominate a screen. A scheme's declared
    # `dominant` (e.g. a purple header band on white panels) only counts with a penalty on light schemes.
    area_cols = [c for c in [s["roles"]["surface"], s["roles"]["background"]] if c]
    acc_cols = [c for c in [s.get("accent_hex"), s["roles"].get("accent"), s["roles"]["primary"],
                            s["roles"]["secondary"]] + s.get("decor", []) if c and c.startswith("#")]
    sd, s["_dom_hit"] = 0.0, None
    if q["dominant_hex"]:
        sd = _hue_distance(q["dominant_hex"], area_cols)
        s["_dom_hit"] = _hue_distance.last + " (panels)"
        if s.get("dominant"):
            dd = _hue_distance(q["dominant_hex"], [s["dominant"]]) + (7 if s["mode"] == "light" else 2)
            if dd < sd:
                sd, s["_dom_hit"] = dd, _hue_distance.last + " (header/accent band)"
        if s.get("decor"):
            dd = _hue_distance(q["dominant_hex"], s["decor"]) + 9  # decor-only hue: weak match
            if dd < sd:
                sd, s["_dom_hit"] = dd, _hue_distance.last + " (decor only)"
    sa, s["_acc_hit"] = 0.0, None
    if q["accent_hex"]:
        sa = _hue_distance(q["accent_hex"], acc_cols)
        s["_acc_hit"] = _hue_distance.last
    pen = 0.0
    if q["mode"] and q["mode"] != s["mode"]:
        pen += 12
    pen -= 2.5 * len(set(q["moods"]) & set(s.get("mood", [])))
    if "hud" in s.get("use", []) and "hud" not in q.get("raw", ""):
        pen += 4  # prefer menu schemes unless the HUD is asked for
    if s.get("celebratory") and not ({"festive", "celebratory"} & set(q["moods"])):
        pen += 3
    if not q["dominant_hex"] and not q["accent_hex"] and s["id"] == "menu-over-scene-light":
        pen -= 3  # the default for a menu over the live scene when no colors are asked for
    return sd + 0.7 * sa + pen, sd, sa


def score_palette(p, q):
    r = p["roles"]
    big = [r["background"], r["surface"], r["primary"]]
    small = [r["accent"], r["secondary"], r["primary"]]
    sd = _hue_distance(q["dominant_hex"], big) if q["dominant_hex"] else 0.0
    sa = _hue_distance(q["accent_hex"], small) if q["accent_hex"] else 0.0
    pen = 0.0
    if q["mode"] and q["mode"] != p["tags"].get("mode"):
        pen += 12
    pen -= 2.0 * len(set(q["moods"]) & set(p["tags"].get("mood", [])))
    return sd + 0.7 * sa + pen, sd, sa


# ------------------------------------------------------------------ snapping
SAT_BRAND = {k: v for k, v in BRAND.items() if k not in ("silver", "black")}


def _tint_to_L(brand_name, target_L):
    """Tint/shade of a brand color matching target OKLab lightness. Returns (hex, recipe)."""
    base = BRAND[brand_name]
    bL = oklab(base)[0]
    if abs(bL - target_L) < 0.02:
        return base, None
    toward = WHITE if target_L > bL else "#000000"
    lo, hi = 0.0, 1.0
    for _ in range(30):
        mid = (lo + hi) / 2
        L = oklab(mix(base, toward, mid))[0]
        if (L < target_L) == (toward == WHITE):
            lo = mid
        else:
            hi = mid
    t = round((lo + hi) / 2, 2)
    return mix(base, toward, t), f"mix({brand_name}, {'white' if toward == WHITE else 'black'}, {t})"


def snap_palette(p):
    """Map an outside palette's roles onto brand colors. Returns (roles, derived, changes)."""
    r = p["roles"]
    out, derived, changes = {}, {}, []
    mode = p["tags"].get("mode", "light")

    def note(role, old, new, why):
        if old and old.upper() != new.upper():
            changes.append({"role": role, "from": old, "to": new, "why": why})

    def snap_sat(role):
        name, hx, de = min(((n, h, delta_e(r[role], h)) for n, h in SAT_BRAND.items()), key=lambda x: x[2])
        out[role] = hx
        note(role, r[role], hx, f"nearest brand color: {name} (ΔE {de:.1f})")
        return name

    def snap_surface(role):
        col = r[role]
        if col.startswith("rgba"):
            col = to_hex(parse(col))
        L, C, _ = oklch(col)
        if C < 0.03:  # neutral: white / black / silver tints are free
            if L > 0.97:
                new, how = WHITE, None
            elif L < 0.12:
                new, how = "#000000", None
            else:
                new, how = _tint_to_L("black", L)
        else:
            name = min(SAT_BRAND, key=lambda n: abs(((oklch(SAT_BRAND[n])[2] - oklch(col)[2]) + 180) % 360 - 180)
                       + 60 * abs(oklch(SAT_BRAND[n])[1] - C))
            new, how = _tint_to_L(name, L)
        out[role] = new
        if how:
            derived[role] = {"value": new, "how": how}
        note(role, r[role], new, f"kept lightness, hue snapped{(' -> ' + how) if how else ''}")

    for role in ("background", "surface"):
        snap_surface(role)
    names = {}
    for role in ("primary", "secondary", "accent"):
        names[role] = snap_sat(role)
    # Olin Blue must be present: it becomes the primary action color.
    if "olin-blue" not in names.values():
        old = out["primary"]
        out["secondary"], names["secondary"] = old, names["primary"]
        out["primary"], names["primary"] = BRAND["olin-blue"], "olin-blue"
        changes.append({"role": "primary", "from": old, "to": BRAND["olin-blue"],
                        "why": "Olin Blue must appear on every screen; the snapped primary moved to secondary"})
    dark = oklab(out["surface"])[0] < 0.5
    # text roles: navy ink on light, white on dark (neutrals are free)
    out["text"] = WHITE if dark else "#0D2A4A"
    out["muted"] = "#B2C7DC" if dark else "#5D6F82"
    for role in ("text", "muted"):
        note(role, r[role], out[role], "text uses the brand ink set (white / navy-tint on dark; ink / ink-muted on light)")
        derived[role] = {"value": out[role], "how": "repo/brand ink token"} if out[role] != WHITE else None
    out["danger"] = "#F4A5B1" if dark else "#B61730"
    out["on_danger"] = "#001F40" if dark else WHITE
    derived["danger"] = {"value": out["danger"], "how": "mix(red, white, 0.60)" if dark else "mix(red, black, 0.20)"}
    if dark:
        derived["on_danger"] = {"value": "#001F40", "how": "navy-deep (repo shadow rgba(0,31,64))"}
    out["success"] = "#BBD88C" if dark else BRAND["forest"]
    for role in ("danger", "success"):
        note(role, r[role], out[role], "status colors are fixed: Red family / Green family, always with icon + label")
    out["focus"] = WHITE if dark else BRAND["navy"]
    note("focus", r["focus"], out["focus"], "focus ring: white on dark, navy on light (>= 3:1 everywhere)")
    out["disabled"] = "rgba(255,255,255,0.38)" if dark else BRAND["silver"]
    out["border"] = "rgba(255,255,255,0.16)" if dark else "rgba(0,69,140,0.14)"
    out["scrim"] = "rgba(0,31,64,0.74)" if dark else "rgba(238,244,249,0.82)"
    out["scrim_text"] = WHITE if dark else "#0D2A4A"
    # labels on fills: white first (the brand's own pattern, large type on Olin Blue), then ink, then black
    for role in ("on_primary", "on_secondary", "on_accent"):
        fill = out[role[3:]]
        need = 3.0 if role == "on_primary" else 4.5
        out[role] = next((c for c in (WHITE, "#0D2A4A", "#000000") if contrast(c, fill) >= need),
                         max([WHITE, "#0D2A4A", "#000000"], key=lambda c: contrast(c, fill)))
        if out[role] == "#0D2A4A":
            derived[role] = {"value": out[role], "how": "ink (repo token --olin-ink)"}
    if not dark:
        derived["scrim"] = {"value": out["scrim"], "how": "mist (repo token --olin-mist) at 0.82 alpha"}
        derived["scrim_text"] = {"value": out["scrim_text"], "how": "ink (repo token --olin-ink)"}
    else:
        derived["scrim"] = {"value": out["scrim"], "how": "navy-deep #001F40 at 0.74 alpha"}
        derived["muted"] = {"value": out["muted"], "how": "mix(navy, white, 0.70)"}
        derived["danger"] = {"value": out["danger"], "how": "mix(red, white, 0.60)"}
        derived["success"] = {"value": out["success"], "how": "mix(light-green, white, 0.40)"}
    for k in [k for k, v in derived.items() if v is None]:
        del derived[k]
    hues = sorted({n for n in names.values()} | {"olin-blue"})
    return out, derived, changes, hues, ("dark" if dark else "light")


def autofix(s, changes):
    """Re-check contrast; fix failures in place with brand-safe moves. Returns final results."""
    for _ in range(6):
        res = check_scheme(s)
        bad = [x for x in res if not x["ok"]]
        if not bad:
            return res
        r = s["roles"]
        for x in bad:
            pair = x["pair"]
            if pair.startswith("brand: color count"):
                neutral = BRAND["navy"] if s["mode"] == "light" else WHITE
                extra = [c for c in s.get("decor", []) if c.upper() != BRAND["olin-blue"]]
                if extra:
                    changes.append({"role": "decor", "from": ",".join(extra), "to": "-", "why": "too many hue families; decoration dropped first (Olin Blue kept)"})
                    s["decor"] = [c for c in s["decor"] if c.upper() == BRAND["olin-blue"]]
                elif r["secondary"] not in (BRAND["navy"], WHITE):
                    old = r["secondary"]
                    r["secondary"] = neutral
                    r["on_secondary"] = WHITE if s["mode"] == "light" else BRAND["navy"]
                    changes.append({"role": "secondary", "from": old, "to": neutral, "why": "too many hue families; secondary falls back to navy/white"})
                else:
                    old = r["accent"]
                    r["accent"], s["accent_use"] = (BRAND["navy"], "stroke") if s["mode"] == "light" else (BRAND["olin-blue"], "stroke")
                    r["on_accent"] = WHITE
                    changes.append({"role": "accent", "from": old, "to": r["accent"], "why": "still too many hue families; accent falls back"})
            elif pair.startswith("primary/surface"):
                old = r["primary"]
                if s["mode"] == "light":
                    r["primary"], r["on_primary"] = BRAND["navy"], WHITE
                    s["hues"] = sorted(set(s["hues"]) | {"navy"})
                    s["decor"] = sorted(set(s.get("decor", [])) | {BRAND["olin-blue"]})
                    why = "Olin Blue fails 3:1 on this surface; primary becomes Navy, Olin Blue moves to headers/decor"
                else:
                    r["surface"] = "#003062"
                    s["derived"]["surface"] = {"value": "#003062", "how": "mix(navy, black, 0.30)"}
                    why = "surface darkened to navy-shade-30 so Olin Blue reaches 3:1"
                changes.append({"role": "primary/surface", "from": old, "to": r["primary"], "why": why})
            elif pair.startswith("on_accent") or pair.startswith("accent/surface"):
                s["accent_use"] = "fill" if s.get("accent_use") == "stroke" else "stroke"
                if s["accent_use"] == "stroke" and contrast(r["accent"], to_hex(parse(r["surface"]))) < 3:
                    s["accent_use"] = "fill"
                changes.append({"role": "accent", "from": "-", "to": s["accent_use"], "why": "accent usage switched so it passes (fill with label, or stroke)"})
            elif pair.startswith("secondary/surface"):
                s["secondary_use"] = "fill"
                changes.append({"role": "secondary", "from": "outline", "to": "fill", "why": "secondary too low-contrast as an outline label; use as a fill"})
            elif pair.startswith("on_secondary"):
                old = r["secondary"]
                r["secondary"] = BRAND["navy"] if s["mode"] == "light" else WHITE
                r["on_secondary"] = WHITE if s["mode"] == "light" else BRAND["navy"]
                changes.append({"role": "secondary", "from": old, "to": r["secondary"], "why": "secondary fails as outline and as fill; falls back"})
            elif pair.startswith("on_danger"):
                old = r.get("on_danger", WHITE)
                r["on_danger"] = max([WHITE, "#001F40", "#000000"], key=lambda c: contrast(c, r["danger"]))
                changes.append({"role": "on_danger", "from": old, "to": r["on_danger"], "why": f"{pair} failed; best label on the danger fill"})
            elif pair.startswith(("danger", "success")):
                role = pair.split("/")[0]
                base_name = ("red" if s["mode"] == "light" else "red") if role == "danger" else \
                    ("forest" if s["mode"] == "light" else "light-green")
                toward = "#000000" if s["mode"] == "light" else WHITE
                bg = x["bg"]
                for i in range(0, 41):
                    t = i / 50
                    c = mix(BRAND[base_name], toward, t)
                    if contrast(c, bg) >= 4.52:
                        break
                old = r[role]
                r[role] = c
                how = f"mix({base_name}, {'black' if toward == '#000000' else 'white'}, {t:.2f})"
                if t:
                    s["derived"][role] = {"value": c, "how": how}
                changes.append({"role": role, "from": old, "to": c, "why": f"{pair} {x['ratio']}:1 on this surface; {how}"})
            elif pair.startswith(("muted", "text")):
                role = pair.split("/")[0]
                old = r[role]
                ink = WHITE if s["mode"] == "dark" else "#0D2A4A"
                if role == "muted" and old not in ("#455A71", ink):
                    r[role] = "#455A71" if s["mode"] == "light" else WHITE
                else:
                    r[role] = ink   # last resort: muted text = body ink, hierarchy then comes from size/weight
                s["derived"].pop(role, None)
                if r[role] == "#455A71":
                    s["derived"][role] = {"value": "#455A71", "how": "ink-muted-strong (documented derived value)"}
                elif r[role] == "#0D2A4A":
                    s["derived"][role] = {"value": "#0D2A4A", "how": "ink (repo token --olin-ink)"}
                if old != r[role]:
                    changes.append({"role": role, "from": old, "to": r[role], "why": f"{pair} {x['ratio']}:1 failed contrast"})
            elif pair.startswith("brand:"):
                role = pair.split(": ")[1]
                s["derived"][role] = {"value": r.get(role, "?"), "how": "auto (white/ink label)"}
    return check_scheme(s)


def fallback(q, top=1):
    try:
        pals = load_json("palettes.json")["palettes"]
    except FileNotFoundError:
        sys.exit("data/palettes.json is missing, so there is no outside palette to snap from. "
                 "Use the nearest on-brand scheme (--top 3) instead.")
    ranked = sorted(((score_palette(p, q), p) for p in pals), key=lambda x: x[0][0])
    results = []
    for (sc, sd, sa), p in ranked[:top]:
        roles, derived, changes, hues, mode = snap_palette(p)
        s = {"id": f"snapped-{p['id']}", "name": f"On-brand version of {p['name']}", "mode": mode,
             "context": "menu", "hues": hues, "roles": roles, "derived": dict(derived),
             "accent_use": "stroke" if contrast(roles["accent"], roles["surface"]) >= 3 else "fill",
             "secondary_use": "outline", "large_labels": ["primary"], "decor": []}
        res = autofix(s, changes)
        results.append({"source": p, "score": round(sc, 1), "scheme": s, "changes": changes, "check": res})
    return results


def describe_check(res):
    bad = [x for x in res if not x["ok"]]
    txt = [x for x in res if x.get("kind") == "text"]
    worst = min(txt, key=lambda x: x["ratio"] / x["need"]) if txt else None
    line = f"contrast: {'all pairs pass' if not bad else f'{len(bad)} FAILING'}"
    if worst:
        line += f" (tightest text pair: {worst['pair']} {worst['ratio']}:1 vs {worst['need']}:1 [{worst['where']}])"
    return line


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("description")
    ap.add_argument("--top", type=int, default=1, help="show N alternatives")
    ap.add_argument("--raw", action="store_true", help="also return the nearest raw (off-brand) outside palette")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--force-snap", action="store_true", help="skip on-brand schemes, show the snapped fallback")
    a = ap.parse_args(argv)

    q = parse_description(a.description)
    q["raw"] = a.description.lower()
    schemes = load_json("olin-schemes.json")["schemes"]
    ranked = sorted(((score_scheme(s, q), s) for s in schemes), key=lambda x: x[0][0])
    (best_sc, best_sd, best_sa), best = ranked[0]
    close = (not q["dominant_hex"] or best_sd <= CLOSE_DOM) and (not q["accent_hex"] or best_sa <= CLOSE_ACC)
    out = {"query": {k: v for k, v in q.items() if k != "raw"}, "on_brand_match": None, "snapped": None, "raw": None}

    if close and not a.force_snap:
        out["on_brand_match"] = []
        for (sc, sd, sa), s in ranked[: a.top]:
            out["on_brand_match"].append({"id": s["id"], "name": s["name"], "score": round(sc, 1),
                                          "dominant_distance": round(sd, 1), "accent_distance": round(sa, 1),
                                          "check": describe_check(check_scheme(s)),
                                          "matched": {"dominant": s.get("_dom_hit"), "accent": s.get("_acc_hit")},
                                          "scheme": {k: v for k, v in s.items() if not k.startswith("_")}})
    else:
        fb = fallback(q, a.top)
        out["snapped"] = [{"from_palette": f["source"]["id"], "url": f["source"]["url"], "score": f["score"],
                           "changes": f["changes"], "check": describe_check(f["check"]), "scheme": f["scheme"]}
                          for f in fb]
        out["nearest_on_brand_rejected"] = {"id": best["id"], "dominant_distance": round(best_sd, 1),
                                            "accent_distance": round(best_sa, 1)}
    if a.raw:
        pals = load_json("palettes.json")["palettes"]
        sc, p = min(((score_palette(p, q)[0], p) for p in pals), key=lambda x: x[0])
        out["raw"] = {"warning": "OFF-BRAND: raw outside palette, returned only because --raw was asked for",
                      "id": p["id"], "url": p["url"], "colors": p["colors"], "roles": p["roles"]}

    if a.json:
        print(json.dumps(out, indent=1, ensure_ascii=False))
        return 0

    print(f"Understood: dominant={q['dominant'] or '-'}  accent={q['accent'] or '-'}  mode={q['mode'] or 'any'}"
          f"  mood={','.join(q['moods']) or '-'}")
    if out["on_brand_match"]:
        for i, m in enumerate(out["on_brand_match"]):
            s = m["scheme"]
            print(f"\n{'MATCH' if i == 0 else 'alt  '}: {s['id']} — {s['name']} (on-brand, {s['combo']}, {s['mode']})")
            why = []
            if m["matched"]["dominant"]:
                why.append(f"'{q['dominant']}' ~ {m['matched']['dominant']} (ΔE {m['dominant_distance']})")
            if m["matched"]["accent"]:
                why.append(f"'{q['accent']}' ~ {m['matched']['accent']} (ΔE {m['accent_distance']})")
            if q["mode"]:
                why.append(f"mode {s['mode']}")
            shared = set(q["moods"]) & set(s.get("mood", []))
            if shared:
                why.append("mood " + ",".join(sorted(shared)))
            print("  why: " + ("; ".join(why) or "default scheme (no color words)"))
            print("  changes: none (used as defined in data/olin-schemes.json)")
            print("  " + m["check"])
            if s.get("notes"):
                print(f"  notes: {s['notes']}")
            for k, v in s["roles"].items():
                tag = " (derived: " + s["derived"][k].get("name", s["derived"][k]["how"]) + ")" if k in s["derived"] else ""
                print(f"    {k:<13} {v}{tag}")
    else:
        rj = out["nearest_on_brand_rejected"]
        print(f"\nNo on-brand scheme is close (best was {rj['id']}: dominant ΔE {rj['dominant_distance']},"
              f" accent ΔE {rj['accent_distance']}; limits {CLOSE_DOM}/{CLOSE_ACC}).")
        for f in out["snapped"]:
            s = f["scheme"]
            print(f"\nSNAPPED from outside palette {f['from_palette']}  ({f['url']})")
            print("  " + f["check"])
            print("  changes:")
            for c in f["changes"]:
                print(f"    - {c['role']}: {c['from']} -> {c['to']}  ({c['why']})")
            print(f"  hue families: {', '.join(s['hues'])}")
            for k, v in s["roles"].items():
                tag = f" (derived: {s['derived'][k]['how']})" if k in s["derived"] else ""
                print(f"    {k:<13} {v}{tag}")
    if out["raw"]:
        r = out["raw"]
        print(f"\n{r['warning']}\n  {r['id']} {r['url']}\n  colors: {' '.join(r['colors'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
