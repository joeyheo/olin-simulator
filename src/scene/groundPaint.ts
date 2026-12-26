import * as THREE from 'three';
import type { Vec2 } from '../types';
import type { GroundShape, Surface } from '../data/olinGround';

/**
 * Roads, walks, plazas and lots are painted into the ground itself instead of being laid on top as
 * separate strips. The ground stays one surface, so nothing can poke through, leave a gap at a
 * junction or flicker, and an edge is as smooth as the curve it was drawn from.
 *
 * A map holds the surface at each point as one corner of the RGB cube (black is lawn). The shader
 * sharpens the soft edge of each channel, so the edge stays crisp however close you stand.
 */

const CODE: Record<Surface, string> = {
  grass: '#000000',
  asphalt: '#ff0000',
  paver: '#00ff00',
  concrete: '#0000ff',
  oldAsphalt: '#ffff00',
  mulch: '#ff00ff',
  darkPaver: '#00ffff',
  court: '#ffffff',
};

export interface PaintMap {
  tex: THREE.Texture;
  /** minX, minZ, 1/width, 1/depth */
  rect: THREE.Vector4;
}

const blank = (() => {
  let map: PaintMap | null = null;
  return (): PaintMap => {
    if (!map) {
      const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
      tex.needsUpdate = true;
      map = { tex, rect: new THREE.Vector4(1e7, 1e7, 1, 1) };
    }
    return map;
  };
})();

/** Catmull-Rom through the points (centripetal enough for hand-traced spacing), with a value carried along. */
function curved(line: Vec2[], w: number[]): { p: Vec2; w: number }[] {
  const out: { p: Vec2; w: number }[] = [];
  const n = line.length;
  for (let i = 0; i < n - 1; i++) {
    const a = line[Math.max(0, i - 1)], b = line[i], c = line[i + 1], d = line[Math.min(n - 1, i + 2)];
    const len = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const la = Math.hypot(b[0] - a[0], b[1] - a[1]) || len, ld = Math.hypot(d[0] - c[0], d[1] - c[1]) || len;
    const steps = Math.max(2, Math.ceil(len / 1.2));
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2];
      const p = [0, 1].map((q) => {
        const m0 = ((c[q] - a[q]) / (la + len)) * len, m1 = ((d[q] - b[q]) / (len + ld)) * len;
        return h[0] * b[q] + h[1] * m0 + h[2] * c[q] + h[3] * m1;
      }) as Vec2;
      const s = t * t * (3 - 2 * t);
      out.push({ p, w: w[i] + (w[i + 1] - w[i]) * s });
    }
  }
  out.push({ p: line[n - 1], w: w[n - 1] });
  return out;
}

