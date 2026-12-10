---
name: olin-menu-ui
description: Designs and builds Olin Simulator's menus and HUD. Use for title, pause, settings, Campus Guide, collection or map screens; confirm dialogs, modals, toasts and prompts; HUD layout and decluttering; color schemes ("a purple menu with gold accents"); menu sound, motion, focus or accessibility; and any UI work in src/ui/hud.ts, src/ui/touchControls.ts or src/style.css in this repo. Applies Olin's brand guide (unofficial fan game, no identifier), real reference menus from 50 shipped games, WCAG-checked on-brand schemes, and a rubric run before anything is shown.
---

# Olin Simulator menu and HUD design

This skill turns a request ("design a pause menu", "a settings screen for a phone in portrait") into a design that feels like a polished shipped game, follows Olin's brand, and works from a 360px phone in portrait to a 4K monitor. When asked to build, it writes code in the repo's idiom: plain DOM, template strings, CSS custom properties, and no UI framework.

All paths below are relative to this skill folder (`.claude/skills/olin-menu-ui/`). Scripts are Python 3 standard library only: `python3 scripts/<name>.py`.

## Ground truths (always)

- **The game is unofficial and fan-made.** Never use, redraw or imitate the Olin identifier (the oval symbol or the "Olin College of Engineering" wordmark lockup). The title screen always shows an "Unofficial, fan-made" line. Details are in `references/olin-brand.md`.
- **Brand colors only**: the p.14 hex codes plus derived values that are recorded in `data/olin-schemes.json`. Use Olin Blue plus about 3 others, counted as in `olin-brand.md`. Never use the excluded dark orange.
- **Fonts**: Barlow and Barlow Semi Condensed (standing in for DIN), plus Crimson Pro. Add no new families.
- **Sentence case.** Caps only for short display titles and small eyebrow labels. No justified text, no multi-colored text runs, no graphics over words.
- **Every scheme passes `scripts/check_contrast.py`.** White on Olin Blue is only for large text (3.1:1).
- **Menu keys and game keys overlap**: `player.ts` uses W A S D, Q, E, F, Ctrl, Shift, Space and the arrow keys. Menus reuse Q, E and the arrows only because an open menu owns input (it blocks game keys in the capture phase and clears held keys). Never add a menu shortcut that works while no menu is open without checking `player.ts` and `hud.ts`.
- **Re-read the live UI files before designing.** `references/olin-simulator-ui.md` is a snapshot from commit b509b7a. Check for drift with `git diff --stat b509b7a -- src/ui src/style.css index.html src/main.ts src/gameplay`: empty output means the snapshot still holds.

## Workflow

### 1. Brief
Before drawing anything, pin these down. Ask only what you can't infer.
- **Screen and job:** what the player is trying to do, and the one primary action.
- **Entry and exit:** how the player gets here (key, button, event), and the way back.
- **Context:** is the game paused? Is the scene visible behind? What's the HUD state?
- **Content:** the real items, from `src/` data where possible (counts of landmarks, traditions and hoppers come from `campusData.json`).
- **Inputs:** keyboard and mouse, touch in portrait and landscape, and gamepad later.
- **Constraints:** whatever the user named (a color, a layout, a platform).

### 2. Layout, with real examples
- Pick a layout type from `references/layouts.md`. It has a "Picking a layout" table at the end.
- Pull the real games behind it: `python3 scripts/find_menus.py --layout <type> [--touch] [--light]`.
  - Plain words work as layout names ("top bar", "tabs", "grid", "sheet", "drawer", "centered").
  - `--layouts` lists the types and `--screens` lists the screen names.
  - `--id` takes an id or part of a game's name.
  - "Top bar" means a **top tab bar**. If the user might mean a persistent header or toolbar, say which reading you took.
- Name **2–4 specific games** you're borrowing from and what exactly you take from each. Also name one thing you're deliberately not copying.
- Use the conventions in `references/menus.md`:
  - Play or Resume first.
  - Options in order of use, with Settings near the end.
  - The leaving action last, after a gap.
  - **No Quit on the web.** The last slot is "Back to title screen" or nothing.

