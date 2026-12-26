/**
 * Room logic against an in-memory host: joins, relays, limits and every refusal.
 * Run with `npm test` in relay/.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CLOSE,
  MAX_CHAT_LENGTH,
  MAX_NAME_LENGTH,
  PHRASES,
  PROTOCOL_VERSION,
  cleanName,
  cleanText,
  encode,
  newRoomCode,
  isRoomId,
  parseClientMessage,
  parseServerMessage,
  parseState,
  type ClientMessage,
  type ServerMessage,
  type StateTuple,
} from '../../src/multiplayer/protocol';
import { Room, originAllowed, parseList, type PeerMeta, type RoomHost } from '../room';

class Sock {
  sent: string[] = [];
  closed: { code: number; reason: string } | null = null;
  constructor(readonly label: string) {}
  /** Parsed messages received so far (heartbeat replies left out). */
  get inbox(): ServerMessage[] {
    return this.sent.filter((s) => s !== 'pong').map((s) => parseServerMessage(s)!);
  }
  last(): ServerMessage | undefined {
    return this.inbox.at(-1);
  }
}

function makeRoom(id = 'campus-1', opts: { maxPlayers?: number; blockedWords?: string[] } = {}) {
  const sockets = new Set<Sock>();
  const meta = new Map<Sock, PeerMeta>();
  const opened = new Map<Sock, number>();
  const host: RoomHost<Sock> = {
    sockets: () => sockets,
    meta: (s) => meta.get(s) ?? null,
    openedAt: (s) => opened.get(s) ?? 0,
    setMeta: (s, m) => (m ? meta.set(s, m) : meta.delete(s)),
    send: (s, data) => {
      if (!s.closed) s.sent.push(data);
    },
    close: (s, code, reason) => {
      s.closed ??= { code, reason };
      sockets.delete(s);
      meta.delete(s);
    },
    // Deterministic and async, like the Worker's SHA-256
    playerId: async (key) => idOf(key),
  };
  const room = new Room(host, { id, ...opts });
  /** `at` is the room's clock in milliseconds; tests that do not care about time leave it at 0. */
  const connect = (label: string, at = 0) => {
    const s = new Sock(label);
    sockets.add(s);
    opened.set(s, at);
    room.onOpen(s, at);
    return s;
  };
  const say = (s: Sock, msg: ClientMessage, now?: number) => room.onMessage(s, encode(msg), now);
  const hello = (s: Sock, name = s.label, key = `${s.label}-key-0123456789abcdef`.slice(0, 24)) =>
    say(s, ['h', { v: PROTOCOL_VERSION, key, name, look: 7 }]);
  const join = async (label: string) => {
    const s = connect(label);
    await hello(s);
    return s;
  };
  const leave = (s: Sock) => {
    if (sockets.delete(s)) room.onClose(s);
  };
  return { room, host, sockets, connect, say, hello, join, leave };
}

const state = (x = 1, t = 1000): StateTuple => [t, x, 2, 3, 0.5, 4.2, 0, ''];
/** A socket's close code, or null while it is open (read through a function so a check does not narrow the type). */
const closeCode = (s: Sock): number | null => s.closed?.code ?? null;

/** The fake host's player id for a key (or for the label `join` builds a key from). */
function idOf(keyOrLabel: string): string {
  const key = keyOrLabel.includes('-key-') ? keyOrLabel : `${keyOrLabel}-key-0123456789abcdef`.slice(0, 24);
  return `p${key.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 9)}`;
}
const [ADA, BOB, CYD] = [idOf('ada'), idOf('bob'), idOf('cyd')];

test('a hello is answered with a welcome that lists who is already there', async () => {
  const r = makeRoom();
  const a = r.connect('ada');
  await r.say(a, ['h', { v: PROTOCOL_VERSION, key: 'ada-key-0123456789abcdef', name: 'ada', look: 7 }], 5000);
  const w = a.last();
  assert.equal(w?.[0], 'w');
  assert.deepEqual(w?.[1], { id: ADA, room: 'campus-1', max: 16, chat: false, now: 5000, peers: [] });

  const b = await r.join('bob');
  const wb = b.last();
  assert.equal(wb?.[0], 'w');
  assert.deepEqual((wb as ['w', { peers: unknown[] }])[1].peers, [{ id: ADA, name: 'ada', look: 7 }]);
  // ...and the first player hears about the second
  assert.deepEqual(a.last(), ['j', { id: BOB, name: 'bob', look: 7 }]);
});

