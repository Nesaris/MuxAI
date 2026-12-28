'use strict';
// Sorting: as many skills as wanted (their files kept out of the main base), skill folders inside folders, pinned
// conversations and projects, conversations dragged into a project, and a link in bold shown without its asterisks.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(racine, 'public', 'index.html'), 'utf8');
const MOT = 'mot-de-passe-solide-1';
let proc, base, cookie, tmp, port;
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: await r.json().catch(() => null) }));
async function demarrer() {
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: path.join(tmp, 'data'), MUXAI_KEY: ['cle', 'maitresse', 'des', 'essais', '0123456789'].join('-') }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
}
const arreter = () => new Promise(r => { proc.once('exit', r); proc.kill('SIGTERM'); });
const connecter = async route => {
  const r = await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: MOT }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0] || cookie;
};

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-rangement-'));
  port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  base = 'http://127.0.0.1:' + port;
  await demarrer(); await connecter('/api/auth/register');
});
// The server still writes on its way out: its folder goes only once it has ended.
const arrete = p => new Promise(ok => { if (!p || p.exitCode !== null || p.signalCode) return ok(); p.once('exit', ok); p.kill('SIGKILL'); });
after(async () => { await arrete(proc); fs.rmSync(tmp, { recursive: true, force: true }); });

test('more than 40 skills install, their files live out of the main base and come back after a restart', async () => {
  const ids = [];
  for (let i = 0; i < 60; i++) {
    const md = `---\nname: essai-${i}\ndescription: Skill number ${i}\n---\n# Essai ${i}\nUNIQUE-TEXT-${i}\n`;
    const r = await req('POST', '/api/skills', { name: `essai-${i}.md`, data: Buffer.from(md).toString('base64') });
    assert.equal(r.code, 200, JSON.stringify(r.corps));
    ids.push(r.corps.skills[0].id);
  }
  const dossier = path.join(tmp, 'data', 'skills');
  assert.ok(fs.existsSync(path.join(dossier, ids[59] + '.json')), 'one sealed file per skill');
  await arreter(); await demarrer(); await connecter('/api/auth/login');
  const liste = (await req('GET', '/api/skills')).corps;
  const k = liste.find(x => x.id === ids[59]);
  assert.ok(k && k.taille > 0 && k.fichiers.includes('SKILL.md'), 'files read back');
  assert.ok(liste.length >= 60);
  // A conversation may turn on more than 20 of them.
  const conv = (await req('POST', '/api/conversations', { skillIds: ids.slice(0, 50) })).corps;
  assert.equal(conv.skillIds.length, 50);
  assert.equal((await req('DELETE', '/api/skills/' + ids[59])).code, 200);
  assert.ok(!fs.existsSync(path.join(dossier, ids[59] + '.json')), 'its file goes with it');
});

test('a skill folder may sit in another one, four levels at most', async () => {
  const liste = (await req('GET', '/api/skills')).corps, [a, b] = liste.filter(x => x.nom.startsWith('essai-'));
  const r = await req('POST', '/api/skills/dossiers', { dossiers: { [a.id]: ' Design / Logos ', [b.id]: 'A/B/C/D/E' } });
  assert.equal(r.code, 200);
  const apres = (await req('GET', '/api/skills')).corps;
  assert.equal(apres.find(x => x.id === a.id).dossier, 'Design/Logos');
  assert.equal(apres.find(x => x.id === b.id).dossier, 'A/B/C/D');
  await req('PATCH', '/api/skills/' + a.id, { dossier: '' });
  assert.equal((await req('GET', '/api/skills')).corps.find(x => x.id === a.id).dossier, '');
});

test('conversations and projects are pinned; a conversation moves into a project', async () => {
  const p = (await req('POST', '/api/projects', { name: 'Réseau' })).corps;
  assert.equal((await req('PATCH', '/api/projects/' + p.id, { pinned: true })).corps.pinned, true);
  const conv = (await req('POST', '/api/conversations', {})).corps;
  assert.equal(conv.pinned, false);
  const r = (await req('PATCH', '/api/conversations/' + conv.id, { pinned: true, projectId: p.id })).corps;
  assert.equal(r.pinned, true); assert.equal(r.projectId, p.id);
  assert.equal((await req('PATCH', '/api/conversations/' + conv.id, { pinned: false })).corps.pinned, false);
  assert.equal((await req('PATCH', '/api/projects/' + p.id, { pinned: false })).corps.pinned, undefined);
});

test('interface: a link in bold shows without its asterisks; drag and drop and pins are wired', () => {
  const code = index.slice(index.indexOf('/* ───────── Markdown'), index.indexOf('/* ───────── État'));
  const md = new Function(code + '; return md;')();
  const h = md('Voici : **https://preview.example.org/page-1/** et *https://example.org/a*.');
  assert.doesNotMatch(h, /\*/, 'no asterisk left');
  assert.match(h, /<strong><a href="https:\/\/preview\.example\.org\/page-1\/"/);
  assert.match(h, /<em><a href="https:\/\/example\.org\/a"/);
  assert.match(index, /ondragstart: e => \{ e\.dataTransfer\.setData\(GLISSE/);
  assert.match(index, /item\('pin', c\.pinned \? 'Désépingler' : 'Épingler'/);
  assert.match(index, /function projetMenu\(/);
});
