'use strict';
// The menus of the message field: which side they open on, and the move that keeps them whole inside the window.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs'), path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const bloc = (debut, fin) => { const i = html.indexOf(debut); assert.ok(i >= 0, debut); return html.slice(i, html.indexOf(fin, i)); };
const ctx = { innerHeight: 800, Math };
vm.runInNewContext(bloc('function keepInside(', '/* On a phone the menu is a sheet'), ctx);
const boite = (top, height) => ({ style: {}, getBoundingClientRect: () => ({ top, bottom: top + height }) });
const decalage = (menu, bouton) => { menu.style.transform = 'translateY(99px)'; ctx.keepInside(menu, bouton); return Number((/-?\d+/.exec(menu.style.transform) || [0])[0]); };

test('a menu moves only by what it takes to stay in the window', () => {
  assert.equal(decalage(boite(300, 380)), 0, 'it fits: left where it is');
  assert.equal(decalage(boite(500, 380)), -88, 'too low: up, 8 px from the edge');
  assert.equal(decalage(boite(-101, 380)), 109, 'cut by the top: down');
  assert.equal(decalage(boite(300, 900)), -292, 'taller than the window: its top stays visible');
});

test('a menu that has to go over its button covers it whole', () => {
  assert.equal(decalage(boite(440, 380), boite(402, 32)), -38, 'it would cut the label in two: up to the top of the button');
  assert.equal(decalage(boite(480, 380), boite(402, 32)), -78, 'already above the label: nothing more');
  assert.equal(decalage(boite(415, 380), boite(377, 32)), -3, 'just under the button: it stays free');
});

test('a new conversation opens the model menu downwards, a started one upwards', () => {
  const f = bloc('function openModelMenu(', '\n}');
  assert.match(f, /placeMenu\(anchor, !!S\.cur,/);
  assert.match(f, /fitMenu\(\)/);
});

test('the model menu is not redrawn while nothing changed: a click in progress keeps its row', () => {
  const f = bloc('function drawModelMenu(', '\n}');
  assert.match(f, /m\.lignes/);
  assert.match(f, /outerHTML/);
});

test('the logo beside the model: its maker, the connector only when nobody knows it', () => {
  const logos = fs.readFileSync(path.join(__dirname, '..', 'mosaik', 'web', 'logos.js'), 'utf8').replace(/^export /gm, '');
  assert.ok(!logos.includes('</script'), 'fits in the page');
  const c = { k: null };
  vm.runInNewContext(`const LOGOS_IA = (() => {${logos}\nreturn { brandOf, logo: b => ({ b, removeAttribute() {} }) };})(), S = { models: {} }, MARQUES = { openai: 1, 'claude-code': 1 }, BRANDS = ['claude-code', 'openai', 'xai', 'mistral', 'ollama'].map(k => ({ k }));
    const pick = () => k, providerById = () => ({}), pickLabel = () => k.model, brandOf = () => BRANDS[4], marque = x => x, logo = b => b.k, h = (t, a, s) => s.b;
    ${bloc('function logoModele(', '\nfunction modelBtnLabel')}; this.logoModele = logoModele;`, c);
  const de = model => { c.k = { providerId: 'p', model }; return c.logoModele(); };
  assert.deepEqual(['qwen3.8:9b', 'gemma3:4b', 'llama3.2:3b', 'deepseek-r1:8b', 'mistral-small', 'gpt-oss:20b', 'something-else:7b', ''].map(de), ['qwen', 'gemma', 'meta', 'deepseek', 'mistral', 'openai', 'ollama', 'ollama']);
});

test('the styles of the sign-in page stay in it: the button that removes a file keeps its own size', () => {
  const css = html.slice(0, html.indexOf('</style>'));
  assert.ok(!/(^|[},\s])\.cx(?![-\w])[^{}]*\{[^}]*min-height/m.test(css));
  assert.match(html, /class: 'cx-root'/);
});