### 3. Scheme
- Run `python3 scripts/find_palette.py "<only the user's color and mood words>" --top 3`.
  - Don't pass words that describe the screen ("danger", "red reset button"): the finder reads them as colors.
  - With no color words, run it with no color words at all: it returns the default.
- **Defaults, one rule:**
  - **Menus over the live scene** use `menu-over-scene-light`. That covers pause, settings, and confirms over them: a white card on a navy 0.62 scrim, and white text may sit on the scrim.
  - **Full-screen pages with an opaque background** (a title page with no scene behind it) use `c1-light`.
  - **Overlays that don't pause** (the Campus Guide drawer, the info card) use the existing light scrim `rgba(0,31,64,.32)`, with **no text on the scrim**, and `c1-light` panels.
  - **The HUD** uses `hud-light`.
- **Color-only or restyle requests** ("make the pause menu purple and gold"):
  - If the screen **exists** (in the repo, or designed earlier in this conversation), keep its layout. Run steps 3, 4 (only what color changes), 5 and 6. In the hand-back, item 1 becomes "Layout: unchanged (name it)", item 2 becomes "carried over", and rubric #15 is marked n/a.
  - If the screen **doesn't exist yet** (the repo has no pause menu as of b509b7a), it's a new design: run the full workflow with the requested colors.
