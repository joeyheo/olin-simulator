import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../types';
import { Kit } from './lowpoly';

/**
 * Babson's Olin Hall (the F. W. Olin Graduate School of Business). Photographs on Babson's own pages show two-storey
 * brick wings under deep white cornices, and between two of them a tall white-framed glass front behind a granite
 * forecourt. The state's 2025 aerial puts that forecourt in the south recess, and shows the third floor as a smaller
 * block in the middle with a glass vault on it. Heights and window sizes are judged by eye.
 */
export const OLIN_HALL_AT: Vec2 = [-270, -690.5];
/** Storey height of the brick wings, and how far their ground floor stands above the forecourt. */
export const OLIN_HALL_STOREY = 4.2;
const F = 0.2, TOP = F + 2 * OLIN_HALL_STOREY;

const WHITE = '#eeeeea', GLASS = '#40535f', PANEL = '#c3cbce', FRAME = '#dfe3e3', STONE = '#dccfb6', BRICK = '#8d4334', GRANITE = '#b99a8e', PAVER = '#a98678';

const OUTLINE: Vec2[] = [
  [-245.4, -742.5], [-245.5, -729.8], [-244.5, -729.8], [-244.7, -708.9], [-250.7, -708.9], [-250.7, -703.8], [-242.5, -703.7], [-242.6, -687.7],
  [-266.7, -687.9], [-266.7, -692.3], [-273.4, -692.4], [-273.6, -679.4], [-290.3, -679.5], [-290.2, -691.8], [-295.3, -691.9], [-295.1, -712.8],
  [-289, -712.7], [-289, -717.9], [-297.2, -718], [-297.1, -734.1], [-276.7, -734], [-276.5, -737.6], [-273.9, -741.6], [-270.2, -743.4], [-265.8, -743.5],
];
/** Edges whose lower wall is plain brick, windows only above: the wing left of the entrance. */
const PLAIN_BELOW = new Set([10, 11, 12]);
const FRONT = 9;

/** The forecourt's round edge. */
const C: Vec2 = [-266.6, -684], R = 7;
const rim = (deg: number, r = R): Vec2 => [C[0] + Math.sin((deg * Math.PI) / 180) * r, C[1] + Math.cos((deg * Math.PI) / 180) * r];
/** Low granite walls, leaving the straight walk and the slanting one open. */
const LOW_WALLS: [Vec2, Vec2][] = [
  [[-273.3, -683.5], rim(-62)], [rim(-62), rim(-37)],
  [rim(-15), rim(28)],
  [rim(54), rim(76)], [rim(76), [-259.8, -687]],
];
export const OLIN_HALL_WALLS = LOW_WALLS;

