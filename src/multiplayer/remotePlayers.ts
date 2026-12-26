import * as THREE from 'three';
import type { VehicleMode } from '../types';
import type { CampusGeo } from '../scene/geo';
import {
  buildCharacter,
  deepenedCharacterMaterial,
  lookFromCode,
  poseCheer,
  poseDive,
  poseFly,
  poseIdle,
  posePresent,
  poseScooter,
  poseSeated,
  poseSwing,
  poseThrow,
  poseWalk,
  poseWave,
  type CharacterLook,
  type CharacterRig,
} from '../gameplay/characters';
import { buildBaja, buildJetpack, buildScooter, seatRider, WebLine, type BajaModel, type JetpackModel, type ScooterModel } from '../gameplay/vehicles';
import { INTERPOLATION_DELAY_MS } from './config';
import { NameTag } from './nameTag';
import { FLAG, VEHICLE_CODES, isBusPlace, sharedSpace, type Emote, type PeerInfo, type StateTuple, type WebPoint } from './protocol';

/** One report of where a player was, on the sender's clock. */
interface Snapshot {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  flags: number;
  place: string;
  web?: WebPoint;
}

/** A gap this big between two reports is a fast travel, not a walk: jump, do not slide. */
const TELEPORT_M = 14;
/** With no newer report, keep a moving player going for this long before letting them stop. */
const EXTRAPOLATE_MS = 280;
/** How many recent reports the clock difference is taken from (about three seconds of walking). */
const LAG_WINDOW = 24;
/** A report this much older than the newest one means their clock started again. */
const CLOCK_RESTART_MS = 10_000;
/** Name tags are full strength up to here, then fade out. */
const TAG_FADE_FROM_M = 55;
const TAG_FADE_TO_M = 90;

function angleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export interface ViewContext {
  /** Where this player is (see PLACE in protocol.ts): only players in the same place are drawn. */
  place: string;
  /** Where a shuttle seat is right now, for the riders */
  seatAt(place: string): { x: number; y: number; z: number; yaw: number } | null;
  camera: THREE.PerspectiveCamera;
  /** Name-plate height as a fraction of the screen's height; 0 hides every tag. */
  tagSize: number;
}

/**
 * Another player: a body, the scooter or the Baja when they are riding, and a name tag.
 *
 * Their game only tells us where they are a few times a second, so they are drawn a moment in
 * the past (INTERPOLATION_DELAY_MS), blending between the two reports either side of that
 * moment. The animation is worked out here from how they are moving, with the same rules as the
 * local player's, so a jog, a carve on the scooter or a turn of the Baja's wheels look the same
 * on both screens.
 */
export class RemotePlayer {
  public readonly root = new THREE.Group();
  public readonly tag = new NameTag();
  public name: string;
  public lookCode: number;
  public look: CharacterLook;

  // Where they are now, on this screen
  public x = 0;
  public y = 0;
  public z = 0;
  public yaw = 0;
  public speed = 0;
  public mode: VehicleMode = 'walk';
  public place = '';
  public away = false;
  /** False until their first report arrives; until then there is nothing to draw. */
  public placed = false;
  /** The player chose not to see this one (People tab, Hide). */
  public hidden = false;
  /** When (ms) to treat them as gone, if they do not reconnect first; 0 while they are here. */
  public leavingAt = 0;

  private rig: CharacterRig;
  private scooter: ScooterModel | null = null;
  private baja: BajaModel | null = null;
  private jet: JetpackModel | null = null;
  private webLine: WebLine | null = null;
  private web: WebPoint | undefined;
  /** Climbing or falling speed, m/s. */
  private climb = 0;
  private readonly snaps: Snapshot[] = [];
  /** How long each of the last few reports took to get here, clock difference included. */
  private readonly lags: number[] = [];
  /** This screen's clock minus theirs: the quickest of those recent reports. */
  private clockOffset = Infinity;
  private airborne = false;
  private walkCycle = 0;
  private lean = 0;
  private steer = 0;
  private yawRate = 0;
  private throwT = 1;
  private emote: { kind: Emote; until: number } | null = null;
  /** Keeps a crowd of idlers out of step with each other. */
  private readonly seed: number;

