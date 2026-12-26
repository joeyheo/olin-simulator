import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Low-poly people in the style of an early-2000s console game: a few hundred triangles each,
 * flat vertex colours, one tiny shared face texture, and joints at the shoulders, elbows, hips
 * and knees. The player, the Oliners walking campus, quest givers and the Shop guide all come
 * from here, so everyone on campus looks like they belong to the same game.
 *
 * Conventions (same as the rest of the game): +y up, a character faces -z, its right side is +x.
 * A positive rotation.x swings a hanging limb forward; knees therefore bend with a negative one.
 */

export type HairStyle = 'short' | 'long' | 'bun' | 'pony' | 'curly' | 'buzz' | 'beanie' | 'scarf';
export type TopStyle = 'hoodie' | 'tee' | 'jacket';
export type BottomStyle = 'pants' | 'shorts';

export interface CharacterLook {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  top: string;
  topStyle: TopStyle;
  bottom: string;
  bottomStyle: BottomStyle;
  shoes: string;
  /** Backpack colour, or null for none. */
  pack: string | null;
  /** Water bottle in the pack's side pocket. */
  bottle: string | null;
  /** Which face in the shared face texture (0 neutral, 1 smile, 2 glasses, 3 big grin). */
  face: number;
  /** A small white Olin "O" on the chest. */
  emblem?: boolean;
  /** Overall height multiplier (people are not all 1.75 m). */
  scale?: number;
}

export interface CharacterRig {
  /** Stands on the ground at its origin. */
  root: THREE.Group;
  /** Pivot at hip height: bob, lean and twist go here. */
  hips: THREE.Group;
  torso: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  /** Elbows. Absent on simple rigs (limbs in one piece), which draw in half the calls. */
  foreL?: THREE.Group;
  foreR?: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  /** Knees. Absent on simple rigs. */
  shinL?: THREE.Group;
  shinR?: THREE.Group;
  /** Hand position in the right forearm's space, for things the character carries or throws. */
  handR: THREE.Vector3;
  look: CharacterLook;
}

// ---- body measurements (metres, feet at y = 0) ----
const HIP_Y = 0.92;
const KNEE_DROP = 0.42;
const SHIN_LEN = 0.41;
const SHOULDER_Y = 1.4;
const SHOULDER_X = 0.235;
const UPPER_ARM = 0.28;
const FOREARM = 0.25;
const HEAD_Y = 1.615;
const HEAD_R: [number, number, number] = [0.1, 0.125, 0.108];

// ---- the one shared material: vertex colours times a 4-face texture ----
const FACE_TILES = 4;
/** A texel in the plain white half of the atlas: everything that is not a face samples it. */
const WHITE_UV: [number, number] = [0.5, 0.2];

let sharedMaterial: THREE.MeshLambertMaterial | null = null;
let faceAtlas: THREE.CanvasTexture | null = null;

/** The face atlas: four 64 px faces on white, drawn dark so the skin colour shows through. */
function buildFaceAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64 * FACE_TILES;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  const ink = '#2a1a14';
  for (let i = 0; i < FACE_TILES; i++) {
    const ox = i * 64;
    g.fillStyle = ink;
    // Brows
    g.fillRect(ox + 17, 25, 10, 3);
    g.fillRect(ox + 37, 25, 10, 3);
    // Eyes (a grin squints them shut)
    if (i === 3) {
      g.fillRect(ox + 18, 33, 9, 2);
      g.fillRect(ox + 37, 33, 9, 2);
    } else {
      g.fillRect(ox + 19, 30, 6, 7);
      g.fillRect(ox + 39, 30, 6, 7);
      g.fillStyle = '#ffffff';
      g.fillRect(ox + 20, 31, 2, 2);
      g.fillRect(ox + 40, 31, 2, 2);
      g.fillStyle = ink;
    }
    // Nose: a soft shadow
    g.globalAlpha = 0.28;
    g.fillRect(ox + 30, 36, 4, 7);
    g.globalAlpha = 1;
    // Mouth
    if (i === 0) {
      g.fillRect(ox + 26, 48, 12, 2);
    } else {
      g.fillRect(ox + 24, 47, 2, 2);
      g.fillRect(ox + 38, 47, 2, 2);
      g.fillRect(ox + 26, 49, 12, i === 3 ? 5 : 2);
      if (i === 3) {
        g.fillStyle = '#ffffff';
        g.fillRect(ox + 28, 50, 8, 2);
        g.fillStyle = ink;
      }
    }
    // Glasses
    if (i === 2) {
      g.lineWidth = 2;
      g.strokeStyle = ink;
      g.strokeRect(ox + 15.5, 27.5, 13, 12);
      g.strokeRect(ox + 35.5, 27.5, 13, 12);
      g.fillRect(ox + 28, 32, 8, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.userData.keepSize = true; // already tiny: the retro look only switches it to nearest-neighbour
  return tex;
}

/** The material every character part uses. One material, so the whole crowd batches by state. */
export function characterMaterial(): THREE.MeshLambertMaterial {
  if (!sharedMaterial) {
    faceAtlas = buildFaceAtlas();
    sharedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, map: faceAtlas });
    // PS2 look: a faint weave on clothes
    sharedMaterial.userData.grain = { tile: 0.7, amp: 0.1 };
  }
  return sharedMaterial;
}

