# How Olin Simulator's UI is built (snapshot)

> **Snapshot from commit b509b7a, 2026-12-10. Re-read the live files before relying on any of this.** Run
> `git diff --stat b509b7a -- src/ui src/style.css index.html src/main.ts src/gameplay`. Empty output means the snapshot
> holds. (`git log` on these paths shows 203cef6, the last commit that touched them; b509b7a is the merge on top.) If they changed, re-check the
> sections below against `src/ui/hud.ts`, `src/ui/touchControls.ts`, `src/style.css`, `index.html`,
> `src/main.ts`, `src/gameplay/player.ts` and `src/gameplay/audio.ts`.

## Stack

- Vite + TypeScript + Three.js. No UI framework. The UI is plain DOM over a full-screen WebGL canvas.
- `index.html` has two roots: `#canvas-root` (z-index 1, the WebGL canvas, `cursor: grab`) and `#ui-root` (z-index 10, `pointer-events: none`, so the scene stays draggable; interactive children opt back in with `pointer-events: auto`).
- `CampusHUD` (`src/ui/hud.ts`) renders **all** markup once with one template string in `renderMarkup()`, caches elements with `querySelector`, and wires listeners in `bindUIEvents()`. Lists (the guide drawer) are rebuilt with `innerHTML` plus `createElement` in `refreshDrawerList()`. The game calls the HUD through methods (`showToast`, `setInteractPrompt`, `markHopperCollected` and so on) and the HUD calls the game through `HudCallbacks`.
- `TouchControls` (`src/ui/touchControls.ts`) prepends its own `.touch-controls` root to `#ui-root`. `isTouchDevice()` is `(pointer: coarse)`, or touch points plus `(hover: none)`. `main.ts` toggles `body.touch`.
- Sound: `SoundEngine` in `src/gameplay/audio.ts`, Web Audio, off by default, toggled by the toolbar's Sound button. It creates the `AudioContext` lazily on first enable.
- Fonts come from Google Fonts in `index.html`: Barlow 400–800, Barlow Semi Condensed 600/700, Crimson Pro 500 and italic 500, and JetBrains Mono 500/600. That's four families. Don't add more, and don't use JetBrains Mono in menus.
- No image, icon, font or audio files exist in the repo. Icons are text glyphs (✕ ✓ ★ ○ ⋯ →). New icons should be inline SVG in the template string, drawn in brand graphic language (circles, arrows), with `aria-hidden="true"` and a text label next to them.

## Design tokens (`src/style.css` `:root`)

```css
--olin-blue: #009bdf;  --olin-navy: #00458c;  --olin-ink: #0d2a4a (derived);
--olin-silver: #a7a9ac;  --olin-mist: #eef4f9 (derived);  --olin-teal: #26aaa5;
--olin-green: #349e49;  --olin-yellow: #ffc20e;  --olin-orange: #f47920;
--panel: rgba(255,255,255,.94);  --panel-soft: rgba(255,255,255,.86);
--panel-border: rgba(0,69,140,.12);  --panel-shadow: 0 6px 22px rgba(0,31,64,.16);
--ink: var(--olin-ink);  --ink-muted: #5d6f82 (derived);  --radius: 10px;
--font-sans: 'Barlow', …;  --font-cond: 'Barlow Semi Condensed', …;  --font-serif: 'Crimson Pro', …;
```

Other hard-coded colors: `#33475c` and `#2c3e52` (body serif text), `#e4ebf2` (list dividers), `#f6f9fc` (row hover), `#dfe9f2` (page background), and `rgba(0,31,64,…)` for shadows and scrims, which is the derived `navy-deep #001F40`. The minimap canvas uses `#009bdf`, `#00458c`, `#349e49`, `#f47920`, `#ffc20e` and `#00653e`.

When adding scheme support, map scheme roles onto new custom properties instead of hard-coding colors:
`--ui-bg --ui-surface --ui-primary --ui-on-primary --ui-secondary --ui-accent --ui-on-accent --ui-text --ui-muted --ui-danger --ui-success --ui-focus --ui-disabled --ui-border --ui-scrim`. Scope them with a class (`.scheme-c1-dark`) on the menu root, so the HUD and a menu can use different schemes.

## Class conventions