function model(y: number): Kit {
  const k = new Kit(), [ax, az] = OLIN_HALL_AT;
  const world = () => k.place(-ax, y, -az, 0);
  OUTLINE.forEach((a, i) => {
    const b = OUTLINE[(i + 1) % OUTLINE.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len;
    if (i === FRONT) return;
    k.place((a[0] + b[0]) / 2 - ax, y, (a[1] + b[1]) / 2 - az, Math.atan2(nx, nz));
    // The cornice: a deep white slab with a thinner lip above
    k.box(0, TOP + 0.28, 0.45, len + 1.6, 0.42, 1.5, WHITE).box(0, TOP + 0.62, 0.62, len + 2, 0.26, 1.6, WHITE);
    if (len < 7) return;
    const n = Math.max(2, Math.round(len / 4.3)), step = (len - 1.1) / n, plain = PLAIN_BELOW.has(i);
    k.block(0, F + 4.35, 0.05, len, 0.28, 0.1, STONE);
    for (let j = 0; j <= n; j++) {
      const x = -len / 2 + 0.55 + j * step;
      k.block(x, -1.5, 0.16, 1.05, TOP - 0.6, 0.32, BRICK);
      k.block(x, F + 5.7, 0.2, 1.15, 0.35, 0.42, STONE);
      // The white capital flares out to carry the eave
      const y0 = F + 6.05, y1 = TOP + 0.08;
      for (const s of [-1, 1]) k.quad(...(s > 0 ? [[x + 0.3, y0, 0.34], [x + 0.3, y0, 0], [x + 0.62, y1, 0], [x + 0.62, y1, 1.1]] : [[x - 0.3, y0, 0], [x - 0.3, y0, 0.34], [x - 0.62, y1, 1.1], [x - 0.62, y1, 0]]) as [number[], number[], number[], number[]], WHITE);
      k.quad([x - 0.3, y0, 0.34], [x + 0.3, y0, 0.34], [x + 0.62, y1, 1.1], [x - 0.62, y1, 1.1], WHITE);
      if (j === n) continue;
      const c = x + step / 2, w = step - 1.35;
      const pane = (yb: number, h: number) => {
        k.block(c, yb - 0.08, 0.05, w + 0.16, h + 0.16, 0.1, FRAME).block(c, yb, 0.09, w, h, 0.06, GLASS);
        for (let m = 1; m < 4; m++) k.block(c - w / 2 + (w * m) / 4, yb, 0.13, 0.07, h, 0.05, FRAME);
        k.block(c, yb + h * 0.68, 0.13, w, 0.07, 0.05, FRAME);
      };
      pane(F + 5, 2.9);
      if (plain) k.block(c, F + 0.9, 0.04, w, 0.2, 0.08, STONE);
      else {
        k.block(c, F + 3.5, 0.06, w + 0.16, 1.45, 0.1, PANEL);
        pane(F + 0.75, 2.7);
      }
    }
  });

  // The glass front between the wings: three storeys of white frames, with a pale band at each floor
  world();
  const z = -692.35, x0 = -273.4, x1 = -266.7, w = x1 - x0, xc = (x0 + x1) / 2, H3 = TOP + 3.7;
  k.block(xc, F, z + 0.12, w, H3 - F, 0.16, GLASS);
  k.block(xc, F + 3.5, z + 0.2, w, 1.5, 0.12, PANEL).block(xc, F + 7.7, z + 0.2, w, 1.1, 0.12, PANEL);
  for (let i = 0; i <= 6; i++) k.block(x0 + (w * i) / 6, F, z + 0.24, i % 2 ? 0.07 : 0.2, H3 - F, i % 2 ? 0.14 : 0.24, FRAME);
  for (const h of [2.6, 3.5, 5, 6.9, 7.7, 8.8, 10.9]) k.block(xc, F + h, z + 0.24, w, 0.08, 0.14, FRAME);
  // Doors, and lit glass either side
  k.block(-270, F, z + 0.3, 2.1, 2.45, 0.1, '#5b2f3c');
  for (const s of [-1, 1]) k.block(-270 + s * 0.52, F + 0.15, z + 0.36, 0.78, 2.1, 0.04, GLASS).block(-270 + s * 0.08, F + 0.9, z + 0.42, 0.04, 0.6, 0.04, '#c9cfd2');
  // The canopy: a shallow white shell, curved underneath
  for (let i = 0; i < 8; i++) {
    const a = i / 8, b = (i + 1) / 8, X = (t: number) => -270 + (t - 0.5) * 5.2, B = (t: number) => F + 3.28 - Math.sin(t * Math.PI) * 0.5, yt = F + 3.4;
    k.quad([X(a), B(a), z + 2.9], [X(b), B(b), z + 2.9], [X(b), yt, z + 3.1], [X(a), yt, z + 3.1], WHITE);
    k.quad([X(a), B(a), z], [X(b), B(b), z], [X(b), B(b), z + 2.9], [X(a), B(a), z + 2.9], WHITE);
    k.quad([X(a), yt, z + 3.1], [X(b), yt, z + 3.1], [X(b), yt, z], [X(a), yt, z], WHITE);
  }

  // Third floor, set back over the middle: a band of windows under its own white cornice
  const bx0 = -289, bx1 = -256.5, bz0 = -728.5, bz1 = -692.4, bx = (bx0 + bx1) / 2, bz = (bz0 + bz1) / 2, bw = bx1 - bx0, bd = bz1 - bz0;
  k.block(bx, TOP, bz, bw, 3.7, bd, PANEL);
  k.block(bx, H3, bz, bw + 3, 0.5, bd + 2.4, WHITE).block(bx, H3 + 0.5, bz, bw + 3.5, 0.28, bd + 2.9, WHITE);
  const band = (cx: number, cz: number, len: number, yaw: number) => {
    k.place(cx - ax, y, cz - az, yaw);
    k.block(0, TOP + 1.1, 0.05, len, 2.3, 0.1, GLASS);
    const n = Math.round(len / 1.4);
    for (let i = 0; i <= n; i++) k.block(-len / 2 + (len * i) / n, TOP + 1.1, 0.1, i % 3 ? 0.07 : 0.24, 2.3, 0.12, FRAME);
    k.block(0, TOP + 2.7, 0.1, len, 0.07, 0.12, FRAME);
  };
  band(bx, bz1, bw, 0); band(bx, bz0, bw, Math.PI); band(bx1, bz, bd, Math.PI / 2); band(bx0, bz, bd, -Math.PI / 2);

  // The glass vault over the atrium
  world();
  const vx = -274.7, r = 6.2, rise = 2.6, z0 = -720.3, z1 = -702.6, y0 = H3 + 0.75;
  const V = (t: number, zz: number, up = 0) => [vx - Math.cos(t * Math.PI) * r, y0 + Math.sin(t * Math.PI) * (rise + up), zz];
  for (let i = 0; i < 10; i++) {
    const a = i / 10, b = (i + 1) / 10;
    k.quad(V(a, z1), V(b, z1), V(b, z0), V(a, z0), '#7f939c');
    k.quad([vx, y0, z1 + 0.02], V(a, z1 + 0.02), V(b, z1 + 0.02), V(b, z1 + 0.02), GLASS);
    k.quad([vx, y0, z0 - 0.02], V(b, z0 - 0.02), V(a, z0 - 0.02), V(a, z0 - 0.02), GLASS);
    for (let j = 0; j <= 12; j++) { const zz = z0 + ((z1 - z0) * j) / 12; k.tube(V(a, zz, 0.03), V(b, zz, 0.03), 0.06, 0.06, 4, WHITE); }
    if (i) k.tube(V(a, z0, 0.03), V(a, z1, 0.03), 0.06, 0.06, 4, WHITE);
  }

  // Forecourt: pinkish paving out to the round edge, low granite walls, lit drums at their ends, planters and flowers
  const lift = (zz: number) => 0.05 - ((zz + 692.3) / 15.3) * 0.11;
  const slab = (p: Vec2[]) => { for (let i = 1; i + 1 < p.length; i++) { const v = (q: Vec2) => [q[0], lift(q[1]), q[1]]; k.quad(v(p[0]), v(p[i]), v(p[i + 1]), v(p[i + 1]), PAVER); } };
  slab([[-266.6, -686], [-273.5, -692.3], [-273.5, -684], ...Array.from({ length: 25 }, (_, i) => rim(-90 + i * 7.5)), [-259.6, -687.9], [-266.7, -687.9], [-266.7, -692.3], [-273.5, -692.3]]);
  for (const [a, b] of LOW_WALLS) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(1, Math.round(len / 0.9));
    const at = (t: number): Vec2 => {
      // Walls between two points of the rim follow it
      const p: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d = Math.hypot(p[0] - C[0], p[1] - C[1]);
      const on = (q: Vec2) => Math.abs(Math.hypot(q[0] - C[0], q[1] - C[1]) - R) < 0.05;
      return on(a) && on(b) ? [C[0] + ((p[0] - C[0]) / d) * R, C[1] + ((p[1] - C[1]) / d) * R] : p;
    };
    for (let i = 0; i < steps; i++) {
      const p = at(i / steps), q = at((i + 1) / steps), mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      k.place(mx - ax, y, mz - az, Math.atan2(-(q[1] - p[1]), q[0] - p[0]));
      k.block(0, -0.4, 0, Math.hypot(q[0] - p[0], q[1] - p[1]) + 0.12, 1.12, 0.42, GRANITE);
    }
    world();
  }
  for (const d of [-37, -15, 28, 54]) {
    const [px, pz] = rim(d);
    k.block(px, -0.4, pz, 0.7, 1.2, 0.7, GRANITE);
    k.post(px, 0.8, pz, 0.26, 0.12, '#8d979c', 14).post(px, 0.92, pz, 0.24, 0.16, '#f6efd9', 14).post(px, 1.08, pz, 0.28, 0.1, '#8d979c', 14);
  }
  for (const [px, pz] of [[-272.3, -689.6], [-265.4, -685.6]]) k.tube([px, -0.1, pz], [px, 0.6, pz], 0.5, 0.85, 12, GRANITE).post(px, 0.5, pz, 0.7, 0.3, '#53743c', 9);
  return k;
}

