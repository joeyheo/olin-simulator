import * as THREE from 'three';
import type { CampusGeo } from '../scene/geo';
import type { DynamicObstacle } from '../types';
import type { ShuttleRouteData } from '../scene/region';
import { Kit } from '../scene/lowpoly';
import { createSignTexture } from '../scene/textures';

/**
 * The BOW Shuttle between Wellesley, Olin and Babson.
 *
 * Real: the four stops, their order, and the timetable on the stop card (Babson and Wellesley publish both).
 * Inferred: the streets between stops (the quickest legal drive on OpenStreetMap), the exact kerbs, and the van itself
 * (no photo or description of it turned up, so it is a plain white one). Changed for play: one real van leaves about
 * every 30 minutes; here several share the loop so you wait a few minutes at most, and they run at all hours.
 *
 * Every van's position is a pure function of the shared clock, so all players in a room see the same vans without the
 * relay sending anything about them.
 */

export const VANS = 8;
const DWELL_S = 18;
const STEP_M = 3;
/** Comfortable pulling away, braking and cornering, m/s² */
const ACCEL = 1.3;
const LATERAL = 2.2;

export interface VanPose {
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  speed: number;
  /** Index into `calls` while stopped there, else -1 */
  atCall: number;
  /** Next call, and seconds until the van gets there */
  next: number;
  eta: number;
  /** Seconds until it leaves, while stopped */
  leavesIn: number;
}

/** The loop as a timetable: where a van is, `t` seconds into its round. No three.js scene in here, so tests can run it. */
export class ShuttleLine {
  public readonly calls: { stop: number; arrive: number; leave: number }[] = [];
  public readonly loop: number;
  public readonly length: number;
  private readonly px: number[] = [];
  private readonly py: number[] = [];
  private readonly pz: number[] = [];
  private readonly time: number[] = [];
  private readonly v: number[] = [];