- **Every menu layer uses the same menu style** (confirms included): the user's chosen style, or `menu-over-scene-light` by default. `c1-light` is the same palette with a pale scrim, for opaque full-screen pages.
- **Screens that show categories** (the pause menu's progress panel, the guide, collection, map, HUD): check the scheme's `category_colors_ok`.
  - If it's true, landmarks are Olin Blue ●, traditions Orange ■ and hoppers Yellow ★.
  - If it's false (most extended schemes, such as purple and gold), draw category markers in the scheme's `text` color and let the shapes carry the meaning. Never reuse the accent for a category.
- Report the scheme id, every role with its hex code (marking derived ones), what was matched or snapped and why, and the contrast result.
- If you adjust anything, write the scheme to a JSON file and run `python3 scripts/check_contrast.py --file it.json` until it passes.
- The rules for how roles may be used (one primary, accent only for focus and calls to action, danger never decorative) are in `references/color-roles.md`.

**Layers stack**: HUD → pause → settings or guide → confirm. Each layer owns input while it's on top, and Back returns to the layer below with its focus restored. A non-pausing overlay (the guide opened with M during play) is its own one-layer stack. Opening the guide from pause pushes it on top of pause.

### 4. States, input, motion and sound
Specify these using `references/interaction.md`:
- **States:** all seven states for every control (§1).
- **Focus model:** default focus, focus memory, wrap rules, the focus trap, one consistent Back, and input ownership so WASD doesn't move the player behind the menu (§2).
- **Sound:** a Web Audio recipe for each event (move, select, back, error, toggle, slider, tab, open and close). No hover sound on touch. Respect the sound toggle (§3).
- **Motion:** duration and easing for each change, stagger, interruptibility, and the reduced-motion fallback (§4).
- **Modals, toasts and settings** follow §5, §6 and §9 when they're involved.

### 5. Responsive check
Describe the design at four sizes, **and render it whenever there's something to render.** For a design request, a quick mock made by copying `samples/pause-menu.html` and swapping its markup is usually worth it. Run `python3 scripts/render.py <mock.html or http://127.0.0.1:5173/> [--query ...] --out <scratch dir>`, then open the PNGs. The sizes:
- **360×640 portrait** (render.py uses 360×640): thumb reach, safe areas, 44px targets. It's usually a bottom sheet.
- **640×360 landscape:** short height; actions sit at the edges.
- **1280–1920 desktop.**
- **2560+ and 4K:** `--ui-scale`, and line length.

Use the type scale and minimum sizes in `interaction.md` §7: 12px absolute minimum, and body text at least 15px on phones.

### 6. Self-review against the rubric
Run the rubric below. Fix every ✗ before showing anything. Show the rubric with its results.

## What to hand back for a design request

0. **Brief:** two or three lines covering the job, the primary action (or "browse screen, no primary"), entry and exit, the context, and any assumptions you made.
1. **Layout:** the type, an ASCII or short structural sketch, and the item list in order with exact labels in Olin's voice.
2. **Borrowed from:** 2–4 games from `data/menus.json` (id plus the specific thing taken) and one "not copying".
3. **Scheme:** the id, a role → hex table (marking derived values), match or snap notes, and the contrast summary (the tightest pair and its ratio).
4. **States, input, motion and sound:** concise tables, written for *this* screen's controls.
5. **Responsive:** phone portrait, phone landscape, desktop and 4K, one short paragraph each.
6. **Rubric:** each item ✓, ✗ (fix it before showing), or ◐ "described, not rendered" for items 6, 11 and 12 when nothing was rendered. Say how to verify ◐ items, which is usually `render.py` once built.
7. **Open questions:** only the ones that are really the user's call.

When asked to **build**:
- Follow `references/olin-simulator-ui.md` → "Building in the repo's idiom": a new `src/ui/<thing>.ts` class or an addition to `CampusHUD`, a `/* ===== NAME ===== */` section in `src/style.css`, scheme roles as `--ui-*` custom properties, and `.hidden`, `.active` and `aria-*` for state.
- Then run `npm run build`, view the result at the four sizes, and report what you saw.
- `samples/pause-menu.html` is a working reference for the layer stack, focus trap, roving focus, Q/E tabs, toasts, UI sounds, reduced motion, persistence and phone layouts.

## Rubric (run on every design before showing it)

| # | Check | Pass when |
|---|---|---|
| 1 | One obvious primary action, by screen type | **Action screens** (pause, title): exactly one `primary` element, first and most prominent, with default focus. **Browse screens** (guide, settings, collection, map): no `primary` button. Row actions use secondary styling, default focus goes to the first tab or the last-viewed row, and the main thing is the selected item. **Confirms**: the destructive button is styled `danger` (never `primary`), the safe button is secondary and gets default focus, and the dialog inherits Olin Blue from the screen under it. |
| 2 | Hierarchy readable at a glance | A squint test gives title → primary → options → leave. Size makes the big jumps, weight the emphasis, color the small shifts (brand p.11). Four type sizes or fewer per screen, including display, all from the scale in `interaction.md` §7. |
| 3 | Every control has all its states | Default, hover (pointer only), focus-visible, pressed, selected, disabled with a reason, and loading where relevant (`interaction.md` §1). |
| 4 | Keyboard alone works | Tab and arrows reach everything. Enter or Space activates. Esc goes back. Focus is trapped in modals and restored on close. Game keys are blocked while the menu is open. |
| 5 | Touch alone works | Targets are 44px or more with 8px gaps. Nothing is hover-only. There's a visible Back. Primary actions are in thumb reach in portrait. Safe-area insets are respected. |
| 6 | Contrast passes | `check_contrast.py` passes for the scheme, including over the snow-midday and 2 AM backdrops for anything over the scene. |
| 7 | Brand rules pass | The `olin-brand.md` checklist passes: no identifier, the unofficial line on the title screen, Blue + 3 or fewer, brand and derived colors only, approved fonts, sentence case, no justified or multi-colored text, nothing over words, informal voice. |
| 8 | Not color alone | Selected states, status, categories and found items each carry a shape, icon or word too. |
| 9 | Motion specified | There are durations and easing, exits faster than entries, only transform and opacity animated, interruptible, and a `prefers-reduced-motion` and in-game fallback. |
| 10 | Sound specified | Each event maps to a recipe from `interaction.md` §3. No touch hover sound. Sound is gated on the sound toggle. |
| 11 | Holds at 360px portrait | No horizontal scroll, nothing clipped, text 12px or more (body 15px or more), and the layout adapted rather than shrunk. |
| 12 | Holds at 4K | `--ui-scale` is applied, line length stays at 70 characters or less, and nothing is lost in a huge empty field. |
| 13 | Always a visible way back | There's an on-screen Back or ✕, plus Esc, a scrim tap and the browser back gesture. Every layer can be left. |
| 14 | Destructive actions guarded | It's a confirm dialog with a consequence and numbers, verb labels, focus on the safe option and the safe/destructive order, or it offers undo when the action is cheap. |
| 15 | References named | 2–4 real games from `data/menus.json` with the specific borrowings, plus one thing not copied. |
| 16 | Screen-reader semantics | Correct roles (dialog, alertdialog, tablist, switch, slider), labels, a live region for toasts, and `inert` behind modals. |

## Reference files: when to open each

- `references/olin-brand.md`: before choosing colors, type or copy. Also for the identifier ban, the color-count rule and the graphic language (rings, arrows, hatching, waves).
- `references/color-roles.md`: when assigning or adjusting colors. It has the role rules, research proportions, the scheme list and the CSS mapping.
- `references/layouts.md`: when choosing a layout ("I want a top bar layout"). It gives fits, doesn't fit, phone portrait and real examples for each type.
- `references/menus.md`: for menu conventions (order, quit on the web, confirms, settings, HUD) and carrying dark AAA craft into a light Olin UI.
- `references/menus-catalog.md`: the 50-game catalog (86 KB). Query it with `find_menus.py`; don't read it whole.
- `references/interaction.md`: when specifying states, the focus model, sounds, motion, modals, toasts, readability, HUD, settings or accessibility.
- `references/olin-simulator-ui.md`: before building or touching repo code. It covers tokens, class conventions, z-index layers, breakpoints, existing screens and known gaps. Re-read the live files first.
- `data/olin-schemes.json`, `data/palettes.json`, `data/menus.json`: these are the data. Query them through the scripts rather than reading them whole.
- `samples/pause-menu.html`: a working sample of the pause menu, settings and reset confirm, built from this skill.
- `notes/`: raw research and source logs, including what failed and why. Open these only to audit a source.

## Scripts

| Command | Does |
|---|---|
| `python3 scripts/find_palette.py "mainly purple with gold accents" [--top 3] [--json]` | Finds the closest on-brand scheme, or snaps an outside palette with every change explained. `--raw` adds an off-brand palette, **only when the user explicitly asks**. |
| `python3 scripts/check_contrast.py [--id X \| --file f.json \| --pair FG BG] [--palettes] [-v]` | Checks WCAG contrast and brand rules. Exits 1 on any failure. |
| `python3 scripts/find_menus.py --layout top-tab-bar [--touch --light --exploration --screen pause --text confirm]` | Queries the shipped-menu research. |
| `python3 scripts/render.py mock.html [--query open=pause] --out DIR` | Screenshots at 360×640, 640×360, 1440×900 and 3840×2160 using local Chrome (software WebGL, so the game renders too), then you look at the PNGs. Use it for rubric items 6, 11 and 12. For the game itself: `render.py http://127.0.0.1:5173/ --query "shot=-47.4,-1.2,-27.4,-26.2&menu=pause"` (`menu=pause\|settings\|confirm`, `tab=data`, `time=night`, `season=winter`; dev server only). |
| `python3 scripts/selftest.py` | Runs everything over all the data. Run it after changing any data or script. |
| `python3 scripts/build_schemes.py` / `build_palettes.py` / `build_menus.py` | Rebuild the data from source definitions and notes, then run `selftest.py`. |

## Open questions (for the project owner, not to be decided silently)

1. **The dark orange under Yellow on p.14:** the label reads `#CF1D39` but the swatch is about `#D15526`. It's excluded until confirmed.
2. **Resolved 2026-12-10:** the splash's CSS oval ring was removed when the title screen was rebuilt; it now uses dotted rings and an arrow-in-circle.
3. **Whether to ask Olin's Office of Strategic Communication** about any official use. Until they answer, the identifier stays out.
