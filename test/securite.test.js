'use strict';
// Essais d'attaque : chaque essai joue un attaquant contre un serveur local, avec des comptes factices.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const lances = [];
after(() => { for (const p of lances) p.kill('SIGKILL'); });
const MDP = 'mot-de-passe-solide-1', MDP2 = 'autre-mot-de-passe-2', MDP3 = ['nouveau', 'mot', 'de', 'passe', '3'].join('-');

async function lancer(env = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-sec-'));
  const port = await new Promise(r => { const x = require("node:net").createServer().listen(0, "127.0.0.1", () => { const n = x.address().port; x.close(() => r(n)); }); });
  const p = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), MUXAI_DATA: data, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  lances.push(p);
  return new Promise((resolve, reject) => {
    let sortie = '';
    p.stdout.on('data', d => { sortie += d; if (sortie.includes('écoute')) setTimeout(() => resolve({ port, data, journal: () => sortie }), 150); });
    p.on('exit', c => reject(new Error('arrêt du serveur, code ' + c)));
  });
}
// Requête brute : on maîtrise chaque en-tête, y compris Host, ce que fetch interdit.
function req(s, method, chemin, { corps, cookie, entetes = {}, brut } = {}) {
  return new Promise((resolve, reject) => {
    const data = brut != null ? brut : corps === undefined ? null : JSON.stringify(corps);
    const r = http.request({ host: '127.0.0.1', port: s.port, method, path: chemin, headers: { Host: '127.0.0.1:' + s.port, ...(data != null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(cookie ? { Cookie: cookie } : {}), ...entetes } }, res => {
      let t = ''; res.on('data', d => { t += d; if (t.length > 2e6) res.destroy(); }); res.on('close', () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ code: res.statusCode, texte: t, json: j, entetes: res.headers, cookie: (res.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ') }); });
    });
    r.on('error', e => (data && data.length > 1e6 ? resolve({ code: 0, texte: String(e) }) : reject(e)));
    if (data != null) r.write(data); r.end();
  });
}
async function admin(s, env) {
  const r = await req(s, 'POST', '/api/auth/register', { corps: { name: 'admin', password: MDP } });
  assert.equal(r.code, 200, r.texte);
  return r.cookie;
}
async function membre(s, cookieAdmin, nom = 'membre') {
  const c = await req(s, 'POST', '/api/users', { cookie: cookieAdmin, corps: { name: nom, password: MDP2, role: 'user' } });
  assert.equal(c.code, 200, c.texte);
  const r = await req(s, 'POST', '/api/auth/login', { corps: { name: nom, password: MDP2 } });
  assert.equal(r.code, 200, r.texte);
  return r.cookie;
}

test('rebinding DNS : un hôte étranger ne peut pas créer le premier compte d’un serveur local', async () => {
  const s = await lancer();
  const r = await req(s, 'POST', '/api/auth/register', { corps: { name: 'pirate', password: MDP }, entetes: { Host: 'pirate.exemple:' + s.port } });
  assert.notEqual(r.code, 200, 'compte administrateur créé depuis un hôte étranger');
  assert.equal((await req(s, 'GET', '/api/boot', { entetes: { Host: 'pirate.exemple' } })).code, 421);
  assert.equal((await req(s, 'GET', '/api/boot', { entetes: { Host: 'localhost:' + s.port } })).code, 200);
});

test('aucune route protégée ne répond sans session', async () => {
  const s = await lancer(); await admin(s);
  const id = '0123456789abcdef';
  const routes = [['GET', '/api/users'], ['POST', '/api/users'], ['DELETE', '/api/users/' + id], ['PATCH', '/api/settings'], ['POST', '/api/providers'], ['PATCH', '/api/providers/' + id], ['DELETE', '/api/providers/' + id],
    ['GET', '/api/providers/' + id + '/models'], ['POST', '/api/devices'], ['GET', '/api/devices'], ['POST', '/api/devices/' + id + '/link'], ['DELETE', '/api/devices/' + id], ['POST', '/api/mcps'], ['POST', '/api/mcps/setup'], ['GET', '/api/mcps/setup'],
    ['GET', '/api/logo?k=ollama'], ['POST', '/api/detect'], ['POST', '/api/login/start'], ['GET', '/api/login/state'], ['POST', '/api/login/input'], ['POST', '/api/providers/' + id + '/check'], ['POST', '/api/providers/' + id + '/remote'], ['POST', '/api/providers/' + id + '/update'],
    ['GET', '/api/providers/' + id + '/commands'], ['GET', '/api/github'], ['POST', '/api/github'], ['PATCH', '/api/github'], ['GET', '/api/github/owners'], ['GET', '/api/github/repos'], ['GET', '/api/github/allowed'],
    ['POST', '/api/projects'], ['PATCH', '/api/projects/' + id], ['GET', '/api/conversations'], ['POST', '/api/conversations'], ['GET', '/api/conversations/' + id], ['POST', '/api/conversations/' + id + '/messages'], ['GET', '/api/conversations/' + id + '/stream'],
    ['POST', '/api/agents'], ['POST', '/api/auth/password'], ['POST', '/api/device/poll'], ['POST', '/api/device/out'], ['POST', '/api/device/done']];
  for (const [m, c] of routes) { const r = await req(s, m, c, m === 'GET' ? {} : { corps: {} }); assert.equal(r.code, 401, `${m} ${c} → ${r.code}`); }
  for (const cookie of ['muxai_sid=faux', 'muxai_sid=' + 'A'.repeat(43), '__Host-muxai_sid=faux']) assert.equal((await req(s, 'GET', '/api/users', { cookie })).code, 401);
});

test('un membre n’atteint ni l’administration ni les données d’un autre compte', async () => {
  const s = await lancer(); const a = await admin(s), m = await membre(s, a), m2 = await membre(s, a, 'membre2');
  for (const [meth, c, corps] of [['GET', '/api/users'], ['POST', '/api/users', { name: 'x2', password: MDP, role: 'admin' }], ['PATCH', '/api/settings', { openSignup: true }], ['POST', '/api/providers', { type: 'claude-code', name: 'x', command: '/bin/sh' }],
    ['POST', '/api/devices', { name: 'x' }], ['POST', '/api/mcps', { name: 'x', command: 'sh' }], ['POST', '/api/login/start', { type: 'claude-code' }], ['POST', '/api/github', { token: 'x' }], ['POST', '/api/detect', { brand: 'claude-code', command: 'id' }]])
    assert.equal((await req(s, meth, c, { cookie: m, corps })).code, 403, `${meth} ${c}`);
  // Connecteur réservé aux administrateurs : invisible et inutilisable pour un membre.
  const prov = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'claude-code', name: 'Claude', command: 'true' } })).json;
  assert.equal(prov.adminOnly, true);
  assert.equal((await req(s, 'GET', '/api/boot', { cookie: m })).json.providers.length, 0);
  const conv = (await req(s, 'POST', '/api/conversations', { cookie: m, corps: {} })).json;
  assert.equal((await req(s, 'POST', `/api/conversations/${conv.id}/messages`, { cookie: m, corps: { content: 'salut', providerId: prov.id } })).code, 400);
  assert.equal((await req(s, 'GET', `/api/providers/${prov.id}/models`, { cookie: m })).code, 404);
  assert.equal((await req(s, 'GET', `/api/providers/${prov.id}/commands`, { cookie: m })).code, 404);
  // Le dossier de travail et le dépôt d'un projet restent hors de portée d'un membre.
  const proj = (await req(s, 'POST', '/api/projects', { cookie: m, corps: { name: 'p', cwd: '/etc', repo: 'a/b', userId: 'x', id: 'y' } })).json;
  assert.equal(proj.cwd, ''); assert.equal(proj.repo, undefined);
  assert.equal((await req(s, 'PATCH', '/api/projects/' + proj.id, { cookie: m, corps: { cwd: '/etc' } })).json.cwd, '');
  // Cloisonnement entre comptes.
  for (const [meth, c] of [['GET', '/api/conversations/' + conv.id], ['PATCH', '/api/conversations/' + conv.id], ['DELETE', '/api/conversations/' + conv.id], ['GET', `/api/conversations/${conv.id}/stream`], ['POST', `/api/conversations/${conv.id}/stop`], ['PATCH', '/api/projects/' + proj.id], ['DELETE', '/api/projects/' + proj.id]])
    for (const qui of [m2, a]) assert.equal((await req(s, meth, c, { cookie: qui, corps: meth === 'GET' ? undefined : { title: 'x', name: 'x' } })).code, 404, `${meth} ${c}`);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: m2, corps: { projectId: proj.id } })).json.projectId, null);
});

