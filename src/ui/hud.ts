import * as THREE from 'three';
import type {
  CameraMode,
  CampusData,
  HopperData,
  LandmarkData,
  TraditionData,
  SeasonPreset,
  TimePreset,
  VehicleMode,
} from '../types';
import type { CampusNPC } from '../gameplay/npcsAndProps';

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
}

type DrawerTab = 'landmarks' | 'traditions' | 'hoppers';

/** Inline icons (no icon files in the repo). Decorative: the buttons carry text or aria-labels. */
const ICON = {
  pin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="1.5 3"/><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill="currentColor"/></svg>',
  guide: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 12h7M12 8.5l3.5 3.5-3.5 3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor"/><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2 2.6"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
};

export class CampusHUD {
  private readonly root: HTMLElement;
  private readonly data: CampusData;
  private readonly cb: HudCallbacks;

  private splashEl!: HTMLElement;
  private zoneNameEl!: HTMLElement;
  private zoneMetaEl!: HTMLElement;
  private lmCountEl!: HTMLElement;
  private hopperCountEl!: HTMLElement;
  private tradCountEl!: HTMLElement;
  private speedValEl!: HTMLElement;
  private speedModeEl!: HTMLElement;
  private promptEl!: HTMLElement;
  private infoCardEl!: HTMLElement;
  private infoKickerEl!: HTMLElement;
  private infoTitleEl!: HTMLElement;
  private infoBodyEl!: HTMLElement;
  private infoFactEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private drawerEl!: HTMLElement;
  private drawerListEl!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private mapStaticCanvas!: HTMLCanvasElement;
  private soundBtn!: HTMLButtonElement;
  private signsBtn!: HTMLButtonElement;
  private camBtn!: HTMLButtonElement;

  private drawerTab: DrawerTab = 'landmarks';
  private discoveredLandmarks = new Set<string>();
  private collectedHoppers = new Set<string>();
  private discoveredTraditions = new Set<string>();
  private toastTimer = 0;
  private vehicleMode: VehicleMode = 'walk';
  /** Seconds of play so far; key hints fade after the first minute unless "always show" is on */
  private playTime = 0;
  private keyHintsAlways = false;
  private speedPillEl!: HTMLElement;
  private controlsBarEl!: HTMLElement;
  private photoMode = false;

  // Minimap world bounds (focused on core Olin + Parcel B + Olin Way + Babson border)
  private readonly mapMinX = -240;
  private readonly mapMaxX = 290;
  private readonly mapMinZ = -195;
  private readonly mapMaxZ = 470;

  constructor(root: HTMLElement, data: CampusData, cb: HudCallbacks) {
    this.root = root;
    this.data = data;
    this.cb = cb;

    this.renderMarkup();
    this.prerenderStaticMinimap();
    this.bindUIEvents();
    this.refreshDrawerList(new THREE.Vector3(data.ovalCenter[0], 0, data.ovalCenter[1]));
  }

