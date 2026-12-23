/**
 * The multiplayer relay on Cloudflare: a Worker in front of one Durable Object per room.
 *
 *   wss://<worker>/room/<id>   join a room (WebSocket)
 *   https://<worker>/          a line of text, to check the deploy worked
 *
 * A Durable Object is a single-threaded object that every player in a room is routed to, so the
 * room needs no database and no pub/sub: it just holds the sockets. It uses the WebSocket
 * Hibernation API, so while nobody in a room is moving the object is not billed for time, and
 * the `ping` heartbeat is answered by the platform without waking it. Who each socket belongs
 * to is stored on the socket itself (its "attachment"), which survives a hibernation.
 *
 * Deploying, limits and costs: see README.md in this folder.
 */
import { DurableObject } from 'cloudflare:workers';
import { PING, PONG, isRoomId } from '../src/multiplayer/protocol';
import { Room, originAllowed, parseList, type PeerMeta, type RoomHost } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  /** Comma-separated origins allowed to connect; `*` is a wildcard. Empty allows any site. */
  ALLOWED_ORIGINS?: string;
  /** Players per room. Leave unset for the game's default. */
  MAX_PLAYERS?: string;
  /** Comma-separated words that may not appear in names or chat. */
  BLOCKED_WORDS?: string;
}

/** What is stored on each socket: the room it is in, when it connected, and who it is once it has said hello. */
interface Attachment {
  room: string;
  at: number;
  meta: PeerMeta | null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = /^\/room\/([^/]+)$/.exec(url.pathname);
    if (!match) {
      if (url.pathname === '/') return new Response('Olin Simulator multiplayer relay: up.\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      return new Response('Not found\n', { status: 404 });
    }
    const room = match[1];
    if (!isRoomId(room)) return new Response('Bad room id\n', { status: 400 });
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket\n', { status: 426, headers: { Upgrade: 'websocket' } });
    }
    if (!originAllowed(request.headers.get('Origin'), parseList(env.ALLOWED_ORIGINS))) {
      return new Response('This site is not allowed to use this relay\n', { status: 403 });
    }
    // Every request for the same room id reaches the same object, wherever the players are
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class RoomObject extends DurableObject<Env> implements RoomHost<WebSocket> {
  /** Open sockets and who they are. Rebuilt from the sockets' attachments after a hibernation. */
  private readonly peers = new Map<WebSocket, Attachment>();
  private logic: Room<WebSocket> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const ws of ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att) this.peers.set(ws, att);
    }
    // Heartbeats are answered here, by the platform: they neither wake the object nor count as work
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  async fetch(request: Request): Promise<Response> {
    const room = new URL(request.url).pathname.split('/').pop() ?? '';
    if (!isRoomId(room)) return new Response('Bad room id\n', { status: 400 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const att: Attachment = { room, at: Date.now(), meta: null };
    server.serializeAttachment(att);
    this.peers.set(server, att);
    this.room(room).onOpen(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const att = this.peers.get(ws);
    if (!att) return;
    await this.room(att.room).onMessage(ws, message);
  }

  async webSocketClose(ws: WebSocket) {
    this.drop(ws);
    // Complete the closing handshake (a no-op if the runtime already replied)
    try {
      ws.close(1000, 'bye');
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket) {
    this.drop(ws);
  }

  private drop(ws: WebSocket) {
    const att = this.peers.get(ws);
    if (!att) return;
    this.room(att.room).onClose(ws);
    this.peers.delete(ws);
  }

  private room(id: string): Room<WebSocket> {
    this.logic ??= new Room<WebSocket>(this, {
      id,
      maxPlayers: this.env.MAX_PLAYERS ? Number(this.env.MAX_PLAYERS) : undefined,
      blockedWords: parseList(this.env.BLOCKED_WORDS),
    });
    return this.logic;
  }

  // ---- RoomHost ----

  sockets(): Iterable<WebSocket> {
    return this.peers.keys();
  }

  meta(ws: WebSocket): PeerMeta | null {
    return this.peers.get(ws)?.meta ?? null;
  }

  openedAt(ws: WebSocket): number {
    return this.peers.get(ws)?.at ?? 0;
  }

  setMeta(ws: WebSocket, meta: PeerMeta | null) {
    const att = this.peers.get(ws);
    if (!att) return;
    att.meta = meta;
    try {
      ws.serializeAttachment(att);
    } catch {
      /* the socket has closed; nothing to remember */
    }
  }

  send(ws: WebSocket, data: string) {
    try {
      ws.send(data);
    } catch {
      /* the socket is closing; its close event will tidy up */
    }
  }

  close(ws: WebSocket, code: number, reason: string) {
    // The room has finished with this socket; forget it now rather than when the close completes
    this.peers.delete(ws);
    try {
      ws.close(code, reason);
    } catch {
      /* already closed */
    }
  }

  async playerId(key: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`olin-sim:${key}`));
    return [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 10);
  }
}
