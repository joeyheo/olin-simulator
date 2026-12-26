/**
 * The multiplayer wire format, shared by the game (src/multiplayer) and the relay (relay/).
 *
 * Nothing in here touches the DOM, three.js or Node: the same file runs in the browser, in the
 * dev relay inside Vite and in the Cloudflare Worker. Both ends parse every message through
 * `parseClientMessage` / `parseServerMessage`, so neither trusts the other's JSON.
 *
 * Messages are small JSON arrays whose first item says what they are:
 *
 *   game -> relay   ['h', hello]         first message: who I am
 *                   ['s', state]         where I am (only sent while something changes)
 *                   ['e', emote]         wave, cheer, point, throw
 *                   ['q', phrase]        one of the preset lines in PHRASES
 *                   ['c', text]          typed chat (private rooms only)
 *                   ['n', profile]       I changed my name or outfit
 *
 *   relay -> game   ['w', welcome]       you are in: your id and who else is here
 *                   ['j', peer]          someone joined (or reconnected)
 *                   ['l', id]            someone left
 *                   ['s', id, state]     and the same five kinds as above, with the sender's id
 *
 * The relay also answers the bare text `ping` with `pong`, which the game uses as a heartbeat.
 */

/**
 * 2: a state update says which place the player is in, and the welcome carries the relay's clock.
 * 3: the jet pack and the web, and where a player's web is stuck.
 */
export const PROTOCOL_VERSION = 3;

/** Most players in one room, and so the most avatars a client ever has to draw. */
export const MAX_PLAYERS = 16;
export const MAX_NAME_LENGTH = 16;
export const MAX_CHAT_LENGTH = 120;
/** Longest message either side accepts, in characters. A state update is about 80. */
export const MAX_MESSAGE_LENGTH = 600;

/** Public rooms are campus-1, campus-2, ...; a full one sends you on to the next. */
export const PUBLIC_ROOM_PREFIX = 'campus-';
export const PUBLIC_ROOM_COUNT = 8;

export const PING = 'ping';
export const PONG = 'pong';

/** WebSocket close codes the relay uses, so the game knows whether to try again. */
export const CLOSE = {
  /** The same player connected again; this older connection is no longer needed. */
  REPLACED: 4000,
  ROOM_FULL: 4001,
  /** The first message was not a valid hello. */
  BAD_HELLO: 4002,
  /** The game and the relay speak different versions: reload the page. */
  VERSION: 4003,
  /** Far too many messages. */
  FLOOD: 4008,
} as const;

/** Body animations other players can see. `throw` is only sent by the snowball quest. */
export const EMOTES = ['wave', 'cheer', 'point', 'throw'] as const;
export type Emote = (typeof EMOTES)[number];

/** Preset lines anyone can say in any room. Sent as an index, so there is nothing to moderate. */
export const PHRASES = [
  'Hi!',
  'Follow me',
  'Over here!',
  'Wait up',
  'Race you to the O',
  'Meet at the CC?',
  'Nice!',
  'Do something!',
  'Be right back',
  'Bye!',
] as const;

// ---- state ----

export const VEHICLE_CODES = ['walk', 'scooter', 'baja', 'jetpack', 'web'] as const;
/** Bits of the `flags` number in a state update. The low three bits are the vehicle (see VEHICLE_CODES). */
export const FLAG = {
  VEHICLE_MASK: 0b111,
  /** Feet off the ground (a jump, or falling). */
  AIRBORNE: 1 << 3,
  /** Paused, or the tab is in the background. */
  AWAY: 1 << 4,
} as const;
const FLAG_MAX = (1 << 5) - 1;

/**
 * Which place a player is in. '' is outdoors, 'shop' the Shop, '<building>:<floor>' a floor of another building and
 * 'bus:<van>:<seat>' a seat on the shuttle. Players only see others in the same place; the shuttle counts as outdoors.
 */
const PLACE = /^[a-z0-9]{0,16}(:\d{1,2}){0,2}$/;

export function isBusPlace(place: string): boolean {
  return place.startsWith('bus:');
}

/** What decides who sees whom: the place, with the shuttle and Olin's glass buildings folded into outdoors. */
export function sharedSpace(place: string): string {
  return isBusPlace(place) || IN_PLACE.has(place.split(':')[0]) ? '' : place;
}

/** Olin's own buildings (OpenStreetMap ids). Their rooms stand in the outdoor world, so people see each other through the glass. */
const IN_PLACE = new Set(['42527176', '42527177', '42527190', '42527206', '42527207', '144943233']);

