# Menu conventions: batch B (exploration/open-world and console references)

Evidence comes from screenshots viewed in this pass (Interface In Game, Can I Play That?, Wikipedia, Steam) and from articles quoted as page text. Each claim names its game, and the URLs are listed per game in `menus-b.json`. "(text)" marks a claim that comes from page text only.

## 1. Main/title and pause menu order

| Game | Observed order |
|---|---|
| BotW title | Continue, New Game, Options, amiibo, Downloadable Content |
| Horizon FW title | New Game, Settings, **Accessibility**, Extras, Quit |
| Ghost of Tsushima title | New Game, Enter Legends Mode, Load Game, Sign in, Options, Play Credits, Quit Game |
| Spider-Man 2 title | Continue, Load Game, Previously On..., View Credits, All Settings, Quit Game |
| Elden Ring title | Continue, Load Game, New Game, System |
| Hollow Knight title | Start Game, Options, Achievements, Extras, Quit Game |
| Hades title | Play, Options, Patch Notes, *(gap)* Quit |
| Celeste title | Climb, Options, Credits, Exit |
| TLOU2 title | Story, Options, Extras |
| FH5 title | Start Game, Accessibility/Settings (two buttons, bottom-right) |
| Hollow Knight pause | Continue, Options, Quit to Menu |
| Celeste pause | Resume, Retry, Options, Save and Quit, *(gap)* Restart Chapter, Return to Map |
| TotK system | Save, Load, Options, Special Controls, ..., To Title Screen |
| TLOU2 pause | Options, Photo Mode, Extras, Tutorials, Save, Load, Restart Checkpoint, Quit to Main Menu |
| Ghost of Tsushima pause | settings tiles row, then actions: Restart from Checkpoint, Save, Legends, Exit to Title, Quit Game |
| RDR2 pause | Map, Help, Progress, Player, Story, Online, Social Club, Settings |

Patterns:
- **The primary "play" verb comes first**: Continue when a save exists, otherwise New Game/Play/Climb. This held in all 10 title screens seen.
- **Quit/Exit comes last** in every title menu that had one. Hades and Celeste also put **whitespace before the destructive or leaving group**, and Hollow Knight does the same before Back in Options.
- **Settings sits near the end**, just before Credits/Quit. Two exceptions put Accessibility first-class: Horizon FW has it as its own title item, and FH5 puts "Accessibility/Settings" beside Start Game.
- Pause menus are short (3 to 8 items). Resume/Continue is first, and title/quit items are last.
- Labels are verbs or short nouns: "Resume", "Save and Quit", "Return to Map", "Quit to Menu".

## 2. Confirm dialogs

- **No Man's Sky** "Quit to Desktop" is a small centred modal. It states the consequence first ("Your game was last saved N minutes ago. Are you sure?") and then shows **Yes / No**, with Yes on the left. Stating the cost is the part worth borrowing. The bare Yes/No labels are the part to avoid.
- **Elden Ring** Quit Game shows a save-summary card (character, level, playtime, location), one "Quit Game" button, and a help line: "Save the game and return to title menu". Spelling out the consequence means no second confirm step is needed.
- **BotW** "Load save data?" shows a thumbnail, date and location, with **Start** above **Cancel**, both as verbs.
- **Ghost of Tsushima / Spider-Man 2** privacy prompts put three verb-ish buttons in one row (Full / Learn More / Limited). The neutral "Learn more" option sits in the middle.
- Default focus could not be confirmed from still images. In BotW the highlighted (focused) button was **Start**, the non-destructive primary action.
- Recommendation from this evidence: use verb labels ("Leave room", "Keep exploring"), state what will be lost, put the safe option on the default focus, and keep destructive actions in their own visual group.

## 3. Settings screens

- **Layout**: almost every game uses a top tab bar or left category list, then a row list with `< value >` pickers, sliders or toggles, then a **right-hand description pane** for the focused row. Seen in Horizon FW, Ghost of Tsushima, Spider-Man 2, Apex, FH5, AC Odyssey and TLOU2.
- **Apply model**: most apply changes immediately as values change (FH5, Horizon, Ghost, Celeste, Hades). Confirm-style Apply appears only for display/graphics. AC Odyssey Display has an **Apply that stays disabled until something changes**, plus Default. No Man's Sky Graphics puts "Reset to default" and "Apply" as rows at the bottom.
- **Reset to default** is always in the footer or button legend: Horizon "Reset", Ghost "Reset Defaults", Spider-Man 2 "Reset All to Default", FH5 "Reset to Default", Apex "Restore Defaults", TLOU2 "Reset to Defaults", Hades "Reset".
- **Previews**: FH5 has a "Preview Subtitles" action that renders a real subtitle line at the chosen size and background. Horizon FW's colour-blind mode shows a gameplay image above the picker. TLOU2 gameplay modifiers show a preview image (Mirror World) with a description.
- **Short list first**: Spider-Man 2's new-game "Initial Setup" shows subtitles, challenge level, accessibility presets, popular settings and audio calibration before "All Settings".
- **Hades** fits all core settings in one modal card: sliders first, then a 2-column grid of checkboxes, then Reset and a round close button. This is a good model for a phone bottom-sheet.

## 4. Accessibility settings

