import * as THREE from 'three';
import type { Vec2 } from '../types';
import type { IndoorPlan } from '../ui/hud';
import { INTERIORS, type RoomKind } from '../data/interiors';
import { OLIN_PLANS } from '../data/olinPlans';
import { buildCharacter, characterMaterial, poseIdle, poseSeated, poseWalk, randomLook, type CharacterRig } from '../gameplay/characters';
import { mulberry32, pointInPolygon } from './geo';
import { C, EVIDENCE_LABEL, FLOOR, furnishRoom } from './interior';
import { dressRoom, hasOwnFurniture, roomLook, stageDepth } from './olinRooms';
import { Kit } from './lowpoly';
import { DOOR_H, OlinLayout, STAIR, flightSides, reachGlass, laneOf, type InsideInfo, type LaidRoom } from './olinLayout';

/**
 * The rooms of Olin's own buildings, standing where they really stand behind see-through glass: you see in from the
 * O, people inside see out, and walking through the door doesn't swap the world. Every building is a handful of
 * meshes (walls and furniture, lamps, inner glass, signs, people), drawn only when it is near enough to look into.
 */

const SEE_M = 250;
const PEOPLE_M = 150;
const WALL_TONE: Record<string, string> = { '42527176': '#cbb478', '42527177': '#e4e2da' };
const SPARSE = new Set<RoomKind>(['bedroom', 'service', 'laundry']);

interface Person { x: number; y: number; z: number; yaw: number; pose: 'sit' | 'stand' }
interface Sign { title: string; sub: string; x: number; y: number; z: number; yaw: number; w: number }

export class OlinBuilding {
  readonly group = new THREE.Group();
  readonly people = new THREE.Group();
  readonly plans: IndoorPlan[];
  readonly centre: Vec2;
  readonly radius: number;
  private readonly k = new Kit(true);
  private readonly glow = new Kit(false);
  private readonly glass = new Kit(true);
  private readonly crowd: Person[] = [];
  private readonly signs: Sign[] = [];
  private readonly rng: () => number;

  constructor(readonly layout: OlinLayout, mats: Mats) {
    const { info, plan } = layout;
    const xs = info.outline.map((p) => p[0]), zs = info.outline.map((p) => p[1]);
    this.centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    this.radius = Math.hypot(Math.max(...xs) - this.centre[0], Math.max(...zs) - this.centre[1]);
    this.rng = mulberry32(Number(plan.id.slice(-6)));
    layout.floors.forEach((_, i) => this.buildFloor(i));
    if (plan.flights) plan.flights.forEach((_, i) => this.buildOwnFlight(i));
    else if (plan.stair) for (let i = 0; i + 1 < layout.floors.length; i++) this.buildFlight(i);
    layout.index();

    this.group.name = `Inside ${layout.spec.name}`;
    this.group.add(new THREE.Mesh(this.k.geometry(), mats.room), new THREE.Mesh(this.glow.geometry(), mats.lamp), signMesh(this.signs));
    if (!this.glass.empty) {
      const m = new THREE.Mesh(this.glass.geometry(), mats.glass);
      m.renderOrder = 1;
      this.group.add(m);
    }
    if (this.crowd.length) this.people.add(new THREE.Mesh(bakeCrowd(this.crowd, this.rng), mats.people));
    this.group.add(this.people);
    this.plans = layout.floors.map((f, i) => ({
      title: `${layout.spec.floors[i].label} (sketch)`,
      floor: layout.spec.floors[i].label.toLowerCase(),
      minX: Math.min(...xs) - 1, maxX: Math.max(...xs) + 1, minZ: Math.min(...zs) - 1, maxZ: Math.max(...zs) + 1,
      draw: (ctx, toMap) => this.drawPlan(ctx, toMap, i),
    }));
  }

  // ---------------------------------------------------------------- shell

