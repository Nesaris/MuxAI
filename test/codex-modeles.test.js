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
let proc, base, cookie, stop = false, jobs = [];
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined }).then(r => r.json());
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };

function appareil(jeton) {
  const poster = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify(corps) });
  (async () => {
    while (!stop) {
      try {
        const j = await (await poster('/api/device/poll', { info: { hostname: 'essai', platform: 'linux x64', version: '7', clis: ['codex 0.179.0'] } })).json();
        for (const job of j.jobs || []) {
          jobs.push(job);
          const a = job.args || [];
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
