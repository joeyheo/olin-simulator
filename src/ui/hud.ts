import OLIN_LOGO from '../assets/olin-logo.svg?raw';
import * as THREE from 'three';
import type {
  CameraMode,
  CampusData,
  HopperData,
  LandmarkData,
  TraditionData,
  SeasonPreset,
  TimePreset,
  Vec2,
  VehicleMode,
} from '../types';
import type { CampusNPC } from '../gameplay/npcsAndProps';
import { CampusMapView, drawCampusBase, drawPin, drawPlayerArrow, type MapPin, type MapSelection, drawVan, farText } from './mapView';
import type { Region } from '../scene/region';

export interface HudCallbacks {
  onStart: () => void;
  onTimeChange: (t: TimePreset) => void;
  onSeasonChange: (s: SeasonPreset) => void;
  onVehicleChange: (v: VehicleMode) => void;
  onCameraChange: (c: CameraMode) => void;
  onTeleport: (x: number, z: number, lookAtX?: number, lookAtZ?: number) => void;
  onToggleSound: () => boolean;
  onToggleSigns: () => boolean;
  onInteractClick: () => void;
  onPause: () => void;
  onOpenSettings: () => void;
  /** The ✕ on the quest tracker: give up the quest in progress. */
  onQuestQuit: () => void;
  /** A tap on the dialogue subtitles: next line. */
  onSubtitleNext: () => void;
}

type DrawerTab = 'map' | 'landmarks' | 'traditions' | 'hoppers' | 'quests';

/** One row of the Quests tab, and one ◆ pin on the maps. */
export interface QuestListItem {
  id: string;
  title: string;
  /** The tradition it plays out, e.g. "SIBB Barbecue" */
  tradition: string;
  blurb: string;
  status: 'open' | 'active' | 'passed';
  /** Shown after a pass, e.g. "Gold · 0:48" */
  result?: string;
  /** The start ring, and a spot a few steps away to arrive at. */
  position: Vec2;
  spawn: Vec2;
}

/** What the quest tracker pill shows while a quest runs. */
export interface QuestTrackerState {
  title: string;
  /** Seconds left on the clock; omit for untimed quests. */
  timer?: number;
  /** e.g. "Words 7/15" */
  count?: string;
}

/** A floor plan that replaces the campus on the corner map while the player is indoors. */
export interface IndoorPlan {
  title: string;
  /** Which floor, for the line under the place name */
  floor?: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Paints the plan; `toMap` turns indoor metres into canvas pixels. */
  draw: (ctx: CanvasRenderingContext2D, toMap: (x: number, z: number) => [number, number], w: number, h: number) => void;
}

/** Inline icons (no icon files in the repo). Decorative: the buttons carry text or aria-labels. */
const ICON = {
  star: '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill="currentColor"/></svg>',
  guide: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 12h7M12 8.5l3.5 3.5-3.5 3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor"/><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2 2.6"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
  map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2.500 6 2.500 6-2.500V18l-6 2.500-6-2.500-6 2.500zM9 3.500V18M15 6v14.500" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.500 6h17M3.500 12h17M3.500 18h17" stroke="currentColor" stroke-width="2.400"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12.5 6.5L18 12l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
  walk: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="13" cy="4.4" r="2.1" fill="currentColor"/><path d="M12.6 8.2l-1.4 6 3.6 2.8 1 4.6M11.2 14.2l-1.4 3.6-3 3.4M12.6 8.4L8.6 10l-1.2 3.4M13 9l2.4 2.6 3 .6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  scooter: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="18.6" r="2.4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18.4" cy="18.6" r="2.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.4 18.6h6.4L17 5h-4" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  baja: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="17" r="3.4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18.4" cy="17" r="3.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.4 16h5.6M4 12.6l5-6.6h5l3 5.4h4M9 6v7" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  jetpack: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5a2.5 2.5 0 015 0V15H5zM14 6.5a2.5 2.5 0 015 0V15h-5zM10 9h4M7.500 17v4.500M16.500 17v4.500" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  web: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M3 3v18M3 3h18M3 11.500q6 1 8.500-8.500M3 18.500q12 .5 15.500-15.500" fill="none" stroke="currentColor" stroke-width="1.800"/></svg>',
  expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10V4h6M20 14v6h-6M4 4l6.5 6.5M20 20l-6.5-6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

/** Every way to get around: toolbar label, speed label and the keys that matter while using it. */
const VEHICLES: { id: VehicleMode; name: string; short: string; key: string; doing: string; keys: [string, string][] }[] = [
  { id: 'walk', name: 'Walk', short: 'Walk', key: '1', doing: 'Walking', keys: [['WASD', 'Move'], ['Shift', 'Run'], ['Space', 'Jump']] },
  { id: 'scooter', name: 'Electric scooter', short: 'Scooter', key: 'B', doing: 'E-scooter', keys: [['WASD', 'Ride'], ['Shift', 'Boost']] },
  { id: 'baja', name: 'Baja buggy', short: 'Baja', key: 'V', doing: 'Baja SAE buggy', keys: [['WASD', 'Drive'], ['Shift', 'Boost']] },
  { id: 'jetpack', name: 'Jet pack', short: 'Jet pack', key: '4', doing: 'Jet pack', keys: [['Space', 'Up'], ['F', 'Down'], ['WASD', 'Fly'], ['Shift', 'Boost']] },
  { id: 'web', name: 'Web swinging', short: 'Web', key: '5', doing: 'Web swinging', keys: [['Hold Space', 'Shoot a web and swing'], ['Release', 'Let go'], ['WASD', 'Steer']] },
];

/** What to tap on a phone instead of each keyboard key that game text mentions. */
const TAP_FOR_KEY: Record<string, string> = {
  E: 'tap the prompt',
  M: 'tap the map button',
  N: 'tap the map button',
  V: 'tap the get-around button, then Baja',
  '4': 'tap the get-around button, then Jet pack',
  '5': 'tap the get-around button, then Web',
  B: 'tap the get-around button, then Scooter',
  C: 'tap Cam under Time, season and camera in the menu',
  P: 'tap Photo mode in the menu',
};

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** True when a key press is going into a text field (a name, a chat line): never a game shortcut. */
export function isTextEntry(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true);
}

/** A panel that takes the Campus Guide's place on screen (the People panel): one of them is open at a time. */
export interface HudOverlay {
  isOpen(): boolean;
  close(): void;
}

/** Another player, for the maps. */
export interface MapPerson {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  /** In a building: drawn on its floor plan (if we are on that floor), not on the campus map. */
  indoors: boolean;
  here: boolean;
  /** e.g. "On a scooter" */
  sub: string;
}

/** North-west corner of the corner map around Olin: the O, Parcel B, Olin Way and the edge of Babson. */
const HOME_MAP = [-240, -195] as const;

export interface ShuttleOnMap {
  stops: { name: string; x: number; z: number; spawn: [number, number] }[];
  vans: () => readonly { x: number; z: number; yaw: number }[];
}

export class CampusHUD {
  private readonly root: HTMLElement;
  private readonly data: CampusData;
  private readonly cb: HudCallbacks;
  /** Phones and tablets: no keyboard, so no key names in any text, and tighter layouts. */
  private readonly touch: boolean;

  private splashEl!: HTMLElement;
  private zoneNameEl!: HTMLElement;
  private zoneMetaEl!: HTMLElement;
  private lmCountEl!: HTMLElement;
  private hopperCountEl!: HTMLElement;
  private tradCountEl!: HTMLElement;
  private questCountEl!: HTMLElement;
  private speedValEl!: HTMLElement;
  private speedModeEl!: HTMLElement;
  private promptEl!: HTMLElement;
  private infoCardEl!: HTMLElement;
  private infoKickerEl!: HTMLElement;
  private infoTitleEl!: HTMLElement;
  private infoBodyEl!: HTMLElement;
  private infoFactEl!: HTMLElement;
  private infoMoreEl!: HTMLButtonElement;
  private toastEl!: HTMLElement;
  private drawerEl!: HTMLElement;
  private drawerPanelEl!: HTMLElement;
  private drawerListEl!: HTMLElement;
  private drawerMapEl!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private minimapTitleEl!: HTMLElement;
  private mapStaticCanvas!: HTMLCanvasElement;
  private soundBtn!: HTMLButtonElement;
  private signsBtn!: HTMLButtonElement;
  private camBtn!: HTMLButtonElement;
  private trackerEl!: HTMLElement;
  private trackerTitleEl!: HTMLElement;
  private trackerTimerEl!: HTMLElement;
  private trackerCountEl!: HTMLElement;
  private objectiveEl!: HTMLElement;
  private questTitleEl!: HTMLElement;
  private questBannerEl!: HTMLElement;
  private subtitleEl!: HTMLElement;

