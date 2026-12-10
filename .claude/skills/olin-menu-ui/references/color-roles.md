# Color roles, proportions, and the scheme tools

**Data:**
- `data/olin-schemes.json` holds the 43 on-brand schemes, the brand hex codes and every derived value with its recipe. It's built by `scripts/build_schemes.py`.
- `data/palettes.json` holds 129 outside palettes, used for proportion lessons and finder vocabulary; they never ship. It's built from `notes/palettes-raw.json` by `scripts/build_palettes.py`.

**Tools:**
- `scripts/find_palette.py "description"` finds the closest on-brand scheme. If none is close, it snaps the nearest outside palette onto brand colors and reports every change. Add `--top 3` for alternatives, and `--raw` only when the user explicitly asks for an off-brand palette.
- `scripts/check_contrast.py` checks WCAG contrast and the brand rules for every scheme. Use `--file my.json` for a scheme you wrote, `--pair FG BG` for a single check, and `--palettes` to include the outside data.

## The roles

Every scheme, on-brand or outside, assigns all of these. "Derived" means the value isn't a brand hex; its recipe is in the scheme's `derived` map.

| Role | What it's for | Rule |
|---|---|---|
| `background` | Full-screen page behind panels (title, settings page) | Largest area. On light schemes a near-white tint (mist); on dark, a navy, black or deep shade. |
| `surface` | Panels, cards, sheets, rows | Second largest. White on light schemes, Navy or a shade on dark. Text sits here. |
| `primary` | **The one** main action per screen (Resume, Go there, Start) | One per screen. Olin Blue in almost every scheme. On HUD glass it's Navy, because Olin Blue falls under 3:1 there. |
| `on_primary` | Label on the primary fill | White on Olin Blue only as **large** text (18.66px bold or 24px); the checker allows 3:1 because the label is listed in `large_labels`. |
| `secondary` | Secondary buttons (outline or quiet fill), selected states, toggles on | Outline label at 4.5:1 or more, or a fill with `on_secondary`. |
| `accent` | Highlight: focus decoration, "new" dots, the selection bar, the CTA glow | **Never** a large area or body text. If `accent_use` is `fill`, it carries `on_accent` text; if `stroke`, it must reach 3:1 against the surface. |
| `text` | Body and labels | 4.5:1 or more against the surface and background, everywhere it lands. |
| `muted` | Secondary text, descriptions, hints, inactive tabs | Still 4.5:1 or more. "Muted" never means unreadable. |
| `danger` | Destructive actions, errors | Never decorative. Always with an icon (⚠ ↺) and a word. 4.5:1 as text on both the surface and the background. Light schemes use red-shade-20 `#B61730`, because brand Red reaches only 4.2:1 on the tinted backgrounds. |
| `on_danger` | Label on a filled destructive button | 4.5:1 on `danger`: white on light schemes, navy-deep on dark schemes (whose danger is a pale red tint). |
| `success` | Found, saved, done | Always with ✓ and a word. Red and Green are close in lightness, so color alone fails for color-blind players. |
| `focus` | Focus ring (3px, 2px offset) | 3:1 or more against both the surface and the background. Navy on light schemes, white or yellow on dark. |
| `disabled` | Disabled controls | Not a contrast requirement, but pair it with a reason in text. Don't use it for an *unselected but enabled* control: an off toggle track, slider rail or empty checkbox is drawn in `muted`, which the checker holds to 3:1 as a control edge. |
| `border` | Dividers, panel edges | Decorative, so it's reported but never fails. Controls that need an edge use `muted` or `secondary` strokes instead. |
| `scrim` | The layer between a menu and the live 3D scene | Tested over snow at midday and the 2 AM scene. Text drawn straight on the scrim uses `scrim_text`, which must reach 4.5:1 over every backdrop. |

**How the checker counts colors.** Hue families are computed from the colors actually used, not from the declared `hues` list. Navy-derived ink counts as Navy; status roles, borders, disabled and scrim don't count. A derived value that isn't in `data/olin-schemes.json` passes only if its `derived` entry has a recipe like `mix(navy, white, 0.70)` that recomputes it. For a modal designed on its own, set `"over_screen": true`, because it inherits Olin Blue from the screen under it.

