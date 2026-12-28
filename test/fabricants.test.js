'use strict';
// Ollama models grouped by maker, and the CLIs of a device that stay listed when one check misses them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');

test('makers of the models, and a CLI missed once', { timeout: 40000 }, async t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-fab-'));
  const demandes = [];
  const ia = http.createServer(async (q, r) => {
    let b = ''; for await (const d of q) b += d;
    r.setHeader('content-type', 'application/json');
    if (q.url === '/api/show') {
      const { model } = JSON.parse(b); demandes.push(model);
      const d = { 'cortex-9b:latest': { family: 'qwen35' }, 'house:latest': { family: 'llama', parent_model: 'gemma3:4b' }, 'plain:latest': { family: 'llama' } }[model];
      if (!d) { r.statusCode = 404; return r.end('{}'); }
      return r.end(JSON.stringify({ details: d }));
    }
    r.end(JSON.stringify({ models: ['qwen3.8:9b', 'gemma3:4b', 'cortex-9b:latest', 'house:latest', 'plain:latest', 'gone:latest'].map(name => ({ name })) }));
  });
  await new Promise(ok => ia.listen(0, '127.0.0.1', ok));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MUXAI_DATA: data }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => { ia.close(); ia.closeAllConnections(); const fin = new Promise(ok => srv.once('exit', ok)); srv.kill(); await fin; fs.rmSync(data, { recursive: true, force: true }); });
  const base = await new Promise(ok => { let s = ''; srv.stdout.on('data', d => { s += d; const m = /http:\/\/[^\s]*:(\d+)/.exec(s); if (m) ok('http://127.0.0.1:' + m[1]); }); });
  let cookie = '';
  const api = async (method, url, body, h = {}) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Origin: base, Cookie: cookie, ...h }, body: body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j;
  };
  await api('POST', '/api/auth/register', { name: 'demo', password: 'long-test-password-1' });
  const p = await api('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: `http://127.0.0.1:${ia.address().port}` });
  const l = await api('GET', `/api/providers/${p.id}/models`);
  assert.deepEqual(Object.fromEntries(l.models.map(m => [m.id, m.maker])), { 'qwen3.8:9b': 'Qwen', 'gemma3:4b': 'Gemma', 'cortex-9b:latest': 'Qwen', 'house:latest': 'Gemma', 'plain:latest': 'Autres', 'gone:latest': 'Autres' });
  assert.equal(l.models.find(m => m.id === 'cortex-9b:latest').brand, 'qwen');
  assert.ok(!demandes.includes('qwen3.8:9b'), 'a name that tells its maker is not asked about');

  const d = await api('POST', '/api/devices', { name: 'laptop' });
  const jeton = d.token || (d.device || {}).token || /[a-f0-9]{40,}/.exec(JSON.stringify(d))[0];
  const dire = clis => { const ac = new AbortController(); setTimeout(() => ac.abort(), 400); return fetch(base + '/api/device/poll', { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify({ info: { hostname: 'x', platform: 'linux', version: '13', clis } }) }).catch(() => {}); };
  await dire(['claude 2.1', 'codex 0.179']); await dire(['claude 2.2']);
  assert.deepEqual((await api('GET', '/api/devices'))[0].info.clis, ['claude 2.2', 'codex 0.179']);
});
