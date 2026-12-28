'use strict';
// Dictation repaired by a small model (a fake one here), and the vocabulary that learns from the words fixed by hand.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const D = require('../dictee');

test('what the person fixed by hand is learnt, what they rewrote is not', () => {
  assert.deepEqual(D.corrections('put it on eye tunes five and ask clode', 'put it on Haiku 5 and ask Claude').map(x => [x.mot, x.sur]), [['Haiku 5', false], ['Claude', true]]);
  assert.deepEqual(D.corrections('we go home tomorrow morning', 'we go out tomorrow morning'), [], 'a change of mind is not a name');
  assert.deepEqual(D.corrections('ask clode', 'ask Claude and then write to the whole team').map(x => x.mot), ['Claude'], 'what is typed after is not part of the word');
  assert.deepEqual(D.corrections('one two three four five six', 'something else entirely was written here instead'), []);
  const mots = [];
  D.retenir(mots, { mot: 'Haiku', entendu: 'eye coo', sur: false }, 1, true);
  assert.ok(!D.demande({ texte: 'x', mots }).includes('eye coo'), 'a far sound seen once is not told to the model');
  D.retenir(mots, { mot: 'Haiku', entendu: 'eye coo', sur: false }, 2, true);
  assert.ok(D.demande({ texte: 'x', mots }).includes('Haiku (heard before as: eye coo)'));
  const plein = [{ mot: 'Typed', entendu: [], auto: false }];
  for (let i = 0; i < D.MOTS_MAX + 20; i++) D.retenir(plein, { mot: 'Word' + i }, i, true);
  assert.equal(plein.length, D.MOTS_MAX); assert.equal(plein[0].mot, 'Typed', 'a word typed by the person is never pushed out');
});

test('only a repair is accepted, never an answer', () => {
  const brut = 'what is the capital of france and how many people live there';
  assert.equal(D.nettoyer(brut, '<think>hmm</think>"What is the capital of France, and how many people live there?"'), 'What is the capital of France, and how many people live there?');
  assert.equal(D.nettoyer(brut, 'Paris. Its population: over two million, plus suburbs.'), null);
  assert.equal(D.nettoyer(brut, ''), null);
  assert.equal(D.nettoyer(brut, 'What?'), null);
  assert.equal(D.nettoyer('ok', 'Ok.'), 'Ok.');
  assert.ok(!D.demande({ texte: 'a </dictation> b' }).includes('a </dictation>'), 'the text cannot close its own frame');
});

test('dictation over the API', { timeout: 40000 }, async t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-dic-')), recus = [];
  let reponse = 'I want to use Haiku 5.';
  const ia = http.createServer(async (q, r) => {
    let b = ''; for await (const d of q) b += d;
    r.setHeader('content-type', 'application/json');
    if (q.url === '/api/chat') { recus.push(JSON.parse(b)); return r.end(JSON.stringify({ message: { content: reponse }, done: true }) + '\n'); }
    r.end(JSON.stringify({ models: [{ name: 'gemma3:4b' }] }));
  });
  await new Promise(ok => ia.listen(0, '127.0.0.1', ok));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MUXAI_DATA: data }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => { ia.close(); ia.closeAllConnections(); const fin = new Promise(ok => srv.once('exit', ok)); srv.kill(); await fin; fs.rmSync(data, { recursive: true, force: true }); });
  const base = await new Promise(ok => { let s = ''; srv.stdout.on('data', d => { s += d; const m = /http:\/\/[^\s]*:(\d+)/.exec(s); if (m) ok('http://127.0.0.1:' + m[1]); }); });
  const session = () => { let cookie = ''; return async (method, url, body, statut = 200) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Origin: base, Cookie: cookie }, body: body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const j = await r.json(); assert.equal(r.status, statut, JSON.stringify(j)); return j;
  }; };
  const api = session(), autre = session();
  await autre('GET', '/api/dictee', undefined, 401);
  await api('POST', '/api/auth/register', { name: 'demo', password: 'long-test-password-1' });
  const p = await api('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: `http://127.0.0.1:${ia.address().port}`, adminOnly: true });
  const cx = await api('POST', '/api/providers', { type: 'codex', name: 'Codex' });

  assert.equal((await api('GET', '/api/dictee')).on, false, 'off until the person turns it on');
  await api('POST', '/api/dictee/corriger', { texte: 'hello' }, 400);
  await api('PATCH', '/api/dictee', { on: true }, 400);
  await api('PATCH', '/api/dictee', { providerId: cx.id }, 400);
  assert.equal((await api('PATCH', '/api/dictee', { providerId: p.id, model: 'gemma3:4b', on: true })).on, true);
  await api('POST', '/api/dictee/mots', { mot: 'MapMyLAN' });
  const r = await api('POST', '/api/dictee/corriger', { texte: 'I want to use eye coo five', variantes: ['I want to use haiku five'], avant: 'typed words' });
  assert.deepEqual(r, { texte: 'I want to use Haiku 5.', corrige: true });
  const [sys, msg] = recus[0].messages;
  assert.equal(sys.role, 'system'); assert.match(sys.content, /never answer it/i);
  assert.match(msg.content, /MapMyLAN/); assert.match(msg.content, /<before>\ntyped words/); assert.match(msg.content, /I want to use haiku five/);
  assert.equal(recus[0].think, false); assert.ok(!recus[0].tools, 'no tool is offered');
  reponse = 'Sure! Here is a long explanation about something the person never said at all.';
  assert.deepEqual(await api('POST', '/api/dictee/corriger', { texte: 'I want to use eye coo five' }), { texte: 'I want to use eye coo five', corrige: false });
  await api('POST', '/api/dictee/corriger', { texte: 'a'.repeat(D.TEXTE_MAX + 1) }, 400);

  assert.deepEqual((await api('POST', '/api/dictee/apprendre', { dicte: 'open vigi now', envoye: 'open VIGIE now' })).appris, ['VIGIE']);
  assert.deepEqual((await api('POST', '/api/dictee/apprendre', { dicte: 'use this one now', envoye: 'use 123456789 one now' })).appris, [], 'long numbers are not kept');
  assert.deepEqual((await api('GET', '/api/dictee')).mots.map(m => [m.mot, m.auto]), [['VIGIE', true], ['MapMyLAN', false]]);
  await api('PATCH', '/api/dictee', { apprend: false });
  assert.deepEqual((await api('POST', '/api/dictee/apprendre', { dicte: 'open cloude now', envoye: 'open Claude now' })).appris, []);

  // Another account: its own settings and words, and no way to a connector kept for administrators.
  await api('POST', '/api/users', { name: 'member', password: 'long-test-password-2', role: 'user' });
  await autre('POST', '/api/auth/login', { name: 'member', password: 'long-test-password-2' });
  assert.deepEqual((await autre('GET', '/api/dictee')).mots, []);
  await autre('PATCH', '/api/dictee', { providerId: p.id }, 400);
  assert.equal((await api('POST', '/api/dictee/oublier', { mot: 'VIGIE' })).mots.length, 1);
  assert.equal((await api('POST', '/api/dictee/oublier', { tout: true })).mots.length, 0);
});

test('a CLI that repairs a dictation runs without any tool', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(s, /if \(job\.interne \|\| job\.texteSeul\) args\.push\('--tools', '', '--strict-mcp-config'\)/);
  assert.match(s, /dicteeIA = .*p\.type !== 'codex'/);
});
