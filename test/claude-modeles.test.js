'use strict';
// Claude Code signed in on its own machine (no token in MuxAI): the CLI there gives the models, with their versions.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..'), dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-claude-'));
const RECENT = [
  { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: 'Use the default model' },
  { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus', description: 'Opus 5.5 · Everyday tasks' },
  { value: 'opus[1m]', resolvedModel: 'claude-opus-5-5[1m]', displayName: 'Opus (1M)', description: 'Opus 5.5 · Long sessions' },
  { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku', description: 'Haiku 5.5 · Fastest' },
];
const ANCIEN = [{ value: 'default', displayName: 'Default', description: 'x' }, { value: 'sonnet', displayName: 'Sonnet', description: 'Sonnet 5.5 · Routine tasks' }];
let proc, base, cookie, stop = false, device, liste = RECENT; const jobs = [];
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined }).then(r => r.json());
const connecteur = async o => (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude', deviceId: device.id, ...o })).id;
const modeles = async id => (await req('GET', `/api/providers/${id}/models?fresh=1`)).models.filter(m => m.id).map(m => [m.id, m.label, m.family]);

before(async () => {
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MUXAI_DATA: dossier }, stdio: ['ignore', 'pipe', 'inherit'] });
  base = await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; const m = /écoute sur (http:\/\/[\d.]+:\d+)/.exec(s); if (m) setTimeout(() => ok(m[1]), 150); }); proc.on('exit', c => ko(new Error('exit ' + c))); });
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  device = await req('POST', '/api/devices', { name: 'Poste-A' });
  const poster = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + device.token }, body: JSON.stringify(corps) });
  (async () => {
    while (!stop) try {
      const j = await (await poster('/api/device/poll', { info: { hostname: 'essai', platform: 'linux x64', version: '13', clis: ['claude 2.1'] } })).json();
      for (const job of j.jobs || []) {
        jobs.push(job);
        const data = job.args[0] === '--version' ? '2.1.0 (Claude Code)\n' : liste ? JSON.stringify({ type: 'control_response', response: { subtype: 'success', response: { models: liste } } }) + '\n' : 'nothing\n';
        await poster('/api/device/out', { id: job.id, data }); await poster('/api/device/done', { id: job.id, code: 0, err: '' });
      }
    } catch { await new Promise(r => setTimeout(r, 100)); }
  })();
  for (let i = 0; i < 100 && !(await req('GET', '/api/devices')).some(x => x.online); i++) await new Promise(r => setTimeout(r, 50));
});
// The server still writes on its way out: its folder goes only once it has ended.
const arrete = p => new Promise(ok => { if (!p || p.exitCode !== null || p.signalCode) return ok(); p.once('exit', ok); p.kill('SIGKILL'); });
after(async () => { stop = true; await arrete(proc); fs.rmSync(dossier, { recursive: true, force: true }); });

const ATTENDU = [['claude-opus-5-5', 'Opus 5.5', 'Opus'], ['claude-opus-5-5[1m]', 'Opus 5.5 (1M)', 'Opus'], ['claude-haiku-5-5', 'Haiku 5.5', 'Haiku']];

test('The machine gives the exact models, without a prompt; bare family names in the connector do not hide them', async () => {
  const id = await connecteur({ models: 'opus\nsonnet\nhaiku' });
  assert.deepEqual(await modeles(id), ATTENDU);
  const j = jobs.find(x => x.args.includes('stream-json'));
  assert.deepEqual(JSON.parse(j.input).request, { subtype: 'initialize' }); assert.equal(j.input.trim().split('\n').length, 1);
  // The CLI says nothing next time: the last known list stays.
  liste = null; assert.deepEqual(await modeles(id), ATTENDU); liste = RECENT;
});

test('An older CLI: the version comes from its description', async () => {
  liste = ANCIEN; assert.deepEqual(await modeles(await connecteur({})), [['sonnet', 'Sonnet 5.5', 'Sonnet']]); liste = RECENT;
});

test('Exact models written by hand are left as they are, and an exact model chosen in a conversation stays in the menu', async () => {
  assert.deepEqual((await modeles(await connecteur({ models: 'claude-sonnet-5-5' }))).map(m => m[1]), ['Sonnet 5.5']);
  const id = await connecteur({}), c = await req('POST', '/api/conversations', {});
  await req('PATCH', '/api/conversations/' + (c.id || c.conv.id), { providerId: id, model: 'claude-opus-5-6' });
  assert.deepEqual((await modeles(id)).map(m => m[1]), ['Opus 5.6', 'Opus 5.5', 'Opus 5.5 (1M)', 'Haiku 5.5']);
});

test('No list at all: plain family names, never "latest version"', async () => {
  liste = null; assert.deepEqual((await modeles(await connecteur({}))).map(m => m[1]), ['Fable', 'Opus', 'Sonnet', 'Haiku']); liste = RECENT;
});
