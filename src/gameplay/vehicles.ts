import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleMode } from '../types';

/**
 * What you can travel with: the electric scooter, the Baja SAE buggy, the jet pack and the web. The player's own
 * (PlayerController) and every other player's (multiplayer) are built here, so they are the same
 * models. Both face -z and sit on the ground at their origin.
 */

/**
 * Put a rider's body where a vehicle wants it: in the Baja's seat, on the scooter's deck or on the
 * ground. `size` is the character's own height multiplier (CharacterLook.scale).
 */
export function seatRider(body: THREE.Object3D, mode: VehicleMode, size = 1) {
  if (mode === 'baja') {
    // Seated inside the roll cage
    body.position.set(0, 0.2, 0.2);
    body.scale.setScalar(0.86 * size);
  } else if (mode === 'scooter') {
    // Standing on the deck
    body.position.set(0, 0.17, 0.0);
    body.scale.setScalar(size);
  } else {
    body.position.set(0, 0, 0);
    body.scale.setScalar(size);
  }
  body.rotation.y = 0;
}

export interface VehicleOptions {
  /**
   * For other players' vehicles: share one set of materials between all of them, merge the parts
   * that never move into a few meshes, and leave out the Baja's real headlights (a spot light per
   * buggy would be far too expensive). The player's own vehicle is built without this.
   */
  remote?: boolean;
}

export interface ScooterModel {
  group: THREE.Group;
  /** Front and rear wheel: spin about x. */
  wheels: THREE.Mesh[];
  /** Stem, bars, fork and front wheel: turn about y. */
  steer: THREE.Group;
}

export interface BajaModel {
  group: THREE.Group;
  /** Spin about x. */
  wheels: THREE.Mesh[];
  /** Empty for remote buggies. */
  headlights: THREE.SpotLight[];
}

interface ScooterMaterials {
  frameBlue: THREE.Material;
  grip: THREE.Material;
  tire: THREE.Material;
  hub: THREE.Material;
  glow: THREE.Material;
  lamp: THREE.Material;
  tail: THREE.Material;
}

function scooterMaterials(): ScooterMaterials {
  return {
    frameBlue: new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.4, metalness: 0.45 }),
    grip: new THREE.MeshStandardMaterial({ color: '#20242a', roughness: 0.92 }),
    tire: new THREE.MeshStandardMaterial({ color: '#191b1f', roughness: 0.9 }),
    hub: new THREE.MeshStandardMaterial({ color: '#d5dbe2', roughness: 0.35, metalness: 0.7 }),
    glow: new THREE.MeshBasicMaterial({ color: '#29a8ff' }),
    lamp: new THREE.MeshBasicMaterial({ color: '#fff6d8' }),
    tail: new THREE.MeshBasicMaterial({ color: '#ff4b3a' }),
  };
}
let sharedScooter: ScooterMaterials | null = null;

