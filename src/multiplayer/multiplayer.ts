import * as THREE from 'three';
import type { VehicleMode } from '../types';
import type { CampusGeo } from '../scene/geo';
import type { PlayerController } from '../gameplay/player';
import { lookFromCode, randomLookCode, FILM_LOOK_CODE } from '../gameplay/characters';
import { AWAY_TIMEOUT_MS, IDLE_TIMEOUT_MS, SEND_INTERVAL_MS, relayBaseUrl } from './config';
import { RelayConnection, type NetFailure, type NetStatus } from './connection';
import { NameTag } from './nameTag';
import { RemotePlayers, type RemotePlayer } from './remotePlayers';
import {
  EMOTES,
  FLAG,
  MAX_CHAT_LENGTH,
  MAX_PLAYERS,
  PHRASES,
  PROTOCOL_VERSION,
  VEHICLE_CODES,
  cleanName,
  cleanText,
  isPublicRoom,
  isRoomId,
  newRoomCode,
  publicRoomIds,
  sharedSpace,
  type Emote,
  type ServerMessage,
  type StateTuple,
  type Welcome,
} from './protocol';

/** What multiplayer needs from the rest of the game. */
export interface MultiplayerHost {
  geo: CampusGeo;
  player: PlayerController;
  /** Where remote players are added. */
  scene: THREE.Scene;
  /** Phones draw other players with simpler bodies. */
  touch: boolean;
  /** Hand new objects to the PS2 look. */
  adopt(obj: THREE.Object3D): void;
  toast(msg: string): void;
  /** Where a shuttle seat is right now (see RemotePlayers) */
  seatAt(place: string): { x: number; y: number; z: number; yaw: number } | null;
}

/** What the game loop tells multiplayer each frame. */
export interface FrameState {
  /** Past the title screen. */
  playing: boolean;
  /** The pause menu is open. */
  paused: boolean;
  /** Where the local player is: '' outdoors, or a building floor, the Shop or a shuttle seat (see protocol.ts). */
  place: string;
  /** Photo mode: no name tags in the shot. */
  photoMode: boolean;
  /** The PS2 look draws at about 480 lines, so tags need to be a little bigger to read. */
  retro: boolean;
  /** The game clock (stops while paused), for the local player's own emotes. */
  elapsed: number;
}

/** One other player, as the People list and the maps show them. */
export interface Person {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  mode: VehicleMode;
  /** See `place` in protocol.ts. */
  place: string;
  indoors: boolean;
  /** In the same building and on the same floor as the local player (or both outdoors) */
  here: boolean;
  away: boolean;
  /** The player chose to hide them. */
  hidden: boolean;
}

interface Profile {
  version: 1;
  name: string;
  /** Outfit code, or null until the player first goes online (their avatar stays the film student until then). */
  look: number | null;
  /** Was online when they last played: go online again next time. */
  online: boolean;
  nameTags: boolean;
}

const STORE_KEY = 'olin-sim:multiplayer:v1';
/** How long a player who dropped is kept on screen, in case they are only reconnecting. */
const LEAVE_GRACE_MS = 2500;
/** Comings and goings are announced in a room of up to this many others; a busy room would be nothing but notices. */
const QUIET_ROOM = 6;

function loadProfile(): Profile {
  const fresh: Profile = { version: 1, name: `Oliner ${100 + Math.floor(Math.random() * 900)}`, look: null, online: false, nameTags: true };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return fresh;
    const saved = JSON.parse(raw) as Partial<Profile>;
    if (!saved || saved.version !== 1) return fresh;
    return {
      version: 1,
      name: cleanName(saved.name),
      look: typeof saved.look === 'number' && Number.isSafeInteger(saved.look) && saved.look >= 0 ? saved.look : null,
      online: saved.online === true,
      nameTags: saved.nameTags !== false,
    };
  } catch {
    // Private mode or blocked storage: a fresh profile for this visit
    return fresh;
  }
}

