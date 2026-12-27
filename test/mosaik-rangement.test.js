'use strict';
// Tidying a canvas: every window beside what it is linked to, nothing overlapping, no link behind a third window.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = import('../mosaik/web/arrange.js');
const SIZE = { chat: [380, 520], discussion: [860, 700], note: [380, 420], preview: [640, 480] };
let n = 0;
const win = (kind, x = 0, y = 0) => ({ id: 'w' + ++n, kind, x, y, w: SIZE[kind][0], h: SIZE[kind][1] });
const link = (a, b) => ({ a: a.id, b: b.id });
const boxes = to => [...to].map(([w, [x, y]]) => ({ id: w.id, x, y, w: w.w, h: w.h }));
function clean(to, count) {
  const l = boxes(to); assert.equal(l.length, count, 'every window is placed');
  for (const a of l) for (const b of l) if (a.id < b.id) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} and ${b.id} overlap`);
}

test('a chat, its note, a team sharing it and the team’s own note: two rows, edges aligned', async () => {
  const { arrange } = await load;
  const chat = win('chat', 0, 600), shared = win('note'), team = win('discussion', 0, 1200), own = win('note', 1000, 1200), links = [link(shared, chat), link(shared, team), link(own, team)];
  const to = arrange([chat, shared, team, own], links), at = w => to.get(w); clean(to, 4);
  assert.deepEqual(at(chat), [0, 0]);
  assert.equal(at(shared)[1], 0, 'the note is beside the chat, not above it'); assert.equal(at(shared)[0] + shared.w, team.w, 'and ends where the team ends');
  assert.equal(at(team)[0], 0); assert.ok(at(team)[1] > chat.h);
  assert.equal(at(own)[1], at(team)[1]); assert.ok(at(own)[0] > team.w);
  for (const [w, [x, y]] of to) Object.assign(w, { x, y });
  assert.deepEqual(boxes(arrange([chat, shared, team, own], links)), boxes(to), 'tidying again moves nothing');
});

test('a note shared by two chats stands between them, one shared by three stands above', async () => {
  const { arrange } = await load, [a, b, c] = [0, 500, 1000].map(x => win('chat', x)), two = win('note'), three = win('note');
  let to = arrange([a, b, c, two], [link(two, a), link(two, c)]); clean(to, 4);
  assert.ok(to.get(a)[0] < to.get(two)[0] && to.get(two)[0] < to.get(c)[0] && to.get(c)[0] < to.get(b)[0]);
  to = arrange([a, b, c, three], [a, b, c].map(x => link(three, x))); clean(to, 4);
  assert.ok(to.get(three)[1] + three.h < 0); assert.equal(to.get(three)[0], to.get(b)[0], 'centred');
});

test('nothing overlaps, whatever is on the canvas', async () => {
  const { arrange } = await load; let s = 7; const r = k => (s = (s * 48271) % 2147483647) % k;
  for (let i = 0; i < 100; i++) {
    const l = Array.from({ length: 1 + r(24) }, () => Object.assign(win(['chat', 'chat', 'discussion', 'note', 'preview'][r(5)], r(4000), r(3000)), { w: 300 + r(600), h: 250 + r(600) }));
    const links = Array.from({ length: r(20) }, () => link(l[r(l.length)], l[r(l.length)])).filter(x => x.a !== x.b);
    clean(arrange(l, links), l.length);
  }
  assert.equal(arrange([], []).size, 0);
});

test('two chats, a preview and two shared notes: no link behind a window, none crossing', async () => {
  const { arrange, faults } = await load;
  const a = win('chat', 0, 0), shot = win('preview', 500, 0), rules = win('note', 1300, 0), b = win('chat', 1800, 0), note = win('note', 2300, 0), team = win('discussion', 900, 700);
  const all = [a, shot, rules, b, note, team], links = [link(shot, a), link(rules, a), link(rules, team), link(note, team), link(note, b)];
  const to = arrange(all, links); clean(to, 6); assert.equal(faults(to, links), 0);
  assert.ok(to.get(a)[1] < to.get(team)[1], 'the chat stays above the team');
  assert.deepEqual(boxes(arrange(all, links)), boxes(to), 'same canvas, same result');
});

test('trees and rings never hide a link; a tangle still comes out without overlap', async () => {
  const { arrange, faults } = await load; let s = 5; const r = k => (s = (s * 48271) % 2147483647) % k;
  for (let i = 0; i < 40; i++) {
    const l = Array.from({ length: 3 + r(7) }, () => win(['chat', 'chat', 'discussion', 'note', 'preview'][r(5)], r(4000), r(3000))), links = l.slice(1).map((w, k) => link(w, l[r(k + 1)])); if (i % 2) links.push(link(l[0], l.at(-1)));
    const to = arrange(l, links); clean(to, l.length); assert.equal(faults(to, links), 0, 'canvas ' + i);
  }
  const l = Array.from({ length: 7 }, () => win('chat')), links = l.flatMap((a, i) => l.slice(i + 1).map(b => link(a, b))); clean(arrange(l, links), 7);
});