/** Electric scooter: Olin-blue stem and deck, grip tape, a headlight and a blue underglow. */
export function buildScooter(opts: VehicleOptions = {}): ScooterModel {
  const m = opts.remote ? (sharedScooter ??= scooterMaterials()) : scooterMaterials();
  const group = new THREE.Group();
  const wheels: THREE.Mesh[] = [];

  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = group, shadow = true) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = shadow;
    parent.add(mesh);
    return mesh;
  };
  const tubeBetween = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, parent: THREE.Object3D) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const mesh = part(new THREE.CylinderGeometry(r, r, dir.length(), 8), mat, parent);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  };

  part(new THREE.BoxGeometry(0.17, 0.045, 0.66), m.frameBlue).position.set(0, 0.135, 0.02);
  part(new THREE.BoxGeometry(0.15, 0.012, 0.52), m.grip, group, false).position.set(0, 0.164, 0.03);
  part(new THREE.BoxGeometry(0.13, 0.05, 0.42), m.grip, group, false).position.set(0, 0.095, 0.03);
  part(new THREE.BoxGeometry(0.14, 0.012, 0.5), m.glow, group, false).position.set(0, 0.066, 0.03);
  // Rear fender and tail light
  const fender = part(new THREE.BoxGeometry(0.075, 0.014, 0.24), m.frameBlue);
  fender.position.set(0, 0.245, 0.4);
  fender.rotation.x = 0.28;
  part(new THREE.BoxGeometry(0.05, 0.025, 0.012), m.tail, group, false).position.set(0, 0.215, 0.522);
  // Neck from the deck up to the steering head
  tubeBetween(new THREE.Vector3(0, 0.14, -0.3), new THREE.Vector3(0, 0.3, -0.455), 0.03, m.frameBlue, group);

  // Everything that turns with the bars: stem, handlebar, fork and the front wheel
  const steer = new THREE.Group();
  steer.position.set(0, 0, -0.47);
  group.add(steer);
  // The bar sits at the standing rider's waist (about 1.1 m above the deck)
  const BAR_Y = 1.27;
  tubeBetween(new THREE.Vector3(0, 0.24, -0.02), new THREE.Vector3(0, BAR_Y, 0.07), 0.022, m.frameBlue, steer);
  const bar = part(new THREE.CylinderGeometry(0.017, 0.017, 0.52, 8), m.hub, steer);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, BAR_Y, 0.07);
  for (const sx of [-0.21, 0.21]) {
    const g = part(new THREE.CylinderGeometry(0.023, 0.023, 0.11, 8), m.grip, steer, false);
    g.rotation.z = Math.PI / 2;
    g.position.set(sx, BAR_Y, 0.07);
    tubeBetween(new THREE.Vector3(sx * 0.19, 0.26, -0.02), new THREE.Vector3(sx * 0.19, 0.115, -0.05), 0.012, m.hub, steer);
  }
  part(new THREE.BoxGeometry(0.09, 0.05, 0.035), m.grip, steer, false).position.set(0, BAR_Y + 0.01, 0.05);
  part(new THREE.BoxGeometry(0.06, 0.04, 0.02), m.lamp, steer, false).position.set(0, 1.08, 0.035);

  const wheelGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.05, 14).rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.056, 8).rotateZ(Math.PI / 2);
  const front = part(wheelGeo, m.tire, steer);
  front.position.set(0, 0.115, -0.05);
  front.add(new THREE.Mesh(hubGeo, m.hub));
  const rear = part(wheelGeo, m.tire);
  rear.position.set(0, 0.115, 0.4);
  rear.add(new THREE.Mesh(hubGeo, m.hub));
  wheels.push(front, rear);

  if (opts.remote) {
    // Two bakes: what turns with the bars, and what does not. The wheels stay separate so they can spin.
    bakeStatic(steer, [front]);
    bakeStatic(group, [steer, rear]);
  }
  return { group, wheels, steer };
}

interface BajaMaterials {
  frame: THREE.Material;
  panel: THREE.Material;
  darkMetal: THREE.Material;
  tire: THREE.Material;
  rim: THREE.Material;
  lamp: THREE.Material;
}

function bajaMaterials(): BajaMaterials {
  return {
    frame: new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.35, metalness: 0.65 }),
    panel: new THREE.MeshStandardMaterial({ color: '#f4b41a', roughness: 0.42, metalness: 0.2 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: '#262b31', roughness: 0.55, metalness: 0.5 }),
    tire: new THREE.MeshStandardMaterial({ color: '#1b1e22', roughness: 0.92 }),
    rim: new THREE.MeshStandardMaterial({ color: '#c4cdd6', roughness: 0.35, metalness: 0.7 }),
    lamp: new THREE.MeshBasicMaterial({ color: '#fff8d6' }),
  };
}
let sharedBaja: BajaMaterials | null = null;