  private mapView!: CampusMapView;
  private drawerTab: DrawerTab;
  private discoveredLandmarks = new Set<string>();
  private collectedHoppers = new Set<string>();
  private discoveredTraditions = new Set<string>();
  private quests: QuestListItem[] = [];
  private questTargets: { x: number; z: number }[] = [];
  private questActive = false;
  private indoorPlan: IndoorPlan | null = null;
  private toastTimer = 0;
  private toastAction: (() => void) | null = null;
  private questTitleTimer = 0;
  private questBannerTimer = 0;
  private vehicleMode: VehicleMode = 'walk';
  /** Seconds of play so far; key hints fade after the first minute unless "always show" is on */
  private playTime = 0;
  /** Key hints stay up until this much play time; changing how you get around brings them back */
  private keyHintsUntil = 60;
  private keyHintsAlways = false;
  private speedPillEl!: HTMLElement;
  private controlsBarEl!: HTMLElement;
  private photoMode = false;
  private lastPlayer = { x: 0, z: 0, yaw: 0 };
  private readonly overlays: HudOverlay[] = [];
  /** Multiplayer: who else is on campus (empty when playing alone). */
  private people: () => MapPerson[] = () => [];

  // Minimap world bounds (focused on core Olin + Parcel B + Olin Way + Babson border)
  private mapMinX: number = HOME_MAP[0];
  private mapMinZ: number = HOME_MAP[1];
  private readonly mapW = 530;
  private readonly mapH = 665;
  /** Shuttle stops and vans for the maps, once there is a shuttle */
  private shuttle: ShuttleOnMap = { stops: [], vans: () => [] };

  constructor(root: HTMLElement, data: CampusData, cb: HudCallbacks, private readonly region: Region | null = null) {
    this.root = root;
    this.data = data;
    this.cb = cb;
    this.touch = document.body.classList.contains('touch');
    // On a phone the guide opens on the big map; on a laptop it opens on the list, as before
    this.drawerTab = this.touch ? 'map' : 'landmarks';
    this.lastPlayer.x = data.ovalCenter[0];
    this.lastPlayer.z = data.ovalCenter[1];

    this.renderMarkup();
    this.prerenderStaticMinimap();
    this.bindUIEvents();
    this.refreshDrawerList();
    this.syncVehicleUI('walk');
  }

  /** True on phones and tablets (no keyboard). */
  get isTouch(): boolean {
    return this.touch;
  }

  /**
   * Game text is written for a keyboard ("Press [M] for the list"). On touch there are no keys,
   * so swap each key mention for the thing to tap instead.
   */
  say(text: string): string {
    if (!this.touch) return text;
    return text
      .replace(/([Pp])ress \[([A-Z])\]/g, (m, p: string, key: string) => {
        const tap = TAP_FOR_KEY[key];
        if (!tap) return m;
        return p === 'P' ? tap[0].toUpperCase() + tap.slice(1) : tap;
      })
      .replace(/ or click directly on the minimap/g, '')
      .replace(/\bclick\b/g, 'tap')
      .replace(/\bClick\b/g, 'Tap');
  }

