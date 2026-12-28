'use strict';
// The model list survives a restart, a machine that is offline and an API that does not answer.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..'), dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-modeles-'));
const LISTE = [['claude-fable-5-2', 'Claude Fable 5.2'], ['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-opus-5', 'Claude Opus 5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5']];
let api, apiOk = true, proc, base, cookie, jeton, prov, relais = null;
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined }).then(r => r.json());
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };
const modeles = async () => { const r = await req('GET', `/api/providers/${prov}/models?fresh=1`); return { ...r, ids: r.models.map(m => m.id).filter(Boolean) }; };

async function demarrer() {
  proc = spawn(process.execPath, ['-r', path.join(dossier, 'api.js'), path.join(racine, 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MUXAI_DATA: path.join(dossier, 'data') }, stdio: ['ignore', 'pipe', 'inherit'] });
  base = await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; const m = /écoute sur (http:\/\/[\d.]+:\d+)/.exec(s); if (m) setTimeout(() => ok(m[1]), 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
}
const arreter = () => new Promise(ok => { proc.removeAllListeners('exit'); proc.on('exit', ok); proc.kill('SIGTERM'); });
function machine() {
  const moi = relais = {}, poster = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify(corps) });
  (async () => {
    while (relais === moi) {
      try {
        const j = await (await poster('/api/device/poll', { info: { hostname: 'essai', platform: 'linux x64', version: '13', clis: ['claude 2.1'] } })).json();
        for (const job of j.jobs || []) { await poster('/api/device/out', { id: job.id, data: '2.1.0 (Claude Code)\n' }); await poster('/api/device/done', { id: job.id, code: 0, err: '' }); }
      } catch { await new Promise(r => setTimeout(r, 100)); }
    }
  })();
}
const eteintes = async () => (await req('GET', '/api/conversations?vu=')).eteintes;

before(async () => {
  api = http.createServer((q, r) => { r.writeHead(apiOk ? 200 : 503, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(apiOk ? { data: LISTE.map(([id, display_name]) => ({ id, display_name })) } : { error: { message: 'down' } })); });
  await new Promise(ok => api.listen(0, '127.0.0.1', ok));
  // The Anthropic API of this test: the same path, on this machine.
  fs.writeFileSync(path.join(dossier, 'api.js'), `const f = globalThis.fetch; globalThis.fetch = (u, o) => f(String(u).replace('https://api.anthropic.com', 'http://127.0.0.1:${api.address().port}'), o);`);
  await demarrer();
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  const d = await req('POST', '/api/devices', { name: 'Poste-M' }); jeton = d.token;
  prov = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude Poste-M', deviceId: d.id, env: 'CLAUDE_CODE_OAUTH_TOKEN=essai' })).id;
});
// The server still writes on its way out: its folder goes only once it has ended.
const arrete = p => new Promise(ok => { if (!p || p.exitCode !== null || p.signalCode) return ok(); p.once('exit', ok); p.kill('SIGKILL'); });
after(async () => { relais = null; await arrete(proc); api?.close(); fs.rmSync(dossier, { recursive: true, force: true }); });

test('Offline machine, first list ever: the account still gives its models', async () => {
  const r = await modeles();
  assert.equal(r.ok, false); assert.equal(r.connue, true);
  assert.deepEqual(r.ids, LISTE.map(x => x[0]));
  assert.deepEqual(await eteintes(), [prov], 'the page is told the machine is offline');
});

test('After a restart, machine offline and API down: the last known list, families and all', async () => {
  machine();
  assert.ok(await attendre(async () => !(await eteintes()).length), 'the page is told the machine is back');
  assert.equal((await modeles()).ok, true);
  relais = null; await arreter(); apiOk = false; await demarrer();
  const r = await modeles();
  assert.equal(r.ok, false);
  assert.deepEqual(r.ids, LISTE.map(x => x[0]));
  assert.deepEqual(r.models.filter(m => m.family === 'Opus').map(m => m.label), ['Opus 5.5', 'Opus 5']);
});

test('Machine back but API still down: known list, marked as partial, whole again when the API answers', async () => {
  machine();
  assert.ok(await attendre(async () => !(await eteintes()).length));
  let r = await modeles();
  assert.equal(r.ok, true); assert.equal(r.partielle, true); assert.deepEqual(r.ids, LISTE.map(x => x[0]));
  apiOk = true; r = await modeles();
  assert.equal(r.partielle, undefined); assert.deepEqual(r.ids, LISTE.map(x => x[0]));
});

test('The stored list is never sent with the connector, and does not follow it to another manual list', async () => {
  const p = (await req('GET', '/api/boot')).providers.find(x => x.id === prov);
  assert.equal('catalogue' in p, false);
  apiOk = false; await req('PATCH', '/api/providers/' + prov, { models: 'opus' });
  assert.deepEqual((await modeles()).ids, ['opus']);
});