  constructor(
    public readonly id: string,
    info: PeerInfo,
    private readonly geo: CampusGeo,
    private readonly env: RemoteEnv
  ) {
    this.name = info.name;
    this.lookCode = info.look;
    this.look = lookFromCode(info.look);
    this.seed = [...id].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) % 997, 7) / 50;
    this.root.rotation.order = 'YXZ';
    this.root.visible = false;
    this.rig = this.buildBody();
    this.tag.sprite.position.y = 2.18;
    this.root.add(this.tag.sprite);
    this.tag.setName(this.name);
  }

  private buildBody(): CharacterRig {
    const rig = buildCharacter(this.look, { material: this.env.bodyMaterial(), simple: this.env.simpleRigs });
    this.root.add(rig.root);
    seatRider(rig.root, this.mode, this.look.scale ?? 1);
    return rig;
  }

  /** A new name or outfit. */
  setInfo(info: PeerInfo) {
    this.name = info.name;
    if (info.look !== this.lookCode) {
      this.lookCode = info.look;
      this.look = lookFromCode(info.look);
      const old = this.rig;
      old.root.removeFromParent();
      old.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.rig = this.buildBody();
    }
    this.tag.setName(this.name);
  }

  /** A report from their game. `now` is this screen's clock (performance.now()). */
  push(s: StateTuple, now: number) {
    const [t, x, y, z, yaw, speed, flags, place, web] = s;
    const last = this.snaps[this.snaps.length - 1];
    if (last && t <= last.t) {
      // No newer than what we hold: a repeat, nothing to learn from it...
      if (last.t - t < CLOCK_RESTART_MS) return;
      // ...unless it is from long before: their clock started again, and so does the timeline
      this.snaps.length = 0;
      this.lags.length = 0;
    }
    // The quickest of the last few reports says how far apart the two clocks are. Slow ones
    // (network jitter) do not move it, so the timeline they are drawn on runs steadily
    this.lags.push(now - t);
    if (this.lags.length > LAG_WINDOW) this.lags.shift();
    this.clockOffset = Math.min(...this.lags);
    this.snaps.push({ t, x, y, z, yaw, speed, flags, place, web });
    if (this.snaps.length > 24) this.snaps.shift();
    if (!this.placed) {
      this.placed = true;
      this.x = x;
      this.y = y;
      this.z = z;
      this.yaw = yaw;
      this.place = place;
      this.applyFlags(flags);
    }
  }

  get indoors(): boolean {
    return sharedSpace(this.place) !== '';
  }

  playEmote(kind: Emote, now: number) {
    if (kind === 'throw') {
      this.throwT = 0;
      return;
    }
    this.emote = { kind, until: now + (kind === 'cheer' ? 2600 : 2400) };
  }

  private applyFlags(flags: number) {
    const mode = VEHICLE_CODES[flags & FLAG.VEHICLE_MASK] ?? 'walk';
    this.airborne = (flags & FLAG.AIRBORNE) !== 0;
    const away = (flags & FLAG.AWAY) !== 0;
    if (away !== this.away) {
      this.away = away;
      this.tag.setAway(away);
    }
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'scooter' && !this.scooter) {
      this.scooter = buildScooter({ remote: true });
      this.root.add(this.scooter.group);
      this.env.adopt(this.scooter.group);
    }
    if (mode === 'baja' && !this.baja) {
      this.baja = buildBaja({ remote: true });
      this.root.add(this.baja.group);
      this.env.adopt(this.baja.group);
    }
    if (mode === 'jetpack' && !this.jet) {
      this.jet = buildJetpack();
      this.root.add(this.jet.group);
      this.env.adopt(this.jet.group);
    }
    if (this.jet) this.jet.group.visible = mode === 'jetpack';
    if (this.scooter) this.scooter.group.visible = mode === 'scooter';
    if (this.baja) this.baja.group.visible = mode === 'baja';
    this.lean = 0;
    this.steer = 0;
    seatRider(this.rig.root, mode, this.look.scale ?? 1);
    // The Baja's roll cage and wing stand taller than a person
    this.tag.sprite.position.y = mode === 'baja' ? 2.3 : mode === 'scooter' ? 2.32 : 2.18;
  }

  /** Move to where they were a moment ago and pose the body. `dt` in seconds, `now` in milliseconds. */
  update(dt: number, now: number, view: ViewContext) {
    if (!this.placed) return;
    const rt = now - this.clockOffset - INTERPOLATION_DELAY_MS;
    const snaps = this.snaps;
    // Keep the pair of reports that straddles the moment being drawn
    while (snaps.length >= 2 && snaps[1].t <= rt) snaps.shift();
    const a = snaps[0];
    const b = snaps[1];

    let tx = a.x;
    let ty = a.y;
    let tz = a.z;
    let tyaw = a.yaw;
    let speed = a.speed;
    let flags = a.flags;
    const place = a.place;
    let web = a.web;
    let jump = false;
    if (b && rt >= a.t) {
      const far = Math.hypot(b.x - a.x, b.z - a.z) > TELEPORT_M || a.place !== b.place;
      if (!far) {
        const k = Math.min(1, Math.max(0, (rt - a.t) / Math.max(1, b.t - a.t)));
        tx = a.x + (b.x - a.x) * k;
        ty = a.y + (b.y - a.y) * k;
        tz = a.z + (b.z - a.z) * k;
        tyaw = a.yaw + angleDelta(a.yaw, b.yaw) * k;
        speed = a.speed + (b.speed - a.speed) * k;
        // Whether they are in the air or on wheels changes at once, not gradually
        if (k > 0.5) {
          flags = b.flags;
          web = b.web;
        }
      }
    } else if (!b && rt > a.t && Math.abs(a.speed) > 0.2) {
      // Nothing newer yet: carry on the way they were heading, briefly, then stand
      const ahead = Math.min(EXTRAPOLATE_MS, rt - a.t) / 1000;
      tx = a.x - Math.sin(a.yaw) * a.speed * ahead;
      tz = a.z - Math.cos(a.yaw) * a.speed * ahead;
      if (rt - a.t > EXTRAPOLATE_MS) speed = 0;
    }
    if (Math.hypot(tx - this.x, tz - this.z) > TELEPORT_M || Math.abs(ty - this.y) > 6) jump = true;
    if (place !== this.place) {
      this.place = place;
      jump = true;
    }
    this.applyFlags(flags);
    this.web = web;
    // A shuttle rider sits in the van this screen draws, not where the van was when they last reported
    const seat = isBusPlace(place) ? view.seatAt(place) : null;
    if (seat) {
      tx = seat.x;
      ty = seat.y;
      tz = seat.z;
      tyaw = seat.yaw;
      speed = 0;
      jump = true;
    }

    // Ease toward the target: hides the small steps between blending and carrying on
    const ease = jump ? 1 : Math.min(1, dt * 20);
    const prevYaw = this.yaw;
    const prevY = this.y;
    this.x += (tx - this.x) * ease;
    this.y += (ty - this.y) * ease;
    this.z += (tz - this.z) * ease;
    this.yaw += angleDelta(this.yaw, tyaw) * ease;
    this.speed = speed;
    const rawRate = dt > 0 && !jump ? angleDelta(prevYaw, this.yaw) / dt : 0;
    this.climb += ((dt > 0 && !jump ? (this.y - prevY) / dt : 0) - this.climb) * Math.min(1, dt * 10);
    this.yawRate += (rawRate - this.yawRate) * Math.min(1, dt * 12);

    const visible = !this.hidden && sharedSpace(this.place) === sharedSpace(view.place);
    this.root.visible = visible;
    if (!visible || !this.web) this.webLine?.hide();
    if (!visible) return;
    this.root.position.set(this.x, this.y, this.z);

    if (seat) {
      this.root.rotation.set(0, this.yaw, 0);
      poseSeated(this.rig, 0);
    } else this.pose(dt, now / 1000);

    // The tag: constant size on screen, fading out with distance
    const dist = view.camera.position.distanceTo(this.root.position);
    const fade = 1 - Math.min(1, Math.max(0, (dist - TAG_FADE_FROM_M) / (TAG_FADE_TO_M - TAG_FADE_FROM_M)));
    this.tag.layout(now, view.tagSize, view.tagSize > 0 ? fade : 0, view.camera.fov);
  }

  /** The same animation rules as PlayerController.update, driven by how they are moving. */
  private pose(dt: number, t: number) {
    const rig = this.rig;
    const speed = this.speed;
    if (this.mode === 'scooter' && this.scooter) {
      const leanTarget = Math.max(-0.34, Math.min(0.34, this.yawRate * 0.085 * Math.min(1, speed / 8)));
      this.lean += (leanTarget - this.lean) * Math.min(1, dt * 7);
      poseScooter(rig, this.lean, t, Math.min(1, speed / 12));
      for (const w of this.scooter.wheels) w.rotation.x -= (speed * dt) / 0.115;
      this.scooter.steer.rotation.y = Math.max(-0.5, Math.min(0.5, this.yawRate * 0.16));
    } else if (this.mode === 'baja' && this.baja) {
      this.lean = 0;
      // The wheel turns against the way the buggy is swinging (and the other way in reverse)
      const turn = Math.max(-1, Math.min(1, -this.yawRate / 1.7)) * (speed >= -0.2 ? 1 : -1);
      this.steer += (turn * 0.35 - this.steer) * Math.min(1, dt * 10);
      poseSeated(rig, this.steer / 0.35);
      const g = this.baja.group;
      for (const w of this.baja.wheels) w.rotation.x -= (speed * dt) / 0.44;
      g.position.y = Math.sin(t * 18) * Math.min(Math.abs(speed) / 24, 1) * 0.045;
      g.rotation.z = this.steer * Math.min(Math.abs(speed) / 14, 1) * 0.25;
      if (!this.indoors) {
        const n = this.geo.getTerrainNormal(this.x, this.z, scratch);
        const slope = Math.asin(Math.max(-0.35, Math.min(0.35, -Math.sin(this.yaw) * n.x - Math.cos(this.yaw) * n.z)));
        g.rotation.x = -slope;
      }
    } else {
      this.lean = 0;
      if (this.airborne && this.mode === 'jetpack') {
        poseFly(rig, t + this.seed, Math.min(1, speed / 22));
      } else if (this.airborne && this.mode === 'web') {
        if (this.web) poseSwing(rig, Math.max(-1, Math.min(1, this.climb / 9)));
        else poseDive(rig, t + this.seed);
      } else if (this.airborne) {
        // In the air: knees up, arms out
        poseWalk(rig, 0.9, 1.25);
        rig.hips.position.y -= 0.02;
      } else if (speed > 0.3) {
        const run = speed > 7.5;
        this.walkCycle += dt * speed * (run ? 1.45 : 1.9);
        poseWalk(rig, this.walkCycle, run ? 1.7 : Math.min(1.25, 0.25 + speed / 6.2));
      } else {
        poseIdle(rig, t, this.seed);
      }
    }
    const flying = this.mode === 'jetpack' && this.airborne;
    this.root.rotation.set(flying ? -Math.min(0.55, speed * 0.022) : 0, this.yaw, this.lean);
    this.jet?.burn(flying ? Math.max(0.2, Math.min(1, 0.5 + this.climb / 14)) : 0, t + this.seed);
    if (this.web) {
      this.webLine ??= new WebLine();
      if (!this.webLine.mesh.parent) this.root.parent?.add(this.webLine.mesh);
      this.webLine.stretch(
        scratch.set(this.x + Math.cos(this.yaw) * 0.24, this.y + 1.98, this.z - Math.sin(this.yaw) * 0.24),
        scratchB.set(...this.web)
      );
    }

    if (this.throwT < 1) {
      this.throwT = Math.min(1, this.throwT + dt / 0.42);
      if (this.throwT < 1) poseThrow(rig, this.throwT);
    } else if (this.emote && t * 1000 < this.emote.until && this.mode === 'walk' && speed < 0.3 && !this.airborne) {
      if (this.emote.kind === 'cheer') poseCheer(rig, t);
      else if (this.emote.kind === 'wave') poseWave(rig, t);
      else posePresent(rig, t);
    }
  }

  dispose() {
    this.webLine?.dispose();
    this.root.removeFromParent();
    this.tag.dispose();
    // Materials are shared between players; the geometry is this player's own
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}