/** Draw shapes over a square of ground, in order, and return them as a texture. */
export function paintGround(x0: number, z0: number, width: number, depth: number, texels: number, shapes: GroundShape[], reuse?: HTMLCanvasElement, cut: Vec2[][] = []): PaintMap {
  const c = reuse ?? document.createElement('canvas');
  c.width = texels;
  c.height = Math.round((texels * depth) / width);
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = CODE.grass;
  g.fillRect(0, 0, c.width, c.height);
  const k = c.width / width;
  g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of shapes) {
    g.fillStyle = g.strokeStyle = CODE[s.s];
    if (s.poly) {
      g.beginPath();
      s.poly.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.closePath();
      g.fill();
    } else if (s.line) {
      const w = typeof s.w === 'number' || !s.w ? s.line.map(() => (s.w as number) ?? 2.6) : s.w;
      const pts = s.curve ? curved(s.line, w) : s.line.map((p, i) => ({ p, w: w[i] }));
      if (w.every((v) => v === w[0])) {
        g.lineWidth = w[0];
        g.beginPath();
        pts.forEach(({ p }, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
        g.stroke();
      } else {
        // A width that changes along the way: the outline of the swept strip, with round ends
        const side = (q: number) =>
          pts.map(({ p, w: v }, i) => {
            const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p;
            const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            return [p[0] - ((b[1] - a[1]) / l) * q * v * 0.5, p[1] + ((b[0] - a[0]) / l) * q * v * 0.5] as Vec2;
          });
        g.beginPath();
        [...side(1), ...side(-1).reverse()].forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
        g.closePath();
        g.fill('nonzero');
        for (const e of [pts[0], pts[pts.length - 1]]) {
          g.beginPath();
          g.arc(e.p[0], e.p[1], e.w / 2, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  }
  // Under a building with rooms the lawn is cut away, so a floor below ground level is not full of grass
  g.globalCompositeOperation = 'destination-out';
  for (const p of cut) {
    g.beginPath();
    p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    g.closePath();
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return { tex, rect: new THREE.Vector4(x0, z0, 1 / width, k / c.height) };
}

/** R asphalt aggregate, G concrete and its hairline cracks, B leaf litter. Tiles seamlessly. */
let detail: THREE.CanvasTexture | null = null;
function detailTexture(): THREE.CanvasTexture {
  if (detail) return detail;
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const img = g.createImageData(s, s);
  let seed = 77;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lattice = (n: number) => {
    const v = Float32Array.from({ length: n * n }, rnd);
    return (x: number, y: number) => {
      const fx = (x / s) * n, fy = (y / s) * n;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (a: number, b: number) => v[((b + n) % n) * n + ((a + n) % n)];
      return (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy;
    };
  };
  const n6 = lattice(6), n17 = lattice(17), n48 = lattice(48), n128 = lattice(128);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const broad = n6(x, y) * 0.55 + n17(x, y) * 0.45;
      const fine = n48(x, y) * 0.4 + n128(x, y) * 0.6;
      const i = (y * s + x) * 4;
      img.data[i] = 255 * (0.5 + (broad - 0.5) * 0.5 + (fine - 0.5) * 0.3 + (rnd() - 0.5) * 0.3);
      img.data[i + 1] = 255 * (0.5 + (broad - 0.5) * 0.4 + (fine - 0.5) * 0.18 + (rnd() - 0.5) * 0.1);
      img.data[i + 2] = 255 * (0.5 + (broad - 0.5) * 0.5 + (fine - 0.5) * 0.9 + (rnd() - 0.5) * 0.25);
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  detail = new THREE.CanvasTexture(c);
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.colorSpace = THREE.NoColorSpace;
  detail.anisotropy = 8;
  return detail;
}

/** Shared by every ground material: how much snow lies on the paving. */
const uSnow: THREE.IUniform = { value: 0 };
const uPaver: THREE.IUniform = { value: null };
export function setGroundSnow(v: number) {
  uSnow.value = v;
}

/** 1 in the standard look: natural turf, weathered paving and surface relief. */
const uReal: THREE.IUniform = { value: 1 };
export function setGroundReal(on: boolean) {
  uReal.value = on ? 1 : 0;
}

type Hook = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }) => void;

/** Teach a lawn material to show painted surfaces. `fine` wins inside its square, `coarse` everywhere else. */
export function patchGround(mat: THREE.MeshStandardMaterial, paver: THREE.Texture, coarse?: PaintMap, fine?: PaintMap, drive?: PaintMap) {
  uPaver.value ??= paver;
  const u = {
    uCoarse: { value: (coarse ?? blank()).tex },
    uCoarseRect: { value: (coarse ?? blank()).rect },
    uFine: { value: (fine ?? blank()).tex },
    uFineRect: { value: (fine ?? blank()).rect },
    uDrive: { value: (drive ?? blank()).tex },
    uDriveRect: { value: (drive ?? blank()).rect },
  };
  const hook: Hook = (shader) => {
    Object.assign(shader.uniforms, u, { uSnow, uPaver, uReal, uDetail: { value: detailTexture() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vGroundXZ;
uniform sampler2D uCoarse, uFine, uDrive, uPaver, uDetail;
uniform vec4 uCoarseRect, uFineRect, uDriveRect;
uniform float uSnow, uReal;
float groundRough;
float groundHigh; // height of the surface's relief, metres
// Nine blended samples: the painted edge comes out as a clean line, not as the steps of the picture's pixels
vec3 paint(sampler2D t, vec2 uv) {
  vec2 e = 1.1 / vec2(textureSize(t, 0));
  return (texture2D(t, uv).rgb * 4.0
    + (texture2D(t, uv + vec2(e.x, 0.0)).rgb + texture2D(t, uv - vec2(e.x, 0.0)).rgb + texture2D(t, uv + vec2(0.0, e.y)).rgb + texture2D(t, uv - vec2(0.0, e.y)).rgb) * 2.0
    + texture2D(t, uv + e).rgb + texture2D(t, uv - e).rgb + texture2D(t, uv + vec2(e.x, -e.y)).rgb + texture2D(t, uv + vec2(-e.x, e.y)).rgb) / 16.0;
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 cu = (vGroundXZ - uCoarseRect.xy) * uCoarseRect.zw;
  vec2 fu = (vGroundXZ - uFineRect.xy) * uFineRect.zw;
  vec2 fe = min(fu, 1.0 - fu);
  float inFine = step(0.002, min(fe.x, fe.y));
  if (inFine > 0.5 && texture2D(uFine, fu).a < 0.5) discard;
  vec2 ce = min(cu, 1.0 - cu);
  float inCoarse = step(0.0, min(ce.x, ce.y));
  vec3 m = mix(paint(uCoarse, cu) * inCoarse, paint(uFine, fu), inFine);
  vec3 soft = mix(texture2D(uCoarse, cu, 2.0).rgb * inCoarse, texture2D(uFine, fu, 3.2).rgb, inFine);
  vec2 du = (vGroundXZ - uDriveRect.xy) * uDriveRect.zw;
  vec2 de = min(du, 1.0 - du);
  float inDrive = step(0.002, min(de.x, de.y)) * (1.0 - inFine);
  m = mix(m, paint(uDrive, du), inDrive);
  soft = mix(soft, texture2D(uDrive, du, 2.6).rgb, inDrive);
  vec3 fw = clamp(fwidth(m) * 0.75, 0.02, 0.5);
  m = smoothstep(0.5 - fw, 0.5 + fw, m);
  vec3 n = 1.0 - m;
  float wLawn = n.r * n.g * n.b;
  vec4 d1 = texture2D(uDetail, vGroundXZ / 5.3);
  vec4 d2 = texture2D(uDetail, vGroundXZ.yx / 31.0);
  vec3 lawn = diffuseColor.rgb;
  // A lawn is never one green: broad patches, and a worn, darker rim where it meets paving
  lawn *= 0.86 + 0.28 * d2.b;
  lawn = mix(lawn, lawn * vec3(0.80, 0.74, 0.62), clamp(max(soft.r, max(soft.g, soft.b)) * 1.3, 0.0, 1.0) * (1.0 - uSnow));
  float near = 1.0 - smoothstep(18.0, 70.0, length(vViewPosition));
  vec4 d3 = texture2D(uDetail, vGroundXZ.yx * mat2(0.8, -0.6, 0.6, 0.8) / 1.13);
  if (uReal > 0.5) {
    float lum = dot(lawn, vec3(0.2126, 0.7152, 0.0722));
    // Turf: duller than paint, yellower where thin, with tufts you can make out up close
    vec3 turf = mix(vec3(lum), lawn, mix(0.70, 1.0, uSnow)) * mix(vec3(0.94, 0.80, 0.62), vec3(1.0), uSnow);
    turf = mix(turf, turf * vec3(1.22, 1.06, 0.80), smoothstep(0.5, 0.75, d2.g * 0.6 + d1.g * 0.4) * (1.0 - uSnow));
    lawn = turf * (1.0 + (d3.b - 0.5) * 1.25 * near * (1.0 - 0.7 * uSnow));
  }
  vec3 asphalt = vec3(0.066, 0.071, 0.080) * (0.55 + 0.9 * d1.r) * (0.8 + 0.4 * d2.r);
  vec3 old = vec3(0.225, 0.222, 0.212) * (0.62 + 0.76 * d1.r) * (0.78 + 0.44 * d2.r);
  vec3 concrete = vec3(0.45, 0.435, 0.405) * (0.72 + 0.56 * d1.g) * (0.84 + 0.32 * d2.g);
  vec2 pu = vec2(vGroundXZ.x + vGroundXZ.y, vGroundXZ.y - vGroundXZ.x) * 0.7071 / 3.2;
  vec3 brick = texture2D(uPaver, pu).rgb * (0.82 + 0.36 * d2.g);
  vec3 darkBrick = brick * vec3(0.56, 0.55, 0.57);
  vec3 litter = vec3(0.17, 0.105, 0.062) * (0.35 + 1.3 * d1.b);
  if (uReal > 0.5) {
    // Neutral greys: old tarmac bleaches, new tarmac shows its stones
    asphalt = vec3(dot(asphalt, vec3(0.333))) * vec3(1.45, 1.42, 1.38) * (0.8 + 0.4 * d3.r);
    old = vec3(dot(old, vec3(0.333))) * vec3(0.93, 0.91, 0.87) * (0.84 + 0.32 * d3.r);
    concrete *= 0.9 + 0.2 * d3.g;
    brick *= vec3(0.80, 0.74, 0.68) * (0.9 + 0.2 * d3.g);
    darkBrick = brick * vec3(0.62, 0.60, 0.60);
  }
  vec3 court = vec3(0.075, 0.19, 0.13) * (0.85 + 0.3 * d1.g);
  float wAsphalt = m.r * n.g * n.b, wPaver = n.r * m.g * n.b, wConcrete = n.r * n.g * m.b;
  float wOld = m.r * m.g * n.b, wLitter = m.r * n.g * m.b, wDark = n.r * m.g * m.b, wCourt = m.r * m.g * m.b;
  vec3 hard = asphalt * wAsphalt + brick * wPaver + concrete * wConcrete + old * wOld + litter * wLitter + darkBrick * wDark + court * wCourt;
  float drift = smoothstep(0.42, 0.7, d2.r * 0.6 + d1.b * 0.4) * uSnow;
  hard = mix(hard, vec3(0.80, 0.85, 0.91) * (1.0 - wLawn), drift * 0.7);
  diffuseColor.rgb = lawn * wLawn + hard;
  groundRough = 0.94 * wLawn + 0.86 * (1.0 - wLawn);
  float bl = dot(texture2D(uPaver, pu).rgb, vec3(0.333));
  groundHigh = uReal * near * (wLawn * d3.b * 0.055 * (1.0 - 0.8 * uSnow) + (wAsphalt + wOld) * d3.r * 0.012 + wConcrete * d3.g * 0.006 + (wPaver + wDark) * bl * 0.022 + wLitter * d1.b * 0.05);
}
/*ground-end*/`
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= groundRough;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // Tilt the surface by the slope of its relief, from how both change across the screen
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal), r2 = cross(normal, px);
  float det = dot(px, r1);
  vec3 g = sign(det) * (dFdx(groundHigh) * r1 + dFdy(groundHigh) * r2);
  normal = normalize(abs(det) * normal - g);
}`
      );
  };
  mat.onBeforeCompile = hook as never;
  mat.customProgramCacheKey = () => 'painted-ground';
  // The PS2 look adds its own hook on top of this one and must put this one back
  Object.assign(mat, { baseHook: hook, baseKey: 'painted-ground' });
  return {
    set(coarseMap: PaintMap | null) {
      const m = coarseMap ?? blank();
      u.uCoarse.value = m.tex;
      u.uCoarseRect.value = m.rect;
    },
  };
}
