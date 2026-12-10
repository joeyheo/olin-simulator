#!/usr/bin/env python3
"""Builds data/olin-schemes.json from brand colors (Olin guide p.14) and documented derived values.

Every non-brand color must come from DERIVED below (named, with parent and recipe). The builder
refuses anything else, so the JSON can't drift off-brand. Re-run after editing, then run
check_contrast.py. Standard library only.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from colorlib import BRAND, DATA, WHITE, mix, parse, to_hex  # noqa: E402

B = BRAND
K = "#000000"

# ------------------------------------------------------------------ derived values
# name: (value, parent, how)
DERIVED = {}


def d(name, value, parent, how):
    DERIVED[name] = (to_hex(parse(value)), parent, how)
    return DERIVED[name][0]


MIST = d("mist", "#EEF4F9", "olin-blue", "existing repo token --olin-mist (very pale Olin Blue tint)")
INK = d("ink", "#0D2A4A", "navy", "existing repo token --olin-ink (navy darkened toward black)")
INK_MUTED = d("ink-muted", "#5D6F82", "navy", "existing repo token --ink-muted (desaturated navy grey)")
NAVY_DEEP = d("navy-deep", "#001F40", "navy", "repo shadow color rgba(0,31,64): navy ~55% toward black")
NAVY_30 = d("navy-shade-30", mix(B["navy"], K, 0.30), "navy", "mix(navy, black, 0.30)")
NAVY_T70 = d("navy-tint-70", mix(B["navy"], WHITE, 0.70), "navy", "mix(navy, white, 0.70) — muted text on navy")
NAVY_T85 = d("navy-tint-85", mix(B["navy"], WHITE, 0.85), "navy", "mix(navy, white, 0.85) — pale navy surface")
BLUE_T80 = d("blue-tint-80", mix(B["olin-blue"], WHITE, 0.80), "olin-blue", "mix(olin-blue, white, 0.80) — selected-row fill")
RED_T60 = d("red-tint-60", mix(B["red"], WHITE, 0.60), "red", "mix(red, white, 0.60) — danger text on dark surfaces")
RED_DEEP = d("red-shade-20", mix(B["red"], K, 0.20), "red", "mix(red, black, 0.20) — danger text on tinted light surfaces")
LG_T40 = d("light-green-tint-40", mix(B["light-green"], WHITE, 0.40), "light-green", "mix(light-green, white, 0.40) — success on dark")
DP_60 = d("deep-purple-shade-60", mix(B["deep-purple"], K, 0.60), "deep-purple", "mix(deep-purple, black, 0.60)")
DP_30 = d("deep-purple-shade-30", mix(B["deep-purple"], K, 0.30), "deep-purple", "mix(deep-purple, black, 0.30)")
PURPLE_T92 = d("purple-tint-92", mix(B["purple"], WHITE, 0.92), "purple", "mix(purple, white, 0.92) — lavender page")
ORCHID_T55 = d("orchid-tint-55", mix(B["orchid"], WHITE, 0.55), "orchid", "mix(orchid, white, 0.55) — muted text on deep purple")
TEAL_T90 = d("teal-tint-90", mix(B["teal"], WHITE, 0.90), "teal", "mix(teal, white, 0.90) — pale teal page")
DT_45 = d("deep-teal-shade-45", mix(B["deep-teal"], K, 0.45), "deep-teal", "mix(deep-teal, black, 0.45)")
DT_T70 = d("deep-teal-tint-70", mix(B["deep-teal"], WHITE, 0.70), "deep-teal", "mix(deep-teal, white, 0.70) — muted on deep teal")
FOREST_45 = d("forest-shade-45", mix(B["forest"], K, 0.45), "forest", "mix(forest, black, 0.45)")
FOREST_T70 = d("forest-tint-70", mix(B["forest"], WHITE, 0.70), "forest", "mix(forest, white, 0.70) — muted on forest")
LG_T88 = d("light-green-tint-88", mix(B["light-green"], WHITE, 0.88), "light-green", "mix(light-green, white, 0.88) — pale green page")
ORANGE_T90 = d("orange-tint-90", mix(B["orange"], WHITE, 0.90), "orange", "mix(orange, white, 0.90) — warm page")
YELLOW_T85 = d("yellow-tint-85", mix(B["yellow"], WHITE, 0.85), "yellow", "mix(yellow, white, 0.85) — butter page")
MAG_T92 = d("magenta-tint-92", mix(B["magenta"], WHITE, 0.92), "magenta", "mix(magenta, white, 0.92) — blush page")
MAG_T45 = d("magenta-tint-45", mix(B["magenta"], WHITE, 0.45), "magenta", "mix(magenta, white, 0.45) — magenta stroke on navy")
MAROON_45 = d("maroon-shade-45", mix(B["maroon"], K, 0.45), "maroon", "mix(maroon, black, 0.45)")
MAROON_T75 = d("maroon-tint-75", mix(B["maroon"], WHITE, 0.75), "maroon", "mix(maroon, white, 0.75) — muted on maroon")
SKY_T85 = d("sky-tint-85", mix(B["sky"], WHITE, 0.85), "sky", "mix(sky, white, 0.85) — pale sky page")
SILVER_T80 = d("silver-tint-80", mix(B["silver"], WHITE, 0.80), "silver", "mix(silver, white, 0.80) — neutral page")
GRAY_90 = d("black-tint-90", mix(K, WHITE, 0.90), "black", "mix(black, white, 0.90) — neutral page")
GRAY_15 = d("black-tint-12", mix(K, WHITE, 0.12), "black", "mix(black, white, 0.12) — neutral dark surface")
GRAY_T65 = d("black-tint-68", mix(K, WHITE, 0.68), "black", "mix(black, white, 0.68) — muted text on black")
INK_MUTED_STRONG = d("ink-muted-strong", mix("#5D6F82", "#0D2A4A", 0.30), "navy", "mix(ink-muted, ink, 0.30) — muted text on translucent HUD glass")
DT_65 = d("deep-teal-shade-65", mix(B["deep-teal"], K, 0.65), "deep-teal", "mix(deep-teal, black, 0.65)")
FOREST_65 = d("forest-shade-65", mix(B["forest"], K, 0.65), "forest", "mix(forest, black, 0.65)")
SILVER_T85 = d("silver-tint-85", mix(B["silver"], WHITE, 0.85), "silver", "mix(silver, white, 0.85) — neutral page")
DP_MUTED = d("deep-purple-tint-30", mix(B["deep-purple"], WHITE, 0.30), "deep-purple", "mix(deep-purple, white, 0.30) — muted text on lavender")
GRAY_40 = d("black-tint-40", mix(K, WHITE, 0.40), "black", "mix(black, white, 0.40) — muted text on white (high contrast)")

# translucent layers: brand or derived color at an alpha (the opaque part is what the brand check sees)
def rgba(hex_, a):
    r, g, b, _ = parse(hex_)
    return f"rgba({int(r)},{int(g)},{int(b)},{a})"


# ------------------------------------------------------------------ templates
def light(**over):
    r = dict(
        background=MIST, surface=WHITE, primary=B["olin-blue"], on_primary=WHITE,
        secondary=B["navy"], on_secondary=WHITE, accent=B["navy"], on_accent=WHITE,
        text=INK, muted=INK_MUTED, danger=RED_DEEP, on_danger=WHITE, success=B["forest"], focus=B["navy"],
        disabled=B["silver"], border=rgba(B["navy"], 0.14), scrim=rgba(MIST, 0.82), scrim_text=INK,
    )
    r.update(over)
    return {k: v for k, v in r.items() if v is not None}


def dark(**over):
    r = dict(
        background=NAVY_DEEP, surface=B["navy"], primary=B["olin-blue"], on_primary=WHITE,
        secondary=WHITE, on_secondary=B["navy"], accent=B["lime"], on_accent=B["navy"],
        text=WHITE, muted=NAVY_T70, danger=RED_T60, on_danger=NAVY_DEEP, success=LG_T40, focus=WHITE,
        disabled=rgba(WHITE, 0.38), border=rgba(WHITE, 0.16), scrim=rgba(NAVY_DEEP, 0.74), scrim_text=WHITE,
    )
    r.update(over)
    return {k: v for k, v in r.items() if v is not None}


SCHEMES = []


def S(id, name, combo, mode, hues, roles, *, use=("menu", "modal"), context="menu", accent_use="fill",
      secondary_use="outline", large=("primary",), decor=(), dominant=None, accent_hex=None,
      mood=(), celebratory=False, notes=""):
    SCHEMES.append(dict(
        id=id, name=name, combo=combo, mode=mode, use=list(use), context=context, hues=list(hues),
        roles=roles, accent_use=accent_use, secondary_use=secondary_use, large_labels=list(large),
        decor=list(decor), dominant=dominant, accent_hex=accent_hex, mood=list(mood),
        celebratory=celebratory, notes=notes,
    ))


BL, NV = B["olin-blue"], B["navy"]

# ---- the ten p.15 combinations, light (white panels) and dark (navy panels) ----
S("c1-light", "Olin Blue + Navy, light", "C1", "light", ["olin-blue", "navy"],
  light(), dominant=BL, accent_hex=NV, mood=["calm", "corporate", "clean"],
  notes="Default. Navy carries text, focus and secondary; blue carries the one primary action and headers.")
S("c1-dark", "Olin Blue + Navy, dark", "C1", "dark", ["olin-blue", "navy"],
  dark(accent=BL, on_accent=WHITE), large=("primary", "accent"), accent_use="stroke", dominant=NV, accent_hex=BL,
  mood=["calm", "night"], notes="Accent is Olin Blue used as stroke/underline only.")
S("c2-light", "Blue + Navy + Magenta, light", "C2", "light", ["olin-blue", "navy", "magenta"],
  light(accent=B["magenta"], on_accent=WHITE), accent_use="stroke", decor=[B["magenta"]],
  dominant=BL, accent_hex=B["magenta"], mood=["playful", "bold"],
  notes="Magenta for selection bars, badges and new-item dots (4.3:1 on white: stroke/large only).")
S("c2-dark", "Blue + Navy + Magenta, dark", "C2", "dark", ["olin-blue", "navy", "magenta"],
  dark(accent=MAG_T45, on_accent=NAVY_DEEP), accent_use="stroke", decor=[B["magenta"]],
  dominant=NV, accent_hex=B["magenta"], mood=["playful", "night", "bold"],
  notes="Full Magenta only as decoration (rings, circles); the lighter magenta tint for strokes on navy.")
S("c3-light", "Blue + Navy + Lime, light", "C3", "light", ["olin-blue", "navy", "lime"],
  light(accent=B["lime"], on_accent=INK), decor=[B["lime"]],
  dominant=BL, accent_hex=B["lime"], mood=["fresh", "playful", "energetic"],
  notes="Lime is a fill with ink text (never text on white: 1.7:1).")
S("c3-dark", "Blue + Navy + Lime, dark", "C3", "dark", ["olin-blue", "navy", "lime"],
  dark(), accent_use="stroke", decor=[B["lime"]], dominant=NV, accent_hex=B["lime"],
  mood=["fresh", "night", "techy"], notes="Lime selection bars glow on navy (5.5:1).")
S("c4-light", "Blue + Navy + Black, light", "C4", "light", ["olin-blue", "navy", "black"],
  light(text=K, accent=K, on_accent=WHITE, focus=K), accent_use="stroke",
  dominant=BL, accent_hex=K, mood=["serious", "clean", "editorial"])
S("c4-dark", "Blue + Navy + Black, dark", "C4", "dark", ["olin-blue", "navy", "black"],
  dark(background=K, surface=GRAY_15, accent=BL, on_accent=WHITE, muted=GRAY_T65, secondary=WHITE),
  accent_use="stroke", dominant=K, accent_hex=BL, mood=["serious", "night", "cinematic"],
  notes="Black page, near-black panels, navy only in headers.")
S("c5-light", "Blue + Navy + Magenta + Lime, light", "C5", "light", ["olin-blue", "navy", "magenta", "lime"],
  light(accent=B["magenta"], on_accent=WHITE), accent_use="stroke", decor=[B["magenta"], B["lime"]],
  dominant=BL, accent_hex=B["magenta"], mood=["playful", "festive"],
  notes="Lime only in decoration (dots, rings).")
S("c5-dark", "Blue + Navy + Magenta + Lime, dark", "C5", "dark", ["olin-blue", "navy", "magenta", "lime"],
  dark(), accent_use="stroke", decor=[B["magenta"], B["lime"]], dominant=NV, accent_hex=B["lime"],
  mood=["playful", "festive", "night"])
S("c6-light", "Blue + Navy + Teal + Magenta, light", "C6", "light", ["olin-blue", "navy", "teal", "magenta"],
  light(accent=B["teal"], on_accent=INK), decor=[B["teal"], B["magenta"]],
  dominant=BL, accent_hex=B["teal"], mood=["fresh", "playful"],
  notes="Teal is a fill with ink text (2.85:1 on white, so never a stroke-only signal on white).")
S("c6-dark", "Blue + Navy + Teal + Magenta, dark", "C6", "dark", ["olin-blue", "navy", "teal", "magenta"],
  dark(accent=B["teal"], on_accent=NAVY_DEEP), accent_use="stroke", decor=[B["teal"], B["magenta"]],
  dominant=NV, accent_hex=B["teal"], mood=["fresh", "night"])
S("c7-light", "Blue + Navy + Light green + Deep purple, light", "C7", "light",
  ["olin-blue", "navy", "light-green", "deep-purple"],
  light(secondary=B["deep-purple"], accent=B["light-green"], on_accent=INK), decor=[B["light-green"], B["deep-purple"]],
  dominant=BL, accent_hex=B["light-green"], mood=["natural", "calm", "fresh"],
  notes="Deep purple as the secondary (outline) color, 11.9:1 on white.")
S("c7-dark", "Blue + Navy + Light green + Deep purple, dark", "C7", "dark",
  ["olin-blue", "navy", "light-green", "deep-purple"],
  dark(background=DP_60, surface=B["deep-purple"], accent=B["light-green"], on_accent=DP_60,
       muted=ORCHID_T55, scrim=rgba(DP_60, 0.76), border=rgba(WHITE, 0.16)),
  accent_use="stroke", decor=[B["light-green"]], dominant=B["deep-purple"], accent_hex=B["light-green"],
  mood=["natural", "night", "mysterious"])
S("c8-light", "Blue + Navy + Black + Lime, light", "C8", "light", ["olin-blue", "navy", "black", "lime"],
  light(text=K, accent=B["lime"], on_accent=K, focus=K), decor=[B["lime"]],
  dominant=BL, accent_hex=B["lime"], mood=["bold", "techy", "sporty"])
S("c8-dark", "Blue + Navy + Black + Lime, dark", "C8", "dark", ["olin-blue", "navy", "black", "lime"],
  dark(background=K, surface=GRAY_15, muted=GRAY_T65, accent=B["lime"], on_accent=K),
  accent_use="stroke", decor=[B["lime"]], dominant=K, accent_hex=B["lime"], mood=["bold", "techy", "night", "sporty"])
S("c9-light", "Blue + Navy + Teal + Black + Lime, light", "C9", "light",
  ["olin-blue", "navy", "teal", "black", "lime"],
  light(text=K, accent=B["teal"], on_accent=K, focus=K), decor=[B["teal"], B["lime"]], celebratory=True,
  dominant=BL, accent_hex=B["teal"], mood=["festive", "energetic"],
  notes="Four extra colors: celebratory screens only (completion, credits).")
S("c9-dark", "Blue + Navy + Teal + Black + Lime, dark", "C9", "dark",
  ["olin-blue", "navy", "teal", "black", "lime"],
  dark(background=K, accent=B["lime"], on_accent=K), accent_use="stroke", decor=[B["teal"], B["lime"]],
  celebratory=True, dominant=NV, accent_hex=B["lime"], mood=["festive", "night"])
S("c10-light", "Blue + Navy + Magenta + Orange + Lime, light", "C10", "light",
  ["olin-blue", "navy", "magenta", "orange", "lime"],
  light(accent=B["orange"], on_accent=INK), decor=[B["magenta"], B["orange"], B["lime"]], celebratory=True,
  dominant=BL, accent_hex=B["orange"], mood=["festive", "warm", "playful"],
  notes="Four extra colors: celebratory screens only.")
S("c10-dark", "Blue + Navy + Magenta + Orange + Lime, dark", "C10", "dark",
  ["olin-blue", "navy", "magenta", "orange", "lime"],
  dark(accent=B["orange"], on_accent=NAVY_DEEP), accent_use="stroke", decor=[B["magenta"], B["orange"], B["lime"]],
  celebratory=True, dominant=NV, accent_hex=B["orange"], mood=["festive", "warm", "night"])

# ---- HUD over the live scene: tested over snow-midday ... 2 AM night ----
HUD_HUES = ["olin-blue", "navy", "orange", "yellow"]
HUD_DECOR = [BL, B["orange"], B["yellow"]]   # landmarks / traditions / hoppers category colors
S("hud-light", "HUD, white glass (current look)", "C1 + categories", "light", HUD_HUES,
  light(surface=rgba(WHITE, 0.94), background=rgba(WHITE, 0.90), primary=NV, accent=NV, on_accent=WHITE,
        muted=INK_MUTED_STRONG, danger=RED_DEEP, scrim=rgba(NAVY_DEEP, 0.32), scrim_text=None),
  large=(),
  use=["hud"], context="hud", accent_use="stroke", decor=HUD_DECOR, dominant=BL, accent_hex=NV, mood=["clean", "calm"],
  notes="Matches src/style.css --panel. Accent is Navy so Orange/Yellow stay category-only (the live interact prompt's orange stripe reuses the traditions color: flagged).")
S("hud-light-snow", "HUD for bright snow days", "C1 + categories", "light", HUD_HUES,
  light(surface=rgba(WHITE, 0.97), background=rgba(WHITE, 0.94), border=rgba(B["navy"], 0.30), primary=NV,
        accent=NV, on_accent=WHITE, muted=INK_MUTED_STRONG, danger=RED_DEEP,
        scrim=rgba(NAVY_DEEP, 0.40), scrim_text=None),
  large=(),
  use=["hud"], context="hud", accent_use="stroke", decor=HUD_DECOR, dominant=BL, accent_hex=NV, mood=["clean", "winter"],
  notes="On white snow, panels lose their edge: raise border alpha to 0.30 and keep the shadow.")
S("hud-dark", "HUD, navy glass", "C1 + categories", "dark", HUD_HUES,
  dark(surface=rgba(NAVY_30, 0.90), background=rgba(NAVY_DEEP, 0.86), accent=BL, on_accent=WHITE),
  use=["hud"], context="hud", accent_use="stroke", large=("primary", "accent"), decor=HUD_DECOR, dominant=NV, accent_hex=BL,
  mood=["night", "calm"], notes="For the 2 AM preset or a dark-HUD setting.")
S("hud-night", "HUD for 2 AM", "C1 + categories", "dark", HUD_HUES,
  dark(surface=rgba(NAVY_DEEP, 0.90), background=rgba(NAVY_DEEP, 0.80), accent=BL, on_accent=WHITE,
       border=rgba(BL, 0.45)),
  use=["hud"], context="hud", accent_use="stroke", large=("primary", "accent"), decor=HUD_DECOR, dominant=NAVY_DEEP, accent_hex=BL,
  mood=["night"], notes="Blue-tinted border keeps panel edges visible against a dark sky.")
S("hud-high-contrast", "HUD, high contrast", "C4", "light", ["olin-blue", "navy", "black"],
  light(surface=WHITE, background=WHITE, text=K, muted=GRAY_40, focus=K, border=K, accent=K, on_accent=WHITE,
        scrim=rgba(K, 0.6), scrim_text=WHITE),
  use=["hud", "menu", "modal"], context="hud", accent_use="stroke", dominant=K, accent_hex=BL,
  mood=["accessible"], notes="Opaque panels, black text and borders. For a high-contrast setting.")

# ---- menus over the live scene ----
S("menu-over-scene-light", "Pause menu, light card over navy scrim", "C1", "light", ["olin-blue", "navy"],
  light(scrim=rgba(NAVY_DEEP, 0.62), scrim_text=WHITE), dominant=BL, accent_hex=NV, mood=["calm", "clean"],
  notes="Scrim heavy enough that white text on it passes over snow (the hard case).")
S("menu-over-scene-dark", "Pause menu, navy card over navy scrim", "C1", "dark", ["olin-blue", "navy"],
  dark(surface=NAVY_30, accent=BL, on_accent=WHITE), accent_use="stroke", large=("primary", "accent"),
  dominant=NV, accent_hex=BL, mood=["calm", "night"])

# ---- extended combinations (not on p.15; the guide allows other combinations) ----
S("purple-gold-dark", "Deep purple with gold accents, dark", "extended", "dark",
  ["olin-blue", "deep-purple", "purple", "yellow"],
  dark(background=DP_60, surface=B["deep-purple"], secondary=WHITE, on_secondary=B["deep-purple"],
       accent=B["yellow"], on_accent=DP_60, focus=B["yellow"], muted=ORCHID_T55, scrim=rgba(DP_60, 0.78),
       border=rgba(B["orchid"], 0.35)),
  accent_use="stroke", decor=[B["purple"], B["yellow"]], dominant=B["deep-purple"], accent_hex=B["yellow"],
  mood=["regal", "night", "celebratory"],
  notes="Orchid/Deep purple is one family; Purple decor counts as a second. Olin Blue stays the primary button.")
S("purple-gold-light", "Purple with gold accents, light", "extended", "light",
  ["olin-blue", "deep-purple", "purple", "yellow"],
  light(background=PURPLE_T92, secondary=B["purple"], accent=B["yellow"], on_accent=DP_60, focus=B["deep-purple"],
        text=DP_60, muted=DP_MUTED, scrim=rgba(PURPLE_T92, 0.84), scrim_text=DP_60, border=rgba(B["purple"], 0.18)),
  decor=[B["deep-purple"], B["yellow"]], dominant=B["purple"], accent_hex=B["yellow"],
  mood=["regal", "playful"], notes="Header band in Deep purple, gold for selected/new.")
S("teal-light", "Teal, light", "extended", "light", ["olin-blue", "navy", "teal"],
  light(background=TEAL_T90, accent=B["teal"], on_accent=INK, secondary=B["deep-teal"], scrim=rgba(TEAL_T90, 0.84)),
  decor=[B["teal"]], dominant=B["teal"], accent_hex=B["teal"], mood=["fresh", "calm", "aquatic"])
S("teal-dark", "Deep teal, dark", "extended", "dark", ["olin-blue", "teal", "lime"],
  dark(background=DT_65, surface=DT_45, muted=DT_T70, accent=B["lime"], on_accent=DT_45,
       scrim=rgba(DT_65, 0.78)),
  accent_use="stroke", decor=[B["teal"], B["lime"]], dominant=B["deep-teal"], accent_hex=B["lime"],
  mood=["aquatic", "night", "techy"])
S("green-light", "Light green, light", "extended", "light", ["olin-blue", "navy", "light-green"],
  light(background=LG_T88, accent=B["light-green"], on_accent=INK, secondary=B["forest"], scrim=rgba(LG_T88, 0.84),
        success=B["forest"]),
  decor=[B["light-green"]], dominant=B["light-green"], accent_hex=B["light-green"], mood=["natural", "spring", "fresh"],
  notes="Success uses a check icon + label so it stays distinct from the green theme.")
S("forest-dark", "Forest, dark", "extended", "dark", ["olin-blue", "light-green", "yellow"],
  dark(background=FOREST_65, surface=FOREST_45, muted=FOREST_T70, accent=B["yellow"], on_accent=FOREST_65,
       success=LG_T40, scrim=rgba(FOREST_65, 0.78)),
  accent_use="stroke", decor=[B["light-green"], B["yellow"]], dominant=B["forest"], accent_hex=B["yellow"],
  mood=["natural", "earthy", "night"])
S("orange-warm-light", "Orange and yellow, warm light", "extended", "light", ["olin-blue", "navy", "orange", "yellow"],
  light(background=ORANGE_T90, accent=B["orange"], on_accent=INK, scrim=rgba(ORANGE_T90, 0.84)),
  decor=[B["orange"], B["yellow"]], dominant=B["orange"], accent_hex=B["yellow"], mood=["warm", "autumn", "playful"],
  notes="Autumn feel; same hues as the HUD category set.")
S("yellow-sunny-light", "Sunny yellow, light", "extended", "light", ["olin-blue", "navy", "yellow"],
  light(background=YELLOW_T85, accent=B["yellow"], on_accent=INK, scrim=rgba(YELLOW_T85, 0.84), danger=RED_DEEP),
  decor=[B["yellow"]], dominant=B["yellow"], accent_hex=B["yellow"], mood=["sunny", "playful", "warm"])
S("magenta-pop-light", "Magenta pop, light", "extended", "light", ["olin-blue", "navy", "magenta", "orange"],
  light(background=MAG_T92, accent=B["magenta"], on_accent=WHITE, scrim=rgba(MAG_T92, 0.84), danger=RED_DEEP),
  accent_use="stroke", decor=[B["magenta"], B["orange"]], dominant=B["magenta"], accent_hex=B["orange"],
  mood=["playful", "bold", "pop"], notes="Danger darkened so it isn't confused with the magenta theme; always iconed.")
S("magenta-pop-dark", "Magenta on navy, dark", "extended", "dark", ["olin-blue", "navy", "magenta", "yellow"],
  dark(accent=MAG_T45, on_accent=NAVY_DEEP, focus=B["yellow"]), accent_use="stroke",
  decor=[B["magenta"], B["yellow"]], dominant=B["magenta"], accent_hex=B["yellow"], mood=["playful", "night", "pop"])
S("maroon-dark", "Maroon and red, dark", "extended", "dark", ["olin-blue", "red", "orange"],
  dark(background=MAROON_45, surface=B["maroon"], muted=MAROON_T75, accent=B["orange"], on_accent=MAROON_45,
       danger=RED_T60, scrim=rgba(MAROON_45, 0.78)),
  accent_use="stroke", decor=[B["red"], B["orange"]], dominant=B["maroon"], accent_hex=B["orange"],
  mood=["warm", "dramatic", "night"],
  notes="Theme is red family, so danger must lean on icon + label (⚠ Reset) more than color.")
S("sky-light", "Sky, airy light", "extended", "light", ["olin-blue", "navy", "sky"],
  light(background=SKY_T85, accent=B["sky"], on_accent=INK, scrim=rgba(SKY_T85, 0.84)),
  decor=[B["sky"]], dominant=B["sky"], accent_hex=B["sky"], mood=["airy", "calm", "winter"])
S("orchid-light", "Orchid, soft light", "extended", "light", ["olin-blue", "navy", "orchid"],
  light(background=PURPLE_T92, accent=B["orchid"], on_accent=INK, secondary=B["deep-purple"],
        scrim=rgba(PURPLE_T92, 0.84)),
  decor=[B["orchid"]], dominant=B["orchid"], accent_hex=B["orchid"], mood=["soft", "playful", "pastel"])
S("silver-neutral-light", "Silver neutral, light", "extended", "light", ["olin-blue", "navy"],
  light(background=SILVER_T85, scrim=rgba(SILVER_T85, 0.84)),
  dominant=B["silver"], accent_hex=BL, mood=["minimal", "neutral", "clean"],
  notes="Mostly neutral; Olin Blue is the only saturated color.")
S("mono-black-white", "Black and white, high contrast", "C4", "light", ["olin-blue", "navy", "black"],
  light(background=GRAY_90, text=K, muted=GRAY_40, focus=K, accent=K, on_accent=WHITE, border=K,
        scrim=rgba(K, 0.62), scrim_text=WHITE),
  accent_use="stroke", dominant=K, accent_hex=BL, mood=["accessible", "minimal", "editorial"])
S("navy-website-dark", "Navy panels, blue titles (olin.edu style)", "C1", "dark", ["olin-blue", "navy"],
  dark(surface=NV, background=NAVY_DEEP, accent=BL, on_accent=WHITE, secondary=BLUE_T80, on_secondary=NAVY_DEEP),
  accent_use="stroke", large=("primary", "accent"), dominant=NV, accent_hex=BL, mood=["corporate", "calm"],
  notes="After the website example (guide p.26): navy fields, Olin Blue section titles, white cards.")


def main():
    brand_hex = {v.upper() for v in BRAND.values()} | {WHITE}
    derived_by_hex = {v[0]: (k, v[1], v[2]) for k, v in DERIVED.items()}
    out = []
    for s in SCHEMES:
        dv = {}
        for role, val in list(s["roles"].items()) + [(f"decor[{i}]", c) for i, c in enumerate(s["decor"])]:
            base = to_hex(parse(val))
            if base in brand_hex:
                if not val.startswith("#"):
                    dv[role] = {"value": val, "from": next(k for k, h in BRAND.items() if h.upper() == base)
                                if base != WHITE else "white", "how": "brand/white color at alpha"}
                continue
            if base not in derived_by_hex:
                sys.exit(f"{s['id']}.{role}: {val} is not brand and not in DERIVED")
            name, parent, how = derived_by_hex[base]
            dv[role] = {"value": val, "name": name, "from": parent, "how": how}
        s["derived"] = dv
        out.append(s)
    doc = {
        "about": "On-brand color schemes for Olin Simulator menus and HUD. Built by scripts/build_schemes.py "
                 "from Olin Branding Guidelines p.14 hex values plus documented derived values. "
                 "Check with scripts/check_contrast.py.",
        "brand": BRAND,
        "derived_values": {k: {"value": v[0], "from": v[1], "how": v[2]} for k, v in DERIVED.items()
                           if any(x.get("name") == k for sc in out for x in sc["derived"].values())},
        "excluded": {"dark-orange-under-yellow": "label reads #CF1D39, swatch ~#D15526; open question, never used"},
        "schemes": out,
    }
    path = os.path.join(DATA, "olin-schemes.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
        f.write("\n")
    # second pass: can this scheme show the fixed category colors (blue ●, orange ■, yellow ★)?
    import check_contrast as cc
    cc._GLOBAL_DERIVED = None
    for sc in doc["schemes"]:
        res = cc.check_brand(dict(sc, shows_categories=True))
        sc["category_colors_ok"] = all(x["ok"] for x in res)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print("category colors OK in:", sum(sc["category_colors_ok"] for sc in doc["schemes"]), "schemes")
    print(f"wrote {len(out)} schemes, {len(DERIVED)} derived values -> {path}")


if __name__ == "__main__":
    main()