- Kebab-case and BEM-ish without the underscores: `.zone-card`, `.zone-title`, `.zone-meta`; `.drawer-panel`, `.drawer-head`, `.drawer-tab`; `.lm-item`, `.lm-name`, `.lm-sub`.
- State classes: `.hidden` (on the backdrop, info card and prompt), `.active` (segment, icon button, tab), `.found` (list rows), `.show` (toast), `.pressed` (touch buttons), `.visible` (touch controls).
- Root-level mode classes on `#ui-root`: `.hud-hidden` (photo mode), `.show-more` (phone ⋯ menu). On `body`: `.touch`.
- Shared panel look: one selector list gives `.zone-card, .stat-chip, .seg-group, .icon-btn, .minimap-wrap, .speed-pill, .controls-bar, .interact-prompt, .info-card` the `--panel` background, border, shadow and `backdrop-filter: blur(10px)`.
- Section comments: `/* ===== NAME ===== */`.
- IDs for things the TS reaches into: `#zone-name`, `#toast-banner`, `#campus-drawer` and so on.

New menus should follow this: a `.pause-*` / `.settings-*` / `.confirm-*` prefix per component, `.hidden` for visibility, `.active` and `aria-*` for state, and IDs only where TypeScript needs a handle.

## Z-index layers

| z | Layer |
|---|---|
| 1 | `#canvas-root` (WebGL) |
| 10 | `#ui-root` (HUD container; children default to `position: fixed` within it) |
| 30 | `.photo-exit-pill` |
| 40 | `.toast-banner` |
| 45 | `.drawer-backdrop` (Campus Guide) |
| 50 | `.splash-backdrop` (title/splash) |

Suggested additions: pause menu and settings at **60**, confirm modals at **70**, toasts raised to **80** while a menu is open (toasts never steal focus), and a dev or debug overlay at 90 or above.

## Breakpoints and modes

- `@media (max-width: 820px)` hides the key-hint bar, shrinks the minimap to 158px and stretches the bottom-center stack.
- `body.touch`: no key hints, the speed pill is hidden, the ⋯ button tucks the env row away, and tap targets have a 34px minimum height (raise new work to 44px).
- `@media (orientation: landscape) and (max-height: 520px)` (phone landscape): tighter corners (8px), a smaller zone card, and the minimap moves to top-right under the toolbar.
- `@media (orientation: portrait) and (max-width: 640px)` (phone portrait): the toolbar spans the top, the zone card goes below it on the left, the minimap goes top-right (130px), and the info card sits above the thumb controls (`bottom: 180px`).
- `body.touch .toast-banner` sits at `top: 34%`.
- There's no `prefers-reduced-motion`, no `:focus-visible` styling, no `env(safe-area-inset-*)`, and no `viewport-fit=cover`.

## Screens that exist

- **Splash** (`.splash-backdrop` / `.splash-card`):
  - A navy-to-blue-to-teal gradient band with a CSS oval ring (`::after`) and the text "UNOFFICIAL CAMPUS EXPLORER" (`::before`).
  - A kicker, the title "Olin Simulator" in Barlow 800 at 40px navy, a Crimson Pro subtitle, pills, and a full-width blue button labelled "Explore Olin campus →" (but `text-transform: uppercase`).
  - Key hints. Enter or Space starts.
  - **Brand flags:** the oval ring is close to the identifier (open question). The uppercase button and the Title Case pills ("Real Campus Landmarks") break sentence case.
- **HUD:**
  - Top-left: the zone card (blue left stripe, blue "O" badge) and three stat chips (blue ● landmarks, orange ■ traditions, gold ● hoppers).
  - Top-right: the toolbar (Walk/Board/Baja segmented control, Cam, Campus Guide, ⋯ on touch) and the env row (time, season, labels, sound, photo).
  - Bottom-left: the speed pill and key hints.
  - Bottom-center: the interact prompt (orange left stripe, `kbd` E) and the info card (blue top stripe, kicker, title, Crimson body, teal-striped fact).
  - Bottom-right: the minimap (navy header labelled "CAMPUS MAP • CLICK TO GO", a List button, and the canvas).
- **Toast:** navy with a yellow left stripe, top-center, 3.6s, one at a time (it replaces the previous one).
- **Campus Guide drawer:** a right-side drawer, `min(420px, 92vw)`, with a navy→blue gradient header "Olin campus explorer", "✕ Close", three tabs (Landmarks / Traditions / Hoppers, shown uppercase via CSS), and rows with a name, a sub line and a "Go →" teleport button. Found rows turn green with ✓. Collected hoppers get ★, uncollected ○.
- **Photo mode:** `.hud-hidden` fades the HUD, and a pill at the bottom offers the way back.
- **Keyboard** (`hud.ts`): M opens the guide, P toggles photo mode, Esc closes the info card, the drawer and photo mode all at once.
- **Keyboard** (`player.ts`): W A S D and the arrow keys, Q, E (also interact), F, Ctrl, Shift, Space, B, V, 1/2/3 and C, all on `window` with no gating. Re-grep `e.code` and `keys.has` in `player.ts` before adding any shortcut.