  private renderMarkup() {
    this.root.innerHTML = `
      <!-- Title screen: the live campus orbit is the hero; minimal UI floats over it -->
      <div class="splash-backdrop" id="splash-screen" role="dialog" aria-labelledby="splash-title">
        <header class="splash-top">
          <span class="olin-logo" role="img" aria-label="Olin College of Engineering">${OLIN_LOGO}</span>
          <span class="splash-tag">Fan-made campus game</span>
        </header>
        <div class="splash-main">
          <svg class="splash-rings" viewBox="0 0 200 200" aria-hidden="true">
            <circle class="r1" cx="84" cy="112" r="70"/><circle class="r2" cx="122" cy="92" r="62"/>
            <circle class="r3" cx="98" cy="70" r="52"/><circle class="r4" cx="128" cy="126" r="46"/></svg>
          <div class="splash-panel">
            <h1 class="splash-title" id="splash-title">Olin Simulator</h1>
            <p class="splash-sub">${this.region ? 'Olin, Babson and Wellesley at 1:1, from open map data. Ride the shuttle, go inside, find' : 'The whole campus at 1:1, built from OpenStreetMap. Find'} the landmarks, play the tradition quests, tour the Shop, and catch every hopper.</p>
        <div class="splash-count" id="splash-count" aria-label="${this.data.landmarks.length} landmarks, ${this.data.traditions.length} traditions, quests and ${this.data.hoppers.length} hoppers to find">
          <span><span class="shape shape-landmark" aria-hidden="true"></span><b>${this.data.landmarks.length}</b> landmarks</span>
          <span><span class="shape shape-tradition" aria-hidden="true"></span><b>${this.data.traditions.length}</b> traditions</span>
          <span id="splash-quests" hidden><span class="shape shape-quest" aria-hidden="true"></span><b id="splash-quest-n">0</b> quests</span>
          <span><span class="shape shape-hopper" aria-hidden="true">${ICON.star}</span><b>${this.data.hoppers.length}</b> hoppers</span>
        </div>

        <div class="splash-actions">
          <button class="splash-play" id="start-btn">
            <span class="splash-play-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h12M12 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
            <span>Explore campus</span>
          </button>
          <div class="splash-secondary">
            <button class="splash-link" id="splash-scene-btn" aria-expanded="false" aria-controls="splash-scene">Set the scene</button>
            <button class="splash-link" id="splash-settings-btn">Settings</button>
          </div>

          <div class="splash-scene" id="splash-scene" hidden>
            <div class="scene-row"><span class="scene-label">Get around</span>
              <div class="scene-seg" role="radiogroup" aria-label="Get around">
                <button role="radio" aria-checked="true" data-scene="vehicle" data-val="walk">Walk</button>
                <button role="radio" aria-checked="false" data-scene="vehicle" data-val="scooter">Scooter</button>
                <button role="radio" aria-checked="false" data-scene="vehicle" data-val="baja">Baja</button>
                <button role="radio" aria-checked="false" data-scene="vehicle" data-val="jetpack">Jet pack</button>
                <button role="radio" aria-checked="false" data-scene="vehicle" data-val="web">Web</button></div></div>
            <div class="scene-row"><span class="scene-label">Time</span>
              <div class="scene-seg" role="radiogroup" aria-label="Time of day">
                <button role="radio" aria-checked="true" data-scene="time" data-val="golden">Golden</button>
                <button role="radio" aria-checked="false" data-scene="time" data-val="day">Day</button>
                <button role="radio" aria-checked="false" data-scene="time" data-val="morning">Dawn</button>
                <button role="radio" aria-checked="false" data-scene="time" data-val="night">2 AM</button></div></div>
            <div class="scene-row"><span class="scene-label">Season</span>
              <div class="scene-seg" role="radiogroup" aria-label="Season">
                <button role="radio" aria-checked="true" data-scene="season" data-val="autumn">Autumn</button>
                <button role="radio" aria-checked="false" data-scene="season" data-val="spring">Spring</button>
                <button role="radio" aria-checked="false" data-scene="season" data-val="winter">Snow</button></div></div>
          </div>

          <div class="splash-keys splash-desktop-keys"><kbd>WASD</kbd> move · <kbd>Drag</kbd> look · <kbd>E</kbd> interact · <kbd>Esc</kbd> pause</div>
          <div class="splash-keys splash-touch-keys">Left thumb to move · drag to look · tap the map to open it</div>
        </div>

          </div>
        </div>

        <footer class="splash-foot"><b>Unofficial and fan-made.</b> Not affiliated with Olin College of Engineering<span class="foot-long">${this.region ? ', Babson College or Wellesley College' : ''}. The Olin name and logo belong to Olin College</span>. <span class="splash-credit">© OpenStreetMap contributors${this.region ? ' · MassGIS · USGS' : ''}</span></footer>
      </div>

      <!-- Screen effects: a quick fade for going indoors, and snow on the lens when a snowball lands on you -->
      <div class="fade-cover" id="fade-cover" aria-hidden="true"></div>
      <div class="snow-splat" id="snow-splat" aria-hidden="true"></div>

      <!-- Toast Notification (a button only when it carries an action, like Undo) -->
      <div class="toast-banner" id="toast-banner" role="status"></div>

      <!-- Exit Photo Mode Button -->
      <button class="photo-exit-pill" id="photo-exit-btn">${this.touch ? 'Photo mode · tap here to bring the HUD back' : 'Photo mode · press P or tap here to bring the HUD back'}</button>

      <!-- Quest layer: tracker pill, objective line, title card, pass/fail banner, dialogue subtitles -->
      <div class="quest-layer" aria-live="polite">
        <div class="quest-tracker hidden" id="quest-tracker">
          <span class="shape shape-quest" aria-hidden="true"></span>
          <span class="qt-title" id="qt-title"></span>
          <span class="qt-timer" id="qt-timer"></span>
          <span class="qt-count" id="qt-count"></span>
          <button class="qt-quit" id="qt-quit" aria-label="Quit this quest">✕</button>
        </div>
        <div class="quest-title-card hidden" id="quest-title-card"><span class="qtc-kicker"></span><b class="qtc-title"></b></div>
        <div class="quest-banner hidden" id="quest-banner"><b class="qb-head"></b><span class="qb-title"></span><span class="qb-sub"></span></div>
      </div>

      <!-- Main HUD Layer -->
      <div class="hud-layer">
        <!-- Top Left: where you are + how far along (one card) -->
        <div class="top-left-hud">
          <div class="zone-card">
            <div class="zone-brand"><span class="olin-logo" role="img" aria-label="Olin College of Engineering">${OLIN_LOGO}</span></div>
            <div class="zone-row">
              <div class="zone-text">
                <div class="zone-title" id="zone-name">The Oval ("The O")</div>
                <div class="zone-meta" id="zone-meta">65 m up · facing N</div>
              </div>
            </div>
            <div class="progress-row">
              <button class="stat-chip" id="open-landmarks-chip" title="Landmarks found: open the Campus Guide [M]">
                <span class="shape shape-landmark" aria-hidden="true"></span>
                <span class="chip-count" id="lm-count">1/${this.data.landmarks.length}</span><span class="chip-label">Landmarks</span>
              </button>
              <button class="stat-chip" id="open-traditions-chip" title="Traditions found">
                <span class="shape shape-tradition" aria-hidden="true"></span>
                <span class="chip-count" id="trad-count">0/${this.data.traditions.length}</span><span class="chip-label">Traditions</span>
              </button>
              <button class="stat-chip" id="open-hoppers-chip" title="Hoppers collected">
                <span class="shape shape-hopper" aria-hidden="true">${ICON.star}</span>
                <span class="chip-count" id="hopper-count">0/${this.data.hoppers.length}</span><span class="chip-label">Hoppers</span>
              </button>
              <button class="stat-chip" id="open-quests-chip" title="Quests passed" hidden>
                <span class="shape shape-quest" aria-hidden="true"></span>
                <span class="chip-count" id="quest-count">0/0</span><span class="chip-label">Quests</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Top Right: one row of everyday tools; world toggles live in the World drop-down -->
        <div class="top-right-hud">
          <div class="toolbar-row">
            <div class="seg-group" id="vehicle-group" role="radiogroup" aria-label="Get around">
              ${VEHICLES.map((v) => `<button class="seg-btn" role="radio" aria-checked="${v.id === 'walk'}" data-vehicle="${v.id}" title="${v.name} [${v.key}]" aria-label="${v.name}">${ICON[v.id]}<span class="veh-label">${v.short}</span></button>`).join('')}
            </div>
            <button class="icon-btn" id="cam-btn" title="Switch camera [C]"><span class="long-label">Cam: </span>3rd</button>
            <button class="icon-btn" id="map-drawer-btn" title="Campus Guide and fast travel [M]" aria-label="${this.touch ? 'Map and campus guide' : 'Campus Guide'}">${this.touch ? ICON.map : ICON.guide}<span class="btn-label"><span class="long-label">Campus </span>Guide</span></button>
            <button class="icon-btn ride-btn" id="ride-btn" aria-label="Get around: Walk" aria-expanded="false" aria-controls="vehicle-group">${ICON.walk}</button>
            <button class="icon-btn more-btn" id="more-btn" title="Time, season, labels, sound and photo" aria-label="World: time, season, labels, sound and photo" aria-expanded="false" aria-controls="env-row">${ICON.sun}<span class="btn-label long-label">World</span><span class="caret" aria-hidden="true"></span></button>
            <button class="icon-btn pause-btn" id="pause-btn" title="Pause [Esc]" aria-label="${this.touch ? 'Menu' : 'Pause (Esc)'}">${this.touch ? ICON.menu : ICON.pause}</button>
          </div>

          <div class="toolbar-row env-row" id="env-row">
            <div class="seg-group" id="time-group" title="Time of day">
              <button class="seg-btn active" data-time="golden">Golden</button>
              <button class="seg-btn" data-time="day">Day</button>
              <button class="seg-btn" data-time="morning">Dawn</button>
              <button class="seg-btn" data-time="night">2 AM</button>
            </div>
            <div class="seg-group" id="season-group" title="New England season">
              <button class="seg-btn active" data-season="autumn">Autumn</button>
              <button class="seg-btn" data-season="spring">Spring</button>
              <button class="seg-btn" data-season="winter">Snow</button>
            </div>
            <button class="icon-btn active" id="signs-btn" title="Building labels" aria-pressed="true">Labels</button>
            <button class="icon-btn" id="sound-btn" title="Ambient sound" aria-pressed="false">Sound: Off</button>
            <button class="icon-btn" id="photo-btn" title="Photo mode [P]">Photo</button>
            <button class="icon-btn env-done" id="env-done">Done</button>
          </div>
        </div>

        <!-- Bottom Left: speed (only while moving or riding) + key hints (fade after the first minute) -->
        <div class="bottom-left-hud">
          <div class="speed-pill" id="speed-pill">
            <span class="speed-val" id="speed-val">0.0</span>
            <span class="speed-unit">mph</span>
            <span class="speed-mode" id="speed-mode">Walking</span>
          </div>
          <div class="controls-bar" id="controls-bar">
          </div>
        </div>

        <!-- Bottom Center: quest objective and dialogue, then the interaction prompt and lore card -->
        <div class="bottom-center-hud">
          <div class="quest-objective hidden" id="quest-objective"></div>
          <button class="subtitle hidden" id="subtitle" aria-label="Next line"><span class="sub-who"></span><span class="sub-text"></span><span class="sub-next" aria-hidden="true"></span></button>
          <button class="interact-prompt hidden" id="interact-prompt"></button>
          <div class="info-card hidden" id="info-card">
            <button class="info-close" id="info-close" aria-label="Close">✕</button>
            <div class="info-kicker" id="info-kicker"></div>
            <div class="info-title" id="info-title"></div>
            <div class="info-body" id="info-body"></div>
            <div class="info-fact" id="info-fact"></div>
            <button class="info-more" id="info-more" aria-expanded="false">Read more</button>
          </div>
        </div>

        <!-- Corner map: on a laptop a click travels; on a phone a tap opens the big map -->
        <div class="minimap-wrap">
          <div class="minimap-header">
            <span class="minimap-title" id="minimap-title">Campus map</span>
            <span class="minimap-hint"><span class="word-click">Click</span><span class="word-tap">Tap</span> to travel</span>
            <button id="minimap-expand-btn" title="Open the Campus Guide list">List</button>
          </div>
          <div class="minimap-stage">
            <canvas id="minimap-canvas" width="214" height="196"></canvas>
            <span class="minimap-open" aria-hidden="true">${ICON.expand}</span>
          </div>
        </div>
      </div>

      <!-- Campus Guide: big map, lists and fast travel. A side panel on a laptop, a bottom sheet on a phone -->
      <div class="drawer-backdrop hidden" id="campus-drawer">
        <div class="drawer-panel" role="dialog" aria-label="Campus guide">
          <div class="drawer-grip" aria-hidden="true"></div>
          <div class="drawer-head">
            <h2>${this.touch ? 'Campus guide' : this.region ? 'Campus explorer' : 'Olin campus explorer'}</h2>
            <button class="drawer-close" id="drawer-close-btn" aria-label="Close the campus guide"><span aria-hidden="true">✕</span><span class="drawer-close-label"> Close</span></button>
          </div>
          <div class="drawer-tabs" role="tablist">
            <button class="drawer-tab" role="tab" data-tab="map">Map</button>
            <button class="drawer-tab" role="tab" data-tab="landmarks">Landmarks<span class="tab-n"> (${this.data.landmarks.length})</span></button>
            <button class="drawer-tab" role="tab" data-tab="traditions">Traditions<span class="tab-n"> (${this.data.traditions.length})</span></button>
            <button class="drawer-tab" role="tab" data-tab="hoppers">Hoppers<span class="tab-n"> (${this.data.hoppers.length})</span></button>
            <button class="drawer-tab" role="tab" data-tab="quests" hidden>Quests<span class="tab-n" id="quest-tab-n"></span></button>
          </div>
          <div class="drawer-map" id="drawer-map" hidden></div>
          <div class="drawer-list" id="drawer-list"></div>
        </div>
      </div>
    `;

    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector<T>(sel)!;
    this.splashEl = q('#splash-screen');
    this.zoneNameEl = q('#zone-name');
    this.zoneMetaEl = q('#zone-meta');
    this.lmCountEl = q('#lm-count');
    this.hopperCountEl = q('#hopper-count');
    this.tradCountEl = q('#trad-count');
    this.questCountEl = q('#quest-count');
    this.speedValEl = q('#speed-val');
    this.speedModeEl = q('#speed-mode');
    this.speedPillEl = q('#speed-pill');
    this.controlsBarEl = q('#controls-bar');
    this.promptEl = q('#interact-prompt');
    this.infoCardEl = q('#info-card');
    this.infoKickerEl = q('#info-kicker');
    this.infoTitleEl = q('#info-title');
    this.infoBodyEl = q('#info-body');
    this.infoFactEl = q('#info-fact');
    this.infoMoreEl = q<HTMLButtonElement>('#info-more');
    this.toastEl = q('#toast-banner');
    this.drawerEl = q('#campus-drawer');
    this.drawerPanelEl = q('.drawer-panel');
    this.drawerListEl = q('#drawer-list');
    this.drawerMapEl = q('#drawer-map');
    this.minimapCanvas = q<HTMLCanvasElement>('#minimap-canvas');
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.minimapTitleEl = q('#minimap-title');
    this.soundBtn = q<HTMLButtonElement>('#sound-btn');
    this.signsBtn = q<HTMLButtonElement>('#signs-btn');
    this.camBtn = q<HTMLButtonElement>('#cam-btn');
    this.trackerEl = q('#quest-tracker');
    this.trackerTitleEl = q('#qt-title');
    this.trackerTimerEl = q('#qt-timer');
    this.trackerCountEl = q('#qt-count');
    this.objectiveEl = q('#quest-objective');
    this.questTitleEl = q('#quest-title-card');
    this.questBannerEl = q('#quest-banner');
    this.subtitleEl = q('#subtitle');

    this.mapView = new CampusMapView(
      this.drawerMapEl,
      this.data,
      {
        pins: () => this.mapPins(),
        player: () => this.lastPlayer,
        onGo: (sel) => this.travelTo(sel),
        vans: () => this.shuttle.vans(),
      },
      this.touch,
      this.region
    );
  }