Optional fields: `on_secondary`, `on_accent`, `on_danger`, `shows_categories`, `over_screen`, `scrim_text`, `decor` (brand colors used only for graphic language: rings, circles, waves), `large_labels`, `accent_use`, `secondary_use`, and `context` (`menu` composites the surface over the scrim over the scene; `hud` composites the surface directly over the scene).

## Role rules

1. **One primary action per screen.** If two things look primary, one of them isn't. Demote it to secondary.
2. **Accent is for focus and calls to action only:** the selection bar, a "new" badge, a focus decoration. It never covers more than about 5% of the screen, and it's never a panel fill or body text.
3. **Danger is never decorative.** No red stripes, no red headings for drama. Danger appears only beside a destructive or error state, and always with an icon and a word. The same goes for success.
4. **Status colors don't count against the brand color limit** while they act as status (see `olin-brand.md`, the counting rules). Used as decoration, they count.
5. **Category colors are fixed in the HUD and guide:** landmarks Olin Blue ●, traditions Orange ■, hoppers Yellow ★. Each always comes with its shape and a text label or count, because Orange and Yellow fall under 3:1 on white. A standalone marker (a map dot) gets a navy or white 1–1.5px outline. Don't reuse Orange or Yellow for anything else on the same screen, and never as the accent. Each scheme records `category_colors_ok`. Where that's false (most extended schemes, such as purple and gold), draw the markers in `text` color and let the shapes carry the meaning. Pass `"shows_categories": true` in a scheme file and the checker counts Orange and Yellow toward the limit.
6. **Body text is never Olin Blue** (3.1:1 on white). Olin Blue is for fills, large type, icons and rings.
7. **Light hues (Yellow, Lime, Light green, Sky) never carry text on white.** Use them as fills under navy or ink text.
8. **Decoration (rings, waves, circles) uses `decor` colors at low visual weight,** never under text (brand p.12).

## Proportions (from the research)

Observations from `notes/palettes-sources.md`, each tied to the themes that show it:

- **About 60 / 30 / 10 (surface and background / text and secondary / accent), with the accent often under 10%.** Design systems use one or two chromatic hues outside status colors. IBM Carbon g10 has blue only, plus a yellow warning. Shopify Polaris uses neutral fills with blue saved for emphasis and focus. Syntax themes (Dracula, Tokyo Night, Catppuccin) define 7–14 accent hues but still give their UI chrome a single hue. That matches Olin's "blue plus about 3" with blue dominant (p.15 circle sizes).
- **Yellow gets the least area.** Atlassian, Carbon and Radix keep yellow for warnings and highlights, never for text on light. In Olin terms, Yellow is a hopper and highlight color only.
- **Dark surfaces step gently.** Catppuccin Mocha's layers run L\* 5 → 9 → 12 → 21 → 31; Primer dark 1 → 5 → 9.5; Atlassian dark 8.7 / 11.8 / 14.7. Page and panel sit 3–4 L\* apart, with borders or selection 15–20 L\* above. That's why the dark schemes use navy-deep `#001F40` for the page and Navy `#00458C` or navy-shade-30 `#003062` for panels.
- **Light themes have two layering models.** Primer and Bootstrap put tinted panels on a white page; Carbon g10 and Polaris put white cards on a grey page. The second makes cards pop without borders, and it's what the light schemes do (white `surface` on a `mist` background).
- **Dark modes reuse the same hue, lighter and less saturated.** Material 3 goes from primary tone 40 to tone 80; Catppuccin mauve goes from Latte to Mocha; Primer blue goes from `#0969DA` to `#4493F8`. That's why the dark Olin schemes use *tints* of Red and Light green for danger and success, recorded as derived values, instead of new hues.
- **Danger and success differ by hue, not lightness.** Bootstrap `#DC3545` and `#198754` are both L\* about 50, and Primer's pair is 46 and 47. That confirms the icon-plus-label rule.
- **Body text is rarely pure black or white.** Primer dark uses `#F0F6FC`, Nord `#D8DEE9`, Tokyo Night `#C0CAF5`. Olin's light schemes use ink `#0D2A4A`; the dark ones use white, because navy panels are saturated and pure white keeps the contrast high.
- **Scrim opacity runs 0.4–0.71 where documented:** Primer 0.4, Atlassian 0.46, Bootstrap 0.5, Carbon 0.6, Polaris 0.71. Olin's pause scrim is 0.62. It's heavy because white text sits directly on it over snow, and the checker shows anything lighter fails there.

