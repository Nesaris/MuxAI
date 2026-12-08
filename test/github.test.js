'use strict';
// GitHub sign-in (OAuth) and the approvals the publishing machine asks, against a fake GitHub.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const JETON_HUB = 'jeton-du-hub-pour-les-essais-0123456789';
const JETON_GH = 'gho_jeton-de-github-pour-les-essais';
const MOT = 'mot-de-passe-solide-1';

let proc, base, cookie, hubRefus = false;
const gh = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    const json = (o, c = 200) => { rs.writeHead(c, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(o)); };
    if (rq.url === '/login/oauth/access_token') {
      const p = JSON.parse(b || '{}'); gh.dernier = p;
      if (hubRefus || p.client_secret !== 'secret-oauth' || p.code !== 'code-valide') return json({ error: 'bad_verification_code' });
      return json({ access_token: JETON_GH });
    }
    if (rq.url === '/user') return rq.headers.authorization === 'Bearer ' + JETON_GH ? json({ login: 'octo-example', id: 4242 }) : json({ message: 'Bad credentials' }, 401);
    if (rq.url.startsWith('/user/orgs')) return json([]);
    json({}, 404);
  });
});

const req = (methode, chemin, corps, ck = cookie, extra = {}) => fetch(base + chemin, { method: methode, redirect: 'manual', headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(ck ? { cookie: ck } : {}), ...extra }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, entetes: r.headers, texte: await r.clone().text(), corps: r.headers.get('content-type')?.includes('json') ? await r.json() : null, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }));
const hub = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { Authorization: 'Bearer ' + JETON_HUB, ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: await r.json().catch(() => null) }));
const etatDe = url => new URL(url).searchParams.get('state');
const retour = (etat, code = 'code-valide') => req('GET', `/github/callback?code=${code}&state=${encodeURIComponent(etat)}`, null, '', { 'Sec-Fetch-Site': 'cross-site' });

before(async () => {
  await new Promise(r => gh.listen(0, '127.0.0.1', r));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-gh-'));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  const adresse = `http://127.0.0.1:${gh.address().port}`;
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: data, MUXAI_PUBLIC_URL: 'https://muxai.example.org', MUXAI_HUB_TOKEN: JETON_HUB,
    MUXAI_GITHUB_API: adresse, MUXAI_GITHUB_WEB: adresse, MUXAI_GITHUB_CLIENT_ID: 'client-essai', MUXAI_GITHUB_CLIENT_SECRET: 'secret-oauth', MUXAI_VALIDATION_SECONDS: '2' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await req('POST', '/api/auth/register', { name: 'admin', password: MOT }, '');
  cookie = r.cookie; assert.match(cookie, /muxai_sid=/);
});
after(() => { proc?.kill('SIGKILL'); gh.close(); });

test('GitHub : le bouton demande un état à usage unique, jamais le secret ni le jeton', async () => {
  assert.equal((await req('POST', '/api/github/oauth', null, '')).code, 401, 'sans session');
  const o = await req('POST', '/api/github/oauth');
  assert.equal(o.code, 200);
  const u = new URL(o.corps.url);
  assert.equal(u.searchParams.get('client_id'), 'client-essai');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://muxai.example.org/github/callback');
  assert.ok(u.searchParams.get('state').length >= 30);
  assert.doesNotMatch(o.corps.url, /secret-oauth/);
  const v = (await req('GET', '/api/github')).corps;
  assert.equal(v.oauth, true); assert.equal(v.connected, false); assert.equal(v.callback, 'https://muxai.example.org/github/callback');
});

test('GitHub : un état inconnu, déjà utilisé ou un échange refusé ne connecte rien', async () => {
  assert.equal((await retour('inconnu')).entetes.get('location'), '/?github=refuse');
  assert.equal((await retour('')).entetes.get('location'), '/?github=refuse');
  const etat = etatDe((await req('POST', '/api/github/oauth')).corps.url);
  assert.equal((await retour(etat, 'mauvais-code')).entetes.get('location'), '/?github=refuse', 'GitHub refuse le code');
  assert.equal((await retour(etat)).entetes.get('location'), '/?github=refuse', 'l’état est à usage unique, même après un échec');
  assert.equal((await req('GET', '/api/github')).corps.connected, false);
  // A code that is not a code is never sent to GitHub.
  const e2 = etatDe((await req('POST', '/api/github/oauth')).corps.url);
  gh.dernier = null;
  assert.equal((await retour(e2, '../x?y')).entetes.get('location'), '/?github=refuse');
  assert.equal(gh.dernier, null);
});

test('GitHub : un compte non administrateur ne peut pas lancer la connexion', async () => {
  assert.equal((await req('POST', '/api/users', { name: 'membre', password: MOT, role: 'user' })).code, 200);
  const ck = (await req('POST', '/api/auth/login', { name: 'membre', password: MOT }, '')).cookie;
  assert.match(ck, /muxai_sid=/);
  assert.equal((await req('POST', '/api/github/oauth', null, ck)).code, 403);
  assert.equal((await req('GET', '/api/github', null, ck)).code, 403);
});