- **Presets**: TLOU2 has Vision, Hearing and Motor presets that set many options at once and can be tweaked afterwards (text, PlayStation Blog). Spider-Man 2 has Hearing, Motion Sensitivity, Motor and Vision presets, and the right pane lists exactly which settings each preset changes (screenshot).
- **Text size and subtitles**:
  - FH5 has subtitle text size, background opacity, keyword highlighting and "Increased Text Size (150%)" (screenshot), plus menu text size (text, Xbox Wire).
  - Ghost of Tsushima has Subtitle Backdrop, Subtitle Names, Subtitle Text Color and Large Text (screenshot).
  - Spider-Man 2's hearing preset sets subtitle speaker colour, caption colour and background opacity (screenshot).
  - TLOU2 has HUD Scale (Default/Large), HUD Background (Default/Light/Darkened) and HUD Color (text).
- **Contrast**: FH5 has "Interface Visuals: High Contrast" (screenshot, text). TLOU2 has High Contrast Display (text). Rolling Stone criticised Dead Space (2023) for lacking a high-contrast mode, which made pickups hard to spot (text).
- **Reduced motion**:
  - Celeste has Photosensitive Mode and Screen Shake toggles (screenshot), and Hades has Screen Shake (screenshot).
  - FH5 has "Moving Backgrounds" on/off (screenshot) and a notification-duration setting (text).
  - TLOU2 has camera shake and motion-blur sliders (text). Spider-Man 2 has a Motion Sensitivity preset (screenshot). Tunic's screen shake is adjustable (text, Can I Play That?).
- **Assist/difficulty as comfort**:
  - Celeste's Assist Mode covers speed, invincibility, stamina and chapter skip. Its copy was revised to be non-judgmental, and the icon that marked assisted saves was removed (text, Vice).
  - Hades puts God Mode among the normal settings, highlighted in gold (screenshot).
  - Tunic has a no-fail mode that can be toggled mid-game (text). FH5 has offline game speed (screenshot).
- **Narration**: FH5 has a screen reader (screenshot), TLOU2 has text-to-speech (text), and Dead Space has menu narration (text, via search summary).
- **Where it lives**: Horizon FW puts Accessibility at the top level of the title menu, FH5 on the title screen, and Ghost of Tsushima in its options tiles. All three are reachable before play.

## 5. HUD decluttering

- **Choosing HUD density at the start**: Horizon FW's first-run "Assistance" step offers Explorer ("Minimal HUD information. Look at the world to find your way") or Guided. Subnautica's new-game modes also change warnings, and Hardcore removes low-oxygen warnings (text).
- **Per-element HUD toggles**: FH5 "HUD and Gameplay" switches map, lap time, speedometer, names over cars and more on or off (screenshot).
- **Map filters**: Horizon FW's map has per-category eye toggles plus "Toggle All Icons". AC Odyssey's map footer has a "Gameplay icons" toggle.
- **Corner-only HUD**:
  - BotW has hearts top-left and minimap bottom-right. Hades puts health bottom-left, currency bottom-right and boons on the left edge.
  - Tunic shows two tiny pill meters plus 3 item slots. Subnautica uses ring gauges in corners and a quick-slot row.
  - Ori puts one cluster bottom-centre. Ghost of Tsushima shows almost nothing and uses guiding wind instead of waypoints.
- **Contextual or diegetic HUD**:
  - Outer Wilds shows suit gauges only while the suit is worn, and damage turns an icon red instead of showing a number (text plus screenshot).
  - Dead Space (2023) puts health on Isaac's spine with no screen HUD (screenshot).
  - Firewatch has a held map and compass and tiny choice tags near the radio. Death Stranding uses a quick-select ring around the character.
  - Subnautica shows centre prompts only near interactables.
- **Transient feedback instead of modals**:
  - BotW stacks pickup toasts on the right. Elden Ring shows "Lost Grace Discovered" as a centred, self-fading banner. No Man's Sky shows a centred discovery card with a date.
  - Destiny 2 pairs a big level-up banner with a small actionable toast ("press X to open...").
- **Pause signal without hiding the world**:
  - RDR2 desaturates the scene behind a red strip. TotK, BotW and Spider-Man 2 blur or dim the live scene behind panels.
  - Elden Ring's menu doesn't pause at all, which is not advisable for a casual game.

## 6. Bright/light UI references in this batch

Ghost of Tsushima, FH5, TotK, Destiny 2, Death Stranding, No Man's Sky, Celeste, Tunic, Subnautica and Firewatch all show that light or bright UI works over live scenes when it follows these rules:
- Pick one saturated accent for focus: red for Ghost, pink for FH5, yellow for TotK, teal for Destiny.
- Put dark text on white or paper panels.
- Blur the scene behind panels.
- Hold body text at legible contrast. Ghost's small grey-on-grey text is the cautionary example.

## Sources that failed

- Game UI Database: HTTP 403 for both curl and WebFetch.
- Fandom wikis (Celeste, Mass Effect): 402/403.
- IGN wikis, PCGamingWiki, Reddit, GameSpot and Xbox Wire: 403 to curl. Xbox Wire did load via WebFetch as text.
- Steam pages for Persona 5 Royal, Mass Effect LE and Dead Space were age-gated. I didn't bypass them.
- EA's Dead Space accessibility blog returned 404.
