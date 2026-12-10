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
}

type DrawerTab = 'landmarks' | 'traditions' | 'hoppers';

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
      <!-- Splash Screen -->
      <div class="splash-backdrop" id="splash-screen">
        <div class="splash-card">
          <div class="splash-emblem"></div>
          <div class="splash-kicker">1000 Olin Way • Needham, MA • 1:1 OSM Scale</div>
          <h1 class="splash-title">Olin Simulator</h1>
          <p class="splash-sub">
            Explore an interactive 3D recreation of <strong>Franklin W. Olin College of Engineering</strong>
            built from real OpenStreetMap footprints &amp; Needham topography — from The Oval and Machine Shop
            to Parcel B and the Babson border.
          </p>
          <div class="splash-pills">
            <span class="splash-pill">Walk • Longboard • Baja SAE</span>
            <span class="splash-pill">${this.data.landmarks.length} Real Campus Landmarks</span>
            <span class="splash-pill">${this.data.traditions.length} Olin Traditions</span>
            <span class="splash-pill">${this.data.hoppers.length} Design Nature Hoppers</span>
            <span class="splash-pill">4 Times • 3 Seasons</span>
          </div>
          <button class="splash-btn" id="start-btn">Explore Olin campus →</button>
          <div class="splash-keys splash-touch-keys">
            <span><kbd>Left thumb</kbd> Move</span>
            <span><kbd>Drag</kbd> Look</span>
            <span><kbd>Pinch</kbd> Zoom</span>
            <span><kbd>Tap map</kbd> Travel</span>
            <span><kbd>⋯</kbd> Time & season</span>
          </div>
          <div class="splash-keys splash-desktop-keys">
            <span><kbd>WASD</kbd> Move</span>
            <span><kbd>Drag</kbd> Look</span>
            <span><kbd>B</kbd> Longboard</span>
            <span><kbd>V</kbd> Baja Buggy</span>
            <span><kbd>C</kbd> Camera</span>
            <span><kbd>M</kbd> Map</span>
          </div>
        </div>
      </div>

      <!-- Toast Notification -->
      <div class="toast-banner" id="toast-banner"></div>

      <!-- Exit Photo Mode Button -->
      <button class="photo-exit-pill" id="photo-exit-btn">Photo Mode — Press [P] or Click to show HUD</button>

      <!-- Main HUD Layer -->
      <div class="hud-layer">
        <!-- Top Left: Zone & Progress -->
        <div class="top-left-hud">
          <div class="zone-card">
            <div class="zone-badge">O</div>
            <div>
              <div class="zone-title" id="zone-name">The Oval ("The O")</div>
              <div class="zone-meta" id="zone-meta">Elev 65m • Heading N</div>
            </div>
          </div>
          <div class="progress-row">
            <button class="stat-chip" id="open-landmarks-chip" title="Open Campus Guide [M]">
              <span class="dot-blue"></span>
              <span id="lm-count">1 / ${this.data.landmarks.length} Landmarks</span>
            </button>
            <button class="stat-chip" id="open-traditions-chip" title="View Olin Traditions">
              <span class="dot-orange"></span>
              <span id="trad-count">0 / ${this.data.traditions.length} Traditions</span>
            </button>
            <button class="stat-chip" id="open-hoppers-chip" title="View Collectible Hoppers">
              <span class="dot-gold"></span>
              <span id="hopper-count">0 / ${this.data.hoppers.length} Hoppers</span>
            </button>
          </div>
        </div>

        <!-- Top Right: Environment, Vehicle & Tool Controls -->
        <div class="top-right-hud">
          <div class="toolbar-row">
            <div class="seg-group" id="vehicle-group" title="Switch traversal mode (1 / B / V)">
              <button class="seg-btn active" data-vehicle="walk">Walk</button>
              <button class="seg-btn" data-vehicle="longboard">Board</button>
              <button class="seg-btn" data-vehicle="baja">Baja SAE</button>
            </div>
            <button class="icon-btn" id="cam-btn" title="Switch Camera [C]">Cam: 3rd</button>
            <button class="icon-btn" id="map-drawer-btn" title="Fast Travel & Guide [M]"><span class="long-label">Campus</span>Guide</button>
            <button class="icon-btn more-btn" id="more-btn" title="Time, season, labels, sound & photo" aria-expanded="false">⋯</button>
          </div>

          <div class="toolbar-row env-row">
            <div class="seg-group" id="time-group" title="Time of Day">
              <button class="seg-btn active" data-time="golden">Golden</button>
              <button class="seg-btn" data-time="day">Day</button>
              <button class="seg-btn" data-time="morning">Dawn</button>
              <button class="seg-btn" data-time="night">2 AM</button>
            </div>
            <div class="seg-group" id="season-group" title="New England Season">
              <button class="seg-btn active" data-season="autumn">Autumn</button>
              <button class="seg-btn" data-season="spring">Spring</button>
              <button class="seg-btn" data-season="winter">Snow</button>
            </div>
            <button class="icon-btn active" id="signs-btn" title="Toggle Building Labels">Labels</button>
            <button class="icon-btn" id="sound-btn" title="Toggle Ambient Sound">Sound: Off</button>
            <button class="icon-btn" id="photo-btn" title="Photo Mode [P]">Photo</button>
          </div>
        </div>

        <!-- Bottom Left: Speed & Controls Hint -->
        <div class="bottom-left-hud">
          <div class="speed-pill">
            <span class="speed-val" id="speed-val">0.0</span>
            <span class="speed-unit">mph</span>
            <span class="speed-mode" id="speed-mode">Walking</span>
          </div>
          <div class="controls-bar">
            <span><kbd>WASD</kbd> Move</span>
            <span><kbd>Shift</kbd> Boost</span>
            <span><kbd>Space</kbd> Jump</span>
            <span><kbd>Drag</kbd> Orbit</span>
            <span><kbd>B</kbd> Board</span>
            <span><kbd>V</kbd> Baja</span>
            <span><kbd>C</kbd> Cam</span>
            <span><kbd>E</kbd> Interact</span>
            <span><kbd>M</kbd> Guide</span>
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
            <span>CAMPUS MAP • <span class="word-click">CLICK</span><span class="word-tap">TAP</span> TO GO</span>
            <button id="minimap-expand-btn">List</button>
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
    const startExplore = () => {
      this.splashEl.classList.add('hidden');
      this.cb.onStart();
    };
    this.root.querySelector('#start-btn')!.addEventListener('click', startExplore);

    // Allow Enter/Space on splash to start immediately
    window.addEventListener('keydown', (e) => {
      if (!this.splashEl.classList.contains('hidden') && (e.code === 'Enter' || e.code === 'Space')) {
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
      const on = this.cb.onToggleSound();
      this.soundBtn.textContent = on ? 'Sound: On' : 'Sound: Off';
      this.soundBtn.classList.toggle('active', on);
    });

    this.signsBtn.addEventListener('click', () => {
      const vis = this.cb.onToggleSigns();
      this.signsBtn.classList.toggle('active', vis);
    });

    this.root.querySelector('#photo-btn')!.addEventListener('click', () => this.togglePhotoMode());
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
    this.setActiveSegment('#vehicle-group', 'vehicle', mode);
    this.speedModeEl.textContent =
      mode === 'baja' ? 'Baja SAE Buggy' : mode === 'longboard' ? 'E-Longboard' : 'Walking';
  }

  syncCameraUI(mode: CameraMode) {
    this.camBtn.dataset.cam = mode;
    this.camBtn.textContent =
      mode === 'drone' ? 'Cam: Drone' : mode === 'first' ? 'Cam: 1st' : 'Cam: 3rd';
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

  hasDiscoveredLandmark(id: string): boolean {
    return this.discoveredLandmarks.has(id);
  }

  markLandmarkDiscovered(lm: LandmarkData, silent = false) {
    if (this.discoveredLandmarks.has(lm.id)) return;
    this.discoveredLandmarks.add(lm.id);
    this.lmCountEl.textContent = `${this.discoveredLandmarks.size} / ${this.data.landmarks.length} Landmarks`;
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
    this.tradCountEl.textContent = `${this.discoveredTraditions.size} / ${this.data.traditions.length} Traditions`;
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
    this.hopperCountEl.textContent = `${this.collectedHoppers.size} / ${this.data.hoppers.length} Hoppers`;
    this.showToast(`Collected Hopper (${this.collectedHoppers.size}/${this.data.hoppers.length}): ${h.name}!`);
    this.refreshDrawerList();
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
      this.promptEl.innerHTML = `<kbd>E</kbd> ${label}`;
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
    // Update toast timer
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }

    // Heading label (0 = North, -PI/2 = East, PI/2 = West)
    const dirs = ['N', 'NW', 'W', 'SW', 'S', 'SE', 'E', 'NE'];
    const norm = (((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const compass = dirs[Math.round((norm / (Math.PI * 2)) * 8) % 8];

    this.zoneNameEl.textContent = zoneLabel;
    this.zoneMetaEl.textContent = `Elev ${Math.round(absElev)}m • Heading ${compass}`;
    this.speedValEl.textContent = (Math.abs(speedMs) * 2.237).toFixed(1);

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