/**
 * Where a player is: [time, x, y, z, yaw, speed, flags, place], and while they hang on a web, also
 * the point it is stuck to: [..., [x, y, z]].
 * `time` is the sender's own clock in milliseconds (only differences matter), positions are in
 * metres to the centimetre, yaw in radians (0 = north, as in PlayerController), speed in m/s.
 */
export type StateTuple = [t: number, x: number, y: number, z: number, yaw: number, speed: number, flags: number, place: string, web?: WebPoint];

/** The longest web a state update may carry, in metres. */
export const WEB_REACH_M = 90;
export type WebPoint = [x: number, y: number, z: number];

export interface Hello {
  v: number;
  /** A secret the game makes up per page load. The relay turns it into the public player id. */
  key: string;
  name: string;
  /** Outfit code (see lookFromCode in gameplay/characters.ts). 0 is the student from the campus film. */
  look: number;
}

export interface PeerInfo {
  id: string;
  name: string;
  look: number;
}

export interface Profile {
  name: string;
  look: number;
}

export interface Welcome {
  id: string;
  room: string;
  max: number;
  /** Whether typed chat is allowed in this room. */
  chat: boolean;
  /** The relay's clock, ms since 1970: everyone in a room runs the shuttle by it. */
  now: number;
  peers: PeerInfo[];
}

export type ClientMessage =
  | ['h', Hello]
  | ['s', StateTuple]
  | ['e', number]
  | ['q', number]
  | ['c', string]
  | ['n', Profile];

export type ServerMessage =
  | ['w', Welcome]
  | ['j', PeerInfo]
  | ['l', string]
  | ['s', string, StateTuple]
  | ['e', string, number]
  | ['q', string, number]
  | ['c', string, string]
  | ['n', string, Profile];

// ---- rooms ----

const ROOM_ID = /^[a-z0-9][a-z0-9-]{1,31}$/;

export function isRoomId(id: unknown): id is string {
  return typeof id === 'string' && ROOM_ID.test(id);
}

export function isPublicRoom(id: string): boolean {
  return id.startsWith(PUBLIC_ROOM_PREFIX);
}

export function publicRoomIds(): string[] {
  return Array.from({ length: PUBLIC_ROOM_COUNT }, (_, i) => `${PUBLIC_ROOM_PREFIX}${i + 1}`);
}

/** Letters that are hard to mix up when read aloud or typed from a screenshot (no 0/o, 1/l/i). */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A number in 0..1 from the platform's secure generator: the code is all that keeps a private room private. */
function secureRandom(): number {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return n[0] / 2 ** 32;
}

/** A fresh private room id, e.g. "k7m2qd" (one of about 887 million). `random` returns 0..1. */
export function newRoomCode(random: () => number = secureRandom): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  return s;
}

// ---- text ----

/**
 * Make a string safe to show: no control or invisible formatting characters (so no bidi
 * overrides and no zero-width padding), no stacks of combining marks, single spaces, at most
 * `max` characters. Returns '' for anything that is not a string.
 */
export function cleanText(input: unknown, max: number): string {
  if (typeof input !== 'string') return '';
  // Bound the work before any regex runs: nothing legitimate is anywhere near this long
  const s = input
    .slice(0, max * 8)
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
  return [...s].slice(0, max).join('').trim();
}

export const DEFAULT_NAME = 'Oliner';

export function cleanName(input: unknown): string {
  return cleanText(input, MAX_NAME_LENGTH) || DEFAULT_NAME;
}

// ---- parsing ----

const KEY = /^[A-Za-z0-9_-]{16,64}$/;
const PLAYER_ID = /^[a-z0-9]{6,16}$/;

function isLookCode(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0x7fffffff;
}

function isIndex(n: unknown, length: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < length;
}