// ---- tiny geometry kit ----
const tmp = new THREE.Color();

/** Colour a whole piece (optionally shading from `hex` at the top to `hexLow` at the bottom) and park its UVs on white. */
function paint(g: THREE.BufferGeometry, hex: string, hexLow?: string): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const pos = geo.attributes.position;
  const n = pos.count;
  const col = new Float32Array(n * 3);
  const top = new THREE.Color(hex);
  const low = new THREE.Color(hexLow ?? hex);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(1e-6, maxY - minY);
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    tmp.copy(low).lerp(top, (pos.getY(i) - minY) / span);
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
    uv[i * 2] = WHITE_UV[0];
    uv[i * 2 + 1] = WHITE_UV[1];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** An n-sided tapered tube along y, its TOP at the origin (so it hangs from a joint). */
const limb = (rTop: number, rBot: number, len: number, sides = 6) => new THREE.CylinderGeometry(rTop, rBot, len, sides, 1).translate(0, -len / 2, 0);

/** A squashed ball. */
const ball = (rx: number, ry: number, rz: number, x: number, y: number, z: number, w = 8, h = 6) =>
  new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz).translate(x, y, z);

const darken = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

/** The head: a low-poly ball with a narrower jaw. Its front half carries the face texture. */
function headGeometry(skin: string, face: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 10, 8);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const jaw = y < 0 ? 1 - 0.2 * -y : 1;
    pos.setXYZ(i, pos.getX(i) * HEAD_R[0] * jaw, y * HEAD_R[1], pos.getZ(i) * HEAD_R[2] * (y < 0 ? 1 - 0.08 * -y : 1));
  }
  // Smooth normals while the vertices are still shared; paint() then splits them per triangle
  g.computeVertexNormals();
  const painted = paint(g, skin);
  const uv = painted.attributes.uv;
  const p = painted.attributes.position;
  const tile = Math.max(0, Math.min(FACE_TILES - 1, Math.floor(face)));
  for (let t = 0; t < p.count; t += 3) {
    // Only triangles on the front of the head (toward -z) take the face; no vertex is shared, so nothing smears
    const cz = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
    if (cz >= -0.005) continue;
    for (let k = 0; k < 3; k++) {
      const u = (p.getX(t + k) / (HEAD_R[0] * 2) + 0.5) * 0.92 + 0.04;
      const v = p.getY(t + k) / (HEAD_R[1] * 2) + 0.5;
      // Mirrored in x: seen from the front, the character's right is on the viewer's left
      uv.setXY(t + k, (tile + 1 - u) / FACE_TILES, 0.5 + v * 0.5);
    }
  }
  return painted.translate(0, HEAD_Y, 0);
}

