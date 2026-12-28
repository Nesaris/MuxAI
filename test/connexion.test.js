'use strict';
// Signing in with a second step (TOTP), with a backup code, with a passkey; and every way of getting around them.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const HUB = 'jeton-du-hub-pour-les-essais-0123456789', MOT = 'mot-de-passe-solide-1';
let proc, base, tmp, totp, Authentificateur, origine;
// One "browser": its own cookie.
let machines = 0;
function navigateur() {
  const ip = '192.0.2.' + ++machines;   // each on its own machine: the per-address limit has its own tests
  const n = { cookie: '', pose: '' };
  n.req = async (m, chemin, corps, plus = {}) => {
    const r = await fetch(base + chemin, { method: m, headers: { 'X-Forwarded-For': ip, ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(n.cookie ? { cookie: n.cookie } : {}), ...plus }, body: corps ? JSON.stringify(corps) : undefined });
    const s = r.headers.getSetCookie().find(x => !/Max-Age=0/.test(x)); if (s) { n.pose = s; n.cookie = s.split(';')[0]; }
    return { code: r.status, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text(), h: r.headers };
  };
  return n;
}
const entrer = async (name, password, plus = {}) => { const n = navigateur(); n.r = await n.req('POST', '/api/auth/login', { name, password, ...plus }); return n; };
const code = (secret, d = 0) => totp.code(secret, totp.pasCourant() + d);
let admin, secret, codes;

before(async () => {
  totp = await import('../acces/totp.mjs'); ({ Authentificateur } = await import('./authentificateur.mjs'));
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-connexion-'));
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MUXAI_DATA: tmp, MUXAI_TRUST_PROXY: '1', MUXAI_HUB_TOKEN: HUB, MUXAI_SETUP_TOKEN: 'jeton-installation' } });
  base = await new Promise((ok, ko) => { let t = ''; const l = d => { t += d; const m = /:(\d{4,5})\b/.exec(t); if (m) ok('http://localhost:' + m[1]); }; proc.stdout.on('data', l); proc.stderr.on('data', l); setTimeout(() => ko(new Error('démarrage : ' + t)), 10000); });
  origine = base;
  admin = navigateur();
  const r = await admin.req('POST', '/api/auth/register', { name: 'admin', password: MOT, setupToken: 'jeton-installation' });
  assert.equal(r.code, 200, JSON.stringify(r.corps));
});
// The server still writes on its way out: its folder goes only once it has ended.
const arrete = p => new Promise(ok => { if (!p || p.exitCode !== null || p.signalCode) return ok(); p.once('exit', ok); p.kill(); });
after(async () => { await arrete(proc); fs.rmSync(tmp, { recursive: true, force: true }); });

test('« rester connecté » décoché : le cookie ne survit pas au navigateur', async () => {
  assert.match((await entrer('admin', MOT)).pose, /Max-Age=\d+/);
  const n = await entrer('admin', MOT, { garder: false });
  assert.doesNotMatch(n.pose, /Max-Age|Expires/i); assert.match(n.pose, /HttpOnly/);
  assert.equal((await n.req('GET', '/api/security')).code, 200);
});

test('les polices viennent du serveur, la règle de sécurité ne change pas', async () => {
  for (const f of ['hanken-400', 'hanken-500', 'hanken-600', 'geist-mono-400']) assert.equal((await admin.req('GET', `/polices/${f}.woff2`)).code, 200);
  assert.doesNotMatch((await admin.req('GET', '/')).h.get('content-security-policy'), /font-src|unsafe-eval/);
});

test('A2F : mot de passe redemandé, puis code, puis codes de secours', async () => {
  assert.equal((await navigateur().req('GET', '/api/security')).code, 401);
  assert.equal((await admin.req('POST', '/api/security/totp/start', { password: 'faux' })).code, 403);
  const autre = await entrer('admin', MOT);
  const s = await admin.req('POST', '/api/security/totp/start', { password: MOT });
  secret = s.corps.secret; assert.match(s.corps.qr, /^<svg/);
  assert.equal((await admin.req('POST', '/api/security/totp/confirm', { code: '000000' })).code, 403);
  // The previous code is accepted until the next 30-second step: not computed right before it.
  const reste = 30000 - Date.now() % 30000; if (reste < 2000) await new Promise(ok => setTimeout(ok, reste + 50));
  const c = await admin.req('POST', '/api/security/totp/confirm', { code: code(secret, -1) });
  assert.equal(c.code, 200, JSON.stringify(c.corps)); codes = c.corps.codes;
  assert.equal(new Set(codes).size, 10); assert.equal(c.corps.totp, true);
  assert.equal((await autre.req('GET', '/api/security')).code, 401, 'les autres sessions sont fermées');
  assert.equal((await admin.req('GET', '/api/security')).code, 200);
});

