import * as THREE from 'three';
import type { SeasonPreset, Vec2 } from '../types';
import { OLIN_POND, LANE_ISLAND, LOOP_ISLAND, OLIN_WAY_MEDIANS, OLIN_WOODS } from '../data/olinGround';
import { ENTRANCE_CLEAR, ENTRANCE_TREES } from '../data/olinEntrance';
import { buildOlinEntrance } from './olinEntrance';
import { leafMaterial, makeOrganicCrown } from './foliage';
import { buildOlinParking, kerbRing, pavedNear } from './olinPaving';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CampusGeo, STAIR_LANDING, TWIN_STAIRS, distToSegmentSq, markSolid, mulberry32, pointInPolygon } from './geo';
import { terrainMeshHeight } from './terrain';
import { buildCampusCenterDetails } from './olinDetails';
import { buildOvalLandscape, type OvalLandscape } from './ovalLandscape';
import { addCappedFieldstoneWall, offsetPolylineMitered, smoothPolyline } from './milasApproach';
import { createAsphaltTexture, createWalkwayTexture, OLIN_PALETTE } from './textures';

interface EmberParticle {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
  radius: number;
}

/**
 * Drapes a ribbon polyline smoothly across the real elevation terrain.
 */
/** OSM steps that climb less than this stay flat walkway ribbons. */
const MIN_STAIR_RISE = 0.45;

/** Seamless curb-free fine-grain asphalt texture for parking lots and courts. */
export function createPlainAsphaltTexture(baseHex = '#4a4f56', seed = 313): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(seed);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const v = 56 + Math.floor(rng() * 44);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Tapered branch/trunk cylinder oriented from point a to point b. */
export function makeLimb(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number, segs = 6): THREE.BufferGeometry {
  const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const g = new THREE.CylinderGeometry(r1, r0, Math.max(0.1, len), segs);
  g.translate(0, len / 2, 0);
  const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(x0, y0, z0);
  return g;
}

