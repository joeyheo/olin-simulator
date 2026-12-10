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
    zenith: new THREE.Color('#5682b8'),
    horizon: new THREE.Color('#f5d2a6'),
    groundTint: new THREE.Color('#9e795e'),
    sunColor: new THREE.Color('#ffd394'),
    sunIntensity: 2.65,
    sunDir: new THREE.Vector3(-0.68, 0.36, 0.63).normalize(),
    hemiSky: new THREE.Color('#a8c9f0'),
    hemiGround: new THREE.Color('#755c42'),
    hemiIntensity: 0.92,
    fogColor: new THREE.Color('#eccba6'),
    fogNear: 240,
    fogFar: 980,
    nightFactor: 0.22,
    exposure: 1.08,
  },
  day: {
    zenith: new THREE.Color('#5b95d1'),
    horizon: new THREE.Color('#dcecf7'),
    groundTint: new THREE.Color('#7a9476'),
    sunColor: new THREE.Color('#fff9eb'),
    sunIntensity: 2.55,
    sunDir: new THREE.Vector3(0.42, 0.78, 0.46).normalize(),
    hemiSky: new THREE.Color('#bfe0ff'),
    hemiGround: new THREE.Color('#5f7054'),
    hemiIntensity: 1.05,
    fogColor: new THREE.Color('#c6e2f5'),
    fogNear: 280,
    fogFar: 1120,
    nightFactor: 0.0,
    exposure: 1.04,
  },
  morning: {
    zenith: new THREE.Color('#4778b3'),
    horizon: new THREE.Color('#f5d5c6'),
    groundTint: new THREE.Color('#7d8b8c'),
    sunColor: new THREE.Color('#ffe0bd'),
    sunIntensity: 2.15,
    sunDir: new THREE.Vector3(0.75, 0.32, -0.57).normalize(),
    hemiSky: new THREE.Color('#c8daf2'),
    hemiGround: new THREE.Color('#6a7268'),
    hemiIntensity: 0.95,
    fogColor: new THREE.Color('#e2d4cc'),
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
    sunIntensity: 0.58,
    sunDir: new THREE.Vector3(0.35, 0.72, -0.60).normalize(),
    hemiSky: new THREE.Color('#314f80'),
    hemiGround: new THREE.Color('#181f2b'),
    hemiIntensity: 0.52,
    fogColor: new THREE.Color('#12203b'),
    fogNear: 150,
    fogFar: 680,
    nightFactor: 1.0,
    exposure: 1.12,
  },
};

export class SkyAndLighting {
  public readonly sun: THREE.DirectionalLight;
  public readonly hemi: THREE.HemisphereLight;
  public readonly skyMesh: THREE.Mesh;
  public readonly cloudsGroup: THREE.Group;
  public readonly starsPoints: THREE.Points;
  public nightFactor = 0.22;
  private sunDir = new THREE.Vector3();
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
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 520;
    const d = 165;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.00045;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun);
    scene.add(this.sun.target);

    // Custom atmospheric gradient Sky Dome
    this.skyUniforms = {
      uZenith: { value: new THREE.Color('#2c6bb0') },
      uHorizon: { value: new THREE.Color('#f7c68c') },
      uGround: { value: new THREE.Color('#9e795e') },
      uSunDir: { value: new THREE.Vector3(-0.68, 0.36, 0.63).normalize() },
      uSunColor: { value: new THREE.Color('#ffe1aa') },
      uNight: { value: 0.22 },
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
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(uHorizon, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));

          // Sun / Moon glow & crisp disc
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float halo = pow(sunDot, 12.0) * (1.0 - uNight * 0.65) * 0.45;
          float disc = smoothstep(0.9985, 0.9994, sunDot) * 1.4;
          col += uSunColor * (halo + disc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    // Stylized drifting New England cloud puffs
    this.cloudsGroup = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.82,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 26; i++) {
      const cluster = new THREE.Group();
      const angle = (i / 26) * Math.PI * 2 + (i % 3) * 0.25;
      const dist = 240 + (i * 53) % 540;
      cluster.position.set(
        Math.cos(angle) * dist,
        155 + (i % 5) * 26,
        Math.sin(angle) * dist
      );
      const puffs = 3 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        m.position.set((p - puffs / 2) * 15, (p % 2) * 4, ((p * 7) % 9) - 4);
        m.scale.set(18 + (p % 2) * 8, 7 + (p % 3) * 3, 12 + (p % 2) * 6);
        cluster.add(m);
      }
      cluster.userData.speed = 1.4 + (i % 4) * 0.45;
      this.cloudsGroup.add(cluster);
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

  setPreset(preset: TimePreset) {
    const cfg = PRESETS[preset];
    this.nightFactor = cfg.nightFactor;
    this.sunDir.copy(cfg.sunDir);

    this.sun.color.copy(cfg.sunColor);
    this.sun.intensity = cfg.sunIntensity;
    this.hemi.color.copy(cfg.hemiSky);
    this.hemi.groundColor.copy(cfg.hemiGround);
    this.hemi.intensity = cfg.hemiIntensity;

    this.scene.fog = new THREE.Fog(cfg.fogColor, cfg.fogNear, cfg.fogFar);
    this.renderer.toneMappingExposure = cfg.exposure;

    this.skyUniforms.uZenith.value.copy(cfg.zenith);
    this.skyUniforms.uHorizon.value.copy(cfg.horizon);
    this.skyUniforms.uGround.value.copy(cfg.groundTint);
    this.skyUniforms.uSunDir.value.copy(cfg.sunDir);
    this.skyUniforms.uSunColor.value.copy(cfg.sunColor);
    this.skyUniforms.uNight.value = cfg.nightFactor;

    const starMat = this.starsPoints.material as THREE.PointsMaterial;
    starMat.opacity = preset === 'night' ? 0.92 : 0.0;

    // Tint clouds by time of day
    this.cloudsGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const m = obj.material as THREE.MeshStandardMaterial;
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

  update(dt: number, focusPos: THREE.Vector3) {
    // Keep sky dome & stars centered on camera focus
    this.skyMesh.position.set(focusPos.x, 0, focusPos.z);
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
