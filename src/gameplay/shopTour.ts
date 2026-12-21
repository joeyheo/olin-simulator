import * as THREE from 'three';
import type { Vec2 } from '../types';
import type { CampusHUD } from '../ui/hud';
import type { PlayerController } from './player';
import type { SoundEngine } from './audio';
import { SHOP_INTRO, SHOP_ORIGIN, type ShopInterior, type ShopRoom } from '../scene/shopInterior';
import { buildCharacter, poseIdle, posePresent, poseWalk, poseWave, type CharacterLook, type CharacterRig } from './characters';

export interface ShopTourHost {
  hud: CampusHUD;
  player: PlayerController;
  sound: SoundEngine;
  shop: ShopInterior;
  /** The tour finished (`result` set) or was dropped (`null`). */
  onDone(result: string | null): void;
  /** The player chose to walk out. */
  onLeave(): void;
}

type Phase = 'off' | 'lead' | 'ready' | 'talk' | 'wrap';

/**
 * "Olin Shop Tours": Marcus, a Shop Assistant, walks the player through every space on the Shop
 * floor in order. He leads, waits if you fall behind, and says a line or two in each room.
 * Progress survives leaving and coming back (until the page reloads). Without the tour running,
 * the Shop is free to wander: every door has a card, and the way out is where you came in.
 */
export class ShopTour {
  public readonly group = new THREE.Group();
  private readonly guide: CharacterRig;
  /** Guide position in the Shop's own coordinates. */
  private gx = 3.4;
  private gz = 1.3;
  private gyaw = -Math.PI / 2;
  private path: Vec2[] = [];
  private walkPhase = 0;

  private phase: Phase = 'off';
  private stopIdx = 0;
  private line = 0;
  private readonly visited = new Set<string>();
  private nearRoom: ShopRoom | null = null;
  private nearExit = false;
  private nearIntro = false;
  private wrapLines: string[] = [];

  constructor(
    private readonly host: ShopTourHost,
    look: CharacterLook
  ) {
    this.guide = buildCharacter(look);
    this.group.add(this.guide.root);
    this.group.visible = false;
    this.placeGuide();
  }

  get touring(): boolean {
    return this.phase !== 'off';
  }

  get complete(): boolean {
    return this.visited.size >= this.host.shop.rooms.length;
  }

  /** Called as the player steps inside. `tour` starts (or resumes) the guided tour. */
  enter(tour: boolean) {
    this.gx = 4.2;
    this.gz = 1.4;
    this.gyaw = Math.PI / 2;
    this.path = [];
    this.placeGuide();
    if (tour && !this.complete) {
      this.stopIdx = this.host.shop.rooms.findIndex((r) => !this.visited.has(r.id));
      this.phase = 'lead';
      this.setPathTo(this.host.shop.rooms[this.stopIdx]);
      this.syncHud();
    } else {
      this.phase = 'off';
    }
  }

  /** The ✕ on the quest bar: stop following, keep exploring. */
  stop() {
    if (this.phase === 'off') return;
    this.endTalk();
    this.phase = 'off';
    this.clearHud();
    this.host.hud.showToast('Tour paused. Marcus will pick up where you left off.');
    this.host.onDone(null);
  }

  /** The player is walking out. */
  leave() {
    if (this.phase !== 'off') {
      this.endTalk();
      this.phase = 'off';
      this.clearHud();
      this.host.onDone(null);
    }
  }

  private endTalk() {
    this.host.hud.hideSubtitle();
    this.host.player.frozen = false;
  }

  private clearHud() {
    const { hud } = this.host;
    hud.setQuestTracker(null);
    hud.setObjective(null);
    hud.setQuestTargets([]);
  }

  private syncHud() {
    const { hud, shop } = this.host;
    const room = shop.rooms[this.stopIdx];
    hud.setQuestTracker({ title: 'Olin Shop Tours', count: `Stops ${this.visited.size}/${shop.rooms.length}` });
    if (room) {
      hud.setObjective(`Follow [[Marcus]] to [[${room.name}]]`);
      const [wx, wz] = shop.standWorld(room);
      hud.setQuestTargets([{ x: wx, z: wz }]);
    }
  }

  private setPathTo(room: ShopRoom) {
    this.path = this.host.shop.route([this.gx, this.gz], room.stand);
  }

  private placeGuide() {
    this.guide.root.position.set(SHOP_ORIGIN[0] + this.gx, 0, SHOP_ORIGIN[1] + this.gz);
    this.guide.root.rotation.y = this.gyaw;
  }

  getPrompt(): string | null {
    if (this.phase === 'talk' || this.phase === 'wrap') return null;
    if (this.nearExit) return 'Leave the Shop';
    if (this.nearRoom) return `About ${this.nearRoom.name}`;
    if (this.nearIntro) return 'About the Shop';
    return null;
  }

  /** E, or a tap on the prompt. */
  interact(): boolean {
    if (this.phase === 'talk' || this.phase === 'wrap') {
      this.nextLine();
      return true;
    }
    const { hud } = this.host;
    if (this.nearExit) {
      this.host.onLeave();
      return true;
    }
    if (this.nearRoom) {
      hud.showCard(`${this.nearRoom.room} • THE SHOP`, this.nearRoom.name, this.nearRoom.body, this.nearRoom.fact);
      return true;
    }
    if (this.nearIntro) {
      hud.showCard(SHOP_INTRO.kicker, SHOP_INTRO.title, SHOP_INTRO.body, SHOP_INTRO.fact);
      return true;
    }
    return false;
  }

