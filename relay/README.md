# Olin Simulator multiplayer relay

The game is a static site, so two players' browsers have no way to reach each other on their own. This folder is the small server in between: a player's game tells it where they are, and it passes that on to everyone else in the same room. It never runs the game, keeps no history and writes nothing to disk.

It is a Cloudflare Worker with one Durable Object per room. The same room logic also runs inside the Vite dev server, so nothing has to be deployed to work on multiplayer.

**Status:** tested against the dev server and against Cloudflare's local runtime (`wrangler dev`). It has not been deployed to Cloudflare's network yet; the first real deploy is the test of the steps below.

## Try it without deploying anything

In the repo root:

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173/` in two windows, press Explore in both, then **Play together → Go online**. The dev server serves the rooms itself (`relay/dev.ts`).

## Deploy

You need a Cloudflare account. The free plan is enough to start (see [What it costs](#what-it-costs)).

```bash
cd relay
npm install
npx wrangler login      # opens a browser tab to sign in
npx wrangler deploy
```

`deploy` prints the Worker's address, something like `https://olin-simulator-relay.<your-subdomain>.workers.dev`. Open it: you should see `Olin Simulator multiplayer relay: up.`

Then tell the game where the relay is, one of two ways:

- **Vercel (no code change):** Project → Settings → Environment Variables → add `VITE_MULTIPLAYER_URL` with the Worker's address (`https://…` or `wss://…`, either works), then redeploy the site.
- **In the repo:** paste the address into `RELAY_URL` in `src/multiplayer/config.ts` and commit.

Until one of those is set, the deployed game has no multiplayer at all: no button, no connection.

To check a deployed relay from your machine (Node 22 or newer):

```bash
node test/smoke.mjs wss://olin-simulator-relay.<your-subdomain>.workers.dev
```

## Settings

They live under `vars` in `wrangler.jsonc`. Run `npx wrangler deploy` again after changing one.

| Setting | Default | What it does |
|---|---|---|
| `ALLOWED_ORIGINS` | `https://play.olincatalyst.org` and the local dev addresses | Which websites' pages may connect. Comma-separated. A `*` stands for letters, digits and hyphens (never a dot), so `https://olin-simulator-*.vercel.app` covers preview deployments whose address starts that way. An empty string lets any site connect. |
| `BLOCKED_WORDS` | empty | Comma-separated words. A name containing one becomes "Oliner"; a typed chat line containing one is dropped. Matching ignores case, spaces and punctuation. |
| `MAX_PLAYERS` | 16 (not set) | Players per room, up to 64. Add `"MAX_PLAYERS": "24"` to `vars` to change it. More players means more to draw on every phone in the room. |

If the game moves to another address, or you want Vercel previews to have multiplayer, add that address to `ALLOWED_ORIGINS`. A page that is not on the list cannot connect, and the game says "Can't reach the multiplayer server".

`ALLOWED_ORIGINS` keeps other websites from using your relay. It is not a password: a program that is not a browser can send any origin it likes.

## What it costs