test('affectation de masse et pollution de prototype sans effet', async () => {
  const s = await lancer(); const a = await admin(s);
  await req(s, 'PATCH', '/api/settings', { cookie: a, corps: { openSignup: true } });
  const r = await req(s, 'POST', '/api/auth/register', { brut: JSON.stringify({ name: 'intrus', password: MDP, role: 'admin', id: 'x' }).replace('{', '{"__proto__":{"role":"admin"},"constructor":{"prototype":{"role":"admin"}},') });
  assert.equal(r.code, 200, r.texte); assert.equal(r.json.me.role, 'user');
  assert.equal((await req(s, 'GET', '/api/users', { cookie: r.cookie })).code, 403);
  assert.equal(({}).role, undefined);
});

test('requêtes inter-sites refusées', async () => {
  const s = await lancer(); const a = await admin(s);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: a, corps: {}, entetes: { Origin: 'https://pirate.exemple' } })).code, 403);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: a, corps: {}, entetes: { Origin: 'null' } })).code, 403);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: a, corps: {}, entetes: { 'Sec-Fetch-Site': 'cross-site' } })).code, 403);
  assert.equal((await req(s, 'GET', '/api/users', { cookie: a, entetes: { 'Sec-Fetch-Site': 'same-site' } })).code, 403);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: a, brut: 'x=1', entetes: { 'Content-Type': 'text/plain' } })).code, 415);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: a, corps: {}, entetes: { Origin: 'http://127.0.0.1:' + s.port, 'Sec-Fetch-Site': 'same-origin' } })).code, 200);
});

test('force brute : le verrou tient malgré un X-Forwarded-For falsifié, par adresse et par compte', async () => {
  const s = await lancer({ MUXAI_TRUST_PROXY: '1' }); await admin(s);
  let codes = [];
  for (let i = 0; i < 14; i++) codes.push((await req(s, 'POST', '/api/auth/login', { corps: { name: 'admin', password: 'faux-mot-de-passe-' + i }, entetes: { 'X-Forwarded-For': `10.9.${i}.1` } })).code);
  assert.ok(codes.includes(429), 'jamais ralenti : ' + codes.join(','));
  // Le bon mot de passe ne passe plus pendant le verrou, quelle que soit l'adresse annoncée.
  assert.equal((await req(s, 'POST', '/api/auth/login', { corps: { name: 'admin', password: MDP }, entetes: { 'X-Forwarded-For': '10.200.0.1' } })).code, 429);
});

test('jeton d’installation : force brute ralentie', async () => {
  const s = await lancer({ HOST: '0.0.0.0', MUXAI_SETUP_TOKEN: 'jeton-secret-d-essai' });
  const codes = [];
  for (let i = 0; i < 14; i++) codes.push((await req(s, 'POST', '/api/auth/register', { corps: { name: 'pirate', password: MDP, setupToken: 'essai' + i } })).code);
  assert.ok(codes.includes(429), codes.join(','));
});

test('sessions : fermées à la déconnexion et au changement de mot de passe, cookie durci', async () => {
  const s = await lancer(); const a = await admin(s);
  const brut = await req(s, 'POST', '/api/auth/login', { corps: { name: 'admin', password: MDP } });
  const pose = brut.entetes['set-cookie'][0];
  assert.match(pose, /HttpOnly/); assert.match(pose, /SameSite=Strict/); assert.match(pose, /Path=\//);
  const autre = brut.cookie;
  assert.equal((await req(s, 'POST', '/api/auth/password', { cookie: a, corps: { current: MDP, next: MDP3 } })).code, 200);
  assert.equal((await req(s, 'GET', '/api/users', { cookie: autre })).code, 401, 'autre session encore valide après changement de mot de passe');
  assert.equal((await req(s, 'POST', '/api/auth/logout', { cookie: a, corps: {} })).code, 200);
  assert.equal((await req(s, 'GET', '/api/users', { cookie: a })).code, 401);
  // Mot de passe trop court refusé.
  const b = await req(s, 'POST', '/api/auth/login', { corps: { name: 'admin', password: MDP3 } });
  assert.equal((await req(s, 'POST', '/api/users', { cookie: b.cookie, corps: { name: 'court', password: 'court123' } })).code, 400);
});

test('mots de passe : jamais en clair ni en hachage rapide dans la base', async () => {
  const s = await lancer(); await admin(s);
  await new Promise(r => setTimeout(r, 400));
  const base = fs.readFileSync(path.join(s.data, 'db.json'), 'utf8');
  assert.ok(!base.includes(MDP));
  assert.match(JSON.parse(base).users[0].pw, /^(argon2id|scrypt)\$/);
  assert.equal(fs.statSync(path.join(s.data, 'db.json')).mode & 0o077, 0, 'base lisible par d’autres comptes de la machine');
});

test('traversée de chemin et entrées hostiles', async () => {
  const s = await lancer(); const a = await admin(s);
  for (const k of ['../db.json', '..%2Fdb.json', 'ollama/../../db.json', '__proto__', 'constructor', 'ollama.type']) assert.equal((await req(s, 'GET', '/api/logo?k=' + k, { cookie: a })).code, 404, k);
  for (const c of ['/i/../db.json', '/i/%2e%2e%2fdb.json', '/m/../../etc/passwd', '/api/conversations/..%2f..%2fdb', '/data/db.json', '/server.js', '/.env', '/public/index.html', '//etc/passwd']) assert.equal((await req(s, 'GET', c, { cookie: a })).code, 404, c);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: a, brut: '[1,2,3]' })).code, 200);
  assert.equal((await req(s, 'POST', '/api/conversations', { cookie: a, brut: '{"a":' })).code, 400);
  const gros = await req(s, 'POST', '/api/conversations', { cookie: a, brut: '{"x":"' + 'a'.repeat(5 * 1024 * 1024) + '"}' });
  assert.ok(gros.code === 413 || gros.code === 0, 'corps de 5 Mo accepté : ' + gros.code);
  assert.equal((await req(s, 'POST', '/api/github/clone', { cookie: a, corps: { repo: 'example-org/demo' } })).code, 404, 'plus de copie de dépôt sur le serveur');
});