/** Is this vertex on a pane that is lit after dark? The entrance always is; about two windows in three elsewhere. */
function litPanes(g: THREE.BufferGeometry): boolean[] {
  const c = g.attributes.color, p = g.attributes.position, glass = new THREE.Color(GLASS), out: boolean[] = [];
  let run = 0, n = 0;
  for (let i = 0; i < c.count; i++) {
    const on = Math.abs(c.getX(i) - glass.r) + Math.abs(c.getY(i) - glass.g) + Math.abs(c.getZ(i) - glass.b) < 1e-4;
    if (on && !(i && Math.abs(c.getX(i - 1) - glass.r) < 1e-4)) { run = p.getX(i) > -4 && p.getX(i) < 4 && Math.abs(p.getZ(i) + 1.8) < 0.6 ? 0 : ++n; }
    out.push(on && run % 3 !== 1);
  }
  return out;
}

function part(y: number, lit: boolean): THREE.Mesh {
  const g = model(y).geometry(), keep = litPanes(g), o = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = g.attributes[name], v: number[] = [];
    for (let i = 0; i < a.count; i++) if (keep[i] === lit) v.push(a.getX(i), a.getY(i), a.getZ(i));
    o.setAttribute(name, new THREE.Float32BufferAttribute(v, 3));
  }
  o.computeBoundingSphere();
  return new THREE.Mesh(o);
}
export const olinHall = (y: number) => part(y, false);
export const olinHallLit = (y: number) => part(y, true);

