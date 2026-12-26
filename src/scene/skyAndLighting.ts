import * as THREE from 'three';
import type { TimePreset } from '../types';

interface LightingConfig {
  zenith: THREE.Color;
  horizon: THREE.Color;
  groundTint: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunDir: THREE.Vector3;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  nightFactor: number;
  exposure: number;
}

const PRESETS: Record<TimePreset, LightingConfig> = {
  golden: {
    zenith: new THREE.Color('#4f7fb8'),
    horizon: new THREE.Color('#f2d3ad'),
    groundTint: new THREE.Color('#9e795e'),
    sunColor: new THREE.Color('#ffd394'),
    sunIntensity: 5.6,
    sunDir: new THREE.Vector3(-0.68, 0.36, 0.63).normalize(),
    hemiSky: new THREE.Color('#a8c9f0'),
    hemiGround: new THREE.Color('#755c42'),
    hemiIntensity: 0.55,
    fogColor: new THREE.Color('#e2cbb0'),
    fogNear: 240,
    fogFar: 980,
    nightFactor: 0.22,
    exposure: 1.08,
  },
  day: {
    zenith: new THREE.Color('#3f7cc4'),
    horizon: new THREE.Color('#cfe2f1'),
    groundTint: new THREE.Color('#7a9476'),
    sunColor: new THREE.Color('#fff9eb'),
    sunIntensity: 5.2,
    sunDir: new THREE.Vector3(0.42, 0.78, 0.46).normalize(),
    hemiSky: new THREE.Color('#bfe0ff'),
    hemiGround: new THREE.Color('#8f8270'),
    hemiIntensity: 0.62,
    fogColor: new THREE.Color('#c3d8e8'),
    fogNear: 280,
    fogFar: 1120,
    nightFactor: 0.0,
    exposure: 1.04,
  },
  morning: {
    zenith: new THREE.Color('#4a7cb8'),
    horizon: new THREE.Color('#f0d6c8'),
    groundTint: new THREE.Color('#7d8b8c'),
    sunColor: new THREE.Color('#ffe0bd'),
    sunIntensity: 4.6,
    sunDir: new THREE.Vector3(0.75, 0.32, -0.57).normalize(),
    hemiSky: new THREE.Color('#c8daf2'),
    hemiGround: new THREE.Color('#857d72'),
    hemiIntensity: 0.6,
    fogColor: new THREE.Color('#dfd3cd'),
    fogNear: 210,
    fogFar: 860,
    nightFactor: 0.12,
    exposure: 1.04,
  },
  night: {
    zenith: new THREE.Color('#071126'),
    horizon: new THREE.Color('#192d4f'),
    groundTint: new THREE.Color('#0e1726'),
    sunColor: new THREE.Color('#8cb5ff'),
    sunIntensity: 0.62,
    sunDir: new THREE.Vector3(0.35, 0.72, -0.60).normalize(),
    hemiSky: new THREE.Color('#5c79a8'),
    hemiGround: new THREE.Color('#3a3f4a'),
    hemiIntensity: 1.7,
    fogColor: new THREE.Color('#12203b'),
    fogNear: 150,
    fogFar: 680,
    nightFactor: 1.0,
    exposure: 1.12,
  },
};

// The PS2 look's tone curve (three.js's CustomToneMapping slot, which nothing else uses): colours
// are shown exactly as lit up to about three-quarters brightness, then each channel eases into
// white on its own, the way an overexposed video frame does. No filmic contrast, no extra saturation.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    color *= toneMappingExposure;
    vec3 over = max( color - 0.55, 0.0 );
    return min( color, vec3( 0.55 ) ) + 0.45 * ( 1.0 - exp( - over / 0.45 ) );
  }`
);

/** One soft cumulus, flat-bottomed and brighter on top. */
function cloudTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 216;
  const g = c.getContext('2d')!;
  let s = 311 + seed * 97;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 170; i++) {
    const t = rnd() * 2 - 1;
    const lift = Math.pow(1 - t * t, 0.8);
    const up = rnd();
    const x = 256 + t * 190, y = 158 - up * lift * 96, r = 16 + rnd() * 34 * (0.5 + lift * 0.6);
    const v = Math.round(214 + 41 * Math.min(1, up * 1.3));
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${v},${v + (255 - v) * 0.3},${Math.min(255, v + 10)},0.30)`);
    grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** If a future three.js words that slot differently, fall back to its plain clip (same colours, no shoulder). */