test('scripts d’installation : rien d’injectable par un libellé ou par l’en-tête Host', async () => {
  const s = await lancer(); const a = await admin(s);
  const r = await req(s, 'POST', '/api/mcps/setup', { cookie: a, corps: { name: 'outil', transport: 'stdio', command: 'npx', args: 'x', label: 'Outil\ntouch /tmp/PIRATE\n$(id)`id`' } });
  assert.equal(r.code, 200, r.texte);
  assert.match(r.json.code, /^outil-[a-f0-9]{16}$/, 'code d’installation trop court');
  const sh = (await req(s, 'GET', '/m/' + r.json.code)).texte;
  assert.ok(!/^touch \/tmp\/PIRATE/m.test(sh), 'ligne injectée dans le script');
  for (const l of sh.split('\n')) if (l.includes('PIRATE')) assert.ok(/^#|^S=/.test(l), l);
  const hote = await req(s, 'GET', '/m/' + r.json.code, { entetes: { Host: "x';touch${IFS}/tmp/PIRATE;'" } });
  assert.notEqual(hote.code, 200);
  const d = (await req(s, 'POST', '/api/devices', { cookie: a, corps: { name: 'pc' } })).json;
  assert.equal((await req(s, 'GET', '/i/' + d.code, { entetes: { Host: 'a b;id' } })).code === 200, false);
  // Le code de liaison ne sert plus une fois l'appareil relié.
  assert.equal((await req(s, 'GET', '/i/' + d.code)).code, 200);
  assert.equal((await req(s, 'POST', '/api/device/poll', { corps: { info: {} }, entetes: { Authorization: 'Bearer ' + d.token }, })).code >= 200, true);
  assert.equal((await req(s, 'GET', '/i/' + d.code)).code, 404, 'code de liaison encore valable après la première connexion');
  assert.equal((await req(s, 'POST', '/api/device/poll', { corps: {}, entetes: { Authorization: 'Bearer ' + d.token.slice(0, -1) + (d.token.endsWith('x') ? 'y' : 'x') } })).code, 401);
});

test('en-têtes de sécurité et page servie', async () => {
  const s = await lancer();
  const r = await req(s, 'GET', '/');
  const csp = r.entetes['content-security-policy'];
  assert.match(csp, /default-src 'none'/); assert.match(csp, /frame-ancestors 'none'/); assert.ok(!/script-src[^;]*unsafe-inline/.test(csp)); assert.ok(!/unsafe-eval/.test(csp));
  assert.equal(r.entetes['x-content-type-options'], 'nosniff'); assert.equal(r.entetes['x-frame-options'], 'DENY');
  assert.equal(r.entetes['referrer-policy'], 'no-referrer'); assert.ok(r.entetes['permissions-policy']); assert.equal(r.entetes['cross-origin-opener-policy'], 'same-origin');
  assert.equal(r.entetes['x-powered-by'], undefined);
  assert.equal((await req(s, 'GET', '/api/boot')).entetes['cache-control'], 'no-store');
  const https = await req(s, 'POST', '/api/auth/register', { corps: { name: 'admin', password: MDP }, entetes: { 'X-Forwarded-Proto': 'https' } });
  assert.ok(!/Secure/.test(https.entetes['set-cookie'][0]), 'X-Forwarded-Proto cru sans proxy de confiance');
});

test('deuxième passe : variantes d’hôte, cookie imposé par un sous-domaine, données scellées', async () => {
  const s = await lancer();
  for (const h of ['127.0.0.1.pirate.exemple', 'localhost.', 'localhost.pirate.exemple', 'pirate.exemple@127.0.0.1', '127.0.0.1:1:2', '0x7f.1', '2130706433'])
    assert.notEqual((await req(s, 'GET', '/api/boot', { entetes: { Host: h } })).code, 200, h);
  for (const h of ['LOCALHOST:' + s.port, '[::1]:' + s.port, '127.0.0.1']) assert.equal((await req(s, 'GET', '/api/boot', { entetes: { Host: h } })).code, 200, h);

  // Derrière un relais HTTPS de confiance : le cookie porte le préfixe __Host-, et un cookie sans préfixe est ignoré.
  const p = await lancer({ MUXAI_TRUST_PROXY: '127.0.0.0/8' });
  const https = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '203.0.113.9' };
  const r = await req(p, 'POST', '/api/auth/register', { corps: { name: 'admin', password: MDP }, entetes: https });
  assert.match(r.entetes['set-cookie'][0], /^__Host-muxai_sid=.*; Secure$/);
  assert.equal(r.entetes['strict-transport-security'], 'max-age=31536000');
  const jeton = r.cookie.split('=')[1].split(';')[0];
  assert.equal((await req(p, 'GET', '/api/users', { cookie: '__Host-muxai_sid=' + jeton, entetes: https })).code, 200);
  assert.equal((await req(p, 'GET', '/api/users', { cookie: 'muxai_sid=' + jeton, entetes: https })).code, 401, 'cookie sans préfixe accepté en HTTPS');
  // L'adresse retenue est celle que le relais a vue, pas celle que le client prétend avoir.
  for (let i = 0; i < 11; i++) await req(p, 'POST', '/api/auth/login', { corps: { name: 'inconnu' + i, password: 'x' }, entetes: { 'X-Forwarded-For': `198.51.100.${i}, 203.0.113.50` } });
  assert.equal((await req(p, 'POST', '/api/auth/login', { corps: { name: 'admin', password: MDP }, entetes: { 'X-Forwarded-For': '192.0.2.1, 203.0.113.50' } })).code, 429);
  assert.equal((await req(p, 'POST', '/api/auth/login', { corps: { name: 'admin', password: MDP }, entetes: { 'X-Forwarded-For': '203.0.113.50, 203.0.113.77' } })).code, 200);
  assert.match(p.journal(), /"secu":"connexion.refusee"/);
  assert.ok(!p.journal().includes(MDP), 'mot de passe dans le journal');

  // Avec une clé maîtresse, rien de lisible sur le disque ; sans elle ou avec une autre, le serveur refuse de démarrer.
  const c = await lancer({ MUXAI_KEY: 'cle-maitresse-d-essai' }); const a = await admin(c);
  const conv = (await req(c, 'POST', '/api/conversations', { cookie: a, corps: {} })).json;
  await req(c, 'PATCH', '/api/conversations/' + conv.id, { cookie: a, corps: { title: 'TITRE-SECRET' } });
  await new Promise(r2 => setTimeout(r2, 400));
  const base = fs.readFileSync(path.join(c.data, 'db.json'), 'utf8');
  assert.ok(base.startsWith('MUXAI1.')); assert.ok(!base.includes('TITRE-SECRET') && !base.includes('admin'));
  assert.ok(fs.readFileSync(path.join(c.data, 'conversations', conv.id + '.json'), 'utf8').startsWith('MUXAI1.'));
  for (const env of [{}, { MUXAI_KEY: 'mauvaise-cle' }]) {
    const code = await new Promise(res => { const x = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: '0', MUXAI_KEY: '', ...env, MUXAI_DATA: c.data }, stdio: 'ignore' }); x.on('exit', res); setTimeout(() => x.kill('SIGKILL'), 4000); });
    assert.equal(code, 1, 'démarrage accepté sans la bonne clé');
  }
});

test('deuxième passe : rafale de connexions bornée, premier compte unique', async () => {
  const s = await lancer({ HOST: '0.0.0.0', MUXAI_SETUP_TOKEN: 'jeton-d-essai' });
  const tous = await Promise.all(Array.from({ length: 6 }, (_, i) => req(s, 'POST', '/api/auth/register', { corps: { name: 'admin' + i, password: MDP, setupToken: 'jeton-d-essai' } })));
  assert.equal(tous.filter(r => r.code === 200).length, 1, 'plusieurs premiers comptes : ' + tous.map(r => r.code).join(','));
  const ok = tous.find(r => r.code === 200);
  assert.equal((await req(s, 'GET', '/api/users', { cookie: ok.cookie })).json.filter(u => u.role === 'admin').length, 1);
  const rafale = await Promise.all(Array.from({ length: 60 }, (_, i) => req(s, 'POST', '/api/auth/login', { corps: { name: 'inconnu' + i, password: 'x' + i } })));
  assert.ok(rafale.every(r => r.code === 401 || r.code === 429), rafale.map(r => r.code).join(','));
  assert.ok(rafale.some(r => r.code === 429), 'aucune requête refusée dans une rafale de 60');
  assert.equal((await req(s, 'GET', '/healthz')).code, 200);
});