/** A secret for this page load; the relay turns it into this player's public id. */
function newKey(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function normalizeAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Other people on campus.
 *
 * Going online joins a room on the relay: the shared public campus (campus-1, then campus-2
 * when that is full...) or, with ?room=<code> in the address, a private room for whoever has
 * the link. Everyone in a room sees each other walk, ride, wave and say preset lines; private
 * rooms can also type. Quests, time of day and season stay each player's own.
 *
 * This class owns the connection, sends where the local player is, and keeps the remote
 * players. The People panel, the dock and the say bar (src/ui/people.ts) are drawn from it.
 */
export class Multiplayer {
  /** False when the game was built without a relay address: there is no multiplayer to offer. */
  public readonly available: boolean;
  public readonly players: RemotePlayers;
  /** Status, room, the people in it or the profile changed: redraw the UI. */
  public onChange: (() => void) | null = null;
  /** Someone said something (a preset line or typed chat). */
  public onSay: ((who: string, text: string, mine: boolean) => void) | null = null;
  /** Someone came or went: a line for the feed (a toast when nothing is listening). */
  public onNotice: ((text: string) => void) | null = null;

  private readonly conn: RelayConnection | null;
  private readonly profile = loadProfile();
  private readonly key = newKey();
  private readonly selfTag = new NameTag();

  private welcome: Welcome | null = null;
  private lastFailure: NetFailure | null = null;
  /** The private room named in the address bar, if any. */
  private roomCode: string | null = null;
  /** The player has pressed Explore at least once. */
  private started = false;
  /** Offline only because the player went idle or away; comes back when they do. */
  private parked = false;
  private wasOnline = false;

  // Sending
  private lastSentAt = 0;
  private lastSent: StateTuple | null = null;
  /** Someone joined (or we did): send where we are even if we are standing still. */
  private keyframeDue = false;
  private paused = false;
  private lastInputAt = performance.now();
  private awaySince = 0;
  private hiddenTimer = 0;

  constructor(private readonly host: MultiplayerHost) {
    const base = relayBaseUrl();
    this.available = base !== null;
    this.players = new RemotePlayers(host.geo, { simpleRigs: host.touch, adopt: host.adopt });
    host.scene.add(this.players.group);

    const code = new URLSearchParams(location.search).get('room')?.toLowerCase();
    this.roomCode = isRoomId(code) ? code : null;

    // The player's own speech bubble rides above their head like everyone else's
    this.selfTag.sprite.position.y = 2.18;
    host.player.root.add(this.selfTag.sprite);

    if (this.profile.look !== null) host.player.setLook(lookFromCode(this.profile.look));
    // A quest's throw or cheer is something the others should see too
    host.player.onAction = (kind) => this.conn?.send(['e', EMOTES.indexOf(kind)]);

    this.conn = base
      ? new RelayConnection(base, {
          onStatus: (s) => this.statusChanged(s),
          onWelcome: (w) => this.welcomed(w),
          onMessage: (m) => this.received(m),
          onFail: (reason) => this.failed(reason),
        })
      : null;

    if (this.available) {
      for (const ev of ['keydown', 'pointerdown', 'wheel'] as const) window.addEventListener(ev, () => this.noteInput(), { passive: true });
      document.addEventListener('visibilitychange', () => this.visibilityChanged());
      // Closing the tab says goodbye at once instead of leaving a ghost until the socket times out
      window.addEventListener('pagehide', () => this.conn?.disconnect());
    }
  }

  // ---------------------------------------------------------------- what the UI reads

  get status(): NetStatus {
    return this.conn?.status ?? 'offline';
  }

  /** Why the last attempt gave up, until the next one starts. */
  get failure(): NetFailure | null {
    return this.lastFailure;
  }

  /** The room we are in, or null. */
  get room(): string | null {
    return this.welcome?.room ?? null;
  }

  /** The private room this page was opened for (or switched to), whether or not we are in it yet. */
  get invite(): string | null {
    return this.roomCode && !isPublicRoom(this.roomCode) ? this.roomCode : null;
  }

  get chatAllowed(): boolean {
    return this.welcome?.chat === true;
  }

  get maxPlayers(): number {
    return this.welcome?.max ?? MAX_PLAYERS;
  }

  get name(): string {
    return this.profile.name;
  }

  get nameTags(): boolean {
    return this.profile.nameTags;
  }

  /** True once the player has an outfit of their own (false: still the student from the film). */
  get hasOwnOutfit(): boolean {
    return this.profile.look !== null && this.profile.look !== FILM_LOOK_CODE;
  }

  /** Offline for now because the player stepped away; they go back online by themselves. */
  get idle(): boolean {
    return this.parked;
  }

  /** How many other players are in the room. */
  get others(): number {
    return this.players.size;
  }

  /** Everyone else in the room whose position we know, nearest first. */
  people(): Person[] {
    const me = this.host.player.position;
    return this.players
      .list()
      .filter((p) => p.placed)
      .map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, yaw: p.yaw, mode: p.mode, place: p.place, indoors: p.indoors, here: sharedSpace(p.place) === sharedSpace(this.place), away: p.away, hidden: p.hidden }))
      .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
  }

  /** A link that opens the game in this private room. */
  inviteLink(): string {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    if (this.invite) url.searchParams.set('room', this.invite);
    return url.toString();
  }

  // ---------------------------------------------------------------- what the UI does

  /** The player pressed Explore: go online if they were last time, or if they came by an invite link. */
  start() {
    if (this.started) return;
    this.started = true;
    if (this.available && (this.profile.online || this.invite)) this.goOnline();
  }

  goOnline() {
    // Already on the way (or there): nothing to do
    if (!this.conn || this.status !== 'offline') return;
    this.parked = false;
    this.lastFailure = null;
    this.lastInputAt = performance.now();
    // The first time online, the player gets an outfit of their own, so a room is not all film students
    if (this.profile.look === null) {
      this.profile.look = randomLookCode();
      this.host.player.setLook(lookFromCode(this.profile.look));
    }
    this.profile.online = true;
    this.save();
    this.connect();
  }

  goOffline() {
    this.parked = false;
    this.profile.online = false;
    this.save();
    this.disconnect();
    this.changed();
  }

  setName(name: string) {
    const clean = cleanName(name);
    if (clean === this.profile.name) return;
    this.profile.name = clean;
    this.save();
    this.sendProfile();
    this.changed();
  }

  /** A new random outfit. */
  shuffleOutfit() {
    this.setLook(randomLookCode());
  }

  /** Back to the student from the campus film. */
  useFilmOutfit() {
    this.setLook(FILM_LOOK_CODE);
  }

  setNameTags(on: boolean) {
    this.profile.nameTags = on;
    this.save();
    this.changed();
  }

  /** Leave the public campus for a new private room; the address bar becomes the invite link. */
  startPrivateRoom() {
    this.switchRoom(newRoomCode());
  }

  /** Back to the shared public campus. */
  joinPublic() {
    this.switchRoom(null);
  }

  /** A wave, a cheer or a point. Returns false when it cannot show: gestures are for standing on your own feet. */
  emote(kind: Exclude<Emote, 'throw'>): boolean {
    if (this.host.player.vehicleMode !== 'walk') return false;
    this.host.player.playEmote(kind, kind === 'cheer' ? 2.6 : 2.4, this.elapsed);
    this.conn?.send(['e', EMOTES.indexOf(kind)]);
    return true;
  }

  sayPhrase(index: number) {
    const text = PHRASES[index];
    if (!text || !this.conn?.send(['q', index])) return;
    this.said(text);
  }

  /** Typed chat. Returns false when the room does not allow it or there is nothing to send. */
  sayText(text: string): boolean {
    const clean = cleanText(text, MAX_CHAT_LENGTH);
    if (!clean || !this.chatAllowed || !this.conn?.send(['c', clean])) return false;
    this.said(clean);
    return true;
  }

  /** Stop (or start again) drawing one player and hearing what they say. Only on this screen. */
  setHidden(id: string, hidden: boolean) {
    const p = this.players.get(id);
    if (!p) return;
    p.hidden = hidden;
    this.changed();
  }

  // ---------------------------------------------------------------- the game loop

  private elapsed = 0;
  private place = '';
  private playing = false;
  /** The relay's clock minus this device's, ms. Every player in a room reads the shuttle's timetable from the relay's clock. */
  public clockOffset = 0;

  /** Every frame, paused or not: other players keep moving behind the pause menu. */
  update(dt: number, camera: THREE.PerspectiveCamera, frame: FrameState) {
    if (!this.available) return;
    const now = performance.now();
    this.elapsed = frame.elapsed;
    this.place = frame.place;
    this.playing = frame.playing;
    // Closing the pause menu is the player coming back (an open menu keeps its key presses to itself)
    if (this.paused && !frame.paused) this.noteInput();
    this.paused = frame.paused;
    const online = this.status === 'online';

    // Stepped away for a while: free the place in the room until they are back
    const away = frame.paused || document.hidden;
    this.awaySince = away ? this.awaySince || now : 0;
    if (online && frame.playing && ((away && now - this.awaySince > AWAY_TIMEOUT_MS) || now - this.lastInputAt > IDLE_TIMEOUT_MS)) {
      this.park();
      return;
    }

    if (online && frame.playing) this.sendState(now, frame.paused);

    // Players who dropped and did not come back
    for (const p of this.players.list()) {
      if (p.leavingAt && now > p.leavingAt) {
        const wasSeen = p.placed;
        this.players.remove(p.id);
        if (wasSeen && this.players.size < QUIET_ROOM) this.notice(`${p.name} left`);
        this.changed();
      }
    }

    // The name plate's height in CSS pixels: about 3% of the screen's short side, never under 22 px
    // (a phone, either way up) or over 44 (a 4K monitor). The PS2 look draws the short side at about
    // 480 lines, and a plate needs 21 of them to read, so there it takes a bigger share of the screen.
    const short = Math.min(window.innerWidth, window.innerHeight);
    let plate = Math.min(44, Math.max(22, 0.034 * short));
    if (frame.retro) plate = Math.max(plate, (21 * short) / 480);
    const tagSize = frame.photoMode || !frame.playing ? 0 : plate / Math.max(1, window.innerHeight);
    const showNames = this.profile.nameTags;
    for (const p of this.players.list()) p.tag.showName = showNames;
    this.players.update(dt, now, { place: frame.place, seatAt: this.host.seatAt, camera, tagSize });
    // The player's own bubble (there is nothing to see of it in first person)
    const own = this.host.player.cameraMode === 'first' ? 0 : 1;
    this.selfTag.layout(now, tagSize, tagSize > 0 ? own : 0, camera.fov);
  }

  // ---------------------------------------------------------------- connection

  private connect() {
    if (!this.conn) return;
    this.welcome = null;
    this.players.clear();
    this.lastSent = null;
    const rooms = this.roomCode ? [this.roomCode] : publicRoomIds();
    this.conn.connect(rooms, () => ({ v: PROTOCOL_VERSION, key: this.key, name: this.profile.name, look: this.profile.look ?? FILM_LOOK_CODE }));
  }

  private disconnect() {
    this.conn?.disconnect();
    this.welcome = null;
    this.players.clear();
    this.wasOnline = false;
  }

  private switchRoom(code: string | null) {
    this.roomCode = code;
    // Keep the address bar in step, so copying it (or reloading) lands in the same room
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    history.replaceState(history.state, '', url);
    if (this.profile.online && !this.parked) this.connect();
    this.changed();
  }

  /** The player did something: they are here, and back online if they had been parked. */
  private noteInput() {
    this.lastInputAt = performance.now();
    if (this.parked && !document.hidden) this.unpark();
  }

  /** Go offline because the player stepped away. They come back with `unpark`. */
  private park() {
    this.parked = true;
    this.disconnect();
    this.changed();
  }

  private unpark() {
    if (!this.parked) return;
    this.parked = false;
    this.lastInputAt = performance.now();
    this.awaySince = 0;
    if (this.profile.online) this.connect();
  }

  private visibilityChanged() {
    window.clearTimeout(this.hiddenTimer);
    if (document.hidden) {
      // Frames stop in a background tab, so a timer does the waiting; tell the room we are away first
      if (this.status === 'online') {
        this.sendState(performance.now(), true, true);
        this.hiddenTimer = window.setTimeout(() => {
          if (document.hidden && this.status !== 'offline') this.park();
        }, AWAY_TIMEOUT_MS);
      }
    } else if (this.parked) {
      this.unpark();
    }
  }

  private statusChanged(status: NetStatus) {
    if (status === 'reconnecting' && this.wasOnline) this.host.toast('Connection lost. Getting you back online…');
    this.changed();
  }

  private welcomed(w: Welcome) {
    const again = this.wasOnline && this.welcome?.room === w.room;
    this.welcome = w;
    this.wasOnline = true;
    if (w.now) this.clockOffset = w.now - Date.now();
    this.lastFailure = null;
    // Whoever is in the welcome is here; anyone we knew who is not has left while we were away
    const here = new Set(w.peers.map((p) => p.id));
    for (const p of this.players.list()) if (!here.has(p.id)) this.players.remove(p.id);
    for (const peer of w.peers) this.players.upsert(peer);
    this.keyframeDue = true;
    this.lastSent = null;
    if (again) {
      this.host.toast('Back online');
    } else {
      const others = w.peers.length;
      const where = isPublicRoom(w.room) ? 'the public campus' : 'a private room';
      const who = others === 0 ? 'Nobody else is here yet' : others === 1 ? '1 other person is here' : `${others} other people are here`;
      this.host.toast(`You're online in ${where}. ${who}.`);
    }
    this.changed();
  }

  private received(m: Exclude<ServerMessage, ['w', Welcome]>) {
    const now = performance.now();
    switch (m[0]) {
      case 'j': {
        const { player, added } = this.players.upsert(m[1]);
        // They need to know where we are, even if we are standing still
        this.keyframeDue = true;
        // No frames run in a background tab, so nothing would ever send it: answer from here
        if (document.hidden && this.playing) this.sendState(now, true, true);
        if (added && this.players.size <= QUIET_ROOM) this.notice(`${player.name} joined`);
        this.changed();
        break;
      }
      case 'l': {
        const p = this.players.get(m[1]);
        // Not gone yet: a dropped connection usually comes straight back
        if (p && !p.leavingAt) p.leavingAt = now + LEAVE_GRACE_MS;
        break;
      }
      case 's': {
        const p = this.players.get(m[1]);
        if (!p) break;
        const first = !p.placed;
        p.push(m[2], now);
        // Their first report: now there is someone to list and to draw on the map
        if (first) this.changed();
        break;
      }
      case 'e':
        this.players.get(m[1])?.playEmote(EMOTES[m[2]], now);
        break;
      case 'q':
        this.heard(this.players.get(m[1]), PHRASES[m[2]], now);
        break;
      case 'c':
        this.heard(this.players.get(m[1]), m[2], now);
        break;
      case 'n':
        this.players.upsert({ id: m[1], ...m[2] });
        this.changed();
        break;
    }
  }

  private failed(reason: NetFailure) {
    this.lastFailure = reason;
    this.welcome = null;
    this.players.clear();
    this.wasOnline = false;
    const why =
      reason === 'full'
        ? this.invite
          ? 'That room is full.'
          : 'Every room is full right now. Try again in a bit.'
        : reason === 'version'
          ? 'This page is out of date. Reload it to play online.'
          : "Can't reach the multiplayer server. You're exploring solo for now.";
    this.host.toast(why);
    this.changed();
  }

  // ---------------------------------------------------------------- sending and saying

  private sendState(now: number, away: boolean, force = false) {
    if (!this.conn) return;
    const p = this.host.player;
    const flags =
      Math.max(0, VEHICLE_CODES.indexOf(p.vehicleMode)) |
      (p.grounded ? 0 : FLAG.AIRBORNE) |
      (away ? FLAG.AWAY : 0);
    const next: StateTuple = [Math.round(now), round2(p.position.x), round2(p.position.y), round2(p.position.z), round2(normalizeAngle(p.yaw)), Math.round(p.speed * 10) / 10, flags, this.place];
    if (p.web && !this.place) next[8] = [round2(p.web.x), round2(p.web.y), round2(p.web.z)];
    const last = this.lastSent;
    const since = now - this.lastSentAt;
    let send = force || !last;
    if (!send && last) {
      const moved =
        Math.hypot(next[1] - last[1], next[2] - last[2], next[3] - last[3]) > 0.02 ||
        Math.abs(normalizeAngle(next[4] - last[4])) > 0.015 ||
        Math.abs(next[5] - last[5]) > 0.25 ||
        (next[5] === 0) !== (last[5] === 0);
      // A change of wheels, a jump or a newcomer goes out at once; plain movement at a steady beat
      if (this.keyframeDue || flags !== last[6] || this.place !== last[7] || String(next[8]) !== String(last[8])) send = since >= 50;
      else if (moved) send = since >= SEND_INTERVAL_MS;
    }
    if (!send) return;
    if (!this.conn.send(['s', next])) return;
    this.lastSent = next;
    this.lastSentAt = now;
    this.keyframeDue = false;
  }

  private sendProfile() {
    if (this.status === 'online') this.conn?.send(['n', { name: this.profile.name, look: this.profile.look ?? FILM_LOOK_CODE }]);
  }

  private setLook(code: number) {
    if (code === this.profile.look) return;
    this.profile.look = code;
    this.host.player.setLook(lookFromCode(code));
    this.save();
    this.sendProfile();
    this.changed();
  }

  /** The local player said something: show it over their own head too. */
  private said(text: string) {
    this.selfTag.say(text, performance.now());
    this.onSay?.(this.profile.name, text, true);
  }

  private heard(from: RemotePlayer | undefined, text: string, now: number) {
    if (!from || from.hidden) return;
    from.tag.say(text, now);
    this.onSay?.(from.name, text, false);
  }

  private notice(text: string) {
    if (this.onNotice) this.onNotice(text);
    else this.host.toast(text);
  }

  private changed() {
    this.onChange?.();
  }

  private save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.profile));
    } catch {
      /* storage unavailable: the profile still holds for this visit */
    }
  }
}