  private bindUIEvents() {
    this.root.classList.add('splash-open');
    const startExplore = () => {
      this.splashEl.classList.add('hidden');
      this.root.classList.remove('splash-open');
      this.cb.onStart();
    };
    this.root.querySelector('#start-btn')!.addEventListener('click', startExplore);

    // Title screen: "Set the scene" picks how you get around, the time and the season; the orbit behind updates live
    const sceneBtn = this.root.querySelector<HTMLElement>('#splash-scene-btn')!;
    const scenePanel = this.root.querySelector<HTMLElement>('#splash-scene')!;
    sceneBtn.addEventListener('click', () => {
      scenePanel.hidden = !scenePanel.hidden;
      sceneBtn.setAttribute('aria-expanded', String(!scenePanel.hidden));
    });
    this.root.querySelector('#splash-settings-btn')!.addEventListener('click', () => this.cb.onOpenSettings());
    scenePanel.querySelectorAll<HTMLElement>('[data-scene]').forEach((b) => {
      b.addEventListener('click', () => {
        const kind = b.dataset.scene!;
        const val = b.dataset.val!;
        b.parentElement!.querySelectorAll('[role=radio]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        if (kind === 'vehicle') {
          this.cb.onVehicleChange(val as VehicleMode);
        } else if (kind === 'time') {
          this.setActiveSegment('#time-group', 'time', val);
          this.cb.onTimeChange(val as TimePreset);
        } else {
          this.setActiveSegment('#season-group', 'season', val);
          this.cb.onSeasonChange(val as SeasonPreset);
        }
      });
    });

    // Allow Enter/Space on splash to start immediately
    window.addEventListener('keydown', (e) => {
      // Typing a name or a chat line: M, N and P are letters there, not shortcuts
      if (isTextEntry(e.target)) return;
      // Enter/Space start from anywhere on the title screen, except on its other buttons
      const onOtherButton = (document.activeElement as HTMLElement | null)?.closest?.('.splash-backdrop button:not(#start-btn)');
      if (!this.splashEl.classList.contains('hidden') && !onOtherButton && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        startExplore();
        return;
      }
      if (e.code === 'KeyM') {
        this.toggleDrawer();
      } else if (e.code === 'KeyN') {
        this.toggleDrawer('map');
      } else if (e.code === 'KeyP') {
        this.togglePhotoMode();
      } else if (e.code === 'Escape') {
        this.hideInfoCard();
        this.closeDrawer();
        for (const o of this.overlays) o.close();
        if (this.photoMode) this.togglePhotoMode();
      } else if (e.code === 'Enter' && !this.subtitleEl.classList.contains('hidden')) {
        this.cb.onSubtitleNext();
      }
    });

    // Segmented button groups
    this.root.querySelectorAll('#time-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = (btn as HTMLElement).dataset.time as TimePreset;
        this.setActiveSegment('#time-group', 'time', val);
        this.cb.onTimeChange(val);
      });
    });

    this.root.querySelectorAll('#season-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = (btn as HTMLElement).dataset.season as SeasonPreset;
        this.setActiveSegment('#season-group', 'season', val);
        this.cb.onSeasonChange(val);
      });
    });

    this.root.querySelectorAll('#vehicle-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = (btn as HTMLElement).dataset.vehicle as VehicleMode;
        this.cb.onVehicleChange(val);
        this.setRideOpen(false);
      });
    });

    this.camBtn.addEventListener('click', () => {
      const curr = this.camBtn.dataset.cam || 'third';
      const next: CameraMode = curr === 'third' ? 'first' : curr === 'first' ? 'drone' : 'third';
      this.cb.onCameraChange(next);
    });

    this.soundBtn.addEventListener('click', () => {
      this.syncSoundUI(this.cb.onToggleSound());
    });

    this.signsBtn.addEventListener('click', () => {
      const vis = this.cb.onToggleSigns();
      this.signsBtn.classList.toggle('active', vis);
      this.signsBtn.setAttribute('aria-pressed', String(vis));
    });

    this.root.querySelector('#photo-btn')!.addEventListener('click', () => this.togglePhotoMode());
    this.root.querySelector('#pause-btn')!.addEventListener('click', () => this.cb.onPause());
    const moreBtn = this.root.querySelector<HTMLElement>('#more-btn')!;
    moreBtn.addEventListener('click', () => this.setWorldOpen(!this.root.classList.contains('show-more')));
    if (this.touch) {
      // Phones: the camera button joins time and season, and the ways to get around fold into one button
      this.root.querySelector('#env-row')!.insertBefore(this.camBtn, this.signsBtn);
      this.root.querySelector('#env-done')!.addEventListener('click', () => this.setWorldOpen(false));
      this.root.querySelector('#ride-btn')!.addEventListener('click', () => this.setRideOpen(!this.root.classList.contains('show-ride')));
      // Touching the campus or the stick puts either of them away
      window.addEventListener('pointerdown', (e) => {
        if ((e.target as HTMLElement).closest?.('.top-right-hud')) return;
        this.setWorldOpen(false);
        this.setRideOpen(false);
      });
    }
    this.root.querySelector('#photo-exit-btn')!.addEventListener('click', () => this.togglePhotoMode());
    this.root.querySelector('#info-close')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hideInfoCard();
    });
    // Phones: the card opens as a short banner; a tap anywhere on it unfolds the rest
    this.infoCardEl.addEventListener('click', () => {
      if (!this.touch) return;
      this.setCardCollapsed(!this.infoCardEl.classList.contains('collapsed'));
    });
    this.promptEl.addEventListener('click', () => this.cb.onInteractClick());
    this.subtitleEl.addEventListener('click', () => this.cb.onSubtitleNext());
    this.root.querySelector('#qt-quit')!.addEventListener('click', () => this.cb.onQuestQuit());
    this.toastEl.addEventListener('click', () => {
      const act = this.toastAction;
      if (!act) return;
      this.hideToast();
      act();
    });

    // Drawer triggers
    this.root.querySelector('#map-drawer-btn')!.addEventListener('click', () => {
      // On a phone, indoors, this is the floor plan
      if (this.touch && this.indoorPlan) this.root.classList.toggle('show-plan');
      else this.toggleDrawer(this.touch ? 'map' : undefined);
    });
    this.root.querySelector('#minimap-expand-btn')!.addEventListener('click', () => this.toggleDrawer('landmarks'));
    this.root.querySelector('#open-landmarks-chip')!.addEventListener('click', () => this.toggleDrawer('landmarks'));
    this.root.querySelector('#open-hoppers-chip')!.addEventListener('click', () => this.toggleDrawer('hoppers'));
    this.root.querySelector('#open-traditions-chip')!.addEventListener('click', () => this.toggleDrawer('traditions'));
    this.root.querySelector('#open-quests-chip')!.addEventListener('click', () => this.toggleDrawer('quests'));
    this.root.querySelector('#drawer-close-btn')!.addEventListener('click', () => this.closeDrawer());
    this.drawerEl.addEventListener('click', (e) => {
      if (e.target === this.drawerEl) this.closeDrawer();
    });

    this.root.querySelectorAll('.drawer-tab').forEach((btn) => {
      btn.addEventListener('click', () => this.showTab(((btn as HTMLElement).dataset.tab as DrawerTab) || 'landmarks'));
    });

    // Phones: drag the sheet's header down to put it away
    if (this.touch) {
      bindSheetDrag(this.drawerPanelEl, [this.root.querySelector<HTMLElement>('.drawer-grip')!, this.root.querySelector<HTMLElement>('.drawer-head')!], () => this.closeDrawer());
    }

    this.minimapCanvas.addEventListener('click', (e) => {
      if (this.indoorPlan) return; // indoors the corner map is a floor plan, not a way to travel
      if (this.touch) {
        // A thumb can't aim at a 130 px map: open the big one and choose there
        this.toggleDrawer('map');
        return;
      }
      if (this.blockTravel()) return;
      const rect = this.minimapCanvas.getBoundingClientRect();
      const fx = (e.clientX - rect.left) / rect.width;
      const fz = (e.clientY - rect.top) / rect.height;
      const wx = this.mapMinX + fx * this.mapW;
      const wz = this.mapMinZ + fz * this.mapH;
      this.cb.onTeleport(wx, wz);
      this.showToast('Teleported across campus!');
    });
  }

  /** Time, season, camera and labels: a drop-down from World on a laptop, opened from the menu on a phone. */
  setWorldOpen(open: boolean) {
    this.root.classList.toggle('show-more', open);
    const btn = this.root.querySelector<HTMLElement>('#more-btn')!;
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('active', open);
    if (open) this.setRideOpen(false);
  }

  private setRideOpen(open: boolean) {
    this.root.classList.toggle('show-ride', open);
    const btn = this.root.querySelector<HTMLElement>('#ride-btn')!;
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('active', open);
  }

  private setActiveSegment(selector: string, dataKey: string, val: string) {
    this.root.querySelectorAll(`${selector} .seg-btn`).forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset[dataKey] === val);
    });
  }

  /** The speed pill says so while the shuttle does the moving. */
  setRiding(on: boolean) {
    const text = on ? 'Riding' : VEHICLES.find((v) => v.id === this.vehicleMode)!.doing;
    if (this.speedModeEl.textContent !== text) this.speedModeEl.textContent = text;
  }

  syncVehicleUI(mode: VehicleMode) {
    this.vehicleMode = mode;
    this.setActiveSegment('#vehicle-group', 'vehicle', mode);
    this.root.querySelectorAll('#vehicle-group .seg-btn').forEach((b) => b.setAttribute('aria-checked', String((b as HTMLElement).dataset.vehicle === mode)));
    this.root.querySelectorAll<HTMLElement>('[data-scene="vehicle"]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.val === mode)));
    const v = VEHICLES.find((x) => x.id === mode)!;
    this.speedModeEl.textContent = v.doing;
    const ride = this.root.querySelector<HTMLElement>('#ride-btn')!;
    ride.innerHTML = ICON[mode];
    ride.setAttribute('aria-label', `Get around: ${v.name}`);
    // Each way of getting around has its own keys: show them again for a while after a change
    this.controlsBarEl.innerHTML = [...v.keys, ['Drag', 'Look'], ['E', 'Interact'], ['1–5', 'Get around'], ['M', 'Guide'], ['Esc', 'Pause']]
      .map(([k, what]) => `<span><kbd>${k}</kbd> ${what}</span>`)
      .join('');
    this.keyHintsUntil = this.playTime + (mode === 'walk' ? 60 : 25);
  }

  /** Keep the World drop-down in step when a quest changes the time or season. */
  syncTimeUI(t: TimePreset) {
    this.setActiveSegment('#time-group', 'time', t);
  }

  syncSeasonUI(s: SeasonPreset) {
    this.setActiveSegment('#season-group', 'season', s);
  }

  syncCameraUI(mode: CameraMode) {
    this.camBtn.dataset.cam = mode;
    // "Cam:" is a long-label so it drops on phones held upright, where the toolbar row is tight
    const label = mode === 'drone' ? 'Drone' : mode === 'first' ? '1st' : '3rd';
    this.camBtn.innerHTML = `<span class="long-label">Cam: </span>${label}`;
    this.camBtn.setAttribute('aria-label', `Camera: ${label}`);
  }

  togglePhotoMode() {
    this.photoMode = !this.photoMode;
    this.root.classList.toggle('hud-hidden', this.photoMode);
  }

  isPhotoMode(): boolean {
    return this.photoMode;
  }

  /** Register a panel that shares the Campus Guide's place: opening either closes the other, and Esc closes both. */
  addOverlay(overlay: HudOverlay) {
    this.overlays.push(overlay);
  }

  /** Close the Campus Guide (a sibling panel is about to open). */
  closeGuide() {
    this.closeDrawer();
  }

  /** Multiplayer: where the other players are, for both maps. Pass null when playing alone. */
  setPeople(source: (() => MapPerson[]) | null) {
    this.people = source ?? (() => []);
    this.mapView.refresh();
  }

  /** Fast travel to a spot or a pin from outside the guide (the People list). False when a quest blocked it. */
  travel(sel: MapSelection): boolean {
    return this.travelTo(sel);
  }

  /** Where the player was on the last frame (for "42 m away" in lists). */
  playerSpot(): { x: number; z: number } {
    return this.lastPlayer;
  }

  /** Open the Campus Guide's big map centred on a pin (the People list's "show on the map"). */
  showOnMap(pin: MapPin) {
    for (const o of this.overlays) o.close();
    this.drawerEl.classList.remove('hidden');
    this.root.classList.add('drawer-open');
    this.showTab('map', pin);
  }

  /** Open the guide on a tab, or with no tab, open it where it was last (or close it). */
  toggleDrawer(tab?: DrawerTab) {
    const closed = this.drawerEl.classList.contains('hidden');
    if (!tab && !closed) {
      this.closeDrawer();
      return;
    }
    for (const o of this.overlays) o.close();
    this.drawerEl.classList.remove('hidden');
    this.root.classList.add('drawer-open');
    this.showTab(tab ?? this.drawerTab);
  }

  private closeDrawer() {
    this.drawerEl.classList.add('hidden');
    this.root.classList.remove('drawer-open');
  }

  private showTab(tab: DrawerTab, focus?: MapPin) {
    this.drawerTab = tab;
    this.root.querySelectorAll('.drawer-tab').forEach((b) => {
      const on = (b as HTMLElement).dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    const isMap = tab === 'map';
    this.drawerMapEl.hidden = !isMap;
    this.drawerListEl.hidden = isMap;
    this.drawerPanelEl.classList.toggle('on-map', isMap);
    if (isMap) this.mapView.show(focus);
    else this.refreshDrawerList();
  }

  /** True while the info card, Campus Guide, a sibling panel or photo mode is open (Esc closes those first). */
  hasOpenOverlay(): boolean {
    return (
      !this.splashEl.classList.contains('hidden') ||
      !this.drawerEl.classList.contains('hidden') ||
      !this.infoCardEl.classList.contains('hidden') ||
      this.overlays.some((o) => o.isOpen()) ||
      this.photoMode
    );
  }

  /** True while the Campus Guide (or a panel in its place) covers the scene (the quest clock waits for it). */
  isGuideOpen(): boolean {
    return !this.drawerEl.classList.contains('hidden') || this.overlays.some((o) => o.isOpen());
  }

  getProgress() {
    return {
      landmarks: [this.discoveredLandmarks.size, this.data.landmarks.length] as [number, number],
      traditions: [this.discoveredTraditions.size, this.data.traditions.length] as [number, number],
      hoppers: [this.collectedHoppers.size, this.data.hoppers.length] as [number, number],
      quests: [this.quests.filter((x) => x.status === 'passed').length, this.quests.length] as [number, number],
    };
  }

  getZoneLabel(): string {
    return this.zoneNameEl.textContent || 'campus';
  }

  /** Forget every collected hopper (the scene puts them back separately). */
  resetHoppers() {
    this.collectedHoppers.clear();
    this.hopperCountEl.textContent = `0/${this.data.hoppers.length}`;
    this.refreshDrawerList();
  }

  /** Back to the title card; progress stays in memory until the page reloads. */
  showSplash() {
    this.hideInfoCard();
    this.closeDrawer();
    if (this.photoMode) this.togglePhotoMode();
    this.setInteractPrompt(null);
    this.splashEl.classList.remove('hidden');
    this.root.classList.add('splash-open');
    (this.root.querySelector('#start-btn') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }

  /** Settings → Gameplay → Always show key hints */
  setKeyHintsAlways(on: boolean) {
    this.keyHintsAlways = on;
  }

  syncSoundUI(on: boolean) {
    this.soundBtn.textContent = on ? 'Sound: On' : 'Sound: Off';
    this.soundBtn.classList.toggle('active', on);
    this.soundBtn.setAttribute('aria-pressed', String(on));
  }

  hasDiscoveredLandmark(id: string): boolean {
    return this.discoveredLandmarks.has(id);
  }

  markLandmarkDiscovered(lm: LandmarkData, silent = false) {
    if (this.discoveredLandmarks.has(lm.id)) return;
    this.discoveredLandmarks.add(lm.id);
    this.lmCountEl.textContent = `${this.discoveredLandmarks.size}/${this.data.landmarks.length}`;
    if (!silent) {
      this.showToast(`Discovered: ${lm.name}`);
    }
    this.refreshDrawerList();
  }

  hasDiscoveredTradition(id: string): boolean {
    return this.discoveredTraditions.has(id);
  }

  /** `quiet`: no toast (a quest that just taught the tradition has its own banner). */
  markTraditionDiscovered(t: TraditionData, quiet = false) {
    if (this.discoveredTraditions.has(t.id)) return;
    this.discoveredTraditions.add(t.id);
    this.tradCountEl.textContent = `${this.discoveredTraditions.size}/${this.data.traditions.length}`;
    if (!quiet) this.showToast(`Olin Tradition: ${t.name} — press [E] to learn more`);
    this.refreshDrawerList();
  }

  showTraditionCard(t: TraditionData) {
    this.showCard(`${t.when} • ${t.where} • OLIN TRADITION`, t.name, t.description, `Did you know? ${t.funFact}`);
  }

  markHopperCollected(h: HopperData) {
    if (this.collectedHoppers.has(h.id)) return;
    this.collectedHoppers.add(h.id);
    this.hopperCountEl.textContent = `${this.collectedHoppers.size}/${this.data.hoppers.length}`;
    this.showToast(`Collected Hopper (${this.collectedHoppers.size}/${this.data.hoppers.length}): ${h.name}!`);
    this.refreshDrawerList();
  }

  /** Runs the toast and quest-banner timers; also called while paused so menu toasts still fade. */
  tickToast(dt: number) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.hideToast();
    }
    if (this.questTitleTimer > 0) {
      this.questTitleTimer -= dt;
      if (this.questTitleTimer <= 0) this.questTitleEl.classList.add('hidden');
    }
    if (this.questBannerTimer > 0) {
      this.questBannerTimer -= dt;
      if (this.questBannerTimer <= 0) this.questBannerEl.classList.add('hidden');
    }
  }

  hideToast() {
    this.toastTimer = 0;
    this.toastAction = null;
    this.toastEl.classList.remove('show', 'has-action');
  }

  /**
   * A short message in open sky. With `action`, the toast itself becomes the button (tap or click it),
   * so nothing has to say "press Z" on a device with no Z.
   */
  showToast(msg: string, action?: { label: string; run: () => void }) {
    this.toastEl.textContent = this.say(msg);
    this.toastAction = action ? action.run : null;
    this.toastEl.classList.toggle('has-action', !!action);
    if (action) {
      const b = document.createElement('b');
      b.className = 'toast-act';
      b.textContent = action.label;
      this.toastEl.append(' ', b);
    }
    this.toastEl.classList.add('show');
    this.toastTimer = action ? 6 : 3.6;
  }

  showLandmarkCard(lm: LandmarkData) {
    if (lm.campus) this.showCard(lm.category, lm.name, lm.description, lm.funFact);
    else this.showCard(`${lm.category} • OLIN LANDMARK`, lm.name, lm.description, `Olin Lore: ${lm.funFact}`);
  }

  showNPCDialogue(npc: CampusNPC) {
    this.showCard(
      `${npc.role} • CAMPUS CHAT`,
      npc.name,
      `"${npc.quote}"`,
      npc.isPhoenix
        ? 'The Phoenix was chosen by the Partners and Virtual Partners in 2002. It is unofficially called "Frank" and stands for Olin\'s willingness to reinvent itself.'
        : this.touch
          ? 'Tip: Tap the map to open it, pick a place, then tap Go here to fast-travel.'
          : 'Tip: Press [M] to fast-travel anywhere on campus or click directly on the minimap!'
    );
  }

  /** The lore card. On phones it opens as a two-line banner so the campus stays in view; a tap unfolds it. */
  showCard(kicker: string, title: string, body: string, fact: string) {
    this.infoKickerEl.textContent = this.say(kicker);
    this.infoTitleEl.textContent = title;
    this.infoBodyEl.textContent = this.say(body);
    this.infoFactEl.textContent = this.say(fact);
    this.infoFactEl.hidden = !fact;
    this.infoCardEl.classList.remove('hidden');
    this.infoCardEl.scrollTop = 0;
    this.root.classList.add('card-open');
    this.setCardCollapsed(this.touch);
  }

  private setCardCollapsed(collapsed: boolean) {
    this.infoCardEl.classList.toggle('collapsed', collapsed);
    this.root.classList.toggle('card-expanded', !collapsed && this.touch);
    this.infoMoreEl.textContent = collapsed ? 'Read more' : 'Show less';
    this.infoMoreEl.setAttribute('aria-expanded', String(!collapsed));
  }

  hideInfoCard() {
    this.infoCardEl.classList.add('hidden');
    this.root.classList.remove('card-open', 'card-expanded');
  }

  setInteractPrompt(label: string | null) {
    if (!label) {
      this.promptEl.classList.add('hidden');
    } else {
      if (this.promptEl.dataset.label === label && !this.promptEl.classList.contains('hidden')) return;
      this.promptEl.dataset.label = label;
      this.promptEl.innerHTML =
        '<span class="prompt-key" aria-hidden="true"><kbd>E</kbd><svg viewBox="0 0 24 24"><path d="M6 12h10M12 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg></span><span class="prompt-label"></span>';
      this.promptEl.querySelector('.prompt-label')!.textContent = label;
      this.promptEl.setAttribute('aria-label', this.touch ? label : `${label} (E)`);
      this.promptEl.classList.remove('hidden');
    }
  }

  // ---------------------------------------------------------------- quests

  /** The quest list (start rings on the maps, rows in the guide, the count chip). */
  setQuests(items: QuestListItem[]) {
    this.quests = items;
    const passed = items.filter((x) => x.status === 'passed').length;
    this.questCountEl.textContent = `${passed}/${items.length}`;
    const has = items.length > 0;
    this.root.querySelector<HTMLElement>('#open-quests-chip')!.hidden = !has;
    this.root.querySelector<HTMLElement>('.drawer-tab[data-tab="quests"]')!.hidden = !has;
    this.root.querySelector<HTMLElement>('#quest-tab-n')!.textContent = ` (${items.length})`;
    this.root.querySelector<HTMLElement>('#splash-quests')!.hidden = !has;
    this.root.querySelector<HTMLElement>('#splash-quest-n')!.textContent = String(items.length);
    if (this.drawerTab === 'quests') this.refreshDrawerList();
    this.mapView.refresh();
  }

  /** Where the quest in progress wants the player right now (yellow bullseyes on both maps). */
  setQuestTargets(points: { x: number; z: number }[]) {
    this.questTargets = points;
    this.mapView.refresh();
  }

  /** The pill under the top bar: quest name, clock, count. `null` when no quest is running. */
  setQuestTracker(t: QuestTrackerState | null) {
    this.questActive = !!t;
    this.trackerEl.classList.toggle('hidden', !t);
    this.root.classList.toggle('quest-on', !!t);
    if (!t) return;
    this.trackerTitleEl.textContent = t.title;
    if (t.timer === undefined) {
      this.trackerTimerEl.textContent = '';
    } else {
      const s = Math.max(0, Math.ceil(t.timer));
      this.trackerTimerEl.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    this.trackerTimerEl.classList.toggle('urgent', t.timer !== undefined && t.timer <= 10);
    this.trackerCountEl.textContent = t.count ?? '';
  }

  /** The objective line. `[[double brackets]]` mark the words to highlight, GTA style. */
  setObjective(text: string | null) {
    this.objectiveEl.classList.toggle('hidden', !text);
    if (!text) return;
    if (this.objectiveEl.dataset.raw === text) return;
    this.objectiveEl.dataset.raw = text;
    this.objectiveEl.innerHTML = escapeHtml(this.say(text)).replace(/\[\[(.+?)\]\]/g, '<b>$1</b>');
  }

  /** The quest's name, bottom right, as it starts. */
  showQuestTitle(title: string, kicker: string) {
    this.questTitleEl.querySelector('.qtc-kicker')!.textContent = kicker;
    this.questTitleEl.querySelector('.qtc-title')!.textContent = title;
    this.questTitleEl.classList.remove('hidden');
    // Restart the slide-in
    void this.questTitleEl.offsetWidth;
    this.questTitleTimer = 4.5;
  }

  /** QUEST PASSED / QUEST FAILED across the middle of the screen. */
  showQuestBanner(passed: boolean, title: string, sub: string) {
    this.questBannerEl.classList.toggle('failed', !passed);
    this.questBannerEl.querySelector('.qb-head')!.textContent = passed ? 'Quest passed!' : 'Quest failed';
    this.questBannerEl.querySelector('.qb-title')!.textContent = title;
    this.questBannerEl.querySelector('.qb-sub')!.textContent = this.say(sub);
    this.questBannerEl.classList.remove('hidden');
    // One big piece of text at a time
    this.questTitleEl.classList.add('hidden');
    this.questTitleTimer = 0;
    void this.questBannerEl.offsetWidth;
    this.questBannerTimer = passed ? 6 : 4.5;
  }

  /** One line of dialogue in yellow subtitles. A tap (or E / Enter) asks for the next line. */
  showSubtitle(who: string, text: string) {
    this.subtitleEl.querySelector('.sub-who')!.textContent = who;
    this.subtitleEl.querySelector('.sub-text')!.textContent = this.say(text);
    this.subtitleEl.querySelector('.sub-next')!.textContent = this.touch ? 'Tap to continue' : 'E to continue';
    this.subtitleEl.classList.remove('hidden');
    this.root.classList.add('talking');
  }

  hideSubtitle() {
    this.subtitleEl.classList.add('hidden');
    this.root.classList.remove('talking');
  }

  isTalking(): boolean {
    return !this.subtitleEl.classList.contains('hidden');
  }

  /** Snow on the lens: a snowball just landed on the player. */
  splat() {
    const el = this.root.querySelector<HTMLElement>('#snow-splat')!;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /** Dip to black, run `midway` while the screen is covered (a change of place), then come back. */
  fade(midway: () => void) {
    const el = this.root.querySelector<HTMLElement>('#fade-cover')!;
    el.classList.add('on');
    window.setTimeout(() => {
      midway();
      // Two frames so the new place is drawn before the cover lifts
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('on')));
    }, 230);
  }

  /** Indoors, the corner map becomes a floor plan; pass `null` back outside. */
  setIndoorMap(plan: IndoorPlan | null) {
    this.indoorPlan = plan;
    this.minimapTitleEl.textContent = plan ? plan.title : 'Campus map';
    this.root.classList.toggle('indoors', !!plan);
    if (!plan) this.root.classList.remove('show-plan');
  }

  /** Fast travel would skip the whole point of a quest, so it waits until the quest ends. */
  private blockTravel(): boolean {
    if (!this.questActive && !this.isTalking()) return false;
    this.showToast('Fast travel is off during a quest. Finish it, or quit with the ✕ on the quest bar.');
    return true;
  }

  // ---------------------------------------------------------------- maps and lists

  /** Everything you can pick on the big map. */
  private mapPins(): MapPin[] {
    const pins: MapPin[] = [];
    for (const lm of this.data.landmarks) {
      pins.push({
        id: `lm:${lm.id}`,
        kind: 'landmark',
        x: lm.position[0],
        z: lm.position[1],
        spawn: lm.spawn,
        label: lm.shortName,
        sub: lm.category,
        done: this.discoveredLandmarks.has(lm.id),
      });
    }
    for (const t of this.data.traditions) {
      pins.push({
        id: `tr:${t.id}`,
        kind: 'tradition',
        x: t.position[0],
        z: t.position[1],
        spawn: t.spawn,
        label: t.name,
        sub: `Tradition · ${t.when}`,
        done: this.discoveredTraditions.has(t.id),
      });
    }
    for (const h of this.data.hoppers) {
      if (this.collectedHoppers.has(h.id)) continue;
      pins.push({ id: `hp:${h.id}`, kind: 'hopper', x: h.position[0], z: h.position[1], spawn: [h.position[0] - 5, h.position[1] + 5], label: h.name, sub: 'Design Nature hopper' });
    }
    for (const q of this.quests) {
      pins.push({ id: `qs:${q.id}`, kind: 'quest', x: q.position[0], z: q.position[1], spawn: q.spawn, label: q.title, sub: `Quest · ${q.tradition}`, done: q.status === 'passed' });
    }
    this.questTargets.forEach((p, i) => pins.push({ id: `tg:${i}`, kind: 'target', x: p.x, z: p.z, label: 'Quest objective', sub: 'Where the quest wants you' }));
    this.shuttle.stops.forEach((s, i) => pins.push({ id: `st:${i}`, kind: 'stop', x: s.x, z: s.z, spawn: s.spawn, label: s.name, sub: 'BOW Shuttle stop' }));
    for (const p of this.people()) {
      if (!p.indoors) pins.push(personPin(p));
    }
    return pins;
  }

  /** "Go here" on the big map, or a Go button in a list. */
  private travelTo(sel: MapSelection): boolean {
    if (this.blockTravel()) return false;
    const pin = sel.pin;
    const [sx, sz] = pin?.spawn ?? [sel.x, sel.z];
    if (pin) this.cb.onTeleport(sx, sz, pin.x, pin.z);
    else this.cb.onTeleport(sx, sz);
    this.closeDrawer();
    this.mapView.clearSelection();
    if (!pin) {
      this.showToast('Travelled to your pin');
      return true;
    }
    const [kind, id] = [pin.id.slice(0, 2), pin.id.slice(3)];
    if (kind === 'lm') {
      const lm = this.data.landmarks.find((l) => l.id === id);
      if (lm) this.showLandmarkCard(lm);
    } else if (kind === 'tr') {
      const t = this.data.traditions.find((x) => x.id === id);
      if (t) this.showTraditionCard(t);
    } else if (kind === 'qs') {
      this.showToast(`${pin.label}: walk into the pink ring to start`);
    } else if (kind === 'pl' || kind === 'st') {
      this.showToast(`Travelled to ${pin.label}`);
    }
    return true;
  }

  private refreshDrawerList() {
    if (this.drawerTab === 'map') return;
    this.drawerListEl.innerHTML = '';
    const p = this.lastPlayer;
    const dist = (x: number, z: number) => farText(Math.hypot(p.x - x, p.z - z));

    // Each row: tap the text to see the place on the map first, or Go to travel straight there
    const row = (pin: MapPin, name: string, sub: string, found: boolean, goLabel: string) => {
      const item = document.createElement('div');
      item.className = `lm-item ${found ? 'found' : ''}`;
      item.innerHTML = `
        <button class="lm-main" title="Show on the map">
          <span class="shape shape-${pin.kind}${found ? ' done' : ''}" aria-hidden="true">${pin.kind === 'hopper' ? ICON.star : ''}</span>
          <span class="lm-text"><span class="lm-name"></span><span class="lm-sub"></span></span>
        </button>
        <button class="tp-btn"></button>`;
      item.querySelector('.lm-name')!.textContent = name;
      item.querySelector('.lm-sub')!.textContent = sub;
      const go = item.querySelector<HTMLElement>('.tp-btn')!;
      go.textContent = goLabel;
      go.setAttribute('aria-label', `${goLabel.replace(' →', '')} to ${pin.label}`);
      item.querySelector('.lm-main')!.addEventListener('click', () => this.showTab('map', pin));
      go.addEventListener('click', () => this.travelTo({ x: pin.x, z: pin.z, label: pin.label, sub: pin.sub, pin }));
      this.drawerListEl.appendChild(item);
    };

    const pins = this.mapPins();
    const pinFor = (id: string): MapPin | undefined => pins.find((x) => x.id === id);

    if (this.drawerTab === 'landmarks') {
      const heading = (label: string) => {
        const h = document.createElement('h3');
        h.className = 'drawer-group';
        h.textContent = label;
        this.drawerListEl.appendChild(h);
      };
      if (this.shuttle.stops.length) {
        heading('BOW Shuttle stops');
        this.shuttle.stops.forEach((s, i) => row(pinFor(`st:${i}`)!, s.name, `Free shuttle between the three colleges • ${dist(s.x, s.z)}`, false, 'Go →'));
      }
      let campus: string | null = null;
      for (const lm of this.data.landmarks) {
        const at = lm.campus === 'babson' ? 'Babson College' : lm.campus === 'wellesley' ? 'Wellesley College' : 'Olin College';
        if (this.region && at !== campus) heading(at);
        campus = at;
        const found = this.discoveredLandmarks.has(lm.id);
        row(pinFor(`lm:${lm.id}`)!, `${found ? '✓ ' : ''}${lm.name}`, `${lm.category} — ${lm.tagline} • ${dist(lm.position[0], lm.position[1])}`, found, 'Go →');
      }
    } else if (this.drawerTab === 'traditions') {
      for (const t of this.data.traditions) {
        const found = this.discoveredTraditions.has(t.id);
        row(pinFor(`tr:${t.id}`)!, `${found ? '✓ ' : ''}${t.name}`, `${t.when} — ${t.where} • ${dist(t.position[0], t.position[1])}`, found, 'Go →');
      }
    } else if (this.drawerTab === 'hoppers') {
      for (const h of this.data.hoppers) {
        const got = this.collectedHoppers.has(h.id);
        const pin: MapPin = pinFor(`hp:${h.id}`) ?? {
          id: `hp:${h.id}`,
          kind: 'hopper',
          x: h.position[0],
          z: h.position[1],
          spawn: [h.position[0] - 5, h.position[1] + 5],
          label: h.name,
          sub: 'Design Nature hopper',
          done: true,
        };
        row(pin, `${got ? '★ ' : '○ '}${h.name}`, got ? 'Collected!' : `Hint: ${h.hint}`, got, got ? 'Visit' : 'Nearby');
      }
    } else {
      for (const q of this.quests) {
        const passed = q.status === 'passed';
        const state = q.status === 'active' ? 'In progress' : passed ? `Passed${q.result ? ` · ${q.result}` : ''}` : q.blurb;
        row(pinFor(`qs:${q.id}`)!, `${passed ? '✓ ' : ''}${q.title}`, `${q.tradition} — ${state}`, passed, 'Go →');
      }
      const note = document.createElement('p');
      note.className = 'drawer-note';
      note.textContent = 'Walk into a pink ring on campus to start its quest. Each one plays out a real Olin tradition.';
      this.drawerListEl.appendChild(note);
    }
  }

  private worldToMap(x: number, z: number, w: number, h: number): [number, number] {
    const mx = ((x - this.mapMinX) / this.mapW) * w;
    const my = ((z - this.mapMinZ) / this.mapH) * h;
    return [mx, my];
  }

  setShuttle(s: ShuttleOnMap) {
    this.shuttle = s;
  }

  /** The corner map stays put around Olin and follows you (in jumps) everywhere else. */
  private recentreMinimap(x: number, z: number) {
    if (!this.region) return;
    const inside = (x0: number, z0: number, pad: number) => x > x0 + pad && x < x0 + this.mapW - pad && z > z0 + pad && z < z0 + this.mapH - pad;
    let next: readonly [number, number] = HOME_MAP;
    if (!inside(HOME_MAP[0], HOME_MAP[1], 0)) {
      if (this.mapMinX !== HOME_MAP[0] && inside(this.mapMinX, this.mapMinZ, 110)) return;
      next = [Math.round(x - this.mapW / 2), Math.round(z - this.mapH / 2)];
    }
    if (next[0] === this.mapMinX && next[1] === this.mapMinZ) return;
    [this.mapMinX, this.mapMinZ] = next;
    this.prerenderStaticMinimap();
  }

  private prerenderStaticMinimap() {
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d')!;
    drawCampusBase(ctx, this.data, w, h, (x, z) => this.worldToMap(x, z, w, h), w / this.mapW, 'mini', this.region);
    this.mapStaticCanvas = off;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    yaw: number,
    speedMs: number,
    absElev: number,
    zoneLabel: string,
    uncollectedHoppers: HopperData[]
  ) {
    this.tickToast(dt);
    this.lastPlayer.x = playerPos.x;
    this.lastPlayer.z = playerPos.z;
    this.lastPlayer.yaw = yaw;

    // Heading label (0 = North, -PI/2 = East, PI/2 = West)
    const dirs = ['N', 'NW', 'W', 'SW', 'S', 'SE', 'E', 'NE'];
    const norm = (((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const compass = dirs[Math.round((norm / (Math.PI * 2)) * 8) % 8];

    this.zoneNameEl.textContent = zoneLabel;
    this.zoneMetaEl.textContent = this.indoorPlan ? `Indoors · ${this.indoorPlan.floor ?? 'ground floor'}` : `${Math.round(absElev)} m up · facing ${compass}`;
    const mph = Math.abs(speedMs) * 2.237;
    this.speedValEl.textContent = mph.toFixed(1);
    // The speed pill earns its space only while you're riding or actually moving
    this.speedPillEl.classList.toggle('idle', this.vehicleMode === 'walk' && mph < 0.5);
    this.playTime += dt;
    this.controlsBarEl.classList.toggle('faded', !this.keyHintsAlways && this.playTime > this.keyHintsUntil);

    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const ctx = this.minimapCtx;

    // Indoors: a floor plan with the player's arrow on it
    if (this.indoorPlan) {
      const plan = this.indoorPlan;
      const s = Math.min((w - 12) / (plan.maxX - plan.minX), (h - 12) / (plan.maxZ - plan.minZ));
      const ox = (w - (plan.maxX - plan.minX) * s) / 2;
      const oz = (h - (plan.maxZ - plan.minZ) * s) / 2;
      const toMap = (x: number, z: number): [number, number] => [ox + (x - plan.minX) * s, oz + (z - plan.minZ) * s];
      ctx.fillStyle = '#eef2ea';
      ctx.fillRect(0, 0, w, h);
      plan.draw(ctx, toMap, w, h);
      for (const t of this.questTargets) {
        const [tx, ty] = toMap(t.x, t.z);
        drawPin(ctx, 'target', tx, ty, 4 + Math.sin(this.playTime * 5) * 0.8);
      }
      for (const p of this.people()) {
        if (!p.here) continue;
        const [ox2, oy2] = toMap(p.x, p.z);
        drawPin(ctx, 'player', ox2, oy2, 4.6, false, p.yaw);
      }
      const [px, py] = toMap(playerPos.x, playerPos.z);
      drawPlayerArrow(ctx, px, py, yaw);
      return;
    }

    this.recentreMinimap(playerPos.x, playerPos.z);
    ctx.drawImage(this.mapStaticCanvas, 0, 0);
    for (const s of this.shuttle.stops) {
      const [sx, sy] = this.worldToMap(s.x, s.z, w, h);
      if (sx > 0 && sy > 0 && sx < w && sy < h) drawPin(ctx, 'stop', sx, sy, 4);
    }
    for (const v of this.shuttle.vans()) {
      const [vx, vy] = this.worldToMap(v.x, v.z, w, h);
      if (vx > 0 && vy > 0 && vx < w && vy < h) drawVan(ctx, vx, vy, v.yaw, 0.8);
    }

    // Landmark pins
    for (const lm of this.data.landmarks) {
      const [lx, ly] = this.worldToMap(lm.position[0], lm.position[1], w, h);
      const found = this.discoveredLandmarks.has(lm.id);
      ctx.beginPath();
      ctx.arc(lx, ly, found ? 2.5 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = found ? '#349e49' : '#00458c';
      ctx.fill();
    }

    // Tradition pins (orange squares)
    for (const t of this.data.traditions) {
      const [tx, ty] = this.worldToMap(t.position[0], t.position[1], w, h);
      ctx.fillStyle = this.discoveredTraditions.has(t.id) ? '#349e49' : '#f47920';
      ctx.fillRect(tx - 1.8, ty - 1.8, 3.6, 3.6);
    }

    // Uncollected Hopper dots (gold)
    for (const hp of uncollectedHoppers) {
      const [hx, hy] = this.worldToMap(hp.position[0], hp.position[1], w, h);
      ctx.beginPath();
      ctx.arc(hx, hy, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffc20e';
      ctx.fill();
    }

    // Quest start rings (pink diamonds), hidden while a quest runs so its targets stand out
    if (!this.questActive) {
      for (const q of this.quests) {
        const [qx, qy] = this.worldToMap(q.position[0], q.position[1], w, h);
        drawPin(ctx, 'quest', qx, qy, 3.4, q.status === 'passed');
      }
    }

    // Where the quest in progress wants you: pulsing yellow bullseyes, pinned to the map edge when off it
    for (const t of this.questTargets) {
      let [tx, ty] = this.worldToMap(t.x, t.z, w, h);
      tx = Math.max(6, Math.min(w - 6, tx));
      ty = Math.max(6, Math.min(h - 6, ty));
      drawPin(ctx, 'target', tx, ty, 4.6 + Math.sin(this.playTime * 5) * 0.9);
    }

    // Other players: smaller navy arrows, under your own
    for (const p of this.people()) {
      if (p.indoors) continue;
      const [ox, oy] = this.worldToMap(p.x, p.z, w, h);
      if (ox < 0 || oy < 0 || ox > w || oy > h) continue;
      drawPin(ctx, 'player', ox, oy, 4.6, false, p.yaw);
    }

    // Player directional triangle
    const [px, py] = this.worldToMap(playerPos.x, playerPos.z, w, h);
    drawPlayerArrow(ctx, px, py, yaw);

    if (this.drawerTab === 'map' && this.isGuideOpen()) this.mapView.refresh();
  }
}

/** The map pin for another player: "Go here" arrives a couple of steps behind them, facing them. */
export function personPin(p: MapPerson): MapPin {
  return {
    id: `pl:${p.id}`,
    kind: 'player',
    x: p.x,
    z: p.z,
    spawn: [p.x + Math.sin(p.yaw) * 2.4, p.z + Math.cos(p.yaw) * 2.4],
    label: p.name,
    sub: `Player · ${p.sub}`,
    yaw: p.yaw,
  };
}

/** Phones: pull a bottom sheet down by its grip or header to close it. */
export function bindSheetDrag(panel: HTMLElement, handles: HTMLElement[], close: () => void) {
  let startY = 0;
  let dragId: number | null = null;
  let dy = 0;
  const down = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragId = e.pointerId;
    startY = e.clientY;
    dy = 0;
    panel.style.transition = 'none';
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== dragId) return;
    dy = Math.max(0, e.clientY - startY);
    panel.style.transform = `translateY(${dy}px)`;
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== dragId) return;
    dragId = null;
    panel.style.transition = '';
    panel.style.transform = '';
    if (dy > 70) close();
  };
  for (const el of handles) el.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}
