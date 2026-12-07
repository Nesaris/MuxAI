'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18N = require('../i18n');

test('languages: English by default, the first supported one otherwise', () => {
  assert.equal(I18N.pick(), 'en');
  assert.equal(I18N.pick('ja-JP,zh;q=0.8'), 'en');
  assert.equal(I18N.pick('pt-BR,pt;q=0.9,en;q=0.5'), 'pt');
  assert.equal(I18N.pick('', 'de_DE'), 'de');
  assert.deepEqual(I18N.LANGS, ['en', 'fr', 'es', 'de', 'pt', 'it']);
});

test('every sentence exists in all six languages, with the same placeholders', () => {
  const seen = new Set();
  for (const e of I18N.ENTRIES) {
    assert.equal(e.length, I18N.LANGS.length, e[0]);
    assert.ok(!seen.has(e[0]), `twice: ${e[0]}`); seen.add(e[0]);
    const ph = s => (s.match(/\{\w+\}/g) || []).sort().join();
    for (const x of e) { assert.ok(x && x.trim(), e[0]); assert.equal(ph(x), ph(e[0]), `${e[0]} → ${x}`); }
  }
  assert.equal(I18N.t('it', 'GitHub answered {status}', { status: 502 }), 'GitHub ha risposto 502');
  assert.equal(I18N.t('es', 'Not in the dictionary'), 'Not in the dictionary');
});

test('mini app: written in English, every visible sentence has its translations', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'miniapp.html'), 'utf8');
  assert.match(html, /<html lang="en">/);
  assert.match(html, /href: '\/\?retour=miniapp'/, 'signing in from the mini app comes back to it');
  const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(index, /get\('retour'\) === 'miniapp'\) return location\.replace\('\/miniapp'\)/, 'fixed destination only');
  const cles = [...html.matchAll(/data-tp?="([^"]+)"/g), ...html.matchAll(/\bt\('([^']+)'/g)].map(m => m[1]);
  assert.ok(cles.length >= 20);
  for (const k of cles) assert.ok(I18N.T.fr[k], `untranslated: ${k}`);
  const visible = html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.doesNotMatch(visible, /[àâçéèêëîïôûùœ«»]/, 'no French left in the page');
});

test('connecteur Claude Code sur un appareil : la connexion guidée reste proposée', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(index, /\(!p\.deviceId \|\| p\.type === 'claude-code'\) && \['out', 'Reconnecter le compte'/);
});
