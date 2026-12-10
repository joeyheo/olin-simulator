import * as THREE from 'three';
import type { DynamicObstacle, HopperData, LandmarkData, Vec2 } from '../types';
import { CampusGeo, mulberry32 } from '../scene/geo';

export interface CampusNPC {
  id: string;
  name: string;
  role: string;
  quote: string;
  mesh: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  path: Vec2[];
  segIdx: number;
  t: number;
  dir: number;
  speed: number;
  isPhoenix?: boolean;
  /** Collision radius and height, for the player's hitbox checks. */
  radius: number;
  height: number;
}

/** Gap kept between an NPC and the player when the NPC stops to let them pass. */
const NPC_PERSONAL_SPACE = 0.1;
const ROVER_RADIUS = 0.65;
const ROVER_HEIGHT = 0.5;

interface HopperInstance {
  data: HopperData;
  group: THREE.Group;
  baseY: number;
  collected: boolean;
  phase: number;
}

interface LandmarkBeacon {
  landmark: LandmarkData;
  ring: THREE.Mesh;
  crystal: THREE.Mesh;
  baseY: number;
  discovered: boolean;
}

const OLINER_QUOTES: [string, string, string][] = [
  ['Frank the Phoenix', 'Unofficial Mascot', 'Welcome to the O! Look for the orange pennants: each one marks a real Olin tradition. Press [M] for the full list.'],
  ['Maya (MechE \'27)', 'PoE Team', 'Our PoE board only let out a *little* magic smoke at 2 AM in the MAC. Totally counts as a prototype!'],
  ['Devon (ECE \'26)', 'SLAC Regular', 'SLAC is Wednesday at 8 in the Library over in Milas. Bring whatever side project you are building!'],
  ['Priya (E:Robo \'28)', 'Design Nature', 'In Design Nature we build bio-inspired jumping toys. Mine is based on a click beetle! Eight of them got loose on campus.'],
  ['Liam (E:C \'26)', 'Olin Baja', 'We just welded new suspension in the LPB high bay. Press [V] to test-drive the Baja car up Olin Way!'],
  ['Sofia (MechE \'27)', 'Dining Hall Regular', 'There is exactly one dining hall, in the Campus Center, so you end up eating with everyone, professors included.'],
  ['Noah (E:Design \'25)', 'SCOPE Senior', 'SCOPE Summit is in 48 hours! The whole MAC turns into one giant Expo.'],
  ['Hannah (E:Bio \'28)', 'West Hall Resident', 'Nothing builds character like sprinting from West Hall across the O to a morning class in the MAC.'],
  ['Eli (E:Robo \'26)', 'Parcel B Explorer', 'Past East Hall the woods of Parcel B start. And there is an actual one-car parking space mapped as "Secret Spot"!'],
  ['Zoe (E:MatSci \'27)', 'Disc Golf Fan', 'Olin has a real 9-hole, 2,200-foot disc golf course, and it is listed with the PDGA!'],
  ['Marcus (MechE \'26)', 'Shop NINJA', 'Safety glasses on, hair tied back, and please return the 3 mm hex key when you finish!'],
  ['Chloe (E:Design \'28)', 'BOW Cross-Reg', 'Heading over to Babson for class. Babson–Olin–Wellesley cross-registration is the best.'],
  ['Aiden (E:C \'27)', 'Olin Ultimate', 'Pick-up Ultimate on the Great Lawn at 5! Watch out for the glowing disc!'],
  ['Tessa (E:Sust \'26)', 'Wildflower Steward', 'The Wildflower Patches south of Milas and by the LPB are mapped right from OpenStreetMap!'],
  ['Jordan (E:C \'27)', 'OCO Violist', 'In the Olin Conductorless Orchestra nobody waves a baton. We argue about tempo as a team.'],
  ['Riley (MechE \'28)', 'First-Year', 'I signed the Honor Code last week. "Do Something" is my favorite clause.'],
];

export class CampusLife {
  public readonly group = new THREE.Group();
  public readonly npcs: CampusNPC[] = [];
  private readonly hoppers: HopperInstance[] = [];
  private readonly beacons: LandmarkBeacon[] = [];
  private readonly frisbee: THREE.Mesh;
  private readonly rover: THREE.Group;
  private readonly geo: CampusGeo;
  private readonly obstacles: DynamicObstacle[] = [];