function hairGeometry(look: CharacterLook): THREE.BufferGeometry[] {
  const c = look.hair;
  const lo = darken(c, 0.72);
  const out: THREE.BufferGeometry[] = [];
  // The cap: top and back of the head, pushed a little back so the face stays clear
  const cap = (grow: number, drop: number, back = 0.014) =>
    paint(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * drop).scale(HEAD_R[0] * grow, HEAD_R[1] * grow, HEAD_R[2] * grow).translate(0, HEAD_Y + 0.006, back), c, lo);
  // The back of the head down to the nape (phi 0..PI is the +z half)
  const nape = (grow: number, from: number, len: number) =>
    paint(new THREE.SphereGeometry(1, 6, 4, 0.12, Math.PI - 0.24, Math.PI * from, Math.PI * len).scale(HEAD_R[0] * grow, HEAD_R[1] * grow, HEAD_R[2] * grow).translate(0, HEAD_Y + 0.006, 0.012), c, lo);

  switch (look.hairStyle) {
    case 'buzz':
      out.push(cap(1.035, 0.46, 0.006), nape(1.035, 0.44, 0.24));
      break;
    case 'short':
      out.push(cap(1.1, 0.5), nape(1.1, 0.46, 0.3));
      // A fringe swept across the forehead
      out.push(paint(new THREE.BoxGeometry(0.16, 0.034, 0.045).rotateZ(-0.07).translate(0.01, HEAD_Y + 0.086, -0.074), c));
      break;
    case 'long':
      out.push(cap(1.12, 0.52), nape(1.14, 0.46, 0.42));
      out.push(paint(box(0.2, 0.3, 0.075, 0, HEAD_Y - 0.14, 0.085), c, lo));
      out.push(paint(box(0.035, 0.2, 0.09, -0.098, HEAD_Y - 0.07, 0.02), c, lo), paint(box(0.035, 0.2, 0.09, 0.098, HEAD_Y - 0.07, 0.02), c, lo));
      break;
    case 'bun':
      out.push(cap(1.09, 0.5), nape(1.09, 0.46, 0.3));
      out.push(paint(ball(0.052, 0.05, 0.052, 0, HEAD_Y + 0.115, 0.07, 6, 5), c, lo));
      break;
    case 'pony':
      out.push(cap(1.09, 0.5), nape(1.09, 0.46, 0.3));
      out.push(paint(limb(0.038, 0.012, 0.26, 5).rotateX(-0.5).translate(0, HEAD_Y + 0.05, 0.105), c, lo));
      break;
    case 'curly':
      out.push(paint(ball(HEAD_R[0] * 1.32, HEAD_R[1] * 1.12, HEAD_R[2] * 1.3, 0, HEAD_Y + 0.045, 0.026, 8, 6), c, lo));
      break;
    case 'beanie':
      out.push(cap(1.12, 0.5, 0.006));
      out.push(paint(new THREE.CylinderGeometry(HEAD_R[0] * 1.16, HEAD_R[0] * 1.16, 0.04, 10, 1).scale(1, 1, HEAD_R[2] / HEAD_R[0]).translate(0, HEAD_Y + 0.02, 0.006), darken(c, 0.8)));
      break;
    case 'scarf':
      // A headscarf: covers the hair and drapes to the shoulders
      out.push(cap(1.14, 0.58, 0.008), nape(1.16, 0.44, 0.5));
      out.push(paint(new THREE.CylinderGeometry(0.085, 0.16, 0.2, 8, 1).scale(1, 1, 0.82).translate(0, HEAD_Y - 0.2, 0.012), c, lo));
      break;
  }
  return out;
}

/** Everything that does not bend: pelvis, torso, neck, head, hair, hood, backpack. Authored in standing coordinates. */
function torsoGeometry(look: CharacterLook): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const top = look.top;
  const topLo = darken(top, 0.8);

  // Chest to waist: an eight-sided tube (a flat face to the front), wider at the shoulders, flattened front to back
  const tube = (rTop: number, rBot: number, h: number, squash: number) => new THREE.CylinderGeometry(rTop, rBot, h, 8, 1).rotateY(Math.PI / 8).scale(1, 1, squash);
  parts.push(paint(tube(0.2, 0.172, 0.5, 0.6).translate(0, 1.19, 0), top, topLo));
  // Shoulder caps round the top off
  parts.push(paint(ball(0.215, 0.07, 0.125, 0, 1.415, 0, 8, 4), top));
  if (look.topStyle === 'hoodie') {
    parts.push(paint(tube(0.178, 0.182, 0.06, 0.62).translate(0, 0.955, 0), darken(top, 0.72)));
    // The hood, bunched behind the neck
    parts.push(paint(ball(0.13, 0.075, 0.085, 0, 1.455, 0.085, 6, 4), top, topLo));
    // Kangaroo pocket
    parts.push(paint(box(0.14, 0.1, 0.012, 0, 1.06, -0.1), darken(top, 0.86)));
  } else if (look.topStyle === 'jacket') {
    // Open at the front over a light shirt
    parts.push(paint(box(0.09, 0.4, 0.012, 0, 1.2, -0.104), '#e8e2d6'));
    parts.push(paint(box(0.3, 0.035, 0.2, 0, 1.455, 0.01), darken(top, 0.75)));
  }
  if (look.emblem) {
    parts.push(paint(new THREE.RingGeometry(0.019, 0.033, 10).rotateY(Math.PI).translate(-0.038, 1.32, -0.1095), '#ffffff'));
  }

  // Pelvis
  parts.push(paint(box(0.33, 0.15, 0.2, 0, 0.9, 0), look.bottom, darken(look.bottom, 0.85)));
  // Neck and head
  parts.push(paint(new THREE.CylinderGeometry(0.043, 0.05, 0.09, 6, 1).translate(0, 1.47, 0.006), darken(look.skin, 0.9)));
  parts.push(headGeometry(look.skin, look.face));
  parts.push(...hairGeometry(look));

  if (look.pack) {
    const pk = look.pack;
    parts.push(paint(box(0.3, 0.36, 0.14, 0, 1.2, 0.19), pk, darken(pk, 0.78)));
    parts.push(paint(box(0.26, 0.07, 0.12, 0, 1.4, 0.18), pk));
    parts.push(paint(box(0.2, 0.14, 0.03, 0, 1.13, 0.272), darken(pk, 1.25)));
    for (const sx of [-0.105, 0.105]) {
      // Straps over the shoulders and down the chest
      parts.push(paint(box(0.036, 0.3, 0.014, sx, 1.29, -0.096), darken(pk, 0.9)));
      parts.push(paint(box(0.036, 0.014, 0.24, sx, 1.452, 0), darken(pk, 0.9)));
    }
    if (look.bottle) {
      parts.push(paint(new THREE.CylinderGeometry(0.034, 0.034, 0.19, 6, 1).translate(0.172, 1.13, 0.19), look.bottle, darken(look.bottle, 0.8)));
      parts.push(paint(new THREE.CylinderGeometry(0.024, 0.03, 0.035, 6, 1).translate(0.172, 1.243, 0.19), '#22262b'));
    }
  }

  return mergeGeometries(parts, false)!.translate(0, -HIP_Y, 0);
}