  private flat(kit: Kit, outline: Vec2[], holes: Vec2[][], y: number, color: string, up: boolean) {
    const v = (p: Vec2) => new THREE.Vector2(p[0], p[1]);
    const inside = holes.filter((h) => h.every((p) => pointInPolygon(p[0], p[1], outline)));
    const all = [...outline, ...inside.flat()];
    const contour = outline.map(v);
    for (const t of THREE.ShapeUtils.triangulateShape(contour, inside.map((h) => h.map(v)))) {
      let [a, b, c] = t.map((i) => [all[i][0], y, all[i][1]]);
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (ny > 0 !== up) [b, c] = [c, b];
      kit.quad(a, b, c, c, color);
    }
  }

  private upright(a: Vec2, b: Vec2, y0: number, y1: number, thick: number, color: string, kit = this.k) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    if (L < 0.02 || y1 - y0 < 0.02) return;
    kit.place((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, Math.atan2(-dz, dx));
    kit.box(0, (y0 + y1) / 2, 0, L, y1 - y0, thick, color, 'bottom');
    kit.place();
  }

  private buildFloor(level: number) {
    const { layout, k, glow } = this;
    const { plan, spec } = layout;
    const f = layout.floors[level], next = layout.floors[level + 1];
    const y = f.y, top = y + f.h;
    const tone = WALL_TONE[plan.id] ?? C.wall;
    // The Academic Center's glass curves; its floor has to reach it
    this.flat(k, reachGlass(plan.id, f.outline), f.holes, y, plan.carpet, true);
    this.flat(k, next ? next.outline : f.outline, next ? next.holes : [], top, C.ceiling, false);
    // The edge of the floor above, round its openings
    for (const h of next?.holes ?? []) h.forEach((a, i) => this.upright(a, h[(i + 1) % h.length], top, next.y, 0.06, '#e9e6de'));

    // A partition stops just inside the outside wall: ends level with the brick show through it as pale lines
    const inset = (p: Vec2, q: Vec2): Vec2 => {
      const near = f.outline.some((a, i) => {
        const b = f.outline[(i + 1) % f.outline.length], ex = b[0] - a[0], ez = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / (ex * ex + ez * ez)));
        return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ez * t) < 0.12;
      });
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return near && L > 0.5 ? [p[0] + ((q[0] - p[0]) / L) * 0.15, p[1] + ((q[1] - p[1]) / L) * 0.15] : p;
    };
    for (const seg of f.segs) {
      const s = seg.kind === 'wall' ? { ...seg, a: inset(seg.a, seg.b), b: inset(seg.b, seg.a) } : seg;
      if (s.kind === 'wall') {
        this.upright(s.a, s.b, y, y + 0.12, 0.15, '#5a5f63');
        this.upright(s.a, s.b, y + 0.12, top, 0.12, s.tone ?? tone);
      } else if (s.kind === 'guard') this.balusters([...s.a, y], [...s.b, y]);
      else if (s.kind === 'glass') {
        this.upright(s.a, s.b, y, y + 0.1, 0.1, C.dark);
        this.upright(s.a, s.b, y + 2.4, top, 0.12, tone);
        this.upright(s.a, s.b, y + 2.34, y + 2.4, 0.1, C.dark);
        this.pane(s.a, s.b, y + 0.1, y + 2.34);
      } else if (s.kind === 'rail') {
        this.upright(s.a, s.b, y + 1, y + 1.05, 0.06, C.steel);
        this.pane(s.a, s.b, y + 0.06, y + 1);
      }
    }
    for (const d of f.doorways) {
      this.upright(d.a, d.b, y + DOOR_H, top, 0.12, tone);
      for (const p of [d.a, d.b]) k.block(p[0], y, p[1], 0.09, DOOR_H, 0.09, C.dark);
    }

    for (const r of f.rooms) this.buildRoom(r, level, f.h);
    // Lamps down the corridors
    for (const w of f.walks) for (let i = 0; i + 1 < w.length; i++) {
      const L = Math.hypot(w[i + 1][0] - w[i][0], w[i + 1][1] - w[i][1]);
      const n = Math.max(1, Math.round(L / 4.5));
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n, x = w[i][0] + (w[i + 1][0] - w[i][0]) * t, z = w[i][1] + (w[i + 1][1] - w[i][1]) * t;
        if (next?.holes.some((h) => pointInPolygon(x, z, h))) continue;
        glow.place(x, top - 0.05, z, Math.atan2(-(w[i + 1][1] - w[i][1]), w[i + 1][0] - w[i][0]));
        glow.box(0, 0, 0, 1.3, 0.04, 0.3, C.light);
        glow.place();
      }
    }
    // Which floor this is, at the head of the stairs
    if (plan.flights) {
      const up = plan.flights[level], own = up ?? plan.flights[level - 1];
      const [end, before] = up ? [own.path[own.path.length - 1], own.path[own.path.length - 2]] : [own.path[0], own.path[1]];
      const L = Math.hypot(end[0] - before[0], end[1] - before[1]), dx = (end[0] - before[0]) / L, dz = (end[1] - before[1]) / L;
      this.signs.push({ title: spec.floors[level].label, sub: spec.name, x: end[0] + dx * 0.06, y: y + 1.5, z: end[1] + dz * 0.06, yaw: Math.atan2(dx, dz), w: 1.25 });
    } else if (plan.stair) {
      const p = layout.stairWorld(0, (level < layout.floors.length - 1 ? -laneOf(level) : laneOf(level - 1)) * -(STAIR.run / 2 + 0.03));
      this.signs.push({ title: spec.floors[level].label, sub: spec.name, x: p[0], y: y + 1.5, z: p[1], yaw: (plan.stair.yaw * Math.PI) / 180, w: 1.5 });
    }
  }

  private pane(a: Vec2, b: Vec2, y0: number, y1: number) {
    this.glass.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], '#ffffff');
  }

  private buildRoom(r: LaidRoom, level: number, h: number) {
    const { layout, k, glow, rng } = this;
    const y = layout.floors[level].y;
    const kind = r.spec.kind;
    const ground = roomLook(layout.plan.id, r.spec)?.floor;
    if (!r.open || ground) this.flat(k, r.poly, [], y + 0.02, ground ?? FLOOR[kind] ?? layout.plan.carpet, true);
    const doubleHeight = layout.floors[level + 1]?.holes.some((q) => pointInPolygon(...middle(r), q)) ?? false;
    const tall = doubleHeight ? layout.floors[level + 1].y + layout.floors[level + 1].h - y : h;

    k.place(r.x, y + 0.02, r.z, r.yaw);
    glow.place(r.x, y + 0.02, r.z, r.yaw);
    const seats: Person[] = [];
    const seat = (x: number, z: number, yaw: number) => seats.push({ x: r.x + x * Math.cos(r.yaw) + z * Math.sin(r.yaw), y: y + 0.02, z: r.z - x * Math.sin(r.yaw) + z * Math.cos(r.yaw), yaw: yaw + r.yaw, pose: 'sit' });
    const own = hasOwnFurniture(layout.plan.id, r);
    if (!own && (r.spec.src || r.open || kind !== 'service'))
      furnishRoom({ spec: r.spec, x0: -r.w / 2, x1: r.w / 2, z0: 0, z1: r.d - stageDepth(layout.plan.id, r), h: Math.min(tall, 9), door: [r.open ? r.w : r.doorV, 0], side: 1 }, false, {
        k, glow, look: roomLook(layout.plan.id, r.spec) ?? undefined, accent: kind === 'dining' ? '#cfcb86' : '#4f7f96',
        solid: (x0, x1, z0, z1, top) => top > 0.15 && layout.addBox(level, r, x0, x1, z0, z1, top),
        seat,
      });
    dressRoom({ k, glow, seat, solid: (x0, x1, z0, z1, top) => layout.addBox(level, r, x0, x1, z0, z1, top) }, layout.plan.id, r, tall);
    if (kind === 'dining') this.coffers(r, tall);
    else if (!own) {
      const nu = Math.max(1, Math.round(r.d / 5)), nv = Math.max(1, Math.round(r.w / 5));
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) glow.box(((j + 0.5) / nv - 0.5) * r.w, tall - 0.08, ((i + 0.5) / nu) * r.d, 1.3, 0.04, 0.4, C.light);
    }
    k.place();
    glow.place();

    if (!SPARSE.has(kind)) {
      const share = kind === 'dining' ? 0.3 : kind === 'lounge' || kind === 'library' ? 0.3 : 0.2;
      for (const s of seats) if (rng() < share) this.crowd.push(s);
      // Someone on their feet at a bench or a counter
      if (['shop', 'lab', 'studio', 'kitchen', 'lobby', 'gallery'].includes(kind)) for (let i = 0; i < 3; i++) {
        const u = 1 + rng() * (r.d - 2), v = (rng() - 0.5) * (r.w - 1.6);
        const x = r.x + v * Math.cos(r.yaw) + u * Math.sin(r.yaw), z = r.z - v * Math.sin(r.yaw) + u * Math.cos(r.yaw);
        const boxes = layout.floors[level].boxes;
        const clear = boxes.every((o) => {
          const dx = x - o.x, dz = z - o.z, lx = dx * o.cs - dz * o.sn, lz = dx * o.sn + dz * o.cs;
          return lx < o.x0 - 0.35 || lx > o.x1 + 0.35 || lz < o.z0 - 0.35 || lz > o.z1 + 0.35;
        });
        if (clear) this.crowd.push({ x, y: y + 0.02, z, yaw: rng() * 6.28, pose: 'stand' });
      }
    }
    if (kind === 'bedroom' || (!r.spec.src && r.spec.name !== 'Entry drum')) return;
    const nx = Math.sin(r.yaw), nz = Math.cos(r.yaw);
    const sub = `${EVIDENCE_LABEL[r.spec.ev]} · position is a sketch`;
    if (r.open) this.signs.push({ title: r.spec.name, sub, x: r.x + (nx * r.d) / 2, y: y + Math.min(2.75, h - 0.35), z: r.z + (nz * r.d) / 2, yaw: r.yaw + Math.PI, w: 1.9 });
    else this.signs.push({ title: r.spec.name, sub, x: r.door[0] + nx * 0.6, y: y + DOOR_H + 0.26, z: r.door[1] + nz * 0.6, yaw: r.yaw + Math.PI, w: Math.min(1.9, r.w - 0.3) });
  }

  /** The dining hall's coffered wood ceiling with glowing square panels, and its square white columns (photographs). */
  private coffers(r: LaidRoom, tall: number) {
    const { k, glow } = this;
    const step = 2.4, nu = Math.floor(r.d / step), nv = Math.floor(r.w / step);
    const u0 = (r.d - nu * step) / 2, v0 = (-nv * step) / 2, y = tall - 0.5;
    for (let i = 0; i <= nu; i++) k.box(0, y + 0.2, u0 + i * step, nv * step, 0.4, 0.22, C.wood);
    for (let j = 0; j <= nv; j++) k.box(v0 + j * step, y + 0.2, r.d / 2, 0.22, 0.4, nu * step, C.wood);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) glow.box(v0 + (j + 0.5) * step, y + 0.34, u0 + (i + 0.5) * step, 1.3, 0.04, 1.3, (i + j) % 2 ? C.light : '#efe3c2');
  }

  private buildFlight(level: number) {
    const { layout, k } = this;
    const y0 = layout.floors[level].y, y1 = layout.floors[level + 1].y;
    const lane = laneOf(level), n = Math.round((y1 - y0) / 0.175);
    const [x, z] = layout.stairWorld(0, 0);
    k.place(x, 0, z, (layout.plan.stair!.yaw * Math.PI) / 180);
    const R = STAIR.run / 2, tread = STAIR.run / n, cx = (lane * STAIR.lane) / 2;
    for (let i = 0; i < n; i++) {
      const y = y0 + ((i + 1) * (y1 - y0)) / n;
      k.box(cx, y - 0.1, lane * (R - (i + 0.5) * tread), STAIR.lane - 0.06, 0.2, tread + 0.02, i % 2 ? '#b8b2a4' : '#c4beb0');
    }
    // Side plates and handrails, parallel to the flight
    for (const sx of [0.03, STAIR.lane - 0.03]) {
      const X = lane * sx, a = lane * R, b = -lane * R;
      for (const [lo, hi, col] of [[-0.3, 0.06, C.dark], [0.95, 1.01, C.steel]] as const)
        for (const o of [-0.02, 0.02]) {
          const q: number[][] = [[X + o, y0 + lo, a], [X + o, y1 + lo, b], [X + o, y1 + hi, b], [X + o, y0 + hi, a]];
          if ((o > 0) === lane > 0) q.reverse();
          k.quad(q[0], q[1], q[2], q[3], col);
        }
    }
    k.place();
  }

  /** White balusters under a maple rail, level or up a flight (photographs of West Hall). Points are [x, z, height underfoot]. */
  private balusters(a: number[], b: number[]) {
    const { k } = this, dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), n = Math.max(1, Math.round(L / 0.16));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      k.block(a[0] + dx * t, a[2] + (b[2] - a[2]) * t, a[1] + dz * t, 0.025, 0.95, 0.025, '#f1efe8');
    }
    this.slope(a, b, 0.93, 1.0, 0.06, '#c08f55');
  }

  /** A bar along a slope, `lo` to `hi` above it. */
  private slope(a: number[], b: number[], lo: number, hi: number, thick: number, colour: string) {
    const { k } = this, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.02) return;
    const nx = ((b[1] - a[1]) / L) * (thick / 2), nz = (-(b[0] - a[0]) / L) * (thick / 2);
    const p = (q: number[], s: number, y: number) => [q[0] + nx * s, q[2] + y, q[1] + nz * s];
    for (const s of [1, -1]) {
      const q = [p(a, s, lo), p(b, s, lo), p(b, s, hi), p(a, s, hi)];
      if (s < 0) q.reverse();
      k.quad(q[0], q[1], q[2], q[3], colour);
    }
    k.quad(p(a, 1, hi), p(b, 1, hi), p(b, -1, hi), p(a, -1, hi), colour);
    k.quad(p(a, -1, lo), p(b, -1, lo), p(b, 1, lo), p(a, 1, lo), colour);
  }

  /** A flight at its own place: dark carpet with maple nosings. The curved one hides a mural of planets underneath. */
  private buildOwnFlight(level: number) {
    const { layout, k } = this;
    const own = layout.plan.flights![level], y0 = layout.floors[level].y, y1 = layout.floors[level + 1].y;
    const { path } = own, lengths = path.slice(1).map((b, i) => Math.hypot(b[0] - path[i][0], b[1] - path[i][1]));
    const total = lengths.reduce((s, l) => s + l, 0), n = Math.round((y1 - y0) / 0.175);
    const [left, right] = flightSides(own);
    /** A point `t` of the way up, on an edge or the middle line */
    const at = (line: Vec2[], t: number): Vec2 => {
      let s = t * total, i = 0;
      while (i < lengths.length - 1 && s > lengths[i]) s -= lengths[i++];
      const f = Math.min(1, s / lengths[i]);
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f];
    };
    const quad = (a: number[], b: number[], c: number[], d: number[], col: string) => { k.quad(a, b, c, d, col); k.quad(d, c, b, a, col); };
    for (let i = 0; i < n; i++) {
      const y = y0 + ((i + 1) * (y1 - y0)) / n, r = (y1 - y0) / n;
      const [a, b, c, d] = [at(left, i / n), at(right, i / n), at(right, (i + 1) / n), at(left, (i + 1) / n)];
      const v = (p: Vec2, h: number) => [p[0], h, p[1]];
      quad(v(a, y), v(b, y), v(c, y), v(d, y), i % 2 ? '#39404f' : '#3e4656');
      quad(v(a, y - r), v(b, y - r), v(b, y), v(a, y), '#454d5e');
      // The nosing stands a little proud of the step
      const [na, nb] = [d, c].map((q, j): Vec2 => { const o = j ? b : a, L = Math.hypot(q[0] - o[0], q[1] - o[1]); return [o[0] - ((q[0] - o[0]) / L) * 0.02, o[1] - ((q[1] - o[1]) / L) * 0.02]; });
      quad(v(na, y - 0.04), v(nb, y - 0.04), v(nb, y + 0.012), v(na, y + 0.012), '#c08f55');
      quad(v(na, y + 0.012), v(nb, y + 0.012), v(b, y + 0.012), v(a, y + 0.012), '#c08f55');
      // Plaster underneath
      quad(v(a, y - r - 0.12), v(b, y - r - 0.12), v(c, y - 0.12), v(d, y - 0.12), '#e9e6dc');
    }
    const curved = path.length > 2;
    [left, right].forEach((line, s) => {
      const m = path.length > 2 ? 14 : 8;
      for (let i = 0; i < m; i++) {
        const t0 = i / m, t1 = (i + 1) / m, a = at(line, t0), b = at(line, t1);
        const A = [...a, y0 + (y1 - y0) * t0], B = [...b, y0 + (y1 - y0) * t1];
        this.slope(A, B, -0.16, 0.2, 0.05, '#d9b27c');
        this.balusters(A, B);
        // The room side of the curved flight is closed in below
        if (curved && s === MURAL_SIDE && t0 > 0.12) quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], B[2] - 0.12, b[1]], [a[0], A[2] - 0.12, a[1]], '#1c1f26');
      }
    });
    if (!curved) return;
    const line = s0(left, right);
    for (const [t, h, r, col] of [[0.38, 0.55, 0.14, '#c9793c'], [0.5, 0.85, 0.24, '#d9b25a'], [0.63, 0.6, 0.16, '#4f86b8'], [0.7, 1.45, 0.3, '#b9543f'], [0.82, 0.8, 0.22, '#7fb0a0'], [0.9, 1.7, 0.36, '#d8c79a'], [0.93, 0.5, 0.12, '#9a86b8']] as const) {
      const a = at(line, t - 0.01), b = at(line, t + 0.01), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, mid = at(path, t), c = at(line, t);
      const ox = Math.sign((c[0] - mid[0]) * uz - (c[1] - mid[1]) * ux) || 1;
      const p = (q: number) => [c[0] + uz * ox * 0.03 + ux * r * Math.cos(q), y0 + h + r * Math.sin(q), c[1] - ux * ox * 0.03 + uz * r * Math.cos(q)];
      for (let i = 0; i < 12; i += 2) quad(p(0), p((i * Math.PI) / 6), p(((i + 1) * Math.PI) / 6), p(((i + 2) * Math.PI) / 6), col);
    }
  }

  // ---------------------------------------------------------------- map

  private drawPlan(ctx: CanvasRenderingContext2D, toMap: (x: number, z: number) => [number, number], level: number) {
    const f = this.layout.floors[level];
    const path = (p: Vec2[]) => {
      ctx.beginPath();
      p.forEach((q, i) => (i ? ctx.lineTo(...toMap(q[0], q[1])) : ctx.moveTo(...toMap(q[0], q[1]))));
      ctx.closePath();
    };
    ctx.strokeStyle = '#00458c';
    path(f.outline);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    const TINT = { documented: '#cfe6f5', reported: '#fbe6c4', inferred: '#e6e2da', unverified: '#f3cfc6' };
    ctx.lineWidth = 0.75;
    for (const r of f.rooms) {
      path(r.poly);
      ctx.fillStyle = TINT[r.spec.ev];
      ctx.fill();
      if (!r.open) ctx.stroke();
    }
    ctx.fillStyle = '#9aa7b2';
    for (const h of f.holes) path(h), ctx.fill();
    ctx.lineWidth = 1.5;
    path(f.outline);
    ctx.stroke();
  }
}

