import * as THREE from 'three';
import type { CampusHUD } from '../ui/hud';
import type { PlayerController } from './player';
import type { CampusGeo } from '../scene/geo';
import { pointInPolygon } from '../scene/geo';
import { polygonArea, type DoorEvidence } from '../scene/region';
import { EVIDENCE_LABEL, InteriorFloor, drawnArea, type PlacedRoom, type Spot } from '../scene/interior';
import { INTERIORS, INTERIOR_SOURCES, type InteriorSpec, type RoomSpec } from '../data/interiors';
import type { Vec2 } from '../types';
import type { OlinBuilding, OlinInteriors } from '../scene/olinInterior';
import type { LaidRoom } from '../scene/olinLayout';

/** A door you can walk up to on any of the three campuses. */
export interface Door {
  id: string;
  name: string;
  campus: 'olin' | 'babson' | 'wellesley';
  /** Where to stand */
  out: Vec2;
  /** What to face when you come back out: straight away from the wall */
  yaw: number;
  /** How the door's position is known, in words */
  how: string;
  /** Null: we found nothing public about the inside, so the door stays shut. */
  spec: InteriorSpec | null;
  /** The floor this door opens onto, when it is not the main one, and the door itself */
  floor?: number;
  at?: Vec2;
}

const HOW: Record<DoorEvidence, string> = {
  mapped: 'The door is where OpenStreetMap maps an entrance.',
  side: 'A source says which side the door is on. Where along that wall is an estimate.',
  inferred: 'Unverified door: its side was worked out from a photo or a description.',
  path: 'Unverified door: placed where a footpath meets the wall.',
  nearest: 'Unverified door: placed on the wall nearest a path. The real entrance may be elsewhere.',
};

const FT2 = 10.7639;
const PROMPT_M = 3.4;

/** The MAC: its Shop is a hand-built interior of its own. */
const MAC = '42527176';

export function findDoors(geo: CampusGeo): Door[] {
  const doors: Door[] = [];
  const specs = new Map(INTERIORS.map((s) => [s.id, s]));
  for (const s of INTERIORS) {
    for (const m of s.moreDoors ?? []) doors.push({ id: s.id, name: s.name, campus: s.campus, out: m.out, yaw: Math.atan2(-(m.out[0] - m.at[0]), -(m.out[1] - m.at[1])), how: m.why, spec: s, floor: m.floor, at: m.at });
    if (!s.door) continue;
    const yaw = Math.atan2(-(s.door.out[0] - s.door.at[0]), -(s.door.out[1] - s.door.at[1]));
    doors.push({ id: s.id, name: s.name, campus: s.campus, out: s.door.out, yaw, how: s.door.why, spec: s, at: s.door.at });
  }
  for (const b of geo.region?.data.buildings ?? []) {
    if (!b.c || !b.d) continue;
    const spec = specs.get(b.id) ?? null;
    const name = spec?.name ?? b.n;
    if (!name || spec?.door) continue;
    for (const d of b.d) {
      const { out, yaw } = stepOut(d, b.p);
      doors.push({ id: b.id, name, campus: b.c, out, yaw, how: HOW[b.dw ?? 'nearest'], spec });
    }
  }
  // A step out from one wall can be a step into another: stand where the player really could
  for (const d of doors) {
    for (let i = 0; i < 6; i++) {
      const p = geo.resolveCollisions(d.out[0], d.out[1], 0.6);
      d.out = [p.x, p.z];
      if (!p.collided) break;
    }
  }
  return doors;
}

export interface BuildingVisitsHost {
  geo: CampusGeo;
  doors: Door[];
  hud: CampusHUD;
  player: PlayerController;
  scene: THREE.Scene;
  /** Olin's own rooms, which stand in the outdoor world */
  olin: OlinInteriors;
  adopt(root: THREE.Object3D): void;
  /** Swap the outdoors for the inside (or back). */
  setInside(on: boolean): void;
  /** Through the MAC's Shop door */
  enterShop(): void;
}

