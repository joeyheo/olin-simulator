/**
 * Where the multiplayer relay lives.
 *
 * While developing there is nothing to set: `npm run dev` serves rooms from the dev server itself
 * (relay/dev.ts). For the deployed game, deploy the Worker in relay/ (relay/README.md has the
 * steps) and then either
 *
 *   - set VITE_MULTIPLAYER_URL in the host's build settings (Vercel: Settings, Environment
 *     Variables) and redeploy, or
 *   - paste the Worker's address into RELAY_URL below and commit.
 *
 * With neither, the game is built without multiplayer: no button, no People tab, no connection.
 */
export const RELAY_URL = 'https://olin-simulator-relay.congruous-workshop-d12.workers.dev';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** The relay's base WebSocket address (rooms are at `<base>/room/<id>`), or null when there is none. */
export function relayBaseUrl(): string | null {
  const configured = (import.meta.env.VITE_MULTIPLAYER_URL || RELAY_URL).trim().replace(/\/+$/, '');
  // An https:// address is fine too; it is the same Worker
  if (configured) return configured.replace(/^http(s?):\/\//i, 'ws$1://');
  // The dev server, or `npm run preview` on this machine: the relay is on the same origin
  if (import.meta.env.DEV || LOCAL_HOSTS.includes(location.hostname)) {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/mp`;
  }
  return null;
}

/** How often a moving player reports where they are. Remote players are drawn this far in the past, plus a margin. */
export const SEND_INTERVAL_MS = 120;
/** How far behind real time remote players are drawn, so there are always two reports to blend between. */
export const INTERPOLATION_DELAY_MS = 220;

/** Hidden or paused for this long: go offline until the player is back (frees their place and the relay's time). */
export const AWAY_TIMEOUT_MS = 5 * 60_000;
/** No input at all for this long while the game is in front: the same. */
export const IDLE_TIMEOUT_MS = 15 * 60_000;