/** Which edge of West Hall's curved flight faces the room (0 the first, 1 the second) */
const MURAL_SIDE = 0;
const s0 = (left: Vec2[], right: Vec2[]) => (MURAL_SIDE ? right : left);
const middle = (r: LaidRoom): Vec2 => [r.x + (Math.sin(r.yaw) * r.d) / 2, r.z + (Math.cos(r.yaw) * r.d) / 2];

interface Mats { room: THREE.MeshBasicMaterial; lamp: THREE.MeshBasicMaterial; glass: THREE.MeshBasicMaterial; people: THREE.MeshBasicMaterial }

/** Everyone in a building in one mesh: posed once, light baked into the colours like the rooms round them. */
function bakeCrowd(crowd: Person[], rng: () => number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], uv: number[] = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  const light = new THREE.Vector3(0.38, 0.86, 0.34).normalize();
  crowd.forEach((p, i) => {
    const rig = buildCharacter({ ...randomLook(rng), pack: null }, { simple: true, castShadow: false });
    if (p.pose === 'sit') poseSeated(rig, 0);
    else poseIdle(rig, i * 1.7, i);
    rig.root.position.set(p.x, p.y - (p.pose === 'sit' ? 0.26 : 0), p.z);
    rig.root.rotation.y = p.yaw;
    rig.root.updateMatrixWorld(true);
    rig.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry, P = g.attributes.position, N = g.attributes.normal, K = g.attributes.color, U = g.attributes.uv, ix = g.index;
      nm.getNormalMatrix(m.matrixWorld);
      for (let j = 0, c = ix ? ix.count : P.count; j < c; j++) {
        const q = ix ? ix.getX(j) : j;
        v.fromBufferAttribute(P, q).applyMatrix4(m.matrixWorld);
        n.fromBufferAttribute(N, q).applyMatrix3(nm).normalize();
        const s = 0.62 + 0.38 * Math.max(0, n.dot(light));
        pos.push(v.x, v.y, v.z);
        col.push(K.getX(q) * s, K.getY(q) * s, K.getZ(q) * s);
        uv.push(U.getX(q), U.getY(q));
      }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

function signMesh(signs: Sign[]): THREE.Mesh {
  const cw = 384, ch = 84, cols = 4;
  const keys = [...new Set(signs.map((s) => `${s.title}|${s.sub}`))];
  const canvas = document.createElement('canvas');
  canvas.width = cw * cols;
  canvas.height = Math.max(1, Math.ceil(keys.length / cols)) * ch;
  const g = canvas.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  keys.forEach((key, i) => {
    const [title, sub] = key.split('|');
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    g.fillStyle = '#1d4f7c';
    g.fillRect(x, y, cw, ch);
    g.fillStyle = '#ffffff';
    let size = 38;
    do g.font = `700 ${size}px "Barlow Semi Condensed", "Barlow", sans-serif`;
    while (g.measureText(title).width > cw - 24 && (size -= 2) > 14);
    g.fillText(title, x + cw / 2, y + 32);
    g.font = '600 18px "Barlow", sans-serif';
    g.fillText(sub, x + cw / 2, y + 65, cw - 20);
  });
  const pos: number[] = [], uv: number[] = [];
  for (const s of signs) {
    const i = keys.indexOf(`${s.title}|${s.sub}`);
    const u0 = ((i % cols) * cw + 1) / canvas.width, u1 = (((i % cols) + 1) * cw - 1) / canvas.width;
    const v1 = 1 - (Math.floor(i / cols) * ch + 1) / canvas.height, v0 = 1 - ((Math.floor(i / cols) + 1) * ch - 1) / canvas.height;
    const h = (s.w * ch) / cw / 2, cs = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    // Readable from both sides
    for (const f of [1, -1]) {
      const px = s.x + sn * 0.01 * f, pz = s.z + cs * 0.01 * f, dx = (cs * s.w * f) / 2, dz = (-sn * s.w * f) / 2;
      const L = [px - dx, pz - dz], R = [px + dx, pz + dz];
      pos.push(L[0], s.y - h, L[1], R[0], s.y - h, R[1], R[0], s.y + h, R[1], L[0], s.y - h, L[1], R[0], s.y + h, R[1], L[0], s.y + h, L[1]);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.keepSize = true;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
}

/** Someone walking a corridor, back and forth. */
interface Walker { rig: CharacterRig; line: Vec2[]; y: number; seg: number; t: number; dir: 1 | -1; phase: number; pace: number }

export class OlinInteriors {
  readonly group = new THREE.Group();
  readonly buildings = new Map<string, OlinBuilding>();
  private readonly mats: Mats;
  private readonly walkers: Walker[] = [];
  private walkersIn: OlinBuilding | null = null;
  private walkersLevel = -1;
  private readonly rng = mulberry32(414);

  /** `landmarks` holds the finished buildings; each says where its floors are (`userData.inside`). */
  constructor(landmarks: THREE.Object3D) {
    this.mats = {
      room: new THREE.MeshBasicMaterial({ vertexColors: true }),
      lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: new THREE.MeshBasicMaterial({ color: '#c9e4ee', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
      people: new THREE.MeshBasicMaterial({ vertexColors: true, map: characterMaterial().map }),
    };
    const inside = new Map<string, InsideInfo>();
    landmarks.traverse((o) => {
      if (o.userData.inside) inside.set(o.userData.landmark as string, o.userData.inside as InsideInfo);
    });
    for (const plan of OLIN_PLANS) {
      const spec = INTERIORS.find((s) => s.id === plan.id)!;
      const info = [...inside].find(([name]) => name === spec.name || spec.name.includes(name) || name.includes(spec.name))?.[1];
      if (!info) continue;
      const b = new OlinBuilding(new OlinLayout(plan, spec, info), this.mats);
      this.buildings.set(plan.id, b);
      this.group.add(b.group);
    }
    for (let i = 0; i < 6; i++) {
      const rig = buildCharacter(randomLook(this.rng), { simple: true, castShadow: false });
      this.walkers.push({ rig, line: [], y: 0, seg: 0, t: 0, dir: 1, phase: i, pace: 1.1 + this.rng() * 0.4 });
      rig.root.visible = false;
      this.group.add(rig.root);
    }
  }

  /** `inside`: the building the player is in, if any. */
  update(dt: number, camera: THREE.Vector3, night: number, inside: OlinBuilding | null) {
    let nearest: OlinBuilding | null = null, best = 90;
    for (const b of this.buildings.values()) {
      const d = Math.hypot(camera.x - b.centre[0], camera.z - b.centre[1]) - b.radius;
      b.group.visible = d < SEE_M;
      b.people.visible = d < PEOPLE_M;
      if (d < best) {
        best = d;
        nearest = b;
      }
    }
    // Rooms keep their lamps on at night, a little warmer and dimmer than day
    const w = night * 0.22;
    this.mats.room.color.setRGB(1 - w * 0.6, 1 - w * 0.95, 1 - w * 1.5);
    this.mats.people.color.copy(this.mats.room.color);

    const b = inside ?? nearest;
    const level = inside ? inside.layout.level : -1;
    if (b !== this.walkersIn || level !== this.walkersLevel) {
      this.walkersIn = b;
      this.walkersLevel = level;
      this.walkers.forEach((k, i) => {
        const floors = b?.layout.floors ?? [];
        const f = inside && i < 4 ? floors[level] : floors[Math.floor(this.rng() * floors.length)];
        const line = f?.walks.length ? f.walks[i % f.walks.length] : null;
        k.rig.root.visible = !!line;
        if (!line) return;
        k.line = line;
        k.y = f!.y;
        k.seg = Math.floor(this.rng() * (line.length - 1));
        k.t = this.rng();
        k.dir = this.rng() < 0.5 ? 1 : -1;
      });
    }
    for (const k of this.walkers) {
      if (!k.rig.root.visible) continue;
      const a = k.line[k.seg], c = k.line[k.seg + 1];
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      k.t += (k.dir * k.pace * dt) / L;
      k.phase += dt * k.pace * 4.6;
      if (k.t > 1 || k.t < 0) {
        const s = k.seg + k.dir;
        if (s < 0 || s > k.line.length - 2) k.dir = k.dir > 0 ? -1 : 1;
        else k.seg = s;
        k.t = k.dir > 0 ? 0 : 1;
        continue;
      }
      // Keep to the right
      const nx = (-(c[1] - a[1]) / L) * 0.42 * k.dir, nz = ((c[0] - a[0]) / L) * 0.42 * k.dir;
      k.rig.root.position.set(a[0] + (c[0] - a[0]) * k.t + nx, k.y, a[1] + (c[1] - a[1]) * k.t + nz);
      const want = Math.atan2(-(c[0] - a[0]) * k.dir, -(c[1] - a[1]) * k.dir);
      const turn = Math.atan2(Math.sin(want - k.rig.root.rotation.y), Math.cos(want - k.rig.root.rotation.y));
      k.rig.root.rotation.y += turn * Math.min(1, dt * 6);
      poseWalk(k.rig, k.phase, 0.8);
    }
  }
}