On the Workers Free plan, Durable Objects get 100,000 requests and 13,000 GB-seconds of running time a day, and when either runs out, calls to them fail until midnight UTC ([Cloudflare's pricing page](https://developers.cloudflare.com/durable-objects/platform/pricing/), read December 2026). For this relay that means multiplayer stops for the rest of the day and the game carries on solo.

What uses the allowance:

- **Requests.** Each player joining is one. Each message a player's game sends is a WebSocket message, and Cloudflare counts those 20 to 1 "for billing". A player who is moving sends about 8 a second; a player standing still sends none. What the relay sends out is free.
- **Running time.** A room is billed as 128 MB for as long as it is awake. It is awake while messages arrive and goes to sleep a few seconds after the last one (about ten on the local runtime). Heartbeats do not wake it.

Rough sizes, from those numbers:

| | Allowance | Enough for about |
|---|---|---|
| Requests, counted 20 to 1 | 100,000 a day | 65 hours of one player moving (16 players for 4 hours) |
| Requests, if counted 1 to 1 | 100,000 a day | 3 hours of one player moving |
| Running time | 13,000 GB-s a day | 28 hours of one room with someone moving in it |

**The first two rows are the open question.** The pricing page says the 20-to-1 ratio is for billing and that the dashboard's own numbers show real usage. It does not say which of the two the free plan's daily limit goes by. After the first evening people play, look at the Worker's Durable Objects metrics in the Cloudflare dashboard to see how fast the day's requests go.

If the free plan is not enough, Workers Paid is $5 a month and includes 1 million requests and 400,000 GB-s a month, then $0.15 per million requests and $12.50 per million GB-s.

The game already avoids waste: it only sends while something changes, a player who pauses or hides the tab for 5 minutes (or touches nothing for 15) is taken offline until they come back, and a room nobody is moving in costs nothing.

## Who can do what

There are no accounts. Anyone who opens the game can go online.

- **The public campus** (`campus-1` to `campus-8`, 16 players each; a full one sends you on to the next). Players can walk, ride, wave, cheer, point and say one of ten preset lines. There is no typed chat, so the only free text another player sees is a name (16 characters at most).
- **Private rooms** (`?room=<code>` in the address). Whoever has the link can join, and they can type to each other. The game makes six-character codes (about 887 million of them). A room is as private as its link: a made-up name like `?room=olin` works too, and anyone can guess it.
- **Hide.** Each player can hide any other player on their own screen (People panel). The hidden player is not told.

What the relay checks: every message's shape and size, numbers within bounds, names and chat cleaned of control characters and stacked accents, at most 20 position updates and 1.5 chat or gesture messages a second per player (a client that floods is disconnected), and at most 16 players a room. Connections that never say who they are lose their place after ten seconds.

What it does not do: there is no way to ban someone, no log of who said what, and nothing stops a person from joining a public room with a rude name that is not on your `BLOCKED_WORDS` list. If that becomes a problem, add to the list. To switch multiplayer off altogether, remove `VITE_MULTIPLAYER_URL` (or empty `RELAY_URL`) and redeploy the site.

**What other players learn about you:** your name, your outfit, where you are on campus, what you are riding, and what you say. Nothing else leaves the game. Players connect to the relay, not to each other, so they never see each other's IP addresses. Cloudflare sees them, as any web host does.

## Tests

```bash
cd relay
npm test                 # the room logic against an in-memory host
npm run typecheck        # the Worker, the dev relay and the tests
npm run dev              # the Worker on Cloudflare's local runtime, at http://127.0.0.1:8787
node test/smoke.mjs ws://127.0.0.1:8787          # a live check of that (add --quick to skip the part that waits)
node test/smoke.mjs ws://127.0.0.1:5173/mp       # the same check against the dev server's relay
```

To play against the local Worker instead of the dev server's relay, start the game with `VITE_MULTIPLAYER_URL=ws://127.0.0.1:8787 npm run dev`.

## How it is put together

| File | What it is |
|---|---|
| `../src/multiplayer/protocol.ts` | The messages, and the checks both sides run on them. Shared with the game. |
| `room.ts` | One room: who is in it and who hears what. Knows nothing about Cloudflare or Node. |
| `worker.ts` | The Worker and the Durable Object that hosts a room. Uses the WebSocket Hibernation API, so a quiet room sleeps. |
| `dev.ts` | A Vite plugin that hosts rooms inside `npm run dev` and `npm run preview`. Never part of a production build. |
| `wrangler.jsonc` | The Worker's name, its Durable Object and its settings. |
| `test/` | Unit tests for the room logic, and `smoke.mjs` for a running relay. |

A room is addressed as `wss://<relay>/room/<id>`. Messages are short JSON arrays; the first item says what kind:

| From the game | | From the relay | |
|---|---|---|---|
| `['h', {v, key, name, look}]` | hello, first message | `['w', {id, room, max, chat, peers}]` | welcome: your id and who is here |
| `['s', [t, x, y, z, yaw, speed, flags]]` | where I am | `['j', {id, name, look}]` | someone joined |
| `['e', n]` | a gesture | `['l', id]` | someone left |
| `['q', n]` | a preset line | `['s', id, state]` and `e`, `q`, `c`, `n` | the same, stamped with who sent it |
| `['c', text]` | typed chat (private rooms) | | |
| `['n', {name, look}]` | new name or outfit | | |

The bare text `ping` is answered with `pong`. A player's id is the first ten hex digits of a hash of a secret their game makes up on each page load, so a dropped connection that comes back is the same player and takes the place of the old one.

Close codes: `4000` replaced by a newer connection from the same player, `4001` room full, `4002` no valid hello, `4003` the game is out of date, `4008` too many messages.

The current version is 3 (version 2 added the building, floor or shuttle seat a player is in, and the relay's clock; version 3 adds the jet pack and web swinging, with the point a web is stuck to). **Deploy the relay and the game together**: different versions refuse each other.

If the messages ever change in a way old games cannot read, raise `PROTOCOL_VERSION` in `protocol.ts`. Players with the page still open from before are told to reload.