test('state, emotes and preset lines go to everyone else, stamped with the sender', async () => {
  const r = makeRoom();
  const [a, b, c] = [await r.join('ada'), await r.join('bob'), await r.join('cyd')];
  const before = a.sent.length;
  await r.say(a, ['s', state(12.5)]);
  assert.deepEqual(b.last(), ['s', ADA, state(12.5)]);
  assert.deepEqual(c.last(), ['s', ADA, state(12.5)]);
  assert.equal(a.sent.length, before, 'the sender does not hear itself');

  await r.say(b, ['e', 1]);
  assert.deepEqual(a.last(), ['e', BOB, 1]);
  await r.say(c, ['q', PHRASES.length - 1]);
  assert.deepEqual(a.last(), ['q', CYD, PHRASES.length - 1]);
});

test('leaving tells the room once', async () => {
  const r = makeRoom();
  const [a, b] = [await r.join('ada'), await r.join('bob')];
  r.leave(a);
  assert.deepEqual(b.last(), ['l', ADA]);
  const n = b.sent.length;
  r.room.onClose(a);
  assert.equal(b.sent.length, n, 'a second close is a no-op');
});

test('nothing is relayed to or from a socket that has not said hello', async () => {
  const r = makeRoom();
  const a = await r.join('ada');
  const lurker = r.connect('lurker');
  await r.say(a, ['s', state()]);
  assert.equal(lurker.sent.length, 0);
  const n = a.sent.length;
  await r.say(lurker, ['s', state()]);
  assert.equal(a.sent.length, n);
  assert.equal(lurker.closed?.code, CLOSE.BAD_HELLO);
});

test('a wrong protocol version is turned away with its own close code', async () => {
  const r = makeRoom();
  const a = r.connect('old');
  await r.say(a, ['h', { v: PROTOCOL_VERSION + 1, key: 'k'.repeat(20), name: 'old', look: 0 }]);
  assert.equal(a.closed?.code, CLOSE.VERSION);
});

test('a full room refuses the next player and says so', async () => {
  const r = makeRoom('campus-1', { maxPlayers: 2 });
  const a = await r.join('ada');
  await r.join('bob');
  const c = await r.join('cyd');
  assert.equal(c.closed?.code, CLOSE.ROOM_FULL);
  assert.ok(!a.inbox.some((m) => m[0] === 'j' && m[1].name === 'cyd'), 'nobody is told about a refused player');
  // A place frees up when someone leaves
  r.leave(a);
  const d = await r.join('dee');
  assert.equal(d.closed, null);
  assert.equal(d.last()?.[0], 'w');
});

test('connections that never say hello cannot pile up without limit', () => {
  const r = makeRoom('campus-1', { maxPlayers: 2 });
  const socks = Array.from({ length: 12 }, (_, i) => r.connect(`s${i}`));
  assert.equal(socks.filter((s) => s.closed?.code === CLOSE.ROOM_FULL).length, 2, '2 players + 8 waiting are allowed, the rest refused');
});

test('a connection that never says hello gives up its place after ten seconds', async () => {
  const r = makeRoom('campus-1', { maxPlayers: 2 });
  const ada = await r.join('ada');
  // Ten silent sockets take every place there is: the two players' worth and the eight waiting
  const silent = Array.from({ length: 9 }, (_, i) => r.connect(`s${i}`, 1000));
  assert.equal(silent.filter((s) => s.closed).length, 0, 'ada + 9 waiting fit (2 players + 8 waiting)');
  const blocked = r.connect('late', 2000);
  assert.equal(blocked.closed?.code, CLOSE.ROOM_FULL, 'the room has no place left');
  // Eleven seconds on, the next arrival clears them out and gets in
  const bob = r.connect('bob', 12_500);
  assert.equal(bob.closed, null);
  assert.ok(silent.every((s) => s.closed?.code === CLOSE.BAD_HELLO), 'the silent ones were closed');
  assert.equal(ada.closed, null, 'a player who said hello keeps their place however long they stay');
  await r.hello(bob);
  assert.equal(bob.last()?.[0], 'w');
});