const scratch = new THREE.Vector3();
const scratchB = new THREE.Vector3();

/** What every remote player shares. */
interface RemoteEnv {
  bodyMaterial(): THREE.MeshLambertMaterial;
  simpleRigs: boolean;
  /** Hand a newly built object to the PS2 look so it gets the grain and flat shading. */
  adopt(obj: THREE.Object3D): void;
}

export interface RemotePlayersOptions {
  /** Phones: limbs in one piece (half the draw calls a player). */
  simpleRigs: boolean;
  adopt(obj: THREE.Object3D): void;
}

/** Everyone else in the room. */
export class RemotePlayers {
  public readonly group = new THREE.Group();
  private readonly byId = new Map<string, RemotePlayer>();
  private material: THREE.MeshLambertMaterial | null = null;
  private readonly env: RemoteEnv;

  constructor(
    private readonly geo: CampusGeo,
    opts: RemotePlayersOptions
  ) {
    this.env = {
      // One material for every remote body, deepened like the local player's so an outfit is the
      // same colour on every screen in the PS2 look
      bodyMaterial: () => (this.material ??= deepenedCharacterMaterial(1.7)),
      simpleRigs: opts.simpleRigs,
      adopt: opts.adopt,
    };
  }

  get size(): number {
    return this.byId.size;
  }

  get(id: string): RemotePlayer | undefined {
    return this.byId.get(id);
  }

  list(): RemotePlayer[] {
    return [...this.byId.values()];
  }

  /** Add a player, or update one we already know. Returns the player and whether they are new. */
  upsert(info: PeerInfo): { player: RemotePlayer; added: boolean } {
    const known = this.byId.get(info.id);
    if (known) {
      known.setInfo(info);
      known.leavingAt = 0;
      return { player: known, added: false };
    }
    const player = new RemotePlayer(info.id, info, this.geo, this.env);
    this.byId.set(info.id, player);
    this.group.add(player.root);
    this.env.adopt(player.root);
    return { player, added: true };
  }

  remove(id: string) {
    const p = this.byId.get(id);
    if (!p) return;
    this.byId.delete(id);
    p.dispose();
  }

  clear() {
    for (const id of [...this.byId.keys()]) this.remove(id);
  }

  update(dt: number, now: number, view: ViewContext) {
    for (const p of this.byId.values()) p.update(dt, now, view);
  }
}
