# Interaction principles: states, input, sound, motion, modals, toasts, readability, HUD, settings, accessibility

These are principles, not recipes per widget. Each section ends with the rule to apply to a widget this file has never seen. Token names refer to `olin-simulator-ui.md` and the scheme roles in `color-roles.md`.

---

## 1. States

Every interactive element has all seven states, designed on purpose, even if two of them look the same.

| State | Signal (light scheme) | Signal (dark scheme) | Never |
|---|---|---|---|
| default | panel surface, navy label, 1px `border` | navy-shade surface, white label | rely on hover to reveal that it's clickable |
| hover (pointer only) | surface → `mist` / fills 8% darker; cursor pointer | surface +6% white; fills 8% lighter | hover on touch; layout shift; sound on touch |
| focus-visible | 3px `focus` ring, 2px offset, outside the element | same, `focus` = white or yellow | removing outlines; focus shown only by color fill |
| pressed | scale 0.97 + fill 12% darker, 60–90ms | same | delaying the action until the animation ends |
| selected / on | fill (primary or navy) **plus** a non-color cue: ✓, a 3px bar, a bold label or `aria-pressed` | accent bar + ✓ | color as the only signal (Red and Green have similar lightness) |
| disabled | 40% opacity or `disabled` role, `cursor: not-allowed`, a reason shown nearby | 38% white | hiding the reason; making it focusable but inert without saying why |
| loading | label stays; a dotted ring spinner (the brand's ring gesture) replaces the icon; width locked | same | spinners that change button width; blocking Back |

Rules:
- **Hover is a bonus, focus is required.** Wrap hover styles in `@media (hover: hover)`. Show focus with `:focus-visible`, so a mouse click doesn't draw the ring but the keyboard always does.
- Selected and focused can happen at once (focus moves over the selected tab). Draw them in different layers: fill for selected, ring for focus.
- Use one state model for all controls. A new widget (a slider thumb, a map pin, a carousel card) gets the same seven rows: decide what each looks like and fill in the table.

## 2. Input and the focus model

One model serves keyboard, touch, and later the gamepad.

**Layers.** Open UI is a stack: HUD at the bottom, then the drawer or pause menu, then modals and toasts. The **top layer owns input**:
- While a menu is open the player can't move. `src/gameplay/player.ts` listens for `keydown` on `window` with no gating, so a menu must either (a) set an input-lock flag the player checks, which is the preferred clean fix and touches `player.ts`, or (b) add a window capture-phase `keydown` listener that calls `stopImmediatePropagation()` for game keys while a layer is open. In both cases, **clear the held keys on open**: call the player's `keys.clear()` or dispatch a window `blur`, which already clears them. Otherwise a held W keeps walking behind the menu.
- Put `inert` on everything below the top layer (`#canvas-root` and `.hud-layer` while a modal is open), so Tab can't escape and screen readers skip it.
- Hide the touch joystick and buttons (`TouchControls.setVisible(false)`) while a menu is open.

**Default focus.** On open, focus the primary action on action screens (Resume on pause). On browse screens, focus the first tab or the last-viewed row (the guide, settings). On a confirm, focus the *safe* button. Use `preventScroll: true`.

**Focus memory.** Each layer remembers its last-focused element. Closing a layer restores focus to whatever opened it (the toolbar button, the stat chip). Tabs remember their own scroll position and focused row.

**Movement.**
- Tab and Shift+Tab move between groups. Arrow keys move inside a group (roving `tabindex`: one element in the group has `tabindex=0`, the others `-1`). This applies to lists, tab bars, segmented controls and grids.
- Wrapping: short vertical menus of 8 items or fewer wrap top to bottom. Long lists stop at the ends. Tab bars wrap. Grids don't wrap horizontally.
- Enter or Space activates. Home and End jump to first and last.
- Tabs: Q/E and `[`/`]` (gamepad LB/RB later) switch tabs from anywhere in a tabbed screen. `player.ts` also uses Q, E, F, Ctrl and the arrows. That's safe only because the open menu blocks game keys (see above); hint these keys only while a menu is open.
- **Modals trap focus.** Tab cycles inside the dialog only.

**One consistent Back.** Esc, a visible Back or ✕ button, a tap on the scrim, the browser or Android back gesture, and later gamepad B all do the same thing: close the top layer and restore focus. Esc already closes the info card, the Campus Guide and photo mode (`hud.ts`). Make it close only the **top** layer, not everything at once. Optionally `history.pushState` when a full-screen menu opens, so a phone's back gesture closes it instead of leaving the page (handle `popstate`).

**Opening a pause menu.** Use Esc when no layer is open, plus a visible pause button in the HUD (touch has no Esc). Pausing should also happen on `visibilitychange` to hidden and on window `blur` during play.

**Touch.**
- Targets are at least 44×44 CSS px, with 8px gaps. (WCAG 2.5.8 sets a 24px minimum; Apple's HIG says 44pt. Use 44.) `body.touch .seg-btn` is currently 34px, so new work should go to 44.
- Thumb reach: in portrait, primary actions go in the bottom half and destructive actions away from the thumb's resting spot. In landscape, actions sit at the left and right edges where the thumbs are, and the center stays for content.
- Safe areas: pad edges with `env(safe-area-inset-*)`. That needs `viewport-fit=cover` in the viewport meta, which `index.html` currently lacks. Flag it when building.
- No hover sounds and no hover-only affordances. Long-press is a secondary path only, never the only way.

**Gamepad (later).** Map D-pad or left stick to arrows, A to activate, B to Back, LB/RB to tabs, Start to pause, and Select to the guide. Repeat the stick after 400ms, then every 80ms. Show glyphs for the active input device only (keyboard keys, touch hints or gamepad buttons), and switch on the last input used.

## 3. Sound

UI sounds are synthesized with the Web Audio API, in the style of `src/gameplay/audio.ts` (oscillator → gain envelope → destination). They're tuned to C-major pentatonic so they sit with the existing discovery chime (C5 E5 G5 C6) and hopper pickup (D5 A5 D6).

- Only play when `SoundEngine.isEnabled()` is true. The toggle is the master switch, and sound is off by default.
- Never play hover sounds on touch (`pointerType === 'touch'`). Keyboard or gamepad focus moves use the `move` sound instead.
- UI sounds stay quieter than gameplay sounds (peak gain 0.05 or less, versus 0.06–0.075 for the chimes). Throttle repeats to one per 40ms per kind.

| Kind | Waveform | Frequencies (Hz) | Envelope | Peak gain |
|---|---|---|---|---|
| `move` (hover / focus move) | sine | 1318.5 (E6) | attack 3ms, exponential decay to 0.001 by 45ms | 0.016 |
| `select` (confirm) | triangle | 783.99 (G5) then 1046.5 (C6) at +45ms | each: attack 8ms, decay 140ms | 0.05 |
| `back` (close / cancel) | triangle | 1046.5 (C6) then 783.99 (G5) at +40ms | each: attack 8ms, decay 110ms | 0.04 |
| `error` (blocked / invalid) | triangle → lowpass 900Hz | 293.66 (D4) + 311.13 (E♭4) together | attack 5ms, decay 180ms | 0.035 |
| `toggleOn` | sine | slide 1046.5 → 1318.5 over 60ms | attack 5ms, decay 120ms | 0.04 |
| `toggleOff` | sine | slide 1318.5 → 1046.5 over 60ms | attack 5ms, decay 100ms | 0.035 |
| `slider` (each step) | sine | C5-pentatonic step for the value: 523.25, 587.33, 659.25, 783.99, 880, 1046.5 | attack 2ms, decay 35ms | 0.015 |
| `tab` | triangle | 880 (A5) | attack 4ms, decay 70ms | 0.035 |
| `open` (menu) | looping noise buffer → bandpass, Q 1.2 | filter sweep 300 → 1400 over 180ms | gain 0 → peak at 60ms → 0 by 220ms | 0.02 |
| `close` (menu) | same | sweep 1400 → 300 over 160ms | same shape, 180ms | 0.018 |

Reference implementation, to add to `SoundEngine` when building:

```ts
playUi(kind: 'move' | 'select' | 'back' | 'error' | 'toggleOn' | 'toggleOff' | 'tab', opts: { pointerType?: string } = {}) {
  if (!this.ctx || !this.enabled) return;
  if (kind === 'move' && opts.pointerType === 'touch') return;
  const now = this.ctx.currentTime;
  const tone = (type: OscillatorType, f0: number, f1: number, t: number, peak: number, decay: number, slide = 0) => {
    const osc = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(f1, t + slide);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    osc.connect(g); g.connect(this.ctx!.destination);
    osc.start(t); osc.stop(t + decay + 0.02);
  };
  switch (kind) {
    case 'move': tone('sine', 1318.5, 0, now, 0.016, 0.045); break;
    case 'select': tone('triangle', 783.99, 0, now, 0.05, 0.14); tone('triangle', 1046.5, 0, now + 0.045, 0.05, 0.14); break;
    case 'back': tone('triangle', 1046.5, 0, now, 0.04, 0.11); tone('triangle', 783.99, 0, now + 0.04, 0.04, 0.11); break;
    case 'toggleOn': tone('sine', 1046.5, 1318.5, now, 0.04, 0.12, 0.06); break;
    case 'toggleOff': tone('sine', 1318.5, 1046.5, now, 0.035, 0.1, 0.06); break;
    case 'tab': tone('triangle', 880, 0, now, 0.035, 0.07); break;
    case 'error': { /* two triangles through a 900Hz lowpass; see table */ break; }
  }
}
```

A new interaction gets a sound that reuses one of these. Map it by meaning (forward, back, on, off, step, wrong), not by widget.

## 4. Motion

Menus sit over a live WebGL scene that's already using the GPU. **Animate only `transform` and `opacity`.** Don't animate `backdrop-filter`, `box-shadow`, `width`, `height` or `top`.

| Change | Duration | Easing |
|---|---|---|
| Press feedback | 60–90ms | `ease-out` |
| Hover, color and state change | 120ms | `cubic-bezier(.2,.8,.2,1)` |
| Toggle knob, tab underline slide, segmented highlight | 180ms | `cubic-bezier(.2,.8,.2,1)` |
| Popover, toast in | 200–220ms | `cubic-bezier(.16,1,.3,1)` (ease-out-expo) |
| Modal or panel enter (scale 0.96 → 1, opacity, 8–16px rise) | 240ms | `cubic-bezier(.16,1,.3,1)` |
| Panel or modal **exit** | 160ms (exits are faster than entries) | `cubic-bezier(.4,0,1,1)` (ease-in) |
| Drawer or sheet slide | 280ms in / 200ms out | as above |
| Full-screen menu (title ↔ pause ↔ settings) | 320ms crossfade + 24px slide in the direction of travel | as above |
| Scrim fade | 200ms in / 160ms out | linear |
| Decorative rings, waves on title or pause | slow, 8–20s loops, or a one-shot 600ms draw-on | linear / ease-out |

- **Stagger** list items 30ms apart, starting after the panel is 60% in. Cap the total stagger at 180ms: items past the sixth arrive together.
- **Interruptible.** Use CSS transitions on state classes, not one-shot keyframes, so a quick open-then-close reverses smoothly. Never ignore input during an animation. Buffer it and act on the first frame.
- **Direction means something.** Forward and deeper slide in from the right, or up on a phone sheet. Back reverses that.
- **Reduced motion.** Under `@media (prefers-reduced-motion: reduce)` or the in-game setting (`body.reduce-motion`), replace slides and scales with an opacity crossfade of 120ms or less. Turn off stagger, parallax and looping decoration. Keep focus and state changes instant. Never remove feedback, only movement.
- **Blur.** `backdrop-filter: blur()` is expensive on phones over WebGL. Use 8px or less on desktop and none on `body.touch`, where you raise the scrim or panel alpha instead. The existing panels use `blur(10px)` everywhere, so flag it on phone builds.
- Behind an opaque full-screen menu, ask the renderer to drop to a low frame rate or pause.

## 5. Confirmation, undo and modals

**When to confirm and when to offer undo:**
- **Confirm** when the action is destructive *and* can't be undone *and* costs real effort: resetting hopper, landmark or tradition progress, or clearing saved settings.
- **Undo** when it's reversible or cheap: closing a card, teleporting ("Teleported to Milas Hall · Undo" for 6s), or changing a setting (which applies live and has Reset).
- **Neither** for ordinary choices. Don't confirm leaving the pause menu or opening the map.

**Anatomy of a confirm dialog:**
- Title is the question, in sentence case, naming the object: "Reset hopper progress?"
- Body gives the concrete consequence in one or two short lines, with numbers: "You'll lose the 7 hoppers you've found. Landmarks and traditions stay. This can't be undone."
- Buttons have verb labels and never say "OK", "Yes" or "No". Use "Keep my hoppers" (safe) and "Reset hoppers" (danger: red-family fill or outline plus a ⚠ or ↺ icon).
- **Default focus goes to the safe button.** Enter on open must never destroy anything.
- Order: on a row, safe on the left and destructive on the right, the way Apple and Material put the forward action at the end. In a stacked layout (phone portrait, or under 400px wide), put the destructive button on top and the safe button at the bottom, nearest the thumb, both full width.
- Esc, Back, a scrim tap and gamepad B all cancel.
- For gamepad or for anything severe, consider **hold to confirm** (a 1s fill around the button using the dotted-ring gesture), and say so on the button.
- Use `role="alertdialog"`, with `aria-labelledby` pointing at the title and `aria-describedby` pointing at the body.
- Size: 320–440px wide on desktop; on a phone, full width minus 16px, as a centered card or bottom sheet.
- Only one **modal dialog** (confirm or alert) at a time. Full-screen layers (pause → settings) stack, and a confirm may sit on top of them. A confirm that needs another confirm is a wrong design; use an inline expansion instead.

## 6. Toasts

- **Placement:** top center on desktop (the existing `.toast-banner`), clear of the zone card and toolbar. On `body.touch` the toolbar fills the top, so toasts go into open sky at about 34% height (existing CSS). They never cover the interact prompt, the minimap or the center of the screen.
- **Duration:** 2.5s plus 60ms per word, up to 6s. Toasts with an action (Undo) stay at least 6s and pause while hovered or focused.
- **Stacking:** at most 3, newest on top, older ones nudged down. Merge duplicates ("Hopper collected ×2"). If more arrive, queue them, and summarize when the queue is long ("3 new landmarks").
- **Never steal focus.** Use `role="status"` with `aria-live="polite"` (`assertive` only for errors), and `pointer-events: none` unless there's an action. An action button is reachable with a hotkey (Z to undo) rather than by grabbing focus.
- **Category:** the left stripe carries the category color plus an icon (● landmark, ■ tradition, ★ hopper, ⚠ error), never color alone.

## 7. Readability from a 360px phone to 4K

**Type scale.** Ratio about 1.25 from a 16px base, in CSS px: 12 · 14 · 16 · 18 · 20 · 25 · 31 · 39 · 49. 18 is the menu-row size. Use at most four sizes per screen, including display.
- **Minimum 12px for anything** (small-caps labels at 12px with +0.06em tracking). Body text (paragraphs) is 16px on desktop and phones. Descriptions and secondary lines are 14px and must stay at 4.5:1 or better. Short labels can be 12px only in caps with tracking; lore paragraphs in Crimson Pro are 17px or more, because Crimson's x-height is small. The current UI has 9.5–11.5px text (`.minimap-header`, `.zone-meta`, `kbd`, `.speed-unit`), which is below this floor, so raise it when you touch those.
- Display titles use `clamp(31px, 4vw + 12px, 64px)`.
- Line length is 45–70 characters for body text. Left-align it, never justify (brand p.12).

**Scaling up.** Most 4K screens run at a device pixel ratio of 2, so CSS px stay the same size. For 4K at DPR 1 (and TVs), add `--ui-scale` steps: 1.5 at `(min-width: 2400px) and (min-height: 1300px)` (1440p at DPR 1) and 2 at `(min-width: 3400px) and (min-height: 1900px)` (4K at DPR 1, so it matches 1080p ×2). The sample's render at 3840×2160 confirmed that 1.5 alone looks undersized there. Apply it with `zoom: var(--ui-scale)` on each menu or HUD panel root, or build in `rem` and scale the root font size. Multiplying only font sizes and widths leaves icons, padding and key hints tiny, which the sample's first 4K render showed. Divide viewport-relative widths by the scale (`min(860px, calc((100vw - 32px) / var(--ui-scale)))`), and expose a "UI size" setting (90 / 100 / 125 / 150%).

**Text over a moving 3D scene.**
- Always put text on a panel (alpha 0.9 or more on light, 0.88 or more on dark) or on a scrim. Run `check_contrast.py`, which composites panels over the snow-midday and 2 AM backdrops.
- In-world labels with no panel get a halo: `text-shadow: 0 0 2px rgba(0,31,64,.9), 0 1px 3px rgba(0,31,64,.6)` for white text.
- No thin weights. Barlow 500 is the minimum for UI text and 600 for text on glass.

**Layout.**
- Design 360×640 portrait first, then 640×360 landscape, then 1280×720, 1920×1080 and 2560×1440+.
- Content stays inside a safe frame: 16px on desktop, `max(12px, env(safe-area-inset-*))` on phones.
- Panels use `width: min(Npx, 100vw - 32px)` and never horizontal scroll.

## 8. HUD

**What earns permanent space:** only what the player checks *while moving* and can't get by looking at the world. Here that's where am I (the zone card), the minimap, and how far along am I (the progress counters).

**Contextual elements** appear only when relevant:
- The interact prompt shows within range of something.
- The speed pill shows only on the board or the Baja (or while moving).
- The key-hint bar fades after the first 60s of play, or after each key has been used once, and comes back from the pause menu's controls page.
- The toolbar's environment toggles stay tucked behind ⋯ on phones. On desktop they could move into a pause menu or settings once one exists.

**Edge placement:**
- Persistent elements go in the corners: top-left for identity and progress, bottom-right for the map, top-right for tools.
- Transient elements go top-center (toasts) and bottom-center (prompt, info card).
- Keep the middle 50% of the screen clear, because that's where the player looks.
- Group by meaning: never split one concept across corners.

**Declutter.**
- Offer a "HUD: full / minimal / hidden" setting. Minimal keeps the zone, the map collapsed to a compass, and the prompt. Photo mode (P) is hidden.
- When panels collide on small screens, drop secondary info first (zone meta, then labels on chips, then the map shrinks to a button), as the existing portrait CSS already does.

**Shape and color.** Category colors are fixed (landmarks blue ●, traditions orange ■, hoppers yellow ★). Always pair each with its shape. The current hopper dot is a circle, the same shape as landmarks, so propose a star.

## 9. Settings

**Groups, in order of how often they're used:**
1. **Gameplay:** camera sensitivity, invert Y, default traversal, show prompts.
2. **Display:** UI size, HUD mode, building labels, HUD style (light, dark, high contrast).
3. **Audio:** sound on/off (master), ambience volume, UI sounds volume.
4. **Controls:** key list (remapping later), touch stick side for left-handed players, hold vs toggle for boost.
5. **Accessibility:** reduce motion, high contrast, larger text, toast duration ×1.5. Duplicate the accessibility items into their home groups too, so they're findable from both places.

Time of day and season are *world* toggles. They stay where players change them during play (the toolbar), and may also appear under "World".

**Applying changes:**
- Apply immediately, with a live preview, for everything here. The scene is visible behind a translucent settings panel, so changes show at once.
- Use apply-and-confirm with a 10s auto-revert only for something that could lock the player out. Nothing qualifies today; resolution and fullscreen would.
- Sliders apply while dragging, toggles on press.

**Reset.**
- Each group has "Reset to defaults", and "Reset all settings" sits at the bottom. Both apply at once and offer **undo** (a 6s toast plus the Z key) rather than a confirm, because settings are cheap to restore.
- Resetting *progress* is not a setting. Put it in its own "Data" group at the very end, with a confirm (§5).

**Persistence.**
- Store in `localStorage` under one versioned key (`olin-sim:settings:v1`) as JSON with a `version` field and a migration path.
- Read it before the first paint to avoid a flash of defaults. Wrap it in try/catch, because private mode or blocked storage must fall back to defaults silently.
- Defaults come from the OS where one exists: `prefers-reduced-motion`, `prefers-contrast: more`, `prefers-color-scheme` (HUD style).

**Layout.**
- Rows show a label on the left and the control on the right.
- Description text (muted, 14px) goes under the label, never in a tooltip only.
- On a phone in portrait, each group becomes its own pushed page, or a long scroll with sticky group headers.
- One "Back" closes settings. There's no Save button.

## 10. Accessibility

- **Contrast:** every scheme passes `check_contrast.py`. Body text 4.5:1, large text and UI parts 3:1, focus ring 3:1 against both the surface and the background.
- **Not color alone:**
  - Selected states get a ✓, a bar or a weight change.
  - Danger and success get an icon and a word.
  - Categories get a shape.
  - Found versus not found gets ✓ plus the color (the guide list already does this).
- **Text size:** honor the UI size setting. Never set `maximum-scale=1` without also offering in-game text scaling. (`index.html` disables pinch-zoom, which games commonly do, so the setting is what makes up for it.)
- **Screen-reader semantics** for DOM menus:
  - Menus and modals use `role="dialog"` (or `alertdialog`), with `aria-modal="true"` and `aria-labelledby`.
  - Tabs use `role="tablist"`, `tab` and `tabpanel`, with `aria-selected` and `aria-controls`.
  - Toggles are `<button aria-pressed>` or `role="switch"` with `aria-checked`.
  - Sliders are real `<input type="range">` (styled), with `aria-valuetext` ("Ambience 60%").
  - Toasts go in a `role="status"` live region.
  - Counters use `aria-label="7 of 12 hoppers"`, not "7 / 12".
  - The canvas gets `aria-hidden="true"` while a menu is open.
- **Keyboard only and touch only:** every action reachable both ways. Test each design with the mouse unplugged, and on a phone with no keyboard.
- **Motion and flashing:** respect reduced motion (§4), and nothing flashes more than 3 times a second.
- **Copy:** plain, short, informal (brand voice). Buttons say what happens ("Jump back in", "Reset hoppers"), not "OK".