  constructor(public readonly data: ShuttleRouteData, height: (x: number, z: number, from: number) => number) {
    const markAt = new Map(data.marks.map((m) => [m.at, m.stop]));
    const stopSample = new Map<number, number>();
    const free: number[] = [];
    // Even samples along the road, with every stop landing exactly on one
    for (let i = 0; i < data.route.length - 1; i++) {
      const a = data.route[i], b = data.route[i + 1];
      if (markAt.has(i)) stopSample.set(this.px.length, markAt.get(i)!);
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP_M));
      for (let k = 0; k < n; k++) {
        this.px.push(a[0] + ((b[0] - a[0]) * k) / n);
        this.pz.push(a[1] + ((b[1] - a[1]) * k) / n);
        free.push(data.speed[i]);
      }
    }
    const N = this.px.length;
    const d = this.px.map((x, i) => Math.hypot(this.px[(i + 1) % N] - x, this.pz[(i + 1) % N] - this.pz[i]));
    this.length = d.reduce((a, b) => a + b, 0);
    // Slow for corners, then make the speeds reachable from both sides
    const v = free.map((f, i) => {
      const h0 = this.heading(i - 2, i), h1 = this.heading(i, i + 2);
      const bend = Math.abs(wrap(h1 - h0));
      const r = bend > 0.02 ? (2 * STEP_M) / bend : Infinity;
      return stopSample.has(i) ? 0 : Math.max(2.4, Math.min(f, Math.sqrt(LATERAL * r)));
    });
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < N; i++) v[(i + 1) % N] = Math.min(v[(i + 1) % N], Math.sqrt(v[i] ** 2 + 2 * ACCEL * d[i]));
      for (let i = N - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % N] ** 2 + 2 * ACCEL * d[i]));
    }
    this.v = v;
    let t = 0;
    let y = height(this.px[0], this.pz[0], -Infinity);
    for (let i = 0; i < N; i++) {
      const stop = stopSample.get(i);
      if (stop !== undefined) {
        this.calls.push({ stop, arrive: t, leave: t + DWELL_S });
        t += DWELL_S;
      }
      this.time.push(t);
      y = height(this.px[i], this.pz[i], y + 0.6);
      this.py.push(y);
      t += d[i] / Math.max(0.6, (v[i] + v[(i + 1) % N]) / 2);
    }
    this.loop = t;
  }

  private heading(i: number, j: number): number {
    const N = this.px.length;
    const a = ((i % N) + N) % N, b = ((j % N) + N) % N;
    return Math.atan2(-(this.px[b] - this.px[a]), -(this.pz[b] - this.pz[a]));
  }

  /** `clock` in milliseconds, the same for everyone in a room. */
  pose(van: number, clock: number, out = {} as VanPose): VanPose {
    const T = this.loop;
    const t = (((clock / 1000 + (van * T) / VANS) % T) + T) % T;
    let lo = 0, hi = this.time.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.time[m] <= t) lo = m;
      else hi = m - 1;
    }
    const N = this.px.length;
    out.atCall = this.calls.findIndex((c) => t >= c.arrive && t < c.leave);
    let i = lo, k = 0;
    if (out.atCall >= 0) {
      const leave = this.calls[out.atCall].leave;
      i = this.time.findIndex((q) => q >= leave - 1e-6);
      if (i < 0) i = 0;
    } else {
      const t0 = this.time[i], t1 = i + 1 < N ? this.time[i + 1] : T;
      // A stop's dwell sits between two samples: the drive to it ends when the van arrives
      const call = this.calls.find((c) => Math.abs(c.leave - t1) < 1e-6);
      k = Math.min(1, (t - t0) / Math.max(1e-6, (call ? call.arrive : t1) - t0));
    }
    const j = (i + 1) % N;
    out.x = this.px[i] + (this.px[j] - this.px[i]) * k;
    out.z = this.pz[i] + (this.pz[j] - this.pz[i]) * k;
    out.y = this.py[i] + (this.py[j] - this.py[i]) * k;
    // Average over about a van's length, so it swings through corners instead of snapping
    const h0 = this.heading(i - 1, i + 1), h1 = this.heading(i, i + 2);
    out.yaw = h0 + wrap(h1 - h0) * k;
    const back = (i - 1 + N) % N, front = (i + 2) % N;
    out.pitch = Math.atan2(this.py[front] - this.py[back], 3 * STEP_M);
    out.speed = out.atCall >= 0 ? 0 : this.v[i] + (this.v[j] - this.v[i]) * k;
    const after = out.atCall >= 0 ? (out.atCall + 1) % this.calls.length : this.calls.findIndex((c) => c.arrive >= t);
    out.next = after < 0 ? 0 : after;
    out.eta = (this.calls[out.next].arrive - t + T) % T;
    out.leavesIn = out.atCall >= 0 ? this.calls[out.atCall].leave - t : 0;
    return out;
  }

  /** The soonest van at a stop: which one, and in how many seconds (0 if it is there now). */
  soonest(stop: number, clock: number): { van: number; wait: number } {
    let best = { van: 0, wait: Infinity };
    for (let van = 0; van < VANS; van++) {
      const t = (((clock / 1000 + (van * this.loop) / VANS) % this.loop) + this.loop) % this.loop;
      for (const c of this.calls) {
        if (c.stop !== stop) continue;
        const wait = t >= c.arrive && t < c.leave ? 0 : (c.arrive - t + this.loop) % this.loop;
        if (wait < best.wait) best = { van, wait };
      }
    }
    return best;
  }
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Seats in the van's own frame: x right, z back, y up from the road. Row by row behind the driver. */
export const SEATS: [number, number, number][] = [];
for (let row = 0; row < 4; row++) for (const x of [-0.62, -0.05, 0.62]) SEATS.push([x, 0.42, -0.95 + row * 0.95]);

export function seatPose(p: VanPose, seat: number): { x: number; y: number; z: number; yaw: number } {
  const [sx, sy, sz] = SEATS[seat % SEATS.length];
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return { x: p.x + sx * c + sz * s, y: p.y + sy - sz * Math.sin(p.pitch), z: p.z - sx * s + sz * c, yaw: p.yaw };
}

// ---- the published timetable: departures from the Wellesley campus center, from Babson's 2025-26 schedule PDF ----
// Left out because the sources disagree: a 12:10 trip in place of 12:40 (a Wellesley page seen only in search results)
// and which two weeknights have trips after 21:10.