  private renderMarkup() {
    this.root.innerHTML = `
      <!-- Title screen: the live campus orbit is the hero; minimal UI floats over it -->
      <div class="splash-backdrop" id="splash-screen" role="dialog" aria-labelledby="splash-title">
        <svg class="splash-rings" viewBox="0 0 200 200" aria-hidden="true"><g>
          <circle cx="100" cy="100" r="62"/><circle class="r2" cx="112" cy="92" r="74"/>
          <circle class="r3" cx="92" cy="108" r="86"/><circle class="r4" cx="104" cy="98" r="96"/></g></svg>

        <header class="splash-head">
          <div class="splash-kicker">1000 Olin Way · Needham, MA</div>
          <h1 class="splash-title" id="splash-title">Olin Simulator</h1>
          <p class="splash-sub">The whole campus at 1:1, built from OpenStreetMap. Find the landmarks, stumble into traditions, and catch every hopper.</p>
        </header>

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
                <button role="radio" aria-checked="false" data-scene="vehicle" data-val="longboard">Board</button>
                <button role="radio" aria-checked="false" data-scene="vehicle" data-val="baja">Baja</button></div></div>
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
          <div class="splash-keys splash-touch-keys">Left thumb to move · drag to look · tap the map to travel</div>
        </div>

        <div class="splash-count" aria-label="${this.data.landmarks.length} landmarks, ${this.data.traditions.length} traditions and ${this.data.hoppers.length} hoppers to find">
          <span><span class="shape shape-landmark" aria-hidden="true"></span><b>${this.data.landmarks.length}</b> landmarks</span>
          <span><span class="shape shape-tradition" aria-hidden="true"></span><b>${this.data.traditions.length}</b> traditions</span>
          <span><span class="shape shape-hopper" aria-hidden="true">${ICON.star}</span><b>${this.data.hoppers.length}</b> hoppers</span>
        </div>

        <footer class="splash-foot">© OpenStreetMap contributors · Unofficial and fan-made · Not affiliated with Olin College of Engineering</footer>
      </div>

      <!-- Toast Notification -->
      <div class="toast-banner" id="toast-banner"></div>

      <!-- Exit Photo Mode Button -->
      <button class="photo-exit-pill" id="photo-exit-btn">Photo mode · press P or tap here to bring the HUD back</button>

      <!-- Main HUD Layer -->
      <div class="hud-layer">
        <!-- Top Left: where you are + how far along (one card) -->
        <div class="top-left-hud">
          <div class="zone-card">
            <div class="zone-row">
              <div class="zone-badge" aria-hidden="true">${ICON.pin}</div>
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
            </div>
          </div>
        </div>

        <!-- Top Right: one row of everyday tools; world toggles live in the World drop-down -->
        <div class="top-right-hud">
          <div class="toolbar-row">
            <div class="seg-group" id="vehicle-group" role="radiogroup" aria-label="Get around" title="Get around (1 / B / V)">
              <button class="seg-btn active" data-vehicle="walk">Walk</button>
              <button class="seg-btn" data-vehicle="longboard">Board</button>
              <button class="seg-btn" data-vehicle="baja">Baja</button>
            </div>
            <button class="icon-btn" id="cam-btn" title="Switch camera [C]"><span class="long-label">Cam: </span>3rd</button>
            <button class="icon-btn" id="map-drawer-btn" title="Campus Guide and fast travel [M]">${ICON.guide}<span class="btn-label"><span class="long-label">Campus </span>Guide</span></button>
            <button class="icon-btn more-btn" id="more-btn" title="Time, season, labels, sound and photo" aria-expanded="false" aria-controls="env-row">${ICON.sun}<span class="btn-label long-label">World</span><span class="caret" aria-hidden="true"></span></button>
            <button class="icon-btn pause-btn" id="pause-btn" title="Pause [Esc]" aria-label="Pause (Esc)">${ICON.pause}</button>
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
            <span><kbd>WASD</kbd> Move</span>
            <span><kbd>Shift</kbd> Boost</span>
            <span><kbd>Space</kbd> Jump</span>
            <span><kbd>Drag</kbd> Look</span>
            <span><kbd>E</kbd> Interact</span>
            <span><kbd>M</kbd> Guide</span>
            <span><kbd>Esc</kbd> Pause</span>
          </div>
        </div>

        <!-- Bottom Center: Contextual Interaction Prompt + Lore Card -->
        <div class="bottom-center-hud">
          <button class="interact-prompt hidden" id="interact-prompt"></button>
          <div class="info-card hidden" id="info-card">
            <button class="info-close" id="info-close" aria-label="Close">✕</button>
            <div class="info-kicker" id="info-kicker"></div>
            <div class="info-title" id="info-title"></div>
            <div class="info-body" id="info-body"></div>
            <div class="info-fact" id="info-fact"></div>
          </div>
        </div>

        <!-- Bottom Right: Interactive Click-to-Teleport Minimap -->
        <div class="minimap-wrap">
          <div class="minimap-header">
            <span class="minimap-title">Campus map</span>
            <span class="minimap-hint"><span class="word-click">Click</span><span class="word-tap">Tap</span> to travel</span>
            <button id="minimap-expand-btn" title="Open the Campus Guide list">List</button>
          </div>
          <canvas id="minimap-canvas" width="214" height="196"></canvas>
        </div>
      </div>

      <!-- Campus Guide & Fast Travel Drawer -->
      <div class="drawer-backdrop hidden" id="campus-drawer">
        <div class="drawer-panel">
          <div class="drawer-head">
            <h2>Olin campus explorer</h2>
            <button class="icon-btn" id="drawer-close-btn">✕ Close</button>
          </div>
          <div class="drawer-tabs">
            <button class="drawer-tab active" data-tab="landmarks">Landmarks (${this.data.landmarks.length})</button>
            <button class="drawer-tab" data-tab="traditions">Traditions (${this.data.traditions.length})</button>
            <button class="drawer-tab" data-tab="hoppers">Hoppers (${this.data.hoppers.length})</button>
          </div>
          <div class="drawer-list" id="drawer-list"></div>
        </div>
      </div>
    `;

    this.splashEl = this.root.querySelector('#splash-screen')!;
    this.zoneNameEl = this.root.querySelector('#zone-name')!;
    this.zoneMetaEl = this.root.querySelector('#zone-meta')!;
    this.lmCountEl = this.root.querySelector('#lm-count')!;
    this.hopperCountEl = this.root.querySelector('#hopper-count')!;
    this.tradCountEl = this.root.querySelector('#trad-count')!;
    this.speedValEl = this.root.querySelector('#speed-val')!;
    this.speedModeEl = this.root.querySelector('#speed-mode')!;
    this.speedPillEl = this.root.querySelector('#speed-pill')!;
    this.controlsBarEl = this.root.querySelector('#controls-bar')!;
    this.promptEl = this.root.querySelector('#interact-prompt')!;
    this.infoCardEl = this.root.querySelector('#info-card')!;
    this.infoKickerEl = this.root.querySelector('#info-kicker')!;
    this.infoTitleEl = this.root.querySelector('#info-title')!;
    this.infoBodyEl = this.root.querySelector('#info-body')!;
    this.infoFactEl = this.root.querySelector('#info-fact')!;
    this.toastEl = this.root.querySelector('#toast-banner')!;
    this.drawerEl = this.root.querySelector('#campus-drawer')!;
    this.drawerListEl = this.root.querySelector('#drawer-list')!;
    this.minimapCanvas = this.root.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.soundBtn = this.root.querySelector('#sound-btn')!;
    this.signsBtn = this.root.querySelector('#signs-btn')!;
    this.camBtn = this.root.querySelector('#cam-btn')!;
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
      // Enter/Space start from anywhere on the title screen, except on its other buttons
      const onOtherButton = (document.activeElement as HTMLElement | null)?.closest?.('.splash-backdrop button:not(#start-btn)');
      if (!this.splashEl.classList.contains('hidden') && !onOtherButton && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        startExplore();
        return;
      }
      if (e.code === 'KeyM') {
        this.toggleDrawer();
      } else if (e.code === 'KeyP') {
        this.togglePhotoMode();
      } else if (e.code === 'Escape') {
        this.hideInfoCard();
        this.drawerEl.classList.add('hidden');
        if (this.photoMode) this.togglePhotoMode();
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
        this.setActiveSegment('#vehicle-group', 'vehicle', val);
        this.cb.onVehicleChange(val);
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
    moreBtn.addEventListener('click', () => {
      const open = this.root.classList.toggle('show-more');
      moreBtn.setAttribute('aria-expanded', String(open));
      moreBtn.classList.toggle('active', open);
    });
    this.root.querySelector('#photo-exit-btn')!.addEventListener('click', () => this.togglePhotoMode());
    this.root.querySelector('#info-close')!.addEventListener('click', () => this.hideInfoCard());
    this.promptEl.addEventListener('click', () => this.cb.onInteractClick());

    // Drawer triggers
    this.root.querySelector('#map-drawer-btn')!.addEventListener('click', () => this.toggleDrawer('landmarks'));
    this.root.querySelector('#minimap-expand-btn')!.addEventListener('click', () => this.toggleDrawer('landmarks'));
    this.root.querySelector('#open-landmarks-chip')!.addEventListener('click', () => this.toggleDrawer('landmarks'));
    this.root.querySelector('#open-hoppers-chip')!.addEventListener('click', () => this.toggleDrawer('hoppers'));
    this.root.querySelector('#open-traditions-chip')!.addEventListener('click', () => this.toggleDrawer('traditions'));
    this.root.querySelector('#drawer-close-btn')!.addEventListener('click', () => this.drawerEl.classList.add('hidden'));
    this.drawerEl.addEventListener('click', (e) => {
      if (e.target === this.drawerEl) this.drawerEl.classList.add('hidden');
    });

    this.root.querySelectorAll('.drawer-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.drawerTab = ((btn as HTMLElement).dataset.tab as DrawerTab) || 'landmarks';
        this.root.querySelectorAll('.drawer-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.refreshDrawerList();
      });
    });