test('a room size that is not a number falls back to the default', async () => {
  const r = makeRoom('campus-1', { maxPlayers: Number('sixteen') });
  for (let i = 0; i < 16; i++) assert.equal((await r.join(`p${i}`)).closed, null);
  assert.equal((await r.join('one-too-many')).closed?.code, CLOSE.ROOM_FULL);
});

test('the same key again replaces the old connection without a leave', async () => {
  const r = makeRoom();
  const a1 = await r.join('ada');
  const b = await r.join('bob');
  const n = b.inbox.length;
  const a2 = r.connect('ada');
  await r.hello(a2, 'ada again');
  assert.equal(a1.closed?.code, CLOSE.REPLACED);
  assert.deepEqual(
    b.inbox.slice(n),
    [['j', { id: ADA, name: 'ada again', look: 7 }]],
    'peers hear one join for the id they already know, and no leave'
  );
  assert.equal((a2.last() as ['w', { peers: unknown[] }])[1].peers.length, 1);
});

test('a second hello on a joined socket is ignored', async () => {
  const r = makeRoom();
  const a = await r.join('ada');
  const b = await r.join('bob');
  const n = b.sent.length;
  await r.hello(a, 'imposter', 'another-key-0123456789');
  assert.equal(b.sent.length, n);
  assert.equal(a.closed, null);
});

test('typed chat is relayed in private rooms and dropped in the public campus', async () => {
  const pub = makeRoom('campus-3');
  const [a, b] = [await pub.join('ada'), await pub.join('bob')];
  const n = b.sent.length;
  await pub.say(a, ['c', 'hello there']);
  assert.equal(b.sent.length, n);
  assert.equal((a.inbox[0] as ['w', { chat: boolean }])[1].chat, false);

  const priv = makeRoom('k7m2qd');
  const [c, d] = [await priv.join('cyd'), await priv.join('dee')];
  assert.equal((c.inbox[0] as ['w', { chat: boolean }])[1].chat, true);
  await priv.say(c, ['c', '  hello\u202E there\n ']);
  assert.deepEqual(d.last(), ['c', CYD, 'hello there']);
});

test('a rename reaches the room, and a no-op rename does not', async () => {
  const r = makeRoom();
  const [a, b] = [await r.join('ada'), await r.join('bob')];
  await r.say(a, ['n', { name: 'Ada L.', look: 99 }], 10_000);
  assert.deepEqual(b.last(), ['n', ADA, { name: 'Ada L.', look: 99 }]);
  const n = b.sent.length;
  await r.say(a, ['n', { name: 'Ada L.', look: 99 }], 20_000);
  assert.equal(b.sent.length, n);
  // A later joiner sees the new name
  const c = await r.join('cyd');
  assert.deepEqual((c.inbox[0] as ['w', { peers: PeerMeta[] }])[1].peers.find((p) => p.id === ADA), { id: ADA, name: 'Ada L.', look: 99 });
});

test('blocked words turn a name into the default and drop a chat line', async () => {
  const r = makeRoom('k7m2qd', { blockedWords: ['Darn', ' '] });
  const a = r.connect('x');
  await r.hello(a, 'D-a.r n it');
  const b = await r.join('bob');
  assert.equal((b.inbox[0] as ['w', { peers: PeerMeta[] }])[1].peers[0].name, 'Oliner');
  const n = b.sent.length;
  await r.say(a, ['c', 'well DARN']);
  assert.equal(b.sent.length, n);
  await r.say(a, ['c', 'well done']);
  assert.equal(b.last()?.[0], 'c');
});

test('state updates are rate limited, and a flood closes the connection', async () => {
  const r = makeRoom();
  const [a, b] = [await r.join('ada'), await r.join('bob')];
  const base = b.sent.length;
  // 30 at once (the burst) pass; the rest of the same instant are dropped
  for (let i = 0; i < 100; i++) await r.say(a, ['s', state(i)], 5_000);
  assert.equal(b.sent.length - base, 30);
  // A second later 20 more are allowed
  for (let i = 0; i < 100; i++) await r.say(a, ['s', state(i)], 6_000);
  assert.equal(b.sent.length - base, 50);
  assert.equal(closeCode(a), null);
  // Thousands in one instant is not a game client
  for (let i = 0; i < 600; i++) await r.say(a, ['s', state(i)], 6_000);
  assert.equal(a.closed?.code, CLOSE.FLOOD);
  assert.deepEqual(b.last(), ['l', ADA]);
});