/** The purple bed along the low walls. */
export function olinHallFlowers(y: number): THREE.Mesh {
  const k = new Kit().place(-OLIN_HALL_AT[0], y, -OLIN_HALL_AT[1], 0);
  for (let i = 0; i < 210; i++) {
    const [px, pz] = rim(i < 150 ? -14 + i * 0.28 : -61 + (i - 150) * 0.4, R + 0.42 + ((i * 7) % 11) * 0.06);
    k.post(px, -0.25, pz, 0.075, 0.26 + ((i * 5) % 7) * 0.012, i % 5 < 3 ? '#a9559f' : i % 5 === 3 ? '#c78cc4' : '#58783e', 5);
  }
  return k.mesh();
}

/** The two inscriptions the photographs show: the name over the doors and the school's name cut into the middle wall. */
export function olinHallLettering(y: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const q = c.getContext('2d')!;
  q.textAlign = 'center';
  q.fillStyle = '#6f7c83';
  q.font = '600 74px "Crimson Pro", Georgia, serif';
  q.fillText('OLIN HALL', 512, 84);
  q.fillStyle = '#6d564e';
  q.font = '600 52px "Crimson Pro", Georgia, serif';
  q.fillText('FRANKLIN W. OLIN', 512, 178);
  q.fillText('GRADUATE SCHOOL OF BUSINESS', 512, 238);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const plane = (w: number, h: number, v0: number, v1: number) => {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + (v1 - v0) * uv.getY(i));
    return g;
  };
  const [ax, az] = OLIN_HALL_AT;
  // The middle wall is curved; the words sit on a flat strip just in front of it
  const g = mergeGeometries([
    plane(4.4, 0.45, 0.6, 1).translate(-270 - ax, F + 4.3, -692.35 - az + 0.34),
    plane(3.9, 0.52, 0, 0.56).rotateY((6.5 * Math.PI) / 180).translate(rim(6.5, R + 0.26)[0] - ax, 0.34, rim(6.5, R + 0.26)[1] - az),
  ])!;
  g.translate(0, y, 0);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.8, depthWrite: false }));
  m.userData.ownMaterial = true;
  return m;
}