const RETRO_TONE_MAPPING = THREE.ShaderChunk.tonemapping_pars_fragment.includes('exp( - over / 0.45 )') ? THREE.CustomToneMapping : THREE.LinearToneMapping;

/** Colour grade applied by the PS2 look's last pass (display colour in, display colour out). */
export interface RetroGrade {
  gain: [number, number, number];
  lift: [number, number, number];
  saturation: number;
  contrast: number;
  vignette: number;
  /** How much of the glow is added back, and how bright a pixel must be to glow. */
  bloom: number;
  bloomThreshold: number;
}

/**
 * The PS2 look has its own light for each time of day. The golden-hour and night numbers are the
 * ones the "how Olin must feel like" film was rendered with (its sky gradient, sun, ambient, haze
 * and grade), converted from the film's display-space lighting to three.js's linear lights. Day and
 * morning follow the same recipe: a pale hazy sky, warm sun, lavender shade, close warm haze.
 */
interface RetroLighting {
  /** Sky gradient stops: [elevation in degrees, r, g, b], display colour, horizon haze to zenith. */
  sky: [number, number, number, number][];
  sunDir: THREE.Vector3;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** Haze colour (display) and density of the squared-exponential fog. */
  fog: [number, number, number];
  fogDensity: number;
  /** Ground mist: how much thicker the haze is in the first few metres above the ground. */
  mist: number;
  /** Wide glow around the sun: colour, tightness, strength, and how fast it fades with height. */
  glow: [number, number, number];
  glowPower: number;
  glowAmount: number;
  glowFalloff: number;
  /** Thin painted cloud streaks: colour and how much of them shows. */
  cloud: [number, number, number];
  cloudAmount: number;
  /** How strongly lit windows show, 0 (off) to about 1.3 (night). */
  windowGlow: number;
  grade: RetroGrade;
}

