'use strict';
// Tablets: the page and its script agree on what a tablet is, nothing opens the keyboard by itself, and the canvas follows fingers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const html = lire('public/index.html'), css = lire('mosaik/web/mosaik.css');
const TIROIR = '(max-width:820px),(pointer:coarse) and (orientation:portrait) and (max-width:1100px)';

test('the drawer: same condition in the styles, in the script and for the side panel', () => {
  assert.ok(html.includes(`@media ${TIROIR}{`), 'styles');
  assert.ok(html.includes(`const MQ = matchMedia('${TIROIR}')`), 'script');
  assert.ok(html.includes(`!matchMedia('${TIROIR}').matches`), 'side panel at start');
});

test('on touch screens targets are larger; the icon rail of Mosaik stays for a mouse', () => {
  assert.match(html, /@media \(pointer:coarse\)\{/);
  assert.match(css, /@media \(pointer:coarse\) and \(min-width:761px\) and \(max-width:1100px\)\{/);
  for (const m of css.match(/@media[^{]*min-width:761px[^{]*max-width:1100px[^{]*\{/g)) assert.match(m, /pointer:(fine|coarse)/, m);
});

test('the keyboard: a window being written in moves once above it, and never during a zoom', async () => {
  const file = [];
  Object.assign(globalThis, { requestAnimationFrame: f => file.push(f), cancelAnimationFrame: () => {}, matchMedia: q => ({ matches: q === '(pointer:coarse)' }) });
  const src = lire('mosaik/web/board.js'), corps = src.slice(src.indexOf('  typing() {'), src.indexOf('  // ---- windows ----'));
  const champ = { matches: () => true, closest: () => ({ dataset: { id: 'a' } }), getBoundingClientRect: () => ({ top: 560, bottom: 620 }) };
  const B = new Function('document', 'touch', `return class {${corps}}`)({ activeElement: champ }, () => true);
  const b = Object.assign(new B(), { items: new Map([['a', {}]]), cam: { x: 0, y: 0, k: 1 }, rect: { height: 400, bottom: 450 }, n: 0, move(c) { this.cam = c; this.n++; } });
  b.gliding = true; b.typing(); assert.equal(b.n, 0, 'waits for the zoom');
  b.gliding = false; b.raf2 = 1; b.typing(); assert.equal(b.n, 0, 'waits for the frame'); b.raf2 = 0; file.shift()();
  assert.equal(b.n, 1); assert.equal(b.cam.y, -(620 + 56 - 450));
});
