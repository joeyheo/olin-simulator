# Olin brand, distilled for game UI

Source: *Olin College of Engineering Branding Guidelines* (27-page PDF, image-only, no text layer). Read page by page as images on 2026-12-10. This file paraphrases the rules that matter for menus and HUD. The PDF itself is **not** in this repo (the repo is public) and must not be added.

Where this file and a user prompt disagree, the PDF wins. Page numbers refer to the PDF's printed folios ("p.14").

## What the guide covers (p.2)

1. Identifier and configurations (pp.3–8)
2. Typography (pp.9–12)
3. Brand colors (pp.13–15)
4. Brand assets and imagery (pp.16–18)
5. Brand in use: examples (pp.19–26)
6. Contacts at the Office of Strategic Communication (p.27)

## Identifier: do not use (pp.4–8)

- The identifier (oval "O" symbol plus "Olin College of Engineering" wordmark) is for "communicating on behalf of the entire institution" (p.4). One-off program identifiers are "strongly discouraged" (p.6). Modifying it is forbidden: no recoloring, no fill inside the O, no skewing, no new modifiers, no shadows (p.8).
- **Olin Simulator is unofficial and fan-made.** So the game must not use, redraw, trace or imitate the oval symbol or the wordmark. That includes CSS-drawn ovals that read as the symbol, oval-in-a-gradient-bar compositions, and the "Olin College *of Engineering*" bold/light lockup.
- Saying "Olin" in running text is fine (it's the subject of the game). Setting "Olin College of Engineering" in the bold/light wordmark style is not.
- Keep a visible line on the title screen, such as "Unofficial, fan-made. Not affiliated with Olin College." Use sentence case and a size of at least 12px.
- Open question: the current splash (`.splash-emblem::after` in `src/style.css`) draws a white oval ring on a navy-to-blue gradient beside the words "UNOFFICIAL CAMPUS EXPLORER". That is close to the identifier's composition. Flag it in reviews and offer a replacement built from graphic-language elements (dotted rings, an arrow in a circle). Don't change it unless asked.

## Color (p.14, combinations p.15)

The guide (p.14) says to "always use the correct color formulas" and that the school colors are "supported by a host of bright, clean colors". The hex values below were transcribed from p.14 at high zoom and checked against the swatches. The names are this skill's labels, not Olin's.

| Group | Label | Hex | CMYK as printed |
|---|---|---|---|
| School | Olin Blue | `#009BDF` | 100.15.0.0 |
| School | Navy | `#00458C` | 100.75.0.20 |
| School | Silver | `#A7A9AC` | 0.0.0.40 |
| School | Black | `#000000` | 0.0.0.100 |
| Extended | Red | `#E31D3C` | 5.100.80.0 |
| Extended | Orange | `#F47920` | 0.65.100.0 |
| Extended | Yellow | `#FFC20E` | 0.25.100.0 |
| Extended | Lime | `#C0D028` | 25.0.100.0 |
| Extended | Light green | `#8EBE3F` | 50.5.100.0 |
| Extended | Green | `#349E49` | 80.15.100.0 |
| Extended | Teal | `#26AAA5` | 75.10.40.0 |
| Extended | Sky | `#6BC1D3` | 55.5.15.0 |
| Extended | Purple | `#7B5AA6` | 60.75.0.0 |
| Extended | Orchid | `#C77EB5` | 20.60.0.0 |
| Extended | Magenta | `#ED037C` | 0.100.15.0 |
| Monochromatic pairing | Maroon (with Red) | `#750324` | 20.100.70.50 |
| Monochromatic pairing | Forest (with Light green) | `#00653E` | 100.50.100.10 |
| Monochromatic pairing | Deep teal (with Teal) | `#00677E` | 100.50.40.10 |
| Monochromatic pairing | Deep purple (with Orchid) | `#511C74` | 75.100.0.25 |

**Excluded, open question:** the dark orange paired under Yellow is labelled `HEX CF1D39` (CMYK 10.100.80.5), but the swatch renders as a burnt orange of about `#D15526`. `#CF1D39` is a crimson almost identical to Red, so the label is probably a typo. Don't use either value until Olin confirms it. The finder never returns it.

### Combinations (p.15)

"Rule of thumb is use 3 other colors with the Olin Blue." The guide also says "feel free to use other color combinations; these have been the ones we have seen work best." These are the ten combinations it shows, in its order:

| # | Colors with Olin Blue | Count |
|---|---|---|
| C1 | Navy | 1 |
| C2 | Navy, Magenta | 2 |
| C3 | Navy, Lime | 2 |
| C4 | Navy, Black | 2 |
| C5 | Navy, Magenta, Lime | 3 |
| C6 | Navy, Teal, Magenta | 3 |
| C7 | Navy, Light green, Deep purple | 3 |
| C8 | Navy, Black, Lime | 3 |
| C9 | Navy, Teal, Black, Lime | 4 |
| C10 | Navy, Magenta, Orange, Lime | 4 |

Every combination includes Navy. In all of them Olin Blue is the largest circle, Navy is second, and the others are progressively smaller. Read that as the proportions too: blue dominates, navy supports, and the extended colors are small accents.

### How the color limit is counted (this skill's decision)

The guide gives "Olin Blue + about 3" without defining what counts. For UI we count it like this:

1. **Count hue families, not hex codes.** A brand color and its documented monochromatic partner count as one (Orchid with Deep purple, Teal with Deep teal, Light green with Forest, Red with Maroon). A tint or shade derived from a brand color counts as that color.
2. **Olin Blue is always present** on every screen, at least as the focus ring or the primary action, and it doesn't count toward the 3.
3. **Navy counts** as one of the 3 when it's used as a fill or a text color. It appears in every p.15 combination, so most screens spend one of their 3 on Navy.
4. **Neutrals are free:** white, Black, Silver, and any near-white or near-black tint used only for surfaces, borders, scrims, disabled states and body text. (When Black is used as a *featured* color, as in C4/C8/C9, it counts.)
5. **Status colors are free when they act as status.** Danger (Red family) and success (Green family) don't count while they're limited to status signals: an icon plus a label, a small badge, a field outline or a toast stripe. If they're used as decoration, a large fill or a theme color, they count.
6. **Category colors in the HUD count.** Landmarks blue, traditions orange and hoppers yellow make the HUD palette Blue + Navy + Orange + Yellow, which is Blue plus 3. Adding another hue to the HUD (Magenta, say) would break the limit. Use shape or icon to tell things apart instead.
7. Four extra colors is the documented maximum (C9, C10). Use four only on celebratory or one-off screens such as a completion screen, never on settings or modals.

### Derived values

White and tints or shades of brand colors are allowed for surfaces, borders and scrims. Every derived value lives in `data/olin-schemes.json` under `derived`, with its parent color and how it was derived. The repo already has some:

- `--olin-ink: #0d2a4a`, a deep navy for text (derived from Navy, darker)
- `--olin-mist: #eef4f9`, a pale blue surface (derived from Olin Blue, a tint)
- `--ink-muted: #5d6f82`, a navy-grey for muted text (derived)
- `--panel: rgba(255,255,255,0.94)` (white at alpha)

### Contrast facts to remember

- White on Olin Blue is about 3.1:1. That passes only for large text (24px+, or 18.66px+ bold) and UI parts. Use **Olin Blue for fills, large type, icons and focus rings, not body text.** On a blue button, use bold text at 18.66px or more, or put Navy text on a pale tint instead.
- Navy on white is about 9.4:1, so it can carry body text anywhere.
- Red `#E31D3C` and Green `#349E49` have similar lightness. Never tell danger and success apart by color alone; always pair them with an icon (⚠ / ✓) and a word.
- Yellow, Lime and Light green are very light. They never carry text on white; put Navy or Black text on them instead.

## Typography (pp.10–12)

- Families: **DIN OT** (Light to Black, plus Condensed) and **Crimson Pro** (Light to Black). The guide's own substitutes are Arial and Times New Roman (p.10). This repo instead uses **Barlow** and **Barlow Semi Condensed** as the DIN stand-in and loads the real **Crimson Pro** from Google Fonts. Keep those. Don't add font families. (`index.html` also loads JetBrains Mono. Leave it, but don't spread it into menus.)
- Roles, as the guide uses them: DIN bold or black for headlines; DIN regular for body and UI; Crimson Pro italic for pull quotes, captions and "voice" lines (the guide's own captions are blue Crimson italic). In game UI: Barlow for everything functional, Barlow Semi Condensed for compact labels and numbers, Crimson Pro for lore and flavor text and the occasional italic aside.
- Hierarchy (p.11): "use the fewest possible typographic changes". A big jump in importance gets a big jump in **size**. Use **weight** for emphasis and subtler levels, and **color or value** for small shifts. Every shift should look intentional and be easy to scan.
- Don'ts (p.12):
  - ALL CAPS for emphasis ("the typographic equivalent of SHOUTING"). Short display titles and small eyebrow labels in caps are fine; the guide's own section openers and kickers do that.
  - Initial Caps in headlines: "We're not a newspaper… our tone is more informal and conversational. Use sentence style capitalization."
  - Forced justification of body copy.
  - Type that is too light or too small to read ("keep the legibility of content—and the age of your readership—in mind").
  - Several colors inside one block of text ("an unpleasantly staccato reading experience").
  - Graphic gestures laid over words ("Legibility is paramount!").

## Graphic language (pp.3, 7, 16, 18, examples pp.20–26)

"Vital, iterative, experimental" (p.18). The visual gestures are:

- **Dotted and dashed rings**, often several overlapping and slightly offset, in a thin stroke (cover, pp.3, 7, and the background of every example page).
- **Overlapping circles**: solid flat circles that overlap, like the p.15 combination diagrams, and big photo circles framed by a thick colored ring (p.16).
- **Arrows**: a chevron-headed arrow, solid or outlined, often inside a solid circle or a dotted circle or square (p.18). Arrows mark calls to action and "next" (the arrow-in-circle on the p.11 annual-report example).
- **Diagonal hatching**: thin parallel 45° lines (pp.16, 18).
- **Sine waves**: several thin, phase-shifted dotted sine strokes (p.18).
- **Halftone dot grid**: the "gesture" tile on p.19.
- In-use examples (pp.20–23) also show **smooth two-color gradients** between brand colors (blue to purple, orange to magenta, navy to blue). Keep them between neighbouring brand hues, and never under body text.

Using them in game UI: as decoration on title and pause backdrops, as section dividers, as loading and transition motifs (rings that draw on, waves that slide), and as focus or selection ornament (a dotted ring around a selected badge). Keep them **out from under text** (p.12) and out of the HUD's reading zones.

## Imagery and voice (pp.11–12, 17)

- Photography shows the community "from the perspective of the community members themselves", work that is "active, iterative and experimental", and nothing "sterile or commercial" (p.17). The game has no photos; carry that spirit in copy and illustration.
- Voice: **informal and conversational** (p.12). Use sentence case, plain verbs and second person, with a little wit. Write "Jump back in" rather than "RESUME GAME", and "Reset hopper progress?" rather than "WARNING: DATA LOSS". Exclamation marks and a light emoticon appear in the admissions example (p.20), so playfulness is on-brand, but keep it light.

## Composition cues from "Brand in use" (pp.19–26)

- Navy and Olin Blue full-bleed fields with white type for headers. White pages with navy and blue type for content (website p.26, PowerPoint p.25).
- Content in circles, with a thick colored ring as the frame (prospectus p.21, admissions p.20).
- Big confident numerals in circles for stats (fact sheet p.24). That maps well onto progress counters ("12 / 30").
- Navy panels with Olin Blue section titles and white cards (website p.26). This is the template for the dark (navy) scheme variants.

## Checklist (used by the rubric in SKILL.md)

- [ ] No identifier: no oval symbol, wordmark lockup or lookalike.
- [ ] "Unofficial, fan-made" line visible on the title screen.
- [ ] Olin Blue present, plus 3 or fewer counted hue families (see the counting rules above).
- [ ] Only brand hex codes or documented derived values. Nothing from the excluded dark orange.
- [ ] Barlow, Barlow Semi Condensed and Crimson Pro only.
- [ ] Sentence case. Caps only for short display titles and small eyebrow labels. No Title Case.
- [ ] No justified text, no multi-colored text runs, no graphics over words.
- [ ] Hierarchy uses as few changes as possible: size, then weight, then color.
- [ ] Copy is informal and conversational.