test('A2F : le mot de passe seul n’ouvre rien, un code sert une fois', async () => {
  const n = await entrer('admin', MOT);
  assert.deepEqual(Object.keys(n.r.corps).sort(), ['etape', 'jeton']); assert.equal(n.cookie, '');
  assert.equal((await n.req('GET', '/api/boot')).corps.me, null);
  const c = code(secret), jeton = n.r.corps.jeton;
  const deux = await Promise.all([1, 2].map(() => navigateur().req('POST', '/api/auth/code', { jeton, code: c })));
  assert.deepEqual(deux.map(x => x.code).sort(), [200, 401], 'deux envois simultanés : une seule session');
  const n2 = await entrer('admin', MOT);
  const r = await n2.req('POST', '/api/auth/code', { jeton: n2.r.corps.jeton, code: c });
  assert.equal(r.code, 403); assert.match(r.corps.error, /already used/);
  assert.equal((await n2.req('POST', '/api/auth/code', { jeton: 'invente', code: code(secret, 1) })).code, 401);
});

test('A2F : code de secours une seule fois, choix « rester connecté » gardé', async () => {
  const n = await entrer('admin', MOT, { garder: false });
  assert.equal((await n.req('POST', '/api/auth/code', { jeton: n.r.corps.jeton, code: codes[0].toLowerCase().replace(/-/g, ' ') })).code, 200);
  assert.doesNotMatch(n.pose, /Max-Age/);
  const n2 = await entrer('admin', MOT);
  assert.equal((await n2.req('POST', '/api/auth/code', { jeton: n2.r.corps.jeton, code: codes[0] })).code, 403);
  assert.equal((await admin.req('GET', '/api/security')).corps.secours, 9);
});

test('A2F : cinq essais, puis le mot de passe de nouveau', async () => {
  const n = await entrer('admin', MOT), jeton = n.r.corps.jeton, r = [];
  for (let i = 0; i < 5; i++) r.push((await n.req('POST', '/api/auth/code', { jeton, code: '00000' })).code);
  assert.deepEqual(r, [403, 403, 403, 403, 401]);
  assert.equal((await n.req('POST', '/api/auth/code', { jeton, code: codes[1] })).code, 401, 'même un bon code');
});

test('clé d’accès : ajout confirmé, connexion sans mot de passe', async () => {
  const start = x => admin.req('POST', '/api/security/passkeys/start', x);
  assert.equal((await start({ password: MOT })).code, 403, 'le code est demandé aussi');
  const o = await start({ password: MOT, code: codes[2] }); assert.equal(o.code, 200, JSON.stringify(o.corps));
  assert.equal(o.corps.authenticatorSelection.userVerification, 'required');
  const cle = new Authentificateur();
  assert.equal((await admin.req('POST', '/api/security/passkeys', { reponse: cle.creer(o.corps, 'https://evil.example.org'), nom: 'x' })).code, 400);
  assert.equal((await admin.req('POST', '/api/security/passkeys', { reponse: cle.creer(o.corps, origine), nom: 'x' })).code, 400, 'le défi a servi');
  const o2 = await start({ password: MOT, code: codes[3] });
  const a = await admin.req('POST', '/api/security/passkeys', { reponse: cle.creer(o2.corps, origine), nom: 'Téléphone' });
  assert.equal(a.code, 200, JSON.stringify(a.corps)); assert.equal(a.corps.passkeys[0].nom, 'Téléphone');
  assert.deepEqual(Object.keys(a.corps.passkeys[0]).sort(), ['adresse', 'id', 'nom', 'ts', 'vue']);

  const defi = async () => (await navigateur().req('POST', '/api/auth/passkey/start')).corps;
  const essai = async (reponse, plus = {}) => { const n = navigateur(); return Object.assign(n, { r: await n.req('POST', '/api/auth/passkey', { reponse, ...plus }) }); };
  const d = await defi(), bonne = cle.signer(d, origine), n = await essai(bonne, { garder: false });
  assert.equal(n.r.code, 200, JSON.stringify(n.r.corps)); assert.equal(n.r.corps.me.name, 'admin'); assert.doesNotMatch(n.pose, /Max-Age/);
  assert.equal((await essai(bonne)).r.code, 401, 'réponse rejouée');
  assert.equal((await essai(cle.signer(await defi(), 'https://evil.example.org'))).r.code, 401, 'autre site');
  assert.equal((await essai(cle.signer(await defi(), origine, { rpId: 'evil.example.org' }))).r.code, 401, 'autre adresse');
  assert.equal((await essai(cle.signer(await defi(), origine, { uv: false }))).r.code, 401, 'sans empreinte ni code');
  assert.equal((await essai(cle.signer(await defi(), origine, { defi: Buffer.alloc(32, 7).toString('base64url') }))).r.code, 401, 'défi inventé');
  assert.equal((await essai(new Authentificateur().signer(await defi(), origine, { handle: cle.handle }))).r.code, 401, 'clé inconnue');
  const faux = new Authentificateur(); faux.credId = cle.credId; faux.handle = cle.handle; faux.compteur = 50;
  assert.equal((await essai(faux.signer(await defi(), origine))).r.code, 401, 'mauvaise signature');
  for (const x of [null, {}, { id: 3 }, { response: { clientDataJSON: '!!' } }]) assert.equal((await essai(x)).r.code, 401);
});