function upperArmGeometry(look: CharacterLook) {
  return paint(limb(0.056, 0.047, UPPER_ARM), look.top, darken(look.top, 0.85));
}

function forearmGeometry(look: CharacterLook) {
  const sleeve = look.topStyle === 'tee' ? look.skin : look.top;
  const parts = [paint(limb(0.046, 0.038, FOREARM), sleeve, darken(sleeve, 0.88))];
  if (look.topStyle !== 'tee') parts.push(paint(limb(0.043, 0.043, 0.03).translate(0, -FOREARM + 0.03, 0), darken(look.top, 0.72)));
  // Hand
  parts.push(paint(box(0.062, 0.095, 0.05, 0, -FOREARM - 0.04, 0), look.skin, darken(look.skin, 0.9)));
  return mergeGeometries(parts, false)!;
}

function thighGeometry(look: CharacterLook) {
  if (look.bottomStyle === 'shorts') {
    return mergeGeometries(
      [paint(limb(0.088, 0.08, KNEE_DROP * 0.62), look.bottom, darken(look.bottom, 0.85)), paint(limb(0.07, 0.062, KNEE_DROP * 0.42).translate(0, -KNEE_DROP * 0.58, 0), look.skin)],
      false
    )!;
  }
  return paint(limb(0.086, 0.066, KNEE_DROP), look.bottom, darken(look.bottom, 0.82));
}

function shinGeometry(look: CharacterLook) {
  const legColor = look.bottomStyle === 'shorts' ? look.skin : look.bottom;
  return mergeGeometries(
    [
      paint(limb(0.066, 0.05, SHIN_LEN), legColor, darken(legColor, 0.8)),
      // Shoe: upper, then a pale sole that sticks out at the toe
      paint(box(0.1, 0.075, 0.25, 0, -SHIN_LEN - 0.03, -0.045), look.shoes, darken(look.shoes, 0.85)),
      paint(box(0.105, 0.026, 0.27, 0, -SHIN_LEN - 0.078, -0.05), '#f2efe8'),
    ],
    false
  )!;
}

export interface BuildOptions {
  /** Limbs in one piece each (no elbows or knees): five draw calls instead of nine. For crowds. */
  simple?: boolean;
  castShadow?: boolean;
  /**
   * PS2 look only: how much richer and darker this character's clothes and hair get (see `deepen` in
   * retro.ts; skin is left alone). A character with a value gets its own copy of the material.
   */
  deepen?: number;
  /** Use this material instead (one deepened copy shared by every remote player, say). Wins over `deepen`. */
  material?: THREE.MeshLambertMaterial;
}

/** A copy of the character material with its own `deepen` (see BuildOptions). */
export function deepenedCharacterMaterial(deepen: number): THREE.MeshLambertMaterial {
  const mat = characterMaterial().clone();
  mat.userData.grain = { ...(mat.userData.grain as object), deepen };
  return mat;
}

/** Build one person. */
export function buildCharacter(look: CharacterLook, opts: BuildOptions = {}): CharacterRig {
  const mat = opts.material ?? (opts.deepen !== undefined ? deepenedCharacterMaterial(opts.deepen) : characterMaterial());
  const cast = opts.castShadow ?? true;
  const mesh = (geo: THREE.BufferGeometry, shadow = cast) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    return m;
  };

  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = HIP_Y;
  root.add(hips);

  const torso = mesh(torsoGeometry(look));
  hips.add(torso);

  const rig: CharacterRig = {
    root,
    hips,
    torso,
    armL: new THREE.Group(),
    armR: new THREE.Group(),
    legL: new THREE.Group(),
    legR: new THREE.Group(),
    handR: new THREE.Vector3(0, -FOREARM - 0.06, -0.02),
    look,
  };

  for (const side of [-1, 1] as const) {
    const arm = side < 0 ? rig.armL : rig.armR;
    arm.position.set(side * SHOULDER_X, SHOULDER_Y - HIP_Y, 0);
    hips.add(arm);
    const leg = side < 0 ? rig.legL : rig.legR;
    leg.position.set(side * 0.095, 0, 0);
    hips.add(leg);

    if (opts.simple) {
      arm.add(mesh(mergeGeometries([upperArmGeometry(look), forearmGeometry(look).translate(0, -UPPER_ARM, 0)], false)!, false));
      leg.add(mesh(mergeGeometries([thighGeometry(look), shinGeometry(look).translate(0, -KNEE_DROP, 0)], false)!, cast));
    } else {
      arm.add(mesh(upperArmGeometry(look), false));
      const fore = new THREE.Group();
      fore.position.y = -UPPER_ARM;
      fore.add(mesh(forearmGeometry(look), false));
      arm.add(fore);
      leg.add(mesh(thighGeometry(look), cast));
      const shin = new THREE.Group();
      shin.position.y = -KNEE_DROP;
      shin.add(mesh(shinGeometry(look), cast));
      leg.add(shin);
      if (side < 0) {
        rig.foreL = fore;
        rig.shinL = shin;
      } else {
        rig.foreR = fore;
        rig.shinR = shin;
      }
    }
  }

  if (look.scale && look.scale !== 1) root.scale.setScalar(look.scale);
  return rig;
}

