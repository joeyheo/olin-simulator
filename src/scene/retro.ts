import * as THREE from 'three';
import type { RetroGrade } from './skyAndLighting';

/**
 * The "PS2 cutscene" look (Settings → Display → Graphics style):
 *
 *  - the whole canvas drops to about 480 lines and the browser stretches it to the screen
 *    with its usual smooth filter, so the picture is soft the way it was on a tube TV;
 *  - a cheap bloom pass makes lit windows, lamps and the low sun glow;
 *  - the frame is graded (gain, lift, saturation, contrast, vignette) for the time of day,
 *    then cut to 5 bits a channel with an ordered dither, like a 16-bit framebuffer;
 *  - textures drop to a quarter of their size and are sampled nearest-neighbour;
 *  - every surface without a texture gets a coarse point-sampled grain, laid on by world
 *    position, so plain walls, stone and grass show texels the way they did in the film;
 *  - materials lose their highlights (flat, diffuse shading only).
 *
 * The light itself (sun, ambient, sky gradient, haze, tone mapping) is handled by SkyAndLighting,
 * which has its own numbers for this look. Turning the look off restores every texture, material,
 * shader and the resolution.
 *
 * The scene is rendered to the (low-res) canvas, copied into a texture and redrawn with the glow,
 * the grade and the dither on top, so far fewer pixels are shaded per frame, which helps phones.
 */

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Keep only what is bright, at a quarter of the low-res size. */
const BRIGHT_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 uTexel;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tScene, vUv + uTexel * vec2(-1.0, -1.0)).rgb
           + texture2D(tScene, vUv + uTexel * vec2( 1.0, -1.0)).rgb
           + texture2D(tScene, vUv + uTexel * vec2(-1.0,  1.0)).rgb
           + texture2D(tScene, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
    c *= 0.25;
    float peak = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(c * smoothstep(uThreshold, 1.0, peak), 1.0);
  }
`;

/** A small disc blur; run twice with a growing radius. */
const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 uTexel;
  uniform float uRadius;
  varying vec2 vUv;
  void main() {
    vec2 r = uTexel * uRadius;
    vec3 c = texture2D(tScene, vUv).rgb * 0.2;
    c += texture2D(tScene, vUv + r * vec2( 1.0,  0.0)).rgb * 0.12;
    c += texture2D(tScene, vUv + r * vec2(-1.0,  0.0)).rgb * 0.12;
    c += texture2D(tScene, vUv + r * vec2( 0.0,  1.0)).rgb * 0.12;
    c += texture2D(tScene, vUv + r * vec2( 0.0, -1.0)).rgb * 0.12;
    c += texture2D(tScene, vUv + r * vec2( 0.7,  0.7)).rgb * 0.08;
    c += texture2D(tScene, vUv + r * vec2(-0.7,  0.7)).rgb * 0.08;
    c += texture2D(tScene, vUv + r * vec2( 0.7, -0.7)).rgb * 0.08;
    c += texture2D(tScene, vUv + r * vec2(-0.7, -0.7)).rgb * 0.08;
    gl_FragColor = vec4(c, 1.0);
  }
`;

/** The frame again, plus the glow, the grade for the time of day, then dithered down to 15-bit colour. */
const OUTPUT_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uBloom;
  uniform vec3 uGain;
  uniform vec3 uLift;
  uniform float uSaturation;
  uniform float uContrast;
  uniform float uVignette;
  varying vec2 vUv;

  float bayer2(vec2 a) { return mod(2.0 * a.x + 3.0 * a.y, 4.0); }
  float bayer4(vec2 p) {
    return (4.0 * bayer2(mod(p, 2.0)) + bayer2(mod(floor(p * 0.5), 2.0)) + 0.5) / 16.0;
  }

  void main() {
    // The frame is already tone-mapped display colour, so everything here is plain 0..1 maths
    vec3 o = texture2D(tScene, vUv).rgb;
    vec3 glow = texture2D(tBloom, vUv).rgb * uBloom;
    o = 1.0 - (1.0 - o) * (1.0 - glow); // screen blend: glows, never clips to flat white
    // Grade: tint and lift, saturation, contrast about mid-grey, a soft shoulder, then the vignette
    o = o * uGain + uLift;
    float luma = dot(o, vec3(0.299, 0.587, 0.114));
    o = mix(vec3(luma), o, uSaturation);
    o = (o - 0.5) * uContrast + 0.5;
    o = mix(o, 0.82 + 0.18 * tanh((o - 0.82) / 0.18), step(0.82, o));
    vec2 q = vUv - 0.5;
    o *= 1.0 - dot(q, q) * 1.6 * uVignette;
    // 5 bits a channel, ordered dither on the (low-res) pixel grid
    float d = bayer4(floor(gl_FragCoord.xy));
    o = floor(clamp(o, 0.0, 1.0) * 31.0 + d) / 31.0;
    gl_FragColor = vec4(o, 1.0);
  }