test('comptes gérés par le Hub : son jeton seul, premier compte administrateur et protégé, un administrateur toujours', async () => {
  const JETON = 'jeton-du-hub-pour-les-essais-0123456789';
  const s = await lancer({ HOST: '0.0.0.0', MUXAI_SETUP_TOKEN: 'jeton-d-essai', MUXAI_HUB_TOKEN: JETON });
  const hub = (method, chemin, corps, jeton = JETON) => req(s, method, chemin, { corps, entetes: { Authorization: 'Bearer ' + jeton, 'X-Hub-Operateur': 'admin-du-hub' } });
  assert.equal((await req(s, 'GET', '/api/boot')).json.hub, true);
  // Sans jeton, ou avec un autre : rien.
  assert.equal((await req(s, 'GET', '/api/hub/comptes')).code, 401);
  assert.equal((await hub('GET', '/api/hub/comptes', undefined, 'mauvais-jeton-de-trente-caracteres')).code, 401);
  const notice = { instance: 'i_demo', version: '1.2.3', hub: 'https://hub.example.org' };
  assert.equal((await req(s, 'POST', '/api/hub/update', { corps: notice })).code, 401);
  assert.equal((await hub('POST', '/api/hub/update', notice)).code, 200);
  assert.equal((await req(s, 'GET', '/api/update')).code, 401);
  // Le premier compte créé par le Hub est administrateur, même demandé « user », et ferme l'installation.
  const premier = await hub('POST', '/api/hub/comptes', { username: 'chef', password: MDP, role: 'user' });
  assert.equal(premier.code, 200, premier.texte);
  assert.equal(premier.json.role, 'admin'); assert.equal(premier.json.protege, true); assert.ok(!('pw' in premier.json));
  assert.equal((await req(s, 'GET', '/api/boot')).json.setup, false);
  assert.equal((await req(s, 'POST', '/api/auth/register', { corps: { name: 'intrus', password: MDP, setupToken: 'jeton-d-essai' } })).code, 403);
  assert.equal((await req(s, 'POST', '/api/auth/login', { corps: { name: 'chef', password: MDP } })).code, 200);
  const ownerSession = (await req(s, 'POST', '/api/auth/login', { corps: { name: 'chef', password: MDP } })).cookie;
  assert.equal((await req(s, 'GET', '/api/update', { cookie: ownerSession })).json.update.version, notice.version);
  // A flaw is announced without an update, and only in the expected form.
  const flaw = { id: 'CVE-2026-12345', severity: 'high', score: 7.5, fixed: false }, bare = { instance: notice.instance, hub: notice.hub };
  assert.equal((await hub('POST', '/api/hub/update', { ...bare, advisories: [{ ...flaw, note: 'left out' }] })).code, 200);
  assert.deepEqual((await req(s, 'GET', '/api/update', { cookie: ownerSession })).json.update.advisories, [flaw]);
  for (const bad of [{}, { advisories: [] }, { advisories: [{ ...flaw, id: '<b>x</b>' }] }, { advisories: [{ ...flaw, severity: 'urgent' }] }, { advisories: Array(21).fill(flaw) }]) {
    assert.equal((await hub('POST', '/api/hub/update', { ...bare, ...bad })).code, 400);
  }
  // Un second compte, puis les garde-fous.
  const second = (await hub('POST', '/api/hub/comptes', { username: 'membre', password: MDP2, role: 'user' })).json;
  assert.equal(second.role, 'user'); assert.equal(second.protege, false);
  assert.equal((await hub('POST', '/api/hub/comptes', { username: 'MEMBRE', password: MDP2 })).code, 400, 'nom déjà pris');
  assert.equal((await hub('POST', '/api/hub/comptes', { username: 'court', password: 'abc' })).code, 400, 'mot de passe trop court');
  assert.equal((await hub('PATCH', '/api/hub/comptes/' + premier.json.id, { role: 'user' })).code, 409, 'dernier administrateur rétrogradé');
  assert.equal((await hub('DELETE', '/api/hub/comptes/' + premier.json.id)).code, 403, 'compte d’origine supprimé');
  assert.equal((await hub('PATCH', '/api/hub/comptes/' + second.id, { role: 'root' })).code, 400);
  // Mot de passe changé par le Hub : l'ancien ne marche plus, les sessions tombent.
  const sess = (await req(s, 'POST', '/api/auth/login', { corps: { name: 'membre', password: MDP2 } })).cookie;
  assert.equal((await req(s, 'GET', '/api/update', { cookie: sess })).code, 403);
  assert.equal((await hub('POST', '/api/hub/update', { clear: true })).code, 200);
  assert.equal((await req(s, 'GET', '/api/update', { cookie: ownerSession })).json.update, null);
  assert.equal((await hub('POST', '/api/hub/comptes/' + second.id + '/motdepasse', { password: MDP3 })).code, 200);
  assert.equal((await req(s, 'GET', '/api/conversations', { cookie: sess })).code, 401);
  assert.equal((await req(s, 'POST', '/api/auth/login', { corps: { name: 'membre', password: MDP3 } })).code, 200);
  assert.equal((await hub('PATCH', '/api/hub/comptes/' + second.id, { role: 'admin' })).json.role, 'admin');
  assert.equal((await hub('DELETE', '/api/hub/comptes/' + second.id)).code, 200);
  assert.deepEqual((await hub('GET', '/api/hub/comptes')).json.map(u => u.name), ['chef']);
  // Une machine reliée par le Hub : un code d'installation à usage unique, jamais le jeton de l'appareil.
  assert.equal((await req(s, 'POST', '/api/hub/appareils', { corps: { name: 'VM essai' } })).code, 401);
  const rel = await hub('POST', '/api/hub/appareils', { name: 'VM essai', connecteur: 'Claude Code (VM essai)' });
  assert.equal(rel.code, 200); assert.match(rel.json.code, /^[a-f0-9]{16}$/);
  assert.deepEqual(Object.keys(rel.json).sort(), ['appareil', 'code', 'connecteur']);
  assert.ok(!JSON.stringify(rel.json).includes('token'), 'pas de jeton dans la réponse');
  const script = await req(s, 'GET', '/i/' + rel.json.code);
  assert.equal(script.code, 200); assert.match(script.texte, /relie cet appareil/);
  const deux = await hub('POST', '/api/hub/appareils', { name: 'VM essai', connecteur: 'Claude Code (VM essai)' });
  assert.equal(deux.json.appareil.id, rel.json.appareil.id, 'même appareil, nouveau code');
  assert.equal(deux.json.connecteur.id, rel.json.connecteur.id, 'pas de connecteur en double');
  assert.equal((await req(s, 'GET', '/i/' + rel.json.code)).code, 404, 'l’ancien code ne sert plus');
  // Régler le connecteur sans relier à nouveau : permissions, connecteur de Telegram, et le jeton de l'appareil ne change pas.
  const regle = await hub('POST', '/api/hub/appareils', { name: 'VM essai', connecteur: 'Claude Code (VM essai)', permission: 'bypassPermissions', telegram: true, code: false });
  assert.equal(regle.code, 200); assert.equal(regle.json.code, null);
  assert.deepEqual([regle.json.connecteur.permission, regle.json.connecteur.telegram], ['bypassPermissions', true]);
  assert.equal((await req(s, 'GET', '/i/' + deux.json.code)).code, 200, 'le code en cours reste valable');
  assert.equal((await hub('POST', '/api/hub/appareils', { name: 'VM essai', connecteur: 'x', permission: 'root' })).json.connecteur.permission, 'default', 'liste fermée');
  assert.match(s.journal(), /"par":"hub:admin-du-hub"/);
  assert.ok(!s.journal().includes(JETON) && !s.journal().includes(MDP3), 'secret dans le journal');
  // Des conversations préparées par le Hub dans le projet d'un compte, sans doublon.
  const chef = (await req(s, 'POST', '/api/auth/login', { corps: { name: 'chef', password: MDP } })).cookie;
  const projet = (await req(s, 'POST', '/api/projects', { cookie: chef, corps: { name: 'services' } })).json;
  assert.equal((await req(s, 'POST', '/api/hub/conversations', { corps: { compte: 'chef', projet: 'services', titres: ['Hub'] } })).code, 401);
  const prep = await hub('POST', '/api/hub/conversations', { compte: 'chef', projet: 'Services', titres: ['Hub', 'MuxAI', 'Hub'] });
  assert.equal(prep.code, 200, prep.texte); assert.deepEqual(prep.json.crees.map(x => x.titre), ['Hub', 'MuxAI']);
  assert.deepEqual((await hub('POST', '/api/hub/conversations', { compte: 'chef', projet: 'services', titres: ['Hub', 'Relay'] })).json.crees.map(x => x.titre), ['Relay'], 'pas de doublon');
  const convs = (await req(s, 'GET', '/api/conversations', { cookie: chef })).json.filter(x => x.projectId === projet.id).map(x => x.title).sort();
  assert.deepEqual(convs, ['Hub', 'MuxAI', 'Relay']);
  assert.equal((await hub('POST', '/api/hub/conversations', { compte: 'chef', projet: 'inconnu', titres: ['x'] })).code, 404);
  // Sans MUXAI_HUB_TOKEN, ces routes n'existent pas.
  const sans = await lancer();
  assert.equal((await req(sans, 'GET', '/api/hub/comptes', { entetes: { Authorization: 'Bearer ' + JETON } })).code, 404);
  assert.equal((await req(sans, 'GET', '/api/boot')).json.hub, false);
});