// ---- looks ----

/** The student from the campus film: faded navy hoodie, jeans, canvas sneakers, dark pack with a water bottle. */
export const PLAYER_LOOK: CharacterLook = {
  skin: '#eabf9c',
  hair: '#3a2a22',
  hairStyle: 'short',
  top: '#435279',
  topStyle: 'hoodie',
  bottom: '#566990',
  bottomStyle: 'pants',
  shoes: '#e6dfd0',
  pack: '#40454e',
  bottle: '#8fc4cf',
  face: 1,
  emblem: true,
};

// Slightly faded, mid-bright colours: they have to read in shade and at 2 AM
const SKINS = ['#f4d0b0', '#eabf9c', '#d5a078', '#b9825c', '#93633f', '#74492f', '#f8e0ca'];
const HAIRS = ['#2e241f', '#3a2a22', '#5c3d29', '#99693a', '#d3ad66', '#80392a', '#4b4b52'];
const TOPS = ['#5f7399', '#a8524b', '#55876b', '#d6a54e', '#8271a8', '#4f8d9a', '#c77a4d', '#687688', '#e3ddd0', '#474f5e', '#93a05c', '#bd6885'];
const BOTTOMS = ['#6f86a8', '#515b6e', '#857b6e', '#454a54', '#948268', '#63745f'];
const SHOES = ['#e6dfd0', '#40444c', '#a04a42', '#d9d9de', '#77604c'];
const PACKS = ['#454c57', '#74423c', '#40627a', '#56634a', '#d6a54e', '#62527a'];
const HAIR_STYLES: HairStyle[] = ['short', 'short', 'long', 'long', 'bun', 'pony', 'curly', 'buzz', 'beanie', 'scarf'];

/** A random Oliner. `rng` is a 0..1 generator so the same seed always gives the same crowd. */
export function randomLook(rng: () => number, top?: string): CharacterLook {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rng() * a.length) % a.length];
  const hairStyle = pick(HAIR_STYLES);
  const r = rng();
  return {
    skin: pick(SKINS),
    // A beanie or scarf is cloth, so it takes a clothing colour
    hair: hairStyle === 'beanie' || hairStyle === 'scarf' ? pick(TOPS) : pick(HAIRS),
    hairStyle,
    top: top ?? pick(TOPS),
    topStyle: r < 0.5 ? 'hoodie' : r < 0.78 ? 'jacket' : 'tee',
    bottom: pick(BOTTOMS),
    bottomStyle: rng() < 0.12 ? 'shorts' : 'pants',
    shoes: pick(SHOES),
    pack: rng() < 0.62 ? pick(PACKS) : null,
    bottle: rng() < 0.5 ? pick(['#8fc4cf', '#d9d9de', '#e07b4a', '#6a9a6e']) : null,
    face: Math.floor(rng() * FACE_TILES),
    scale: 0.94 + rng() * 0.12,
  };
}

/** Beach clothes for the first-snow snowball fight: shorts and a bright tee, whatever the weather. */
export function beachLook(rng: () => number): CharacterLook {
  const base = randomLook(rng);
  const brights = ['#ff7a59', '#ffd23f', '#3ec1d3', '#ff5d8f', '#7bd389', '#f4a259'];
  return {
    ...base,
    hairStyle: base.hairStyle === 'beanie' ? 'short' : base.hairStyle,
    hair: base.hairStyle === 'beanie' ? '#2b2019' : base.hair,
    top: brights[Math.floor(rng() * brights.length)],
    topStyle: 'tee',
    bottom: brights[Math.floor(rng() * brights.length)],
    bottomStyle: 'shorts',
    shoes: '#f2efe8',
    pack: null,
    bottle: null,
    face: 3,
  };
}

// ---- outfit codes (multiplayer) ----

