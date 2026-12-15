'use strict';
// Default skills of a project, and the questions form every AI is told about.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

let systeme = '', reponse = '';
const ollama = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    if (rq.url === '/api/tags') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ models: [{ name: 'essai' }] })); }
    systeme = ((JSON.parse(b || '{}').messages || []).find(m => m.role === 'system') || {}).content || '';
    rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    rs.end(JSON.stringify({ message: { content: reponse || 'Deux questions.\n```questions\n{"questions":[{"question":"Which layout?","options":["Sidebar","Top bar"]}]}\n```' } }) + '\n' + JSON.stringify({ done: true }) + '\n');
  });
});
let proc, base, cookie, prov;
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined }).then(async r => ({ code: r.status, corps: await r.json() }));

before(async () => {
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-proj-')) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  prov = (await req('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:' + ollama.address().port })).corps;
});
after(() => { proc?.kill('SIGKILL'); ollama.close(); });

const skill = async nom => (await req('POST', '/api/skills', { name: 'SKILL.md', data: Buffer.from(`---\nname: ${nom}\ndescription: test skill ${nom}\n---\nDo it well.\n`).toString('base64') })).corps.skills[0];

test('un projet active ses skills par défaut dans chaque nouvelle conversation', async () => {
  const a = await skill('audit-essai'), b = await skill('redaction-essai');
  const p = (await req('POST', '/api/projects', { name: 'Essai', skillIds: [a.id, 'inconnu', a.id] })).corps;
  assert.deepEqual(p.skillIds, [a.id], 'seulement des skills installés, sans doublon');
  const c1 = (await req('POST', '/api/conversations', { projectId: p.id })).corps;
  assert.deepEqual(c1.skillIds, [a.id]);
  const c2 = (await req('POST', '/api/conversations', { projectId: p.id, skillIds: [b.id] })).corps;
  assert.deepEqual(c2.skillIds, [b.id], 'ce qui est coché avant le premier message l’emporte');
  const c3 = (await req('POST', '/api/conversations', { projectId: p.id, skillIds: [] })).corps;
  assert.deepEqual(c3.skillIds, [], 'tout décocher reste possible');
  assert.deepEqual((await req('POST', '/api/conversations', {})).corps.skillIds, [], 'hors projet : aucun');
  await req('DELETE', '/api/skills/' + a.id);
  assert.deepEqual((await req('GET', '/api/boot')).corps.projects.find(x => x.id === p.id).skillIds, [], 'un skill retiré quitte aussi les projets');
});

test('toutes les IA savent poser des questions en formulaire', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const t = await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'fais-moi une page', providerId: prov.id, model: 'essai' }) })).text();
  assert.match(systeme, /# Asking questions/); assert.match(systeme, /```questions/);
  const fin = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message;
  assert.match(fin.content, /```questions\n\{"questions"/, 'le bloc est gardé tel quel : l’interface en fait le formulaire');
});

test('l’IA ouvre le design toute seule quand elle rend une page entière', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  assert.equal(conv.design, false);
  reponse = 'Voici la page.\n```html\n<!doctype html><html><body><h1>Accueil</h1></body></html>\n```';
  const t = await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'dessine une page d’accueil', providerId: prov.id, model: 'essai' }) })).text();
  reponse = '';
  assert.match(systeme, /# Design canvas/, 'hors mode design, l’IA sait qu’elle peut ouvrir le canevas');
  const fin = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message;
  assert.ok((fin.files || []).some(f => f.type === 'text/html'), 'la page devient la première version');
  assert.equal((await req('GET', '/api/conversations/' + conv.id)).corps.conv.design, true);
  // Closed by the user: the next page does not reopen it; turned back on, it opens again.
  assert.equal((await req('PATCH', '/api/conversations/' + conv.id, { design: false })).corps.design, false);
  reponse = 'Encore.\n```html\n<!doctype html><html><body><h1>v2</h1></body></html>\n```';
  await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'une autre', providerId: prov.id, model: 'essai' }) })).text();
  reponse = '';
  assert.equal((await req('GET', '/api/conversations/' + conv.id)).corps.conv.design, false, 'fermé par l’utilisateur, il reste fermé');
  assert.equal((await req('PATCH', '/api/conversations/' + conv.id, { design: true })).corps.design, true);
});

test('une page renvoyée en réponse à un fichier joint n’ouvre pas le design', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Voici index.html :\n```html\n<!doctype html><html><body><h1>Site</h1></body></html>\n```';
  const files = [{ name: 'index.html', data: Buffer.from('<!doctype html><html><body><h1>Site</h1></body></html>').toString('base64') }];
  await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'analyse ce projet', files, providerId: prov.id, model: 'essai' }) })).text();
  reponse = '';
  assert.equal((await req('GET', '/api/conversations/' + conv.id)).corps.conv.design, false);
});

test('la génération d’images est coupée pour l’instant', async () => {
  assert.equal((await req('GET', '/api/images')).code, 404);
  assert.equal((await req('POST', '/api/images', { type: 'comfyui', name: 'X', url: 'http://192.0.2.10:8188' })).code, 404);
  assert.deepEqual((await req('GET', '/api/boot')).corps.imagers, []);
  assert.doesNotMatch(systeme, /# Images/);
});