test('GitHub : connecté, on voit le compte, le jeton ne sort que vers le Hub, déconnecter le retire', async () => {
  assert.equal((await hub('POST', '/api/hub/github/jeton')).code, 409, 'rien à remettre avant la connexion');
  const etat = etatDe((await req('POST', '/api/github/oauth')).corps.url);
  const ok = await retour(etat);
  assert.equal(ok.code, 302); assert.equal(ok.entetes.get('location'), '/?github=ok');
  assert.equal(gh.dernier.redirect_uri, 'https://muxai.example.org/github/callback');
  const v = await req('GET', '/api/github');
  assert.equal(v.corps.connected, true); assert.equal(v.corps.login, 'octo-example');
  for (const chemin of ['/api/github', '/api/boot', '/api/github/owners', '/api/github/allowed']) {
    const r = await req('GET', chemin);
    assert.doesNotMatch(r.texte, new RegExp(JETON_GH), 'le jeton n’est jamais envoyé au navigateur : ' + chemin);
  }
  assert.equal((await req('POST', '/api/hub/github/jeton')).code, 401, 'ni une session, ni personne d’autre');
  assert.equal((await req('POST', '/api/hub/github/jeton', null, '')).code, 401);
  const j = await hub('POST', '/api/hub/github/jeton');
  assert.equal(j.code, 200); assert.equal(j.corps.token, JETON_GH); assert.equal(j.corps.login, 'octo-example');
  const d = await req('POST', '/api/github', { token: '' });
  assert.equal(d.corps.connected, false);
  assert.equal((await hub('POST', '/api/hub/github/jeton')).code, 409, 'déconnecté : plus de jeton à remettre');
});

test('validations : une demande ordinaire se décide une fois, une autre session ne la voit pas, elle expire', async () => {
  assert.equal((await hub('POST', '/api/hub/validations', { compte: 'inconnu', titre: 'x' })).code, 404);
  const a = await hub('POST', '/api/hub/validations', { compte: 'admin', titre: 'Publish Relay v1.0.0', details: 'Repository: Nesaris/Relay\nVersion: v1.0.0\n3 commits' });
  assert.equal(a.code, 200);
  const liste = (await req('GET', '/api/validations')).corps;
  const vue = liste.find(x => x.id === a.corps.id);
  assert.ok(vue && vue.statut === 'attente' && !vue.sensible && /Nesaris\/Relay/.test(vue.details));
  assert.equal((await req('GET', '/api/boot')).corps.validations, 1, 'le badge compte les demandes en attente');
  const ck = (await req('POST', '/api/auth/login', { name: 'membre', password: MOT }, '')).cookie;
  assert.equal((await req('POST', '/api/validations/' + a.corps.id, { decision: 'ok' }, ck)).code, 404, 'seul le propriétaire décide');
  assert.deepEqual((await req('GET', '/api/validations', null, ck)).corps, []);
  const b = await hub('POST', '/api/hub/validations', { compte: 'admin', titre: 'Publish Vigie v1.0.0' });
  const refus = await req('POST', '/api/validations/' + b.corps.id, { decision: 'non' });
  assert.equal(refus.corps.statut, 'refusee');
  assert.equal((await hub('GET', '/api/hub/validations/' + b.corps.id)).corps.statut, 'refusee');
  // Left alone for longer than the validity (2 s in this run): expired, and then nobody can approve it.
  await new Promise(r => setTimeout(r, 2300));
  assert.equal((await hub('GET', '/api/hub/validations/' + a.corps.id)).corps.statut, 'expiree');
  assert.equal((await req('POST', '/api/validations/' + a.corps.id, { decision: 'ok' })).code, 409);
  assert.equal((await req('GET', '/api/boot')).corps.validations, 0);
});

test('validations : une demande sensible sans Telegram relié est refusée d’emblée (le code n’aurait nulle part où aller)', async () => {
  const s = await hub('POST', '/api/hub/validations', { compte: 'admin', titre: 'Delete 12 files', sensible: true, raisons: ['12 files deleted'] });
  assert.equal(s.code, 409);
  assert.equal((await req('GET', '/api/validations')).corps.some(v => v.titre === 'Delete 12 files'), false);
});

test('connecteurs : chacun dit sur quelle machine il tourne (appareil relié ou ce serveur), aussi pour un compte non administrateur', async () => {
  const d = (await req('POST', '/api/devices', { name: 'VM-essai' })).corps;
  const a = (await req('POST', '/api/providers', { type: 'claude-code', brand: 'claude-code', name: 'Claude Code', deviceId: d.id })).corps;
  const b = (await req('POST', '/api/providers', { type: 'codex', brand: 'codex', name: 'Codex', deviceId: '' })).corps;
  await req('PATCH', '/api/providers/' + b.id, { adminOnly: false });
  const l = (await req('GET', '/api/boot')).corps.providers;
  assert.deepEqual([l.find(p => p.id === a.id).machine, l.find(p => p.id === b.id).machine], ['VM-essai', '']);
  assert.equal(l.find(p => p.id === a.id).machineOn, false, 'appareil jamais vu : hors ligne');
  const ck = (await req('POST', '/api/auth/login', { name: 'membre', password: MOT }, '')).cookie;
  const vu = (await req('GET', '/api/boot', null, ck)).corps.providers.find(p => p.id === b.id);
  assert.ok(vu && vu.machine === '' && !('deviceId' in vu) && !('env' in vu), 'le nom de la machine, rien de plus');
});