/**
 * An outfit as one whole number, so a player's look can be sent to other players and kept in
 * localStorage without trusting anyone's colours: every digit is an index into the palettes
 * above. 0 is the student from the campus film; any other non-negative integer is a valid outfit.
 */
export const FILM_LOOK_CODE = 0;

const STYLE_LIST: HairStyle[] = ['short', 'long', 'bun', 'pony', 'curly', 'buzz', 'beanie', 'scarf'];
const TOP_STYLES: TopStyle[] = ['hoodie', 'jacket', 'tee'];
const BOTTLES = ['#8fc4cf', '#d9d9de', '#e07b4a', '#6a9a6e'];
const SCALES = [0.94, 0.97, 1, 1.03, 1.06];
/** How many choices each digit of a code has, lowest digit first. */
const LOOK_RADIX = {
  skin: SKINS.length,
  // Hair takes a hair colour, or a clothing colour under a beanie or scarf: room for the longer palette
  hair: Math.max(HAIRS.length, TOPS.length),
  hairStyle: STYLE_LIST.length,
  top: TOPS.length,
  topStyle: TOP_STYLES.length,
  bottom: BOTTOMS.length,
  shorts: 2,
  shoes: SHOES.length,
  pack: PACKS.length + 1,
  bottle: BOTTLES.length + 1,
  face: FACE_TILES,
  scale: SCALES.length,
  emblem: 2,
} as const;
type LookDigits = Record<keyof typeof LOOK_RADIX, number>;

function encodeLook(d: LookDigits): number {
  let code = 0;
  let place = 1;
  for (const key of Object.keys(LOOK_RADIX) as (keyof typeof LOOK_RADIX)[]) {
    code += (d[key] % LOOK_RADIX[key]) * place;
    place *= LOOK_RADIX[key];
  }
  return code + 1;
}

/** The outfit for a code. Never throws: anything that is not a positive whole number is the film look. */
export function lookFromCode(code: number): CharacterLook {
  if (!Number.isSafeInteger(code) || code <= FILM_LOOK_CODE) return PLAYER_LOOK;
  let v = code - 1;
  const d = {} as LookDigits;
  for (const key of Object.keys(LOOK_RADIX) as (keyof typeof LOOK_RADIX)[]) {
    d[key] = v % LOOK_RADIX[key];
    v = Math.floor(v / LOOK_RADIX[key]);
  }
  const hairStyle = STYLE_LIST[d.hairStyle];
  const cloth = hairStyle === 'beanie' || hairStyle === 'scarf';
  const pack = d.pack === 0 ? null : PACKS[d.pack - 1];
  return {
    skin: SKINS[d.skin],
    hair: cloth ? TOPS[d.hair % TOPS.length] : HAIRS[d.hair % HAIRS.length],
    hairStyle,
    top: TOPS[d.top],
    topStyle: TOP_STYLES[d.topStyle],
    bottom: BOTTOMS[d.bottom],
    bottomStyle: d.shorts ? 'shorts' : 'pants',
    shoes: SHOES[d.shoes],
    pack,
    bottle: pack && d.bottle > 0 ? BOTTLES[d.bottle - 1] : null,
    face: d.face,
    emblem: d.emblem === 1,
    scale: SCALES[d.scale],
  };
}

/** A random outfit code with the same mix as the Oliners walking campus (mostly long trousers, most with a pack...). */
export function randomLookCode(rng: () => number = Math.random): number {
  const n = (count: number) => Math.floor(rng() * count) % count;
  const r = rng();
  return encodeLook({
    skin: n(SKINS.length),
    hair: n(LOOK_RADIX.hair),
    hairStyle: STYLE_LIST.indexOf(HAIR_STYLES[n(HAIR_STYLES.length)]),
    top: n(TOPS.length),
    topStyle: r < 0.5 ? 0 : r < 0.78 ? 1 : 2,
    bottom: n(BOTTOMS.length),
    shorts: rng() < 0.12 ? 1 : 0,
    shoes: n(SHOES.length),
    pack: rng() < 0.62 ? 1 + n(PACKS.length) : 0,
    bottle: rng() < 0.5 ? 1 + n(BOTTLES.length) : 0,
    face: n(FACE_TILES),
    scale: n(SCALES.length),
    emblem: rng() < 0.35 ? 1 : 0,
  });
}

// ---- poses ----

/** Back to standing straight (call before a pose that only sets some joints). */
export function poseReset(rig: CharacterRig) {
  rig.hips.position.set(0, HIP_Y, 0);
  rig.hips.rotation.set(0, 0, 0);
  for (const j of [rig.armL, rig.armR, rig.legL, rig.legR, rig.foreL, rig.foreR, rig.shinL, rig.shinR]) j?.rotation.set(0, 0, 0);
}

/**
 * Walk or run. `phase` advances with distance covered; `amount` is 0 (standing) to 1 (walking)
 * and beyond 1 toward a run, which lengthens the stride, lifts the knees and leans the body in.
 */