test('outils MCP : une commande absente de ce serveur ne se rattache qu’à un connecteur sur un appareil relié', async () => {
  const s = await lancer(); const a = await admin(s);
  const absent = (await req(s, 'POST', '/api/mcps', { cookie: a, corps: { name: 'outil-absent', transport: 'stdio', command: 'commande-absente-de-ce-serveur', args: '' } })).json;
  const present = (await req(s, 'POST', '/api/mcps', { cookie: a, corps: { name: 'outil-node', transport: 'stdio', command: 'node', args: '' } })).json;
  const distant = (await req(s, 'POST', '/api/mcps', { cookie: a, corps: { name: 'outil-url', transport: 'http', url: 'https://exemple.invalid/mcp' } })).json;
  const p = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'claude-code', name: 'Claude ici' } })).json;
  const r = await req(s, 'PATCH', '/api/providers/' + p.id, { cookie: a, corps: { mcpIds: [absent.id] } });
  assert.equal(r.code, 400); assert.match(r.json.error, /on a linked device/);
  // The same error in the reader's language: chosen in MuxAI, else the browser's.
  const fr = await req(s, 'PATCH', '/api/providers/' + p.id, { cookie: a, corps: { mcpIds: [absent.id] }, entetes: { 'Accept-Language': 'fr-FR,fr;q=0.9' } });
  assert.match(fr.json.error, /« outil-absent » se lance avec « commande-absente-de-ce-serveur »/);
  const de = await req(s, 'PATCH', '/api/providers/' + p.id, { cookie: a, corps: { mcpIds: [absent.id] }, entetes: { 'Accept-Language': 'fr', 'X-MuxAI-Lang': 'de' } });
  assert.match(de.json.error, /verknüpften Gerät/);
  assert.equal((await req(s, 'PATCH', '/api/providers/' + p.id, { cookie: a, corps: { mcpIds: [present.id, distant.id] } })).code, 200);
});

test('IA du Hub : connecteur tenu par le Hub, adresse et jeton jamais montrés, ni modifiable ni supprimable ici, retiré sans le Hub', async () => {
  const JETON_IA = 'ias_muxai_' + 'a'.repeat(64);
  const vus = [];
  const passerelle = http.createServer((q, r) => {
    vus.push(q.url);
    if (q.url === `/ia/${JETON_IA}/api/tags`) { r.setHeader('Content-Type', 'application/json'); return r.end(JSON.stringify({ models: [{ name: 'qwen3.8:9b' }, { name: 'kimi/kimi-k2' }] })); }
    r.statusCode = 404; r.end('{}');
  });
  await new Promise(r => passerelle.listen(0, '127.0.0.1', r));
  after(() => passerelle.close());
  const url = `http://127.0.0.1:${passerelle.address().port}/ia/${JETON_IA}`;
  const s = await lancer({ MUXAI_HUB_IA_URL: url });
  const a = await admin(s);
  const m = await membre(s, a);
  const duHub = (await req(s, 'GET', '/api/boot', { cookie: a })).json.providers.find(p => p.hub);
  assert.ok(duHub, 'connecteur absent');
  assert.equal(duHub.name, 'IA du Hub'); assert.equal(duHub.hub, true);
  assert.ok(!JSON.stringify(duHub).includes(JETON_IA), 'jeton de la passerelle montré à l’administrateur');
  assert.ok((await req(s, 'GET', '/api/boot', { cookie: m })).json.providers.some(p => p.hub), 'invisible pour un membre');
  const modeles = await req(s, 'GET', '/api/providers/00000000000000a1/models', { cookie: m });
  assert.equal(modeles.code, 200, modeles.texte);
  assert.deepEqual(modeles.json.models.map(x => x.id), ['qwen3.8:9b', 'kimi/kimi-k2']);
  // Ni l'adresse ni la clé ne se changent ici ; le nom et la réserve aux administrateurs, si.
  const p = await req(s, 'PATCH', '/api/providers/00000000000000a1', { cookie: a, corps: { baseUrl: 'http://attaquant.exemple', apiKey: 'cle', name: 'IA maison', adminOnly: true } });
  assert.equal(p.code, 200, p.texte); assert.equal(p.json.name, 'IA maison'); assert.equal(p.json.adminOnly, true); assert.equal(p.json.hasKey, false);
  assert.equal((await req(s, 'GET', '/api/providers/00000000000000a1/models', { cookie: a, entetes: {} })).json.ok, true, 'adresse modifiée');
  assert.ok(!(await req(s, 'GET', '/api/boot', { cookie: m })).json.providers.some(x => x.hub), 'réservé aux administrateurs, mais visible du membre');
  assert.equal((await req(s, 'DELETE', '/api/providers/00000000000000a1', { cookie: a })).code, 409);
  assert.ok(!s.journal().includes(JETON_IA), 'jeton de la passerelle dans le journal');
  // Le même MuxAI relancé sans le Hub : le connecteur s'en va.
  lances.at(-1).kill('SIGKILL');
  await new Promise(r => setTimeout(r, 200));
  const seul = await lancer({ MUXAI_DATA: s.data });
  const ra = (await req(seul, 'POST', '/api/auth/login', { corps: { name: 'admin', password: MDP } })).cookie;
  assert.ok(!(await req(seul, 'GET', '/api/boot', { cookie: ra })).json.providers.some(x => x.hub));
});

test('rendu des réponses : gras, italique, code, listes imbriquées, tableaux et formules, sans jamais laisser passer de balise', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const code = page.slice(page.indexOf('/* ───────── Markdown'), page.indexOf('/* ───────── État'));
  const md = new Function(code + '; return md;')();
  const r = md('Texte **gras avec *italique* dedans**, __gras__, _italique_, ***les deux***, `code`, snake_case_nom.\n\n1. un\n   - deux\n     ```bash\n     echo ok\n     ```\n- [x] fait\n\n~~~py\nx = 1\n~~~\n\n$$2000 \\times 2000 = 4\\,000\\,000$$\nAire : $A = \\pi r^2$, prix 5 $ et 10 $.\n\n| a | b |\n|:--|--:|\n| 1 | 2 |');
  for (const attendu of ['<strong>gras avec <em>italique</em> dedans</strong>', '<strong>gras</strong>', '<em>italique</em>', '<strong><em>les deux</em></strong>', '<code>code</code>', 'snake_case_nom', '<ol><li>un<ul><li>deux<pre>', '<code>echo ok</code>', 'type="checkbox" disabled checked', '<span class="lang">py</span>', '<math display="block">', '<mo>×</mo>', '<msup><mi>r</mi><mn>2</mn></msup>', 'prix 5 $ et 10 $', 'style="text-align:right"'])
    assert.ok(r.includes(attendu), attendu);
  // Rien d'exécutable, où que le texte hostile se cache.
  const hostile = md('<script>alert(1)</script> **<img src=x onerror=a()>** [x](javascript:a()) [y](https://a.b/"onmouseover="a())\n\n$\\text{<svg onload=a()>}$ $$\\mathrm{"><b>}$$\n\n| <i>t</i> |\n|---|\n| `<u>` |\n\n```html\n<script>a()</script>\n```');
  assert.doesNotMatch(hostile, /<(script|img|svg|i|u|b)[\s>]/i);
  assert.doesNotMatch(hostile, /href="javascript:|"onmouseover=/i);
  // Une réponse en cours d'écriture ou piégée reste lisible, et vite rendue.
  assert.match(md('Formule : $$x^2 +'), /\$\$x\^2 \+/);
  assert.match(md('Voici :\n```js\nconst a = 1;'), /<code>const a = 1;<\/code>/);
  const t0 = Date.now();
  for (const s of ['`a'.repeat(20000), '**a'.repeat(20000), '$' + '{'.repeat(3000) + '$', '  '.repeat(3000) + '- x\n'.repeat(2000), '\\frac{'.repeat(3000)]) md(s);
  assert.ok(Date.now() - t0 < 3000, 'rendu trop lent sur une entrée piégée');
});

