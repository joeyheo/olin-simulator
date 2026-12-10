# Palette dataset: sources and notes

`palettes-raw.json` holds 130 entries. Every entry was fetched in this session on 2026-12-10, so every entry has `verified: "opened"`. Near-duplicates were removed: an entry was dropped if all of its colours were within CIE76 ΔE 5 of a kept entry that has the same mode. None were dropped. A light/dark re-roling of the same palette is kept on purpose (for example, Nord Polar Night and Nord Snow Storm).

## What worked

| Source | Entries | How |
|---|---|---|
| Color Hunt | 47 | The listing pages build their feeds in JS through `POST https://colorhunt.co/php/feed.php` (params: `step`, `sort=popular`, `tags`, `timeframe`). I called it with 29 tags (pastel, dark, retro, neon, vintage, warm, cold, earth, gold, purple, blue, red, orange, yellow, green, brown, pink, teal, grey, light, sunset, night, sea, coffee, kids, food, wedding, plus the untagged popular feed). That gave 513 unique palettes. I picked 47 by likes, with quotas per hue family and mode and a ΔE-12 diversity filter. Then I **opened every chosen `colorhunt.co/palette/<hex>` page** and checked that its `<title>` lists the same four hex codes. |
| UI themes (official repos and npm packages) | 45 | Raw GitHub or unpkg files: Nord `nord.css`; Dracula spec page and README; Solarized homepage; Gruvbox `gruvbox.vim`; Catppuccin `palette.json`; Tokyo Night `night/moon/storm.lua`; Rosé Pine `palette.lua`; Atom One Dark/Light `colors.less`; Primer `functional/themes/{light,dark}.css`; Material Web `_md-ref-palette.scss` and `_md-sys-color.scss`; Everforest `palette.md`; Kanagawa `colors.lua`; Ayu `ayu-light.json` (vscode-ayu); Radix `blue/slate/violet/mauve/amber/red/green(-dark).css`; Tailwind 3.4.17 `colors.js`; Open Props `open-props.min.css`; Bootstrap 5.3.3 `_variables.scss` and `_variables-dark.scss`; Ant Design `presets.js`; Carbon `@carbon/themes` `lib/index.js`; Polaris tokens 9.4.2 `styles.css`; Atlassian `atlassian-{light,dark}.js`. |
| UI themes (tinted-theming base16 schemes) | 38 | `tinted-theming/schemes` (branch `spec-0.11`, folder `base16/*.yaml`), picked to fill gaps in hue and mood: purple with gold, neon, brown, pink and retro. Roles come from the base16 slot spec. A slot that fails a sanity check (for example, base01 is green in Shades of Purple, or base08 is not red) is replaced by a derived value. |

`build.py` re-checks every hand-entered theme hex against the downloaded source text. All of them matched, with these exceptions:
- **Atom One:** the source gives HSL, which I converted to hex.
- **Polaris:** the source gives `rgba()`, which I converted to hex.
- **Ayu, Atlassian and Carbon:** alpha tokens (text, border, disabled) were flattened over that theme's own background.
- **Bootstrap:** `$white` is written as `#fff`.

Each of these entries has a `notes` field.

## What failed

- **Coolors:** 0 entries. `/palettes/trending` and `/palettes/popular` render through JS. The HTML only has an encoded `page_data_encoded` blob and no palette links. WebFetch reported "No palettes found". The data comes from `/ajax/*`, which `robots.txt` disallows, so I did not use it. Single `/palette/<hex>` pages return 200, but their HTML doesn't contain the colours, so they can't confirm that a palette is popular. The sitemaps list only single-colour pages. The Wayback snapshot (2020-12) is also rendered by JS. Web search turned up no list of Coolors palette URLs.
- **Adobe Color:** 0 entries. `color.adobe.com/explore` returns a 13 KB JS shell with no colour data. I stopped there, as the brief allowed.
- **Partial gaps:**
  - Tokyo Night Day is computed by a Lua function, so I used the base16 port "Tokyo Night Light" instead.
  - Ant Design neutrals and semantic-role assignments were not in the opened file. Ant's background, text and muted values are derived.
  - The Material 3 scrim opacity is not in the token files, so its scrim is marked derived.
  - The M3 success colour is derived, because M3 has no success role.

## Fill rules for `derived`

A role is listed in `derived` when its value is not one of the source's own colours. Scrim is always derived unless the theme documents an overlay. These themes do: Primer, Bootstrap, Carbon, Polaris and Atlassian.