/** A well-formed state update, or null. Numbers are bounded so one bad client cannot send NaN or a far-away 1e300. */
export function parseState(v: unknown): StateTuple | null {
  if (!Array.isArray(v) || (v.length !== 8 && v.length !== 9)) return null;
  const place: unknown = v[7];
  if (typeof place !== 'string' || !PLACE.test(place)) return null;
  for (const n of v.slice(0, 7)) if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const [t, x, y, z, yaw, speed, flags] = v as number[];
  if (t < 0 || t > 1e13) return null;
  if (Math.abs(x) > 5000 || Math.abs(z) > 5000 || y < -500 || y > 1000) return null;
  if (Math.abs(yaw) > 7 || Math.abs(speed) > 80) return null;
  if (!Number.isInteger(flags) || flags < 0 || flags > FLAG_MAX || (flags & FLAG.VEHICLE_MASK) >= VEHICLE_CODES.length) return null;
  if (v.length === 8) return [t, x, y, z, yaw, speed, flags, place];
  const web: unknown = v[8];
  if (VEHICLE_CODES[flags & FLAG.VEHICLE_MASK] !== 'web' || !Array.isArray(web) || web.length !== 3) return null;
  for (const n of web) if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const [wx, wy, wz] = web as number[];
  if (Math.hypot(wx - x, wy - y, wz - z) > WEB_REACH_M) return null;
  return [t, x, y, z, yaw, speed, flags, place, [wx, wy, wz]];
}

function parseProfile(v: unknown): Profile | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isLookCode(o.look)) return null;
  return { name: cleanName(o.name), look: o.look };
}

function parsePeer(v: unknown): PeerInfo | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !PLAYER_ID.test(o.id) || !isLookCode(o.look)) return null;
  return { id: o.id, name: cleanName(o.name), look: o.look };
}

function parseJson(raw: unknown): unknown[] | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_LENGTH * 40) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  return Array.isArray(v) && typeof v[0] === 'string' ? v : null;
}

/** What the relay accepts from a game. Anything else is ignored. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_LENGTH) return null;
  const m = parseJson(raw);
  if (!m) return null;
  switch (m[0]) {
    case 'h': {
      const o = m[1] as Record<string, unknown> | null;
      if (!o || typeof o !== 'object') return null;
      if (typeof o.v !== 'number' || typeof o.key !== 'string' || !KEY.test(o.key) || !isLookCode(o.look)) return null;
      return ['h', { v: o.v, key: o.key, name: cleanName(o.name), look: o.look }];
    }
    case 's': {
      const s = parseState(m[1]);
      return s ? ['s', s] : null;
    }
    case 'e':
      return isIndex(m[1], EMOTES.length) ? ['e', m[1]] : null;
    case 'q':
      return isIndex(m[1], PHRASES.length) ? ['q', m[1]] : null;
    case 'c': {
      const text = cleanText(m[1], MAX_CHAT_LENGTH);
      return text ? ['c', text] : null;
    }
    case 'n': {
      const p = parseProfile(m[1]);
      return p ? ['n', p] : null;
    }
    default:
      return null;
  }
}

/** What a game accepts from the relay. Names and chat are cleaned again here: the relay could be anyone's. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  const m = parseJson(raw);
  if (!m) return null;
  const id = m[1];
  switch (m[0]) {
    case 'w': {
      const o = m[1] as Record<string, unknown> | null;
      if (!o || typeof o !== 'object') return null;
      if (typeof o.id !== 'string' || !PLAYER_ID.test(o.id) || !isRoomId(o.room) || !Array.isArray(o.peers)) return null;
      const peers: PeerInfo[] = [];
      for (const p of o.peers.slice(0, 64)) {
        const peer = parsePeer(p);
        if (peer && peer.id !== o.id) peers.push(peer);
      }
      const max = typeof o.max === 'number' && o.max > 0 ? Math.min(64, Math.floor(o.max)) : MAX_PLAYERS;
      return ['w', { id: o.id, room: o.room, max, chat: o.chat === true, now: typeof o.now === 'number' && o.now > 0 && o.now < 1e14 ? o.now : 0, peers }];
    }
    case 'j': {
      const peer = parsePeer(m[1]);
      return peer ? ['j', peer] : null;
    }
    case 'l':
      return typeof id === 'string' && PLAYER_ID.test(id) ? ['l', id] : null;
  }
  if (typeof id !== 'string' || !PLAYER_ID.test(id)) return null;
  switch (m[0]) {
    case 's': {
      const s = parseState(m[2]);
      return s ? ['s', id, s] : null;
    }
    case 'e':
      return isIndex(m[2], EMOTES.length) ? ['e', id, m[2]] : null;
    case 'q':
      return isIndex(m[2], PHRASES.length) ? ['q', id, m[2]] : null;
    case 'c': {
      const text = cleanText(m[2], MAX_CHAT_LENGTH);
      return text ? ['c', id, text] : null;
    }
    case 'n': {
      const p = parseProfile(m[2]);
      return p ? ['n', id, p] : null;
    }
    default:
      return null;
  }
}

export function encode(msg: ClientMessage | ServerMessage): string {
  return JSON.stringify(msg);
}