function buildTerrainRibbon(
  points: Vec2[],
  width: number,
  geo: CampusGeo,
  yOffset: number,
  tileRepeatLen: number,
  skirtDepth = 0.38
): THREE.BufferGeometry | null {
  if (points.length < 2) return null;

  // Subdivide long segments every ~2.0 m so ribbons hug terrain hills cleanly without sinking or floating
  const dense: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [x0, z0] = points[i - 1];
    const [x1, z1] = points[i];
    const dist = Math.hypot(x1 - x0, z1 - z0);
    if (dist < 1e-4) continue;
    const steps = Math.max(1, Math.ceil(dist / 2.0));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
    }
  }
  if (dense.length < 2) return null;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfW = width * 0.5;
  let accumLen = 0;
  // 4 verts per station: 0=left-top, 1=right-top, 2=left-skirt-bot, 3=right-skirt-bot
  for (let i = 0; i < dense.length; i++) {
    const [x, z] = dense[i];
    if (i > 0) accumLen += Math.hypot(x - dense[i - 1][0], z - dense[i - 1][1]);

    const prev = dense[Math.max(0, i - 1)];
    const next = dense[Math.min(dense.length - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const tlen = Math.hypot(tx, tz) || 1;
    tx /= tlen;
    tz /= tlen;

    const rx = -tz;
    const rz = tx;

    const lx = x - rx * halfW;
    const lz = z - rz * halfW;
    const rxx = x + rx * halfW;
    const rzz = z + rz * halfW;

    const ly = Math.max(geo.getElevation(lx, lz), terrainMeshHeight(geo, lx, lz)) + yOffset;
    const ry = Math.max(geo.getElevation(rxx, rzz), terrainMeshHeight(geo, rxx, rzz)) + yOffset;
    const v = accumLen / tileRepeatLen;

    positions.push(
      lx, ly, lz,
      rxx, ry, rzz,
      lx, ly - skirtDepth, lz,
      rxx, ry - skirtDepth, rzz
    );
    uvs.push(
      0, v,
      1, v,
      0.02, v,
      0.98, v
    );

    if (i > 0) {
      const a = (i - 1) * 4;
      const b = i * 4;
      // Top surface (+Y)
      indices.push(a, a + 1, b, a + 1, b + 1, b);
      // Left vertical skirt
      indices.push(a + 2, a, b + 2, a, b, b + 2);
      // Right vertical skirt
      indices.push(a + 1, a + 3, b + 1, a + 3, b + 3, b + 1);
    }
  }
  // End caps so slopes never reveal hollow ends
  const last = (dense.length - 1) * 4;
  indices.push(0, 2, 1, 1, 2, 3);
  indices.push(last, last + 1, last + 2, last + 1, last + 3, last + 2);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Builds a terrain-conforming triangulated polygon patch (for parking lots, fields, courts) with world-planar UVs. */
function buildTerrainPolygon(poly: Vec2[], geo: CampusGeo, yOffset: number, uvTile = 6.0): THREE.BufferGeometry | null {
  if (poly.length < 3) return null;
  const shape = new THREE.Shape();
  poly.forEach(([x, z], i) => {
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();

  const flat = new THREE.ShapeGeometry(shape, 1);
  flat.rotateX(-Math.PI / 2);
  const src = flat.attributes.position as THREE.BufferAttribute;
  const idx = flat.index ? Array.from(flat.index.array) : [...Array(src.count).keys()];

  const out: number[] = [];
  const maxEdge = 5;
  const subdivide = (a: number[], b: number[], c: number[], depth: number) => {
    const longest = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
    if (longest <= maxEdge || depth >= 7) {
      for (const [x, z] of [a, b, c]) out.push(x, geo.getElevation(x, z) + yOffset, z);
      return;
    }
    const ab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const bc = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
    const ca = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
    subdivide(a, ab, ca, depth + 1);
    subdivide(ab, b, bc, depth + 1);
    subdivide(ca, bc, c, depth + 1);
    subdivide(ab, bc, ca, depth + 1);
  };
  for (let i = 0; i < idx.length; i += 3) {
    const v = [idx[i], idx[i + 1], idx[i + 2]].map((k) => [src.getX(k), src.getZ(k)]);
    subdivide(v[0], v[1], v[2], 0);
  }
  flat.dispose();

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  geom.computeVertexNormals();
  const n = geom.attributes.normal as THREE.BufferAttribute;
  if (n.count && n.getY(0) < 0) {
    for (let i = 0; i < out.length; i += 9) {
      for (let k = 0; k < 3; k++) {
        const t = out[i + 3 + k];
        out[i + 3 + k] = out[i + 6 + k];
        out[i + 6 + k] = t;
      }
    }
    geom.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    geom.computeVertexNormals();
  }
  const uv = new Float32Array((out.length / 3) * 2);
  for (let i = 0, u = 0; i < out.length; i += 3, u += 2) {
    uv[u] = out[i] / uvTile;
    uv[u + 1] = out[i + 2] / uvTile;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geom;
}

/** Flags drawn from their public designs. The state flag's arms are simplified; the blue one's emblem is not readable in the videos. */
function flagTexture(kind: 'us' | 'state' | 'plain-blue'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 380;
  c.height = 200;
  const g = c.getContext('2d')!;
  g.fillStyle = kind === 'plain-blue' ? '#1f4f94' : '#f1f0ec';
  g.fillRect(0, 0, 380, 200);
  if (kind === 'us') {
    g.fillStyle = '#b22234';
    for (let i = 0; i < 13; i += 2) g.fillRect(0, (i * 200) / 13, 380, 200 / 13);
    g.fillStyle = '#3c3b6e';
    g.fillRect(0, 0, 152, (7 * 200) / 13);
    g.fillStyle = '#ffffff';
    for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) {
      g.beginPath();
      g.arc(12.7 + (r % 2 ? 12.7 : 0) + k * 25.3, 10.8 * (r + 1), 3.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (kind === 'state') {
    g.fillStyle = '#1d4f91';
    g.beginPath();
    g.moveTo(152, 48);
    g.lineTo(228, 48);
    g.quadraticCurveTo(232, 116, 190, 142);
    g.quadraticCurveTo(148, 116, 152, 48);
    g.fill();
    g.fillStyle = '#e0b33c';
    g.fillRect(186, 62, 8, 58);
    g.beginPath();
    g.arc(190, 66, 9, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 9;
    g.strokeStyle = '#1d4f91';
    g.beginPath();
    g.arc(190, 96, 66, 0.35, Math.PI - 0.35);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData.keepSize = true;
  return t;
}

function wavyFlag(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 14, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / w + 0.5;
    p.setZ(i, Math.sin(t * 7 + p.getY(i)) * 0.11 * t);
    p.setY(i, p.getY(i) - t * t * 0.14);
  }
  g.computeVertexNormals();
  return g;
}

export class CampusLandscape {
  public readonly group = new THREE.Group();
  private readonly geo: CampusGeo;
  private readonly lampBulbs: THREE.MeshStandardMaterial;
  private readonly lampLights: THREE.PointLight[] = [];
  private readonly bonfireLight: THREE.PointLight;
  private readonly fireCore: THREE.Mesh;
  private readonly embers: EmberParticle[] = [];

  // Instanced foliage & seasonal ground material references
  private mapleCrownInst!: THREE.InstancedMesh;
  private oakCrownInst!: THREE.InstancedMesh;
  private pineCrownInst!: THREE.InstancedMesh;
  private mapleSeeds: number[] = [];
  private oakSeeds: number[] = [];
  private pineSeeds: number[] = [];
  private jMapleInst!: THREE.InstancedMesh;
  private uplightMat?: THREE.MeshStandardMaterial;
  /** River birches turn yellow in autumn and grey in winter */
  private readonly birchLeaves = leafMaterial({ color: '#83aa55' });
  private grassAreaMats: { mat: THREE.MeshStandardMaterial; autumn: string; spring: string; winter: string }[] = [];

  constructor(geo: CampusGeo) {
    this.geo = geo;
    this.lampBulbs = new THREE.MeshStandardMaterial({
      color: '#fff4d6',
      emissive: new THREE.Color('#ffbe5c'),
      emissiveIntensity: 0.4,
      roughness: 0.25,
    });

    // Build Oval first so its stoneMat, graniteMat, and paverMat are ready for courts, walls & curbs
    this.buildOvalCenterpiece();
    this.buildKerbs();
    this.buildStairs();
    this.buildLowerCourt();
    this.buildMilasBasketballHoop();
    this.buildMilasEastCourtLandscape();
    this.group.add(buildCampusCenterDetails(this.geo, this.birchLeaves));
    this.buildAreasAndSports();
    this.group.add(buildOlinEntrance(this.geo, {
      granite: this.oval?.graniteMat ?? new THREE.MeshStandardMaterial({ color: '#cbc6bd', roughness: 0.88 }),
      bulbs: this.lampBulbs,
      seasonal: (mat, tint) => this.grassAreaMats.push({ mat, ...tint }),
    }));
    this.buildLampposts();
    this.buildDiscGolfAndProps();

    const { light, fireCore } = this.buildParcelBBonfire();
    this.bonfireLight = light;
    this.fireCore = fireCore;

    this.buildSeasonalForest();
    this.setSeason('autumn');

    // Everything tagged with markSolid() above (seat walls, trunks, posts, …) gets a hitbox
    this.geo.addSolidsFrom(this.group, 'Prop');
  }

  /** The kerbs, medians and low walls that stand up from the painted ground. */
  private buildKerbs() {
    const mat = this.oval?.graniteMat ?? new THREE.MeshStandardMaterial({ color: '#cbc6bd', roughness: 0.88 });
    const rings: Vec2[][] = [LOOP_ISLAND, LANE_ISLAND, ...OLIN_WAY_MEDIANS];
    const kerbs = rings.map((r) => kerbRing(this.geo, r, 0.16, 0.13));
    const mesh = new THREE.Mesh(mergeGeometries(kerbs), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    if (this.oval) {
      // Seat wall between the lawn and the walk that rings the drop-off
      const arc: Vec2[] = Array.from({ length: 22 }, (_, i) => {
        const a = -2.55 + (i / 21) * 2.75;
        return [-98 + Math.cos(a) * 24.4, 52.7 + Math.sin(a) * 20.8];
      });
      addCappedFieldstoneWall(this.group, this.geo, arc, this.oval.stoneMat, this.oval.graniteMat, { width: 0.42, height: 0.36 });
    }
  }

  /** OSM steps ways that climb enough to be built as real stair flights. */
  private get stairWayIds(): Set<string> {
    if (!this._stairWayIds) {
      this._stairWayIds = new Set(
        this.geo.data.paths
          .filter((p) => p.kind === 'steps' && this.stairEnds(p).rise >= MIN_STAIR_RISE)
          .map((p) => p.id)
      );
    }
    return this._stairWayIds;
  }
  private _stairWayIds?: Set<string>;

  private stairEnds(p: { id: string; points: Vec2[] }) {
    const twin = TWIN_STAIRS.find((t) => t.id === p.id);
    let bot = twin?.foot ?? p.points[0];
    let top = twin?.top ?? p.points[p.points.length - 1];
    if (this.geo.getElevation(bot[0], bot[1]) > this.geo.getElevation(top[0], top[1])) [bot, top] = [top, bot];
    const rise = this.geo.getElevation(top[0], top[1]) - this.geo.getElevation(bot[0], bot[1]);
    return { bot, top, rise };
  }

  /**
   * Real stair flights (granite treads, cheek walls and steel handrails) for OSM steps,
   * like the twin flights that drop from the flagpole plaza on the O.
   */
  private buildStairs() {
    const treads: THREE.BufferGeometry[] = [];
    const walls: THREE.BufferGeometry[] = [];
    const rails: THREE.BufferGeometry[] = [];

    for (const p of this.geo.data.paths) {
      if (!this.stairWayIds.has(p.id)) continue;
      const { bot, top, rise } = this.stairEnds(p);
      const yBot = this.geo.getElevation(bot[0], bot[1]);
      const ax = top[0] - bot[0];
      const az = top[1] - bot[1];
      const run = Math.hypot(ax, az);
      const ux = ax / run;
      const uz = az / run;
      const rx = -uz; // across the flight
      const rz = ux;
      const yaw = Math.atan2(ux, uz);
      const width = Math.max(p.width, 2.8);
      const isTwin = TWIN_STAIRS.some((t) => t.id === p.id);
      const isSplitLong = isTwin || p.id === '42529586';
      const n = isTwin ? 26 : Math.max(3, Math.round(rise / 0.17));
      const landStart = Math.floor(n / 2);
      const landLen = isSplitLong ? STAIR_LANDING : 0;
      const treadRun = isSplitLong ? (run - landLen) / n : run / n;

      // Map step index to along-flight interval [s0, s1]
      const stepSpan = (i: number): [number, number] => {
        if (!isSplitLong) return [i * treadRun, (i + 1) * treadRun];
        const extra = i >= landStart ? landLen : 0;
        return [i * treadRun + extra, (i + 1) * treadRun + extra];
      };

      // Lowest and highest rendered ground under a rectangle of the flight
      const groundRange = (s0: number, s1: number, w: number) => {
        let lo = Infinity;
        let hi = -Infinity;
        for (let a = 0; a <= 2; a++) {
          for (let c = -2; c <= 2; c++) {
            const sAlong = s0 + ((s1 - s0) * a) / 2;
            const sAcross = (w / 2) * (c / 2);
            const y = terrainMeshHeight(this.geo, bot[0] + ux * sAlong + rx * sAcross, bot[1] + uz * sAlong + rz * sAcross);
            lo = Math.min(lo, y);
            hi = Math.max(hi, y);
          }
        }
        return { lo, hi };
      };

      const box = (w: number, h: number, d: number, sAlong: number, sAcross: number, yMid: number) => {
        const g = new THREE.BoxGeometry(w, h, d);
        g.rotateY(yaw);
        g.translate(bot[0] + ux * sAlong + rx * sAcross, yMid, bot[1] + uz * sAlong + rz * sAcross);
        return g;
      };

      let prevY = -Infinity;
      let landY = 0;
      const stepTops: number[] = [];
      for (let i = 0; i < n; i++) {
        const [s0, s1] = stepSpan(i);
        const g = groundRange(s0, s1, width + 0.8);
        // Each tread is level; keep it above the grass mesh and never below the one before
        const y = Math.max(yBot + (rise * (i + 1)) / n, g.hi + 0.03, prevY);
        prevY = y;
        stepTops.push(y);
        const base = g.lo - 0.6;
        treads.push(box(width, y - base, (s1 - s0) + 0.02, (s0 + s1) / 2, 0, (y + base) / 2));
        for (const side of isTwin ? [] : [-1, 1]) {
          walls.push(box(0.32, y + 0.38 - base, (s1 - s0) + 0.02, (s0 + s1) / 2, side * (width / 2 + 0.16), (y + 0.38 + base) / 2));
        }
        // Flat mid-landing after the lower flight (13 + 13 on the Twin Grand Staircases)
        if (isSplitLong && i === landStart - 1) {
          const l0 = s1;
          const l1 = l0 + landLen;
          const lg = groundRange(l0, l1, width + 0.8);
          const lBase = lg.lo - 0.6;
          // Above the ground like every tread, or the slope shows through it
          landY = prevY = Math.max(y, lg.hi + 0.03);
          treads.push(box(width, landY - lBase, landLen + 0.04, (l0 + l1) / 2, 0, (landY + lBase) / 2));
          for (const side of isTwin ? [] : [-1, 1]) {
            walls.push(box(0.32, landY + 0.38 - lBase, landLen + 0.04, (l0 + l1) / 2, side * (width / 2 + 0.16), (landY + 0.38 + lBase) / 2));
          }
        }
      }

      // Register walkable stair flight in CampusGeo
      const midY = isSplitLong ? landY : stepTops[Math.min(n - 1, Math.max(0, landStart - 1))];
      this.geo.flights.push({
        a: bot,
        b: top,
        halfW: width / 2 + 0.25,
        yAt: (t: number) => {
          const s = t * run;
          if (isSplitLong) {
            const l0 = landStart * treadRun;
            const l1 = l0 + landLen;
            if (s >= l0 && s <= l1) return midY;
            if (s < l0) return yBot + (midY - yBot) * (s / (l0 || 1));
            return midY + (stepTops[n - 1] - midY) * ((s - l1) / (run - l1 || 1));
          }
          return yBot + (stepTops[n - 1] - yBot) * t;
        },
      });

      if (isTwin) {
        // Side walls that run straight down each flight and level past the landing
        const at = (s: number, across: number, y: number): [number, number, number] => [bot[0] + ux * s + rx * across, y, bot[1] + uz * s + rz * across];
        const flight = landStart * treadRun, topY = stepTops[n - 1];
        const line: [number, number][] = [[-0.12, yBot + 0.34], [0.2, yBot + 0.46], [flight, midY + 0.34], [flight + landLen, midY + 0.34], [run, topY + 0.34], [run + 0.12, topY + 0.34]];
        for (const side of [-1, 1]) {
          const pos: number[] = [];
          const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
          const [i0, i1] = side > 0 ? [width / 2 - 0.01, width / 2 + 0.32] : [-width / 2 - 0.32, -width / 2 + 0.01];
          line.forEach(([s, y], i) => {
            const low = terrainMeshHeight(this.geo, bot[0] + ux * s, bot[1] + uz * s) - 0.9;
            if (i === 0) quad(at(s, i0, low), at(s, i0, y), at(s, i1, y), at(s, i1, low));
            if (i === line.length - 1) return quad(at(s, i1, low), at(s, i1, y), at(s, i0, y), at(s, i0, low));
            const [t, yt] = line[i + 1], lowT = terrainMeshHeight(this.geo, bot[0] + ux * t, bot[1] + uz * t) - 0.9;
            quad(at(s, i0, y), at(t, i0, yt), at(t, i1, yt), at(s, i1, y));
            quad(at(s, i0, low), at(t, i0, lowT), at(t, i0, yt), at(s, i0, y));
            quad(at(s, i1, y), at(t, i1, yt), at(t, i1, lowT), at(s, i1, low));
          });
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
          g.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i));
          g.computeVertexNormals();
          walls.push(g);
        }
        // One rail per flight on each side and down the middle, its ends bent over to the ground (walking-tour video)
        const rail = (s0: number, y0: number, s1: number, y1: number, across: number) => {
          const h = 0.92, r = 0.16, dir = Math.hypot(s1 - s0, y1 - y0), ds = (s1 - s0) / dir, dy = (y1 - y0) / dir;
          const pts = [[s0, y0], [s0, y0 + h - r], [s0 + r * 0.3, y0 + h - r * 0.3], [s0 + r * ds + 0.02, y0 + h + r * dy], [s1 - r * ds - 0.02, y1 + h - r * dy], [s1 - r * 0.3, y1 + h - r * 0.3], [s1, y1 + h - r], [s1, y1]];
          for (let i = 0; i + 1 < pts.length; i++) {
            const a = new THREE.Vector3(...at(pts[i][0], across, pts[i][1])), b = new THREE.Vector3(...at(pts[i + 1][0], across, pts[i + 1][1]));
            const g = new THREE.CylinderGeometry(0.026, 0.026, a.distanceTo(b) + 0.015, 8);
            g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
            g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
            rails.push(g);
          }
          for (const t of [1 / 3, 2 / 3]) {
            const y = y0 + (y1 - y0) * t;
            rails.push(box(0.045, h + 0.1, 0.045, s0 + (s1 - s0) * t, across, y + h / 2 - 0.05));
          }
        };
        for (const across of [-width / 2 + 0.14, 0, width / 2 - 0.14]) {
          rail(treadRun * 0.5, stepTops[0], flight + 0.35, midY, across);
          rail(flight + landLen - 0.35, midY, run - treadRun * 0.5, topY, across);
        }
        continue;
      }

      // Handrails: both sides plus a center rail
      const railH = 0.92;
      for (const sAcross of [-width / 2 + 0.12, 0, width / 2 - 0.12]) {
        const postS = [treadRun * 0.5, run / 2, run - treadRun * 0.5];
        const postY = [stepTops[0], midY, stepTops[n - 1]];
        postS.forEach((s, k) => {
          rails.push(box(0.05, railH, 0.05, s, sAcross, postY[k] + railH / 2));
        });
        const y0 = postY[0] + railH;
        const y1 = postY[2] + railH;
        const len3d = Math.hypot(postS[2] - postS[0], y1 - y0);
        const rail = new THREE.CylinderGeometry(0.03, 0.03, len3d, 6);
        rail.rotateX(Math.PI / 2 - Math.atan2(y1 - y0, postS[2] - postS[0]));
        rail.rotateY(yaw);
        const sMid = (postS[0] + postS[2]) / 2;
        rail.translate(bot[0] + ux * sMid + rx * sAcross, (y0 + y1) / 2, bot[1] + uz * sMid + rz * sAcross);
        rails.push(rail);
      }
    }

    if (!treads.length) return;
    const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    add(treads, new THREE.MeshStandardMaterial({ color: '#b9b2a6', roughness: 0.82 }));
    add(walls, new THREE.MeshStandardMaterial({ color: '#a39b8e', roughness: 0.88 }));
    add(rails, new THREE.MeshStandardMaterial({ color: '#c9ccd0', roughness: 0.35, metalness: 0.75 }));
  }

  /**
   * Flat curved dark-asphalt Milas Lower East Court beneath and east of the cantilevered canopy.
   * Stops cleanly at [-14.3, 35.6] beside the brick podium so river birches sit in grass (Photo 9).
   */
  private buildLowerCourt() {
    const courtY = -1.4 + 0.185;
    // Low continuous granite curb border tracing the curved grass edge of the court
    // It follows the asphalt's own edge and stops either side of the lane that leaves to the south
    const curbEdges: Vec2[][] = [
      [[-15.2, 40.5], [-12.4, 41.9], [-9.4, 42.7], [-6.4, 43.3]],
      [[-0.6, 42.4], [2, 36.1], [6.45, 31.7], [7.65, 27], [7.35, 24.1]],
    ];
    for (const edge of curbEdges) {
      const cg = buildTerrainRibbon(edge, 0.22, this.geo, 0.24, 3.0, 0.34);
      if (!cg) continue;
      const curbMesh = new THREE.Mesh(
        cg,
        this.oval?.graniteMat ?? new THREE.MeshStandardMaterial({ color: '#cbc6bd', roughness: 0.88 })
      );
      curbMesh.castShadow = true;
      curbMesh.receiveShadow = true;
      this.group.add(curbMesh);
    }

    // Flush concrete utility vault pad on the asphalt
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.06, 1.5),
      new THREE.MeshStandardMaterial({ color: '#b8b4ac', roughness: 0.88 })
    );
    pad.position.set(1.2, courtY + 0.02, 33.4);
    pad.receiveShadow = true;
    this.group.add(pad);
  }

  /**
   * Freestanding outdoor basketball hoop on the Milas Lower East Court at [-8.8, 38.8],
   * facing NNW (Math.PI + 0.30). Per real-world photo: ZERO painted court lines.
   */
  private buildMilasBasketballHoop() {
    const courtY = -1.4 + 0.185;
    const hoop = new THREE.Group();
    hoop.position.set(-8.8, courtY, 38.8);
    hoop.rotation.y = Math.PI + 0.3;

    const poleMat = new THREE.MeshStandardMaterial({ color: '#2b2f35', roughness: 0.45, metalness: 0.65 });
    const boardMat = new THREE.MeshStandardMaterial({ color: '#f3f5f8', roughness: 0.32 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#2c3138', roughness: 0.5 });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#e2561d', roughness: 0.38, metalness: 0.5 });
    const netMat = new THREE.MeshBasicMaterial({ color: '#f5f5f5', wireframe: true, transparent: true, opacity: 0.9 });

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 3.65, 12), poleMat);
    pole.position.y = 1.825;
    pole.castShadow = true;
    hoop.add(pole);
    markSolid(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 1.15), poleMat);
    arm.position.set(0, 3.38, 0.58);
    arm.castShadow = true;
    hoop.add(arm);

    const boardZ = 1.18;
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.05, 0.055), boardMat);
    board.position.set(0, 3.42, boardZ);
    board.castShadow = true;
    hoop.add(board);

    const sq = new THREE.Mesh(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.58, 0.44)),
      new THREE.LineBasicMaterial({ color: '#c8371f' })
    );
    sq.position.set(0, 3.24, boardZ + 0.032);
    hoop.add(sq);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.05, 0.075), trimMat);
    trim.position.set(0, 2.9, boardZ);
    hoop.add(trim);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.013, 6, 24), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 3.05, boardZ + 0.34);
    hoop.add(rim);

    const net = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.145, 0.42, 12, 3, true), netMat);
    net.position.set(0, 2.84, boardZ + 0.34);
    hoop.add(net);
    this.group.add(hoop);

    // Resting basketball nearby on the plain asphalt
    const ballTex = document.createElement('canvas');
    ballTex.width = 128;
    ballTex.height = 64;
    const bg = ballTex.getContext('2d')!;
    bg.fillStyle = '#d4632a';
    bg.fillRect(0, 0, 128, 64);
    bg.strokeStyle = '#1e140f';
    bg.lineWidth = 2;
    for (const x of [0, 32, 64, 96]) {
      bg.beginPath();
      bg.moveTo(x, 0);
      bg.lineTo(x, 64);
      bg.stroke();
    }
    bg.beginPath();
    bg.moveTo(0, 32);
    bg.lineTo(128, 32);
    bg.stroke();
    const ballMap = new THREE.CanvasTexture(ballTex);
    ballMap.colorSpace = THREE.SRGBColorSpace;
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 20, 14),
      new THREE.MeshStandardMaterial({ map: ballMap, roughness: 0.7 })
    );
    ball.position.set(-10.1, courtY + 0.12, 35.4);
    ball.rotation.set(0.3, 0.9, 0.15);
    ball.castShadow = true;
    this.group.add(ball);
  }

  /**
   * Lower East Court details matching Photos 9 & 10: river birches, 7 silver bike racks,
   * slim double-sided OLIN COLLEGE directional map pylon, 3 silver benches + trash can,
   * L-shaped & Twin Stair toe fieldstone walls, disc lamp, slope tree, ivy & 3 flagpoles.
   */
  private buildMilasEastCourtLandscape() {
    const courtY = -1.4 + 0.185;
    const silverMat = new THREE.MeshStandardMaterial({ color: '#c4cad0', roughness: 0.34, metalness: 0.7 });
    const barkMat = new THREE.MeshStandardMaterial({ color: '#bfa98e', roughness: 0.92 });
    const birchCrownGeo = makeOrganicCrown(
      [
        [0.0, 5.2, 0.0, 1.55, 1.15, 1.5],
        [1.1, 4.9, 0.35, 1.25, 0.95, 1.2],
        [-1.05, 5.0, 0.45, 1.25, 0.92, 1.15],
        [0.35, 5.4, -1.0, 1.2, 0.95, 1.2],
        [-0.45, 5.9, -0.35, 1.3, 1.0, 1.25],
        [0.6, 6.2, 0.55, 1.1, 0.85, 1.1],
        [0.0, 6.8, 0.0, 1.05, 0.8, 1.05],
      ],
      601
    );
    const birchLeafMat = this.birchLeaves;
    this.grassAreaMats.push({ mat: birchLeafMat, autumn: '#d3ab3f', spring: '#83aa55', winter: '#b3aca2' });

    // 1. Two delicate pale-bark multi-stem river birches in grass beside the south brick wing (Photo 9)
    for (const [bx, bz, sc] of [
      [-12.6, 43.4, 1.05],
      [-12.0, 47.0, 0.95],
    ] as const) {
      const by = this.geo.getElevation(bx, bz) - 0.1;
      const tree = new THREE.Group();
      tree.position.set(bx, by, bz);
      tree.scale.setScalar(sc);
      for (let t = 0; t < 4; t++) {
        const ang = (t * Math.PI * 2) / 4 + 0.3;
        const limb = makeLimb(
          Math.cos(ang) * 0.09, 0, Math.sin(ang) * 0.09,
          Math.cos(ang) * 0.72, 4.8 + (t % 2) * 0.45, Math.sin(ang) * 0.72,
          0.11, 0.045, 7
        );
        const tr = new THREE.Mesh(limb, barkMat);
        tr.castShadow = true;
        tree.add(tr);
      }
      const crown = new THREE.Mesh(birchCrownGeo, birchLeafMat);
      crown.castShadow = true;
      crown.receiveShadow = true;
      tree.add(crown);
      this.group.add(tree);
      this.geo.addSegmentCollider([bx - 0.15, bz], [bx + 0.15, bz], 0.36, 2.6, 'Birch');
    }

    // 2. Concrete pad + 7 silver inverted-U bike racks (Photo 9)
    {
      const r0: Vec2 = [-7.3, 49.0];
      const r1: Vec2 = [-8.2, 56.2];
      const mx = (r0[0] + r1[0]) / 2;
      const mz = (r0[1] + r1[1]) / 2;
      const len = Math.hypot(r1[0] - r0[0], r1[1] - r0[1]);
      const yaw = Math.atan2(r1[0] - r0[0], r1[1] - r0[1]);
      const gy = this.geo.getElevation(mx, mz) + 0.08;
      const rackGrp = new THREE.Group();
      rackGrp.position.set(mx, gy, mz);
      rackGrp.rotation.y = yaw;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, len + 1.4), new THREE.MeshStandardMaterial({ color: '#d0cbc2', roughness: 0.9 }));
      pad.receiveShadow = true;
      rackGrp.add(pad);
      for (let i = 0; i < 7; i++) {
        const rz = -len / 2 + (len * i) / 6;
        const arch = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.032, 6, 14, Math.PI), silverMat);
        arch.position.set(0, 0.44, rz);
        arch.castShadow = true;
        rackGrp.add(arch);
        for (const lx of [-0.42, 0.42]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.44, 6), silverMat);
          leg.position.set(lx, 0.22, rz);
          rackGrp.add(leg);
        }
      }
      this.group.add(rackGrp);
      this.geo.addSegmentCollider(r0, r1, 1.4, 0.95, 'BikeRacks');
    }

    // 3. Slim double-sided OLIN COLLEGE directional map pylon at [1.8, 36.2]
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 512;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0f2744';
      ctx.fillRect(0, 0, 256, 512);
      ctx.fillStyle = '#009bdf';
      ctx.fillRect(0, 0, 256, 20);
      ctx.fillStyle = '#f2f4f7';
      ctx.textAlign = 'center';
      ctx.font = 'bold 30px Helvetica, Arial, sans-serif';
      ctx.fillText('OLIN', 128, 72);
      ctx.fillText('COLLEGE', 128, 108);
      ctx.fillStyle = '#9ac8f5';
      ctx.font = 'bold 18px Helvetica, Arial, sans-serif';
      ctx.fillText('CAMPUS MAP', 128, 152);
      // Simplified map schematic box
      ctx.fillStyle = '#e8e5dd';
      ctx.fillRect(28, 178, 200, 185);
      ctx.strokeStyle = '#6da060';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(128, 260, 56, 36, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#009bdf';
      ctx.fillRect(92, 205, 72, 16);
      ctx.fillRect(88, 300, 80, 22);
      ctx.fillStyle = '#f2f4f7';
      ctx.font = 'bold 16px Helvetica, Arial, sans-serif';
      ctx.fillText('← MILAS HALL', 128, 405);
      ctx.fillText('↑ THE OVAL', 128, 434);
      ctx.fillText('→ GREAT LAWN', 128, 463);
      const pylonTex = new THREE.CanvasTexture(c);
      pylonTex.colorSpace = THREE.SRGBColorSpace;
      pylonTex.userData.keepSize = true;

      const py = new THREE.Group();
      py.position.set(3, courtY, 37);
      py.rotation.y = 0.28;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 2.35, 0.14),
        new THREE.MeshStandardMaterial({ color: '#3b4249', roughness: 0.45, metalness: 0.5 })
      );
      body.position.y = 1.175;
      body.castShadow = true;
      markSolid(body);
      py.add(body);
      const faceMat = new THREE.MeshStandardMaterial({ map: pylonTex, roughness: 0.4 });
      const front = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.85), faceMat);
      front.position.set(0, 1.32, 0.075);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.85), faceMat);
      back.position.set(0, 1.32, -0.075);
      back.rotation.y = Math.PI;
      py.add(front, back);
      this.group.add(py);
    }

    // 4. Three silver slatted benches under the canopy + brushed-silver cylindrical trash can (Photo 10)
    for (const bx of [-11.4, -9.1, -6.8]) {
      const bench = new THREE.Group();
      bench.position.set(bx, courtY, 27.85);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.06, 0.52), silverMat);
      seat.position.y = 0.45;
      seat.castShadow = true;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.4, 0.055), silverMat);
      back.position.set(0, 0.72, -0.23);
      back.castShadow = true;
      bench.add(seat, back);
      for (const lx of [-0.72, 0.72]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.48), silverMat);
        leg.position.set(lx, 0.225, 0);
        bench.add(leg);
      }
      this.group.add(bench);
      this.geo.addSegmentCollider([bx - 0.85, 27.85], [bx + 0.85, 27.85], 0.55, 0.8, 'CourtBench');
    }
    {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.84, 14), silverMat);
      can.position.set(-13.55, courtY + 0.42, 27.8);
      can.castShadow = true;
      markSolid(can);
      this.group.add(can);
    }

    // 5. L-shaped & Twin Stair toe fieldstone walls w/ granite coping (Photo 10 far right)
    if (this.oval) {
      addCappedFieldstoneWall(
        this.group,
        this.geo,
        [
          [-5.2, 26.1],
          [-3.0, 24.5],
          [0.6, 21.9],
          [3.1, 19.6],
        ],
        this.oval.stoneMat,
        this.oval.graniteMat,
        { width: 0.48, height: 0.68 }
      );
      // Disc pole lamp beside the Twin Stair toe
      const lx = 1.9, lz = 18.8;
      const ly = this.geo.getElevation(lx, lz);
      const lamp = new THREE.Group();
      lamp.position.set(lx, ly, lz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 4.4, 8), silverMat);
      pole.position.y = 2.2;
      pole.castShadow = true;
      markSolid(pole);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.16, 0.16, 18), silverMat);
      head.position.y = 4.5;
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 16), this.lampBulbs);
      bulb.position.y = 4.48;
      lamp.add(pole, head, bulb);
      this.group.add(lamp);
    }

    // 6. Ornamental slope tree + low ivy behind the wall (Photo 10 right side)
    {
      const tx = -0.6, tz = 19.6;
      const ty = this.geo.getElevation(tx, tz) - 0.1;
      const tGrp = new THREE.Group();
      tGrp.position.set(tx, ty, tz);
      const tr = new THREE.Mesh(makeLimb(0, 0, 0, 0.08, 2.9, 0.06, 0.16, 0.09, 7), new THREE.MeshStandardMaterial({ color: '#5c4636', roughness: 0.92 }));
      tr.castShadow = true;
      const cn = new THREE.Mesh(
        makeOrganicCrown(
          [
            [0, 3.8, 0, 1.75, 1.25, 1.7],
            [1.05, 3.6, 0.4, 1.25, 0.95, 1.2],
            [-0.95, 3.7, -0.35, 1.3, 1.0, 1.25],
            [0.2, 4.6, -0.1, 1.25, 0.9, 1.2],
          ],
          711
        ),
        leafMaterial({ color: '#6f9a48' })
      );
      cn.castShadow = true;
      cn.receiveShadow = true;
      tGrp.add(tr, cn);
      this.group.add(tGrp);
      this.geo.addSegmentCollider([tx - 0.16, tz], [tx + 0.16, tz], 0.32, 2.8, 'SlopeTree');

      const ivyMat = leafMaterial({ color: '#5f8040' });
      for (const [ix, iz] of [
        [-3.6, 23.6],
        [-1.7, 22.3],
        [0.1, 21.0],
        [1.8, 19.8],
      ] as const) {
        const bush = new THREE.Mesh(makeOrganicCrown([[0, 0, 0, 0.8, 0.8, 0.8]], 720, 34), ivyMat);
        bush.scale.set(1.3, 0.52, 1.1);
        bush.position.set(ix, this.geo.getElevation(ix, iz) + 0.25, iz);
        bush.castShadow = true;
        this.group.add(bush);
      }
    }

    this.buildStreetViewPlanting();

    // 7. Three Flagpoles on the Flagpole Terrace above (Photo 10 upper right!)
    {
      // Walking-tour and drone videos: from the lawn, blue on the left, the national flag, then the white state flag,
      // on the plaza just behind the granite wall
      const flagMaps = [flagTexture('plain-blue'), flagTexture('us'), flagTexture('state')];
      const poles: Vec2[] = [
        [-4.0, 3.6],
        [-1.9, 1.7],
        [0.2, -0.2],
      ];
      poles.forEach(([fx, fz], idx) => {
        const fy = this.geo.getElevation(fx, fz) + 0.2;
        const h = idx === 1 ? 10.5 : 9.2;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.08, h, 8), silverMat);
        pole.position.set(fx, fy + h / 2, fz);
        pole.castShadow = true;
        markSolid(pole);
        this.group.add(pole);
        const flag = new THREE.Mesh(
          wavyFlag(idx === 1 ? 2.1 : 1.6, idx === 1 ? 1.15 : 0.98),
          new THREE.MeshStandardMaterial({ map: flagMaps[idx], side: THREE.DoubleSide, roughness: 0.8 })
        );
        flag.position.set(fx + (idx === 1 ? 1.05 : 0.8), fy + h - 0.75, fz);
        flag.rotation.y = 0.35;
        this.group.add(flag);
      });
    }
  }

  /**
   * Planting seen in Street View: low juniper over the slope between the two grand stairs, clipped shrubs along the
   * dorms' walls, and boxy shrubs outside the Academic Center's round entrance. The beds are placed from the photos;
   * the individual plants are scattered inside them.
   */
  private buildStreetViewPlanting() {
    const rng = mulberry32(2010);
    const clump = makeOrganicCrown([[0, 0, 0, 1, 0.55, 1]], 905, 22, true);
    const shrub = makeOrganicCrown([[0, 0, 0, 1, 0.9, 1]], 906, 24);
    type Spot = { x: number; z: number; r: number };
    const footprints = this.geo.data.buildings.filter((b) => Math.hypot(b.center[0] - 30, b.center[1]) < 220);
    const clear = (x: number, z: number, pad: number) => !pavedNear(this.geo, x, z, pad) && !footprints.some((b) => pointInPolygon(x, z, b.polygon));
    const lay = (g: THREE.BufferGeometry, color: string, spots: Spot[], lift: number) => {
      if (!spots.length) return;
      const mat = leafMaterial({ color });
      const m = new THREE.InstancedMesh(g, mat, spots.length);
      const o = new THREE.Object3D(), tint = new THREE.Color();
      spots.forEach((s, i) => {
        o.position.set(s.x, this.geo.getElevation(s.x, s.z) + lift * s.r, s.z);
        o.rotation.set(0, rng() * 6.28, 0);
        o.scale.set(s.r, s.r * (0.8 + rng() * 0.3), s.r);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, tint.setScalar(0.85 + rng() * 0.3));
      });
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      return mat;
    };
    const fill = (poly: Vec2[], gap: number, r: number, pad: number, own = false): Spot[] => {
      const out: Spot[] = [];
      const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
      for (let x = Math.min(...xs); x < Math.max(...xs); x += gap) for (let z = Math.min(...zs); z < Math.max(...zs); z += gap) {
        const px = x + (rng() - 0.5) * gap * 0.7, pz = z + (rng() - 0.5) * gap * 0.7;
        if (pointInPolygon(px, pz, poly) && (own || clear(px, pz, pad))) out.push({ x: px, z: pz, r: r * (0.8 + rng() * 0.4) });
      }
      return out;
    };
    // The bed between the stairs is painted as planting soil, so it does not count as paved
    const bed: Vec2[] = [[2.6, 1.8], [13.2, 9.8], [6, 16.4], [-2.8, 6.2]];
    const onStairs = (s: Spot) => this.geo.flights.some((f) => {
      const dx = f.b[0] - f.a[0], dz = f.b[1] - f.a[1], l2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((s.x - f.a[0]) * dx + (s.z - f.a[1]) * dz) / l2));
      return Math.hypot(s.x - f.a[0] - dx * t, s.z - f.a[1] - dz * t) < f.halfW + 0.9;
    });
    // Rows across the bed, from the plaza down to the lawn (walking-tour and drone videos)
    const across = (f: number, t: number): Vec2 => {
      const a = [bed[0][0] + (bed[1][0] - bed[0][0]) * f, bed[0][1] + (bed[1][1] - bed[0][1]) * f];
      const b = [bed[3][0] + (bed[2][0] - bed[3][0]) * f, bed[3][1] + (bed[2][1] - bed[3][1]) * f];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    const line = (f: number, n: number, r: number): Spot[] => Array.from({ length: n }, (_, i) => {
      const [x, z] = across(f, (i + 0.5) / n);
      return { x, z, r };
    }).filter((s) => !onStairs(s));
    const ROWS: [number, number, number, number, { autumn: string; spring: string; winter: string }][] = [
      [0.1, 3, 0.85, 0.5, { autumn: '#d9b23c', spring: '#8fae4e', winter: '#9a9080' }],
      [0.24, 6, 0.7, 0.5, { autumn: '#6d3a34', spring: '#6f4a48', winter: '#7d7068' }],
      [0.58, 5, 0.85, 0.7, { autumn: '#c4512f', spring: '#5f8c47', winter: '#8c8076' }],
      [0.93, 9, 0.5, 0.6, { autumn: '#6f8b48', spring: '#6f9a4c', winter: '#8d9a80' }],
    ];
    for (const [f, n, r, lift, tint] of ROWS) {
      const mat = lay(shrub, tint.autumn, line(f, n, r), lift);
      if (mat) this.grassAreaMats.push({ mat, ...tint });
    }
    const inRow = (s: Spot) => ROWS.some(([f, n, r]) => line(f, n, r).some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 1.15));
    lay(clump, '#5f8a52', [
      ...fill(bed, 1.25, 0.95, 0, true).filter((s) => !inRow(s)),
      ...fill([[-92.6, 1.9], [-86, 3.7], [-86, 4.7], [-90, 5.3], [-94.2, 6.7]], 0.95, 0.62, 0, true),
      ...fill([[-10.4, 13], [-6.6, 9.6], [1.6, 19.4], [-2.6, 22.6], [-6, 21.6]], 1.4, 0.9, 1.0),
    ].filter((s) => !onStairs(s)), 0.12);
    // Clipped shrubs along the foot of West and East Hall, wherever no path or door is close
    const hedge: Spot[] = [];
    for (const b of footprints) {
      if (!/^(West|East) Hall$/.test(b.name ?? '')) continue;
      b.polygon.forEach((p, i) => {
        const q = b.polygon[(i + 1) % b.polygon.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 6) return;
        for (let s = 1.2; s < len - 1; s += 1.15) {
          const mx = p[0] + ((q[0] - p[0]) * s) / len, mz = p[1] + ((q[1] - p[1]) * s) / len;
          for (const k of [-1, 1]) {
            const x = mx - ((q[1] - p[1]) / len) * k * 1.0, z = mz + ((q[0] - p[0]) / len) * k * 1.0;
            // Leave gaps, as in the photos, and keep the windows' lower panes free
            if (clear(x, z, 1.4) && Math.sin(s * 0.55 + i * 2) > -0.35 && this.geo.flights.every((f) => distToSegmentSq(x, z, f.a[0], f.a[1], f.b[0], f.b[1]) > (f.halfW + 1.2) ** 2)) hedge.push({ x, z, r: 0.55 + rng() * 0.15 });
          }
        }
      });
    }
    lay(shrub, '#6b8f4c', hedge, 0.5);
    lay(shrub, '#a9ad4e', fill([[-94, 4.4], [-101, 6.6], [-104, 3], [-98, 0]], 1.5, 0.62, 0.8), 0.5);
    // The mass of tall shrubs on the drop-off island
    const isle = lay(shrub, '#a8603a', fill([[-106.4, 47.5], [-99.8, 45.2], [-91, 48.6], [-87.9, 55.2], [-93.2, 55.2], [-99.8, 50.8]], 1.7, 1.15, 0, true).filter(({ x, z }) => ((x + 97.8) / 8.8) ** 2 + ((z - 53.5) / 5.2) ** 2 < 1), 0.6);
    if (isle) this.grassAreaMats.push({ mat: isle, autumn: '#a8603a', spring: '#6f8f4a', winter: '#8f8276' });

    // Five ornamental pears in the plaza between Milas Hall and the O: purple in autumn, white in spring
    const pears: Vec2[] = ([[-16.9, 0], [-22.7, 4.8], [-29, 8.1], [-12.4, 5.1], [-19.4, 10.3]] as Vec2[]).filter(([x, z]) => !this.geo.isInsideAnyBuilding(x, z, 2));
    const pearMat = leafMaterial({ color: '#7b4453' });
    const pearCrown = makeOrganicCrown([[0, 3.6, 0, 1.5, 1.3, 1.5], [0.5, 4.9, 0.2, 1.35, 1.2, 1.3], [-0.5, 4.6, -0.3, 1.3, 1.2, 1.3], [0, 6, 0, 0.95, 0.95, 0.95]], 907, 30);
    const crowns = new THREE.InstancedMesh(pearCrown, pearMat, pears.length);
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.15, 3.4, 8).translate(0, 1.7, 0), new THREE.MeshStandardMaterial({ color: '#5b4a40', roughness: 0.95 }), pears.length);
    const grate = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.06, 1.5), new THREE.MeshStandardMaterial({ color: '#4d3022', roughness: 1 }), pears.length);
    const po = new THREE.Object3D();
    pears.forEach(([x, z], i) => {
      po.position.set(x, this.geo.getElevation(x, z), z);
      po.rotation.y = i * 2.1;
      po.updateMatrix();
      crowns.setMatrixAt(i, po.matrix);
      trunks.setMatrixAt(i, po.matrix);
      po.rotation.y = 0.6;
      po.position.y += 0.05;
      po.updateMatrix();
      grate.setMatrixAt(i, po.matrix);
      this.geo.addSegmentCollider([x - 0.1, z], [x + 0.1, z], 0.3, 3, 'Prop');
    });
    crowns.castShadow = crowns.receiveShadow = trunks.castShadow = grate.receiveShadow = true;
    this.group.add(crowns, trunks, grate);
    this.grassAreaMats.push({ mat: pearMat, autumn: '#7b4453', spring: '#f1ede6', winter: '#8d857f' });

    this.buildLawnKerb();
    this.buildBannerPosts();
    this.buildPond();
  }

  /**
   * The pale granite kerb round the top of the Great Lawn: up the lawn side of the west walk, along the road's edge and
   * down the lawn side of the east walk (walking-tour video, 2025 aerial). It never crosses the road.
   */
  private buildLawnKerb() {
    const parts: THREE.BufferGeometry[] = [];
    const strip = (a: Vec2, b: Vec2, gaps: Vec2[] = []) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l, n = Math.max(1, Math.round(l / 1.5));
      for (let k = 0; k < n; k++) {
        const s = ((k + 0.5) * l) / n, x = a[0] + dx * s, z = a[1] + dz * s;
        if (gaps.some((j) => Math.hypot(j[0] - x, j[1] - z) < 2.6)) continue;
        const h = (q: number) => terrainMeshHeight(this.geo, x + dx * q, z + dz * q);
        const g = new THREE.BoxGeometry(l / n - 0.02, 0.4, 0.2);
        g.rotateZ(Math.atan2(h(0.7) - h(-0.7), 1.4));
        g.rotateY(-Math.atan2(dz, dx));
        g.translate(x, h(0) - 0.06, z);
        parts.push(g);
      }
    };
    const corners: [string, number, Vec2][] = [['42527172', 1, [9.5, 21.5]], ['42527173', -1, [17.6, 13.4]]];
    for (const [id, side, corner] of corners) {
      const way = this.geo.data.paths.find((p) => p.id === id);
      if (!way) continue;
      // Both run up from the dorm end; the lawn is right of the west walk and left of the east one
      const joints = way.points.slice(1, -1), last = way.points.length - 2;
      way.points.slice(0, -1).forEach((a, i) => {
        const b = way.points[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nx = (-(b[1] - a[1]) / l) * 1.58 * side, nz = ((b[0] - a[0]) / l) * 1.58 * side;
        strip([a[0] + nx, a[1] + nz], i === last ? corner : [b[0] + nx, b[1] + nz], i ? joints : [...joints, a]);
      });
    }
    strip(corners[0][2], corners[1][2]);
    // The road's upper edge: between the two stairs, and from the right-hand stair to the Campus Center
    strip([6.5, 16.7], [13.0, 10.2]);
    strip([15.9, 7.2], [19, 3.4]);
    const m = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshStandardMaterial({ color: '#bdb9b0', roughness: 0.85 }));
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
  }

  /** Black lamp posts with plain blue banners at the drop-off and along Olin Way (drone video; spacing estimated). */
  private buildBannerPosts() {
    const spots: Vec2[] = [[-107, 37.4], [-89, 37.4]];
    for (const r of this.geo.data.roads) {
      if (r.id !== '42605197') continue;
      let left = 12;
      for (let i = 0; i + 1 < r.points.length; i++) {
        const [a, b] = [r.points[i], r.points[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (; left < l; left += 34) {
          const t = left / l, x = a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / l) * 5.4, z = a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / l) * 5.4;
          if (!pavedNear(this.geo, x, z, 0.3)) spots.push([x, z]);
        }
        left -= l;
      }
    }
    const black = new THREE.MeshStandardMaterial({ color: '#22262a', roughness: 0.5, metalness: 0.4 });
    const post = new THREE.InstancedMesh(mergeGeometries([
      new THREE.CylinderGeometry(0.07, 0.1, 4.6, 8).translate(0, 2.3, 0),
      new THREE.CylinderGeometry(0.16, 0.2, 0.5, 10).translate(0, 0.25, 0),
      new THREE.CylinderGeometry(0.3, 0.18, 0.5, 10).translate(0, 4.8, 0),
      new THREE.BoxGeometry(0.75, 0.04, 0.04).translate(0.4, 4.2, 0),
      new THREE.BoxGeometry(0.75, 0.04, 0.04).translate(0.4, 2.75, 0),
    ])!, black, spots.length);
    const banner = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.62, 1.4).translate(0.43, 3.48, 0), new THREE.MeshStandardMaterial({ color: '#1f6fae', side: THREE.DoubleSide, roughness: 0.8 }), spots.length);
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 10, 8).translate(0, 5.08, 0), this.lampBulbs, spots.length);
    const o = new THREE.Object3D();
    spots.forEach(([x, z], i) => {
      o.position.set(x, this.geo.getElevation(x, z), z);
      o.rotation.y = i * 0.7;
      o.updateMatrix();
      for (const m of [post, banner, bulbs]) m.setMatrixAt(i, o.matrix);
      this.geo.addSegmentCollider([x - 0.08, z], [x + 0.08, z], 0.2, 4.6, 'Prop');
    });
    post.castShadow = banner.castShadow = true;
    this.group.add(post, banner, bulbs);
  }

  /** Still water, level, a little below its banks. */
  private buildPond() {
    const ys = OLIN_POND.map(([x, z]) => this.geo.getElevation(x, z)).sort((a, b) => a - b);
    const shape = new THREE.Shape(OLIN_POND.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#26343a', roughness: 0.12, metalness: 0.35 }));
    m.position.y = ys[Math.floor(ys.length / 2)] + 0.12;
    m.receiveShadow = true;
    this.group.add(m);
  }

  /** Rows of trees the drone video and the 2025 aerial show; most turn red or orange in autumn. */
  private rowTrees(): { p: Vec2; s: number }[] {
    const out: { p: Vec2; s: number }[] = [];
    const free = (x: number, z: number, pad = 1) => !pavedNear(this.geo, x, z, pad) && !this.geo.isInsideAnyBuilding(x, z, 3) && this.geo.flights.every((f) => distToSegmentSq(x, z, f.a[0], f.a[1], f.b[0], f.b[1]) > (f.halfW + 1.2) ** 2);
    const add = (x: number, z: number, s: number, gap = 5) => {
      if (free(x, z) && out.every((t) => Math.hypot(t.p[0] - x, t.p[1] - z) > gap)) out.push({ p: [x, z], s });
    };
    const along = (pts: Vec2[], off: number, gap: number, s: number, start = gap / 2) => {
      let left = start;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i], pts[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (; left < l; left += gap) add(a[0] + ((b[0] - a[0]) * left) / l - ((b[1] - a[1]) / l) * off, a[1] + ((b[1] - a[1]) * left) / l + ((b[0] - a[0]) / l) * off, s);
        left -= l;
      }
    };
    const west = this.geo.data.paths.find((p) => p.id === '42527172');
    if (west) along(west.points, -4.6, 12, 0.85, 7);
    for (const [x, z] of [[31, 16.5], [38, 22.5], [70, 47], [82, 50.5], [88.6, 63.5], [110, 83]]) add(x, z, 0.62);
    // The drop-off lawn, and the row in front of Milas Hall's west side
    for (const [x, z] of [[-77.7, 11.5], [-84.4, 13.8], [-91.9, 16.3], [-98.7, 18.7], [-104.9, 22.4], [-110.3, 27], [-115.3, 32]]) add(x, z, 0.7);
    // Olin Way: both verges and the medians
    const way = this.geo.data.roads.find((r) => r.id === '42605197');
    if (way) for (const k of [-1, 1]) along(way.points, k * 9.2, 9.5, 0.75);
    const upper: Vec2[] = [[-168.6, 170], [-170, 150], [-168.6, 128], [-164, 110], [-155.5, 95.5], [-143.5, 82], [-128.5, 67.5]];
    for (const k of [-1, 1]) along(upper, k * 12.5, 9.5, 0.75);
    for (const [x, z] of [[-122, 62], [-131, 72], [-140, 80.5], [-155, 94], [-160.5, 104.5], [-165.5, 117], [-168.8, 130]]) out.push({ p: [x, z], s: 0.7 });
    return out;
  }

  /**
   * Outdoor basketball court: a painted hard-court surface draped over the terrain, plus a
   * pole-mounted hoop (backboard, rim, net) at each end. Only the poles are solid, so you can
   * walk under the backboards.
   */
  private buildBasketballCourt(poly: Vec2[]) {
    if (poly.length !== 4) return;
    // Local frame: origin at a corner, U along the long side, V along the short side
    let o = 0;
    const len = (i: number) => {
      const [ax, az] = poly[i];
      const [bx, bz] = poly[(i + 1) % 4];
      return Math.hypot(bx - ax, bz - az);
    };
    if (len(0) > len(1)) o = 3; // make poly[o]→poly[o+1] a short side, poly[o+1]→poly[o+2] a long side
    const p0 = poly[(o + 1) % 4];
    const pU = poly[(o + 2) % 4];
    const pV = poly[o];
    const L = Math.hypot(pU[0] - p0[0], pU[1] - p0[1]);
    const W = Math.hypot(pV[0] - p0[0], pV[1] - p0[1]);
    const ux = (pU[0] - p0[0]) / L, uz = (pU[1] - p0[1]) / L;
    const vx = (pV[0] - p0[0]) / W, vz = (pV[1] - p0[1]) / W;
    const toWorld = (u: number, v: number): Vec2 => [p0[0] + ux * u + vx * v, p0[1] + uz * u + vz * v];

    // Painted surface texture, 40 px per metre
    const PX = 40;
    const c = document.createElement('canvas');
    c.width = Math.round(L * PX);
    c.height = Math.round(W * PX);
    const g = c.getContext('2d')!;
    g.fillStyle = '#9a4b3a'; // out-of-bounds apron
    g.fillRect(0, 0, c.width, c.height);
    const inset = 0.7;
    const iL = L - inset * 2, iW = W - inset * 2;
    g.fillStyle = '#2f5d7c'; // playing area
    g.fillRect(inset * PX, inset * PX, iL * PX, iW * PX);
    const midV = W / 2;
    g.fillStyle = '#c4613f'; // keys
    const keyLen = Math.min(5.8, iL / 2 - 2), keyW = Math.min(4.9, iW - 1);
    g.fillRect(inset * PX, (midV - keyW / 2) * PX, keyLen * PX, keyW * PX);
    g.fillRect((L - inset - keyLen) * PX, (midV - keyW / 2) * PX, keyLen * PX, keyW * PX);

    g.strokeStyle = '#f4f1ea';
    g.lineWidth = 0.08 * PX;
    g.strokeRect(inset * PX, inset * PX, iL * PX, iW * PX);
    g.beginPath();
    g.moveTo((L / 2) * PX, inset * PX);
    g.lineTo((L / 2) * PX, (W - inset) * PX);
    g.stroke();
    g.beginPath();
    g.arc((L / 2) * PX, midV * PX, 1.8 * PX, 0, Math.PI * 2);
    g.stroke();
    const threeR = Math.min(6.75, iW / 2 - 0.4);
    for (const end of [0, 1]) {
      const base = end === 0 ? inset : L - inset;
      const dir = end === 0 ? 1 : -1;
      const keyEnd = base + dir * keyLen;
      g.strokeRect(Math.min(base, keyEnd) * PX, (midV - keyW / 2) * PX, keyLen * PX, keyW * PX);
      // Free-throw circle
      g.beginPath();
      g.arc(keyEnd * PX, midV * PX, 1.8 * PX, 0, Math.PI * 2);
      g.stroke();
      // Three-point arc around the rim
      const rimU = base + dir * 1.575;
      // Half-circle bulging toward mid-court
      const start = end === 0 ? -Math.PI / 2 : Math.PI / 2;
      g.beginPath();
      g.arc(rimU * PX, midV * PX, threeR * PX, start, start + Math.PI, false);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;

    const geom = buildTerrainPolygon(poly, this.geo, 0.16);
    if (!geom) return;
    // Project world XZ into the court's local frame for UVs
    const pos = geom.attributes.position as THREE.BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - p0[0];
      const dz = pos.getZ(i) - p0[1];
      uv[i * 2] = (dx * ux + dz * uz) / L;
      uv[i * 2 + 1] = 1 - (dx * vx + dz * vz) / W;
    }
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const court = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    court.receiveShadow = true;
    this.group.add(court);

    // Hoops
    const poleMat = new THREE.MeshStandardMaterial({ color: '#2b2f35', roughness: 0.5, metalness: 0.6 });
    const boardMat = new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.35 });
    const boardTrimMat = new THREE.MeshStandardMaterial({ color: '#c8371f', roughness: 0.5 });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#e2561d', roughness: 0.4, metalness: 0.5 });
    const netMat = new THREE.MeshBasicMaterial({ color: '#f5f5f5', wireframe: true, transparent: true, opacity: 0.85 });

    for (const end of [0, 1]) {
      const dir = end === 0 ? 1 : -1;
      const base = end === 0 ? inset : L - inset;
      const [px, pz] = toWorld(base - dir * 0.35, midV); // pole just behind the baseline
      const groundY = this.geo.getElevation(px, pz) + 0.16;
      const hoop = new THREE.Group();
      hoop.position.set(px, groundY, pz);
      // Local +Z points into the court
      hoop.rotation.y = Math.atan2(ux * dir, uz * dir);
      this.group.add(hoop);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.6, 12), poleMat);
      pole.position.y = 1.8;
      pole.castShadow = true;
      hoop.add(pole);
      markSolid(pole);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.3), poleMat);
      arm.position.set(0, 3.45, 0.65);
      hoop.add(arm);

      // Backboard 1.2 m inside the baseline, bottom edge at 2.9 m
      const boardZ = 0.35 + 1.2;
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.05), boardMat);
      board.position.set(0, 2.9 + 0.525, boardZ);
      board.castShadow = true;
      hoop.add(board);
      // Shooter's square
      const sq = new THREE.Mesh(new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.59, 0.45)), new THREE.LineBasicMaterial({ color: '#c8371f' }));
      sq.position.set(0, 3.05 + 0.2, boardZ + 0.03);
      hoop.add(sq);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.05, 0.07), boardTrimMat);
      trim.position.set(0, 2.9, boardZ);
      hoop.add(trim);

      // Rim (inner diameter 0.45 m) and net
      const rimZ = boardZ + 0.15 + 0.23;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.012, 6, 24), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 3.05, rimZ);
      hoop.add(rim);
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.16), rimMat);
      bracket.position.set(0, 3.04, boardZ + 0.1);
      hoop.add(bracket);
      const net = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.15, 0.42, 12, 3, true), netMat);
      net.position.set(0, 3.05 - 0.21, rimZ);
      hoop.add(net);
    }

    // A ball someone left behind
    const [bx, bz] = toWorld(L / 2 + 2.2, midV + 1.4);
    const ballTex = document.createElement('canvas');
    ballTex.width = 128;
    ballTex.height = 64;
    const bg = ballTex.getContext('2d')!;
    bg.fillStyle = '#d4632a';
    bg.fillRect(0, 0, 128, 64);
    bg.strokeStyle = '#1e140f';
    bg.lineWidth = 2;
    for (const x of [0, 32, 64, 96]) {
      bg.beginPath();
      bg.moveTo(x, 0);
      bg.lineTo(x, 64);
      bg.stroke();
    }
    bg.beginPath();
    bg.moveTo(0, 32);
    bg.lineTo(128, 32);
    bg.stroke();
    const ballMap = new THREE.CanvasTexture(ballTex);
    ballMap.colorSpace = THREE.SRGBColorSpace;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), new THREE.MeshStandardMaterial({ map: ballMap, roughness: 0.7 }));
    ball.position.set(bx, this.geo.getElevation(bx, bz) + 0.16 + 0.12, bz);
    ball.rotation.set(0.4, 1.1, 0.2);
    ball.castShadow = true;
    this.group.add(ball);
  }

  private buildAreasAndSports() {
    const poolMat = new THREE.MeshStandardMaterial({
      color: '#329ed8',
      roughness: 0.18,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const rng = mulberry32(404);
    const flowerPositions: { x: number; y: number; z: number; color: string }[] = [];
    const flowerPalette = ['#f4c430', '#c06be8', '#ff7ea5', '#ffffff', '#64b5f6', '#ffa336'];

    for (const a of this.geo.data.areas) {
      if (a.kind === 'wetland' || a.kind === 'park') continue;

      if (a.kind === 'basketball') {
        this.buildBasketballCourt(a.polygon);
        continue;
      }
      if (a.kind === 'pool') {
        const geom = buildTerrainPolygon(a.polygon, this.geo, 0.16);
        if (geom) {
          const mesh = new THREE.Mesh(geom, poolMat);
          mesh.receiveShadow = true;
          this.group.add(mesh);
        }
        continue;
      }

      // Tennis court white net
      if (a.kind === 'tennis') {
        const [cx, cz] = a.center;
        const cy = this.geo.getElevation(cx, cz) + 0.6;
        const net = new THREE.Mesh(
          new THREE.BoxGeometry(10.5, 0.9, 0.08),
          new THREE.MeshStandardMaterial({ color: '#eef2f6', roughness: 0.7 })
        );
        net.position.set(cx, cy, cz);
        net.rotation.y = 0.72;
        this.group.add(net);
      }

      // Wildflower patch blossoms!
      if (a.kind === 'wildflower') {
        for (let k = 0; k < 55; k++) {
          const ang = rng() * Math.PI * 2;
          const rad = Math.sqrt(rng()) * 11;
          const fx = a.center[0] + Math.cos(ang) * rad;
          const fz = a.center[1] + Math.sin(ang) * rad;
          if (pointInPolygon(fx, fz, a.polygon)) {
            flowerPositions.push({
              x: fx,
              y: this.geo.getElevation(fx, fz) + 0.35 + rng() * 0.25,
              z: fz,
              color: flowerPalette[Math.floor(rng() * flowerPalette.length)],
            });
          }
        }
      }
    }

    buildOlinParking(this.geo, this.group);

    // Instanced Wildflower blossoms
    if (flowerPositions.length > 0) {
      const flGeo = new THREE.DodecahedronGeometry(0.24, 0);
      const flMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
      const flInst = new THREE.InstancedMesh(flGeo, flMat, flowerPositions.length);
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      flowerPositions.forEach((f, idx) => {
        dummy.position.set(f.x, f.y, f.z);
        dummy.scale.setScalar(0.75 + (idx % 4) * 0.18);
        dummy.updateMatrix();
        flInst.setMatrixAt(idx, dummy.matrix);
        col.set(f.color);
        flInst.setColorAt(idx, col);
      });
      flInst.instanceMatrix.needsUpdate = true;
      if (flInst.instanceColor) flInst.instanceColor.needsUpdate = true;
      this.group.add(flInst);
    }
  }

  private buildOvalCenterpiece() {
    // The O's paving, curb, seat blocks, trees, lamps and fieldstone wall live in ovalLandscape.ts
    this.oval = buildOvalLandscape(this.geo, this.group, this.lampBulbs);
    this.jMapleInst = this.oval.mapleCanopy;
    this.uplightMat = this.oval.uplightMat;
    this.lampLights.push(...this.oval.lampLights);
  }
  private oval?: OvalLandscape;

  private buildLampposts() {
    const poleMat = new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.silver, roughness: 0.35, metalness: 0.7 });
    // Lampposts line the main walks (the O's own lamps are instanced in ovalLandscape.ts)
    const lampCoords: Vec2[] = [];
    lampCoords.push(
      // The Great Lawn's two walks and Milas Hall's east side, read off the 2025 aerial
      [10.9, 31.7], [21.7, 46.8], [33.9, 64.5], [46, 82.1], [54.8, 94.7], [65.2, 109.7],
      [41.7, 27.6], [58.9, 40.8], [76.9, 54.9], [88.7, 64], [102.7, 74.8], [119.7, 88.1],
      [-5.9, 43.7], [-8.6, 62], [-13.5, 67.6], [-41.1, 73.7], [-54.5, 74.9], [104.5, 42.1],
      [-86, -24], [32, 130], [-74, 150], [-88, 250], [-78, 355],
      [159.9, 63.0], // the "Secret Spot" parking space
    );

    lampCoords.forEach(([lx, lz], idx) => {
      const ly = this.geo.getElevation(lx, lz);
      const g = new THREE.Group();
      g.position.set(lx, ly, lz);

      // Contemporary slim silver pole with a flat saucer head (as on Olin's walks)
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.6, 8), poleMat);
      pole.position.y = 2.3;
      pole.castShadow = true;
      markSolid(pole);
      g.add(pole);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.12, 20), poleMat);
      cap.position.y = 4.66;
      g.add(cap);

      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 20), this.lampBulbs);
      bulb.position.y = 4.59;
      g.add(bulb);

      // Attach real warm point lights to core Oval / plaza lampposts for gorgeous Night lighting
      if (idx === 6) {
        const pt = new THREE.PointLight('#ffbe63', 0, 28, 1.6);
        pt.position.set(0, 4.2, 0);
        g.add(pt);
        this.lampLights.push(pt);
      }

      this.group.add(g);
    });
  }

  private buildDiscGolfAndProps() {
    const metalMat = new THREE.MeshStandardMaterial({ color: '#d0d5db', roughness: 0.4, metalness: 0.7 });
    const basketAccent = new THREE.MeshStandardMaterial({ color: '#e8aa24', roughness: 0.45 });

    // Olin Disc Golf Baskets starting near real OSM Tee #1!
    const baskets: Vec2[] = [
      [81.7, -98.9],
      [135.0, -78.0],
      [176.5, -18.0],
      [165.0, 118.0],
    ];
    for (const [bx, bz] of baskets) {
      const by = this.geo.getElevation(bx, bz);
      const b = new THREE.Group();
      b.position.set(bx, by, bz);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.65, 8), metalMat);
      pole.position.y = 0.82;
      b.add(pole);

      const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.22, 12), metalMat);
      tray.position.y = 0.92;
      b.add(tray);
      markSolid(pole, tray);

      const topBand = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.14, 12), basketAccent);
      topBand.position.y = 1.6;
      b.add(topBand);

      const chains = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.16, 0.56, 8, 1, true),
        new THREE.MeshStandardMaterial({ color: '#b4bcc4', wireframe: true })
      );
      chains.position.y = 1.28;
      b.add(chains);

      this.group.add(b);
    }

    // (Great Lawn volleyball net and fictional fieldstone walls removed per real-world campus audit)

    // LPB Baja Paddock orange safety cones!
    const coneMat = new THREE.MeshStandardMaterial({ color: '#ff5e1a', roughness: 0.6 });
    const coneSpots: Vec2[] = [
      [-94, -36], [-98, -32], [-104, -30], [-108, -35], [-102, -26],
    ];
    for (const [cx, cz] of coneSpots) {
      const cy = this.geo.getElevation(cx, cz);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.72, 10), coneMat);
      cone.position.set(cx, cy + 0.36, cz);
      cone.castShadow = true;
      markSolid(cone);
      this.group.add(cone);
    }

    // Secret Spot cozy wooden bench facing the woods
    const ssx = 158.0;
    const ssz = 64.5;
    const ssy = this.geo.getElevation(ssx, ssz);
    const sBench = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.45, 0.65),
      new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.9 })
    );
    sBench.position.set(ssx, ssy + 0.25, ssz);
    sBench.rotation.y = 0.6;
    markSolid(sBench);
    this.group.add(sBench);
  }

  private buildParcelBBonfire() {
    const bx = 225.0;
    const bz = 145.0;
    const by = this.geo.getElevation(bx, bz);

    const pit = new THREE.Group();
    pit.position.set(bx, by, bz);

    // Ring of Needham fieldstones
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#7a7770', roughness: 0.95 });
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), stoneMat);
      st.position.set(Math.cos(ang) * 1.65, 0.22, Math.sin(ang) * 1.65);
      st.scale.set(1.2, 0.65, 1.0);
      markSolid(st);
      pit.add(st);
    }

    // Crossed logs
    const logMat = new THREE.MeshStandardMaterial({ color: '#4d3320', roughness: 0.95 });
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.0, 7), logMat);
      log.position.set(0, 0.35, 0);
      log.rotation.z = 0.95;
      log.rotation.y = (i * Math.PI) / 4;
      pit.add(log);
    }

    // Sitting logs around the bonfire clearing!
    for (let i = 0; i < 4; i++) {
      const ang = i * 1.45 + 0.3;
      const seatLog = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 3.2, 8), logMat);
      seatLog.rotation.z = Math.PI / 2;
      seatLog.rotation.y = ang + Math.PI / 2;
      seatLog.position.set(Math.cos(ang) * 4.4, 0.3, Math.sin(ang) * 4.4);
      seatLog.castShadow = true;
      markSolid(seatLog);
      pit.add(seatLog);
    }

    // Glowing fire core
    const fireCore = new THREE.Mesh(
      new THREE.ConeGeometry(0.72, 1.7, 7),
      new THREE.MeshBasicMaterial({ color: '#ff8a24' })
    );
    fireCore.position.y = 0.85;
    markSolid(fireCore); // no standing in the bonfire
    pit.add(fireCore);

    // Rising ember sparks
    const emberGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const emberMat = new THREE.MeshBasicMaterial({ color: '#ffd35c' });
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(emberGeo, emberMat);
      this.group.add(m);
      this.embers.push({
        mesh: m,
        baseX: bx,
        baseY: by + 0.6,
        baseZ: bz,
        phase: (i / 16) * Math.PI * 2,
        speed: 1.4 + (i % 4) * 0.35,
        radius: 0.45 + (i % 5) * 0.18,
      });
    }

    const light = new THREE.PointLight('#ff842b', 18, 42, 1.5);
    light.position.set(0, 2.2, 0);
    pit.add(light);

    this.group.add(pit);
    return { light, fireCore };
  }

  private buildSeasonalForest() {
    const rng = mulberry32(2006); // Olin's inaugural Class of 2006!
    const b = this.geo.data.bounds;
    const ovalRing = this.geo.data.ovalRing;
    const greatLawn = this.geo.data.greatLawn;

    const maples: { x: number; y: number; z: number; s: number; rot: number }[] = [];
    const oaks: { x: number; y: number; z: number; s: number; rot: number }[] = [];
    const pines: { x: number; y: number; z: number; s: number; rot: number }[] = [];

    const clearAreas = this.geo.data.areas.filter(
      (a) => a.kind === 'parking' || a.kind === 'tennis' || a.kind === 'baseball' || a.kind === 'basketball' || a.kind === 'grass_pitch' || a.kind === 'pool'
    );

    const isClearForTree = (x: number, z: number, wood = false): boolean => {
      // Keep The Oval and Great Lawn wide open
      if (pointInPolygon(x, z, ovalRing)) return false;
      if (pointInPolygon(x, z, greatLawn)) return false;
      if (!wood) {
        // Keep upper Great Lawn, Milas south slope, and West/East Hall front middle lawn completely open
        if (x > -88 && x < 130 && z > 42 && z < 152) return false;
        // Keep Milas west colonnade & lower east court clear
        if (x > -85 && x < -48 && z > 8 && z < 72) return false;
        if (x > -18 && x < 14 && z > 20 && z < 58) return false;
      }
      if (pointInPolygon(x, z, OLIN_POND)) return false;
      // Keep Parcel B bonfire clearing open
      if (Math.hypot(x - 225, z - 145) < 12.5) return false;
      // Keep buildings clear
      if (this.geo.isInsideAnyBuilding(x, z, wood ? 4.2 : 5.5)) return false;
      // Keep every painted road, walk and plaza clear
      if (pavedNear(this.geo, x, z, wood ? 1.6 : 2.4)) return false;
      // Keep sports & parking areas clear
      for (const a of clearAreas) {
        if (Math.hypot(x - a.center[0], z - a.center[1]) < 95 && pointInPolygon(x, z, a.polygon)) {
          return false;
        }
      }
      // Keep roads clear
      for (const r of this.geo.data.roads) {
        const minClear = (r.width * 0.5 + 3.2) ** 2;
        for (let i = 0; i < r.points.length - 1; i++) {
          if (distToSegmentSq(x, z, r.points[i][0], r.points[i][1], r.points[i + 1][0], r.points[i + 1][1]) < minClear) {
            return false;
          }
        }
      }
      // Keep core footpaths clear
      for (const p of this.geo.data.paths) {
        const minClear = 2.6 * 2.6;
        for (let i = 0; i < p.points.length - 1; i++) {
          if (distToSegmentSq(x, z, p.points[i][0], p.points[i][1], p.points[i + 1][0], p.points[i + 1][1]) < minClear) {
            return false;
          }
        }
      }
      return true;
    };

    const allPlaced: Vec2[] = [];
    const plant = (x: number, z: number, s: number, species: number) => {
      allPlaced.push([x, z]);
      const t = { x, y: this.geo.getElevation(x, z), z, s, rot: rng() * Math.PI * 2 };
      const [list, seeds] =
        species < 0.38 ? [maples, this.mapleSeeds] : species < 0.68 ? [oaks, this.oakSeeds] : [pines, this.pineSeeds];
      list.push(t);
      seeds.push(rng());
    };
    for (const t of this.rowTrees()) plant(t.p[0], t.p[1], t.s, 0.1);
    // The woods the 2025 aerial shows around the academic buildings and lots
    for (const w of OLIN_WOODS) {
      const xs = w.poly.map((p) => p[0]), zs = w.poly.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const tries = Math.round(((x1 - x0) * (z1 - z0)) / (w.gap * w.gap) * 3);
      for (let i = 0; i < tries; i++) {
        const x = x0 + rng() * (x1 - x0), z = z0 + rng() * (z1 - z0);
        if (!pointInPolygon(x, z, w.poly) || allPlaced.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < w.gap * w.gap)) continue;
        if (!isClearForTree(x, z, true)) continue;
        plant(x, z, 0.85 + rng() * 0.75, rng() < w.pine ? 0.9 : rng() * 0.68);
      }
    }
    const inWoods = allPlaced.length;
    const maxAttempts = 2200;
    for (let i = 0; i < maxAttempts && allPlaced.length < inWoods + 560; i++) {
      // Bias extra density into Parcel B woods (east & south-east) and Olin Way hillside!
      let x: number;
      let z: number;
      const roll = rng();
      if (roll < 0.42) {
        // Parcel B lush forest!
        x = 148 + rng() * 290;
        z = -50 + rng() * 440;
      } else if (roll < 0.62) {
        // Olin Way wooded hillside & West campus fringe
        x = b.minX + 20 + rng() * 260;
        z = 70 + rng() * 360;
      } else {
        // Whole campus perimeter & Babson border
        x = b.minX + 18 + rng() * (b.maxX - b.minX - 36);
        z = b.minZ + 18 + rng() * (b.maxZ - b.minZ - 36);
      }

      const minSpacing = x > 148 ? 7.8 : 10.5;
      if (allPlaced.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < minSpacing * minSpacing)) {
        continue;
      }
      if (!isClearForTree(x, z)) continue;

      plant(x, z, 0.8 + rng() * 0.7, rng());
    }

    // The main entrance has its own trees; done last so that the rest of the woods stay where they were
    for (const [list, seeds] of [[maples, this.mapleSeeds], [oaks, this.oakSeeds], [pines, this.pineSeeds]] as const)
      for (let i = list.length - 1; i >= 0; i--)
        if (pointInPolygon(list[i].x, list[i].z, ENTRANCE_CLEAR)) {
          list.splice(i, 1);
          seeds.splice(i, 1);
        }
    for (const [x, z, s, kind] of ENTRANCE_TREES) if (!pavedNear(this.geo, x, z, 0.6)) plant(x, z, s, { maple: 0.1, oak: 0.5, pine: 0.9 }[kind]);

    const trunkBox = (r: number) => new THREE.Box3(new THREE.Vector3(-r, 0, -r), new THREE.Vector3(r, 3.2, r));
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4433', roughness: 0.95 });
    const dummy = new THREE.Object3D();

    // 1. Sugar Maples: tapered trunk + 3 forked upper branches + 5-cluster rounded crown with baked vertex AO
    const mapleWoodGeo = mergeGeometries([
      makeLimb(0, 0, 0, 0.04, 3.6, 0.02, 0.36, 0.22, 6),
      makeLimb(0.04, 3.2, 0.02, 1.35, 5.4, 0.55, 0.16, 0.07, 5),
      makeLimb(0.04, 3.3, 0.02, -1.25, 5.5, 0.65, 0.16, 0.07, 5),
      makeLimb(0.04, 3.4, 0.02, 0.1, 5.8, -1.2, 0.15, 0.06, 5),
    ]);
    const mapleWoodInst = new THREE.InstancedMesh(mapleWoodGeo, trunkMat, maples.length);
    mapleWoodInst.castShadow = mapleWoodInst.receiveShadow = true;
    markSolid(mapleWoodInst);
    mapleWoodInst.userData.hit = trunkBox(0.32);

    const mapleGeo = makeOrganicCrown(
      [
        [0, 6.4, 0, 2.55, 2.15, 2.45],
        [1.75, 5.8, 0.65, 1.95, 1.55, 1.9],
        [-1.65, 5.9, 0.85, 1.9, 1.5, 1.85],
        [0.15, 6.2, -1.65, 2.0, 1.6, 1.9],
        [0.2, 7.8, 0.15, 1.85, 1.45, 1.8],
      ],
      1001
    );
    const mapleMat = leafMaterial();
    this.mapleCrownInst = new THREE.InstancedMesh(mapleGeo, mapleMat, maples.length);
    this.mapleCrownInst.castShadow = true;
    this.mapleCrownInst.receiveShadow = true;

    maples.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      this.mapleCrownInst.setMatrixAt(i, dummy.matrix);
      mapleWoodInst.setMatrixAt(i, dummy.matrix);
    });

    // 2. Red Oaks: stout flared trunk + 4 spreading limbs + 6-cluster broad crown with baked vertex AO
    const oakWoodGeo = mergeGeometries([
      makeLimb(0, 0, 0, -0.04, 3.2, 0.04, 0.44, 0.28, 7),
      makeLimb(0, 2.9, 0, 1.85, 5.0, 0.4, 0.2, 0.08, 5),
      makeLimb(0, 3.0, 0, -1.75, 5.1, 0.55, 0.2, 0.08, 5),
      makeLimb(0, 2.95, 0, 0.4, 5.2, -1.75, 0.19, 0.08, 5),
      makeLimb(0, 3.1, 0, -0.35, 5.15, 1.65, 0.19, 0.08, 5),
    ]);
    const oakWoodInst = new THREE.InstancedMesh(oakWoodGeo, trunkMat, oaks.length);
    oakWoodInst.castShadow = oakWoodInst.receiveShadow = true;
    markSolid(oakWoodInst);
    oakWoodInst.userData.hit = trunkBox(0.4);

    const oakGeo = makeOrganicCrown(
      [
        [0, 6.2, 0, 2.85, 1.95, 2.75],
        [2.1, 5.4, 0.45, 2.05, 1.45, 1.95],
        [-2.05, 5.5, 0.65, 2.1, 1.5, 2.0],
        [0.45, 5.6, -2.0, 2.05, 1.45, 1.95],
        [-0.35, 5.55, 1.95, 2.0, 1.4, 1.9],
        [0.15, 7.25, -0.1, 2.15, 1.35, 2.05],
      ],
      1002
    );
    const oakMat = leafMaterial();
    this.oakCrownInst = new THREE.InstancedMesh(oakGeo, oakMat, oaks.length);
    this.oakCrownInst.castShadow = true;
    this.oakCrownInst.receiveShadow = true;

    oaks.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      this.oakCrownInst.setMatrixAt(i, dummy.matrix);
      oakWoodInst.setMatrixAt(i, dummy.matrix);
    });

    // 3. Eastern White Pines: tall straight trunk + 5 tiered layered bough whorls (no single sharp cone!)
    const pineWoodGeo = makeLimb(0, 0, 0, 0, 10.6, 0, 0.34, 0.08, 6);
    const pineWoodInst = new THREE.InstancedMesh(pineWoodGeo, trunkMat, pines.length);
    pineWoodInst.castShadow = pineWoodInst.receiveShadow = true;
    markSolid(pineWoodInst);
    pineWoodInst.userData.hit = trunkBox(0.3);

    const pineGeo = makeOrganicCrown(
      [
        [0, 3.6, 0, 2.95, 0.95, 2.85],
        [0.35, 5.1, -0.25, 2.55, 0.92, 2.5],
        [-0.25, 6.7, 0.2, 2.15, 0.88, 2.1],
        [0.15, 8.2, 0.1, 1.72, 0.85, 1.68],
        [0, 9.8, 0, 1.25, 1.05, 1.25],
      ],
      1003,
      30,
      true
    );
    const pineMat = leafMaterial();
    this.pineCrownInst = new THREE.InstancedMesh(pineGeo, pineMat, pines.length);
    this.pineCrownInst.castShadow = true;
    this.pineCrownInst.receiveShadow = true;

    pines.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      this.pineCrownInst.setMatrixAt(i, dummy.matrix);
      pineWoodInst.setMatrixAt(i, dummy.matrix);
    });

    mapleWoodInst.instanceMatrix.needsUpdate = true;
    oakWoodInst.instanceMatrix.needsUpdate = true;
    pineWoodInst.instanceMatrix.needsUpdate = true;
    this.mapleCrownInst.instanceMatrix.needsUpdate = true;
    this.oakCrownInst.instanceMatrix.needsUpdate = true;
    this.pineCrownInst.instanceMatrix.needsUpdate = true;

    this.group.add(mapleWoodInst, oakWoodInst, pineWoodInst, this.mapleCrownInst, this.oakCrownInst, this.pineCrownInst);
  }

  setSeason(season: SeasonPreset) {
    const col = new THREE.Color();

    const maplePalette = {
      autumn: ['#d64527', '#e67822', '#f0b429', '#b83227', '#dd5d26'],
      spring: ['#4ea345', '#64b851', '#f3b7c7', '#45963e', '#76c25b'],
      winter: ['#cfd8e2', '#b9c6d4', '#dce4ec', '#a9b6c4', '#c5d0dc'],
    }[season];

    const oakPalette = {
      autumn: ['#9e4624', '#c26927', '#7b8c38', '#ad5929', '#d4942a'],
      spring: ['#3f853c', '#509c44', '#387a38', '#5ba84b', '#448c3e'],
      winter: ['#a39b92', '#c3ced9', '#998f86', '#bac6d2', '#8e867f'],
    }[season];

    const pinePalette = {
      autumn: ['#285234', '#2f5e3b', '#1f472c', '#356640'],
      spring: ['#2b5e38', '#336b40', '#245230', '#3a7547'],
      winter: ['#4d6e62', '#628076', '#89a39b', '#3d5c52'],
    }[season];

    this.mapleSeeds.forEach((s, i) => {
      col.set(maplePalette[Math.floor(s * maplePalette.length)]);
      this.mapleCrownInst.setColorAt(i, col);
    });
    this.oakSeeds.forEach((s, i) => {
      col.set(oakPalette[Math.floor(s * oakPalette.length)]);
      this.oakCrownInst.setColorAt(i, col);
    });
    this.pineSeeds.forEach((s, i) => {
      col.set(pinePalette[Math.floor(s * pinePalette.length)]);
      this.pineCrownInst.setColorAt(i, col);
    });

    if (this.mapleCrownInst.instanceColor) this.mapleCrownInst.instanceColor.needsUpdate = true;
    if (this.oakCrownInst.instanceColor) this.oakCrownInst.instanceColor.needsUpdate = true;
    if (this.pineCrownInst.instanceColor) this.pineCrownInst.instanceColor.needsUpdate = true;

    for (const gm of this.grassAreaMats) {
      gm.mat.color.set(gm[season]);
    }

    // Red-leaf Japanese maples: burgundy in spring, scarlet in autumn, bare in winter
    const jm = { autumn: ['#a83a32', '#b8452d', '#963038'], spring: ['#7a3036', '#86383a', '#6e2c33'], winter: [] as string[] }[season];
    this.jMapleInst.visible = jm.length > 0;
    for (let i = 0; i < this.jMapleInst.count; i++) {
      if (jm.length) this.jMapleInst.setColorAt(i, col.set(jm[i % jm.length]));
    }
    if (this.jMapleInst.instanceColor) this.jMapleInst.instanceColor.needsUpdate = true;
    this.oval?.setSeason(season);
  }

  setNightFactor(nightFactor: number) {
    this.lampBulbs.emissiveIntensity = nightFactor > 0.4 ? 2.4 : nightFactor * 1.1;
    if (this.uplightMat) this.uplightMat.emissiveIntensity = 0.2 + nightFactor * 3;
    const lightIntensity = nightFactor > 0.4 ? 14 * nightFactor : 0;
    for (const pt of this.lampLights) {
      pt.intensity = lightIntensity;
    }
  }

  update(elapsed: number, nightFactor: number) {
    // Animate Parcel B Bonfire flicker & rising embers
    const flicker = 0.85 + Math.sin(elapsed * 11.3) * 0.14 + Math.sin(elapsed * 23.7) * 0.08;
    this.fireCore.scale.set(0.9 + flicker * 0.12, 0.8 + flicker * 0.25, 0.9 + flicker * 0.12);
    this.fireCore.rotation.y = elapsed * 1.8;
    this.bonfireLight.intensity = (14 + nightFactor * 22) * flicker;

    for (const e of this.embers) {
      const cycle = ((elapsed * e.speed + e.phase) % 2.8) / 2.8;
      const angle = elapsed * 2.2 + e.phase;
      e.mesh.position.set(
        e.baseX + Math.cos(angle) * e.radius * (0.4 + cycle),
        e.baseY + cycle * 4.8,
        e.baseZ + Math.sin(angle) * e.radius * (0.4 + cycle)
      );
      const sc = Math.max(0.01, (1 - cycle) * 1.15);
      e.mesh.scale.setScalar(sc);
    }
  }
}