  constructor(geo: CampusGeo) {
    this.geo = geo;
    this.spawnNPCs();
    this.spawnHoppers();
    this.spawnLandmarkBeacons();
    this.frisbee = this.buildGreatLawnFrisbee();
    this.rover = this.buildPoERover();
  }

  private spawnNPCs() {
    const rng = mulberry32(1997); // Olin founded 1997!
    const hoodieColors = ['#009bdf', '#d9483b', '#2e8b57', '#e09f3e', '#6f52b8', '#2a7b88', '#cc5f2a', '#3c4a5c'];

    // 1. Frank the Phoenix standing proudly on The Oval!
    const [ovalX, ovalZ] = this.geo.data.ovalCenter;
    const frank = this.createPhoenixMascot(ovalX + 10.0, ovalZ + 16.0);
    this.npcs.push(frank);
    this.group.add(frank.mesh);

    // 2. Collect real OSM campus footpaths near core Olin for NPCs to patrol naturally!
    const corePaths = this.geo.data.paths.filter((p) => {
      if (p.points.length < 2) return false;
      const [x, z] = p.points[0];
      return x > -130 && x < 175 && z > -120 && z < 210;
    });

    const npcCount = Math.min(20, OLINER_QUOTES.length - 1 + 7);
    for (let i = 0; i < npcCount; i++) {
      const qSpec = OLINER_QUOTES[1 + (i % (OLINER_QUOTES.length - 1))];
      const pathObj = corePaths[(i * 7 + 3) % Math.max(1, corePaths.length)];
      const pathPts: Vec2[] = pathObj
        ? pathObj.points
        : [
            [10 + i * 3, 45],
            [28 + i * 2, 62],
          ];

      const { mesh, leftLeg, rightLeg } = this.createStudentNPCMesh(
        hoodieColors[i % hoodieColors.length],
        rng
      );

      const startPt = pathPts[0];
      const y = this.geo.getElevation(startPt[0], startPt[1]);
      mesh.position.set(startPt[0], y, startPt[1]);
      this.group.add(mesh);

      this.npcs.push({
        id: `npc_${i}`,
        name: qSpec[0],
        role: qSpec[1],
        quote: qSpec[2],
        mesh,
        leftLeg,
        rightLeg,
        path: pathPts,
        segIdx: 0,
        t: rng(),
        dir: rng() > 0.5 ? 1 : -1,
        speed: 1.55 + rng() * 0.9,
        radius: 0.38,
        height: 1.95,
      });
    }
  }

  private createStudentNPCMesh(hoodieColor: string, rng: () => number) {
    const g = new THREE.Group();
    const skinTones = ['#f2c8a4', '#d9a47b', '#a86e49', '#6e452b', '#f7d8be'];
    const skinMat = new THREE.MeshStandardMaterial({
      color: skinTones[Math.floor(rng() * skinTones.length)],
      roughness: 0.78,
    });
    const shirtMat = new THREE.MeshStandardMaterial({ color: hoodieColor, roughness: 0.8 });
    const pantMat = new THREE.MeshStandardMaterial({ color: '#2e3540', roughness: 0.88 });
    const hairMat = new THREE.MeshStandardMaterial({ color: rng() > 0.35 ? '#2b2019' : '#8a5d32', roughness: 0.85 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.68, 0.28), shirtMat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    g.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), skinMat);
    head.position.y = 1.66;
    head.castShadow = true;
    g.add(head);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
    hair.position.y = 1.69;
    g.add(hair);

    const legGeo = new THREE.BoxGeometry(0.18, 0.68, 0.18);
    legGeo.translate(0, -0.32, 0);
    const leftLeg = new THREE.Mesh(legGeo, pantMat);
    leftLeg.position.set(-0.14, 0.74, 0);
    g.add(leftLeg);

    const rightLeg = new THREE.Mesh(legGeo, pantMat);
    rightLeg.position.set(0.14, 0.74, 0);
    g.add(rightLeg);

