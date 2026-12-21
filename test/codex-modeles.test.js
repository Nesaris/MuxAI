'use strict';
// Codex signed in with a ChatGPT account (no API key): the model list comes from its own catalogue on the linked machine.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const CATALOGUE = { models: [
  { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list', priority: 2, model_messages: { long: 'x'.repeat(200000) } },
  { slug: 'gpt-hidden', display_name: 'Hidden', visibility: 'hide', priority: 0 },
  { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', priority: 1 },
] };
let proc, base, cookie, stop = false, jobs = [], connecte = true, loginNav = null;
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined }).then(r => r.json());
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };

function appareil(jeton, version = '12') {
  const poster = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify(corps) });
  (async () => {
    while (!stop) {
      try {
        const j = await (await poster('/api/device/poll', { info: { hostname: 'essai', platform: 'linux x64', version, clis: ['codex 0.179.0'] } })).json();
        for (const job of j.jobs || []) {
          jobs.push(job);
          const a = job.args || [];
          if (a[0] === 'login' && a[1] === 'status') {
            await poster('/api/device/out', { id: job.id, data: connecte ? 'Logged in using ChatGPT\n' : '' });
            await poster('/api/device/done', { id: job.id, code: connecte ? 0 : 1, err: connecte ? '' : 'Not logged in' });
            continue;
          }
          if (job.rappel) {   // the agent opens the return address on its machine: Codex finishes signing in
            const ok = /^http:\/\/127\.0\.0\.1:1455\/auth\/callback\?code=abc&state=st4te$/.test(job.rappel);
            await poster('/api/device/done', { id: job.id, code: ok ? 0 : 400, err: '' });
            if (ok && loginNav) { connecte = true; await poster('/api/device/done', { id: loginNav, code: 0, err: '' }); loginNav = null; }
            continue;
          }
          if (a[0] === 'login' && a.length === 1) {   // browser sign-in: the link comes on stderr, the agent streams it
            assert.equal(job.stderr, true);
            loginNav = job.id;
            await poster('/api/device/out', { id: job.id, data: 'Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL to authenticate:\n\nhttps://auth.openai.com/oauth/authorize?response_type=code&client_id=app_x&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback&state=st4te&scope=openid+profile\n' });
            continue;
          }
          if (a[0] === 'login' && a[1] === '--device-auth') {
            // Shows the link and the code, then the user signs in a moment later (not awaited: the machine keeps polling).
            (async () => {
              await poster('/api/device/out', { id: job.id, data: '\x1b[1mFollow these steps\x1b[0m\n1. Open https://auth.openai.com/codex/device\n2. Enter this one-time code \x1b[94mABCD-EFGH\x1b[0m\n' });
              await new Promise(r => setTimeout(r, 600));
              connecte = true;
              await poster('/api/device/done', { id: job.id, code: 0, err: '' });
            })().catch(() => {});
            continue;
          }
          const sortie = a[0] === '--version' ? 'codex-cli 0.179.0\n' : a[0] === 'debug' && a[1] === 'models' ? JSON.stringify(CATALOGUE) : '';
          await poster('/api/device/out', { id: job.id, data: '' });
          for (let i = 0; i < sortie.length; i += 65536) await poster('/api/device/out', { id: job.id, data: sortie.slice(i, i + 65536) });
          await poster('/api/device/done', { id: job.id, code: 0, err: '' });
        }
      } catch { await new Promise(r => setTimeout(r, 100)); }
    }
  })();
}