`;

/**
 * Grain: a 32×32 noise tile, point-sampled, laid on by position and picked per triangle by the
 * face's dominant axis (a box projection), so every surface shows texels whether or not it has a
 * texture of its own. uGrain = (1 / tile size in metres, strength, 1 for world space or 0 for the
 * object's own space).
 */
const GRAIN_VERT = /* glsl */ `
  vec4 grainPos = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    grainPos = instanceMatrix * grainPos;
  #endif
  vec4 grainWorld = modelMatrix * grainPos;
  vGrainPos = uGrain.z > 0.5 ? grainWorld.xyz : grainPos.xyz;
  vMistY = grainWorld.y;
`;
/**
 * The haze of the PS2 look, with ground mist: a layer that is thickest at the ground the camera
 * stands on and thins out a few metres up. What counts is how much of the line of sight runs
 * through that layer, so the mist is averaged between the camera's height and the surface's.
 * uMist = (extra thickness at ground level, that ground's height, the layer's depth in metres,
 * the camera's height).
 */
const MIST_FOG_FRAG = /* glsl */ `
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float mistLo = max( min( vMistY, uMist.w ) - uMist.y, 0.0 );
      float mistHi = max( max( vMistY, uMist.w ) - uMist.y, 0.0 );
      float mistAvg = uMist.z * ( exp( - mistLo / uMist.z ) - exp( - mistHi / uMist.z ) ) / max( mistHi - mistLo, 0.01 );
      float mistFd = fogDensity * vFogDepth;
      float fogFactor = 1.0 - exp( - mistFd * mistFd * ( 1.0 + uMist.x * min( mistAvg, 1.0 ) ) );
    #else
      float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    #endif
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  #endif
`;
const GRAIN_FRAG = /* glsl */ `
  {
    vec3 gn = abs( cross( dFdx( vGrainPos ), dFdy( vGrainPos ) ) );
    vec2 guv = gn.y >= max( gn.x, gn.z ) ? vGrainPos.xz : ( gn.x > gn.z ? vGrainPos.zy : vGrainPos.xy );
    // Two sizes of the same tile: fine speckle, and blotches about four times as big
    float gBlot = texture2D( uGrainMap, guv * uGrain.x * 0.27 + 0.37 ).r;
    float gv = 0.6 * texture2D( uGrainMap, guv * uGrain.x ).r + 0.4 * gBlot;
    // Deepening makes dark and mid colours richer and leaves light ones (skin, white shoes) as they are
    float gLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 gDeep = mix( pow( diffuseColor.rgb, vec3( uDeepen ) ), diffuseColor.rgb, smoothstep( 0.25, 0.6, gLum ) );
    diffuseColor.rgb = gDeep * ( 1.0 + ( gv - 0.5 ) * 2.0 * uGrain.y );
    // Lit windows are not one flat colour either: the blotches make some panes a little brighter than others
    totalEmissiveRadiance *= 0.82 + 0.36 * gBlot;
  }
