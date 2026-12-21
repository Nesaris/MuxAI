'use strict';
// The media workshop: the built-in skill ships with MuxAI (installed once, never put back once removed), video and
// sound files go up to 50 MB and play in MuxAI's own player, served in byte ranges.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const MOT = 'mot-de-passe-solide-1';
let proc, base, cookie, tmp, port;
const req = (m, chemin, corps, extra = {}) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie, ...extra }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, entetes: r.headers, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }));
async function demarrer() {
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: path.join(tmp, 'data'), MUXAI_KEY: ['cle', 'maitresse', 'des', 'essais', '0123456789'].join('-') }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
}
const arreter = () => new Promise(r => { proc.once('exit', r); proc.kill('SIGTERM'); });

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-media-'));
  port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  base = 'http://127.0.0.1:' + port;
  await demarrer();
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: MOT }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(() => { proc?.kill('SIGKILL'); });

test('the media workshop skill ships with MuxAI, and stays removed once an administrator removed it', async () => {
  const skills = (await req('GET', '/api/skills')).corps;
  const liste = Array.isArray(skills) ? skills : skills.skills;
  const k = liste.find(x => x.nom === 'media-workshop');
  assert.ok(k, 'installed at start');
  assert.equal(k.source, 'MuxAI (built in)');
  assert.deepEqual(k.fichiers, ['SKILL.md', 'blender.md', 'images.md', 'video.md']);
  const motion = liste.find(x => x.nom === 'motion-design');
  assert.ok(motion, 'the motion design skill ships too');
  assert.equal(motion.source, 'MuxAI (built in)');
  assert.deepEqual(motion.fichiers, ['SKILL.md', 'api.md', 'craft.md', 'example.mjs', 'motion.mjs']);
  const md = fs.readFileSync(path.join(racine, 'skills', 'media-workshop', 'SKILL.md'), 'utf8');
  assert.match(md, /without a screen/i);
  assert.match(md, /ask the user before installing/i);
  assert.equal((await req('DELETE', '/api/skills/' + k.id)).code, 200);
  await arreter(); await demarrer();
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: MOT }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0] || cookie;
  const apres = (await req('GET', '/api/skills')).corps;
  assert.ok(!(Array.isArray(apres) ? apres : apres.skills).some(x => x.nom === 'media-workshop'), 'not put back');
});

test('a 12 MB video is accepted, plays in MuxAI in byte ranges; other files keep their 10 MB limit', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const video = Buffer.alloc(12 * 1024 * 1024, 7); video.write('....ftypisom', 0);
  const r = await req('POST', `/api/conversations/${conv.id}/fichiers`, { name: 'montage.mp4', data: video.toString('base64') });
  assert.equal(r.code, 200, JSON.stringify(r.corps).slice(0, 200));
  assert.equal(r.corps.fichier.type, 'video/mp4');
  const url = `/api/conversations/${conv.id}/fichiers/${r.corps.fichier.id}?voir=1`;
  const tout = await req('GET', url);
  assert.equal(tout.code, 200);
  assert.equal(tout.entetes.get('content-type'), 'video/mp4');
  assert.equal(tout.entetes.get('accept-ranges'), 'bytes');
  assert.match(tout.entetes.get('content-security-policy'), /sandbox/);
  assert.equal(tout.corps.length, video.length);
  const morceau = await req('GET', url, null, { Range: 'bytes=4-11' });
  assert.equal(morceau.code, 206);
  assert.equal(morceau.entetes.get('content-range'), `bytes 4-11/${video.length}`);
  assert.equal(morceau.corps.toString(), 'ftypisom');
  const fin = await req('GET', url, null, { Range: 'bytes=-5' });
  assert.equal(fin.code, 206); assert.equal(fin.corps.length, 5);
  assert.equal((await req('GET', url, null, { Range: `bytes=${video.length}-` })).code, 416);
  // Without ?voir=1, a download as before.
  assert.equal((await req('GET', `/api/conversations/${conv.id}/fichiers/${r.corps.fichier.id}`)).entetes.get('content-type'), 'application/octet-stream');
  const gros = Buffer.alloc(11 * 1024 * 1024, 1);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/fichiers`, { name: 'notes.txt', data: gros.toString('base64') })).code, 413);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/fichiers`, { name: 'trop.mp4', data: Buffer.alloc(50 * 1024 * 1024 + 1024).toString('base64') })).code, 413);
});

test('the page lets MuxAI play its own media, and the agent knows the 50 MB limit (version 11)', async () => {
  const page = await fetch(base + '/');
  assert.match(page.headers.get('content-security-policy'), /media-src 'self'/);
  const agent = fs.readFileSync(path.join(racine, 'agent', 'muxai-agent.js'), 'utf8');
  assert.match(agent, /version: '(1[1-9]|[2-9]\d)'/);
  assert.match(agent, /MEDIA = 50 \* 1024 \* 1024/);
});
