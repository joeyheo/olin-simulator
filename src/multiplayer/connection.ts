import {
  CLOSE,
  PING,
  PONG,
  encode,
  parseServerMessage,
  type ClientMessage,
  type Hello,
  type ServerMessage,
  type Welcome,
} from './protocol';

export type NetStatus = 'offline' | 'connecting' | 'online' | 'reconnecting';
/** Why the connection gave up: every room is full, the game is out of date, or the relay cannot be reached. */
export type NetFailure = 'full' | 'version' | 'unreachable';

export interface ConnectionHandlers {
  onStatus(status: NetStatus): void;
  /** In a room (also after every reconnect: the room is rebuilt from this). */
  onWelcome(welcome: Welcome): void;
  onMessage(msg: Exclude<ServerMessage, ['w', Welcome]>): void;
  /** The connection stopped trying. It stays offline until `connect` is called again. */
  onFail(reason: NetFailure): void;
}

const HEARTBEAT_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
/** A relay that takes the connection but never answers the hello is treated as a failed try after this long. */
const WELCOME_TIMEOUT_MS = 12_000;
/** Tries before giving up: a few when we never got in (the relay is probably down), more after a drop. */
const TRIES_FIRST = 4;
const TRIES_AFTER_DROP = 10;

/**
 * The WebSocket to the relay: joins the first room with space, says hello, keeps the connection
 * alive and puts it back when it drops. It knows nothing about the game.
 */
export class RelayConnection {
  private ws: WebSocket | null = null;
  private welcomed = false;
  private current: NetStatus = 'offline';
  private rooms: string[] = [];
  private roomIdx = 0;
  private hello: (() => Hello) | null = null;
  private failedTries = 0;
  private everOnline = false;
  private retryTimer = 0;
  private welcomeTimer = 0;
  private heartbeatTimer = 0;
  private pingSentAt = 0;
  private awaitingPong = false;
  /** Round trip to the relay in milliseconds (0 until the first heartbeat). */
  public rtt = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly handlers: ConnectionHandlers
  ) {}

  get status(): NetStatus {
    return this.current;
  }

  /** Go online in the first of `rooms` that has space. `hello` is asked again on every reconnect. */
  connect(rooms: string[], hello: () => Hello) {
    this.disconnect();
    if (!rooms.length) return;
    this.rooms = rooms;
    this.roomIdx = 0;
    this.hello = hello;
    this.failedTries = 0;
    this.everOnline = false;
    this.open('connecting');
  }

  /** Go offline and stay there. */
  disconnect() {
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.welcomeTimer);
    this.stopHeartbeat();
    const ws = this.ws;
    this.ws = null;
    this.welcomed = false;
    if (ws) {
      try {
        ws.close(1000, 'bye');
      } catch {
        /* never opened */
      }
    }
    this.setStatus('offline');
  }

  /** Send a message. Returns false (and sends nothing) unless we are in a room. */
  send(msg: ClientMessage): boolean {
    if (!this.ws || !this.welcomed || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(encode(msg));
    return true;
  }

  private setStatus(status: NetStatus) {
    if (status === this.current) return;
    this.current = status;
    this.handlers.onStatus(status);
  }

  private open(status: NetStatus) {
    this.setStatus(status);
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${this.baseUrl}/room/${this.rooms[this.roomIdx]}`);
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    this.welcomed = false;
    // No welcome in good time (the relay is stuck, or slow to say the room is full): give this try up
    window.clearTimeout(this.welcomeTimer);
    this.welcomeTimer = window.setTimeout(() => {
      if (ws !== this.ws || this.welcomed) return;
      try {
        ws.close(4100, 'timeout');
      } catch {
        /* never opened */
      }
      this.dropped(4100);
    }, WELCOME_TIMEOUT_MS);

    ws.addEventListener('open', () => {
      if (ws === this.ws && this.hello) ws.send(encode(['h', this.hello()]));
    });
    ws.addEventListener('message', (e) => {
      if (ws !== this.ws) return;
      if (e.data === PONG) {
        this.awaitingPong = false;
        this.rtt = performance.now() - this.pingSentAt;
        return;
      }
      const msg = parseServerMessage(e.data);
      if (!msg) return;
      if (msg[0] === 'w') {
        window.clearTimeout(this.welcomeTimer);
        this.welcomed = true;
        this.failedTries = 0;
        this.everOnline = true;
        this.startHeartbeat();
        this.setStatus('online');
        this.handlers.onWelcome(msg[1]);
      } else if (this.welcomed) {
        this.handlers.onMessage(msg);
      }
    });
    ws.addEventListener('close', (e) => {
      // An older socket closing late (we already moved on) changes nothing
      if (ws === this.ws) this.dropped(e.code);
    });
  }

  /** The current socket is gone: decide whether to move on, try again or give up. */
  private dropped(code: number) {
    this.ws = null;
    this.welcomed = false;
    window.clearTimeout(this.welcomeTimer);
    this.stopHeartbeat();
    if (code === CLOSE.ROOM_FULL) {
      // A full public room sends us on to the next one
      if (this.roomIdx + 1 < this.rooms.length) {
        this.roomIdx++;
        this.open(this.current === 'offline' ? 'connecting' : this.current);
      } else {
        this.fail('full');
      }
      return;
    }
    if (code === CLOSE.VERSION) {
      this.fail('version');
      return;
    }
    this.retry();
  }

  private retry() {
    this.failedTries++;
    if (this.failedTries > (this.everOnline ? TRIES_AFTER_DROP : TRIES_FIRST)) {
      this.fail('unreachable');
      return;
    }
    this.setStatus(this.everOnline ? 'reconnecting' : 'connecting');
    // 0.5 s, 1 s, 2 s ... capped at 15 s, with jitter so a relay restart is not met by everyone at once
    const delay = Math.min(15_000, 500 * 2 ** (this.failedTries - 1)) * (0.75 + Math.random() * 0.5);
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.open(this.current), delay);
  }

  private fail(reason: NetFailure) {
    window.clearTimeout(this.retryTimer);
    this.setStatus('offline');
    this.handlers.onFail(reason);
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.awaitingPong = false;
    this.pingSentAt = performance.now();
    this.heartbeatTimer = window.setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const since = performance.now() - this.pingSentAt;
      if (this.awaitingPong) {
        if (since < PONG_TIMEOUT_MS) return;
        // The relay has gone quiet (a dead network does not always close the socket): start over
        try {
          ws.close(4100, 'timeout');
        } catch {
          /* already closing */
        }
        this.dropped(4100);
      } else if (since >= HEARTBEAT_MS) {
        this.awaitingPong = true;
        this.pingSentAt = performance.now();
        ws.send(PING);
      }
    }, 5_000);
  }

  private stopHeartbeat() {
    window.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = 0;
  }
}
