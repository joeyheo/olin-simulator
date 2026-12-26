import type { CampusData, Vec2 } from '../types';
import { OVERHEAD, type Region } from '../scene/region';

/** Category = colour + shape, never colour alone (landmark ●, tradition ■, hopper ★, quest ◆, quest target ◎, another player ➤, shuttle stop a navy tile with an S). */
export type PinKind = 'landmark' | 'tradition' | 'hopper' | 'quest' | 'target' | 'player' | 'stop';

export interface MapPin {
  id: string;
  kind: PinKind;
  x: number;
  z: number;
  /** Where "Go here" drops the player, and what they face (defaults to the pin itself). */
  spawn?: Vec2;
  label: string;
  sub: string;
  /** Found, collected or passed. */
  done?: boolean;
  /** Players: the way they face (0 = north), so their arrow points it. */
  yaw?: number;
}

/** What the player picked on the map: a pin, or any spot on campus. */
export interface MapSelection {
  x: number;
  z: number;
  label: string;
  sub: string;
  pin?: MapPin;
}

export interface MapViewCallbacks {
  pins: () => MapPin[];
  player: () => { x: number; z: number; yaw: number };
  onGo: (sel: MapSelection) => void;
  /** Where the shuttle vans are now */
  vans: () => readonly { x: number; z: number; yaw: number }[];
}

export const PIN_COLORS: Record<PinKind, string> = {
  landmark: '#00458c',
  tradition: '#f47920',
  hopper: '#ffc20e',
  quest: '#b0156f',
  target: '#ffd400',
  // Other players share the local player's arrow shape, in navy instead of orange
  player: '#00458c',
  stop: '#00458c',
};
const FOUND = '#349e49';

const SHORT_NAMES: Record<string, string> = {
  'Miller Academic Center': 'MAC',
  'Campus Center': 'CC',
  'Milas Hall': 'MILAS',
  'West Hall': 'WEST HALL',
  'East Hall': 'EAST HALL',
  'Large Project Building': 'LPB',
};

/**
 * Draws the campus base map (ground, lots, fields, roads, walkways, buildings) through any
 * world-to-canvas mapping. The corner minimap and the big map both use it, so they always agree.
 * `px` is roughly how many canvas pixels one metre covers; it sets line widths and which labels fit.
 */