/** Every enterable building except the Shop: finding its door, going in, changing floors, reading the cards, leaving. */
export class BuildingVisits {
  public readonly doors: Door[];
  /** A ring on the ground at every door you can go through */
  public readonly rings: THREE.InstancedMesh;
  public floor: InteriorFloor | null = null;
  /** Set while inside one of Olin's buildings: the outdoors stays on screen */
  public olin: OlinBuilding | null = null;
  private olinRoom: LaidRoom | null = null;
  private olinLevel = -1;
  private olinDoor: Door | null = null;
  private door: Door | null = null;
  private nearRoom: PlacedRoom | null = null;
  private nearSpot: Spot | null = null;
  private busy = false;

  constructor(private readonly host: BuildingVisitsHost) {
    const { region, data } = host.geo;
    this.doors = host.doors;
    const open = this.doors.filter((d) => d.spec);
    const ring = new THREE.RingGeometry(0.62, 0.85, 28).rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ color: '#2fa4ff', transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }), open.length);
    const m = new THREE.Matrix4();
    open.forEach((d, i) => this.rings.setMatrixAt(i, m.makeTranslation(d.out[0], Math.max(host.geo.getDriveHeight(d.out[0], d.out[1], Infinity), host.geo.getSupportHeight(d.out[0], d.out[1], host.geo.getElevation(d.out[0], d.out[1]))) + 0.14, d.out[1])));
    this.rings.frustumCulled = false;
    // Footprints decide how big a floor is drawn
    for (const b of data.buildings) this.outlines.set(b.id, b.polygon);
    for (const b of region?.data.buildings ?? []) this.outlines.set(b.id, b.p);
  }
  private readonly outlines = new Map<string, Vec2[]>();

  /** Inside a building drawn on its own, away from the campus */
  get inside(): boolean {
    return this.floor !== null;
  }

  /** Where the player is, as other players' games know it ("<building>:<floor>"), or ''. */
  get place(): string {
    if (this.olin) return `${this.olin.layout.spec.id}:${this.olin.layout.level}`;
    return this.floor ? `${this.floor.spec.id}:${this.floor.index}` : '';
  }

  // ---------------------------------------------------------------- outdoors

  doorAt(x: number, z: number): Door | null {
    let best: Door | null = null;
    let bestD = PROMPT_M;
    for (const d of this.doors) {
      const dist = Math.hypot(d.out[0] - x, d.out[1] - z);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best;
  }

  doorPrompt(d: Door): string {
    return d.spec ? `Enter ${d.name}` : `About ${d.name}`;
  }

  use(d: Door) {
    if (d.spec) {
      this.enter(d);
      return;
    }
    this.host.hud.showCard(
      'NOT OPEN IN THE GAME',
      d.name,
      'We found no public description of what is inside, so there is nothing honest to show you.',
      `${d.how} The outline is from OpenStreetMap or the state survey; wall colors and height are estimates.`
    );
  }

  enter(d: Door, index = d.floor ?? d.spec!.entry) {
    if (this.busy) return;
    const olin = this.host.olin.buildings.get(d.id);
    if (olin && d.at) {
      this.enterOlin(olin, d, Math.min(index, olin.layout.floors.length - 1));
      return;
    }
    this.busy = true;
    this.host.hud.fade(() => {
      this.busy = false;
      this.door = d;
      this.host.setInside(true);
      this.showFloor(d.spec!, index, 'door');
      this.host.hud.showToast(`${d.name}. The rooms are from sources; the layout is a sketch.`);
    });
  }

  // ---------------------------------------------------------------- inside Olin's own buildings

  /** Through the door and into the hall behind it: no cut, the world stays where it is. */
  private enterOlin(b: OlinBuilding, d: Door, level: number) {
    this.olin = b;
    this.door = d;
    this.olinLevel = -1;
    const [x, z] = this.insideOf(d, 1.1);
    const p = b.layout.arrive(level, x, z);
    this.host.player.enterSpace(b.layout, p[0], p[1], d.yaw + Math.PI);
    this.host.hud.hideInfoCard();
    this.host.hud.showToast(`${d.name}. Real walls and windows; the rooms are from sources, their exact places a sketch.`);
  }

  private insideOf(d: Door, m: number): Vec2 {
    return [d.at![0] + Math.sin(d.yaw) * m, d.at![1] + Math.cos(d.yaw) * m];
  }

  private updateOlin(pos: THREE.Vector3) {
    const { layout, plans } = this.olin!;
    if (layout.level !== this.olinLevel) {
      this.olinLevel = layout.level;
      this.host.hud.setIndoorMap(plans[layout.level]);
    }
    this.olinDoor = this.doors.find((d) => {
      if (d.id !== layout.spec.id || !d.at || (d.floor ?? d.spec!.entry) !== layout.level) return false;
      const [x, z] = this.insideOf(d, 0.9);
      return Math.hypot(x - pos.x, z - pos.z) < 1.9;
    }) ?? null;
    this.olinRoom = layout.roomAt(pos.x, pos.z) ?? layout.floors[layout.level].rooms.find((r) => Math.hypot(r.door[0] - pos.x, r.door[1] - pos.z) < 1.1) ?? null;
  }

  // ---------------------------------------------------------------- indoors

  private showFloor(spec: InteriorSpec, index: number, from: 'door' | 'up' | 'down') {
    this.floor?.dispose();
    const p = this.outlines.get(spec.id)!;
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs);
    this.floor = new InteriorFloor(spec, index, polygonArea(p), Math.max(w, h) / Math.min(w, h));
    this.host.scene.add(this.floor.group);
    this.host.adopt(this.floor.group);
    const at = this.floor.arrival(from);
    this.host.player.enterSpace(this.floor.space, at.x, at.z, at.yaw);
    this.host.hud.setIndoorMap(this.floor.plan);
    this.host.hud.hideInfoCard();
    this.nearRoom = this.nearSpot = null;
  }

  /** Out of the door. `fade` dips to black (skipped when fast travel is about to move the player anyway). */
  leave(fade: boolean) {
    if (this.olin) {
      const d = this.olinDoor ?? this.door!;
      this.close();
      this.host.hud.setIndoorMap(null);
      this.host.hud.hideInfoCard();
      this.host.player.leaveSpace(d.out[0], d.out[1], d.yaw);
      return;
    }
    if (!this.floor) return;
    const out = () => {
      this.busy = false;
      const d = this.door!;
      this.close();
      this.host.setInside(false);
      this.host.player.leaveSpace(d.out[0], d.out[1], d.yaw);
    };
    if (!fade) out();
    else if (!this.busy) {
      this.busy = true;
      this.host.hud.fade(out);
    }
  }

  update(pos: THREE.Vector3) {
    if (this.olin) {
      this.updateOlin(pos);
      return;
    }
    const f = this.floor;
    if (!f) return;
    const lx = pos.x - f.group.position.x, lz = pos.z - f.group.position.z;
    this.nearSpot = f.spots.find((s) => Math.hypot(s.x - lx, s.z - lz) < 1.5) ?? null;
    const here = f.roomAt(pos.x, pos.z);
    this.nearRoom = here ?? f.layout.rooms.find((r) => Math.hypot(r.door[0] - lx, r.door[1] - lz) < 1.3) ?? null;
  }

  get zone(): string {
    if (this.olin) {
      const { layout } = this.olin;
      return `${this.olinRoom?.spec.name ?? layout.spec.name} · ${layout.spec.floors[layout.level].label}`;
    }
    const f = this.floor!;
    return f.roomAt(this.host.player.position.x, this.host.player.position.z)?.spec.name ?? f.spec.name;
  }

  getPrompt(): string | null {
    if (this.olin) {
      if (this.olinDoor) return `Leave ${this.olin.layout.spec.name}`;
      if (this.atShop) return 'Go into the detailed Shop';
      return this.olinRoom ? `About ${this.olinRoom.spec.name}` : `About ${this.olin.layout.spec.name}`;
    }
    const f = this.floor;
    if (!f) return null;
    const floors = f.spec.floors;
    switch (this.nearSpot?.action) {
      case 'exit': return `Leave ${f.spec.name}`;
      case 'up': return `Up to ${floors[f.index + 1].label}`;
      case 'down': return `Down to ${floors[f.index - 1].label}`;
      case 'about': return `About ${f.spec.name}`;
    }
    if (this.atShop) return 'Go into the Shop';
    return this.nearRoom ? `About ${this.nearRoom.spec.name}` : null;
  }

  interact() {
    if (this.olin) {
      if (this.olinDoor) this.leave(true);
      else if (this.atShop) {
        this.close();
        this.host.enterShop();
      } else if (this.olinRoom) this.showRoom(this.olinRoom.spec, Math.round(polygonArea(this.olinRoom.poly)));
      else this.aboutBuilding(this.olin.layout.spec);
      return;
    }
    const f = this.floor;
    if (!f || this.busy) return;
    const a = this.nearSpot?.action;
    if (a === 'exit') this.leave(true);
    else if (a === 'up' || a === 'down') {
      this.busy = true;
      this.host.hud.fade(() => {
        this.busy = false;
        this.showFloor(f.spec, f.index + (a === 'up' ? 1 : -1), a);
      });
    } else if (a === 'about') this.aboutBuilding(f.spec);
    else if (this.atShop) {
      this.close();
      this.host.enterShop();
    } else if (this.nearRoom) this.showRoom(this.nearRoom.spec, Math.round(drawnArea(this.nearRoom)));
  }

  private aboutBuilding(s: InteriorSpec) {
    this.host.hud.showCard('BUILDING · LAYOUT IS A SKETCH', s.name, s.note, `Rooms come from sources. Where they sit is our arrangement, not a floor plan. ${this.door?.how ?? ''}`);
  }

  private get atShop(): boolean {
    return this.olin?.layout.spec.id === MAC && !!this.olinRoom?.spec.name.startsWith('Machine Shop');
  }

  /** Forget the inside without moving the player (something else is about to). */
  private close() {
    this.floor?.dispose();
    this.floor = this.door = this.olin = this.olinDoor = this.olinRoom = null;
    this.nearRoom = this.nearSpot = null;
  }

  private showRoom(s: RoomSpec, drawn: number) {
    const exists = {
      documented: 'documented by the college, its architect or its operator',
      reported: 'reported by the press or a third party',
      inferred: 'inferred',
      unverified: 'UNVERIFIED, seen only in a search result because the page would not open',
    }[s.ev];
    const listed = `${s.area} m² (${Math.round((s.area * FT2) / 10) * 10} sq ft)`;
    const size =
      s.size === 'printed'
        ? `${listed}, as printed in the source`
        : s.size === 'scaled'
          ? `about ${listed}, scaled off a published plan`
          : `our estimate, not a measurement`;
    const differs = Math.abs(drawn - s.area) > s.area * 0.1 ? ` Drawn here at about ${drawn} m².` : s.size === 'estimate' ? ` Drawn at about ${drawn} m².` : '';
    this.host.hud.showCard(
      EVIDENCE_LABEL[s.ev],
      s.name,
      s.detail || 'The source names this room and says nothing more about it.',
      `Room: ${exists}. Position: a sketch${s.floorUnknown ? ', and the floor is not confirmed' : ''}. Size: ${size}.${differs} Source: ${INTERIOR_SOURCES[s.src] ?? 'none found.'}`
    );
  }
}

/** A spot 1.8 m straight out from a door in a building's wall, and the direction that faces away from it. */
function stepOut(d: Vec2, poly: Vec2[]): { out: Vec2; yaw: number } {
  let best = Infinity;
  let n: Vec2 = [0, -1];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const L = Math.hypot(dx, dz) || 1;
    const t = Math.max(0, Math.min(1, ((d[0] - a[0]) * dx + (d[1] - a[1]) * dz) / (L * L)));
    const dist = Math.hypot(d[0] - a[0] - t * dx, d[1] - a[1] - t * dz);
    if (dist < best) {
      best = dist;
      n = [-dz / L, dx / L];
    }
  }
  if (pointInPolygon(d[0] + n[0] * 0.6, d[1] + n[1] * 0.6, poly)) n = [-n[0], -n[1]];
  return { out: [d[0] + n[0] * 1.8, d[1] + n[1] * 1.8], yaw: Math.atan2(-n[0], -n[1]) };
}