/** Olin Baja SAE off-road buggy: tubular roll cage, knobby tires, twin headlights. */
export function buildBaja(opts: VehicleOptions = {}): BajaModel {
  const m = opts.remote ? (sharedBaja ??= bajaMaterials()) : bajaMaterials();
  const group = new THREE.Group();
  const wheels: THREE.Mesh[] = [];
  const headlights: THREE.SpotLight[] = [];

  // Lower chassis tub & nose cone
  const tub = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.42, 2.35), m.darkMetal);
  tub.position.set(0, 0.62, 0.05);
  tub.castShadow = true;
  group.add(tub);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.38, 1.05), m.panel);
  nose.position.set(0, 0.72, -1.05);
  nose.rotation.x = 0.22;
  nose.castShadow = true;
  group.add(nose);

  // Side body panels
  for (const sx of [-0.6, 0.6]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 1.45), m.panel);
    side.position.set(sx, 0.75, 0.05);
    group.add(side);
  }

  // Rear engine bay + spoiler wing
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.52, 0.75), m.darkMetal);
  engine.position.set(0, 0.92, 0.95);
  group.add(engine);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 0.38), m.frame);
  wing.position.set(0, 1.72, 1.15);
  wing.rotation.x = -0.18;
  wing.castShadow = true;
  group.add(wing);

  // Tubular Olin-blue roll cage
  const addBar = (a: THREE.Vector3, b: THREE.Vector3, radius = 0.048) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 8), m.frame);
    bar.position.copy(a).add(b).multiplyScalar(0.5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    bar.castShadow = true;
    group.add(bar);
  };

  const flBot = new THREE.Vector3(-0.52, 0.85, -0.78);
  const frBot = new THREE.Vector3(0.52, 0.85, -0.78);
  const flTop = new THREE.Vector3(-0.46, 1.68, -0.22);
  const frTop = new THREE.Vector3(0.46, 1.68, -0.22);
  const rlTop = new THREE.Vector3(-0.46, 1.72, 0.68);
  const rrTop = new THREE.Vector3(0.46, 1.72, 0.68);
  const rlBot = new THREE.Vector3(-0.52, 0.85, 0.95);
  const rrBot = new THREE.Vector3(0.52, 0.85, 0.95);

  addBar(flBot, flTop);
  addBar(frBot, frTop);
  addBar(flTop, frTop);
  addBar(flTop, rlTop);
  addBar(frTop, rrTop);
  addBar(rlTop, rrTop);
  addBar(rlTop, rlBot);
  addBar(rrTop, rrBot);
  addBar(rlTop, new THREE.Vector3(0, 1.15, 1.18));
  addBar(rrTop, new THREE.Vector3(0, 1.15, 1.18));

  // Four chunky off-road wheels
  const wheelCoords: [number, number, number][] = [
    [-0.86, 0.42, -1.05],
    [0.86, 0.42, -1.05],
    [-0.9, 0.46, 0.95],
    [0.9, 0.46, 0.95],
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(wy, wy, 0.34, 14), m.tire);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, wy, wz);
    wheel.castShadow = true;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(wy * 0.55, wy * 0.55, 0.36, 10), m.rim);
    wheel.add(rim);
    group.add(wheel);
    wheels.push(wheel);

    // Suspension A-arm strut
    addBar(new THREE.Vector3(wx * 0.45, 0.58, wz), new THREE.Vector3(wx * 0.88, wy, wz), 0.036);
  }

  // Twin LED headlights (lit at night)
  for (const hx of [-0.36, 0.36]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 10), m.lamp);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(hx, 0.88, -1.48);
    group.add(lamp);
    if (opts.remote) continue;

    const spot = new THREE.SpotLight('#fff0c4', 0, 46, Math.PI * 0.28, 0.45, 1.3);
    spot.position.set(hx, 0.95, -1.45);
    const target = new THREE.Object3D();
    target.position.set(hx * 1.4, 0.2, -14);
    group.add(target);
    spot.target = target;
    group.add(spot);
    headlights.push(spot);
  }

  if (opts.remote) bakeStatic(group, wheels);
  return { group, wheels, headlights };
}

/**
 * Merge every mesh under `root` that is not in (or under) one of `moving` into one mesh per
 * material and shadow setting. A remote buggy goes from about 30 draw calls to 8.
 */