export function poseWalk(rig: CharacterRig, phase: number, amount: number) {
  const a = Math.min(1.7, amount);
  const run = Math.max(0, a - 1);
  const stride = 0.52 * Math.min(1, a) + 0.36 * run;
  const s = Math.sin(phase);
  const c = Math.cos(phase);

  rig.legL.rotation.x = s * stride;
  rig.legR.rotation.x = -s * stride;
  // The knee folds while its leg swings forward and straightens to take the weight
  if (rig.shinL) rig.shinL.rotation.x = -(0.08 + (0.85 + run * 0.7) * Math.max(0, c)) * Math.min(1, a);
  if (rig.shinR) rig.shinR.rotation.x = -(0.08 + (0.85 + run * 0.7) * Math.max(0, -c)) * Math.min(1, a);

  const swing = stride * (0.75 + run * 0.35);
  rig.armL.rotation.set(-s * swing, 0, -0.06);
  rig.armR.rotation.set(s * swing, 0, 0.06);
  if (rig.foreL) rig.foreL.rotation.x = 0.18 + run * 0.9 + Math.max(0, -s) * 0.3 * Math.min(1, a);
  if (rig.foreR) rig.foreR.rotation.x = 0.18 + run * 0.9 + Math.max(0, s) * 0.3 * Math.min(1, a);

  rig.hips.position.y = HIP_Y + Math.abs(c) * 0.028 * Math.min(1, a) - 0.02 * run;
  rig.hips.rotation.set(0.03 * Math.min(1, a) + 0.16 * run, s * 0.07 * Math.min(1, a), 0);
}

/** Standing around: breathing, a little weight shift. `t` in seconds; `seed` keeps a crowd out of step. */
export function poseIdle(rig: CharacterRig, t: number, seed = 0) {
  const b = Math.sin(t * 1.7 + seed);
  rig.hips.position.set(0, HIP_Y + b * 0.006, 0);
  rig.hips.rotation.set(0.015, Math.sin(t * 0.35 + seed) * 0.05, Math.sin(t * 0.5 + seed * 2) * 0.012);
  rig.legL.rotation.set(0, 0, 0);
  rig.legR.rotation.set(0, 0, 0);
  if (rig.shinL) rig.shinL.rotation.x = 0;
  if (rig.shinR) rig.shinR.rotation.x = 0;
  rig.armL.rotation.set(0.04 + b * 0.015, 0, -0.07);
  rig.armR.rotation.set(0.04 - b * 0.015, 0, 0.07);
  if (rig.foreL) rig.foreL.rotation.x = 0.12;
  if (rig.foreR) rig.foreR.rotation.x = 0.12;
}

/** Riding the scooter: one foot ahead of the other, knees soft, both hands out on the bar. `lean` rolls into a turn. */
export function poseScooter(rig: CharacterRig, lean: number, t: number, speed01: number) {
  const bounce = Math.sin(t * 9) * 0.004 * speed01;
  rig.hips.position.set(0, HIP_Y - 0.035 + bounce, 0.03);
  rig.hips.rotation.set(0.13 + speed01 * 0.05, 0.1, lean * 0.4);
  rig.legL.rotation.set(0.3, 0.25, 0);
  rig.legR.rotation.set(-0.16, -0.3, 0);
  if (rig.shinL) rig.shinL.rotation.x = -0.36;
  if (rig.shinR) rig.shinR.rotation.x = -0.2;
  // Upper arms hang a little forward and the forearms come up level to the grips
  rig.armL.rotation.set(0.3, 0, 0.06);
  rig.armR.rotation.set(0.3, 0, -0.06);
  if (rig.foreL) rig.foreL.rotation.x = 1.12;
  if (rig.foreR) rig.foreR.rotation.x = 1.12;
}

/** Hanging under the jet pack: legs trailing, hands down by the throttles. `go` is 0 (hovering) to 1 (flat out). */
export function poseFly(rig: CharacterRig, t: number, go: number) {
  const b = Math.sin(t * 5) * 0.04;
  rig.hips.position.set(0, HIP_Y + b * 0.4, 0);
  rig.hips.rotation.set(0.05, 0, 0);
  rig.legL.rotation.set(-0.12 - go * 0.45 + b, 0, -0.05);
  rig.legR.rotation.set(0.1 - go * 0.5 - b, 0, 0.05);
  if (rig.shinL) rig.shinL.rotation.x = -0.35 - go * 0.2;
  if (rig.shinR) rig.shinR.rotation.x = -0.6 + go * 0.25;
  rig.armL.rotation.set(0.35 - go * 0.6, 0, -0.32);
  rig.armR.rotation.set(0.35 - go * 0.6, 0, 0.32);
  if (rig.foreL) rig.foreL.rotation.x = 0.75 - go * 0.5;
  if (rig.foreR) rig.foreR.rotation.x = 0.75 - go * 0.5;
}