## Built since the snapshot (2026-12-10, uncommitted at time of writing)

- `src/ui/pauseMenu.ts` (`PauseMenu`): pause (Esc or the ❚❚ toolbar button), Settings (Gameplay, Display, Audio, Accessibility, Data tabs) and the reset-hopper confirm. It follows `samples/pause-menu.html`: the layer stack, a capture-phase key block, `inert` behind it, history back and Q/E tabs. Styles are in the `PAUSE MENU` section of `style.css` (`pm-` prefix; scheme classes `.scheme-menu-over-scene-light` / `.scheme-c1-dark` on `.pause-root`; z 60 for layers, 70 for confirm, toasts 80 while a menu is open).
- `src/ui/settings.ts` (`Settings`): localStorage `olin-sim:settings:v1` holding look sensitivity, invert Y, prompts, menu style, menu size, reduce motion and UI sound volume.
- Hooks:
  - `PlayerController.lookSensitivity`, `.invertY` and `.releaseInput()`.
  - `CampusLife.resetHoppers()`.
  - `CampusHUD.hasOpenOverlay()`, `getProgress()`, `getZoneLabel()`, `resetHoppers()`, `showSplash()`, `syncSoundUI()`, `tickToast()` and `hideToast()`, plus the `onPause` callback.
  - `SoundEngine.playUi(kind)`.
  - `main.ts` stops the simulation while paused and pauses on `visibilitychange`.
- Dev hook: `?shot=…&menu=pause|settings|confirm&tab=…`.
- `index.html` now has `viewport-fit=cover`.
- **Title screen rebuilt** (after Stanford Simulator's intro). It's a full-bleed live aerial orbit (`player.ts`, radius 175, height 98, starting across the Oval) with minimal UI on gradients: title, a Crimson italic line, an arrow-in-circle "Explore campus", "Set the scene" (walk/board/Baja, time, season; applied live), "Settings" (opens the settings layer), counts, and the footer "© OpenStreetMap contributors · Unofficial and fan-made · Not affiliated with Olin College of Engineering". The CSS oval ring is gone. The HUD is hidden while the title is up (`.splash-open`).
- **HUD refresh**: a single location-and-progress card, a one-row toolbar with a World drop-down, a contextual speed pill, key hints that fade after a minute, a navy key-cap prompt, and a calmer minimap card.
- Still not done: saving progress, gamepad input, UI size for the HUD (Menu size scales menus only), and the title screen's unofficial line and oval mark (open questions).

## Known gaps (as of the snapshot)

- **Nothing is persisted.** There's no `localStorage` in `src/`; discoveries live in `CampusHUD`'s in-memory sets, so a reload loses progress, and there's no reset-progress function yet. Designs mustn't promise saving. A "reset hopper progress" feature needs a `resetHoppers()` path in `CampusHUD` and in the hopper meshes in the scene.
- The interact prompt's orange left stripe and the minimap's orange player arrow reuse the **traditions** color. Flag this when touching them: Navy for the prompt stripe, and keep the player arrow, which is a map marker with its own shape.
- Real totals today: 13 landmarks, 12 traditions, 8 hoppers (`src/data/campusData.json`). Always read counts from the data, never hard-code them.

- No pause menu, settings, confirm dialogs, store, gamepad support, focus styles, reduced-motion handling, saved settings or UI sounds.
- Accessibility debt to fix when touching these areas:
  - `.seg-btn.active` puts white 12px text on Olin Blue (3.1:1 fails for small text).
  - There are no visible focus rings.
  - There's text under 12px.
  - The drawer has no dialog semantics or focus trap.
  - Esc closes every layer at once.
  - The player keeps receiving keys while the drawer is open.
- The translucent white panel (0.94) over the 2 AM scene composites to about `#F1F2F3`. There Olin Blue as a control color drops to 2.8:1, so use Navy for active controls on HUD glass (see the `hud-light` scheme).

## Building in the repo's idiom

- Add markup to a template string (in `CampusHUD`, or a sibling class such as `PauseMenu` in `src/ui/pauseMenu.ts` that takes `root` and callbacks the way `CampusHUD` does). Cache elements, bind listeners and expose `open()`, `close()` and `isOpen()`.
- Put styles in `src/style.css` under a new `/* ===== PAUSE MENU ===== */` section using the custom properties. Use no inline styles except dynamic values.
- Persist through a tiny `settings.ts` (load, save, subscribe) using `localStorage` and a versioned key.
- Keep `pointer-events: none` on containers and `auto` on interactive children.
- After building, run `npm run build` (it runs `tsc --noEmit` then `vite build`) and look at the result at 360×640, 640×360, 1280×720 and 2560×1440.
