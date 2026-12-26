import * as THREE from 'three';
import type { SeasonPreset, TraditionData } from '../types';
import { CampusGeo, distToSegmentSq, markSolid, mulberry32 } from './geo';
import { olinShapes } from './olinPaving';

interface TraditionMarker {
  data: TraditionData;
  pennant: THREE.Mesh;
  baseY: number;
  discovered: boolean;
}

function makeBannerTexture(title: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#009bdf');
  grad.addColorStop(1, '#073a6b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = '#e09f3e';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 498, 256, 14);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '700 30px "Barlow", sans-serif';
  // Word-wrap the title into the narrow banner
  const words = title.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 220 && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  lines.slice(0, 6).forEach((l, i) => ctx.fillText(l, 128, 90 + i * 38));

  ctx.fillStyle = '#9ac8f5';
  ctx.font = '600 19px "Barlow", sans-serif';
  ctx.fillText(sub.length > 24 ? `${sub.slice(0, 23)}…` : sub, 128, 440);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '600 15px "Barlow", sans-serif';
  ctx.fillText('OLIN TRADITION', 128, 474);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * In-world set pieces for verified Olin traditions (the tent on the O, Expo tables,
 * the conductorless orchestra, the first-snow beach snowball fight, …) plus a
 * discoverable pennant marker for each one.
 */
export class CampusTraditions {
  public readonly group = new THREE.Group();
  private readonly geo: CampusGeo;
  private readonly markers: TraditionMarker[] = [];
  private readonly winterOnly: THREE.Object3D[] = [];
  private readonly nonWinter: THREE.Object3D[] = [];
  private readonly nightLights: THREE.MeshStandardMaterial[] = [];
  private readonly rng = mulberry32(2001); // The Partner Year

  private readonly mats = {
    white: new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.7 }),
    canvas: new THREE.MeshStandardMaterial({ color: '#fbfbf7', roughness: 0.85, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ color: '#8d969e', roughness: 0.4, metalness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2b3036', roughness: 0.6, metalness: 0.3 }),
    wood: new THREE.MeshStandardMaterial({ color: '#b08355', roughness: 0.85 }),
    cardboard: new THREE.MeshStandardMaterial({ color: '#c49a63', roughness: 0.95 }),
    olinBlue: new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.6 }),
    snow: new THREE.MeshStandardMaterial({ color: '#f3f7fb', roughness: 0.9 }),
  };

  constructor(geo: CampusGeo) {
    this.geo = geo;
    for (const t of geo.data.traditions) {
      const g = new THREE.Group();
      // Move SLAC banner off the Milas Lower East basketball hoop area to [-12.2, 34.8]
      const isSlac = t.id === 'slac';
      let [x, z]: [number, number] = isSlac ? [-12.2, 34.8] : t.position;
      const [sx, sz]: [number, number] = isSlac ? [-9.0, 34.8] : t.spawn;
      g.position.set(x, geo.getElevation(x, z), z);
      // Face the set piece toward where visitors arrive (the spawn point)
      g.rotation.y = Math.atan2(sx - x, sz - z);

      switch (t.prop) {
        case 'tent':
          this.buildTent(g);
          break;
        case 'expo':
          this.buildExpo(g);
          break;
        case 'orchestra':
          this.buildOrchestra(g);
          break;
        case 'snowball':
          this.buildSnowballFight(g);
          break;
        case 'grill':
          this.buildBarbecue(g);
          break;
        case 'club_tables':
          this.buildClubFair(g);
          break;
        case 'design_challenge':
          this.buildDesignChallenge(g);
          break;
        case 'lumber':
          this.buildBuildWeek(g);
          break;
        default:
          break;
      }

      // Every tradition gets a banner so you can read what it is from a distance
      const bannerOffset = t.prop === 'banner' ? 0 : t.prop === 'tent' ? 7.6 : 3.4;
      this.addBanner(g, t, bannerOffset);
      [x, z] = this.stepAside(g);
      t.position = [x, z];
      if (t.prop === 'tent') geo.awnings.push({ x, z, r: 7.4, y0: 2.4, y1: 5.6 });
      this.group.add(g);

      // Floating orange pennant marker (discoverable)
      const pennant = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 1.1, 3),
        new THREE.MeshStandardMaterial({
          color: '#ff8a3d',
          emissive: new THREE.Color('#e05a00'),
          emissiveIntensity: 0.6,
          roughness: 0.3,
        })
      );
      pennant.rotation.x = Math.PI;
      const baseY = g.position.y + (t.prop === 'tent' ? 7.4 : 4.6);
      pennant.position.set(x, baseY, z);
      this.group.add(pennant);
      this.markers.push({ data: t, pennant, baseY, discovered: false });
    }

    // Tables, chairs, poles, etc. tagged with markSolid() get hitboxes
    geo.addSolidsFrom(this.group, 'Set piece');
  }

  /** Move a set piece the shortest way that leaves every road and walk open; plazas are fair game. */
  private stepAside(g: THREE.Group): [number, number] {
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert(), box = new THREE.Box3(), v = new THREE.Vector3();
    const feet: [number, number][] = [];
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.userData.solid) return;
      o.geometry.computeBoundingBox();
      box.copy(o.geometry.boundingBox!).applyMatrix4(o.matrixWorld.clone().premultiply(inv));
      const nx = Math.max(1, Math.ceil((box.max.x - box.min.x) / 0.8)), nz = Math.max(1, Math.ceil((box.max.z - box.min.z) / 0.8));
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
        v.set(box.min.x + ((box.max.x - box.min.x) * i) / nx, 0, box.min.z + ((box.max.z - box.min.z) * j) / nz);
        feet.push([v.x, v.z]);
      }
    });
    const { x: x0, z: z0 } = g.position, yaw0 = g.rotation.y;
    const walks: [number, number, number, number, number][] = [];
    for (const s of olinShapes(this.geo)) {
      if (!s.line || s.s === 'darkPaver') continue; // the dark strip round the O is a pattern in the paving
      for (let i = 1; i < s.line.length; i++) {
        const [ax, az] = s.line[i - 1], [bx, bz] = s.line[i];
        if (Math.hypot((ax + bx) / 2 - x0, (az + bz) / 2 - z0) > 60) continue;
        const w = Array.isArray(s.w) ? Math.max(s.w[i - 1], s.w[i]) : (s.w ?? 2.6);
        walks.push([ax, az, bx, bz, (w / 2 + 0.3) ** 2]);
      }
    }
    const others = this.markers.map((m) => m.data);
    const free = (x: number, z: number, yaw: number) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      return feet.every(([fx, fz]) => {
        const px = x + fx * c + fz * s, pz = z - fx * s + fz * c;
        if (walks.some(([ax, az, bx, bz, r]) => distToSegmentSq(px, pz, ax, az, bx, bz) < r)) return false;
        if (this.geo.isInsideAnyBuilding(px, pz, 0.6)) return false;
        if ((x !== x0 || z !== z0) && others.some((o) => Math.hypot(o.position[0] - px, o.position[1] - pz) < 4.5)) return false;
        return !this.geo.resolveCollisions(px, pz, 0.3).collided;
      });
    };
    for (let r = 0; r <= 18; r += 0.75)
      for (let k = 0; k < (r ? 20 : 1); k++)
        for (const turn of [0, 0.4, -0.4, 0.8, -0.8, Math.PI / 2]) {
          const a = (k / 20) * Math.PI * 2, x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
          if (!free(x, z, yaw0 + turn)) continue;
          g.position.set(x, this.geo.getElevation(x, z), z);
          g.rotation.y = yaw0 + turn;
          return [x, z];
        }
    return [x0, z0];
  }

  private addBanner(g: THREE.Group, t: TraditionData, offsetX: number) {
    const b = new THREE.Group();
    b.position.set(offsetX, 0, 0);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.6, 8), this.mats.dark);
    pole.position.y = 1.8;
    markSolid(pole);
    b.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.05), this.mats.dark);
    arm.position.set(0.5, 3.5, 0);
    b.add(arm);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 1.9),
      new THREE.MeshStandardMaterial({ map: makeBannerTexture(t.name, t.when), side: THREE.DoubleSide, roughness: 0.7 })
    );
    flag.position.set(0.52, 2.5, 0);
    b.add(flag);
    g.add(b);
  }

  /** Big white peaked event tent (Commencement celebration, Spring Formal, Expo overflow). */
  private buildTent(g: THREE.Group) {
    const w = 12;
    const d = 8;
    const eave = 3.0;
    for (const sx of [-1, 0, 1]) {
      for (const sz of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, eave, 8), this.mats.metal);
        pole.position.set((sx * w) / 2, eave / 2, (sz * d) / 2);
        markSolid(pole);
        g.add(pole);
      }
    }
    // Pyramid-peaked roof (two peaks like a frame tent)
    for (const px of [-w / 4, w / 4]) {
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w / 4, d / 2), 2.2, 4, 1, true), this.mats.canvas);
      roof.position.set(px, eave + 1.1, 0);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1, 1, d / 2 / (w / 4));
      roof.castShadow = true;
      g.add(roof);
    }
    // Scalloped valance
    const val = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, d), this.mats.canvas);
    val.position.y = eave - 0.1;
    g.add(val);
    // Round tables & chairs
    for (let i = 0; i < 4; i++) {
      const tx = -4 + (i % 2) * 8 + (i > 1 ? 0 : 0);
      const tz = i > 1 ? 2 : -2;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.06, 16), this.mats.white);
      top.position.set(tx * 0.6, 0.76, tz);
      markSolid(top);
      g.add(top);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.74, 6), this.mats.metal);
      leg.position.set(tx * 0.6, 0.37, tz);
      g.add(leg);
    }
    // Small stage for reading the 15 words
    const stage = new THREE.Mesh(new THREE.BoxGeometry(4, 0.45, 2), this.mats.wood);
    stage.position.set(0, 0.22, -d / 2 + 1.3);
    g.add(stage);
    const lectern = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.4), this.mats.olinBlue);
    lectern.position.set(0, 1.0, -d / 2 + 1.3);
    g.add(lectern);
    markSolid(stage, lectern);
    // String lights that glow at night
    const bulbMat = new THREE.MeshStandardMaterial({ color: '#fff2c4', emissive: new THREE.Color('#ffcf6b'), emissiveIntensity: 0.1 });
    this.nightLights.push(bulbMat);
    const bulbGeo = new THREE.SphereGeometry(0.07, 6, 5);
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const b = new THREE.Mesh(bulbGeo, bulbMat);
      b.position.set(-w / 2 + t * w, eave - 0.35 - Math.sin(t * Math.PI * 4) * 0.12, d / 2 + 0.05);
      g.add(b);
      const b2 = b.clone();
      b2.position.z = -d / 2 - 0.05;
      g.add(b2);
    }
  }

  /** Expo: project tables with prototypes and poster boards. */
  private buildExpo(g: THREE.Group) {
    const colors = ['#d9483b', '#2e8b57', '#e09f3e', '#6f52b8'];
    for (let i = 0; i < 3; i++) {
      const tg = new THREE.Group();
      tg.position.set((i - 1) * 2.6, 0, 0);
      const top = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.06, 0.9), this.mats.white);
      top.position.y = 0.76;
      markSolid(top);
      tg.add(top);
      for (const lx of [-0.9, 0.9]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 0.8), this.mats.metal);
        leg.position.set(lx, 0.37, 0);
        tg.add(leg);
      }
      const poster = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 1.0, 0.04),
        new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.6 })
      );
      poster.position.set(0, 1.55, -0.42);
      poster.rotation.x = -0.1;
      tg.add(poster);
      // Prototype: little robot / mechanism
      const bot = new THREE.Mesh(
        new THREE.BoxGeometry(0.35 + this.rng() * 0.3, 0.25 + this.rng() * 0.3, 0.35),
        new THREE.MeshStandardMaterial({ color: colors[(i + 1) % colors.length], roughness: 0.4, metalness: 0.3 })
      );
      bot.position.set(-0.3, 0.95, 0.1);
      tg.add(bot);
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.28), new THREE.MeshStandardMaterial({ color: '#1e6b3a' }));
      board.position.set(0.45, 0.81, 0.15);
      tg.add(board);
      g.add(tg);
    }
  }

  /** OCO: a semicircle of chairs and music stands facing an empty conductor's podium. */
  private buildOrchestra(g: THREE.Group) {
    const podium = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 0.9), this.mats.wood);
    podium.position.set(0, 0.12, 2.6);
    markSolid(podium);
    g.add(podium);
    const n = 9;
    for (let i = 0; i < n; i++) {
      const ang = Math.PI * (0.15 + (0.7 * i) / (n - 1));
      const r = i % 2 === 0 ? 3.2 : 4.4;
      const cx = Math.cos(ang) * r;
      const cz = 2.6 - Math.sin(ang) * r;
      const chair = new THREE.Group();
      chair.position.set(cx, 0, cz);
      chair.rotation.y = Math.atan2(0 - cx, 2.6 - cz);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.45), this.mats.dark);
      seat.position.y = 0.45;
      chair.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.04), this.mats.dark);
      back.position.set(0, 0.7, -0.22);
      chair.add(back);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), this.mats.metal);
      stand.position.set(0, 0.55, 0.6);
      chair.add(stand);
      const desk = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.02), this.mats.metal);
      desk.position.set(0, 1.15, 0.6);
      desk.rotation.x = 0.4;
      chair.add(desk);
      markSolid(seat, back, stand);
      g.add(chair);
    }
  }

  /** First-snow snowball fight in beach clothes: umbrella + beach chair, snow fort in winter. */
  private buildSnowballFight(g: THREE.Group) {
    const umbrella = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), this.mats.white);
    pole.position.y = 1.1;
    markSolid(pole);
    umbrella.add(pole);
    const stripes = ['#ff5e5e', '#ffffff', '#3cb4ff', '#ffd23f'];
    for (let i = 0; i < 8; i++) {
      const seg = new THREE.Mesh(
        new THREE.ConeGeometry(1.3, 0.5, 8, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4),
        new THREE.MeshStandardMaterial({ color: stripes[i % stripes.length], side: THREE.DoubleSide, roughness: 0.6 })
      );
      seg.position.y = 2.25;
      umbrella.add(seg);
    }
    umbrella.rotation.z = 0.12;
    g.add(umbrella);

    const chairMat = new THREE.MeshStandardMaterial({ color: '#3cb4ff', roughness: 0.6 });
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 1.2), chairMat);
    chair.position.set(0.9, 0.3, 0.3);
    chair.rotation.x = -0.35;
    markSolid(chair);
    g.add(chair);
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 1.6), new THREE.MeshStandardMaterial({ color: '#ff8a3d' }));
    towel.position.set(-1.0, 0.03, 0.6);
    g.add(towel);

    // Winter: snow fort wall + snowball stockpile + snowman
    const winter = new THREE.Group();
    const ballGeo = new THREE.SphereGeometry(0.11, 8, 6);
    for (let i = 0; i < 22; i++) {
      const b = new THREE.Mesh(ballGeo, this.mats.snow);
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * 0.45;
      b.position.set(-1.6 + Math.cos(a) * r, 0.1 + (i > 14 ? 0.16 : 0), -1.2 + Math.sin(a) * r);
      winter.add(b);
    }
    const fort = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.8, 0.6), this.mats.snow);
    fort.position.set(0, 0.4, -2.4);
    markSolid(fort); // only blocks in winter, while the fort is visible
    winter.add(fort);
    for (const [r, y] of [[0.55, 0.5], [0.4, 1.3], [0.28, 1.9]] as [number, number][]) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), this.mats.snow);
      s.position.set(2.2, y, -1.0);
      markSolid(s);
      winter.add(s);
    }
    // Snowman wearing sunglasses, naturally
    const shades = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 0.05), this.mats.dark);
    shades.position.set(2.2, 1.95, -0.74);
    winter.add(shades);
    winter.visible = false;
    this.winterOnly.push(winter);
    g.add(winter);
  }

  /** SIBB barbecue: kettle grill and picnic tables. */
  private buildBarbecue(g: THREE.Group) {
    const grill = new THREE.Group();
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.mats.dark);
    bowl.position.y = 0.85;
    markSolid(bowl);
    grill.add(bowl);
    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.mats.dark);
    lid.position.set(0.35, 1.0, 0);
    lid.rotation.z = -1.2;
    grill.add(lid);
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 5), this.mats.metal);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.25, 0.4, Math.sin(a) * 0.25);
      grill.add(leg);
    }
    const coals = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 12),
      new THREE.MeshStandardMaterial({ color: '#ff6a2a', emissive: new THREE.Color('#ff4400'), emissiveIntensity: 0.9 })
    );
    coals.rotation.x = -Math.PI / 2;
    coals.position.y = 0.86;
    grill.add(coals);
    grill.position.set(-2.2, 0, 0);
    g.add(grill);

    for (const tx of [0.6, 3.2]) {
      const t = new THREE.Group();
      t.position.set(tx, 0, 0);
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.07, 0.8), this.mats.wood);
      top.position.y = 0.75;
      markSolid(top);
      t.add(top);
      for (const bz of [-0.7, 0.7]) {
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.06, 0.3), this.mats.wood);
        bench.position.set(0, 0.45, bz);
        markSolid(bench);
        t.add(bench);
      }
      for (const lx of [-0.75, 0.75]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.75, 1.6), this.mats.wood);
        leg.position.set(lx, 0.37, 0);
        t.add(leg);
      }
      g.add(t);
    }
  }

  /** Club fair: a row of tables with colourful cloths and tri-fold boards. */
  private buildClubFair(g: THREE.Group) {
    const cloths = ['#d9483b', '#2e8b57', '#6f52b8', '#e09f3e', '#2a7b88'];
    for (let i = 0; i < 5; i++) {
      const tg = new THREE.Group();
      tg.position.set((i - 2) * 2.3, 0, Math.abs(i - 2) * 0.5);
      tg.rotation.y = (i - 2) * -0.12;
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 0.74, 0.8),
        new THREE.MeshStandardMaterial({ color: cloths[i], roughness: 0.9 })
      );
      cloth.position.y = 0.37;
      markSolid(cloth);
      tg.add(cloth);
      const trifold = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.03), this.mats.white);
      trifold.position.set(0, 1.1, -0.2);
      tg.add(trifold);
      g.add(tg);
    }
  }

  /** Candidates' Weekend Design Challenge: cardboard, tape and a half-built contraption. */
  private buildDesignChallenge(g: THREE.Group) {
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 1.1), this.mats.white);
    top.position.y = 0.76;
    markSolid(top);
    g.add(top);
    for (const lx of [-1.1, 1.1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 1.0), this.mats.metal);
      leg.position.set(lx, 0.37, 0);
      g.add(leg);
    }
    for (let i = 0; i < 6; i++) {
      const s = 0.3 + this.rng() * 0.35;
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.8, s), this.mats.cardboard);
      box.position.set(-0.9 + this.rng() * 1.8, 0.79 + s * 0.4, -0.3 + this.rng() * 0.6);
      box.rotation.y = this.rng();
      g.add(box);
    }
    const tape = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.035, 6, 12), new THREE.MeshStandardMaterial({ color: '#d8c9a6' }));
    tape.rotation.x = Math.PI / 2;
    tape.position.set(0.8, 0.82, 0.35);
    g.add(tape);
    for (let i = 0; i < 3; i++) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.6), this.mats.cardboard);
      crate.position.set(-1.6 + i * 0.7, 0.22, 1.1);
      markSolid(crate);
      g.add(crate);
    }
  }

  /** Build Week: sawhorses, a lumber stack and a half-built bench. */
  private buildBuildWeek(g: THREE.Group) {
    for (const sx of [-1.0, 1.0]) {
      const sh = new THREE.Group();
      sh.position.set(sx, 0, 0);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.0), this.mats.wood);
      beam.position.y = 0.8;
      sh.add(beam);
      for (const lz of [-0.4, 0.4]) {
        for (const lx of [-0.18, 0.18]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.85, 0.06), this.mats.wood);
          leg.position.set(lx, 0.4, lz);
          leg.rotation.z = lx > 0 ? -0.2 : 0.2;
          sh.add(leg);
        }
      }
      g.add(sh);
    }
    const plank = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.05, 0.3), this.mats.wood);
    plank.position.set(0, 0.88, 0);
    markSolid(plank);
    g.add(plank);
    for (let i = 0; i < 6; i++) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.09, 0.19), this.mats.wood);
      l.position.set(0, 0.05 + (i % 3) * 0.1, 1.3 + Math.floor(i / 3) * 0.22);
      markSolid(l);
      g.add(l);
    }
  }

  get count(): number {
    return this.markers.length;
  }

  markDiscovered(id: string) {
    const m = this.markers.find((x) => x.data.id === id);
    if (!m || m.discovered) return;
    m.discovered = true;
    const mat = m.pennant.material as THREE.MeshStandardMaterial;
    mat.color.set('#46d687');
    mat.emissive.set('#1f8a4c');
    mat.emissiveIntensity = 0.35;
    m.pennant.scale.setScalar(0.7);
  }

  /** Nearest tradition whose radius contains the position. */
  getTraditionAt(x: number, z: number): TraditionData | null {
    let best: TraditionData | null = null;
    let bestD = Infinity;
    for (const m of this.markers) {
      const d = Math.hypot(x - m.pennant.position.x, z - m.pennant.position.z);
      if (d < m.data.radius && d < bestD) {
        bestD = d;
        best = m.data;
      }
    }
    return best;
  }

  setSeason(season: SeasonPreset) {
    for (const o of this.winterOnly) o.visible = season === 'winter';
    for (const o of this.nonWinter) o.visible = season !== 'winter';
  }

  setNightFactor(nightFactor: number) {
    for (const m of this.nightLights) m.emissiveIntensity = 0.1 + nightFactor * 2.2;
  }

  update(elapsed: number) {
    for (const m of this.markers) {
      m.pennant.rotation.y = elapsed * 1.1;
      m.pennant.position.y = m.baseY + Math.sin(elapsed * 2.1 + m.baseY) * 0.25;
    }
  }
}
