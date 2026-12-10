import * as THREE from 'three';
import type { SeasonPreset, Vec2 } from '../types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CampusGeo, distToSegmentSq, markSolid, mulberry32, pointInPolygon } from './geo';
import { terrainMeshHeight } from './terrain';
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

function buildTerrainRibbon(
  points: Vec2[],
  width: number,
  geo: CampusGeo,
  yOffset: number,
  tileRepeatLen: number
): THREE.BufferGeometry | null {
  if (points.length < 2) return null;

  // Subdivide long segments every ~4.5m so ribbons hug terrain hills cleanly without sinking!
  const dense: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [x0, z0] = points[i - 1];
    const [x1, z1] = points[i];
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(dist / 4.5));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
    }
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfW = width * 0.5;
  let accumLen = 0;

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

    // Perpendicular right vector in XZ
    const rx = -tz;
    const rz = tx;

    const lx = x - rx * halfW;
    const lz = z - rz * halfW;
    const rxx = x + rx * halfW;
    const rzz = z + rz * halfW;

    const ly = geo.getElevation(lx, lz) + yOffset;
    const ry = geo.getElevation(rxx, rzz) + yOffset;

    positions.push(lx, ly, lz, rxx, ry, rzz);
    const v = accumLen / tileRepeatLen;
    uvs.push(0, v, 1, v);

    if (i > 0) {
      const base = (i - 1) * 2;
      // Upward (+Y) front-facing winding in right-handed XZ
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Builds a terrain-conforming triangulated polygon patch (for parking lots, fields, courts). */
function buildTerrainPolygon(poly: Vec2[], geo: CampusGeo, yOffset: number): THREE.BufferGeometry | null {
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

  // Subdivide large triangles so the surface drapes over the terrain instead of
  // spanning hills as one flat plane (big fields and lots were floating or sinking).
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
  // Keep normals pointing up regardless of source winding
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
  return geom;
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
  private grassAreaMats: { mat: THREE.MeshStandardMaterial; autumn: string; spring: string; winter: string }[] = [];

  constructor(geo: CampusGeo) {
    this.geo = geo;
    this.lampBulbs = new THREE.MeshStandardMaterial({
      color: '#fff4d6',
      emissive: new THREE.Color('#ffbe5c'),
      emissiveIntensity: 0.4,
      roughness: 0.25,
    });

    this.buildRoadsAndPaths();
    this.buildStairs();
    this.buildAreasAndSports();
    this.buildOvalCenterpiece();
    this.buildOlinWaySign();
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

  private buildRoadsAndPaths() {
    const roadTexMain = createAsphaltTexture(true);
    const roadTexService = createAsphaltTexture(false);
    const walkTex = createWalkwayTexture();

    const roadMatMain = new THREE.MeshStandardMaterial({
      map: roadTexMain,
      roughness: 0.9,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const roadMatService = new THREE.MeshStandardMaterial({
      map: roadTexService,
      roughness: 0.92,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const walkMat = new THREE.MeshStandardMaterial({
      map: walkTex,
      roughness: 0.85,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const trailMat = new THREE.MeshStandardMaterial({
      color: '#9b8364',
      roughness: 0.96,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    for (const r of this.geo.data.roads) {
      const isMain = r.kind === 'primary' || r.name === 'Olin Way' || r.name === 'Map Hill Drive';
      const g = buildTerrainRibbon(r.points, r.width, this.geo, 0.14, 10.0);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, isMain ? roadMatMain : roadMatService);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    for (const p of this.geo.data.paths) {
      if (this.stairWayIds.has(p.id)) continue; // drawn as real steps by buildStairs()
      const isDirt = p.kind === 'track' || p.kind === 'path';
      const g = buildTerrainRibbon(p.points, p.width, this.geo, isDirt ? 0.12 : 0.18, 4.5);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, isDirt ? trailMat : walkMat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** OSM steps ways that climb enough to be built as real stair flights. */
  private get stairWayIds(): Set<string> {
    if (!this._stairWayIds) {
      this._stairWayIds = new Set(
        this.geo.data.paths
          .filter((p) => p.kind === 'steps' && this.stairEnds(p.points).rise >= MIN_STAIR_RISE)
          .map((p) => p.id)
      );
    }
    return this._stairWayIds;
  }
  private _stairWayIds?: Set<string>;

  private stairEnds(points: Vec2[]) {
    let bot = points[0];
    let top = points[points.length - 1];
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
      const { bot, top, rise } = this.stairEnds(p.points);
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
      const n = Math.max(3, Math.round(rise / 0.17));
      const depth = run / n;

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
      const stepTops: number[] = [];
      for (let i = 0; i < n; i++) {
        const s0 = i * depth;
        const s1 = (i + 1) * depth;
        const g = groundRange(s0, s1, width + 0.8);
        // Each tread is level; keep it above the coarse grass mesh and never below the one before
        const y = Math.max(yBot + (rise * (i + 1)) / n, g.hi + 0.03, prevY);
        prevY = y;
        stepTops.push(y);
        const base = g.lo - 0.6;
        treads.push(box(width, y - base, depth + 0.02, (s0 + s1) / 2, 0, (y + base) / 2));
        // Low granite cheek walls on both sides
        for (const side of [-1, 1]) {
          walls.push(box(0.32, y + 0.38 - base, depth + 0.02, (s0 + s1) / 2, side * (width / 2 + 0.16), (y + 0.38 + base) / 2));
        }
      }

      // Handrails: both sides plus a center rail, as on the O stairs
      const railH = 0.92;
      for (const sAcross of [-width / 2 + 0.12, 0, width / 2 - 0.12]) {
        const postS = [depth * 0.5, run / 2, run - depth * 0.5];
        const postY = postS.map((s) => stepTops[Math.min(n - 1, Math.floor(s / depth))]);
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
    const parkingMat = new THREE.MeshStandardMaterial({
      color: '#434850',
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const tennisMat = new THREE.MeshStandardMaterial({
      color: '#2e6b58',
      roughness: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const baseballMat = new THREE.MeshStandardMaterial({
      color: '#5a9244',
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const pitchMat = new THREE.MeshStandardMaterial({
      color: '#63a049',
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const poolMat = new THREE.MeshStandardMaterial({
      color: '#329ed8',
      roughness: 0.18,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const flowerBedMat = new THREE.MeshStandardMaterial({
      color: '#4e6f3b',
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    this.grassAreaMats.push(
      { mat: baseballMat, autumn: '#7aa858', spring: '#72b15a', winter: '#ced9e4' },
      { mat: pitchMat, autumn: '#80ad5b', spring: '#77b45b', winter: '#d5e0eb' },
      { mat: flowerBedMat, autumn: '#4e6f3b', spring: '#49823c', winter: '#c7d3df' }
    );

    const rng = mulberry32(404);
    const carPositions: { x: number; z: number; rot: number; color: string }[] = [];
    const carPalette = ['#d84a3b', '#2864a8', '#e6e8ec', '#4a525d', '#3e7c59', '#c99338', '#8a95a5'];
    const flowerPositions: { x: number; y: number; z: number; color: string }[] = [];
    const flowerPalette = ['#f4c430', '#c06be8', '#ff7ea5', '#ffffff', '#64b5f6', '#ffa336'];

    for (const a of this.geo.data.areas) {
      if (a.kind === 'wetland' || a.kind === 'park') continue;

      let mat = pitchMat;
      let yOff = 0.08;
      if (a.kind === 'parking') {
        mat = parkingMat;
        yOff = 0.1;
      } else if (a.kind === 'tennis') {
        mat = tennisMat;
        yOff = 0.16;
      } else if (a.kind === 'baseball') {
        mat = baseballMat;
        yOff = 0.08;
      } else if (a.kind === 'pool') {
        mat = poolMat;
        yOff = 0.16;
      } else if (a.kind === 'wildflower') {
        mat = flowerBedMat;
        yOff = 0.1;
      } else if (a.kind === 'basketball') {
        this.buildBasketballCourt(a.polygon);
        continue;
      }

      const geom = buildTerrainPolygon(a.polygon, this.geo, yOff);
      if (geom) {
        const mesh = new THREE.Mesh(geom, mat);
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }

      // Add stylized parked cars in Lot A, Lot B, Lot C, Trim Lot
      if (a.kind === 'parking' && a.area > 350) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [x, z] of a.polygon) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
        const count = Math.min(10, Math.floor(a.area / 320));
        for (let k = 0; k < count; k++) {
          for (let tries = 0; tries < 10; tries++) {
            const px = minX + 4 + rng() * Math.max(1, maxX - minX - 8);
            const pz = minZ + 4 + rng() * Math.max(1, maxZ - minZ - 8);
            if (
              pointInPolygon(px, pz, a.polygon) &&
              carPositions.every((c) => Math.hypot(c.x - px, c.z - pz) > 5.8)
            ) {
              carPositions.push({
                x: px,
                z: pz,
                rot: (Math.floor(rng() * 4) * Math.PI) / 2 + (rng() - 0.5) * 0.12,
                color: carPalette[Math.floor(rng() * carPalette.length)],
              });
              break;
            }
          }
        }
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

      // Baseball infield dirt diamond on Govoni Field
      if (a.kind === 'baseball' && a.name === 'Govoni Field') {
        const [cx, cz] = a.center;
        const y = this.geo.getElevation(cx, cz) + 0.14;
        const infield = new THREE.Mesh(
          new THREE.CircleGeometry(22, 4),
          new THREE.MeshStandardMaterial({ color: '#c49664', roughness: 0.95 })
        );
        infield.rotation.x = -Math.PI / 2;
        infield.position.set(cx - 10, y, cz + 10);
        infield.receiveShadow = true;
        this.group.add(infield);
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

    // Build stylized parked cars
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#22262b', roughness: 0.85 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#4c677d', roughness: 0.2, metalness: 0.3 });
    for (const c of carPositions) {
      const car = new THREE.Group();
      const y = this.geo.getElevation(c.x, c.z) + 0.12;
      car.position.set(c.x, y, c.z);
      car.rotation.y = c.rot;

      const bodyMat = new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.38, metalness: 0.25 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 4.1), bodyMat);
      body.position.y = 0.62;
      body.castShadow = true;
      car.add(body);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.56, 2.05), glassMat);
      cabin.position.set(0, 1.18, -0.15);
      car.add(cabin);

      for (const wx of [-0.92, 0.92]) {
        for (const wz of [-1.25, 1.25]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10), wheelMat);
          w.rotation.z = Math.PI / 2;
          w.position.set(wx, 0.32, wz);
          car.add(w);
        }
      }
      this.group.add(car);
    }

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
    const [ox, oz] = this.geo.data.ovalCenter;
    const ring = this.geo.data.ovalRing;

    // Rough-cut pale granite seat-wall blocks line the lawn edge just inside the paver ring,
    // with taller end blocks (several hold small uplights) — as in photos of the O.
    const graniteMat = new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.granite, roughness: 0.95 });
    const uplightMat = new THREE.MeshStandardMaterial({ color: '#fff4d6', emissive: new THREE.Color('#ffcf7a'), emissiveIntensity: 0.2 });
    this.uplightMat = uplightMat;
    for (let i = 0; i < ring.length - 1; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      // Leave openings where paths cross onto the lawn
      if (i % 3 === 2) continue;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const dx = ox - mx;
      const dz = oz - mz;
      const len = Math.hypot(dx, dz) || 1;
      const sx = mx + (dx / len) * 2.0;
      const sz = mz + (dz / len) * 2.0;
      const sy = this.geo.getElevation(sx, sz);
      const wall = new THREE.Group();
      wall.position.set(sx, sy, sz);
      wall.rotation.y = Math.atan2(bx - ax, bz - az) + Math.PI / 2;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(segLen * 0.8, 0.45, 0.55), graniteMat);
      seat.position.y = 0.22;
      seat.castShadow = true;
      seat.receiveShadow = true;
      wall.add(seat);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.7, 0.75), graniteMat);
      cap.position.set(segLen * 0.4 + 0.3, 0.35, 0);
      cap.castShadow = true;
      wall.add(cap);
      markSolid(seat, cap);
      const light = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.12), uplightMat);
      light.position.set(segLen * 0.4 + 0.3, 0.45, 0.38);
      wall.add(light);
      this.group.add(wall);
    }

    // Red-leaf Japanese maples spaced around the lawn edge, plus a couple of taller shade trees
    const jmGeo = new THREE.IcosahedronGeometry(1.9, 1);
    jmGeo.scale(1.25, 0.8, 1.25);
    jmGeo.translate(0, 3.0, 0);
    const jmTrunkGeo = new THREE.CylinderGeometry(0.1, 0.16, 2.4, 6);
    jmTrunkGeo.translate(0, 1.2, 0);
    const spots: Vec2[] = [];
    for (let i = 1; i < ring.length - 1; i += 2) {
      const [rx, rz] = ring[i];
      const dx = ox - rx;
      const dz = oz - rz;
      const len = Math.hypot(dx, dz) || 1;
      const tx = rx + (dx / len) * 6.5;
      const tz = rz + (dz / len) * 6.5;
      // Keep tradition set pieces & paths clear
      const blocked =
        this.geo.data.traditions.some((t) => Math.hypot(t.position[0] - tx, t.position[1] - tz) < 7) ||
        this.geo.data.paths.some((p) =>
          p.points.some((pt, k) => k < p.points.length - 1 && distToSegmentSq(tx, tz, pt[0], pt[1], p.points[k + 1][0], p.points[k + 1][1]) < 4)
        );
      if (!blocked) spots.push([tx, tz]);
    }
    this.jMapleInst = new THREE.InstancedMesh(jmGeo, new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), spots.length);
    const jmTrunks = new THREE.InstancedMesh(jmTrunkGeo, new THREE.MeshStandardMaterial({ color: '#4a3a30', roughness: 0.9 }), spots.length);
    const dummy = new THREE.Object3D();
    spots.forEach(([tx, tz], i) => {
      dummy.position.set(tx, this.geo.getElevation(tx, tz), tz);
      dummy.rotation.set(0, i * 1.7, 0);
      dummy.scale.setScalar(0.7 + ((i * 37) % 10) / 40);
      dummy.updateMatrix();
      this.jMapleInst.setMatrixAt(i, dummy.matrix);
      jmTrunks.setMatrixAt(i, dummy.matrix);
    });
    this.jMapleInst.castShadow = true;
    jmTrunks.castShadow = true;
    markSolid(jmTrunks);
    this.group.add(this.jMapleInst, jmTrunks);
  }

  private buildOlinWaySign() {
    // Granite entrance sign at 1000 Olin Way hill entrance
    const sx = -58;
    const sz = 432;
    const sy = this.geo.getElevation(sx, sz);

    const sign = new THREE.Group();
    sign.position.set(sx, sy, sz);
    sign.rotation.y = -0.35;

    const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c968b', roughness: 0.92 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.3, 0.9), stoneMat);
    base.position.y = 1.15;
    base.castShadow = true;
    markSolid(base);
    sign.add(base);

    const plaqueCanvas = document.createElement('canvas');
    plaqueCanvas.width = 512;
    plaqueCanvas.height = 160;
    const ctx = plaqueCanvas.getContext('2d')!;
    ctx.fillStyle = '#0c2340';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#009bdf';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 40px "Barlow", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OLIN COLLEGE', 256, 72);
    ctx.fillStyle = '#9ac8f5';
    ctx.font = '600 22px "Barlow", sans-serif';
    ctx.fillText('OF ENGINEERING • 1000 OLIN WAY', 256, 118);

    const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
    plaqueTex.colorSpace = THREE.SRGBColorSpace;
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 1.85),
      new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.4 })
    );
    plaque.position.set(0, 1.25, 0.47);
    sign.add(plaque);

    this.group.add(sign);
  }

  private buildLampposts() {
    const poleMat = new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.silver, roughness: 0.35, metalness: 0.7 });
    // Lampposts ring The Oval just outside the real footway, then line the main walks
    const [ox, oz] = this.geo.data.ovalCenter;
    const ring = this.geo.data.ovalRing;
    const lampCoords: Vec2[] = [];
    for (let i = 0; i < ring.length; i += 4) {
      const [rx, rz] = ring[i];
      const dx = rx - ox;
      const dz = rz - oz;
      const len = Math.hypot(dx, dz) || 1;
      lampCoords.push([rx + (dx / len) * 2.4, rz + (dz / len) * 2.4]);
    }
    lampCoords.push(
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
      if (idx < 7) {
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
      [172.0, -18.0],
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

    // Great Lawn Volleyball Net
    const lawn = this.geo.data.landmarks.find((l) => l.id === 'great_lawn')?.position ?? [88, 195];
    const vx = lawn[0] + 4;
    const vz = lawn[1] + 22;
    const vy = this.geo.getElevation(vx, vz);
    const vball = new THREE.Group();
    vball.position.set(vx, vy, vz);
    vball.rotation.y = 0.35;
    for (const px of [-4.6, 4.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.5, 8), metalMat);
      post.position.set(px, 1.25, 0);
      markSolid(post);
      vball.add(post);
    }
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(9.2, 0.95, 12, 3),
      new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide, wireframe: true })
    );
    net.position.y = 1.95;
    vball.add(net);
    this.group.add(vball);

    // Low dry-laid fieldstone walls running across the Great Lawn
    {
      const stoneGeo = new THREE.DodecahedronGeometry(0.32, 0);
      const stones: THREE.Matrix4[] = [];
      const rngS = mulberry32(4242);
      const walls: [Vec2, Vec2][] = [
        [[lawn[0] - 34, lawn[1] - 14], [lawn[0] + 2, lawn[1] - 30]],
        [[lawn[0] - 6, lawn[1] + 16], [lawn[0] + 34, lawn[1] - 2]],
      ];
      for (const [[x0, z0], [x1, z1]] of walls) {
        this.geo.addSegmentCollider([x0, z0], [x1, z1], 1.0, 0.75, 'Stone wall');
        const len = Math.hypot(x1 - x0, z1 - z0);
        const n = Math.floor(len / 0.5);
        for (let i = 0; i <= n; i++) {
          for (let layer = 0; layer < 2; layer++) {
            const t = i / n;
            const x = x0 + (x1 - x0) * t + (rngS() - 0.5) * 0.2;
            const z = z0 + (z1 - z0) * t + (rngS() - 0.5) * 0.2;
            const y = this.geo.getElevation(x, z) + 0.15 + layer * 0.3;
            stones.push(
              new THREE.Matrix4().compose(
                new THREE.Vector3(x, y, z),
                new THREE.Quaternion().setFromEuler(new THREE.Euler(rngS() * 3, rngS() * 3, rngS() * 3)),
                new THREE.Vector3(1.1 + rngS() * 0.6, 0.6 + rngS() * 0.3, 0.9 + rngS() * 0.4)
              )
            );
          }
        }
      }
      const stoneInst = new THREE.InstancedMesh(stoneGeo, new THREE.MeshStandardMaterial({ color: '#9a958a', roughness: 0.95, flatShading: true }), stones.length);
      stones.forEach((m, i) => stoneInst.setMatrixAt(i, m));
      stoneInst.castShadow = true;
      this.group.add(stoneInst);
    }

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

    const isClearForTree = (x: number, z: number): boolean => {
      // Keep The Oval and Great Lawn wide open
      if (pointInPolygon(x, z, ovalRing)) return false;
      if (pointInPolygon(x, z, greatLawn)) return false;
      // Keep Parcel B bonfire clearing open
      if (Math.hypot(x - 225, z - 145) < 12.5) return false;
      // Keep buildings clear
      if (this.geo.isInsideAnyBuilding(x, z, 5.5)) return false;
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
    const maxAttempts = 2200;
    for (let i = 0; i < maxAttempts && allPlaced.length < 620; i++) {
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

      allPlaced.push([x, z]);
      const y = this.geo.getElevation(x, z);
      const s = 0.8 + rng() * 0.7;
      const rot = rng() * Math.PI * 2;
      const species = rng();
      if (species < 0.38) {
        maples.push({ x, y, z, s, rot });
        this.mapleSeeds.push(rng());
      } else if (species < 0.68) {
        oaks.push({ x, y, z, s, rot });
        this.oakSeeds.push(rng());
      } else {
        pines.push({ x, y, z, s, rot });
        this.pineSeeds.push(rng());
      }
    }

    const totalTrees = maples.length + oaks.length + pines.length;
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 4.2, 6);
    trunkGeo.translate(0, 2.1, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4433', roughness: 0.95 });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, totalTrees);
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;
    markSolid(trunkInst);

    const dummy = new THREE.Object3D();
    let tIdx = 0;

    // 1. Sugar Maples (rounded multi-faceted crown)
    const mapleGeo = new THREE.IcosahedronGeometry(3.2, 1);
    mapleGeo.scale(1.0, 1.12, 1.0);
    mapleGeo.translate(0, 6.2, 0);
    const mapleMat = new THREE.MeshStandardMaterial({ roughness: 0.86, flatShading: true });
    this.mapleCrownInst = new THREE.InstancedMesh(mapleGeo, mapleMat, maples.length);
    this.mapleCrownInst.castShadow = true;
    this.mapleCrownInst.receiveShadow = true;

    maples.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      this.mapleCrownInst.setMatrixAt(i, dummy.matrix);
      trunkInst.setMatrixAt(tIdx++, dummy.matrix);
    });

    // 2. Red Oaks (broader canopy)
    const oakGeo = new THREE.DodecahedronGeometry(3.5, 1);
    oakGeo.scale(1.18, 0.92, 1.12);
    oakGeo.translate(0, 6.0, 0);
    const oakMat = new THREE.MeshStandardMaterial({ roughness: 0.88, flatShading: true });
    this.oakCrownInst = new THREE.InstancedMesh(oakGeo, oakMat, oaks.length);
    this.oakCrownInst.castShadow = true;
    this.oakCrownInst.receiveShadow = true;

    oaks.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      this.oakCrownInst.setMatrixAt(i, dummy.matrix);
      trunkInst.setMatrixAt(tIdx++, dummy.matrix);
    });

    // 3. Eastern White Pines (tall New England evergreen cones)
    const pineGeo = new THREE.ConeGeometry(2.7, 9.2, 7);
    pineGeo.translate(0, 7.2, 0);
    const pineMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    this.pineCrownInst = new THREE.InstancedMesh(pineGeo, pineMat, pines.length);
    this.pineCrownInst.castShadow = true;
    this.pineCrownInst.receiveShadow = true;

    pines.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      this.pineCrownInst.setMatrixAt(i, dummy.matrix);
      trunkInst.setMatrixAt(tIdx++, dummy.matrix);
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    this.mapleCrownInst.instanceMatrix.needsUpdate = true;
    this.oakCrownInst.instanceMatrix.needsUpdate = true;
    this.pineCrownInst.instanceMatrix.needsUpdate = true;

    this.group.add(trunkInst, this.mapleCrownInst, this.oakCrownInst, this.pineCrownInst);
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