function bakeStatic(root: THREE.Object3D, moving: THREE.Object3D[]) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, { mat: THREE.Material; shadow: boolean; geos: THREE.BufferGeometry[] }>();
  const done: THREE.Mesh[] = [];
  const visit = (obj: THREE.Object3D) => {
    if (moving.includes(obj)) return;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material)) {
      const key = `${mesh.material.uuid}:${mesh.castShadow ? 1 : 0}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { mat: mesh.material, shadow: mesh.castShadow, geos: [] }));
      g.geos.push(mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld)));
      done.push(mesh);
    }
    for (const child of [...obj.children]) visit(child);
  };
  for (const child of [...root.children]) visit(child);
  for (const mesh of done) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  for (const g of groups.values()) {
    const merged = mergeGeometries(g.geos, false);
    for (const geo of g.geos) geo.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, g.mat);
    mesh.castShadow = g.shadow;
    root.add(mesh);
  }
}

// ---- jet pack ----

export interface JetpackModel {
  group: THREE.Group;
  /** Lick the flames: 0 (pilot light) to 1 (full thrust). `t` in seconds. */
  burn(thrust: number, t: number): void;
}

let jetMaterials: { shell: THREE.Material; blue: THREE.Material; dark: THREE.Material; hot: THREE.Material; core: THREE.Material } | null = null;

/** Two silver bottles with blue bands, worn over whatever is on your back. Nothing Olin owns; it is made up for the game. */
export function buildJetpack(): JetpackModel {
  const m = (jetMaterials ??= {
    shell: new THREE.MeshStandardMaterial({ color: '#d5d9dd', roughness: 0.32, metalness: 0.65 }),
    blue: new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.5, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.6, metalness: 0.4 }),
    hot: new THREE.MeshBasicMaterial({ color: '#ff9a2e', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
    core: new THREE.MeshBasicMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  });
  const group = new THREE.Group();
  const flames: THREE.Mesh[] = [];
  const part = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mat !== m.hot && mat !== m.core;
    group.add(mesh);
    return mesh;
  };
  part(new THREE.BoxGeometry(0.2, 0.4, 0.12), m.dark, 0, 1.22, 0.34);
  for (const s of [-1, 1]) {
    const x = s * 0.17;
    part(new THREE.CylinderGeometry(0.095, 0.095, 0.5, 14), m.shell, x, 1.24, 0.38);
    part(new THREE.SphereGeometry(0.095, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.shell, x, 1.49, 0.38);
    part(new THREE.CylinderGeometry(0.099, 0.099, 0.07, 14), m.blue, x, 1.36, 0.38);
    part(new THREE.CylinderGeometry(0.055, 0.09, 0.13, 14), m.dark, x, 0.93, 0.38);
    // Flames hang from the nozzle: the cone's base is at the top, so scaling y stretches it down
    for (const [mat, r, h] of [[m.hot, 0.085, 0.9], [m.core, 0.045, 0.5]] as const) {
      const g = new THREE.ConeGeometry(r, h, 10, 1, true);
      g.rotateX(Math.PI);
      g.translate(0, -h / 2, 0);
      flames.push(part(g, mat, x, 0.87, 0.38));
    }
    // Throttle arm
    const arm = part(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 6), m.dark, s * 0.3, 1.02, 0.12);
    arm.rotation.x = Math.PI / 2 - 0.12;
  }
  return {
    group,
    burn(thrust, t) {
      flames.forEach((f, i) => {
        const k = 0.12 + thrust * (0.85 + Math.sin(t * 47 + i * 1.9) * 0.18);
        f.scale.set(0.7 + thrust * 0.4, k, 0.7 + thrust * 0.4);
      });
    },
  };
}

// ---- web ----

let webMaterial: THREE.Material | null = null;

/** The strand between a hand and whatever it is stuck to. Lives in world space, beside the player. */
export class WebLine {
  readonly mesh: THREE.Mesh;
  private readonly dir = new THREE.Vector3();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor() {
    webMaterial ??= new THREE.MeshBasicMaterial({ color: '#f4f8fb' });
    const g = new THREE.CylinderGeometry(0.022, 0.022, 1, 5, 1, true);
    g.translate(0, 0.5, 0);
    this.mesh = new THREE.Mesh(g, webMaterial);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** `reach` 0-1 is how much of the way it has shot out. */
  stretch(from: THREE.Vector3, to: THREE.Vector3, reach = 1) {
    this.dir.subVectors(to, from);
    const L = this.dir.length() || 1;
    this.mesh.position.copy(from);
    this.mesh.quaternion.setFromUnitVectors(WebLine.UP, this.dir.divideScalar(L));
    this.mesh.scale.set(1, L * reach, 1);
    this.mesh.visible = true;
  }

  hide() {
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