const RETRO: Record<TimePreset, RetroLighting> = {
  golden: {
    sky: [
      [-12, 0.78, 0.68, 0.62],
      [0, 0.98, 0.85, 0.71],
      [4, 0.96, 0.84, 0.75],
      [10, 0.91, 0.81, 0.79],
      [25, 0.79, 0.76, 0.83],
      [90, 0.6, 0.64, 0.82],
    ],
    sunDir: new THREE.Vector3(-0.8, 0.32, 0.55).normalize(),
    sunColor: '#ffdfb3',
    sunIntensity: 6.6,
    hemiSky: '#d4d9ff',
    hemiGround: '#c4997a',
    hemiIntensity: 0.93,
    fog: [0.9, 0.78, 0.69],
    fogDensity: 0.0105,
    mist: 1.0,
    glow: [1.0, 0.62, 0.28],
    glowPower: 2.5,
    glowAmount: 0.55,
    glowFalloff: 2.2,
    cloud: [1.0, 0.9, 0.84],
    cloudAmount: 0.3,
    windowGlow: 0.6,
    grade: { gain: [1.04, 1.0, 0.95], lift: [0.028, 0.02, 0.014], saturation: 1.06, contrast: 1.0, vignette: 0.2, bloom: 0.5, bloomThreshold: 0.78 },
  },
  day: {
    sky: [
      [-12, 0.7, 0.74, 0.76],
      [0, 0.86, 0.88, 0.88],
      [5, 0.78, 0.85, 0.92],
      [14, 0.62, 0.76, 0.93],
      [35, 0.44, 0.62, 0.9],
      [90, 0.3, 0.48, 0.82],
    ],
    sunDir: new THREE.Vector3(0.42, 0.78, 0.46).normalize(),
    sunColor: '#fff1b8',
    sunIntensity: 2.9,
    hemiSky: '#c7d6ff',
    hemiGround: '#ab9d87',
    hemiIntensity: 1.52,
    fog: [0.8, 0.84, 0.87],
    fogDensity: 0.0062,
    mist: 0.5,
    glow: [1.0, 0.95, 0.8],
    glowPower: 6.0,
    glowAmount: 0.3,
    glowFalloff: 0.6,
    cloud: [1.0, 1.0, 1.0],
    cloudAmount: 0.45,
    windowGlow: 0.14,
    grade: { gain: [1.02, 1.0, 0.97], lift: [0.008, 0.006, 0.004], saturation: 1.0, contrast: 1.03, vignette: 0.18, bloom: 0.3, bloomThreshold: 0.86 },
  },
  morning: {
    sky: [
      [-12, 0.68, 0.64, 0.66],
      [0, 0.96, 0.84, 0.76],
      [4, 0.93, 0.82, 0.8],
      [10, 0.8, 0.78, 0.86],
      [25, 0.58, 0.68, 0.88],
      [90, 0.36, 0.5, 0.8],
    ],
    sunDir: new THREE.Vector3(0.75, 0.32, -0.57).normalize(),
    sunColor: '#ffe7c4',
    sunIntensity: 6.0,
    hemiSky: '#d6daff',
    hemiGround: '#bea28f',
    hemiIntensity: 0.97,
    fog: [0.87, 0.8, 0.78],
    fogDensity: 0.0105,
    mist: 1.4,
    glow: [1.0, 0.76, 0.52],
    glowPower: 2.5,
    glowAmount: 0.45,
    glowFalloff: 2.2,
    cloud: [1.0, 0.94, 0.9],
    cloudAmount: 0.35,
    windowGlow: 0.34,
    grade: { gain: [1.02, 1.0, 0.98], lift: [0.024, 0.02, 0.018], saturation: 1.02, contrast: 1.0, vignette: 0.2, bloom: 0.45, bloomThreshold: 0.8 },
  },
  night: {
    sky: [
      [-12, 0.24, 0.24, 0.36],
      [0, 0.46, 0.42, 0.58],
      [3, 0.42, 0.4, 0.6],
      [10, 0.33, 0.35, 0.58],
      [30, 0.24, 0.27, 0.52],
      [90, 0.13, 0.16, 0.38],
    ],
    sunDir: new THREE.Vector3(0.35, 0.72, -0.6).normalize(),
    sunColor: '#a1b3ff',
    sunIntensity: 0.26,
    hemiSky: '#aab9ff',
    hemiGround: '#7c769b',
    hemiIntensity: 0.95,
    fog: [0.42, 0.42, 0.55],
    fogDensity: 0.0125,
    mist: 3.0,
    glow: [0.3, 0.22, 0.3],
    glowPower: 5.0,
    glowAmount: 0.0,
    glowFalloff: 7.0,
    cloud: [0.3, 0.33, 0.52],
    cloudAmount: 0.3,
    windowGlow: 1.25,
    grade: { gain: [0.98, 1.0, 1.06], lift: [0.008, 0.01, 0.022], saturation: 1.05, contrast: 1.04, vignette: 0.22, bloom: 1.1, bloomThreshold: 0.5 },
  },
};

/** No grade: used indoors and whenever the PS2 look has nothing to say. */
const NEUTRAL_GRADE: RetroGrade = { gain: [1, 1, 1], lift: [0, 0, 0], saturation: 1.04, contrast: 1.0, vignette: 0.2, bloom: 0.4, bloomThreshold: 0.8 };

export class SkyAndLighting {
  public readonly sun: THREE.DirectionalLight;
  public readonly fillLight: THREE.DirectionalLight;
  public readonly hemi: THREE.HemisphereLight;
  public readonly skyMesh: THREE.Mesh;
  public readonly cloudsGroup: THREE.Group;
  public readonly starsPoints: THREE.Points;
  public nightFactor = 0.22;
  /** The preset in effect, so the look can be re-applied when a style or the indoor state changes. */
  public preset: TimePreset = 'golden';
  /** PS2 look only: how strongly lit windows show (0 when the standard look is on). */
  public windowGlow = 0;
  /** PS2 look only: the colour grade for the time of day in effect. */
  public grade: RetroGrade = NEUTRAL_GRADE;
  /** PS2 look only: strength of the ground mist (0 indoors and in the standard look). */
  public mist = 0;
  /** The standard look's shadow-map size (set by main.ts before the first frame; smaller on phones). */
  private shadowSize = 0;
  private retro = false;
  private indoor = false;
  private sunDir = new THREE.Vector3();
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envScene = new THREE.Scene();
  private readonly envUniforms: Record<string, THREE.IUniform>;
  private envRT: THREE.WebGLRenderTarget | null = null;
  /** One fog object per look, so changing the time of day never makes materials recompile. */
  private readonly fogLinear = new THREE.Fog('#ffffff', 100, 1000);
  private readonly fogHaze = new THREE.FogExp2('#ffffff', 0.008);
  private hazeDensity = 0.008;
  private skyUniforms: Record<string, THREE.IUniform>;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;