| Role | Rule |
|---|---|
| text | Near-black (light mode) or near-white (dark mode) tint of the dominant hue. Used when no palette colour reaches 7:1 contrast with low chroma. |
| muted | Text mixed toward the background (about 40%). |
| disabled | Text mixed toward the background (about 62%). |
| border | Text mixed toward the background (about 80%). |
| danger / success | Hue 356° / 140°, with lightness shifted until contrast against the background is 4.5:1 or higher, and kept at least ΔE 15 away from primary. |
| scrim | Text colour at 0.5 alpha (light mode) or background colour at 0.72 alpha (dark mode). |

## Role-proportion observations

1. **Dark-mode surfaces step by about 3–9 L\*, never by big jumps.**
   - Catppuccin Mocha: crust 5.4 → mantle 8.8 → base 12.0 → surface0 21.4 → surface1 30.7 → surface2 39.1.
   - Primer dark: inset 1.0 → default 5.0 → muted 9.5, then borders jump to 28.5.
   - Radix slate-dark steps 1/2/3: 5.1 / 8.7 / 13.2.
   - Atlassian dark: sunken 8.7 / surface 11.8 / raised 14.7.

   The pattern: page and panel layers sit 3–4 L\* apart, and borders or selection sit about 15–20 L\* above the base.
2. **Design systems use only one or two chromatic hues outside semantic states.**
   - IBM Carbon g10 has only blue (`#0F62FE` for interactive, focus and link) plus a yellow warning. Its "secondary" is just a blue tint (`#D0E2FF`).
   - Shopify Polaris's brand fill is neutral `#303030`, with blue `#005BD3` saved for emphasis and focus.
   - Syntax themes such as Dracula, Tokyo Night and Catppuccin define 7–14 accent hues. In UI chrome they still put one hue (purple or blue) on interactive elements.
3. **Accent and warning yellow get the least area.** Atlassian (`#FBC828`), Carbon (`#F1C21B`) and Radix (amber-9 `#FFC53D`) all keep yellow for warnings and highlights. It's never used for text on a light background, because it fails contrast there.
4. **Danger and success are kept apart by hue, not lightness.** Across Primer, Carbon, Bootstrap, Polaris and Radix, the pairs differ by ΔE 84–121, but their L\* values are within about 0–12 of each other. Examples: Bootstrap `#DC3545`/`#198754` are both L\*≈50, and Primer light is 46/47. Hue sits at about 26–36° for danger and 122–167° for success. Since lightness alone doesn't separate them, colour-blind users need an icon or text label as well.
5. **Dark modes lighten and desaturate the same hue rather than inventing new ones.**
   - Material 3 primary goes from tone 40 (`#6750A4`, L\* 40) in light mode to tone 80 (`#D0BCFF`, L\* 80) in dark mode.
   - Catppuccin mauve goes from Latte `#8839EF` (L\* 45, C 103) to Mocha `#CBA6F7` (L\* 74, C 46).
   - Primer dark and Carbon g100 also swap to lighter tints of the same hues: blue `#0969DA` → `#4493F8`, and `#0F62FE` → `#4589FF`.
6. **Body text is rarely pure white or black, and contrast varies a lot.**
   - Primer dark uses `#F0F6FC` on `#0D1117` (17.4:1).
   - Tokyo Night uses `#C0CAF5` (10.6:1).
   - Nord uses `#D8DEE9` (9.2:1).
   - Solarized Dark body text `#839496` sits at only 4.7:1. That is fine for code but too low for small menu labels.
7. **Light themes split into two layering models.**
   - Primer and Bootstrap use a white page with tinted panels (`#F6F8FA`, `#F8F9FA`), so the surface is darker than the page.
   - Carbon g10 (`#F4F4F4` page, `#FFFFFF` layer01) and Polaris (`#F1F1F1` page, `#FFFFFF` surface) use a grey page with white cards, so the surface is lighter.

   For a game menu, the second model makes cards pop without needing borders.
8. **Scrim and overlay opacity is 0.4–0.71 where it is documented.** The values are Primer 0.4, Atlassian light 0.46, Bootstrap 0.5, Carbon 0.6, Atlassian dark 0.6 and Polaris 0.71.

## Uncertainty

- The `dominant_hue` and `mood` tags for Color Hunt come from a heuristic: chroma-weighted hue family, the feed tags that returned the palette, and lightness and chroma rules. Spot-check them.
- Color Hunt role assignment is automatic. Pastel palettes often have a primary below 3:1 against the background, which works as a fill but not as text. Focus is always forced to 3:1 or higher. In palettes with few colours, `secondary` can repeat `surface`.
- Mapping base16 slots to primary, secondary and accent is my own editorial choice; each entry's `notes` records the chosen slots. Greenscreen is a single-hue palette, so its primary, accent and text are the same colour.
- Rosé Pine documents no success colour, so it uses pine (main) or foam (moon) for success. Those are teal-blue and could be confused with info.
