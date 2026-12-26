import * as THREE from 'three';

/**
 * The standard look's picture pipeline.
 *
 *  1. The scene is drawn once, multisampled, into a high-range picture: a sunlit wall can be brighter than white.
 *  2. Contact shading is worked out from the depth of that picture, at half size: corners, eaves, the foot of a
 *     wall and the ground under a bench get darker, as they do where less of the sky reaches them.
 *  3. What is brighter than white spills a little light around it.
 *  4. The high-range picture is brought down to the screen with a film-like curve, a light grade and a touch of
 *     dither against banding in the sky.
 *
 * If a machine cannot keep up, contact shading is dropped first and then the resolution. The PS2 look does not use
 * any of this.
 */

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const DEPTH = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uClip; // near, far
  uniform vec2 uTan;  // tangent of half the field of view, across and up
  float viewZ(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    return uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x));
  }
  vec3 viewPos(vec2 uv) {
    float z = viewZ(uv);
    return vec3((uv * 2.0 - 1.0) * uTan * z, -z);
  }
`;

const AO_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform vec2 uTexel;
  ${DEPTH}
  const int N = 14;
  void main() {
    vec3 p = viewPos(vUv);
    float dist = -p.z;
    if (dist > 150.0) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
    // The surface's direction, from whichever neighbours lie on the same surface
    vec3 r = viewPos(vUv + vec2(uTexel.x, 0.0)) - p, l = p - viewPos(vUv - vec2(uTexel.x, 0.0));
    vec3 u = viewPos(vUv + vec2(0.0, uTexel.y)) - p, d = p - viewPos(vUv - vec2(0.0, uTexel.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float radius = 1.7;
    vec2 reach = min(vec2(0.22), radius / (dist * uTan) * 0.5);
    float sum = 0.0;
    for (int i = 0; i < N; i++) {
      float t = (float(i) + 0.5) / float(N);
      float a = turn + float(i) * 2.39996;
      vec3 v = viewPos(vUv + vec2(cos(a), sin(a)) * reach * t * t) - p;
      float len = length(v);
      sum += max(0.0, dot(n, v) / (len + 0.001) - 0.09 - dist * 0.0011) * smoothstep(radius * 1.3, radius * 0.35, len);
    }
    float ao = clamp(1.0 - sum * 2.6 / float(N), 0.0, 1.0);
    gl_FragColor = vec4(mix(ao, 1.0, smoothstep(80.0, 150.0, dist)), dist, 0.0, 1.0);
  }
`;

const MAX_PIXELS = 4e6;

/** Smooths the grain of the contact shading without smearing it across edges. */
const AO_BLUR_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tAO;
  uniform vec2 uStep;
  void main() {
    vec2 c = texture2D(tAO, vUv).xy;
    float sum = c.x, w = 1.0;
    for (int i = 1; i <= 4; i++) for (int s = -1; s <= 1; s += 2) {
      vec2 q = texture2D(tAO, vUv + uStep * float(i * s)).xy;
      float k = exp(-float(i * i) * 0.09) * max(0.0, 1.0 - abs(q.y - c.y) / (0.12 + c.y * 0.02));
      sum += q.x * k;
      w += k;
    }
    gl_FragColor = vec4(sum / w, c.y, 0.0, 1.0);
  }
`;

const BRIGHT_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec2 uTexel;
  uniform float uThreshold;
  void main() {
    vec3 sum = vec3(0.0);
    float w = 0.0;
    for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
      vec3 c = min(texture2D(tScene, vUv + (vec2(float(x), float(y)) * 2.0 - 1.0) * uTexel).rgb, vec3(12.0));
      float peak = max(c.r, max(c.g, c.b));
      // Weighted by darkness, so one glittering pixel cannot flash
      float k = 1.0 / (1.0 + peak);
      sum += c * smoothstep(uThreshold, uThreshold * 2.0, peak) * k;
      w += k;
    }
    gl_FragColor = vec4(sum / w, 1.0);
  }
`;