test('rien de secret dans ce que l’interface reçoit', async () => {
  const tout = JSON.stringify([(await admin.req('GET', '/api/boot')).corps, (await admin.req('GET', '/api/users')).corps, (await admin.req('GET', '/api/security')).corps]);
  assert.ok(!tout.includes(secret)); assert.doesNotMatch(tout, /spki|credId|"pas"/);
  const u = (await admin.req('GET', '/api/users')).corps[0]; assert.equal(u.totp, true); assert.equal(u.passkeys, 1);
});

test('un membre ne touche qu’à son compte ; l’administrateur débloque', async () => {
  const cree = (await admin.req('POST', '/api/users', { name: 'alice', password: MOT })).corps;
  const alice = await entrer('alice', MOT), moi = (await admin.req('GET', '/api/users')).corps.find(u => u.name === 'admin');
  assert.equal((await alice.req('POST', `/api/users/${moi.id}/reset-security`, {})).code, 403);
  const cleAdmin = (await admin.req('GET', '/api/security')).corps.passkeys[0].id;
  assert.equal((await alice.req('POST', `/api/security/passkeys/${cleAdmin}/remove`, { password: MOT })).code, 404);
  const s = (await alice.req('POST', '/api/security/totp/start', { password: MOT })).corps.secret;
  assert.equal((await alice.req('POST', '/api/security/totp/confirm', { code: code(s) })).code, 200);
  assert.equal((await entrer('alice', MOT)).r.corps.etape, 'code');
  assert.equal((await admin.req('POST', `/api/users/${moi.id}/reset-security`, {})).code, 400, 'pas son propre compte');
  assert.equal((await admin.req('POST', `/api/users/${cree.id}/reset-security`, {})).code, 200);
  assert.equal((await alice.req('GET', '/api/security')).code, 401);
  assert.equal((await entrer('alice', MOT)).r.corps.me.name, 'alice');
});

test('mot de passe reposé depuis le Hub : code en attente annulé, A2F et clés effacées', async () => {
  const n = await entrer('admin', MOT), moi = (await admin.req('GET', '/api/users')).corps.find(u => u.name === 'admin');
  const r = await navigateur().req('POST', `/api/hub/comptes/${moi.id}/motdepasse`, { password: 'un-autre-mot-de-passe-2' }, { Authorization: 'Bearer ' + HUB });
  assert.equal(r.code, 200, JSON.stringify(r.corps));
  assert.equal((await n.req('POST', '/api/auth/code', { jeton: n.r.corps.jeton, code: codes[4] })).code, 401);
  const m = await entrer('admin', 'un-autre-mot-de-passe-2'); assert.equal(m.r.corps.me.name, 'admin');
  const v = (await m.req('GET', '/api/security')).corps; assert.equal(v.totp, false); assert.equal(v.passkeys.length, 0);
});