    // Optional laptop / backpack
    if (rng() > 0.35) {
      const pack = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.48, 0.18),
        new THREE.MeshStandardMaterial({ color: '#3b4652', roughness: 0.85 })
      );
      pack.position.set(0, 1.14, 0.2);
      g.add(pack);
    }

    return { mesh: g, leftLeg, rightLeg };
  }

  /** Frank the Phoenix — Olin's iconic fiery crimson & gold mascot! */
  private createPhoenixMascot(x: number, z: number): CampusNPC {
    const g = new THREE.Group();
    const y = this.geo.getElevation(x, z);
    g.position.set(x, y, z);

    const crimson = new THREE.MeshStandardMaterial({ color: '#d9381e', roughness: 0.65 });
    const gold = new THREE.MeshStandardMaterial({ color: '#f7b731', roughness: 0.5 });
    const jersey = new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.7 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.92, 12), jersey);
    body.position.y = 1.15;
    body.castShadow = true;
    g.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), crimson);
    head.position.y = 1.88;
    head.castShadow = true;
    g.add(head);

    // Phoenix golden beak & fiery head crest!
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 8), gold);
    beak.rotation.x = -Math.PI / 2;
    beak.position.set(0, 1.84, -0.36);
    g.add(beak);

    for (let i = -1; i <= 1; i++) {
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.42, 6), i === 0 ? gold : crimson);
      plume.position.set(i * 0.12, 2.24, 0.05);
      plume.rotation.z = -i * 0.25;
      plume.rotation.x = 0.22;
      g.add(plume);
    }

    // Feathered wings
    for (const sx of [-0.52, 0.52]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.72, 0.14), crimson);
      wing.position.set(sx, 1.22, 0.05);
      wing.rotation.z = sx < 0 ? 0.32 : -0.32;
      wing.castShadow = true;
      g.add(wing);
    }

    const legGeo = new THREE.BoxGeometry(0.18, 0.65, 0.18);
    legGeo.translate(0, -0.32, 0);
    const leftLeg = new THREE.Mesh(legGeo, gold);
    leftLeg.position.set(-0.16, 0.68, 0);
    g.add(leftLeg);
    const rightLeg = new THREE.Mesh(legGeo, gold);
    rightLeg.position.set(0.16, 0.68, 0);
    g.add(rightLeg);

    return {
      id: 'frank_phoenix',
      name: OLINER_QUOTES[0][0],
      role: OLINER_QUOTES[0][1],
      quote: OLINER_QUOTES[0][2],
      mesh: g,
      leftLeg,
      rightLeg,
      path: [[x, z], [x + 6, z + 3]],
      segIdx: 0,
      t: 0,
      dir: 1,
      speed: 0.75,
      isPhoenix: true,
      radius: 0.7, // wings out
      height: 2.45,
    };
  }

  /** 8 Collectible Bio-Inspired Design Nature Hoppers! */
  private spawnHoppers() {
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#f5b82e',
      roughness: 0.25,
      metalness: 0.75,
      emissive: new THREE.Color('#ff9d00'),
      emissiveIntensity: 0.35,
    });
    const acrylicMat = new THREE.MeshStandardMaterial({
      color: '#29b6f6',
      roughness: 0.15,
      metalness: 0.2,
      emissive: new THREE.Color('#009bdf'),
      emissiveIntensity: 0.4,
    });

    this.geo.data.hoppers.forEach((h, idx) => {
      const g = new THREE.Group();
      const baseY = this.geo.getElevation(h.position[0], h.position[1]) + 0.55;
      g.position.set(h.position[0], baseY, h.position[1]);

      // Cute laser-cut bio-inspired spring hopper silhouette!
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), acrylicMat);
      body.scale.set(1.2, 0.7, 1.5);
      body.castShadow = true;
      g.add(body);

      const spring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 8, 16), brassMat);
      spring.rotation.y = Math.PI / 2;
      spring.position.y = -0.18;
      g.add(spring);

      for (const sx of [-0.36, 0.36]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.12), brassMat);
        leg.position.set(sx, -0.26, 0.12);
        leg.rotation.x = 0.5;
        g.add(leg);
      }

      // Soft ground halo ring so hoppers are joyful to spot!
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.65, 0.92, 24),
        new THREE.MeshBasicMaterial({ color: '#ffd24d', side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.42;
      g.add(halo);

      this.group.add(g);
      this.hoppers.push({
        data: h,
        group: g,
        baseY,
        collected: false,
        phase: idx * 0.9,
      });
    });
  }

  /** Subtle floating architectural beacons marking the campus landmarks. */
  private spawnLandmarkBeacons() {
    for (const lm of this.geo.data.landmarks) {
      const baseY = this.geo.getElevation(lm.position[0], lm.position[1]);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.5, 2.05, 32),
        new THREE.MeshBasicMaterial({
          color: '#2fa4ff',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(lm.position[0], baseY + 0.25, lm.position[1]);
      this.group.add(ring);

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.65, 0),
        new THREE.MeshStandardMaterial({
          color: '#2fa4ff',
          emissive: new THREE.Color('#009bdf'),
          emissiveIntensity: 0.65,
          roughness: 0.2,
          metalness: 0.4,
        })
      );
      crystal.position.set(lm.position[0], baseY + 3.2, lm.position[1]);
      this.group.add(crystal);

      this.beacons.push({ landmark: lm, ring, crystal, baseY, discovered: false });
    }
  }

  private buildGreatLawnFrisbee(): THREE.Mesh {
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.34, 0.06, 16),
      new THREE.MeshStandardMaterial({
        color: '#ff6624',
        emissive: new THREE.Color('#ff5500'),
        emissiveIntensity: 0.5,
        roughness: 0.3,
      })
    );
    this.group.add(disc);
    return disc;
  }

  private buildPoERover(): THREE.Group {
    // Little autonomous student PoE rover cruising outside Academic Center!
    const r = new THREE.Group();
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.28, 0.95),
      new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.4 })
    );
    chassis.position.y = 0.28;
    chassis.castShadow = true;
    r.add(chassis);

    const lidar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.14, 12),
      new THREE.MeshStandardMaterial({ color: '#1b2026', emissive: '#00ffaa', emissiveIntensity: 0.4 })
    );
    lidar.position.y = 0.5;
    r.add(lidar);

    const wMat = new THREE.MeshStandardMaterial({ color: '#20242a', roughness: 0.9 });
    for (const wx of [-0.42, 0.42]) {
      for (const wz of [-0.32, 0.32]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 10), wMat);
        w.rotation.z = Math.PI / 2;
        w.position.set(wx, 0.16, wz);
        r.add(w);
      }
    }
    this.group.add(r);
    return r;
  }

  markLandmarkDiscovered(id: string) {
    const b = this.beacons.find((x) => x.landmark.id === id);
    if (!b || b.discovered) return;
    b.discovered = true;
    (b.ring.material as THREE.MeshBasicMaterial).color.set('#46d687');
    (b.ring.material as THREE.MeshBasicMaterial).opacity = 0.32;
    const cm = b.crystal.material as THREE.MeshStandardMaterial;
    cm.color.set('#f5c038');
    cm.emissive.set('#e09f3e');
    cm.emissiveIntensity = 0.4;
    b.crystal.scale.setScalar(0.62);
  }

  /** Current hitboxes of everything that walks or drives around campus. */
  getObstacles(): readonly DynamicObstacle[] {
    this.obstacles.length = 0;
    for (const npc of this.npcs) {
      const p = npc.mesh.position;
      this.obstacles.push({ x: p.x, z: p.z, radius: npc.radius, topY: this.geo.getElevation(p.x, p.z) + npc.height });
    }
    const r = this.rover.position;
    this.obstacles.push({ x: r.x, z: r.z, radius: ROVER_RADIUS, topY: r.y + ROVER_HEIGHT });
    return this.obstacles;
  }

  getNearestNPC(pos: THREE.Vector3, maxDist = 5.5): CampusNPC | null {
    let best: CampusNPC | null = null;
    let bestD = maxDist * maxDist;
    for (const npc of this.npcs) {
      const dx = npc.mesh.position.x - pos.x;
      const dz = npc.mesh.position.z - pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestD) {
        bestD = dSq;
        best = npc;
      }
    }
    return best;
  }

  /** Put every hopper back on campus (Settings → Data → Reset hopper progress). */
  resetHoppers() {
    for (const h of this.hoppers) {
      h.collected = false;
      h.group.visible = true;
    }
  }

  getUncollectedHoppers(): HopperData[] {
    return this.hoppers.filter((h) => !h.collected).map((h) => h.data);
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    onCollectHopper: (h: HopperData) => void,
    playerRadius = 0
  ) {
    // 1. Animate Olin NPCs patrolling real footpaths
    for (const npc of this.npcs) {
      if (npc.path.length < 2) continue;
      const prev = { segIdx: npc.segIdx, t: npc.t, dir: npc.dir };
      const a = npc.path[npc.segIdx];
      const b = npc.path[npc.segIdx + 1];
      const segLen = Math.max(0.5, Math.hypot(b[0] - a[0], b[1] - a[1]));

      npc.t += ((npc.speed * dt) / segLen) * npc.dir;
      if (npc.t >= 1) {
        if (npc.segIdx < npc.path.length - 2) {
          npc.segIdx++;
          npc.t = 0;
        } else {
          npc.t = 1;
          npc.dir = -1;
        }
      } else if (npc.t <= 0) {
        if (npc.segIdx > 0) {
          npc.segIdx--;
          npc.t = 1;
        } else {
          npc.t = 0;
          npc.dir = 1;
        }
      }

      const p0 = npc.path[npc.segIdx];
      const p1 = npc.path[npc.segIdx + 1];
      const nx = p0[0] + (p1[0] - p0[0]) * npc.t;
      const nz = p0[1] + (p1[1] - p0[1]) * npc.t;
      const ny = this.geo.getElevation(nx, nz);

      // Stop and wait rather than walk through the player (only when the step would move closer,
      // so an NPC the player teleported onto can still walk away)
      if (playerRadius > 0) {
        const minD = npc.radius + playerRadius + NPC_PERSONAL_SPACE;
        const dNew = Math.hypot(nx - playerPos.x, nz - playerPos.z);
        const dOld = Math.hypot(npc.mesh.position.x - playerPos.x, npc.mesh.position.z - playerPos.z);
        if (dNew < minD && dNew < dOld) {
          npc.segIdx = prev.segIdx;
          npc.t = prev.t;
          npc.dir = prev.dir;
          npc.leftLeg.rotation.x = 0;
          npc.rightLeg.rotation.x = 0;
          continue;
        }
      }

      const dx = (p1[0] - p0[0]) * npc.dir;
      const dz = (p1[1] - p0[1]) * npc.dir;
      npc.mesh.position.set(nx, ny, nz);
      npc.mesh.rotation.y = Math.atan2(-dx, -dz);

      const phase = elapsed * npc.speed * 3.1;
      const swing = Math.sin(phase) * 0.45;
      npc.leftLeg.rotation.x = swing;
      npc.rightLeg.rotation.x = -swing;

      if (npc.isPhoenix) {
        // Frank does a subtle joyful bounce!
        npc.mesh.position.y = ny + Math.abs(Math.sin(elapsed * 3.2)) * 0.14;
      }
    }

    // 2. Animate collectible Design Nature Hoppers + pickup check
    for (const h of this.hoppers) {
      if (h.collected) continue;
      const hop = Math.abs(Math.sin(elapsed * 3.6 + h.phase));
      h.group.position.y = h.baseY + hop * hop * 0.95;
      h.group.rotation.y = elapsed * 1.4 + h.phase;

      const dx = playerPos.x - h.data.position[0];
      const dz = playerPos.z - h.data.position[1];
      if (dx * dx + dz * dz < 3.6 * 3.6) {
        h.collected = true;
        h.group.visible = false;
        onCollectHopper(h.data);
      }
    }

    // 3. Animate landmark beacons
    for (const b of this.beacons) {
      b.crystal.rotation.y = elapsed * 1.3;
      b.crystal.position.y = b.baseY + 3.2 + Math.sin(elapsed * 2.4 + b.baseY) * 0.35;
      const pulse = 1 + Math.sin(elapsed * 2.5) * 0.08;
      b.ring.scale.setScalar(pulse);
    }

    // 4. Great Lawn flying Ultimate Frisbee arc!
    const fCycle = (elapsed * 0.42) % 2;
    const fT = fCycle <= 1 ? fCycle : 2 - fCycle;
    const lawn = this.geo.data.landmarks.find((l) => l.id === 'great_lawn')?.position ?? [88, 195];
    const fx = lawn[0] - 23 + fT * 46;
    const fz = lawn[1] - 8 + Math.sin(fT * Math.PI) * 8;
    const fy = this.geo.getElevation(fx, fz) + 1.4 + Math.sin(fT * Math.PI) * 5.2;
    this.frisbee.position.set(fx, fy, fz);
    this.frisbee.rotation.y = elapsed * 12;

    // 5. Autonomous PoE Rover doing figure-eights on The Oval in front of the Academic Center
    const rt = elapsed * 0.55;
    const [ovalX, ovalZ] = this.geo.data.ovalCenter;
    const rx = ovalX - 14 + Math.sin(rt) * 6;
    const rz = ovalZ - 13 + Math.sin(rt * 2) * 3.5;
    const ry = this.geo.getElevation(rx, rz);
    const drx = Math.cos(rt) * 6;
    const drz = Math.cos(rt * 2) * 7;
    this.rover.position.set(rx, ry, rz);
    this.rover.rotation.y = Math.atan2(-drx, -drz);
  }
}