## The on-brand schemes (43)

All pass `check_contrast.py`. Pick with `find_palette.py`, or by id:

| Group | ids |
|---|---|
| p.15 combinations, light and dark | `c1-light` … `c10-light`, `c1-dark` … `c10-dark` (C9 and C10 are celebratory: four extra colors) |
| HUD over the live scene | `hud-light` (the current look), `hud-light-snow`, `hud-dark`, `hud-night`, `hud-high-contrast` |
| Menus over the scene | `menu-over-scene-light`, `menu-over-scene-dark` |
| Extended (not on p.15) | `purple-gold-dark`, `purple-gold-light`, `teal-light`, `teal-dark`, `green-light`, `forest-dark`, `orange-warm-light`, `yellow-sunny-light`, `magenta-pop-light`, `magenta-pop-dark`, `maroon-dark`, `sky-light`, `orchid-light`, `silver-neutral-light`, `mono-black-white`, `navy-website-dark` |

**Defaults (same rule as SKILL.md step 3):**
- Menus over the live scene use `menu-over-scene-light` (white cards, navy 0.62 scrim, white text allowed on the scrim).
- Opaque full-screen pages use `c1-light`.
- Non-pausing overlays (guide drawer, info card) use `c1-light` panels on the existing `rgba(0,31,64,.32)` scrim, with no text on that scrim.
- The HUD uses `hud-light`.
- Settings exposes Light (`menu-over-scene-light`), Navy (`c1-dark`) and High contrast (`mono-black-white` / `hud-high-contrast`). Every menu layer, confirms included, follows the chosen style.
- Category colors: set `--cat-landmark`, `--cat-tradition` and `--cat-hopper` per scheme, using brand colors where `category_colors_ok` is true and `var(--ui-text)` where it's false (see the sample).

## Using a scheme in CSS

Map roles onto custom properties scoped to a class, as `samples/pause-menu.html` does:

```css
.scheme-menu-over-scene-light {
  --ui-bg: #EEF4F9; --ui-surface: #FFFFFF; --ui-primary: #009BDF; --ui-on-primary: #FFFFFF;
  --ui-secondary: #00458C; --ui-accent: #00458C; --ui-text: #0D2A4A; --ui-muted: #5D6F82;
  --ui-danger: #B61730; --ui-on-danger: #FFFFFF; --ui-success: #00653E; --ui-focus: #00458C; --ui-disabled: #A7A9AC;
  --ui-border: rgba(0,69,140,.14); --ui-scrim: rgba(0,31,64,.62); --ui-scrim-text: #FFFFFF;
}
```

Hover tints such as `--ui-hover: #EEF4F9` and header bands are derived too. Take them from the scheme's own values (mist, navy) and don't invent new ones.

## When the finder snaps an outside palette

It reports every change. The fixed moves are:
- Background and surface keep their lightness but take the nearest brand hue, as a tint or shade.
- Primary, secondary and accent go to the nearest brand color by OKLab distance.
- Olin Blue becomes the primary if it's missing, and the old primary moves to secondary.
- Text and muted text use the ink set.
- Danger and success are re-derived for that surface.
- The focus ring is navy or white.
- If anything still fails contrast, it's fixed: primary goes to Navy on light glass, muted text darkens, accent switches between stroke and fill, and so on.
- If the hue count goes over Blue + 3, secondary falls back to Navy or white.

All 129 outside palettes snap to a passing on-brand version; `scripts/selftest.py` checks this.