test('chatter has its own, slower limit', async () => {
  const r = makeRoom();
  const [a, b] = [await r.join('ada'), await r.join('bob')];
  const base = b.sent.length;
  for (let i = 0; i < 20; i++) await r.say(a, ['q', 0], 1_000);
  assert.equal(b.sent.length - base, 4);
  // ...and it does not eat into movement
  await r.say(a, ['s', state()], 1_000);
  assert.equal(b.sent.length - base, 5);
});

test('ping is answered, junk is ignored', async () => {
  const r = makeRoom();
  const a = await r.join('ada');
  const b = await r.join('bob');
  await r.room.onMessage(a, 'ping');
  assert.equal(a.sent.at(-1), 'pong');
  const n = b.sent.length;
  for (const junk of ['', 'null', '{}', '[]', '["s"]', '["s",[1,2,3]]', '["zz",1]', '["e",99]', '["q",-1]', '["s",[1,2,3,4,5,6,"7"]]', 'x'.repeat(5000), new ArrayBuffer(8), 42, null]) {
    await r.room.onMessage(a, junk);
  }
  assert.equal(b.sent.length, n);
  assert.equal(a.closed, null);
});

test('state numbers are bounded', () => {
  assert.deepEqual(parseState([1, 2, 3, 4, 5, 6, 0, '']), [1, 2, 3, 4, 5, 6, 0, '']);
  assert.deepEqual(parseState([1, 2, 3, 4, 5, 6, 3, '']), [1, 2, 3, 4, 5, 6, 3, ''], 'the jet pack');
  assert.deepEqual(parseState([1, 2, 3, 4, 5, 6, 12, '', [2, 20, 4]]), [1, 2, 3, 4, 5, 6, 12, '', [2, 20, 4]], 'swinging, with the web');
  for (const place of ['shop', '42527190:1', 'mg216432:0', 'bus:3:11']) assert.equal(parseState([1, 2, 3, 4, 5, 6, 0, place])?.[7], place);
  for (const bad of [
    [1, 2, 3, 4, 5, 6, 0],
    [1, 2, 3, 4, 5, 6, 0, '', 8],
    [1, 2, 3, 4, 5, 6, 0, 8],
    [1, 2, 3, 4, 5, 6, 0, 'Up Stairs'],
    [1, 2, 3, 4, 5, 6, 0, '../etc'],
    [1, 2, 3, 4, 5, 6, 0, 'x'.repeat(40)],
    [1, NaN, 3, 4, 5, 6, 0, ''],
    [1, Infinity, 3, 4, 5, 6, 0, ''],
    [1, 1e9, 3, 4, 5, 6, 0, ''],
    [1, 2, 3, 4, 5, 999, 0, ''],
    [1, 2, 3, 4, 5, 6, 5, ''], // vehicle code 5 does not exist
    [1, 2, 3, 4, 5, 6, 0, '', [2, 20, 4]], // only the web mode carries a web
    [1, 2, 3, 4, 5, 6, 12, '', [2, 20]],
    [1, 2, 3, 4, 5, 6, 12, '', [2, NaN, 4]],
    [1, 2, 3, 4, 5, 6, 12, '', [2, 300, 4]], // longer than any web
    [1, 2, 3, 4, 5, 6, 12, '', [2, 20, 4], 1],
    [1, 2, 3, 4, 5, 6, 64, ''],
    [1, 2, 3, 4, 5, 6, 1.5, ''],
    [-1, 2, 3, 4, 5, 6, 0, ''],
    'nope',
  ]) {
    assert.equal(parseState(bad), null, JSON.stringify(bad));
  }
});

test('names and chat are cleaned on both ends', () => {
  assert.equal(cleanName('  Lena  '), 'Lena');
  assert.equal(cleanName(''), 'Oliner');
  assert.equal(cleanName(undefined), 'Oliner');
  assert.equal(cleanName('\u202Eevil\u202C'), 'evil', 'no bidi overrides');
  assert.equal(cleanName('a\u200Bb\u0000c'), 'a b c', 'invisible and control characters become spaces');
  assert.equal([...cleanName('x'.repeat(200))].length, MAX_NAME_LENGTH);
  assert.equal([...cleanName('😀'.repeat(40))].length, MAX_NAME_LENGTH, 'counted in characters, not UTF-16 units');
  assert.equal(cleanName('Zo\u0301\u0301\u0301\u0301\u0301\u0301e'), 'Z\u00f3\u0301\u0301e', 'no towers of accents');
  assert.equal(cleanText('line one\nline two', MAX_CHAT_LENGTH), 'line one line two');
  // The game cleans what the relay sends, too
  const fromRelay = parseServerMessage(JSON.stringify(['j', { id: 'abcdef1234', name: '<b>x</b>\u202E' + 'y'.repeat(50), look: 3 }]));
  assert.equal(fromRelay?.[0], 'j');
  assert.equal([...(fromRelay as ['j', PeerMeta])[1].name].length, MAX_NAME_LENGTH);
});