    // Click-to-teleport on Minimap!
    this.minimapCanvas.addEventListener('click', (e) => {
      const rect = this.minimapCanvas.getBoundingClientRect();
      const fx = (e.clientX - rect.left) / rect.width;
      const fz = (e.clientY - rect.top) / rect.height;
      const wx = this.mapMinX + fx * (this.mapMaxX - this.mapMinX);
      const wz = this.mapMinZ + fz * (this.mapMaxZ - this.mapMinZ);
      this.cb.onTeleport(wx, wz);
      this.showToast('Teleported across campus!');
    });
  }

  private setActiveSegment(selector: string, dataKey: string, val: string) {
    this.root.querySelectorAll(`${selector} .seg-btn`).forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset[dataKey] === val);
    });
  }

  syncVehicleUI(mode: VehicleMode) {
    this.vehicleMode = mode;
    this.setActiveSegment('#vehicle-group', 'vehicle', mode);
    this.speedModeEl.textContent =
      mode === 'baja' ? 'Baja SAE Buggy' : mode === 'longboard' ? 'E-Longboard' : 'Walking';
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

  toggleDrawer(tab?: DrawerTab) {
    if (tab) {
      this.drawerTab = tab;
      this.root.querySelectorAll('.drawer-tab').forEach((b) => {
        b.classList.toggle('active', (b as HTMLElement).dataset.tab === tab);
      });
      this.drawerEl.classList.remove('hidden');
      this.refreshDrawerList();
    } else {
      const opening = this.drawerEl.classList.contains('hidden');
      this.drawerEl.classList.toggle('hidden');
      if (opening) this.refreshDrawerList();
    }
  }

  /** True while the info card, Campus Guide or photo mode is open (Esc closes those first). */
  hasOpenOverlay(): boolean {
    return (
      !this.splashEl.classList.contains('hidden') ||
      !this.drawerEl.classList.contains('hidden') ||
      !this.infoCardEl.classList.contains('hidden') ||
      this.photoMode
    );
  }

  getProgress() {
    return {
      landmarks: [this.discoveredLandmarks.size, this.data.landmarks.length] as [number, number],
      traditions: [this.discoveredTraditions.size, this.data.traditions.length] as [number, number],
      hoppers: [this.collectedHoppers.size, this.data.hoppers.length] as [number, number],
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
    this.drawerEl.classList.add('hidden');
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

  markTraditionDiscovered(t: TraditionData) {
    if (this.discoveredTraditions.has(t.id)) return;
    this.discoveredTraditions.add(t.id);
    this.tradCountEl.textContent = `${this.discoveredTraditions.size}/${this.data.traditions.length}`;
    this.showToast(`Olin Tradition: ${t.name} — press [E] to learn more`);
    this.refreshDrawerList();
  }

  showTraditionCard(t: TraditionData) {
    this.infoKickerEl.textContent = `${t.when} • ${t.where} • OLIN TRADITION`;
    this.infoTitleEl.textContent = t.name;
    this.infoBodyEl.textContent = t.description;
    this.infoFactEl.textContent = `Did you know? ${t.funFact}`;
    this.infoCardEl.classList.remove('hidden');
  }

  markHopperCollected(h: HopperData) {
    if (this.collectedHoppers.has(h.id)) return;
    this.collectedHoppers.add(h.id);
    this.hopperCountEl.textContent = `${this.collectedHoppers.size}/${this.data.hoppers.length}`;
    this.showToast(`Collected Hopper (${this.collectedHoppers.size}/${this.data.hoppers.length}): ${h.name}!`);
    this.refreshDrawerList();
  }

  /** Runs the toast timer; also called while paused so menu toasts still fade. */
  tickToast(dt: number) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
  }

  hideToast() {
    this.toastTimer = 0;
    this.toastEl.classList.remove('show');
  }

  showToast(msg: string) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    this.toastTimer = 3.6;
  }

  showLandmarkCard(lm: LandmarkData) {
    this.infoKickerEl.textContent = `${lm.category} • OLIN LANDMARK`;
    this.infoTitleEl.textContent = lm.name;
    this.infoBodyEl.textContent = lm.description;
    this.infoFactEl.textContent = `Olin Lore: ${lm.funFact}`;
    this.infoCardEl.classList.remove('hidden');
  }

  showNPCDialogue(npc: CampusNPC) {
    this.infoKickerEl.textContent = `${npc.role} • CAMPUS CHAT`;
    this.infoTitleEl.textContent = npc.name;
    this.infoBodyEl.textContent = `"${npc.quote}"`;
    this.infoFactEl.textContent = npc.isPhoenix
      ? 'The Phoenix was chosen by the Partners and Virtual Partners in 2002. It is unofficially called "Frank" and stands for Olin\'s willingness to reinvent itself.'
      : 'Tip: Press [M] to fast-travel anywhere on campus or click directly on the minimap!';
    this.infoCardEl.classList.remove('hidden');
  }

  hideInfoCard() {
    this.infoCardEl.classList.add('hidden');
  }

  setInteractPrompt(label: string | null) {
    if (!label) {
      this.promptEl.classList.add('hidden');
    } else {
      this.promptEl.innerHTML =
        '<span class="prompt-key" aria-hidden="true"><kbd>E</kbd><svg viewBox="0 0 24 24"><path d="M6 12h10M12 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg></span><span class="prompt-label"></span>';
      this.promptEl.querySelector('.prompt-label')!.textContent = label;
      this.promptEl.setAttribute('aria-label', `${label} (E)`);
      this.promptEl.classList.remove('hidden');
    }
  }

  private refreshDrawerList(playerPos?: THREE.Vector3) {
    this.drawerListEl.innerHTML = '';
    if (this.drawerTab === 'landmarks') {
      for (const lm of this.data.landmarks) {
        const found = this.discoveredLandmarks.has(lm.id);
        const distStr = playerPos
          ? ` • ${Math.round(Math.hypot(playerPos.x - lm.position[0], playerPos.z - lm.position[1]))}m`
          : '';
        const item = document.createElement('div');
        item.className = `lm-item ${found ? 'found' : ''}`;
        item.innerHTML = `
          <div>
            <div class="lm-name">${found ? '✓ ' : ''}${lm.name}</div>
            <div class="lm-sub">${lm.category} — ${lm.tagline}${distStr}</div>
          </div>
          <button class="tp-btn">Go →</button>
        `;
        item.querySelector('.tp-btn')!.addEventListener('click', () => {
          this.cb.onTeleport(lm.spawn[0], lm.spawn[1], lm.position[0], lm.position[1]);
          this.drawerEl.classList.add('hidden');
          this.showLandmarkCard(lm);
        });
        this.drawerListEl.appendChild(item);
      }
    } else if (this.drawerTab === 'traditions') {
      for (const t of this.data.traditions) {
        const found = this.discoveredTraditions.has(t.id);
        const item = document.createElement('div');
        item.className = `lm-item ${found ? 'found' : ''}`;
        item.innerHTML = `
          <div>
            <div class="lm-name">${found ? '✓ ' : ''}${t.name}</div>
            <div class="lm-sub">${t.when} — ${t.where}</div>
          </div>
          <button class="tp-btn">Go →</button>
        `;
        item.querySelector('.tp-btn')!.addEventListener('click', () => {
          this.cb.onTeleport(t.spawn[0], t.spawn[1], t.position[0], t.position[1]);
          this.drawerEl.classList.add('hidden');
          this.showTraditionCard(t);
        });
        this.drawerListEl.appendChild(item);
      }
    } else {
      for (const h of this.data.hoppers) {
        const got = this.collectedHoppers.has(h.id);
        const item = document.createElement('div');
        item.className = `lm-item ${got ? 'found' : ''}`;
        item.innerHTML = `
          <div>
            <div class="lm-name">${got ? '★ ' : '○ '}${h.name}</div>
            <div class="lm-sub">${got ? 'Collected!' : `Hint: ${h.hint}`}</div>
          </div>
          <button class="tp-btn">${got ? 'Visit' : 'Nearby'}</button>
        `;
        item.querySelector('.tp-btn')!.addEventListener('click', () => {
          this.cb.onTeleport(h.position[0] - 5, h.position[1] + 5, h.position[0], h.position[1]);
          this.drawerEl.classList.add('hidden');
        });
        this.drawerListEl.appendChild(item);
      }
    }
  }

  private worldToMap(x: number, z: number, w: number, h: number): [number, number] {
    const mx = ((x - this.mapMinX) / (this.mapMaxX - this.mapMinX)) * w;
    const my = ((z - this.mapMinZ) / (this.mapMaxZ - this.mapMinZ)) * h;
    return [mx, my];
  }

  private prerenderStaticMinimap() {
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d')!;

    // Deep stylized cartographic green-slate base
    // Light cartographic base, like Olin's campus map
    ctx.fillStyle = '#eef2ea';
    ctx.fillRect(0, 0, w, h);

    // Subtle Parcel B forest tint on East side
    const [pbX] = this.worldToMap(145, 0, w, h);
    ctx.fillStyle = 'rgba(126, 168, 120, 0.28)';
    ctx.fillRect(pbX, 0, w - pbX, h);

    // Grass pitches & parking areas
    for (const a of this.data.areas) {
      ctx.beginPath();
      a.polygon.forEach(([x, z], idx) => {
        const [mx, my] = this.worldToMap(x, z, w, h);
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.closePath();
      if (a.kind === 'parking') ctx.fillStyle = 'rgba(167, 169, 172, 0.45)';
      else if (a.kind === 'grass_pitch' || a.kind === 'baseball') ctx.fillStyle = 'rgba(52, 158, 73, 0.28)';
      else if (a.kind === 'tennis') ctx.fillStyle = 'rgba(38, 170, 165, 0.4)';
      else continue;
      ctx.fill();
    }

    // Roads
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of this.data.roads) {
      ctx.lineWidth = r.kind === 'primary' ? 2.4 : 1.5;
      ctx.beginPath();
      r.points.forEach(([x, z], i) => {
        const [mx, my] = this.worldToMap(x, z, w, h);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
    }

    // Walkways
    ctx.strokeStyle = 'rgba(200, 180, 142, 0.9)';
    ctx.lineWidth = 0.85;
    for (const p of this.data.paths) {
      ctx.beginPath();
      p.points.forEach(([x, z], i) => {
        const [mx, my] = this.worldToMap(x, z, w, h);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
    }

    // Buildings (Olin Hero in vibrant Olin Blue!)
    for (const b of this.data.buildings) {
      ctx.beginPath();
      b.polygon.forEach(([x, z], i) => {
        const [mx, my] = this.worldToMap(x, z, w, h);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.closePath();
      const isOlin = b.category.startsWith('olin_');
      ctx.fillStyle = isOlin ? '#009bdf' : 'rgba(150, 156, 164, 0.55)';
      ctx.fill();
      if (isOlin) {
        ctx.strokeStyle = '#00458c';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Crisp label for The Oval & Babson
    const [ox, oy] = this.worldToMap(this.data.ovalCenter[0], this.data.ovalCenter[1], w, h);
    ctx.fillStyle = '#00458c';
    ctx.font = '700 8px "Barlow Semi Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('THE OVAL', ox, oy + 3);

    const [bx, by] = this.worldToMap(15, -165, w, h);
    ctx.fillStyle = '#00653e';
    ctx.fillText('BABSON', bx, by);

    const [px, py] = this.worldToMap(222, 145, w, h);
    ctx.fillStyle = '#00653e';
    ctx.fillText('PARCEL B', px, py);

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

    // Heading label (0 = North, -PI/2 = East, PI/2 = West)
    const dirs = ['N', 'NW', 'W', 'SW', 'S', 'SE', 'E', 'NE'];
    const norm = (((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const compass = dirs[Math.round((norm / (Math.PI * 2)) * 8) % 8];

    this.zoneNameEl.textContent = zoneLabel;
    this.zoneMetaEl.textContent = `${Math.round(absElev)} m up · facing ${compass}`;
    const mph = Math.abs(speedMs) * 2.237;
    this.speedValEl.textContent = mph.toFixed(1);
    // The speed pill earns its space only while you're riding or actually moving
    this.speedPillEl.classList.toggle('idle', this.vehicleMode === 'walk' && mph < 0.5);
    this.playTime += dt;
    this.controlsBarEl.classList.toggle('faded', !this.keyHintsAlways && this.playTime > 60);

    // Draw live Minimap overlay
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const ctx = this.minimapCtx;
    ctx.drawImage(this.mapStaticCanvas, 0, 0);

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

    // Player directional triangle
    const [px, py] = this.worldToMap(playerPos.x, playerPos.z, w, h);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-yaw);
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.6, 5.2);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.6, 5.2);
    ctx.closePath();
    ctx.fillStyle = '#f47920';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }
}