before(async () => {
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-codex-')) }, stdio: ['ignore', 'pipe', 'inherit'] });
  // Port 0: the server picks a free port itself and prints it, no race with the other test files.
  base = await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; const m = /écoute sur (http:\/\/[\d.]+:\d+)/.exec(s); if (m) setTimeout(() => ok(m[1]), 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  const d = await req('POST', '/api/devices', { name: 'Poste-C' });
  appareil(d.token);
  assert.ok(await attendre(async () => (await req('GET', '/api/devices')).find(x => x.id === d.id && x.online)));
});
after(() => { stop = true; proc?.kill('SIGKILL'); });

test('Codex on a linked machine lists the models of its own catalogue, hidden ones left out, in its order', async () => {
  const d = (await req('GET', '/api/devices'))[0];
  const p = await req('POST', '/api/providers', { type: 'codex', name: 'Codex Poste-C', deviceId: d.id });
  const r = await req('GET', `/api/providers/${p.id}/models?fresh=1`);
  assert.equal(r.ok, true, r.info);
  assert.deepEqual(r.models.map(m => m.id), ['', 'gpt-6.2-sol', 'gpt-6-luna']);
  assert.deepEqual(r.models.slice(1).map(m => m.label), ['GPT-6.2-Sol', 'GPT-6-Luna']);
  assert.deepEqual(r.models.slice(1).map(m => m.family), ['Sol', 'Luna'], 'grouped by line: Sol, Luna, Astra, Terra');
  assert.ok(jobs.some(j => j.cmd === 'codex' && j.args.join(' ') === 'debug models'));
});

test('A hand-written model list still wins over the catalogue', async () => {
  const d = (await req('GET', '/api/devices'))[0];
  const p = await req('POST', '/api/providers', { type: 'codex', name: 'Codex manuel', deviceId: d.id, models: 'gpt-x=Mon modèle' });
  const r = await req('GET', `/api/providers/${p.id}/models?fresh=1`);
  assert.deepEqual(r.models.map(m => m.id), ['', 'gpt-x']);
});

test('Codex not signed in on its machine: the models answer says so, and the sign-in gives the link and the code', async () => {
  const d = (await req('GET', '/api/devices'))[0];
  const p = await req('POST', '/api/providers', { type: 'codex', name: 'Codex hors compte', deviceId: d.id });
  connecte = false;
  const r = await req('GET', `/api/providers/${p.id}/models?fresh=1`);
  assert.equal(r.compte, false);
  assert.match(r.info, /not signed in on « Poste-C »/);
  const l = await req('POST', `/api/providers/${p.id}/codex-login`);
  assert.equal(l.url, 'https://auth.openai.com/codex/device');
  assert.equal(l.code, 'ABCD-EFGH');
  assert.doesNotMatch(l.output, /\x1b/, 'no terminal colours in the output');
  assert.ok(await attendre(async () => (await req('GET', `/api/providers/${p.id}/codex-login`)).status === 'done'));
  const r2 = await req('GET', `/api/providers/${p.id}/models`);
  assert.notEqual(r2.compte, false, 'signed in: the cache was cleared');
  assert.ok(jobs.some(j => j.args.join(' ') === 'login --device-auth'));
});

test('The Codex sign-in is only for Codex on a linked machine', async () => {
  const p = await req('POST', '/api/providers', { type: 'codex', name: 'Codex local' });
  const r = await req('POST', `/api/providers/${p.id}/codex-login`);
  assert.match(String(r.error), /linked device/);
});

test('Work accounts: the browser sign-in takes the return address and the agent opens it on its machine', async () => {
  const d = (await req('GET', '/api/devices'))[0];
  const p = await req('POST', '/api/providers', { type: 'codex', name: 'Codex entreprise', deviceId: d.id });
  connecte = false;
  const l = await req('POST', `/api/providers/${p.id}/codex-login`, { mode: 'navigateur' });
  assert.equal(l.mode, 'navigateur');
  assert.match(l.url, /^https:\/\/auth\.openai\.com\/oauth\/authorize\?.*state=st4te&scope=openid\+profile$/);
  assert.equal(l.port, '1455');
  const cb = u => fetch(base + `/api/providers/${p.id}/codex-login/callback`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ url: u }) });
  for (const faux of ['https://example.org/auth/callback?code=abc&state=st4te', 'http://127.0.0.1:8080/auth/callback?code=abc&state=st4te', 'http://192.0.2.1:1455/auth/callback?code=abc&state=st4te', 'http://127.0.0.1:1455/admin?code=abc&state=st4te', 'http://127.0.0.1:1455/auth/callback?code=abc&state=autre', 'http://127.0.0.1:1455/auth/callback?state=st4te'])
    assert.equal((await cb(faux)).status, 400, faux);
  assert.ok(!jobs.some(j => j.rappel), 'nothing refused reaches the machine');
  const r = await cb('http://localhost:1455/auth/callback?code=abc&state=st4te');
  assert.equal(r.status, 200, await r.clone().text());
  assert.ok(await attendre(async () => (await req('GET', `/api/providers/${p.id}/codex-login`)).status === 'done'));
});

test('The browser sign-in asks for an up-to-date agent', async () => {
  const d = await req('POST', '/api/devices', { name: 'Vieux-poste' });
  appareil(d.token, '6');
  assert.ok(await attendre(async () => (await req('GET', '/api/devices')).find(x => x.id === d.id && x.online)));
  const p = await req('POST', '/api/providers', { type: 'codex', name: 'Codex vieil agent', deviceId: d.id });
  const r = await fetch(base + `/api/providers/${p.id}/codex-login`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ mode: 'navigateur' }) });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Update the MuxAI agent on "Vieux-poste"/);
});
