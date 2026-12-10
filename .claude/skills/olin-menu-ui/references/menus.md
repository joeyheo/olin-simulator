# Shipped menus: conventions, translation to Olin, and the 50-game catalog

**Rules beat references.** Some "borrow" lines in the catalog conflict with this skill's rules (for example Brawl Stars' red and green toggles, and Krunker's Yes/No labels). The rules in `interaction.md` and `color-roles.md` win.

Data: `data/menus.json` (50 games, merged from two research passes on 2026-12-10). Query it with `scripts/find_menus.py`.

**Evidence levels** are recorded per game:
- **screenshot viewed** means the researcher opened the image.
- **page text only** means the entry comes from an article or store text.
- **from memory, unverified** is not used anywhere in this dataset.

Several "screenshot viewed" entries rest on HUD, map or store shots rather than the menu screen itself; the entry's text says so. Images came from Interface In Game, Can I Play That?, the App Store and Steam, Wikipedia, minecraft.wiki, Serebii, Inkipedia, Mario Wiki and the Family Gaming Database. **Game UI Database returned 403** (blocked to automated access), and Fandom, IGN wikis, PCGamingWiki, Reddit, GameSpot and Bulbapedia were blocked too. Nothing here was taken from them.

Coverage:
- 18 games ship on touch or in a browser.
- 29 are exploration games with a minimap and collectibles.
- 29 have light or brightly colored UIs.

## Conventions (with the games that show them)

**Order of items**
- **The play verb comes first.** Use Continue when there's a save, otherwise Play or New. This held on every title screen seen: BotW, Spider-Man 2, Elden Ring, Hollow Knight, Hades, Celeste, A Short Hike, Mini Metro and Stardew. Pause menus open on Resume or Continue (Hollow Knight, Celeste, A Short Hike, Minecraft Bedrock).
- **Options come in order of use, with Settings near the end.** Settings sits after the play actions and just before Credits or Quit (Hollow Knight, Ghost of Tsushima, Spider-Man 2, Minecraft, Clash Royale's hamburger with Settings alone at the bottom). The counter-examples are Brawl Stars, which puts Settings first in its drawer, and Horizon FW and FH5, which lift **Accessibility** to the title screen. Do that too: accessibility should be reachable before play.
- **The leaving action comes last, often after a gap.** Quit, Exit or Back to title is last everywhere it exists. Hades and Celeste put whitespace before the leaving or destructive group; Clash Royale uses hairline separators between groups.
- **Pause menus are short**: 3 to 8 items (Hollow Knight 3, A Short Hike 3, Minecraft 4, Celeste 6, TLOU2 8).

**The web has nothing to quit to**
- Mobile games drop Quit completely: Mini Metro, Clash Royale, Brawl Stars and Pokémon GO. The OS gesture is the exit.
- When the action leaves a session, the label names the destination: "Save and Quit to Title" (Minecraft), "Save and Quit" (A Short Hike), "Return to Main Menu?" (Fall Guys), "Leave" (Roblox).
- **For Olin Simulator:** there's no Quit. The last slot is "Back to title screen" (or nothing, if the title screen is only the splash). Never offer anything that would close the tab. **Progress is not persisted as of b509b7a** (there's no `localStorage` in `src/`). Discoveries live in `CampusHUD`'s in-memory sets, so a reload loses them. Until saving exists, "Back to title screen" must keep the session in memory, and a reload or reset loses progress. Say so honestly in copy, and never promise "your progress is saved".

