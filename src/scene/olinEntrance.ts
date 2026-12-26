import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ENTRANCE_KERBS, ENTRANCE_LAMPS, ENTRANCE_MARKS, ENTRANCE_MEDIAN, PURPLE_TREES, SIGN_WALLS, STREET_SIGNS, wallArc } from '../data/olinEntrance';
import type { Vec2 } from '../types';
import { leafMaterial, makeOrganicCrown } from './foliage';
import { CampusGeo, mulberry32, pointInPolygon } from './geo';
import { addCappedFieldstoneWall, buildContinuousWallGeo } from './milasApproach';
import { kerbRing, pavedNear } from './olinPaving';
import { terrainMeshHeight } from './terrain';

type Tint = { autumn: string; spring: string; winter: string };
export interface EntranceOptions {
  granite: THREE.Material;
  bulbs: THREE.Material;
  /** Register a plant colour that follows the seasons */
  seasonal: (mat: THREE.MeshStandardMaterial, tint: Tint) => void;
}

const WALL_H = 1.55, WING_H = 1.0, PILLAR_H = 2.1, WALL_W = 0.5;
const LETTERS = 'Franklin W Olin College of Engineering';

/** Thin stacked ledgestone in browns and greys, 2.2 m to a tile. */
function ledgestone(): THREE.CanvasTexture {
  const s = 1024, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!, rng = mulberry32(135);
  g.fillStyle = '#25211d';
  g.fillRect(0, 0, s, s);
  const tones = [[34, 17, 44], [30, 19, 37], [37, 22, 50], [28, 10, 42], [34, 13, 40], [200, 4, 37], [28, 14, 31], [40, 15, 55], [32, 18, 47]];
  for (let y = 0; y < s; ) {
    let h = 12 + rng() * 21;
    if (s - y - h < 14) h = s - y;
    const start = -rng() * 120;
    for (let x = start; x < s; ) {
      const w = 45 + rng() * rng() * 230, t = tones[Math.floor(rng() * tones.length)], l = t[2] + (rng() - 0.5) * 9;
      // A stone may be split into two thinner ones
      const cuts = h > 24 && rng() < 0.35 ? [0, h * (0.4 + rng() * 0.2), h] : [0, h];
      for (let k = 0; k + 1 < cuts.length; k++) {
        for (const wrap of [0, s]) {
          g.fillStyle = `hsl(${t[0]} ${t[1]}% ${l + k * 5}%)`;
          g.beginPath();
          g.roundRect(x + wrap + 1.5, y + cuts[k] + 1.5, w - 3, cuts[k + 1] - cuts[k] - 3, 3);
          g.fill();
          g.fillStyle = `hsl(${t[0]} ${t[1]}% ${l + 12}% / .5)`;
          g.fillRect(x + wrap + 4, y + cuts[k] + 2, w - 9, 2);
          if (start + s > x) continue;
          break;
        }
      }
      x += w;
    }
    y += h;
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,.13)' : 'rgba(255,240,215,.09)';
    g.fillRect(rng() * s, rng() * s, 2 + rng() * 9, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function canvasSign(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const tex = new THREE.CanvasTexture(c);
  const paint = () => {
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    draw(g);
    tex.needsUpdate = true;
  };
  paint();
  // The page's own typefaces may arrive after the campus is built
  void document.fonts?.ready.then(paint);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.userData.keepSize = true;
  return tex;
}

/** Point and direction at a distance along a line. */
function along(pts: Vec2[], s: number): { p: Vec2; d: Vec2 } {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= l || i + 2 === pts.length) return { p: [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l], d: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
    s -= l;
  }
  return { p: pts[0], d: [1, 0] };
}
const length = (pts: Vec2[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

/** Olin's main entrance on Great Plain Avenue: two lettered stone walls, their planting, kerbs, lamps, signs and road paint. */
export function buildOlinEntrance(geo: CampusGeo, o: EntranceOptions): THREE.Group {
  const group = new THREE.Group();
  const rng = mulberry32(1000);
  const ground = (x: number, z: number) => terrainMeshHeight(geo, x, z);
  const stoneTex = ledgestone();
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, bumpMap: stoneTex, bumpScale: 2.5, roughness: 0.94, side: THREE.DoubleSide });
  const cap = new THREE.MeshStandardMaterial({ color: '#8f8d86', roughness: 0.9 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const pillar = ([x, z]: Vec2, size: number, h: number, dir: Vec2) => {
    const y = ground(x, z), yaw = -Math.atan2(dir[1], dir[0]);
    const g = new THREE.BoxGeometry(size, h + 0.4, size);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * size) / 2.2 + Math.floor(i / 4) * 0.31, (uv.getY(i) * (h + 0.4)) / 2.2);
    add(g.rotateY(yaw).translate(x, y + h / 2 - 0.2, z), stone);
    add(new THREE.BoxGeometry(size + 0.14, 0.1, size + 0.14).rotateY(yaw).translate(x, y + h + 0.05, z), cap);
    geo.addSegmentCollider([x - dir[0] * size * 0.5, z - dir[1] * size * 0.5], [x + dir[0] * size * 0.5, z + dir[1] * size * 0.5], size, h, 'Wall');
  };

  // ---- walls, pillars and letters
  const text = canvasSign(2048, 128, (g) => {
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    let px = 120;
    const font = () => (g.font = `700 ${px}px "Crimson Pro", Georgia, "Times New Roman", serif`);
    font();
    px *= 2030 / g.measureText(LETTERS).width;
    font();
    g.lineWidth = 4;
    g.strokeStyle = '#fff';
    g.strokeText(LETTERS, 1024, 92);
    g.fillText(LETTERS, 1024, 92);
  });
  const edge = new THREE.MeshStandardMaterial({ color: '#4d5359', map: text, alphaTest: 0.45, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
  const face = new THREE.MeshStandardMaterial({ color: '#eef2f5', map: text, alphaTest: 0.4, roughness: 0.45, metalness: 0.15, side: THREE.DoubleSide });
  const beds: { front: Vec2[]; arc: Vec2[]; back: (p: Vec2, d: Vec2, k: number) => Vec2 }[] = [];
  for (const w of SIGN_WALLS) {
    const arc = wallArc(w), len = length(arc);
    const base = Math.max(...arc.map(([x, z]) => ground(x, z)));
    addCappedFieldstoneWall(group, geo, arc, stone, cap, { width: WALL_W, capWidth: WALL_W + 0.12, capThick: 0.09, yTopFn: () => base + WALL_H });
    for (const i of [0, 1] as const) {
      const d = along(arc, i ? len : 0).d;
      pillar(w.pillars[i], 1.15, base + PILLAR_H - ground(...w.pillars[i]), d);
    }
    const from = w.pillars[w.wing.from], wing: Vec2[] = Array.from({ length: 9 }, (_, i) => [from[0] + ((w.wing.to[0] - from[0]) * i) / 8, from[1] + ((w.wing.to[1] - from[1]) * i) / 8]);
    addCappedFieldstoneWall(group, geo, wing, stone, cap, { width: WALL_W, capWidth: WALL_W + 0.1, capThick: 0.08, height: WING_H });
    pillar(w.wing.to, 0.85, 1.4, along(wing, 0).d);

    // Which side of the wall is the bed on?
    const m = along(arc, len / 2), mid = w.bed.reduce<Vec2>((s, p) => [s[0] + p[0] / w.bed.length, s[1] + p[1] / w.bed.length], [0, 0]);
    const side = Math.sign((mid[0] - m.p[0]) * -m.d[1] + (mid[1] - m.p[1]) * m.d[0]) || 1;
    const off = (p: Vec2, d: Vec2, k: number): Vec2 => [p[0] - d[1] * k * side, p[1] + d[0] * k * side];
    beds.push({ front: w.bed, arc, back: (p, d, k) => off(p, d, -k) });

    // Raised metal letters: layers of the same cut-out, dark at the sides and bright in front
    const L = 7.2, H = (L * 128) / 2048, s0 = (len - L) / 2 - 0.3, yc = base + WALL_H - 0.52;
    const strip = (gap: number) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [], N = 40;
      for (let i = 0; i <= N; i++) {
        const { p, d } = along(arc, s0 + (L * i) / N), q = off(p, d, WALL_W / 2 + gap);
        pos.push(q[0], yc - H / 2, q[1], q[0], yc + H / 2, q[1]);
        uv.push(i / N, 0, i / N, 1);
        if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    add(mergeGeometries([0.03, 0.038, 0.046, 0.054, 0.062].map(strip))!, edge);
    add(strip(0.07), face, false);
  }

  // ---- kerbs
  add(mergeGeometries([
    ...ENTRANCE_KERBS.map((k) => {
      const L = length(k), n = Math.ceil(L / 1.2);
      const fine = Array.from({ length: n + 1 }, (_, i) => along(k, (L * i) / n).p);
      return buildContinuousWallGeo(fine, 0.17, (p) => ground(...p) - 0.2, (p) => ground(...p) + 0.13, 1.8);
    }),
    kerbRing(geo, ENTRANCE_MEDIAN, 0.17, 0.14),
  ])!, o.granite);

  // ---- planting
  type Spot = { x: number; z: number; r: number };
  const lay = (g: THREE.BufferGeometry, mat: THREE.Material, spots: Spot[], lift: number, tall = 1, cast = true) => {
    const m = new THREE.InstancedMesh(g, mat, spots.length), d = new THREE.Object3D(), c = new THREE.Color();
    spots.forEach((s, i) => {
      d.position.set(s.x, ground(s.x, s.z) + lift * s.r, s.z);
      d.rotation.y = rng() * 6.28;
      d.scale.set(s.r, s.r * tall * (0.88 + rng() * 0.24), s.r);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
      m.setColorAt(i, c.setScalar(0.85 + rng() * 0.3));
    });
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
  };
  const fill = (poly: Vec2[], gap: number, r: number): Spot[] => {
    const out: Spot[] = [], xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
    for (let x = Math.min(...xs); x < Math.max(...xs); x += gap) for (let z = Math.min(...zs); z < Math.max(...zs); z += gap) {
      const px = x + (rng() - 0.5) * gap * 0.8, pz = z + (rng() - 0.5) * gap * 0.8;
      if (pointInPolygon(px, pz, poly)) out.push({ x: px, z: pz, r: r * (0.8 + rng() * 0.4) });
    }
    return out;
  };
  const blades = (() => {
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    for (let i = 0; i < 26; i++) {
      const a = rng() * 6.28, out = 0.35 + rng() * 0.75, h = 0.55 + rng() * 0.4, w = 0.022 + rng() * 0.014, r0 = rng() * 0.3;
      const at = (t: number): [number, number, number] => [Math.cos(a) * (r0 + out * t * t), h * (t * 1.55 - 0.6 * t * t), Math.sin(a) * (r0 + out * t * t)];
      const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      for (let k = 0; k < 3; k++) {
        const [p, q] = [at(k / 3), at((k + 1) / 3)], f0 = 1 - (k / 3) ** 2, f1 = 1 - ((k + 1) / 3) ** 2;
        const v = (c: [number, number, number], s: number, t: number) => {
          pos.push(c[0] + px * s, c[1], c[2] + pz * s);
          nor.push(Math.cos(a) * 0.35, 0.94, Math.sin(a) * 0.35);
          col.push(...[0.68 + 0.32 * t, 0.7 + 0.3 * t, 0.6 + 0.3 * t]);
        };
        v(p, -f0, k / 3); v(p, f0, k / 3); v(q, -f1, (k + 1) / 3);
        if (f1 > 0) { v(p, f0, k / 3); v(q, f1, (k + 1) / 3); v(q, -f1, (k + 1) / 3); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  })();
  const shrub = makeOrganicCrown([[0, 0, 0, 1, 0.9, 1]], 1010, 24), creeper = makeOrganicCrown([[0, 0, 0, 1, 0.5, 1]], 1011, 22, true);
  const grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const lowMat = leafMaterial(), tallMat = leafMaterial(), juniper = leafMaterial(), purple = leafMaterial();
  o.seasonal(grassMat, { autumn: '#b9a25a', spring: '#96ad4c', winter: '#b7a67c' });
  o.seasonal(lowMat, { autumn: '#8a6a3c', spring: '#6c9447', winter: '#8b7c66' });
  o.seasonal(tallMat, { autumn: '#557a40', spring: '#5f8e45', winter: '#4f6b43' });
  o.seasonal(juniper, { autumn: '#7d9c50', spring: '#86ab52', winter: '#74875a' });
  o.seasonal(purple, { autumn: '#a0644a', spring: '#a88468', winter: '#8d857f' });

  const grass: Spot[] = [], low: Spot[] = [], tall: Spot[] = [];
  for (const b of beds) {
    const poly = [...b.front, ...b.arc.slice().reverse()], len = length(b.arc);
    const toWall = (s: Spot) => Math.min(...b.arc.map((p) => Math.hypot(p[0] - s.x, p[1] - s.z)));
    const toEdge = (s: Spot) => Math.min(...Array.from({ length: 40 }, (_, i) => along(b.front, (length(b.front) * i) / 39).p).map((p) => Math.hypot(p[0] - s.x, p[1] - s.z)));
    grass.push(...fill(poly, 0.34, 0.68).filter((s) => toWall(s) > 1.7 && toEdge(s) > 0.75));
    low.push(...fill(poly, 0.72, 0.42).filter((s) => toWall(s) > 0.75 && toWall(s) < 1.75 && toEdge(s) > 0.8));
    for (let s = 0.9; s < len - 0.6; s += 1.15) {
      const { p, d } = along(b.arc, s);
      for (const k of [1.85, 3.1]) {
        const [x, z] = b.back(p, d, k + (rng() - 0.5) * 0.3);
        if (!pavedNear(geo, x, z, 0.9)) tall.push({ x, z, r: 0.95 + rng() * 0.2 });
      }
    }
  }
  const rim = [...ENTRANCE_MEDIAN, ENTRANCE_MEDIAN[0]], rimLen = length(rim);
  const inside = Array.from({ length: 90 }, (_, i) => along(rim, (rimLen * i) / 90).p);
  for (const s of fill(ENTRANCE_MEDIAN, 0.5, 0.4).filter((q) => inside.every((e) => Math.hypot(e[0] - q.x, e[1] - q.z) > 0.55))) (rng() < 0.4 ? grass : low).push({ ...s, r: s.r * (rng() < 0.4 ? 1.2 : 1) });
  const inMedian = (s: Spot) => pointInPolygon(s.x, s.z, ENTRANCE_MEDIAN);
  lay(blades, grassMat, grass, -0.02, 1, false);
  lay(shrub, lowMat, low.filter((s) => !inMedian(s)), 0.55);
  lay(creeper, juniper, low.filter(inMedian), 0.1);
  lay(shrub, tallMat, tall, 0.95, 1.25);

  const trees = PURPLE_TREES.filter(([x, z]) => !pavedNear(geo, x, z, 0.5)).map(([x, z]): Spot => ({ x, z, r: 0.9 + rng() * 0.25 }));
  const crown = makeOrganicCrown([[0, 3.1, 0, 1.9, 1.1, 1.9], [1.3, 3.2, 0.5, 1.5, 1, 1.5], [-1.2, 3.3, -0.4, 1.5, 1.05, 1.5], [0.2, 3.9, -1, 1.5, 1, 1.4], [-0.1, 4.2, 0.6, 1.4, 0.95, 1.4]], 1012, 30);
  const limb = (x: number, z: number) => new THREE.CylinderGeometry(0.05, 0.09, 1.7, 6).translate(0, 0.85, 0).rotateZ(-x).rotateX(z).translate(0, 1.2, 0);
  const wood = mergeGeometries([new THREE.CylinderGeometry(0.1, 0.16, 1.5, 8).translate(0, 0.65, 0), limb(0.5, 0.1), limb(-0.45, 0.25), limb(0.05, -0.55)])!;
  const turn = rng;
  const cm = new THREE.InstancedMesh(crown, purple, trees.length), wm = new THREE.InstancedMesh(wood, new THREE.MeshStandardMaterial({ color: '#4b403a', roughness: 0.95 }), trees.length);
  const d = new THREE.Object3D(), tint = new THREE.Color();
  trees.forEach((t, i) => {
    d.position.set(t.x, ground(t.x, t.z), t.z);
    d.rotation.y = turn() * 6.28;
    d.scale.setScalar(t.r);
    d.updateMatrix();
    cm.setMatrixAt(i, d.matrix);
    wm.setMatrixAt(i, d.matrix);
    cm.setColorAt(i, tint.setRGB(0.8 + turn() * 0.2, 0.86 + turn() * 0.24, 0.8 + turn() * 0.14));
    geo.addSegmentCollider([t.x - 0.1, t.z], [t.x + 0.1, t.z], 0.3, 2.5, 'Prop');
  });
  cm.castShadow = cm.receiveShadow = wm.castShadow = true;
  group.add(cm, wm);

  // ---- lamps with banners
  const pole = new THREE.MeshStandardMaterial({ color: '#3b4148', roughness: 0.5, metalness: 0.4 });
  const cloth = new THREE.MeshStandardMaterial({ color: '#1f63b5', roughness: 0.8, side: THREE.DoubleSide });
  for (const { at: [x, z], face: f } of ENTRANCE_LAMPS) {
    const y = ground(x, z), yaw = -Math.atan2(f[1], f[0]);
    const put = (g: THREE.BufferGeometry) => g.rotateY(yaw).translate(x, y, z);
    add(put(mergeGeometries([
      new THREE.CylinderGeometry(0.075, 0.1, 6, 10).translate(0, 3, 0),
      new THREE.CylinderGeometry(0.17, 0.19, 0.12, 12).translate(0, 0.06, 0),
      new THREE.BoxGeometry(1.0, 0.11, 0.3).translate(0.5, 0, 0).rotateZ(0.12).translate(0.02, 5.95, 0),
      new THREE.CylinderGeometry(0.018, 0.018, 0.95, 6).rotateX(Math.PI / 2).translate(0, 5.0, 0.5),
      new THREE.CylinderGeometry(0.018, 0.018, 0.95, 6).rotateX(Math.PI / 2).translate(0, 3.2, 0.5),
    ].map((g) => g.toNonIndexed()))!), pole);
    add(put(new THREE.PlaneGeometry(0.8, 1.75).rotateY(Math.PI / 2).translate(0, 4.1, 0.52)), cloth);
    add(put(new THREE.BoxGeometry(0.6, 0.03, 0.22).translate(0.6, -0.06, 0).rotateZ(0.12).translate(0.02, 5.95, 0)), o.bulbs, false);
    geo.addSegmentCollider([x - 0.08, z], [x + 0.08, z], 0.2, 5, 'Prop');
  }

  // ---- roadside signs
  const steel = new THREE.MeshStandardMaterial({ color: '#8f969b', roughness: 0.5, metalness: 0.5 });
  const cond = '"Barlow Semi Condensed", Barlow, Arial, sans-serif';
  const PLATES = {
    street: { w: 0.95, h: 0.26, y: 2.6, both: true, tex: canvasSign(384, 104, (g) => {
      g.fillStyle = '#0c6b4c'; g.fillRect(0, 0, 384, 104);
      g.strokeStyle = g.fillStyle = '#eef4f0'; g.lineWidth = 5; g.strokeRect(7, 7, 370, 90);
      g.font = `600 72px ${cond}`; g.textAlign = 'center'; g.fillText('OLIN WAY', 192, 77);
    }) },
    speed: { w: 0.6, h: 0.76, y: 2.35, both: false, tex: canvasSign(240, 304, (g) => {
      g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 240, 304);
      g.strokeStyle = g.fillStyle = '#15181a'; g.lineWidth = 6; g.strokeRect(9, 9, 222, 286);
      g.textAlign = 'center'; g.font = `600 58px ${cond}`; g.fillText('SPEED', 120, 68); g.fillText('LIMIT', 120, 122);
      g.font = `700 160px ${cond}`; g.fillText('35', 120, 262);
    }) },
    walkers: { w: 1.05, h: 1.35, y: 2.2, both: false, tex: canvasSign(280, 360, (g) => {
      g.fillStyle = '#e6e31c'; g.beginPath(); g.moveTo(140, 4); g.lineTo(274, 138); g.lineTo(140, 272); g.lineTo(6, 138); g.fill();
      g.fillRect(70, 288, 140, 66);
      g.strokeStyle = g.fillStyle = '#17181a'; g.lineCap = 'round';
      g.beginPath(); g.arc(143, 74, 14, 0, 7); g.fill();
      g.lineWidth = 17; g.beginPath(); g.moveTo(141, 100); g.lineTo(138, 146); g.lineTo(162, 196); g.moveTo(138, 146); g.lineTo(112, 198); g.stroke();
      g.lineWidth = 11; g.beginPath(); g.moveTo(141, 102); g.lineTo(112, 122); g.lineTo(106, 148); g.moveTo(143, 104); g.lineTo(170, 132); g.stroke();
      g.font = `700 50px ${cond}`; g.textAlign = 'center'; g.fillText('AHEAD', 140, 339);
    }) },
  };
  for (const { at: [x, z], kind, face: f } of STREET_SIGNS) {
    const q = PLATES[kind], y = ground(x, z), yaw = Math.atan2(f[0], f[1]);
    add(new THREE.CylinderGeometry(0.03, 0.03, q.y + 0.2, 8).translate(x, y + q.y / 2, z), steel);
    const front = new THREE.MeshStandardMaterial({ map: q.tex, roughness: 0.55, alphaTest: 0.5 });
    const back = q.both ? front : new THREE.MeshStandardMaterial({ map: q.tex, color: '#8d9296', roughness: 0.6, alphaTest: 0.5 });
    add(new THREE.PlaneGeometry(q.w, q.h).translate(0, 0, 0.04).rotateY(yaw).translate(x, y + q.y, z), front);
    if (!q.both) back.map = null;
    add((kind === 'walkers' ? new THREE.CircleGeometry(0.52, 4) : new THREE.PlaneGeometry(q.w, q.h)).rotateY(Math.PI).translate(0, kind === 'walkers' ? 0.15 : 0, kind === 'street' ? -0.04 : 0.03).rotateY(yaw).translate(x, y + q.y, z), back);
    geo.addSegmentCollider([x - 0.04, z], [x + 0.04, z], 0.1, 2.4, 'Prop');
  }

  // ---- road paint, laid on the ground
  const mp: number[] = [], mc: number[] = [];
  const white = new THREE.Color('#e9e9e4'), yellow = new THREE.Color('#d9a02c');
  const tri = (pts: Vec2[], c: THREE.Color) => {
    // Upwards-facing, whichever way it was given
    const [a, b, e] = pts, up = (b[1] - a[1]) * (e[0] - a[0]) - (b[0] - a[0]) * (e[1] - a[1]) > 0;
    for (const p of up ? [a, b, e] : [a, e, b]) {
      mp.push(p[0], ground(p[0], p[1]) + 0.022, p[1]);
      mc.push(c.r, c.g, c.b);
    }
  };
  const band = (p: Vec2[], w: number, c: THREE.Color, shift = 0) => {
    const L = length(p), n = Math.max(1, Math.ceil(L / 1.1));
    const at = (i: number): [Vec2, Vec2] => {
      const s = (L * i) / n, m = along(p, s).p;
      const a = along(p, Math.max(0, s - 0.6)).p, b = along(p, Math.min(L, s + 0.6)).p, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
      return [[m[0] + nx * (shift - w / 2), m[1] + nz * (shift - w / 2)], [m[0] + nx * (shift + w / 2), m[1] + nz * (shift + w / 2)]];
    };
    for (let i = 0; i < n; i++) {
      const [a, b] = at(i), [e, f] = at(i + 1);
      tri([a, b, e], c);
      tri([b, f, e], c);
    }
  };
  for (const m of ENTRANCE_MARKS) {
    if (m.k === 'white') band(m.p, m.w ?? 0.13, white);
    else if (m.k === 'yellow') band(m.p, m.w ?? 0.13, yellow);
    else if (m.k === 'double') for (const s of [-0.14, 0.14]) band(m.p, 0.11, yellow, s);
    else if (m.k === 'ladder') {
      const l = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]), dx = (m.b[0] - m.a[0]) / l, dz = (m.b[1] - m.a[1]) / l;
      for (let s = 0.4; s < l - 0.2; s += 1.1) {
        const x = m.a[0] + dx * s, z = m.a[1] + dz * s;
        band([[x - (dz * m.w) / 2, z + (dx * m.w) / 2], [x + (dz * m.w) / 2, z - (dx * m.w) / 2]], 0.42, white);
      }
    } else if ('dir' in m) {
      const q = m.k === 'left' ? 1 : -1, [fx, fz] = m.dir;
      // Local: u towards the turn, v ahead; a driver's left is (fz, -fx)
      const at = (u: number, v: number): Vec2 => [m.at[0] + fz * u * q + fx * v, m.at[1] - fx * u * q + fz * v];
      const quad = (a: Vec2, b: Vec2, c: Vec2, e: Vec2) => { tri([a, b, c], white); tri([a, c, e], white); };
      quad(at(-0.1, -1.2), at(0.1, -1.2), at(0.1, 0.3), at(-0.1, 0.3));
      quad(at(-0.1, 0.3), at(0.1, 0.3), at(0.45, 0.62), at(0.36, 0.9));
      tri([at(0.36, 0.2), at(0.42, 1.35), at(1.15, 0.86)], white);
    }
  }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
  mg.setAttribute('color', new THREE.Float32BufferAttribute(mc, 3));
  mg.computeVertexNormals();
  add(mg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), false);
  return group;
}
