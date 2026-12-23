'use strict';
// A change to a window is written as the places that change, and applied as it comes.
const test = require('node:test');
const assert = require('node:assert/strict');

test('Mosaik applies the changes an AI writes for a window, one by one', async () => {
  const { Patch, swap } = await import('../mosaik/ai/patch.js');
  const { Blocks } = await import('../mosaik/ai/blocks.js');
  const { build } = await import('../mosaik/ai/prompt.js');
  const page = '<!doctype html>\n<html><head><style>\n  h1 { color: red; }\n</style></head>\n<body>\n  <h1>Hello</h1>\n  <p>One</p>\n</body></html>\n';
  assert.equal(swap(page, '<h1>Hello</h1>', '<h1>Bye</h1>').includes('  <h1>Bye</h1>\n'), true);
  assert.equal(swap(page, 'h1 { color: red; }\n</style></head>\n', 'h1{color:blue}\n</style></head>\n').includes('h1{color:blue}\n</style>'), true);   // indentation differs
  assert.equal(swap(page, 'nope', 'x'), null);
  const reply = 'I change two things.\n```window edit "Home"\n<<<<<<< SEARCH\n  <h1>Hello</h1>\n=======\n  <h1>Bye</h1>\n>>>>>>> REPLACE\n\n<<<<<<< SEARCH\nabsent\n=======\nx\n>>>>>>> REPLACE\n<<<<<<< SEARCH\n<p>One</p>\n=======\n<p>Two</p>\n<p>Three</p>\n>>>>>>> REPLACE\n```\nDone.';
  for (const size of [1, 3, 7, 1000]) {
    const b = new Blocks(), p = new Patch(page); let text = '', opened = null, closed = 0, changes = 0;
    const take = evs => { for (const e of evs) { if (e.text !== undefined) text += e.text; else if (e.open) opened = e.open; else if (e.code !== undefined) changes += p.feed(e.code) ? 1 : 0; else if (e.close) closed++; } };
    for (let i = 0; i < reply.length; i += size) take(b.feed(reply.slice(i, i + size)));
    take(b.end()); p.end();
    assert.deepEqual(opened, { kind: 'edit', title: 'Home' });
    assert.equal(closed, 1); assert.ok(changes >= 1); assert.equal(p.done, 2); assert.equal(p.missed, 1);
    assert.equal(p.text, page.replace('Hello', 'Bye').replace('<p>One</p>', '<p>Two</p>\n<p>Three</p>'));
    assert.equal(text, 'I change two things.\nDone.');
  }
  const q = new Patch(page); q.feed('<<<<<<< SEARCH\n<p>One</p>\n=======\n<p>Z</p>\n'); q.end(true); assert.equal(q.text.includes('<p>Z</p>'), true);
  const r = new Patch(page); r.feed('<<<<<<< SEARCH\n<p>One</p>\n=======\n<p>Z</p>\n'); r.end(false); assert.equal(r.text, page);
  const mk = family => build({ kind: 'chat', me: { id: 'chat', name: 'A' }, history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'x\n[[missed:2]]\n[[missed:0]]' }], windows: new Map(), versionText: () => '', family, names: new Map() });
  assert.match(mk('cloud').system, /window edit "Same title"/); assert.doesNotMatch(mk('local').system, /window edit|\{EDIT\}/);
  assert.match(mk('cloud').messages[1].content, /2 of these changes were not applied/); assert.match(mk('cloud').messages[1].content, /no window with this title/);
});
