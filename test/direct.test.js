'use strict';
// A reply in progress comes with its conversation: a page that opens it shows the text without waiting for the stream.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..'), dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-direct-'));
let ia, fin = null, proc, base, cookie;
const appel = (m, chemin, corps, c = cookie) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie: c }, body: corps ? JSON.stringify(corps) : undefined });
const req = async (...a) => (await appel(...a)).json();
const attendre = async f => { for (let i = 0; i < 160; i++) { const x = await f(); if (x) return x; await new Promise(r => setTimeout(r, 50)); } return null; };

before(async () => {
  ia = http.createServer((q, r) => {
    if (q.method === 'GET') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ data: [{ id: 'essai' }] })); }
    q.resume(); r.writeHead(200, { 'Content-Type': 'text/event-stream' });
    r.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Already written' } }] }) + '\n\n');
    fin = () => r.end('data: [DONE]\n\n');
  });
  await new Promise(ok => ia.listen(0, '127.0.0.1', ok));
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MUXAI_DATA: dossier }, stdio: ['ignore', 'pipe', 'inherit'] });
  base = await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; const m = /écoute sur (http:\/\/[\d.]+:\d+)/.exec(s); if (m) setTimeout(() => ok(m[1]), 150); }); proc.on('exit', c => ko(new Error('exit ' + c))); });
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
// The server still writes on its way out: its folder goes only once it has ended.
const arrete = p => new Promise(ok => { if (!p || p.exitCode !== null || p.signalCode) return ok(); p.once('exit', ok); p.kill('SIGKILL'); });
after(async () => { await arrete(proc); ia?.closeAllConnections(); ia?.close(); fs.rmSync(dossier, { recursive: true, force: true }); });

test('The conversation carries the reply being written, only while it runs and only for its owner', async () => {
  const p = await req('POST', '/api/providers', { type: 'openai', name: 'Essai', baseUrl: `http://127.0.0.1:${ia.address().port}/v1` });
  const c = await req('POST', '/api/conversations', {}), id = c.id || c.conv.id;
  const flux = await appel('POST', `/api/conversations/${id}/messages`, { content: 'Hello', providerId: p.id, model: 'essai' });
  const j = await attendre(async () => { const x = await req('GET', '/api/conversations/' + id); return x.direct && x.direct.text && x; });
  assert.ok(j, 'reply in progress sent with the conversation');
  assert.equal(j.direct.text, 'Already written'); assert.equal(j.conv.running, true);
  assert.ok(j.direct.maintenant >= j.direct.debut); assert.ok(j.direct.head.providerName);
  assert.equal((await appel('GET', '/api/conversations/' + id, null, '')).status, 401);
  fin(); await flux.text();
  const f = await req('GET', '/api/conversations/' + id);
  assert.equal('direct' in f, false); assert.equal(f.messages.at(-1).content, 'Already written');
});
