# Menu conventions observed: batch A (touch, mobile, browser, bright UIs)

Every claim below comes from a screenshot I viewed ([S]) or from page text ([T]). The URLs are listed in `menus-a.json` under each game's entry.

## Primary action first, resume or continue on top
- **Minecraft Bedrock pause** [S]: Resume Game, Settings, Browse Add-ons!, Save & Quit, with icon tools (achievements, help, screenshot) in a row underneath. Java: Back to Game … Options… / World Options… then Save and Quit to Title last. Source: minecraft.wiki/w/Pause_menu.
- **A Short Hike pause** [S]: Continue, Options, Save and Quit. **Title** [S]: Continue, New game, Options, Quit (2x2 grid, read left-to-right then down).
- **Mini Metro title** [S]: Play, Daily, Options. It has no Quit on mobile at all.
- **Stardew Valley title** [S]: New, Load, Co-op, Exit, in a horizontal row. Exit is last.
- **Genshin title** [S]: one 'START GAME / TAP TO BEGIN'. Account and log-out icons are small and tucked into the bottom-right corner, away from the main tap target.
- In every pause or title menu seen, Settings/Options comes after the play actions and before Quit.

## Settings near the end, alone or grouped last
- **Clash Royale hamburger** [S]: groups separated by hairlines: Activity Log, Leaderboards, TV Royale | Training Camp, Tournaments | **Settings** alone at the bottom.
- **Brawl Stars drawer** [S] is the counter-example: **Settings first**, then Battle Log, Leaderboards, Brawl TV, Inbox, Friendly Game, Map Maker, Supercell ID.
- **Genshin settings categories** [S]: Controls, Key Bindings, Graphics, Audio, Messages, Language, Account, Other. Account and legal-ish items come last.
- **Brawl Stars settings** [S] mixes gameplay toggles at the top with legal links (ToS, Privacy, Parent's Guide, Help) further down and Credits last.

## 'Quit' when there is nothing to quit to (mobile and browser)
- Mobile titles drop Quit entirely: **Mini Metro** (Play, Daily, Options), **Clash Royale**, **Brawl Stars**, **Pokémon GO** (help centre's Main Menu list has no quit) [S/T]. The OS home gesture is the exit.
- Where the action leaves a session rather than the app, games name the destination: Minecraft 'Save & Quit' / 'Save and Quit to Title' [S], A Short Hike 'Save and Quit' [S], Fall Guys 'Exit Show — Return to Main Menu?' [S], Honkai: Star Rail hint bar 'Esc Phone/Exit' [S], Marvel Snap 'Retreat' / 'Forfeit' [S].
- Genshin on mobile shows a log-out icon on the title screen rather than a Quit item [S].
- Roblox's in-experience menu calls it 'Leave' and asks for confirmation. This comes from a DevForum bug report, page text only [T].
- Takeaway for a browser game: use 'Back to title' or 'Leave campus' (naming the destination), and auto-save so the word 'Save' doesn't create anxiety. Never offer a 'Quit' that would close the tab.

## Confirm-dialog patterns
- **Fall Guys** [S]: small card, title 'Exit Show', one-line question 'Return to Main Menu?', **OK left, CANCEL right** (cancel in red).
- **Shell Shockers** [S]: blue card, X top-right, **cancel 'Naw...' (red) left, confirm 'Buy It!' (green) right**. The microcopy is a mild confirmshaming example to avoid.
- **Honkai: Star Rail** [S]: an informational modal has a title, a hairline, one sentence and a single 'Confirm' pill. When there's no choice to make, it uses one button.
- **ACNH** [S]: a floating 'Confirm' pill appears beside the selection, with a persistent B Cancel / A Select legend bottom-right.
- **Among Us voting** [S]: **inline confirm**. Tapping a card reveals a check and X on that card, with no separate modal.
- **Mario Kart 8 Deluxe** footer [S]: Back always bottom-left, OK always bottom-right.
- **Krunker** [T, DOM text]: 'NO [N] YES [Y]', with key hints in the labels so prompts are keyboard-answerable.
- Order is not universal: Fall Guys and MK8D put affirmative or OK on the right of their footer but Fall Guys puts OK left in its dialog. Pick one rule (recommend: cancel left, confirm right, with the confirm button visually primary) and apply it everywhere.

## Grouping and layout conventions over a live scene
- Corner-cluster HUDs dominate: minimap top-left with the objective under it (Genshin, Honkai: Star Rail) [S], or minimap bottom-right (ACNH, GeoGuessr) [S]. Settings gear top-right (Among Us, GeoGuessr has it bottom-left) [S]. Primary action buttons bottom-right in the thumb zone (Among Us, Brawl Stars PLAY, Fall Guys PLAY!, Genshin attack cluster) [S].
- Pause menus increasingly leave the world visible: Minecraft darkens only the left third [S], A Short Hike dims the scene and overlays centred pills [S], ACNH's NookPhone floats over the live island [S], Stardew's tabbed parchment window is centred over the world [S].
- One menu frame with tabs for all sub-screens: Stardew (icon tabs on the top edge of one window) [S], Lil Gator (sticky-note tabs on a notebook) [S], Fall Guys (top icon bar) [S].
- Collections show missing items as silhouettes: ACNH Critterpedia [S], Stardew collections [S]. Pokémon GO shows a count like 3045/3050 [S].
- Pickup toasts: one centred pill (A Short Hike 'You found a Golden Feather!') [S], or a right-side stack that fades (Genshin) [S].
- Persistent button legends: ACNH, Pokémon Scarlet/Violet, MK8D and Lil Gator all keep a bottom-right Back/Select legend [S]. On touch and browser, these become real tappable buttons.

## Phone portrait
- Portrait-native: Pokémon GO (main menu button bottom-centre, 3-column collection grid) [S/T], Clash Royale (5-tab bottom nav, overflow card top-right) [S], Roblox shell (5-tab bottom nav, sheets with a pinned full-width Play button) [S], Monument Valley 2 [S], GeoGuessr app [S].
- Landscape-only on phones: Genshin, Honkai: Star Rail, Stardew mobile (toolbar moved to the left edge), Brawl Stars, Among Us, Sky [S].
