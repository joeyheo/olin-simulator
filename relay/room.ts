/**
 * One multiplayer room: who is in it, and who hears what.
 *
 * This is all the relay does. It never simulates the game: it checks each message is well formed,
 * stamps it with the sender's id and passes it to everyone else in the room. A room keeps no
 * history and nothing is written to disk; when the last player leaves, the room is gone.
 *
 * The logic is written against `RoomHost`, so the same file runs inside a Cloudflare Durable
 * Object (worker.ts) and inside the Vite dev server (dev.ts). It keeps no state of its own that
 * matters: a Durable Object can be put to sleep between messages and woken with a fresh `Room`.
 */
import {
  CLOSE,
  DEFAULT_NAME,
  MAX_MESSAGE_LENGTH,
  MAX_PLAYERS,
  PING,
  PONG,
  PROTOCOL_VERSION,
  encode,
  isPublicRoom,
  parseClientMessage,
  type Hello,
  type PeerInfo,
  type ServerMessage,
} from '../src/multiplayer/protocol';

export type PeerMeta = PeerInfo;

/** What a room needs from whatever is hosting it. `S` is the host's socket type. */
export interface RoomHost<S extends object> {
  /** Every socket open on this room, including ones that have not said hello yet. */
  sockets(): Iterable<S>;
  /** Who a socket is, or null until its hello has been accepted. */
  meta(s: S): PeerMeta | null;
  setMeta(s: S, meta: PeerMeta | null): void;
  /** When the socket connected (milliseconds, the same clock as `onOpen`'s `now`). */
  openedAt(s: S): number;
  /** Must not throw if the socket has already gone away. */
  send(s: S, data: string): void;
  /** Close a socket the room has finished with. The room never touches it again. */
  close(s: S, code: number, reason: string): void;
  /** The public id for a player's secret key: the same key always gives the same id. */
  playerId(key: string): string | Promise<string>;
}

export interface RoomOptions {
  id: string;
  maxPlayers?: number;
  /** Lower-case words that may not appear in a name or in chat (see README: moderation). */
  blockedWords?: string[];
}

/** Sockets allowed to sit connected without having said hello, on top of the players. */
const PENDING_SLOTS = 8;
/** A socket that has not said hello after this long gives up its place to the next one that connects. */
const HELLO_TIMEOUT_MS = 10_000;

