/**
 * The relay for local development: a Vite plugin that serves multiplayer rooms from the dev
 * (and preview) server itself, at ws://<host>/mp/room/<id>. `npm run dev` in two browser windows
 * is all it takes to see two players; nothing has to be deployed.
 *
 * It runs the same room logic as the Cloudflare Worker (room.ts), only hosted by Node's `ws`.
 * It is never part of a production build.
 */
import { createHash } from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';
import type { WebSocket, WebSocketServer } from 'ws';
import { isRoomId } from '../src/multiplayer/protocol';
import { Room, type PeerMeta, type RoomHost } from './room';

/** Where the game looks for the relay in dev (see relayBaseUrl in src/multiplayer/config.ts). */
export const DEV_RELAY_PATH = '/mp';

interface DevRoom {
  /** Each open socket and when it connected. */
  sockets: Map<WebSocket, number>;
  meta: Map<WebSocket, PeerMeta>;
  logic: Room<WebSocket>;
}

export interface DevRelayOptions {
  /** Players per room (default: the protocol's MAX_PLAYERS). Handy for testing a full room. */
  maxPlayers?: number;
}

export function multiplayerDevRelay(options: DevRelayOptions = {}): Plugin {
  const attach = (httpServer: HttpServer | null | undefined) => {
    if (!httpServer) return;
    // Loaded here, not at the top: a production build never needs `ws`
    void import('ws').then(({ WebSocketServer: Server }) => serve(httpServer, new Server({ noServer: true, maxPayload: 4096 }), options));
  };
  return {
    name: 'olin-multiplayer-dev-relay',
    apply: 'serve',
    configureServer(server) {
      attach(server.httpServer as HttpServer | null);
    },
    configurePreviewServer(server) {
      attach(server.httpServer as HttpServer | null);
    },
  };
}

function serve(httpServer: HttpServer, wss: WebSocketServer, options: DevRelayOptions) {
  const rooms = new Map<string, DevRoom>();

  const roomFor = (id: string): DevRoom => {
    let room = rooms.get(id);
    if (!room) {
      const sockets = new Map<WebSocket, number>();
      const meta = new Map<WebSocket, PeerMeta>();
      const host: RoomHost<WebSocket> = {
        sockets: () => sockets.keys(),
        meta: (s) => meta.get(s) ?? null,
        openedAt: (s) => sockets.get(s) ?? 0,
        setMeta: (s, m) => {
          if (m) meta.set(s, m);
          else meta.delete(s);
        },
        send: (s, data) => {
          if (s.readyState === s.OPEN) s.send(data);
        },
        close: (s, code, reason) => {
          sockets.delete(s);
          meta.delete(s);
          s.close(code, reason);
        },
        playerId: (key) => createHash('sha256').update(`olin-sim:${key}`).digest('hex').slice(0, 10),
      };
      room = { sockets, meta, logic: new Room(host, { id, maxPlayers: options.maxPlayers }) };
      rooms.set(id, room);
    }
    return room;
  };

  // Vite's own hot-reload socket shares this server; it only answers its own protocol, and this
  // only answers paths under /mp/, so the two never see each other's connections.
  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (req.url ?? '').split('?')[0];
    if (!path.startsWith(`${DEV_RELAY_PATH}/`)) return;
    const id = path.slice(`${DEV_RELAY_PATH}/room/`.length);
    if (!path.startsWith(`${DEV_RELAY_PATH}/room/`) || !isRoomId(id)) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const room = roomFor(id);
      room.sockets.set(ws, Date.now());
      room.logic.onOpen(ws);
      ws.on('message', (data, isBinary) => {
        if (!isBinary) void room.logic.onMessage(ws, data.toString());
      });
      const gone = () => {
        if (room.sockets.delete(ws)) room.logic.onClose(ws);
        if (room.sockets.size === 0 && rooms.get(id) === room) rooms.delete(id);
      };
      ws.on('close', gone);
      ws.on('error', gone);
    });
  });
}