const WEEKDAY = ['7:40', '8:10', '8:40', '9:10', '9:40', '10:40', '11:10', '11:40', '12:40', '13:40', '14:10', '14:40', '15:10', '16:10', '16:40', '17:10', '17:40', '18:10', '18:40', '19:40', '20:10', '20:40', '21:10'];
const SATURDAY = ['15:10', '15:40', '16:10', '16:40', '17:10', '17:40', '18:10', '18:40', '20:10', '20:40', '21:10', '21:40', '22:10', '22:40', '23:10', '23:40'];
/** Minutes after leaving the Wellesley campus center, by stop. Founders is served again on the way back, at 25. */
const OFFSET = [0, 2, 12, 15];

/** "Next real departure" at a stop, going by the posted timetable and the clock in Massachusetts. */
export function nextRealDeparture(stop: number, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
  const day = get('weekday');
  if (day === 'Sun') return 'No service on Sundays';
  const mins = Number(get('hour')) * 60 + Number(get('minute'));
  for (const d of day === 'Sat' ? SATURDAY : WEEKDAY) {
    const [h, m] = d.split(':').map(Number);
    const at = h * 60 + m + OFFSET[stop];
    if (at >= mins) return `${((Math.floor(at / 60) + 11) % 12) + 1}:${String(at % 60).padStart(2, '0')} ${at >= 720 && at < 1440 ? 'pm' : 'am'} today`;
  }
  return 'No more listed today';
}

// ---- drawing ----

export class Shuttle {
  public readonly group = new THREE.Group();
  public readonly line: ShuttleLine;
  /** Where to wait at each stop */
  public readonly waits: { x: number; z: number; yaw: number }[] = [];
  private readonly vans: { root: THREE.Group; lights: THREE.MeshBasicMaterial }[] = [];
  private readonly poses: VanPose[] = [];
  /** The room's clock minus ours, ms (0 when playing alone) */
  public clockOffset = 0;

  constructor(private readonly geo: CampusGeo, data: ShuttleRouteData) {
    this.line = new ShuttleLine(data, (x, z, from) => geo.getDriveHeight(x, z, from));
    const body = buildVan();
    for (let i = 0; i < VANS; i++) {
      const root = new THREE.Group();
      root.rotation.order = 'YXZ';
      const lights = new THREE.MeshBasicMaterial({ vertexColors: true });
      root.add(new THREE.Mesh(body.solid, body.material), new THREE.Mesh(body.glass, body.glassMaterial), new THREE.Mesh(body.lights, lights));
      root.children[0].castShadow = true;
      this.group.add(root);
      this.vans.push({ root, lights });
      this.poses.push({} as VanPose);
    }
    data.stops.forEach((s, i) => {
      // The kerb is our estimate: beside the road, on the side the published stop is on
      const mark = data.route[data.marks.find((m) => m.stop === i)!.at];
      let dx = s.at[0] - mark[0], dz = s.at[1] - mark[1];
      const L = Math.hypot(dx, dz);
      if (L < 0.5) [dx, dz] = [1, 0];
      else [dx, dz] = [dx / L, dz / L];
      const spot = geo.resolveCollisions(mark[0] + dx * 5.4, mark[1] + dz * 5.4, 0.8);
      this.waits.push({ x: spot.x, z: spot.z, yaw: Math.atan2(dx, dz) });
      this.group.add(this.buildStop(s.short, spot.x + dx * 1.2, spot.z + dz * 1.2, Math.atan2(-dx, -dz)));
    });
    this.update();
  }

  get clock(): number {
    return Date.now() + this.clockOffset;
  }

  update() {
    const now = this.clock;
    this.vans.forEach((v, i) => {
      const p = this.line.pose(i, now, this.poses[i]);
      v.root.position.set(p.x, p.y + 0.06, p.z);
      v.root.rotation.set(p.pitch, p.yaw, 0);
    });
  }

  pose(van: number): VanPose {
    return this.poses[van];
  }

  get positions(): readonly VanPose[] {
    return this.poses;
  }

  /** Two circles for each van close by, so nobody walks through one. */
  obstacles(x: number, z: number): DynamicObstacle[] {
    const out: DynamicObstacle[] = [];
    for (const p of this.poses) {
      if (Math.hypot(p.x - x, p.z - z) > 12) continue;
      for (const k of [-1.7, 0, 1.7]) out.push({ x: p.x + Math.sin(p.yaw) * k, z: p.z + Math.cos(p.yaw) * k, radius: 1.25, topY: p.y + 2.3 });
    }
    return out;
  }