/** A token bucket: `rate` messages a second on average, `burst` at once. */
class Bucket {
  private tokens: number;
  private last = 0;
  constructor(
    private readonly rate: number,
    private readonly burst: number
  ) {
    this.tokens = burst;
  }
  take(now: number): boolean {
    if (this.last) this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

interface Limits {
  /** The game sends about 8 state updates a second while moving. */
  state: Bucket;
  /** Emotes, preset lines and typed chat. */
  talk: Bucket;
  profile: Bucket;
  /** Messages dropped for arriving too fast; enough of them closes the connection. */
  strikes: number;
}

export class Room<S extends object> {
  private readonly max: number;
  private readonly blocked: string[];
  private readonly limits = new WeakMap<S, Limits>();
  /** Sockets whose hello is being worked on (the id is hashed asynchronously). */
  private readonly joining = new WeakSet<S>();

  constructor(
    private readonly host: RoomHost<S>,
    private readonly opts: RoomOptions
  ) {
    // A setting that is not a number (a typo in MAX_PLAYERS) falls back to the default rather than to no limit
    const wanted = Number(opts.maxPlayers ?? MAX_PLAYERS);
    this.max = Number.isFinite(wanted) ? Math.max(1, Math.min(64, Math.floor(wanted))) : MAX_PLAYERS;
    this.blocked = (opts.blockedWords ?? []).map((w) => squash(w)).filter((w) => w.length >= 2);
  }

  /** A socket just connected. Turns it away if the room cannot take any more connections. */
  onOpen(s: S, now = Date.now()) {
    let open = 0;
    const stale: S[] = [];
    for (const o of this.host.sockets()) {
      if (o === s) continue;
      // Connected a while ago and never said hello: not a player, and not keeping a place from one
      if (!this.host.meta(o) && !this.joining.has(o) && now - this.host.openedAt(o) > HELLO_TIMEOUT_MS) stale.push(o);
      else open++;
    }
    for (const o of stale) this.host.close(o, CLOSE.BAD_HELLO, 'hello first');
    if (open >= this.max + PENDING_SLOTS) this.host.close(s, CLOSE.ROOM_FULL, 'full');
  }

  async onMessage(s: S, raw: unknown, now = Date.now()) {
    // Binary frames and oversized text are never part of the protocol
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_LENGTH) return;
    if (raw === PING) {
      this.host.send(s, PONG);
      return;
    }
    const msg = parseClientMessage(raw);
    const me = this.host.meta(s);
    if (!me) {
      // The only thing an unknown socket may say is hello, once
      if (!msg || msg[0] !== 'h') {
        this.host.close(s, CLOSE.BAD_HELLO, 'hello first');
        return;
      }
      if (this.joining.has(s)) return;
      this.joining.add(s);
      try {
        await this.join(s, msg[1], now);
      } finally {
        this.joining.delete(s);
      }
      return;
    }
    if (!msg || msg[0] === 'h') return;

    const lim = this.limitsFor(s);
    const bucket = msg[0] === 's' ? lim.state : msg[0] === 'n' ? lim.profile : lim.talk;
    if (!bucket.take(now)) {
      if (++lim.strikes > 400) {
        this.onClose(s);
        this.host.close(s, CLOSE.FLOOD, 'slow down');
      }
      return;
    }
    if (lim.strikes > 0) lim.strikes--;

    switch (msg[0]) {
      case 's':
        this.broadcast(s, ['s', me.id, msg[1]]);
        break;
      case 'e':
        this.broadcast(s, ['e', me.id, msg[1]]);
        break;
      case 'q':
        this.broadcast(s, ['q', me.id, msg[1]]);
        break;
      case 'c':
        // Typed chat is for private rooms; the public campus only has the preset lines
        if (isPublicRoom(this.opts.id) || this.isBlocked(msg[1])) return;
        this.broadcast(s, ['c', me.id, msg[1]]);
        break;
      case 'n': {
        const next: PeerMeta = { id: me.id, name: this.allowName(msg[1].name), look: msg[1].look };
        if (next.name === me.name && next.look === me.look) return;
        this.host.setMeta(s, next);
        this.broadcast(s, ['n', me.id, { name: next.name, look: next.look }]);
        break;
      }
    }
  }

  /** A socket closed or errored. Safe to call more than once. */
  onClose(s: S) {
    const me = this.host.meta(s);
    if (!me) return;
    this.host.setMeta(s, null);
    this.broadcast(s, ['l', me.id]);
  }

  private async join(s: S, hello: Hello, now: number) {
    if (hello.v !== PROTOCOL_VERSION) {
      this.host.close(s, CLOSE.VERSION, 'version');
      return;
    }
    const id = await this.host.playerId(hello.key);
    // (the await is the only pause: from here to the end nothing else can interleave)
    if (this.host.meta(s)) return;

    let count = 0;
    let old: S | null = null;
    const peers: PeerInfo[] = [];
    for (const o of this.host.sockets()) {
      if (o === s) continue;
      const m = this.host.meta(o);
      if (!m) continue;
      if (m.id === id) {
        old = o;
        continue;
      }
      count++;
      peers.push(m);
    }
    if (count >= this.max) {
      this.host.close(s, CLOSE.ROOM_FULL, 'full');
      return;
    }
    // The same player again (their connection dropped and came back): the new socket takes over.
    // Forgetting the old one first means its close does not tell the room they left.
    if (old) {
      this.host.setMeta(old, null);
      this.host.close(old, CLOSE.REPLACED, 'replaced');
    }

    const me: PeerMeta = { id, name: this.allowName(hello.name), look: hello.look };
    this.host.setMeta(s, me);
    this.host.send(s, encode(['w', { id, room: this.opts.id, max: this.max, chat: !isPublicRoom(this.opts.id), now, peers }]));
    // Everyone else answers a join by sending their position, so the newcomer sees them at once
    this.broadcast(s, ['j', me]);
  }

  private broadcast(from: S, msg: ServerMessage) {
    const data = encode(msg);
    for (const o of this.host.sockets()) {
      if (o !== from && this.host.meta(o)) this.host.send(o, data);
    }
  }

  private limitsFor(s: S): Limits {
    let l = this.limits.get(s);
    if (!l) {
      l = { state: new Bucket(20, 30), talk: new Bucket(1.5, 4), profile: new Bucket(0.5, 3), strikes: 0 };
      this.limits.set(s, l);
    }
    return l;
  }

  private isBlocked(text: string): boolean {
    if (!this.blocked.length) return false;
    const t = squash(text);
    return this.blocked.some((w) => t.includes(w));
  }

  private allowName(name: string): string {
    return this.isBlocked(name) ? DEFAULT_NAME : name;
  }
}

/** Lower case, letters and digits only: "B a.d W-o r d" matches a blocked "badword". */
function squash(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** "a, b ,c" from an environment variable to ['a', 'b', 'c']. */
export function parseList(v: string | undefined): string[] {
  return (v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * Whether a browser page at `origin` may use this relay. `allowed` entries are exact origins
 * ("https://play.olincatalyst.org") or patterns with a `*` ("https://olin-simulator-*.vercel.app"),
 * where `*` stands for letters, digits and hyphens but never a dot, so it cannot reach into
 * another domain. An empty list allows everything. Requests with no Origin header (not a browser)
 * are allowed: the list keeps other websites off the relay, it is not authentication.
 */
export function originAllowed(origin: string | null | undefined, allowed: string[]): boolean {
  if (!allowed.length || !origin) return true;
  return allowed.some((pattern) => {
    if (pattern === origin) return true;
    if (!pattern.includes('*')) return false;
    const re = new RegExp('^' + pattern.split('*').map(escapeRegExp).join('[a-z0-9-]*') + '$', 'i');
    return re.test(origin);
  });
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
