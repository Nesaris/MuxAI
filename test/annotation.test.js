'use strict';
// Drawing on a picture before sending it, and the two-line input bar of a new chat (effort slider with the buttons).
// Checks the page code: the drawing stays in the browser and only produces a PNG joined to the message being written.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');

const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const corps = nom => { const i = page.indexOf(`function ${nom}(`); assert.ok(i > 0, nom + ' manque'); return page.slice(i, page.indexOf('\n}\n', i)); };

test('l’éditeur de dessin a ses outils et ne rend qu’un PNG joint au message', () => {
  const a = corps('annoter');
  for (const o of ['stylo', 'surligneur', 'fleche', 'cadre', 'texte']) assert.match(a, new RegExp(`'${o}'`));
  assert.match(a, /cv\.toBlob\(/); assert.match(a, /\}, 'image\/png'\);/);
  assert.match(a, /new File\(\[b\], n, \{ type: 'image\/png' \}\)/);
  assert.match(a, /-annotee\.png/);
  assert.match(a, /annuler|refaire/);
  // nothing leaves the browser: no request, no external address
  assert.doesNotMatch(a, /fetch\(|XMLHttpRequest|https?:\/\//);
  // the canvas takes pointer events (mouse, finger, pen) without scrolling the page
  assert.match(page, /\.antoile\{[^}]*touch-action:none/);
});

test('une image jointe s’ouvre dans l’éditeur et y est remplacée ; une image envoyée peut être redessinée', () => {
  const c = corps('chipNode');
  assert.match(c, /class: 'chimg'/);
  assert.match(c, /annoter\(src, f\.name, n => \{ const i = S\.pj\.indexOf\(f\); if \(i < 0\) return; S\.pj\[i\] = n;/);
  const ap = page.slice(page.indexOf('async function apercu('), page.indexOf('async function apercu(') + 1500);
  assert.match(ap, /'Dessiner'/);
  assert.match(ap, /annoter\(url\(f, true\), f\.name, n => joindre\(\[n\]\)\)/);
});

test('nouveau chat : le champ seul sur sa ligne, l’effort puis micro, modèle et envoi sur la ligne du dessous', () => {
  assert.match(page, /const barreEffort = !conv && prov && avecEffort\(\) \? curseurEffort\(true\) : null;/);
  assert.match(page, /input, \.\.\.\(barreEffort \? \[h\('div', \{ class: 'pied' \}, barreEffort, h\('span', \{ class: 'sp' \}\), \.\.\.actions\)\] : actions\)\)/);
  assert.match(page, /\.pill \.pied\{flex:0 0 100%/);
});