test('messages round-trip through the parsers', () => {
  const client: ClientMessage[] = [
    ['h', { v: 1, key: 'abcdefghijklmnop', name: 'Lena', look: 12345 }],
    ['s', [100, 1.25, 2, -3.5, 1.57, 6.2, 9, 'bus:0:4']],
    ['e', 0],
    ['q', 3],
    ['c', 'hi'],
    ['n', { name: 'L', look: 0 }],
  ];
  for (const m of client) assert.deepEqual(parseClientMessage(encode(m)), m);
  const server: ServerMessage[] = [
    ['w', { id: 'abcdef1234', room: 'campus-1', max: 16, chat: false, now: 1700000000000, peers: [{ id: 'bbbbbb2222', name: 'Bo', look: 1 }] }],
    ['j', { id: 'abcdef1234', name: 'Lena', look: 2 }],
    ['l', 'abcdef1234'],
    ['s', 'abcdef1234', [100, 1.25, 2, -3.5, 1.57, 6.2, 9, 'bus:0:4']],
    ['e', 'abcdef1234', 2],
    ['q', 'abcdef1234', 1],
    ['c', 'abcdef1234', 'hi'],
    ['n', 'abcdef1234', { name: 'L', look: 9 }],
  ];
  for (const m of server) assert.deepEqual(parseServerMessage(encode(m)), m);
  // Bad keys, ids and rooms never get through
  assert.equal(parseClientMessage(encode(['h', { v: 1, key: 'short', name: 'x', look: 0 }])), null);
  assert.equal(parseClientMessage(encode(['h', { v: 1, key: 'has spaces in it!!!!', name: 'x', look: 0 }])), null);
  assert.equal(parseServerMessage(JSON.stringify(['l', '../../etc'])), null);
  assert.equal(parseServerMessage(JSON.stringify(['w', { id: 'abcdef1234', room: 'Bad Room', peers: [] }])), null);
});

test('room ids and invite codes', () => {
  for (const ok of ['campus-1', 'k7m2qd', 'a1', 'slac-wednesday']) assert.ok(isRoomId(ok), ok);
  for (const bad of ['', 'a', '-abc', 'Campus-1', 'a b', 'a/b', 'x'.repeat(33), 5, null]) assert.ok(!isRoomId(bad), String(bad));
  const codes = new Set(Array.from({ length: 200 }, () => newRoomCode()));
  for (const c of codes) {
    assert.ok(isRoomId(c), c);
    assert.match(c, /^[a-hj-km-np-z2-9]{6}$/, 'no look-alike characters');
  }
  assert.ok(codes.size > 190, 'codes are random');
});

test('the origin allow-list', () => {
  const list = parseList('https://play.olincatalyst.org, http://localhost:5173 ,https://olin-simulator-*.vercel.app');
  assert.equal(list.length, 3);
  assert.ok(originAllowed('https://play.olincatalyst.org', list));
  assert.ok(originAllowed('http://localhost:5173', list));
  assert.ok(originAllowed('https://olin-simulator-git-multiplayer-team.vercel.app', list));
  assert.ok(!originAllowed('https://olin-simulator-x.evil.vercel.app', list), 'a * never spans a dot');
  assert.ok(!originAllowed('https://evil.example', list));
  assert.ok(!originAllowed('https://play.olincatalyst.org.evil.example', list));
  assert.ok(!originAllowed('https://olin-simulator-x.vercel.app.evil.example', list));
  assert.ok(!originAllowed('https://xolin-simulator-a.vercel.app', list));
  assert.ok(originAllowed(null, list), 'no Origin header: not a browser, let it through');
  assert.ok(originAllowed('https://anything.example', []), 'an empty list allows every site');
});