    // Hemisphere ambient bounce
    this.hemi = new THREE.HemisphereLight('#a8c9f0', '#755c42', 0.92);
    scene.add(this.hemi);

    // Primary Sun / Moon directional light with crisp shadows following the player
    this.sun = new THREE.DirectionalLight('#ffd394', 2.65);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 480;
    const d = 125;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.025;
    scene.add(this.sun);
    scene.add(this.sun.target);

    // Soft cool sky bounce fill opposite the sun so shaded brick & mullions show crisp relief
    this.fillLight = new THREE.DirectionalLight('#b9d6f8', 0.34);
    this.fillLight.castShadow = false;
    scene.add(this.fillLight);

    // Lightweight offscreen sky dome for PMREM environment reflections on glass & metal
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    this.envUniforms = {
      uZenith: { value: new THREE.Color('#5682b8') },
      uHorizon: { value: new THREE.Color('#f5d2a6') },
      uGround: { value: new THREE.Color('#755c42') },
      uSunDir: { value: new THREE.Vector3(-0.68, 0.36, 0.63).normalize() },
      uSunColor: { value: new THREE.Color('#ffd394') },
    };
    const envDome = new THREE.Mesh(
      new THREE.SphereGeometry(40, 20, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: this.envUniforms,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uZenith;
          uniform vec3 uHorizon;
          uniform vec3 uGround;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          varying vec3 vDir;
          void main() {
            vec3 dir = normalize(vDir);
            vec3 col = dir.y >= 0.0
              ? mix(uHorizon, uZenith, pow(clamp(dir.y, 0.0, 1.0), 0.55))
              : mix(uHorizon, uGround, pow(clamp(-dir.y, 0.0, 1.0), 0.45));
            float sd = max(dot(dir, normalize(uSunDir)), 0.0);
            col += uSunColor * pow(sd, 24.0) * 0.7;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.envScene.add(envDome);

    // Custom atmospheric gradient Sky Dome
    this.skyUniforms = {
      uZenith: { value: new THREE.Color('#2c6bb0') },
      uHorizon: { value: new THREE.Color('#f7c68c') },
      uGround: { value: new THREE.Color('#9e795e') },
      uSunDir: { value: new THREE.Vector3(-0.68, 0.36, 0.63).normalize() },
      uSunColor: { value: new THREE.Color('#ffe1aa') },
      uNight: { value: 0.22 },
      // PS2 look: a six-stop gradient by elevation, a wide sun glow, and thin painted cloud streaks
      uRetro: { value: 0 },
      uStops: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
      uGlowColor: { value: new THREE.Vector3() },
      uGlowParams: { value: new THREE.Vector3(2.5, 0.5, 2.2) },
      uCloudColor: { value: new THREE.Vector3(1, 1, 1) },
      uCloudAmount: { value: 0 },
      uTime: { value: 0 },
    };

    const skyGeo = new THREE.SphereGeometry(1450, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uNight;
        uniform float uRetro;
        uniform vec4 uStops[6];
        uniform vec3 uGlowColor;
        uniform vec3 uGlowParams;
        uniform vec3 uCloudColor;
        uniform float uCloudAmount;
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
        }

        float billow(vec2 p) {
          float v = 0.0, a = 0.52;
          for (int i = 0; i < 5; i++) {
            v += a * vnoise(p);
            p = mat2(1.6, 1.2, -1.2, 1.6) * p + 1.7;
            a *= 0.5;
          }
          return v;
        }

        // The PS2 look's sky: colours are display values, written straight to the screen
        vec3 retroSky(vec3 dir) {
          float el = degrees(asin(clamp(dir.y, -1.0, 1.0)));
          vec3 col = uStops[0].xyz;
          for (int i = 0; i < 5; i++) {
            float t = clamp((el - uStops[i].w) / max(uStops[i + 1].w - uStops[i].w, 0.001), 0.0, 1.0);
            col = mix(col, uStops[i + 1].xyz, t);
          }
          if (dir.y > 0.0 && uCloudAmount > 0.0) {
            // Streaks on a flat cloud deck, stretched east-west, drifting slowly
            vec2 cp = dir.xz / (dir.y + 0.16);
            vec2 q = cp * vec2(0.42, 1.5) + vec2(uTime * 0.006, 0.0);
            float n = 0.55 * vnoise(q) + 0.3 * vnoise(q * 2.3 + 7.1) + 0.15 * vnoise(q * 5.1 + 3.7);
            float a = smoothstep(0.5, 0.82, n) * smoothstep(0.03, 0.2, dir.y) * uCloudAmount;
            col = mix(col, uCloudColor, a);
          }
          float sd = max(dot(dir, normalize(uSunDir)), 0.0);
          float elr = max(radians(el), 0.0);
          col += uGlowColor * (uGlowParams.y * pow(sd, uGlowParams.x) * exp(-elr * uGlowParams.z));
          // A soft sun or moon disc for the glow pass to pick up
          col += uSunColor * smoothstep(0.9978, 0.9992, sd) * (1.0 - uNight * 0.45);
          return col;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          if (uRetro > 0.5) {
            gl_FragColor = vec4(retroSky(dir), 1.0);
            return;
          }
          float h = dir.y;
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.52))
            : mix(uHorizon, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));

          // Soft atmospheric horizon scattering & faint high cirrus cloud wisps
          if (h > 0.0) {
            float scatter = exp(-h * 5.8) * (1.0 - uNight * 0.65);
            col = mix(col, mix(uHorizon, uSunColor, 0.25), scatter * 0.38);
            vec2 cp = dir.xz / (h + 0.18);
            vec2 cq = cp * vec2(0.36, 1.25) + vec2(uTime * 0.0035, 0.0);
            float cn = 0.55 * vnoise(cq) + 0.3 * vnoise(cq * 2.4 + 5.2) + 0.15 * vnoise(cq * 5.3 + 2.1);
            float wisp = smoothstep(0.54, 0.88, cn) * smoothstep(0.05, 0.28, h) * (1.0 - uNight * 0.8);
            col = mix(col, mix(vec3(1.0), uSunColor, 0.22), wisp * 0.22);
            // Fair-weather cumulus: billows on a flat deck, bright on the sun's side and grey underneath
            vec2 cc = dir.xz / (h + 0.09) * 0.95 + vec2(uTime * 0.0045, 3.7);
            float dens = billow(cc), cover = smoothstep(0.53, 0.70, dens) * smoothstep(0.035, 0.16, h);
            if (cover > 0.001) {
              float toSun = billow(cc + normalize(uSunDir.xz + 0.001) * 0.16);
              float lit = clamp(0.62 + (dens - toSun) * 3.4, 0.0, 1.0), core = smoothstep(0.6, 0.86, dens);
              vec3 shade = mix(uHorizon, uZenith, 0.35) * 0.95 + 0.12 * (1.0 - uNight);
              vec3 top = mix(vec3(1.0), uSunColor, 0.45) * mix(1.75, 0.10, uNight);
              vec3 puff = mix(shade * mix(1.0, 0.5, uNight), top, lit * (1.0 - 0.45 * core));
              col = mix(col, mix(puff, uHorizon, exp(-h * 9.0) * 0.7), cover * 0.94);
            }
          }

          // Sun / Moon glow & crisp disc
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float halo = (pow(sunDot, 12.0) * 0.22 + pow(sunDot, 180.0) * 0.6) * (1.0 - uNight * 0.65);
          float disc = smoothstep(0.99985, 0.99995, sunDot) * mix(18.0, 1.4, uNight);
          col += uSunColor * (halo + disc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    // Soft drifting cumulus: a few painted clouds on cards that always face the camera
    this.cloudsGroup = new THREE.Group();
    const cloudMats = [0, 1, 2, 3].map(
      (k) => new THREE.SpriteMaterial({ map: cloudTexture(k), transparent: true, opacity: 0.82, depthWrite: false, fog: false })
    );
    for (let i = 0; i < 22; i++) {
      const cloud = new THREE.Sprite(cloudMats[i % 4]);
      const angle = (i / 22) * Math.PI * 2 + (i % 3) * 0.25;
      const dist = 420 + ((i * 53) % 540);
      const w = 150 + ((i * 37) % 130);
      cloud.position.set(Math.cos(angle) * dist, 190 + (i % 5) * 34, Math.sin(angle) * dist);
      cloud.scale.set(w, w * 0.42, 1);
      cloud.userData.speed = 1.4 + (i % 4) * 0.45;
      this.cloudsGroup.add(cloud);
    }
    scene.add(this.cloudsGroup);

    // Night stars
    const starPositions = new Float32Array(700 * 3);
    for (let i = 0; i < 700; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.12 + Math.random() * 0.88);
      const r = 1280;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: '#e8f1ff',
      size: 4.5,
      transparent: true,
      opacity: 0.0,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.starsPoints = new THREE.Points(starGeo, starMat);
    scene.add(this.starsPoints);

    this.setPreset('golden');
  }

  /**
   * PS2 look: its own sun, ambient, sky gradient and close haze for each time of day (see RETRO),
   * and colours shown as authored rather than through the filmic curve.
   */
  setRetro(on: boolean) {
    if (on === this.retro) return;
    this.retro = on;
    // Soft-edged shadows: with this filter the edge is as wide as a shadow-map texel, so the PS2 look halves the map
    if (!this.shadowSize) this.shadowSize = this.sun.shadow.mapSize.x;
    const size = on ? Math.min(1024, this.shadowSize) : this.shadowSize;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.setPreset(this.preset);
  }

  /**
   * Indoors (the Shop): no sun, no fog, even workshop lighting. The outdoor preset is kept, so
   * stepping back outside returns to the same time of day.
   */
  setIndoor(on: boolean) {
    if (on === this.indoor) return;
    this.indoor = on;
    this.skyMesh.visible = !on;
    this.starsPoints.visible = !on;
    this.setPreset(this.preset);
  }

  setPreset(preset: TimePreset) {
    const cfg = PRESETS[preset];
    this.preset = preset;
    this.nightFactor = cfg.nightFactor;
    this.sunDir.copy(cfg.sunDir);

    this.sun.color.copy(cfg.sunColor);
    this.sun.intensity = cfg.sunIntensity;
    this.hemi.color.copy(cfg.hemiSky);
    this.hemi.groundColor.copy(cfg.hemiGround);
    this.hemi.intensity = cfg.hemiIntensity;

    // The standard look keeps the filmic curve; the PS2 look shows colours as authored, with a soft shoulder
    this.renderer.toneMapping = this.retro ? RETRO_TONE_MAPPING : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.retro ? 1.0 : cfg.exposure;
    this.fogLinear.color.copy(cfg.fogColor);
    this.fogLinear.near = cfg.fogNear;
    this.fogLinear.far = cfg.fogFar;
    this.scene.fog = this.retro ? this.fogHaze : this.fogLinear;
    // Both looks paint their clouds in the sky itself
    this.cloudsGroup.visible = false;
    this.windowGlow = 0;
    this.grade = NEUTRAL_GRADE;
    this.mist = 0;

    const u = this.skyUniforms;
    u.uRetro.value = this.retro ? 1 : 0;
    if (this.retro) {
      const r = RETRO[preset];
      this.sunDir.copy(r.sunDir);
      this.sun.color.set(r.sunColor);
      this.sun.intensity = r.sunIntensity;
      this.hemi.color.set(r.hemiSky);
      this.hemi.groundColor.set(r.hemiGround);
      this.hemi.intensity = r.hemiIntensity;
      this.fogHaze.color.setRGB(r.fog[0], r.fog[1], r.fog[2], THREE.SRGBColorSpace);
      this.hazeDensity = r.fogDensity;
      this.fogHaze.density = r.fogDensity;
      this.windowGlow = r.windowGlow;
      this.grade = r.grade;
      this.mist = r.mist;
      (u.uStops.value as THREE.Vector4[]).forEach((v, i) => {
        const st = r.sky[Math.min(i, r.sky.length - 1)];
        v.set(st[1], st[2], st[3], st[0]);
      });
      (u.uGlowColor.value as THREE.Vector3).set(r.glow[0], r.glow[1], r.glow[2]);
      (u.uGlowParams.value as THREE.Vector3).set(r.glowPower, r.glowAmount, r.glowFalloff);
      (u.uCloudColor.value as THREE.Vector3).set(r.cloud[0], r.cloud[1], r.cloud[2]);
      u.uCloudAmount.value = r.cloudAmount;
    }

    if (this.indoor) {
      // Fluorescent shop light: white from above, warm bounce off the floor, nothing from the sun
      this.sun.intensity = 0;
      this.hemi.color.set('#fff6e6');
      this.hemi.groundColor.set('#b9a892');
      this.hemi.intensity = this.retro ? 2.6 : 2.1;
      this.fogLinear.color.set('#d9d2c4');
      this.fogLinear.near = 80;
      this.fogLinear.far = 600;
      this.fogHaze.color.set('#d9d2c4');
      this.hazeDensity = 0.004;
      this.fogHaze.density = 0.004;
      this.renderer.toneMappingExposure = 1.0;
      this.windowGlow = 0;
      this.grade = NEUTRAL_GRADE;
      this.mist = 0;
    }

    this.skyUniforms.uZenith.value.copy(cfg.zenith);
    this.skyUniforms.uHorizon.value.copy(cfg.horizon);
    this.skyUniforms.uGround.value.copy(cfg.groundTint);
    this.skyUniforms.uSunDir.value.copy(this.sunDir);
    this.skyUniforms.uSunColor.value.copy(cfg.sunColor);
    this.skyUniforms.uNight.value = cfg.nightFactor;

    // Update sky bounce fill light and real PMREM sky environment reflections
    this.fillLight.position.set(-this.sunDir.x * 160, Math.max(45, this.sunDir.y * 100), -this.sunDir.z * 160);
    if (this.retro || this.indoor) {
      this.fillLight.intensity = 0;
      this.scene.environment = null;
    } else {
      this.fillLight.color.set(preset === 'night' ? '#49689a' : preset === 'golden' ? '#b8d0f5' : '#c6defa');
      this.fillLight.intensity = preset === 'night' ? 0.35 : 0.2;
      this.envUniforms.uZenith.value.copy(cfg.zenith);
      this.envUniforms.uHorizon.value.copy(cfg.horizon);
      this.envUniforms.uGround.value.copy(cfg.hemiGround);
      this.envUniforms.uSunDir.value.copy(this.sunDir);
      this.envUniforms.uSunColor.value.copy(cfg.sunColor);
      const nextRT = this.pmrem.fromScene(this.envScene, 0.04);
      if (this.envRT) this.envRT.dispose();
      this.envRT = nextRT;
      this.scene.environment = nextRT.texture;
      this.scene.environmentIntensity = preset === 'night' ? 0.7 : 0.72;
    }

    const starMat = this.starsPoints.material as THREE.PointsMaterial;
    starMat.opacity = preset === 'night' ? 0.92 : 0.0;

    // Tint clouds by time of day
    this.cloudsGroup.traverse((obj) => {
      if (obj instanceof THREE.Sprite) {
        const m = obj.material;
        if (preset === 'night') {
          m.color.set('#223454');
          m.opacity = 0.42;
        } else if (preset === 'golden') {
          m.color.set('#ffe4c7');
          m.opacity = 0.85;
        } else if (preset === 'morning') {
          m.color.set('#fff0e8');
          m.opacity = 0.82;
        } else {
          m.color.set('#ffffff');
          m.opacity = 0.88;
        }
      }
    });
  }

  update(dt: number, focusPos: THREE.Vector3, heightAboveGround = 0) {
    this.skyUniforms.uTime.value += dt;
    // The haze lies near the ground: looking down from the drone camera you see through less of it,
    // so it thins with height and the campus can still be read from above
    if (this.retro && !this.indoor) {
      this.fogHaze.density = this.hazeDensity / (1 + Math.max(0, heightAboveGround - 4) / 25);
    }
    // Keep sky dome & stars centered on camera focus
    this.skyMesh.position.set(focusPos.x, 0, focusPos.z);
    this.cloudsGroup.position.set(focusPos.x, 0, focusPos.z);
    this.starsPoints.position.set(focusPos.x, 0, focusPos.z);

    // Move sun shadow frustum smoothly with player (quantized to reduce shadow swimming)
    const qx = Math.round(focusPos.x / 4) * 4;
    const qz = Math.round(focusPos.z / 4) * 4;
    this.sun.target.position.set(qx, focusPos.y, qz);
    this.sun.position.set(
      qx + this.sunDir.x * 220,
      focusPos.y + this.sunDir.y * 220,
      qz + this.sunDir.z * 220
    );

    // Drift clouds gently across Needham sky
    for (const c of this.cloudsGroup.children) {
      c.position.x += (c.userData.speed || 1.5) * dt;
      if (c.position.x > 760) c.position.x = -760;
    }
  }
}