`;

/** Where the grain is anchored: the world for things that stay put, the object for things that move. */
export type GrainSpace = 'world' | 'object' | 'none';

/**
 * A material can ask for its own grain with `material.userData.grain = { tile, amp, deepen }`:
 * metres per tile, strength, and optionally a power applied to its dark and mid colours (above 1
 * makes them richer and darker; light colours such as skin are left alone).
 * `material.userData.grain = false` opts out; `material.userData.retroColor = '#hex'` swaps the
 * material's colour while the look is on.
 */
interface GrainSpec {
  tile: number;
  amp: number;
  deepen?: number;
}
const GRAIN_PLAIN: GrainSpec = { tile: 2.2, amp: 0.2 };
/** Textured surfaces have detail already; they get a lighter mottling on top. */
const GRAIN_TEXTURED: GrainSpec = { tile: 2.2, amp: 0.12 };

function makeGrainTexture(): THREE.DataTexture {
  const n = 32;
  const cells = 8;
  // Small deterministic generator: the grain must look the same on every load
  let seed = 9041;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const coarse = Array.from({ length: cells * cells }, rnd);
  const data = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // Blotches: the coarse grid, smoothly interpolated and wrapped so the tile repeats without a seam
      const fx = (x / n) * cells;
      const fy = (y / n) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const ax = fx - x0;
      const ay = fy - y0;
      const sx = ax * ax * (3 - 2 * ax);
      const sy = ay * ay * (3 - 2 * ay);
      const c = (i: number, j: number) => coarse[((j + cells) % cells) * cells + ((i + cells) % cells)];
      const blot = (c(x0, y0) * (1 - sx) + c(x0 + 1, y0) * sx) * (1 - sy) + (c(x0, y0 + 1) * (1 - sx) + c(x0 + 1, y0 + 1) * sx) * sy;
      const v = 0.5 + (rnd() - 0.5) * 0.56 + (blot - 0.5) * 0.88;
      data[y * n + x] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

type TexKey = 'map' | 'emissiveMap' | 'alphaMap';
const TEX_KEYS: TexKey[] = ['map', 'emissiveMap', 'alphaMap'];

interface TexSwap {
  mat: THREE.Material & Partial<Record<TexKey, THREE.Texture | null>>;
  key: TexKey;
  original: THREE.Texture;
  retro: THREE.Texture;
}
interface FlatMat {
  mat: THREE.MeshStandardMaterial;
  roughness: number;
  metalness: number;
}
interface GrainMat {
  mat: THREE.Material;
  on?: boolean;
  uniforms: { uGrainMap: THREE.IUniform; uGrain: THREE.IUniform; uDeepen: THREE.IUniform };
}
interface ColorSwap {
  mat: THREE.MeshStandardMaterial;
  original: THREE.Color;
  retro: THREE.Color;
}
type ShaderHook = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }) => void;

export class RetroLook {
  public enabled = false;

  /** This frame's picture, copied off the canvas. */
  private frame: THREE.FramebufferTexture;
  private readonly bloomA: THREE.WebGLRenderTarget;
  private readonly bloomB: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly brightMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly outMat: THREE.ShaderMaterial;
  private cssW = 1;
  private cssH = 1;

  private readonly texSwaps: TexSwap[] = [];
  private readonly flatMats: FlatMat[] = [];
  private readonly grainMats: GrainMat[] = [];
  private readonly colorSwaps: ColorSwap[] = [];
  private readonly grainTex = makeGrainTexture();
  /** Shared by every patched material: (mist strength, ground height under the camera, mist depth in metres, camera height). */
  private readonly mist: THREE.IUniform = { value: new THREE.Vector4(0, 0, 4.5, 0) };
  private readonly seenMats = new Set<THREE.Material>();
  /** One pixelated copy per source texture, however many materials share it. */
  private readonly pixelated = new Map<THREE.Texture, THREE.Texture>();
  /** Small textures keep their size and only change filter. */
  private readonly filterOnly: { tex: THREE.Texture; mag: THREE.MagnificationTextureFilter; min: THREE.MinificationTextureFilter }[] = [];

  /** `basePixelRatio` is the pixel ratio of the standard look, restored when this one is switched off. */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly basePixelRatio: number
  ) {
    const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.bloomA = new THREE.WebGLRenderTarget(160, 120, opts);
    this.bloomB = new THREE.WebGLRenderTarget(160, 120, opts);
    this.frame = this.makeFrame(640, 480);

    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    // Display colour in, display colour out: none of these passes tone-map or convert colour space
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.brightMat = pass(BRIGHT_FRAG, { tScene: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0.66 } });
    this.blurMat = pass(BLUR_FRAG, { tScene: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.2 } });
    this.outMat = pass(OUTPUT_FRAG, {
      tScene: { value: this.frame },
      tBloom: { value: this.bloomA.texture },
      uBloom: { value: 0.45 },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
      uLift: { value: new THREE.Vector3(0, 0, 0) },
      uSaturation: { value: 1.04 },
      uContrast: { value: 1.0 },
      uVignette: { value: 0.2 },
    });
    this.quad = new THREE.Mesh(tri, this.outMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  private makeFrame(w: number, h: number): THREE.FramebufferTexture {
    const t = new THREE.FramebufferTexture(w, h);
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    return t;
  }

  /** The colour grade and glow for the time of day (SkyAndLighting has one per preset). */
  setGrade(g: RetroGrade) {
    const u = this.outMat.uniforms;
    (u.uGain.value as THREE.Vector3).set(g.gain[0], g.gain[1], g.gain[2]);
    (u.uLift.value as THREE.Vector3).set(g.lift[0], g.lift[1], g.lift[2]);
    u.uSaturation.value = g.saturation;
    u.uContrast.value = g.contrast;
    u.uVignette.value = g.vignette;
    u.uBloom.value = g.bloom;
    this.brightMat.uniforms.uThreshold.value = g.bloomThreshold;
  }

  /** Ground mist for this frame: its strength (0 for none), the height of the ground under the camera, and the camera's own height. */
  setMist(strength: number, groundY: number, cameraY: number) {
    (this.mist.value as THREE.Vector4).set(strength, groundY, 4.5, cameraY);
  }

  /** Call after the renderer is resized (and it is called when the look is switched). */
  setSize(cssW: number, cssH: number) {
    this.cssW = cssW;
    this.cssH = cssH;
    if (!this.enabled) return;
    // The short side of the canvas becomes about 480 pixels, never more than the standard look would draw
    const ratio = Math.min(this.basePixelRatio, 480 / Math.max(1, Math.min(cssW, cssH)));
    this.renderer.setPixelRatio(ratio);
    const buf = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(2, buf.x);
    const h = Math.max(2, buf.y);
    if (this.frame.image.width !== w || this.frame.image.height !== h) {
      this.frame.dispose();
      this.frame = this.makeFrame(w, h);
      this.outMat.uniforms.tScene.value = this.frame;
    }
    this.bloomA.setSize(Math.max(2, Math.round(w / 4)), Math.max(2, Math.round(h / 4)));
    this.bloomB.setSize(Math.max(2, Math.round(w / 4)), Math.max(2, Math.round(h / 4)));
  }

  /**
   * Find the materials and textures under `root` that the look restyles. Call it again after
   * adding new objects to the scene; anything already seen is skipped. `grain` says where the
   * grain on untextured surfaces is anchored: 'world' for things that never move (so it lines up
   * across neighbouring meshes), 'object' for things that do (so it travels with them).
   */
  adopt(root: THREE.Object3D, grain: GrainSpace = 'world') {
    root.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m || (obj as THREE.Sprite).isSprite) return; // sprites are the building signs: their lettering stays crisp
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (this.seenMats.has(mat)) continue;
        this.seenMats.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        const lit = std.isMeshStandardMaterial || (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial;
        const spec = mat.userData.grain as GrainSpec | false | undefined;
        if (std.isMeshStandardMaterial) {
          this.flatMats.push({ mat: std, roughness: std.roughness, metalness: std.metalness });
          if (typeof std.userData.retroColor === 'string') {
            this.colorSwaps.push({ mat: std, original: std.color.clone(), retro: new THREE.Color(std.userData.retroColor) });
          }
        }
        // Grain goes on every solid standard surface (not see-through or glowing ones: beams, markers,
        // bulbs), and on any other lit material that asks for it
        const glowing = std.isMeshStandardMaterial && !std.emissiveMap && std.emissiveIntensity > 0.5 && std.emissive.getHex() !== 0;
        const solid = std.isMeshStandardMaterial && !std.transparent && !glowing;
        if (lit && grain !== 'none' && spec !== false && (solid || spec)) {
          const g = spec || (std.map ? GRAIN_TEXTURED : GRAIN_PLAIN);
          this.grainMats.push({
            mat,
            uniforms: {
              uGrainMap: { value: this.grainTex },
              uGrain: { value: new THREE.Vector3(1 / g.tile, g.amp, grain === 'world' ? 1 : 0) },
              uDeepen: { value: g.deepen ?? 1 },
            },
          });
        }
        for (const key of TEX_KEYS) {
          const tex = (mat as TexSwap['mat'])[key];
          if (!tex || !(tex as THREE.Texture).isTexture) continue;
          const retro = this.pixelate(tex);
          if (retro) this.texSwaps.push({ mat: mat as TexSwap['mat'], key, original: tex, retro });
        }
      }
    });
    if (this.enabled) this.apply(true);
  }

  /** A quarter-size, nearest-neighbour copy of a canvas texture (null when the texture only needs its filter changed). */
  private pixelate(tex: THREE.Texture): THREE.Texture | null {
    const cached = this.pixelated.get(tex);
    if (cached) return cached;
    const img = tex.image as HTMLCanvasElement | HTMLImageElement | undefined;
    const w = img?.width ?? 0;
    const h = img?.height ?? 0;
    const small = Math.max(w, h) <= 96 || tex.userData.keepSize;
    if (!img || !w || !h || small || typeof document === 'undefined') {
      if (!this.filterOnly.some((f) => f.tex === tex)) this.filterOnly.push({ tex, mag: tex.magFilter, min: tex.minFilter });
      return null;
    }
    const factor = Math.max(w, h) >= 512 ? 4 : 2;
    const tw = Math.max(16, Math.round(w / factor));
    const th = Math.max(16, Math.round(h / factor));
    // Halve in steps so every source pixel counts (one big drawImage would skip most of them)
    let src: HTMLCanvasElement | HTMLImageElement = img;
    let cw = w;
    let ch = h;
    while (cw > tw || ch > th) {
      cw = Math.max(tw, Math.round(cw / 2));
      ch = Math.max(th, Math.round(ch / 2));
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const g = c.getContext('2d')!;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, cw, ch);
      src = c;
    }
    // A texture can ask to be re-toned for this look: `texture.userData.retroTone = { contrast, tint }`
    // pulls its colours toward their average (softer joints and seams) and multiplies by a tint
    const tone = tex.userData.retroTone as { contrast?: number; tint?: [number, number, number] } | undefined;
    if (tone) {
      if (src === img) {
        const c = document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        c.getContext('2d')!.drawImage(img, 0, 0, cw, ch);
        src = c;
      }
      const g = (src as HTMLCanvasElement).getContext('2d')!;
      const px = g.getImageData(0, 0, cw, ch);
      const d = px.data;
      const mean = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) mean[k] += d[i + k];
      for (let k = 0; k < 3; k++) mean[k] /= d.length / 4;
      const k0 = tone.contrast ?? 1;
      const tint = tone.tint ?? [1, 1, 1];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, (mean[k] + (d[i + k] - mean[k]) * k0) * tint[k]));
      g.putImageData(px, 0, 0);
    }
    const out = new THREE.CanvasTexture(src as HTMLCanvasElement);
    out.wrapS = tex.wrapS;
    out.wrapT = tex.wrapT;
    out.repeat.copy(tex.repeat);
    out.offset.copy(tex.offset);
    out.center.copy(tex.center);
    out.rotation = tex.rotation;
    out.flipY = tex.flipY;
    out.colorSpace = tex.colorSpace;
    out.magFilter = THREE.NearestFilter;
    out.minFilter = THREE.NearestMipmapLinearFilter;
    out.anisotropy = 1;
    this.pixelated.set(tex, out);
    return out;
  }

  setEnabled(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    this.apply(on);
    if (on) this.setSize(this.cssW, this.cssH);
    else this.renderer.setPixelRatio(this.basePixelRatio);
  }

  private apply(on: boolean) {
    for (const s of this.texSwaps) s.mat[s.key] = on ? s.retro : s.original;
    for (const f of this.filterOnly) {
      const mag = on ? THREE.NearestFilter : f.mag;
      const min = on ? (f.tex.generateMipmaps ? THREE.NearestMipmapLinearFilter : THREE.NearestFilter) : f.min;
      if (f.tex.magFilter !== mag || f.tex.minFilter !== min) {
        f.tex.magFilter = mag;
        f.tex.minFilter = min;
        f.tex.needsUpdate = true;
      }
    }
    // Flat, diffuse-only shading: no glints off glass or metal
    for (const f of this.flatMats) {
      f.mat.roughness = on ? 1 : f.roughness;
      f.mat.metalness = on ? 0 : f.metalness;
    }
    for (const c of this.colorSwaps) c.mat.color.copy(on ? c.retro : c.original);
    // Grain: a small addition to the stock shader while the look is on; the stock shader again when it is off
    for (const g of this.grainMats) {
      // The stock hooks live on the prototype; an own property overrides them and deleting it restores them
      const mat = g.mat as unknown as { onBeforeCompile?: ShaderHook; customProgramCacheKey?: () => string; needsUpdate: boolean };
      const { baseHook: base, baseKey } = g.mat as unknown as { baseHook?: ShaderHook; baseKey?: string }; // painted ground and leaves have hooks of their own
      if (on === (g.on ?? false)) continue;
      g.on = on;
      if (on) {
        mat.onBeforeCompile = (shader) => {
          base?.(shader);
          const mark = shader.fragmentShader.includes('/*ground-end*/') ? '/*ground-end*/' : '#include <color_fragment>';
          shader.uniforms.uGrainMap = g.uniforms.uGrainMap;
          shader.uniforms.uGrain = g.uniforms.uGrain;
          shader.uniforms.uDeepen = g.uniforms.uDeepen;
          shader.uniforms.uMist = this.mist;
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vGrainPos;\nvarying float vMistY;\nuniform vec3 uGrain;')
            .replace('#include <project_vertex>', GRAIN_VERT + '\n#include <project_vertex>');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vGrainPos;\nvarying float vMistY;\nuniform sampler2D uGrainMap;\nuniform vec3 uGrain;\nuniform float uDeepen;\nuniform vec4 uMist;')
            // After the texture and the vertex colours, so the grain and the deepening act on the finished surface colour
            .replace(mark, (mark[0] === '#' ? mark + '\n' : '') + GRAIN_FRAG)
            .replace('#include <fog_fragment>', MIST_FOG_FRAG);
        };
        // Every grained material shares one program (its tile size and strength are uniforms)
        mat.customProgramCacheKey = () => `retro-grain-${baseKey ?? ''}`;
      } else {
        if (base) {
          mat.onBeforeCompile = base;
          mat.customProgramCacheKey = () => baseKey ?? '';
        } else {
          delete mat.onBeforeCompile;
          delete mat.customProgramCacheKey;
        }
      }
      mat.needsUpdate = true;
    }
  }

  /** Draw a frame: the scene to the (low-res) canvas, grab it, then redraw it with the glow and the dither. */
  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(null);
    r.render(scene, camera);
    r.copyFramebufferToTexture(this.frame);

    const bt = this.brightMat.uniforms;
    bt.tScene.value = this.frame;
    (bt.uTexel.value as THREE.Vector2).set(1 / this.frame.image.width, 1 / this.frame.image.height);
    this.quad.material = this.brightMat;
    r.setRenderTarget(this.bloomA);
    r.render(this.quadScene, this.quadCam);

    const bl = this.blurMat.uniforms;
    (bl.uTexel.value as THREE.Vector2).set(1 / this.bloomA.width, 1 / this.bloomA.height);
    this.quad.material = this.blurMat;
    bl.tScene.value = this.bloomA.texture;
    bl.uRadius.value = 1.3;
    r.setRenderTarget(this.bloomB);
    r.render(this.quadScene, this.quadCam);
    bl.tScene.value = this.bloomB.texture;
    bl.uRadius.value = 2.8;
    r.setRenderTarget(this.bloomA);
    r.render(this.quadScene, this.quadCam);

    this.quad.material = this.outMat;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }
}