test('fichiers écrits par l’agent : rendus avec la réponse, téléchargeables par son seul propriétaire, jamais une clé ni les données de MuxAI', async () => {
  const s = await lancer(); const a = await admin(s);
  // Un faux Claude Code, sur une machine reliée (celui du serveur ne travaille pas) : il écrit trois fichiers, dont deux qui ne doivent jamais revenir.
  const poste = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-poste-'));
  const faux = path.join(poste, 'faux-claude.js');
  fs.writeFileSync(faux, `#!${process.execPath}
const fs = require('fs'), path = require('path');
const ws = process.cwd(), ecrit = [];
const w = (p, c) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); ecrit.push(p); };
w(path.join(ws, 'maquette.html'), '<h1>Design</h1>');
w(path.join(ws, '.ssh', 'id_ed25519'), 'CLE-PRIVEE');
ecrit.push(path.join(ws, '..', 'muxai.json'));
for (const p of ecrit) console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: p } }] } }));
console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Fait.' }] } }));
console.log(JSON.stringify({ type: 'result', result: 'Fait.', session_id: 's1' }));
`, { mode: 0o755 });
  const d = (await req(s, 'POST', '/api/devices', { cookie: a, corps: { name: 'Poste' } })).json;
  const travail = path.join(poste, 'travail'); fs.mkdirSync(travail);
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', 'http://127.0.0.1:' + s.port, '--token', d.token, '--dir', travail, '--allow', 'faux-claude.js'], { stdio: 'ignore', env: { ...process.env, HOME: poste } });
  lances.push(agent);
  for (let i = 0; i < 80 && !(await req(s, 'GET', '/api/devices', { cookie: a })).json.find(x => x.id === d.id && x.online); i++) await new Promise(r => setTimeout(r, 100));
  const p = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'claude-code', name: 'Faux', command: faux, deviceId: d.id } })).json;
  const conv = (await req(s, 'POST', '/api/conversations', { cookie: a, corps: {} })).json;
  assert.equal((await req(s, 'POST', `/api/conversations/${conv.id}/messages`, { cookie: a, corps: { content: 'fais une maquette', providerId: p.id, model: '' } })).code, 200);
  let rep = null;
  for (let i = 0; i < 100 && !rep; i++) { await new Promise(r => setTimeout(r, 100)); rep = (await req(s, 'GET', `/api/conversations/${conv.id}`, { cookie: a })).json.messages.find(m => m.role === 'assistant'); }
  assert.ok(rep, 'réponse enregistrée');
  assert.deepEqual((rep.files || []).map(f => f.name), ['maquette.html'], 'ni la clé, ni les données de MuxAI');
  const url = `/api/conversations/${conv.id}/fichiers/${rep.files[0].id}`;
  const dl = await req(s, 'GET', url, { cookie: a });
  assert.equal(dl.code, 200); assert.equal(dl.texte, '<h1>Design</h1>');
  assert.equal(dl.entetes['content-type'], 'application/octet-stream', 'jamais servi comme page sur cette origine');
  assert.match(dl.entetes['content-disposition'], /^attachment/);
  assert.match(dl.entetes['content-security-policy'], /sandbox/);
  const vu = await req(s, 'GET', url + '?voir=1', { cookie: a });
  assert.match(vu.entetes['content-security-policy'], /^sandbox allow-scripts/, 'une page HTML ne s’affiche qu’isolée');
  assert.ok(!/allow-same-origin/.test(vu.entetes['content-security-policy']), 'jamais avec l’origine de MuxAI');
  assert.equal((await req(s, 'GET', url)).code, 401);
  const autre = await membre(s, a);
  assert.equal((await req(s, 'GET', url, { cookie: autre })).code, 404, 'pas le fichier d’un autre');
  assert.ok(!fs.readFileSync(path.join(s.data, 'files', conv.id, rep.files[0].id), 'utf8').includes('<h1>'), 'chiffré au repos');
  assert.equal((await req(s, 'DELETE', `/api/conversations/${conv.id}`, { cookie: a })).code, 200);
  assert.ok(!fs.existsSync(path.join(s.data, 'files', conv.id)), 'parti avec la conversation');
});

test('un fichier fait dans le terminal et nommé dans la réponse revient aussi, seulement s’il vient d’une commande', async () => {
  const s = await lancer(); const a = await admin(s);
  const poste = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-poste-'));
  const faux = path.join(poste, 'faux-claude.js');
  fs.writeFileSync(faux, `#!${process.execPath}
const fs = require('fs'), path = require('path');
const ws = process.cwd(), cible = path.join(ws, 'kestrel-demo.html'), lu = path.join(ws, 'notes.md'), cle = path.join(ws, '.ssh', 'id_ed25519');
fs.writeFileSync(cible, '<h1>Kestrel</h1>'); fs.writeFileSync(lu, 'rien'); fs.mkdirSync(path.dirname(cle), { recursive: true }); fs.writeFileSync(cle, 'CLE');
// a second one in the home folder, named « ~/… » as Claude does
fs.writeFileSync(path.join(require('os').homedir(), 'login-demo.html'), '<h1>Login</h1>');
const cmd = 'cp design.html ' + cible + ' && cp design.html ~/login-demo.html && cat ' + cle;
console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: cmd } }] } }));
const t = 'Le fichier est \`' + cible + '\` et \`~/login-demo.html\`. J’ai lu \`' + lu + '\` et \`' + cle + '\`.';
console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } }));
console.log(JSON.stringify({ type: 'result', result: t, session_id: 's1' }));
`, { mode: 0o755 });
  const d = (await req(s, 'POST', '/api/devices', { cookie: a, corps: { name: 'Poste' } })).json;
  const travail = path.join(poste, 'travail'); fs.mkdirSync(travail);
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', 'http://127.0.0.1:' + s.port, '--token', d.token, '--dir', travail, '--allow', 'faux-claude.js'], { stdio: 'ignore', env: { ...process.env, HOME: poste } });
  lances.push(agent);
  for (let i = 0; i < 80 && !(await req(s, 'GET', '/api/devices', { cookie: a })).json.find(x => x.id === d.id && x.online); i++) await new Promise(r => setTimeout(r, 100));
  const p = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'claude-code', name: 'Faux', command: faux, deviceId: d.id } })).json;
  const conv = (await req(s, 'POST', '/api/conversations', { cookie: a, corps: {} })).json;
  assert.equal((await req(s, 'POST', `/api/conversations/${conv.id}/messages`, { cookie: a, corps: { content: 'donne-le moi en html', providerId: p.id, model: '' } })).code, 200);
  let rep = null;
  for (let i = 0; i < 100 && !rep; i++) { await new Promise(r => setTimeout(r, 100)); rep = (await req(s, 'GET', `/api/conversations/${conv.id}`, { cookie: a })).json.messages.find(m => m.role === 'assistant'); }
  assert.ok(rep, 'réponse enregistrée');
  assert.deepEqual((rep.files || []).map(f => f.name), ['kestrel-demo.html', 'login-demo.html'], 'ni un fichier seulement lu, ni une clé');
  assert.equal((await req(s, 'GET', `/api/conversations/${conv.id}/fichiers/${rep.files[0].id}`, { cookie: a })).texte, '<h1>Kestrel</h1>');
});