/** Swinging from the web in the right hand; `k` runs -1 (falling into the swing) to 1 (rising out of it). */
export function poseSwing(rig: CharacterRig, k: number) {
  rig.hips.position.set(0, HIP_Y, 0);
  rig.hips.rotation.set(0.1, -0.15, 0);
  rig.armR.rotation.set(2.95, 0, -0.12);
  if (rig.foreR) rig.foreR.rotation.x = 0.15;
  rig.armL.rotation.set(-0.5 + k * 0.5, 0, -0.75);
  if (rig.foreL) rig.foreL.rotation.x = 0.5;
  rig.legL.rotation.set(0.75 + k * 0.45, 0, -0.05);
  rig.legR.rotation.set(-0.1 + k * 0.55, 0, 0.05);
  if (rig.shinL) rig.shinL.rotation.x = -1.25 + k * 0.4;
  if (rig.shinR) rig.shinR.rotation.x = -0.7;
}

/** Free fall between webs: arms and legs spread. */
export function poseDive(rig: CharacterRig, t: number) {
  const b = Math.sin(t * 8) * 0.06;
  rig.hips.position.set(0, HIP_Y, 0);
  rig.hips.rotation.set(0.35, 0, 0);
  rig.armL.rotation.set(-0.3, 0, -1.25 + b);
  rig.armR.rotation.set(-0.3, 0, 1.25 - b);
  if (rig.foreL) rig.foreL.rotation.x = 0.5;
  if (rig.foreR) rig.foreR.rotation.x = 0.5;
  rig.legL.rotation.set(0.55 + b, 0, -0.14);
  rig.legR.rotation.set(-0.25 - b, 0, 0.14);
  if (rig.shinL) rig.shinL.rotation.x = -1.0;
  if (rig.shinR) rig.shinR.rotation.x = -0.6;
}

/** Sitting in the Baja buggy: thighs forward, knees bent, hands on the wheel. */
export function poseSeated(rig: CharacterRig, steer = 0) {
  rig.hips.position.set(0, HIP_Y - 0.1, 0);
  rig.hips.rotation.set(-0.12, 0, 0);
  rig.legL.rotation.set(1.3, 0, -0.08);
  rig.legR.rotation.set(1.3, 0, 0.08);
  if (rig.shinL) rig.shinL.rotation.x = -1.05;
  if (rig.shinR) rig.shinR.rotation.x = -1.05;
  rig.armL.rotation.set(1.05 - steer * 0.25, 0, 0.12);
  rig.armR.rotation.set(1.05 + steer * 0.25, 0, -0.12);
  if (rig.foreL) rig.foreL.rotation.x = 0.5;
  if (rig.foreR) rig.foreR.rotation.x = 0.5;
}

/** An overarm throw with the right arm. `k` runs 0 (wound up) to 1 (followed through). */
export function poseThrow(rig: CharacterRig, k: number) {
  // Wind-up: the arm comes up past the ear, elbow bent. Release: it whips forward and straightens.
  const wind = k < 0.35 ? k / 0.35 : 1;
  const rel = k < 0.35 ? 0 : (k - 0.35) / 0.65;
  rig.armR.rotation.set(3.3 * wind - 2.3 * rel, 0, 0.2 * wind * (1 - rel));
  if (rig.foreR) rig.foreR.rotation.x = 0.15 + 1.25 * wind * (1 - rel);
  rig.hips.rotation.y = 0.3 * wind * (1 - rel) - 0.22 * rel;
}

/** Both arms up: a wave, a cheer, "over here!". `t` in seconds. */
export function poseCheer(rig: CharacterRig, t: number) {
  const w = Math.sin(t * 7);
  rig.armL.rotation.set(0, 0, -2.6 + w * 0.2);
  rig.armR.rotation.set(0, 0, 2.6 - w * 0.2);
  if (rig.foreL) rig.foreL.rotation.x = 0.3;
  if (rig.foreR) rig.foreR.rotation.x = 0.3;
  rig.hips.position.y = HIP_Y + Math.abs(Math.sin(t * 7)) * 0.05;
}

/** One hand raised in a friendly wave (quest givers by their rings). */
export function poseWave(rig: CharacterRig, t: number) {
  poseIdle(rig, t);
  rig.armR.rotation.set(0, 0, 2.5 + Math.sin(t * 6) * 0.22);
  if (rig.foreR) rig.foreR.rotation.x = 0.35;
}

/** Arms out to the side, palms forward: pointing something out (the Shop guide at each stop). */
export function posePresent(rig: CharacterRig, t: number) {
  poseIdle(rig, t);
  rig.armR.rotation.set(0.5, 0, 1.15 + Math.sin(t * 2.2) * 0.06);
  if (rig.foreR) rig.foreR.rotation.x = 0.25;
}