**Confirm dialogs**
- State the consequence with concrete facts. No Man's Sky says "last saved N minutes ago"; Elden Ring shows a save card with location and playtime.
- Use verb labels, as BotW does with "Start" and "Cancel". Bare Yes/No (No Man's Sky) and OK/Cancel (Fall Guys) are what to avoid.
- Button order isn't consistent across games: Fall Guys puts OK on the left in a dialog but on the right in its footer, and Shell Shockers puts cancel on the left and confirm on the right. **This skill's rule:** safe on the left, destructive on the right; stacked on phones with destructive on top and safe at the bottom. Default focus is always the safe option.
- Inline confirm (Among Us voting reveals ✓ and ✕ on the card itself) is a good pattern for low-stakes choices.
- When there's no choice, use one button: Honkai: Star Rail's info modal has a single "Confirm".
- Don't copy Shell Shockers' "Naw…" vs "Buy It!". That's confirmshaming.

**Settings**
- Almost every game uses a top tab bar or a left category list, rows with `< value >`, a slider or a toggle, and a description pane for the focused row: Horizon FW, Ghost, Spider-Man 2, Apex, FH5, AC Odyssey and TLOU2.
- Changes apply immediately (FH5, Horizon, Ghost, Celeste, Hades). An Apply button appears only for display and graphics; in AC Odyssey it stays disabled until something changes.
- Reset to default is always available in the footer: Horizon, Ghost, Spider-Man 2, FH5, Apex, TLOU2 and Hades.
- Previews: FH5 renders a real subtitle line at the chosen size, and Horizon shows an image for its colorblind mode.
- Short list first: Spider-Man 2's first-run setup shows the popular settings before "All settings". Hades fits every setting in one card, which is a good model for a phone sheet.

**Accessibility**
- Presets: TLOU2 has Vision, Hearing and Motor; Spider-Man 2 lists exactly what each preset changes.
- Text: FH5 offers 150% text, Ghost has Large Text, and TLOU2 has HUD scale and HUD background options.
- High contrast: FH5 and TLOU2 have it, and Dead Space was criticised for lacking it.
- Motion: Celeste has screen-shake and photosensitive toggles, FH5 a "Moving backgrounds" toggle, and Spider-Man 2 a motion-sensitivity preset.

**HUD**
- Let players choose density at the start: Horizon FW's "Explorer: minimal HUD" option.
- Per-element toggles: FH5 lets you turn off the map, speedo and names individually.
- Keep persistent elements in the corners and transient ones in the centre: BotW, Hades, Tunic, Subnautica, Genshin and Honkai.
- Feedback is transient: pickup toasts stack and fade (BotW, Genshin), and discoveries get a centred self-fading banner (Elden Ring, No Man's Sky, A Short Hike's "You found a Golden Feather!").
- Show missing collectibles as silhouettes (ACNH Critterpedia, Stardew) and use counts like 3045/3050 (Pokémon GO).
- Signal the pause while keeping the world visible: blur or dim it (TotK, Spider-Man 2), desaturate it (RDR2), or darken only part of it (Minecraft).
- Show a persistent button legend in the bottom-right for Back and Select (ACNH, Scarlet/Violet, MK8D, Lil Gator). On touch these become real, tappable buttons.

## Translating dark AAA craft into a light Olin UI

Most AAA menus are dark and moody. What to carry over is the craft, not the darkness.

| AAA craft | How it looks there | Olin translation |
|---|---|---|
| One accent for focus | Ghost's red tile, FH5's pink bar, TotK's yellow, Destiny's teal | A navy focus ring and Olin Blue for the single primary. On dark schemes, a white or yellow ring. Accent only for focus and CTA, never for big areas. |
| Hierarchy through scale, not decoration | Elden Ring's huge title with tiny options | Display title in Barlow 800 at 39–49px, rows at 18px, muted at 14px. Size for big jumps, weight for emphasis (brand p.11). |
| World visible behind the menu | Blur or dim the scene (TotK, Spider-Man 2) | A navy scrim at 0.62 (or mist at 0.82 for light-on-light), no blur on phones, the scene keeps idling, and dotted rings sit on the scrim. |
| Category tiles vs action list | Ghost: illustrated settings tiles above, a stack of actions below | Settings groups as circles with icons; actions as a list. Keep "go somewhere" separate from "do something". |
| Description pane for the focused row | Horizon, Apex, Spider-Man 2 | A muted 14px description under each label, always visible (no tooltips). On desktop, a right pane for the guide's lore. |
| Consequence-first confirm | Elden Ring's save card, No Man's Sky's "last saved…" | "You'll lose the 7 hoppers you've found." Use numbers from the real state. |
| Celebration | Elden Ring's discovery banner, No Man's Sky's discovery card | A centred banner with an expanding dotted ring and the C-major chime, in the celebratory C10 colors only here. |
| Persistent input legend | ACNH, MK8D | A footer legend showing "Esc Back · Enter Select · Q/E Tabs" on keyboard only. Touch gets real buttons instead. |
| Low-contrast, tiny type | Ghost's small grey-on-grey body text | **Don't.** 12px minimum, 4.5:1 checked. |
| Monetisation patterns | Shop tabs, confirmshaming (Shell Shockers), timers | **Don't.** There's no store in the game; if one is ever added, use plain verbs and no pressure. |

## Catalog

The per-game catalog (50 entries, with what works, what to borrow, what to avoid, the order seen and the sources) is in `references/menus-catalog.md`. Query it with `scripts/find_menus.py` instead of reading it whole.