  /** The seat named by a multiplayer place, "bus:<van>:<seat>", right now. */
  seatAt(place: string): { x: number; y: number; z: number; yaw: number } | null {
    const m = /^bus:(\d+):(\d+)$/.exec(place);
    if (!m || +m[1] >= VANS) return null;
    return seatPose(this.poses[+m[1]], +m[2]);
  }

  /** The stop whose sign the player is standing at, or -1. */
  stopAt(x: number, z: number): number {
    return this.waits.findIndex((w) => Math.hypot(w.x - x, w.z - z) < 7);
  }

  /** A van standing within reach of the player, or -1. */
  boardable(x: number, z: number): number {
    return this.poses.findIndex((p) => p.atCall >= 0 && Math.hypot(p.x - x, p.z - z) < 8);
  }

  private buildStop(name: string, x: number, z: number, yaw: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, this.geo.getElevation(x, z), z);
    g.rotation.y = yaw;
    const k = new Kit(true);
    k.post(0, 0, 0, 0.05, 2.5, '#5b6066');
    const post = k.mesh();
    const tex = createSignTexture('BOW Shuttle', name, '#ffc20e');
    tex.userData.keepSize = true;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.53), mat);
    sign.position.set(0, 2.35, 0.07);
    const back = new THREE.Mesh(sign.geometry, mat);
    back.position.set(0, 2.35, -0.07);
    back.rotation.y = Math.PI;
    g.add(post, sign, back);
    return g;
  }
}

/** A 15-seat van, facing -z, wheels on the ground. White because nothing public shows the real one. */
function buildVan() {
  const k = new Kit(true), glass = new Kit(true), lights = new Kit(false);
  const W = 2.05, L = 6.1, white = '#f1f1ec', dark = '#2c3136';
  k.block(0, 0.34, 0, W, 0.12, L, dark);
  for (const s of [-1, 1]) {
    k.block(s * (W / 2 - 0.05), 0.4, 0.35, 0.1, 0.85, L - 0.7, white);
    for (const z of [-1.75, -0.55, 0.65, 1.85, 3.0]) k.block(s * (W / 2 - 0.05), 1.25, z, 0.1, 0.8, 0.12, white);
    glass.box(s * (W / 2 - 0.05), 1.65, 0.65, 0.03, 0.8, L - 1.4, '#ffffff');
    k.block(s * (W / 2 - 0.02), 0.86, 0.35, 0.1, 0.09, L - 0.7, '#7a8288');
    for (const z of [-1.95, 1.95]) k.tube([s * (W / 2 - 0.22), 0.36, z], [s * (W / 2 + 0.02), 0.36, z], 0.36, 0.36, 10, dark);
    lights.box(s * 0.75, 0.82, -3.06, 0.34, 0.2, 0.05, '#fff6d8');
    lights.box(s * 0.85, 0.95, 3.07, 0.2, 0.34, 0.05, '#d33a2e');
  }
  k.block(0, 2.05, 0.35, W, 0.14, L - 0.7, white);
  k.block(0, 0.4, 3.0, W, 0.85, 0.1, white);
  glass.box(0, 1.65, 3.0, W - 0.2, 0.8, 0.03, '#ffffff');
  // Bonnet and windscreen
  k.block(0, 0.4, -2.72, W, 0.72, 0.68, white);
  glass.quad([-W / 2 + 0.08, 1.12, -2.72], [W / 2 - 0.08, 1.12, -2.72], [W / 2 - 0.08, 2.05, -2.0], [-W / 2 + 0.08, 2.05, -2.0], '#ffffff');
  for (const [x, y, z] of [...SEATS, [-0.5, 0.42, -1.95] as const]) {
    k.block(x, y, z, 0.5, 0.42, 0.5, '#4a5a6b');
    k.block(x, y + 0.4, z + 0.24, 0.5, 0.6, 0.1, '#3f4d5c');
  }
  const mesh = k.mesh();
  return {
    solid: mesh.geometry, material: mesh.material as THREE.Material,
    glass: glass.geometry(), glassMaterial: new THREE.MeshBasicMaterial({ color: '#9ec4d3', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    lights: lights.geometry(),
  };
}