const BLUR_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec2 uStep;
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb * 0.227;
    c += (texture2D(tScene, vUv + uStep * 1.385).rgb + texture2D(tScene, vUv - uStep * 1.385).rgb) * 0.316;
    c += (texture2D(tScene, vUv + uStep * 3.231).rgb + texture2D(tScene, vUv - uStep * 3.231).rgb) * 0.0703;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const OUT_FRAG = /* glsl */ `
  #include <common>
  #include <tonemapping_pars_fragment>
  varying vec2 vUv;
  uniform sampler2D tScene, tAO, tGlowA, tGlowB;
  uniform float uAO, uGlow;
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    float ao = mix(1.0, texture2D(tAO, vUv).x, uAO);
    // Shaded corners keep some of the colour of what surrounds them
    c *= mix(vec3(ao), vec3(1.0), 0.12 * c / (1.0 + c));
    c += (texture2D(tGlowA, vUv).rgb * 0.6 + texture2D(tGlowB, vUv).rgb * 0.4) * uGlow;
    c = AgXToneMapping(c);
    // AgX is gentle by design; give the picture back its contrast and a little colour
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(l), c, 1.24), 0.0);
    c = pow(c, vec3(1.13)) * 1.05;
    vec2 q = vUv - 0.5;
    c *= 1.0 - dot(q, q) * 0.22;
    c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export class RealisticLook {
  /** False when the machine cannot draw high-range pictures; the scene then goes straight to the screen. */
  readonly supported: boolean;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly main: THREE.WebGLRenderTarget;
  private readonly ao: THREE.WebGLRenderTarget[];
  private readonly glow: THREE.WebGLRenderTarget[];
  private readonly aoMat: THREE.ShaderMaterial;
  private readonly aoBlur: THREE.ShaderMaterial;
  private readonly bright: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly out: THREE.ShaderMaterial;
  private w = 0;
  private h = 0;
  private shading: boolean;
  private scale = 1;
  private slow = 0;
  private last = 0;
  /** Glow rises at night, when lamps and windows are the brightest things about. */
  night = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, light: boolean) {
    const gl = renderer.getContext();
    this.supported = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.shading = !light;
    const hdr = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: light ? 2 : 4 });
    this.main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.ao = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, hdr));
    this.glow = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, hdr));
    const pass = (fragmentShader: string, uniforms: Record<string, unknown>) =>
      new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
      });
    const v2 = () => new THREE.Vector2();
    this.aoMat = pass(AO_FRAG, { tDepth: this.main.depthTexture, uTexel: v2(), uClip: v2(), uTan: v2() });
    this.aoBlur = pass(AO_BLUR_FRAG, { tAO: null, uStep: v2() });
    this.bright = pass(BRIGHT_FRAG, { tScene: this.main.texture, uTexel: v2(), uThreshold: 1.1 });
    this.blur = pass(BLUR_FRAG, { tScene: null, uStep: v2() });
    this.out = pass(OUT_FRAG, { tScene: this.main.texture, tAO: this.ao[0].texture, tGlowA: this.glow[0].texture, tGlowB: this.glow[2].texture, uAO: 1, uGlow: 0.2, toneMappingExposure: 1 });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.out);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private fit() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    // Very dense screens draw a little under full size: past about 4 million pixels the extra is not seen, only paid for
    const k = this.scale * Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, s.x * s.y)));
    const w = Math.max(4, Math.round(s.x * k)), h = Math.max(4, Math.round(s.y * k));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.main.setSize(w, h);
    for (const t of this.ao) t.setSize(w >> 1, h >> 1);
    this.glow.forEach((t, i) => t.setSize(Math.max(2, w >> (i < 2 ? 2 : 4)), Math.max(2, h >> (i < 2 ? 2 : 4))));
  }

  private pass(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.cam);
  }

  /** Steps down when frames keep taking too long. Long gaps (a hidden tab, loading) do not count. */
  private watch() {
    const now = performance.now(), dt = now - this.last;
    this.last = now;
    if (dt > 250) return;
    this.slow = dt > 30 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow < 150) return;
    this.slow = 0;
    if (this.shading) this.shading = false;
    else if (this.scale > 0.6) this.scale -= 0.2;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const r = this.renderer;
    if (!this.supported) return r.render(scene, camera);
    this.watch();
    this.fit();
    r.setRenderTarget(this.main);
    r.render(scene, camera);
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    if (this.shading) {
      const u = this.aoMat.uniforms;
      u.uTexel.value.set(2 / this.w, 2 / this.h);
      u.uClip.value.set(camera.near, camera.far);
      const t = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
      u.uTan.value.set(t * camera.aspect, t);
      this.pass(this.aoMat, this.ao[0]);
      const b = this.aoBlur.uniforms;
      b.tAO.value = this.ao[0].texture;
      b.uStep.value.set(2 / this.w, 0);
      this.pass(this.aoBlur, this.ao[1]);
      b.tAO.value = this.ao[1].texture;
      b.uStep.value.set(0, 2 / this.h);
      this.pass(this.aoBlur, this.ao[0]);
    }
    this.bright.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this.bright.uniforms.uThreshold.value = 1.5 - 0.8 * this.night;
    this.pass(this.bright, this.glow[0]);
    const g = this.blur.uniforms;
    for (const [from, to, across, wide] of [[0, 1, 1, 0], [1, 0, 0, 0], [0, 3, 1, 1], [3, 2, 0, 1]] as const) {
      const src = this.glow[from];
      g.tScene.value = src.texture;
      const k = wide ? 4 : 1.3;
      g.uStep.value.set(across ? k / src.width : 0, across ? 0 : k / this.glow[to].height / (wide ? 2.4 : 1));
      this.pass(this.blur, this.glow[to]);
    }
    const o = this.out.uniforms;
    o.uAO.value = this.shading ? 0.9 : 0;
    o.uGlow.value = 0.16 + 0.5 * this.night;
    o.toneMappingExposure.value = r.toneMappingExposure;
    this.pass(this.out, null);
    r.shadowMap.autoUpdate = shadows;
  }
}
