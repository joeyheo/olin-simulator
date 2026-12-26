#!/usr/bin/env node
/**
 * Talks to a running relay the way the game does and checks the answers.
 *
 *   node test/smoke.mjs ws://127.0.0.1:5173/mp        the dev relay (npm run dev in the repo root)
 *   node test/smoke.mjs ws://127.0.0.1:8787           the Worker under `npm run dev` in relay/
 *   node test/smoke.mjs wss://<name>.workers.dev      a deployed Worker
 *
 * Add --quick to skip the one check that waits ten seconds.
 * Needs Node 22+ (it uses the built-in WebSocket). Exits non-zero if anything is off.
 */
const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!/^wss?:\/\//.test(base)) {
  console.error('usage: node test/smoke.mjs <ws://host[/path] | wss://host>');
  process.exit(2);
}
const isDevRelay = /\/mp$/.test(base);
const room = `smoke-${Math.random().toString(36).slice(2, 8)}`;
const key = (label) => `${label}-${Math.random().toString(36).slice(2)}-0123456789abcdef`.slice(0, 32);

let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}`);
  if (!ok) failures++;
};

/** A client that remembers everything it was sent. */
function client(label, { roomId = room, headers } = {}) {
  const ws = new WebSocket(`${base}/room/${roomId}`, headers ? { headers } : undefined);
  const c = { label, ws, inbox: [], pongs: 0, closed: null, key: key(label) };
  c.opened = new Promise((resolve) => {
    ws.addEventListener('open', () => resolve(true));
    ws.addEventListener('error', () => resolve(false));
    ws.addEventListener('close', (e) => {
      c.closed = { code: e.code, reason: e.reason };
      resolve(false);
    });
  });
  ws.addEventListener('message', (e) => {
    if (e.data === 'pong') c.pongs++;
    else c.inbox.push(JSON.parse(e.data));
  });
  c.send = (msg) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  c.hello = (name = label, look = 1234) => c.send(['h', { v: 3, key: c.key, name, look }]);
  /** Wait until `test(c)` holds, or give up after `ms`. */
  c.until = async (test, ms = 4000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (test(c)) return true;
      await new Promise((r) => setTimeout(r, 15));
    }
    return test(c);
  };
  c.find = (tag) => c.inbox.find((m) => m[0] === tag);
  return c;
}

async function joined(label, opts) {
  const c = client(label, opts);
  if (!(await c.opened)) return c;
  c.hello();
  await c.until(() => c.find('w') || c.closed);
  return c;
}

const t0 = Date.now();
console.log(`relay: ${base}   room: ${room}`);

if (!isDevRelay) {
  const res = await fetch(base.replace(/^ws/, 'http') + '/').catch((e) => ({ ok: false, status: String(e) }));
  check(res.ok, `GET / answers (${res.status})`);
  const notWs = await fetch(base.replace(/^ws/, 'http') + `/room/${room}`).catch(() => null);
  check(notWs?.status === 426, `a plain GET on a room is refused with 426 (${notWs?.status})`);
  const badRoom = await fetch(base.replace(/^ws/, 'http') + '/room/Not%20A%20Room').catch(() => null);
  check(badRoom?.status === 400, `a bad room id is refused with 400 (${badRoom?.status})`);
}

const a = await joined('ada');
const wa = a.find('w')?.[1];
check(!!wa && wa.room === room && wa.peers.length === 0 && /^[a-z0-9]{6,16}$/.test(wa.id), 'first player is welcomed into an empty room');
check(wa?.chat === true, 'a private room allows typed chat');

const b = await joined('bob');
const wb = b.find('w')?.[1];
check(wb?.peers.length === 1 && wb.peers[0].id === wa?.id && wb.peers[0].name === 'ada', 'second player sees the first in the welcome');
check(await a.until(() => a.find('j')?.[1].id === wb?.id), 'first player hears the second join');

const tuple = [123456, 12.34, 5.6, -78.9, 1.57, 6.2, 9, '42527190:1'];
a.send(['s', tuple]);
check(await b.until(() => JSON.stringify(b.find('s')) === JSON.stringify(['s', wa.id, tuple])), 'a state update reaches the other player unchanged, with the sender id');
check(!a.find('s'), 'the sender does not get its own update back');

b.send(['e', 0]);
b.send(['q', 2]);
b.send(['c', '  hi\u202E there  ']);
check(await a.until(() => a.find('e') && a.find('q') && a.find('c')), 'emote, preset line and chat are relayed');
check(a.find('c')?.[2] === 'hi there', 'chat text arrives cleaned');

b.send(['n', { name: 'Bobby', look: 77 }]);
check(await a.until(() => a.find('n')?.[2].name === 'Bobby' && a.find('n')[2].look === 77), 'a rename is relayed');

a.send('ping');
check(await a.until(() => a.pongs === 1), 'ping is answered with pong');

a.send('this is not json');
a.send(JSON.stringify(['s', [1, 2, 'x']]));
a.send(JSON.stringify(['zz']));
await new Promise((r) => setTimeout(r, 150));
check(!a.closed && !b.inbox.some((m) => m[0] === 's' && m[2] !== undefined && m[2][0] !== 123456), 'junk is ignored without dropping the connection');

// A reconnect with the same key takes over, and nobody is told the player left
const a2 = client('ada');
a2.key = a.key;
await a2.opened;
a2.hello('ada');
check(await a2.until(() => a2.find('w')), 'the same key can connect again');
check(await a.until(() => a.closed?.code === 4000), 'the older connection is closed as replaced (4000)');
await new Promise((r) => setTimeout(r, 150));
check(!b.find('l'), 'the room hears no "left" for a reconnect');

a2.ws.close();
check(await b.until(() => b.find('l')?.[1] === wa.id), 'a real leave is announced');

// Someone who never says hello gets nothing and is dropped for speaking out of turn
const lurker = client('lurker');
await lurker.opened;
lurker.send(['s', tuple]);
check(await lurker.until(() => lurker.closed?.code === 4002), 'talking before hello closes the connection (4002)');

const old = client('old');
await old.opened;
old.send(['h', { v: 999, key: old.key, name: 'old', look: 0 }]);
check(await old.until(() => old.closed?.code === 4003), 'a wrong protocol version is refused (4003)');

// Fill a public room: the player past the limit is refused with 4001
const pub = `campus-${90 + Math.floor(Math.random() * 9)}`;
const first = await joined('p0', { roomId: pub });
const max = first.find('w')?.[1].max ?? 16;
check(first.find('w')?.[1].chat === false, 'a public room does not allow typed chat');
const crowd = [first];
for (let i = 1; i < max; i++) crowd.push(await joined(`p${i}`, { roomId: pub }));
check(crowd.every((c) => c.find('w')), `${max} players fit in one room`);
check(crowd.at(-1).find('w')?.[1].peers.length === max - 1, 'the last one in sees everyone else');
const extra = await joined('extra', { roomId: pub });
check(extra.closed?.code === 4001, `player ${max + 1} is refused as full (4001)`);
crowd[0].send(['c', 'typed chat in public']);
crowd[0].send(['q', 0]);
check(await crowd[1].until(() => crowd[1].find('q')), 'preset lines work in a public room');
check(!crowd[1].find('c'), 'typed chat is dropped in a public room');
for (const c of crowd) c.ws.close();

if (!isDevRelay) {
  const evil = client('evil', { headers: { Origin: 'https://evil.example' } });
  const opened = await evil.opened;
  check(!opened, 'a page on another site is not allowed to connect');
  const good = client('good', { headers: { Origin: 'https://play.olincatalyst.org' } });
  check(await good.opened, 'the game site is allowed to connect');
  good.ws.close();
}

// Connections that never say hello cannot hold a room shut: they fill it for ten seconds at most
// (skipped with --quick: it has to wait for the ten seconds to pass)
if (!process.argv.includes('--quick')) {
  const idleRoom = `smoke-${Math.random().toString(36).slice(2, 8)}`;
  const silent = [];
  for (let i = 0; i < max + 8; i++) silent.push(client(`silent${i}`, { roomId: idleRoom }));
  await Promise.all(silent.map((c) => c.opened));
  const turnedAway = client('too-soon', { roomId: idleRoom });
  if (await turnedAway.opened) turnedAway.hello();
  // (the Worker's refusal can take ten seconds to show up as a close on a connection it never heard from)
  await turnedAway.until(() => turnedAway.closed, 12_000);
  check(turnedAway.closed?.code === 4001 && !turnedAway.find('w'), `${max + 8} silent connections fill a room: the next one is refused (4001)`);
  await new Promise((r) => setTimeout(r, 10_500));
  const next = await joined('next', { roomId: idleRoom });
  check(!!next.find('w'), 'ten seconds later a player gets in: the silent connections have lost their places');
  check(next.find('w')?.[1].peers.length === 0, 'and has the room to themselves');
  // The relay closes them with 4002. A client that never sent anything can take a while to notice.
  await silent[0].until(() => silent.every((c) => c.closed), 15_000);
  check(silent.every((c) => c.closed?.code === 4002), 'the silent connections were closed with 4002');
  next.ws.close();
}

b.ws.close();
lurker.ws.close();
console.log(`${failures ? `${failures} FAILED` : 'all good'} in ${Date.now() - t0} ms`);
setTimeout(() => process.exit(failures ? 1 : 0), 200);