  /** A tap on the subtitles. */
  nextLine() {
    const { hud, shop, sound } = this.host;
    if (this.phase === 'talk') {
      const room = shop.rooms[this.stopIdx];
      this.line++;
      if (this.line < room.lines.length) {
        hud.showSubtitle('Marcus', room.lines[this.line]);
        sound.playQuestBlip(0);
        return;
      }
      // Stop done
      this.endTalk();
      this.visited.add(room.id);
      sound.playQuestBlip(2);
      const next = shop.rooms.findIndex((r) => !this.visited.has(r.id));
      if (next < 0) {
        this.phase = 'wrap';
        this.line = 0;
        this.wrapLines = [
          'That is the whole floor. Upstairs: the Photo Studio in MAC 202 and the Mini Wood Shop in MAC 207.',
          'We are staffed weekdays, nine to six. Get trained, bring a buddy, and go make something.',
        ];
        this.host.player.frozen = true;
        hud.setObjective(null);
        hud.setQuestTargets([]);
        hud.setQuestTracker({ title: 'Olin Shop Tours', count: `Stops ${this.visited.size}/${shop.rooms.length}` });
        hud.showSubtitle('Marcus', this.wrapLines[0]);
        return;
      }
      this.stopIdx = next;
      this.phase = 'lead';
      this.setPathTo(shop.rooms[next]);
      this.syncHud();
    } else if (this.phase === 'wrap') {
      this.line++;
      if (this.line < this.wrapLines.length) {
        hud.showSubtitle('Marcus', this.wrapLines[this.line]);
        sound.playQuestBlip(0);
        return;
      }
      this.endTalk();
      this.phase = 'off';
      this.clearHud();
      this.host.onDone(`${shop.rooms.length} of ${shop.rooms.length} stops`);
    }
  }

  update(dt: number, elapsed: number, pos: THREE.Vector3) {
    const { shop, hud, player } = this.host;
    const lx = pos.x - SHOP_ORIGIN[0];
    const lz = pos.z - SHOP_ORIGIN[1];
    const toPlayer = Math.hypot(lx - this.gx, lz - this.gz);

    // What is within reach: the way out, a door card, the welcome sign
    this.nearExit = Math.hypot(pos.x - shop.exit[0], pos.z - shop.exit[1]) < 1.7;
    this.nearRoom = null;
    for (const r of shop.rooms) {
      const [dx, dz] = shop.doorWorld(r);
      if (Math.hypot(pos.x - dx, pos.z - dz) < 1.5) this.nearRoom = r;
    }
    this.nearIntro = !this.nearRoom && !this.nearExit && Math.hypot(lx - 6.4, lz) < 1.8;

    const facePlayer = () => {
      this.gyaw = Math.atan2(-(lx - this.gx), -(lz - this.gz));
    };

    if (this.phase === 'lead') {
      // Walk ahead, but never leave the player behind
      if (toPlayer > 9.5 && this.path.length > 0) {
        facePlayer();
        poseWave(this.guide, elapsed);
      } else if (this.path.length > 0) {
        const [tx, tz] = this.path[0];
        const dx = tx - this.gx;
        const dz = tz - this.gz;
        const d = Math.hypot(dx, dz);
        const step = 3.5 * dt;
        if (d <= step) {
          this.gx = tx;
          this.gz = tz;
          this.path.shift();
        } else {
          this.gx += (dx / d) * step;
          this.gz += (dz / d) * step;
          this.gyaw = Math.atan2(-dx, -dz);
        }
        this.walkPhase += dt * 3.5 * 3.6;
        poseWalk(this.guide, this.walkPhase, 1.0);
      }
      if (this.path.length === 0) this.phase = 'ready';
    } else if (this.phase === 'ready') {
      facePlayer();
      posePresent(this.guide, elapsed);
      const room = shop.rooms[this.stopIdx];
      const d = Math.hypot(lx - room.stand[0], lz - room.stand[1]);
      if (d < 3.4 || toPlayer < 2.6) {
        this.phase = 'talk';
        this.line = 0;
        player.frozen = true;
        hud.hideInfoCard();
        hud.setObjective(null);
        hud.showQuestTitle(room.name, room.room);
        hud.showSubtitle('Marcus', room.lines[0]);
      }
    } else if (this.phase === 'talk' || this.phase === 'wrap') {
      facePlayer();
      posePresent(this.guide, elapsed);
    } else {
      // Not touring: he hangs around and says hello
      if (toPlayer < 6) {
        facePlayer();
        poseWave(this.guide, elapsed);
      } else poseIdle(this.guide, elapsed);
    }
    this.placeGuide();
  }

  /** For automated play-tests: put the guide at the end of his walk. */
  debugSkipWalk() {
    const last = this.path[this.path.length - 1];
    if (!last) return;
    this.gx = last[0];
    this.gz = last[1];
    this.path = [];
  }

  /** For automated play-tests. */
  debugState() {
    return { phase: this.phase, stop: this.stopIdx, visited: this.visited.size, guide: [this.gx, this.gz], path: this.path.length };
  }
}