test('a reply gives the finished result, not its working files', async () => {
  const s = await lancer(); const a = await admin(s);
  const poste = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-poste-')), faux = path.join(poste, 'faux-claude.js');
  fs.writeFileSync(faux, `#!${process.execPath}
const fs = require('fs'), path = require('path');
const entree = fs.readFileSync(0, 'utf8') + process.argv.join(' ');
const dire = o => console.log(JSON.stringify(o)), outil = (name, input) => dire({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
const fin = t => { dire({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } }); dire({ type: 'result', result: t, session_id: 's1' }); };
if (/Conversation title|<conversation>/.test(entree)) { fin('Titre'); process.exit(0); }
const w = n => { const p = path.join(process.cwd(), n); fs.writeFileSync(p, n); outil('Write', { file_path: p }); };
if (entree.includes('ONE-SCRIPT')) { w('backup.sh'); fin('Done.'); }
else if (entree.includes('TWICE')) {
  fs.mkdirSync('copy', { recursive: true }); fs.mkdirSync('other', { recursive: true });
  w('guide.md'); outil('Write', { file_path: './guide.md' });
  fs.copyFileSync('guide.md', 'copy/guide.md'); outil('Write', { file_path: path.join(process.cwd(), 'copy/guide.md') });
  fs.writeFileSync('other/guide.md', 'another guide'); outil('Write', { file_path: path.join(process.cwd(), 'other/guide.md') });
  fin('See guide.md.');
}
else if (entree.includes('NAMED')) { w('a.js'); w('b.js'); w('report.md'); fin('Use a.js.'); }
else {
  for (let i = 0; i < 12; i++) w('part' + i + '.js');
  w('ui.css'); w('index.html');
  if (entree.includes('HALFWAY')) { setInterval(() => {}, 1000); }
  else { const v = path.join(process.cwd(), 'film.mp4'); fs.writeFileSync(v, 'video'); outil('Bash', { command: 'cd film && ffmpeg -i in.mov film.mp4' }); fin('The video: \`' + v + '\`.'); }
}
`, { mode: 0o755 });
  const d = (await req(s, 'POST', '/api/devices', { cookie: a, corps: { name: 'Poste' } })).json, travail = path.join(poste, 'travail'); fs.mkdirSync(travail);
  lances.push(spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', 'http://127.0.0.1:' + s.port, '--token', d.token, '--dir', travail, '--allow', 'faux-claude.js'], { stdio: 'ignore', env: { ...process.env, HOME: poste } }));
  for (let i = 0; i < 80 && !(await req(s, 'GET', '/api/devices', { cookie: a })).json.find(x => x.id === d.id && x.online); i++) await new Promise(r => setTimeout(r, 100));
  const p = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'claude-code', name: 'Faux', command: faux, deviceId: d.id } })).json;
  const noms = async (content, arreter) => {
    const conv = (await req(s, 'POST', '/api/conversations', { cookie: a, corps: {} })).json;
    const envoi = req(s, 'POST', `/api/conversations/${conv.id}/messages`, { cookie: a, corps: { content, providerId: p.id, model: '' } });
    if (arreter) { for (let i = 0; i < 80 && !fs.existsSync(path.join(travail, 'index.html')); i++) await new Promise(r => setTimeout(r, 100)); await new Promise(r => setTimeout(r, 700)); await req(s, 'POST', `/api/conversations/${conv.id}/stop`, { cookie: a }); }
    await envoi; let rep = null;
    for (let i = 0; i < 100 && !rep; i++) { await new Promise(r => setTimeout(r, 100)); rep = (await req(s, 'GET', `/api/conversations/${conv.id}`, { cookie: a })).json.messages.find(m => m.role === 'assistant'); }
    return { noms: (rep.files || []).map(f => f.name), rep };
  };
  const h = await noms('HALFWAY', true);
  assert.equal(h.rep.stopped, true); assert.ok(h.rep.tools.length >= 14, 'the files were written before the stop');
  assert.deepEqual(h.noms, ['index.html'], 'stopped halfway: no source file');
  assert.deepEqual((await noms('a video')).noms, ['film.mp4'], 'the video alone, even after more files than an answer can carry');
  assert.deepEqual((await noms('ONE-SCRIPT')).noms, ['backup.sh'], 'the script that was asked for');
  const deux = (await noms('TWICE')).rep.files;
  assert.deepEqual(deux.map(f => [f.name, f.size]), [['guide.md', 8], ['guide.md', 13]], 'the same file by several paths: once; another file of the same name stays');
  assert.deepEqual((await noms('NAMED')).noms, ['a.js', 'report.md'], 'the source the answer names, and the document');
});

test('design : une page faite par une commande devient la nouvelle version, une page inchangée n’en fait pas une', async () => {
  const s = await lancer(); const a = await admin(s);
  const poste = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-poste-'));
  const faux = path.join(poste, 'faux-claude.js');
  // 1st reply: a build script writes design.html (v1); 2nd: it only reads it; 3rd: v2.
  fs.writeFileSync(faux, `#!${process.execPath}
const fs = require('fs'), path = require('path');
const ws = process.cwd(), entree = fs.readFileSync(0, 'utf8') + process.argv.join(' ');
if (/Conversation title|<conversation>/.test(entree)) { console.log(JSON.stringify({ type: 'result', result: 'Titre', session_id: 't' })); process.exit(0); }
const tour = /montre-la/.test(entree) ? 2 : /change-la/.test(entree) ? 3 : 1;
if (tour !== 2) fs.writeFileSync(path.join(ws, 'design.html'), '<h1>v' + (tour === 1 ? 1 : 2) + '</h1>');
const cmd = tour === 2 ? 'cat design.html' : 'node build.js > design.html';
console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: cmd } }] } }));
console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Fait.' }] } }));
console.log(JSON.stringify({ type: 'result', result: 'Fait.', session_id: 's1' }));
`, { mode: 0o755 });
  const d = (await req(s, 'POST', '/api/devices', { cookie: a, corps: { name: 'Poste' } })).json;
  const travail = path.join(poste, 'travail'); fs.mkdirSync(travail);
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', 'http://127.0.0.1:' + s.port, '--token', d.token, '--dir', travail, '--allow', 'faux-claude.js'], { stdio: 'ignore', env: { ...process.env, HOME: poste } });
  lances.push(agent);
  for (let i = 0; i < 80 && !(await req(s, 'GET', '/api/devices', { cookie: a })).json.find(x => x.id === d.id && x.online); i++) await new Promise(r => setTimeout(r, 100));
  const p = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'claude-code', name: 'Faux', command: faux, deviceId: d.id } })).json;
  const conv = (await req(s, 'POST', '/api/conversations', { cookie: a, corps: { design: true } })).json;
  const tour = async (n, texte) => {
    assert.equal((await req(s, 'POST', `/api/conversations/${conv.id}/messages`, { cookie: a, corps: { content: texte, providerId: p.id, model: '' } })).code, 200);
    let reps = [];
    for (let i = 0; i < 100 && reps.length < n; i++) { await new Promise(r => setTimeout(r, 100)); reps = (await req(s, 'GET', `/api/conversations/${conv.id}`, { cookie: a })).json.messages.filter(m => m.role === 'assistant'); }
    assert.equal(reps.length, n); return reps.at(-1);
  };
  const r1 = await tour(1, 'fais la page');
  assert.deepEqual((r1.files || []).map(f => f.name), ['design.html']);
  assert.equal((await req(s, 'GET', `/api/conversations/${conv.id}/fichiers/${r1.files[0].id}`, { cookie: a })).texte, '<h1>v1</h1>');
  assert.deepEqual(((await tour(2, 'montre-la')).files || []).map(f => f.name), [], 'lue, pas changée : pas de nouvelle version');
  const r3 = await tour(3, 'change-la');
  assert.equal((await req(s, 'GET', `/api/conversations/${conv.id}/fichiers/${r3.files[0].id}`, { cookie: a })).texte, '<h1>v2</h1>');
});