export function drawCampusBase(
  ctx: CanvasRenderingContext2D,
  data: CampusData,
  w: number,
  h: number,
  toMap: (x: number, z: number) => [number, number],
  px: number,
  labels: 'mini' | 'full',
  region: Region | null = null
) {
  const trace = (pts: Vec2[], close: boolean) => {
    ctx.beginPath();
    pts.forEach(([x, z], i) => {
      const [mx, my] = toMap(x, z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    if (close) ctx.closePath();
  };

  // Light cartographic base, like Olin's campus map
  ctx.fillStyle = '#eef2ea';
  ctx.fillRect(0, 0, w, h);

  // Parcel B woods on the east side
  const [pbX, pbTop] = toMap(145, data.bounds.minZ);
  const [pbRight, pbBottom] = region ? toMap(data.bounds.maxX, data.bounds.maxZ) : [w, h];
  ctx.fillStyle = 'rgba(126, 168, 120, 0.28)';
  if (region) ctx.fillRect(pbX, pbTop, pbRight - pbX, pbBottom - pbTop);
  else ctx.fillRect(pbX, 0, Math.max(0, w - pbX), h);
  if (region) drawRegionBase(ctx, region, w, h, toMap, px, labels);

  for (const a of data.areas) {
    if (a.kind === 'parking') ctx.fillStyle = 'rgba(167, 169, 172, 0.45)';
    else if (a.kind === 'grass_pitch' || a.kind === 'baseball') ctx.fillStyle = 'rgba(52, 158, 73, 0.28)';
    else if (a.kind === 'tennis') ctx.fillStyle = 'rgba(38, 170, 165, 0.4)';
    else continue;
    trace(a.polygon, true);
    ctx.fill();
  }

  // The O's lawn, so the heart of campus reads at every zoom
  if (labels === 'full' && data.ovalRing.length > 2) {
    trace(data.ovalRing, true);
    ctx.fillStyle = 'rgba(52, 158, 73, 0.22)';
    ctx.fill();
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  for (const r of data.roads) {
    ctx.lineWidth = labels === 'mini' ? (r.kind === 'primary' ? 2.4 : 1.5) : Math.max(1.6, r.width * px * (r.kind === 'primary' ? 1 : 0.9));
    trace(r.points, false);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(200, 180, 142, 0.9)';
  for (const p of data.paths) {
    ctx.lineWidth = labels === 'mini' ? 0.85 : Math.max(1, Math.min(6, p.width * px));
    trace(p.points, false);
    ctx.stroke();
  }

  // Milas Lower East Court asphalt & South Loading Dock Apron (synced with 3D rebuild)
  ctx.fillStyle = 'rgba(105, 112, 122, 0.72)';
  trace(
    [
      [-14.3, 26.8],
      [-4.6, 26.8],
      [6.4, 24.4],
      [9.4, 28.0],
      [8.2, 37.5],
      [2.5, 42.4],
      [-5.6, 43.2],
      [-10.2, 39.2],
      [-14.3, 35.6],
    ],
    true
  );
  ctx.fill();
  trace(
    [
      [-46.0, 66.2],
      [-24.0, 65.8],
      [-16.0, 74.5],
      [-20.5, 83.0],
      [-44.5, 76.5],
    ],
    true
  );
  ctx.fill();

  // Milas Upper East Overlook Terrace (walkable herringbone deck + east brick parapet)
  const terracePoly: Vec2[] = [
    [-14.48, 17.0],
    [-5.2, 17.0],
    [-5.2, 30.6],
    [-14.48, 30.6],
  ];
  trace(terracePoly, true);
  ctx.fillStyle = 'rgba(216, 197, 163, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(122, 76, 66, 0.85)';
  ctx.lineWidth = labels === 'mini' ? 0.7 : Math.max(1, 0.48 * px);
  trace([[-5.25, 14.5], [-5.25, 30.6]], false);
  ctx.stroke();

  // Milas West Colonnade 5-flight stair & ADA ramp indicator strip
  ctx.strokeStyle = 'rgba(200, 180, 142, 0.95)';
  ctx.lineWidth = labels === 'mini' ? 1.2 : Math.max(2, 3.6 * px);
  trace([[-51.03, 12.2], [-73.26, 66.8]], false);
  ctx.stroke();

  for (const b of data.buildings) {
    trace(b.polygon, true);
    const isOlin = b.category.startsWith('olin_');
    ctx.fillStyle = isOlin ? '#009bdf' : 'rgba(150, 156, 164, 0.55)';
    ctx.fill();
    if (isOlin) {
      ctx.strokeStyle = '#00458c';
      ctx.lineWidth = labels === 'mini' ? 0.8 : 1.2;
      ctx.stroke();
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = (s: string, x: number, z: number, color: string, size: number, halo = true) => {
    const [mx, my] = toMap(x, z);
    ctx.font = `700 ${size}px "Barlow Semi Condensed", "Barlow", sans-serif`;
    if (halo) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.strokeText(s, mx, my);
    }
    ctx.fillStyle = color;
    ctx.fillText(s, mx, my);
  };

  if (labels === 'mini') {
    text('THE OVAL', data.ovalCenter[0], data.ovalCenter[1] + 8, '#00458c', 8, false);
    text('BABSON', region ? -120 : 15, region ? -330 : -165, '#00653e', 8, false);
    if (region) text('WELLESLEY', -3480, 150, '#00653e', 8, false);
    text('PARCEL B', 222, 145, '#00653e', 8, false);
    return;
  }

  const big = Math.max(10, Math.min(15, 9 + px * 3));
  // The O is ringed with pins; its name only fits once the lawn is big on screen
  if (px >= 2.2) text('THE O', data.ovalCenter[0], data.ovalCenter[1], '#00653e', big);
  if (region) {
    text('BABSON COLLEGE', -330, -430, '#00653e', big);
    text('WELLESLEY COLLEGE', -3480, 170, '#00653e', big);
    if (px < 0.75) text('OLIN COLLEGE', 0, 60, '#00653e', big);
  } else text('BABSON COLLEGE', 15, -175, '#00653e', big);
  if (!region || px >= 0.5) text('PARCEL B WOODS', 222, 150, '#00653e', big);
  if (data.greatLawn.length && (!region || px >= 0.5)) {
    const gx = data.greatLawn.reduce((s, p) => s + p[0], 0) / data.greatLawn.length;
    const gz = data.greatLawn.reduce((s, p) => s + p[1], 0) / data.greatLawn.length;
    text('GREAT LAWN', gx, gz, '#00653e', big);
  }
  // Building names once there is room for them
  if (px >= 0.75) {
    for (const b of data.buildings) {
      if (!b.category.startsWith('olin_')) continue;
      const name = SHORT_NAMES[b.name] ?? b.name.toUpperCase();
      // Just below centre, so the landmark pin that sits on most buildings does not cover the name
      const [mx, my] = toMap(b.center[0], b.center[1]);
      ctx.font = `700 ${Math.max(10, Math.min(14, 8 + px * 3))}px "Barlow Semi Condensed", "Barlow", sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 69, 140, 0.9)';
      ctx.strokeText(name, mx, my + 13);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(name, mx, my + 13);
    }
  }
  // Subtle freestanding basketball hoop marker (no painted court lines) when zoomed in on the full map
  if (px >= 2.2) {
    const [hx, hy] = toMap(-8.8, 38.8);
    ctx.beginPath();
    ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#e2561d';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    text('HOOP', -8.8, 41.2, '#4a3022', 9);
  }
}

/** "640 m" or "3.4 km" */
export function farText(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

const boxes = new WeakMap<object, [number, number, number, number]>();
function boxOf(f: { p: Vec2[] }): [number, number, number, number] {
  let b = boxes.get(f);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of f.p) b = [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)];
    boxes.set(f, b);
  }
  return b;
}

/** Babson, Wellesley and the roads between, under Olin's own map. Only what is on screen is drawn. */
function drawRegionBase(ctx: CanvasRenderingContext2D, region: Region, w: number, h: number, toMap: (x: number, z: number) => [number, number], px: number, labels: 'mini' | 'full') {
  const path = (f: { p: Vec2[] }, close: boolean): boolean => {
    const [x0, z0, x1, z1] = boxOf(f);
    const [a, b] = toMap(x0, z0);
    const [c, d] = toMap(x1, z1);
    if (c < 0 || d < 0 || a > w || b > h || (close && c - a < 1 && d - b < 1)) return false;
    ctx.beginPath();
    f.p.forEach(([x, z], i) => {
      const [mx, my] = toMap(x, z);
      if (i) ctx.lineTo(mx, my);
      else ctx.moveTo(mx, my);
    });
    if (close) ctx.closePath();
    return true;
  };
  const AREA: Record<string, string> = { water: '#a9d3e6', pool: '#a9d3e6', wetland: 'rgba(140, 190, 190, 0.35)', parking: 'rgba(167, 169, 172, 0.45)', tennis: 'rgba(38, 170, 165, 0.4)', court: 'rgba(38, 170, 165, 0.4)' };
  const { data } = region;
  for (const a of data.areas) {
    if (!path(a, true)) continue;
    ctx.fillStyle = AREA[a.k] ?? 'rgba(52, 158, 73, 0.24)';
    ctx.fill();
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  for (const r of data.roads) {
    if (!path(r, false)) continue;
    ctx.lineWidth = labels === 'mini' ? 1.5 : Math.max(px < 0.3 ? 0.9 : 1.6, r.w * px);
    ctx.stroke();
  }
  if (px > 0.22) {
    ctx.strokeStyle = 'rgba(200, 180, 142, 0.9)';
    for (const p of data.paths) {
      if (!path(p, false)) continue;
      ctx.lineWidth = labels === 'mini' ? 0.85 : Math.max(1, Math.min(6, p.w * px));
      ctx.stroke();
    }
  }
  for (const b of data.buildings) {
    if (OVERHEAD.has(b.k) || !path(b, true)) continue;
    ctx.fillStyle = b.c ? '#5f8fb4' : 'rgba(150, 156, 164, 0.45)';
    ctx.fill();
  }
  // The shuttle's loop. The streets are our inference, so it is drawn dashed
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = 'rgba(0, 69, 140, 0.55)';
  ctx.lineWidth = labels === 'mini' ? 1.2 : 2;
  if (path({ p: data.shuttle.route }, false)) ctx.stroke();
  ctx.setLineDash([]);
  if (labels === 'full' && px >= 0.9) {
    ctx.font = '700 11px "Barlow Semi Condensed", "Barlow", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    for (const b of data.buildings) {
      if (!b.c || !b.n) continue;
      const [x0, z0, x1, z1] = boxOf(b);
      const [mx, my] = toMap((x0 + x1) / 2, (z0 + z1) / 2);
      if (mx < 0 || my < 0 || mx > w || my > h) continue;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.strokeText(b.n, mx, my);
      ctx.fillStyle = '#0d2a4a';
      ctx.fillText(b.n, mx, my);
    }
  }
}

/** A shuttle van, seen from above. */
export function drawVan(ctx: CanvasRenderingContext2D, mx: number, my: number, yaw: number, s = 1) {
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(-yaw);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#00458c';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.rect(-3 * s, -5.5 * s, 6 * s, 11 * s);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** One pin, drawn at a fixed screen size. `yaw` turns a player's arrow the way they face. */
export function drawPin(ctx: CanvasRenderingContext2D, kind: PinKind, mx: number, my: number, r: number, done = false, yaw = 0) {
  if (kind === 'player') {
    drawPlayerArrow(ctx, mx, my, yaw, r / 6.5, PIN_COLORS.player);
    return;
  }
  ctx.fillStyle = done ? FOUND : PIN_COLORS[kind];
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, r * 0.3);
  ctx.beginPath();
  if (kind === 'stop') {
    ctx.rect(mx - r, my - r, r * 2, r * 2);
  } else if (kind === 'tradition') {
    ctx.rect(mx - r * 0.85, my - r * 0.85, r * 1.7, r * 1.7);
  } else if (kind === 'quest') {
    ctx.moveTo(mx, my - r * 1.25);
    ctx.lineTo(mx + r * 1.05, my);
    ctx.lineTo(mx, my + r * 1.25);
    ctx.lineTo(mx - r * 1.05, my);
    ctx.closePath();
  } else if (kind === 'hopper') {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r * 1.3 : r * 0.58;
      const x = mx + Math.cos(a) * rr;
      const y = my + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  } else {
    ctx.arc(mx, my, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  if (kind === 'stop') {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(r * 1.7)}px "Barlow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('S', mx, my + r * 0.1);
    ctx.textAlign = 'left';
  }
  if (kind === 'target') {
    // Bullseye: where the current quest wants you
    ctx.beginPath();
    ctx.arc(mx, my, r * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#1b1b1b';
    ctx.fill();
  }
}

/** A player's arrow, pointing the way they face (0 = north): orange for you, navy for everyone else. */
export function drawPlayerArrow(ctx: CanvasRenderingContext2D, mx: number, my: number, yaw: number, s = 1, color = '#f47920') {
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(-yaw);
  ctx.beginPath();
  ctx.moveTo(0, -6.5 * s);
  ctx.lineTo(4.6 * s, 5.2 * s);
  ctx.lineTo(0, 2.5 * s);
  ctx.lineTo(-4.6 * s, 5.2 * s);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6 * s;
  ctx.stroke();
  ctx.restore();
}

/**
 * The big campus map inside the Campus Guide: drag to move, pinch or scroll to zoom, tap a pin or
 * any spot to pick it, then "Go here" to travel. Nothing moves the player until that button.
 */
export class CampusMapView {
  public readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly pickEl: HTMLElement;
  private readonly pickShape: HTMLElement;
  private readonly pickName: HTMLElement;
  private readonly pickSub: HTMLElement;
  private readonly hintEl: HTMLElement;

  /** World point at the centre of the view, and canvas CSS pixels per metre. */
  private cx = 0;
  private cz = 0;
  private scale = 1;
  private minScale = 0.3;
  private readonly maxScale = 6;
  private cssW = 0;
  private cssH = 0;
  private fitted = false;

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private dragTravel = 0;
  private downTime = 0;
  private selection: MapSelection | null = null;
  private frame = 0;

  constructor(
    parent: HTMLElement,
    private readonly data: CampusData,
    private readonly cb: MapViewCallbacks,
    touch: boolean,
    private readonly region: Region | null = null
  ) {
    this.el = document.createElement('div');
    this.el.className = 'map-wrap';
    this.el.innerHTML = `
      <canvas class="map-canvas" aria-label="Campus map. Pick a place, then choose Go here."></canvas>
      <div class="map-zoom">
        <button data-z="in" aria-label="Zoom in">+</button>
        <button data-z="out" aria-label="Zoom out">−</button>
        <button data-z="me" aria-label="Centre on me"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="currentColor"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="currentColor" stroke-width="2"/></svg></button>
      </div>
      <div class="map-hint">${touch ? 'Drag to move · pinch to zoom · tap a place' : 'Drag to move · scroll to zoom · click a place'}</div>
      <div class="map-pick hidden" role="status">
        <span class="shape" aria-hidden="true"></span>
        <div class="map-pick-text"><b class="map-pick-name"></b><span class="map-pick-sub"></span></div>
        <button class="map-go">Go here</button>
      </div>`;
    parent.appendChild(this.el);

    this.canvas = this.el.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.pickEl = this.el.querySelector('.map-pick')!;
    this.pickShape = this.pickEl.querySelector('.shape')!;
    this.pickName = this.el.querySelector('.map-pick-name')!;
    this.pickSub = this.el.querySelector('.map-pick-sub')!;
    this.hintEl = this.el.querySelector('.map-hint')!;

    this.el.querySelector('.map-go')!.addEventListener('click', () => {
      if (this.selection) this.cb.onGo(this.selection);
    });
    this.el.querySelectorAll<HTMLElement>('[data-z]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.z === 'me') {
          const p = this.cb.player();
          this.cx = p.x;
          this.cz = p.z;
          this.clampView();
          this.requestDraw();
        } else {
          this.zoomAt(this.cssW / 2, this.cssH / 2, b.dataset.z === 'in' ? 1.6 : 1 / 1.6);
        }
      })
    );

    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.dragTravel = 0;
        this.downTime = performance.now();
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        this.dragTravel = 999; // a pinch is never a tap
      }
    });
    c.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.dragTravel += Math.abs(dx) + Math.abs(dy);
        this.cx -= dx / this.scale;
        this.cz -= dy / this.scale;
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const rect = c.getBoundingClientRect();
        if (this.pinchDist > 0) this.zoomAt((a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, d / this.pinchDist, false);
        this.pinchDist = d;
        // Two fingers also drag the map
        this.cx -= dx / 2 / this.scale;
        this.cz -= dy / 2 / this.scale;
      }
      this.clampView();
      this.requestDraw();
    });
    const end = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return;
      const wasTap = this.pointers.size === 1 && this.dragTravel < 10 && performance.now() - this.downTime < 600 && e.type === 'pointerup';
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
      if (wasTap) {
        const rect = c.getBoundingClientRect();
        this.pickAt(e.clientX - rect.left, e.clientY - rect.top);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = c.getBoundingClientRect();
        this.zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0016));
      },
      { passive: false }
    );

    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(this.el);
  }

  /** Call when the map becomes visible: sizes the canvas and, the first time, frames the campus around the player. */
  show(focus?: MapPin) {
    this.resize();
    const p = this.cb.player();
    if (!this.fitted && this.cssW > 0) {
      this.fitted = true;
      // About 320 m across: the O and its buildings fit, and you can still tell them apart
      this.scale = Math.max(this.minScale, Math.min(this.maxScale, Math.min(this.cssW, this.cssH) / 320));
      this.cx = p.x;
      this.cz = p.z;
    }
    if (focus) this.select(focus);
    else if (!this.selection) {
      this.cx = p.x;
      this.cz = p.z;
    }
    this.clampView();
    this.requestDraw();
  }

  /** Centre on a pin and select it (from a row in the guide lists). */
  select(pin: MapPin) {
    this.cx = pin.x;
    this.cz = pin.z;
    if (this.scale < 1.1) this.scale = Math.min(this.maxScale, 1.4);
    this.setSelection({ x: pin.x, z: pin.z, label: pin.label, sub: pin.sub, pin });
    this.clampView();
    this.requestDraw();
  }

  clearSelection() {
    this.setSelection(null);
    this.requestDraw();
  }

  /** Redraw (the player or the pins changed). Cheap to call every frame while visible. */
  refresh() {
    if (this.el.offsetParent !== null) this.requestDraw();
  }

  private resize() {
    const r = this.el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = r.width;
    this.cssH = r.height;
    const w = Math.round(r.width * dpr);
    const h = Math.round(r.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    // Zoomed all the way out, the whole modelled area fits
    const b = this.region?.data.world ?? this.data.bounds;
    this.minScale = Math.min(r.width / (b.maxX - b.minX), r.height / (b.maxZ - b.minZ));
    this.scale = Math.max(this.minScale, this.scale);
    this.clampView();
    this.requestDraw();
  }

  private zoomAt(sx: number, sy: number, factor: number, redraw = true) {
    const [wx, wz] = this.toWorld(sx, sy);
    this.scale = Math.max(this.minScale, Math.min(this.maxScale, this.scale * factor));
    // Keep the point under the fingers (or the cursor) where it was
    this.cx = wx - (sx - this.cssW / 2) / this.scale;
    this.cz = wz - (sy - this.cssH / 2) / this.scale;
    this.clampView();
    if (redraw) this.requestDraw();
  }

  private clampView() {
    const b = this.region?.data.world ?? this.data.bounds;
    const halfW = this.cssW / 2 / this.scale;
    const halfH = this.cssH / 2 / this.scale;
    const clampAxis = (v: number, lo: number, hi: number, half: number) => (hi - lo <= half * 2 ? (lo + hi) / 2 : Math.max(lo + half, Math.min(hi - half, v)));
    this.cx = clampAxis(this.cx, b.minX, b.maxX, halfW);
    this.cz = clampAxis(this.cz, b.minZ, b.maxZ, halfH);
  }

  private toScreen = (x: number, z: number): [number, number] => [
    (x - this.cx) * this.scale + this.cssW / 2,
    (z - this.cz) * this.scale + this.cssH / 2,
  ];

  private toWorld(sx: number, sy: number): [number, number] {
    return [this.cx + (sx - this.cssW / 2) / this.scale, this.cz + (sy - this.cssH / 2) / this.scale];
  }

  private pickAt(sx: number, sy: number) {
    // A pin under the finger wins (generous on touch); otherwise the bare spot
    let best: MapPin | null = null;
    let bestD = 26;
    for (const pin of this.cb.pins()) {
      const [px, py] = this.toScreen(pin.x, pin.z);
      const d = Math.hypot(px - sx, py - sy);
      if (d < bestD) {
        bestD = d;
        best = pin;
      }
    }
    if (best) {
      this.setSelection({ x: best.x, z: best.z, label: best.label, sub: best.sub, pin: best });
    } else {
      const [wx, wz] = this.toWorld(sx, sy);
      this.setSelection({ x: wx, z: wz, label: 'Dropped pin', sub: this.describeSpot(wx, wz) });
    }
    this.requestDraw();
  }

  /** "Near West Hall": the closest landmark to a bare spot. */
  private describeSpot(x: number, z: number): string {
    let name = 'Olin campus';
    let bestD = Infinity;
    for (const lm of this.data.landmarks) {
      const d = Math.hypot(lm.position[0] - x, lm.position[1] - z);
      if (d < bestD) {
        bestD = d;
        name = lm.shortName;
      }
    }
    if (bestD > 400) return 'Between campuses';
    return bestD < 12 ? `At ${name}` : `Near ${name}`;
  }

  private setSelection(sel: MapSelection | null) {
    this.selection = sel;
    this.pickEl.classList.toggle('hidden', !sel);
    this.hintEl.classList.toggle('hidden', !!sel);
    if (!sel) return;
    const p = this.cb.player();
    const dist = Math.round(Math.hypot(p.x - sel.x, p.z - sel.z));
    this.pickShape.className = `shape shape-${sel.pin ? sel.pin.kind : 'spot'}${sel.pin?.done ? ' done' : ''}`;
    this.pickName.textContent = sel.label;
    this.pickSub.textContent = `${sel.sub} · ${farText(dist)} away`;
  }

  private requestDraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw() {
    if (this.cssW < 4) return;
    const ctx = this.ctx;
    const dpr = this.canvas.width / this.cssW;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCampusBase(ctx, this.data, this.cssW, this.cssH, this.toScreen, this.scale, 'full', this.region);
    for (const v of this.cb.vans()) {
      const [vx, vy] = this.toScreen(v.x, v.z);
      drawVan(ctx, vx, vy, v.yaw);
    }

    const pins = this.cb.pins();
    const showNames = this.scale >= 1.35;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const pin of pins) {
      const [mx, my] = this.toScreen(pin.x, pin.z);
      if (mx < -20 || my < -20 || mx > this.cssW + 20 || my > this.cssH + 20) continue;
      const selected = this.selection?.pin?.id === pin.id;
      // A selected player keeps walking: "Go here" should go to where they are now
      if (selected && pin.kind === 'player') this.selection = { ...this.selection!, x: pin.x, z: pin.z, pin };
      if (selected) {
        ctx.beginPath();
        ctx.arc(mx, my, 15, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 69, 140, 0.16)';
        ctx.fill();
        ctx.strokeStyle = '#00458c';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      drawPin(ctx, pin.kind, mx, my, pin.kind === 'hopper' ? 5.5 : pin.kind === 'player' ? 7.5 : 6.5, pin.done, pin.yaw);
      if ((showNames && pin.kind !== 'hopper') || selected) {
        ctx.font = '700 12px "Barlow Semi Condensed", "Barlow", sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.strokeText(pin.label, mx + 11, my);
        ctx.fillStyle = '#0d2a4a';
        ctx.fillText(pin.label, mx + 11, my);
      }
    }

    // A dropped pin on a bare spot
    if (this.selection && !this.selection.pin) {
      const [mx, my] = this.toScreen(this.selection.x, this.selection.z);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.bezierCurveTo(mx - 11, my - 13, mx - 9, my - 27, mx, my - 27);
      ctx.bezierCurveTo(mx + 9, my - 27, mx + 11, my - 13, mx, my);
      ctx.fillStyle = '#00458c';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mx, my - 18, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // You are here: a halo so the arrow reads among the pins
    const p = this.cb.player();
    const [px, py] = this.toScreen(p.x, p.z);
    ctx.beginPath();
    ctx.arc(px, py, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(244, 121, 32, 0.2)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(244, 121, 32, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawPlayerArrow(ctx, px, py, p.yaw, 1.7);
  }
}
