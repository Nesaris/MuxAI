'use strict';
// Drawing on a picture before sending it, the two-line input bar of a new chat (effort slider with the buttons) and the effort badge.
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
  assert.match(page, /input, \.\.\.\(barreEffort \|\| compactChat\(\) \? \[h\('div', \{ class: 'pied' \}, barreEffort, h\('span', \{ class: 'sp' \}\), \.\.\.actions\)\] : actions\)\)/);
  for (const fn of ['navPour', 'navImage', 'navEvenement', 'navBouton']) {
    const body = page.split('function ' + fn + '(')[1];
    assert.match(body, /^[^{]*\{\s*if \(compactChat\(\)\)/);
  }
  assert.match(page, /\.pill \.pied\{flex:0 0 100%/);
});

test('effort badge beside the model: hidden at Auto, animated at Max', () => {
  assert.match(page, /function badgeEffort\(\)/);
  assert.match(page, /if \(!e \|\| !e\[0\]\) return null;/);
  assert.match(page, /'data-effort': true/);
  assert.match(page, /\.efb\.max/);
  assert.match(page, /prefers-reduced-motion[^}]*\.efb/);
});

test('machine at the top, then AI → model next to the message', () => {
  assert.match(page, /title: 'Choisir la machine', onclick: e => openProviderMenu/);
  assert.match(page, /function choisirMachine\(mc\)/);
  assert.match(page, /const iasDeLaMachine = \(\) =>/);
  assert.match(page, /function listeModeles\(p, k\)/);
  assert.match(page, /S\.iaPage = p\.id; openKeys\.clear\(\); drawModelMenu\(\)/);
  assert.match(page, /if \(!f\.classList\.contains\('nid'\)\)/);
});

test('model families open their versions on the left of the menu', () => {
  assert.match(page, /m\.classList\.toggle\('left', m\.getBoundingClientRect\(\)\.left - 240 >= 8\)/);
});

test('the effort sliders of the input bar and of the model menu move together', () => {
  assert.match(page, /el\.suivre = l =>/);
  assert.match(page, /\$\$\('\.effz'\)\.forEach\(x => x !== el && x\.suivre && x\.suivre\(l\)\)/);
});