test('les captures que Claude Code regarde s’affichent dans sa réponse, même rangées dans un dossier de travail caché, jamais celles d’un dossier privé', async () => {
  const s = await lancer(); const a = await admin(s);
  const poste = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-poste-'));
  const faux = path.join(poste, 'faux-claude.js');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  fs.writeFileSync(faux, `#!${process.execPath}
const lu = (id, p) => console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: p } }] } }));
const vu = (id, data) => console.log(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data } }] }] } }));
lu('t1', '/tmp/v1.png'); vu('t1', '${png}');
lu('t2', '/tmp/v1-bis.png'); vu('t2', '${png}');
lu('t3', '/home/x/.ssh/secret.png'); vu('t3', '${png.replace('A', 'B')}');
lu('t4', '/home/x/.work/motion/essai.png'); vu('t4', '${Buffer.concat([Buffer.from(png, 'base64'), Buffer.from([1])]).toString('base64')}');
console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Vu.' }] } }));
console.log(JSON.stringify({ type: 'result', result: 'Vu.', session_id: 's1' }));
`, { mode: 0o755 });
  const d = (await req(s, 'POST', '/api/devices', { cookie: a, corps: { name: 'Poste' } })).json;
  const travail = path.join(poste, 'travail'); fs.mkdirSync(travail);
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', 'http://127.0.0.1:' + s.port, '--token', d.token, '--dir', travail, '--allow', 'faux-claude.js'], { stdio: 'ignore', env: { ...process.env, HOME: poste } });
  lances.push(agent);
  for (let i = 0; i < 80 && !(await req(s, 'GET', '/api/devices', { cookie: a })).json.find(x => x.id === d.id && x.online); i++) await new Promise(r => setTimeout(r, 100));
  const p = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'claude-code', name: 'Faux', command: faux, deviceId: d.id } })).json;
  const conv = (await req(s, 'POST', '/api/conversations', { cookie: a, corps: {} })).json;
  assert.equal((await req(s, 'POST', `/api/conversations/${conv.id}/messages`, { cookie: a, corps: { content: 'vérifie le rendu', providerId: p.id, model: '' } })).code, 200);
  let rep = null;
  for (let i = 0; i < 100 && !rep; i++) { await new Promise(r => setTimeout(r, 100)); rep = (await req(s, 'GET', `/api/conversations/${conv.id}`, { cookie: a })).json.messages.find(m => m.role === 'assistant'); }
  assert.ok(rep, 'réponse enregistrée');
  assert.deepEqual((rep.files || []).map(f => [f.name, f.type, !!f.capture]), [['v1.png', 'image/png', true], ['essai.png', 'image/png', true]], 'une fois la même image, celle du dossier de travail aussi, jamais celle d’un dossier privé');
  assert.deepEqual(rep.tools.map(t => t.img || null), [rep.files[0].id, rep.files[0].id, null, rep.files[1].id], 'chaque action garde l’image qu’elle a ouverte');
  const vu = await req(s, 'GET', `/api/conversations/${conv.id}/fichiers/${rep.files[0].id}?voir=1`, { cookie: a });
  assert.equal(vu.code, 200); assert.equal(vu.entetes['content-type'], 'image/png');
});

test('connexion guidée : une adresse de retour localhost n’est rejouée que vers le port annoncé par le CLI', () => {
  const src = fs.readFileSync(path.join(racine, 'server.js'), 'utf8');
  assert.match(src, /searchParams\.get\('redirect_uri'\)\)\.port/);
  assert.match(src, /\(u\.port \|\| '80'\) !== port/);
  assert.match(src, /\/\^\\\/\(auth\\\/\)\?callback\//);
});

test('Codex browser sign-in on a linked device: the real agent streams the link from stderr, opens the return address then Codex’s /success page', async () => {
  const s = await lancer(); const a = await admin(s);
  const poste = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-poste-'));
  const faux = path.join(poste, 'faux-codex.js');
  // Like `codex login`: a local server waits for the return address, the link is printed on stderr.
  fs.writeFileSync(faux, `#!${process.execPath}
const http = require('http');
if (process.argv[2] !== 'login') process.exit(0);
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const ok = u.pathname === '/auth/callback' && u.searchParams.get('state') === 'st4te' && u.searchParams.get('code') === 'abc';
  // Like Codex: the return address sends the browser on to /success, and only that page ends the sign-in.
  if (u.pathname === '/success') { res.end('Signed in'); return setTimeout(() => process.exit(0), 50); }
  if (ok) { res.writeHead(302, { Location: 'http://localhost:' + srv.address().port + '/success?id_token=x' }); return res.end(); }
  res.writeHead(400); res.end('no');
}).listen(0, '127.0.0.1', () => {
  const r = encodeURIComponent('http://127.0.0.1:' + srv.address().port + '/auth/callback');
  process.stderr.write('Starting local login server.\\nhttps://auth.openai.com/oauth/authorize?response_type=code&redirect_uri=' + r + '&state=st4te&scope=openid+profile\\n');
});
setTimeout(() => process.exit(3), 20000);
`, { mode: 0o755 });
  const d = (await req(s, 'POST', '/api/devices', { cookie: a, corps: { name: 'Poste' } })).json;
  const travail = path.join(poste, 'travail'); fs.mkdirSync(travail);
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', 'http://127.0.0.1:' + s.port, '--token', d.token, '--dir', travail, '--allow', 'faux-codex.js'], { stdio: 'ignore', env: { ...process.env, HOME: poste } });
  lances.push(agent);
  for (let i = 0; i < 80 && !(await req(s, 'GET', '/api/devices', { cookie: a })).json.find(x => x.id === d.id && x.online); i++) await new Promise(r => setTimeout(r, 100));
  const p = (await req(s, 'POST', '/api/providers', { cookie: a, corps: { type: 'codex', name: 'Codex', command: faux, deviceId: d.id } })).json;
  const l = (await req(s, 'POST', `/api/providers/${p.id}/codex-login`, { cookie: a, corps: { mode: 'navigateur' } })).json;
  assert.match(String(l.url), /^https:\/\/auth\.openai\.com\/oauth\/authorize\?/, 'the link printed on stderr reaches MuxAI while Codex runs');
  assert.ok(Number(l.port) > 1023);
  assert.equal((await req(s, 'POST', `/api/providers/${p.id}/codex-login/callback`, { cookie: a, corps: { url: `http://127.0.0.1:${l.port}/auth/callback?code=abc&state=other` } })).code, 400);
  assert.equal((await req(s, 'POST', `/api/providers/${p.id}/codex-login/callback`, { cookie: a, corps: { url: `http://127.0.0.1:${l.port}/auth/callback?code=abc&state=st4te` } })).code, 200);
  assert.equal((await req(s, 'POST', `/api/providers/${p.id}/codex-login/callback`, { cookie: a, corps: { url: `http://127.0.0.1:${l.port}/auth/callback?code=abc&state=st4te` } })).code, 400, 'a code works once: never sent twice');
  let st = null;
  for (let i = 0; i < 80 && st !== 'done'; i++) { await new Promise(r => setTimeout(r, 100)); st = (await req(s, 'GET', `/api/providers/${p.id}/codex-login`, { cookie: a })).json.status; }
  assert.equal(st, 'done');
  const membreC = await membre(s, a);
  assert.equal((await req(s, 'POST', `/api/providers/${p.id}/codex-login/callback`, { cookie: membreC, corps: { url: 'http://127.0.0.1:1455/auth/callback' } })).code, 403, 'admins only');
});

test('the agent opens only the sign-in return address of its own machine', () => {
  const src = fs.readFileSync(path.join(racine, 'agent', 'muxai-agent.js'), 'utf8');
  assert.match(src, /u\.protocol !== 'http:' \|\| !\['127\.0\.0\.1', 'localhost'\]\.includes\(u\.hostname\)/);
  assert.match(src, /u\.pathname !== '\/auth\/callback'/);
  assert.match(src, /fetch\(`http:\/\/127\.0\.0\.1:\$\{port\}\/auth\/callback\$\{u\.search\}`/);
});

test('connectors: the Codex « Sign in » button really hides once Codex is signed in', () => {
  const index = fs.readFileSync(path.join(racine, 'public', 'index.html'), 'utf8');
  assert.match(index, /\n\.btn\[hidden\]\{display:none\}/, '.btn sets display, so [hidden] needs its own rule');
});
