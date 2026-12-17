'use strict';
// Visual blocks (cards, diagram, tasks, pipeline, chart, timeline): drawn in the web chat, plain text on Telegram.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const racine = path.join(__dirname, '..');
const serveur = fs.readFileSync(path.join(racine, 'server.js'), 'utf8');
const index = fs.readFileSync(path.join(racine, 'public', 'index.html'), 'utf8');
const source = /^function visuelsEnTexte\(t\) \{[\s\S]*?\n\}\n/m.exec(serveur)[0];
const visuelsEnTexte = new Function(source + 'return visuelsEnTexte;')();

test('Telegram : un bloc visuel devient du texte lisible', () => {
  const t = visuelsEnTexte('Voici.\n```pipeline\n{"title":"CI v1","stages":[{"name":"Tests","status":"success","duration":"1 min"},{"name":"Image","status":"running"}]}\n```\nFin.');
  assert.equal(t, 'Voici.\nCI v1\n✅ Tests · 1 min\n⏳ Image\nFin.');
  const d = visuelsEnTexte('```diagram\n{"nodes":[{"id":"a","label":"Pare-feu"},{"id":"b","label":"Switch"}],"edges":[{"from":"a","to":"b","label":"10 Gb/s"}]}\n```');
  assert.equal(d, 'Pare-feu → Switch (10 Gb/s)');
  assert.equal(visuelsEnTexte('```chart\n{"labels":["L","M"],"series":[{"name":"In","values":[1,2]}]}\n```'), '• In : L 1, M 2');
});

test('Telegram : un JSON invalide reste tel quel', () => {
  const brut = '```tasks\n{pas du json}\n```';
  assert.equal(visuelsEnTexte(brut), brut);
});

test('interface : les six blocs sont dessinés sans gestionnaire en ligne ni ressource externe', () => {
  for (const k of ['cards', 'diagram', 'tasks', 'pipeline', 'chart', 'timeline']) assert.match(index, new RegExp(`\\b${k}\\(j\\)`), k);
  const viz = index.slice(index.indexOf('const VIZ '), index.indexOf('function vizSchema'));
  assert.ok(viz.length > 1000);
  assert.doesNotMatch(viz, /\son[a-z]+=/i, 'no inline event handler (the CSP forbids them)');
  assert.doesNotMatch(viz, /https?:\/\/(?!www\.w3\.org)/, 'no external resource');
});

test('interface : un bloc visuel hostile ne laisse passer ni balise ni lien dangereux', () => {
  const code = index.slice(index.indexOf('/* ───────── Markdown'), index.indexOf('/* ───────── État'));
  const md = new Function(code + '; return md;')();
  const h = md('```cards\n[{"title":"<img src=x onerror=a()>","value":"<script>a()</script>","link":"javascript:a()","tone":"\\"><b>"}]\n```\n\n```diagram\n{"nodes":[{"id":"a","label":"<svg onload=a()>","color":"red;background:url(x)"}],"edges":[]}\n```\n\n```pipeline\n{"title":"x","url":"http://example.org/\\"onmouseover=\\"a()","stages":[{"name":"<u>s</u>","status":"<i>"}]}\n```');
  assert.match(h, /class="viz viz-cards"/); assert.match(h, /class="viz viz-diagram"/); assert.match(h, /class="viz viz-pipeline"/);
  assert.doesNotMatch(h, /<script|<img|<u>|<i>|<svg onload/i);
  assert.doesNotMatch(h, /<[a-z]+(\s+[\w:-]+(="[^"]*")?)*\s+on[a-z]+=/i, 'no event attribute inside a tag (escaped text in a quoted value is fine)');
  assert.doesNotMatch(h, /javascript:|url\(x\)|http:\/\/example/i);
  assert.match(md('```chart\n{pas du json}\n```'), /<pre>/, 'invalid JSON is shown as code');
});
