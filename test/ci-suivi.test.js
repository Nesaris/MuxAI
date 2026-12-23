'use strict';
// A release approved in MuxAI: the server follows its GitHub Actions runs as a live pipeline in the conversation,
// without any AI. Green: nothing else runs. Red: the conversation's AI is woken with the failed job and step.
// Against a fake GitHub API whose runs the test moves along.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const JETON_GH = 'gho_jeton-de-github-pour-les-essais', HUB = 'jeton-du-hub-pour-les-essais-0123456789', MOT = 'mot-de-passe-solide-1';
let proc, base, cookie, tmp, conv, appareil, lectures = [];
let RUNS = [], JOBS = {};
const ghApi = http.createServer((rq, rs) => {
  const json = (o, c = 200) => { rs.writeHead(c, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(o)); };
  if (rq.url === '/user') return json({ login: 'octo-example', id: 4242 });
  lectures.push({ url: rq.url, auth: rq.headers.authorization || '' });
  if (rq.url.startsWith('/repos/example-org/demo/actions/runs?')) return json({ workflow_runs: RUNS });
  const m = /^\/repos\/example-org\/demo\/actions\/runs\/(\d+)\/jobs/.exec(rq.url);
  if (m) return json({ jobs: JOBS[m[1]] || [] });
  json({}, 404);
});
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }));
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };
const hub = corps => fetch(base + '/api/hub/validations', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + HUB }, body: JSON.stringify(corps) }).then(r => r.json());
const run = (id, nom, branche, status, conclusion = null) => ({ id, name: nom, head_branch: branche, head_sha: 'abc123', status, conclusion, created_at: new Date().toISOString(), run_started_at: new Date(Date.now() - 30000).toISOString(), updated_at: new Date().toISOString(), html_url: `https://github.com/example-org/demo/actions/runs/${id}` });
const pipeline = contenu => JSON.parse(/```pipeline\n([\s\S]*?)\n```/.exec(contenu)[1]);

const fini = (jeton, id, corps = { code: 0 }) => fetch(base + '/api/device/done', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify({ id, ...corps }) });
function machine(jeton) {
  const a = { jobs: [], stop: false, jeton };
  (async () => {
    while (!a.stop) {
      try {
        const r = await fetch(base + '/api/device/poll', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify({ info: { hostname: 'essai', platform: 'linux x64', version: '7', clis: ['claude 2.0'] } }) });
        const j = await r.json();
        for (const job of j.jobs || []) { a.jobs.push(job); if (job.cmd !== 'claude') fini(jeton, job.id, { error: 'not here' }); }
      } catch { await new Promise(r => setTimeout(r, 100)); }
    }
  })();
  return a;
}
// The conversation's AI asks for the publication (hub-agent publish seen in its tool calls), then ends its reply.
async function demander(titre) {
  fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Publie ' + titre, providerId: appareil.prov.id }) }).catch(() => {});
  const job = await attendre(() => appareil.jobs.find(j => j.cmd === 'claude' && j.input && j.input.includes('Publie ' + titre)));
  assert.ok(job, 'la réponse tourne sur la machine');
  const ligne = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'sudo hub-agent publish ~/projets/demo' } }] } }) + '\n';
  await fetch(base + '/api/device/out', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + appareil.jeton }, body: JSON.stringify({ id: job.id, data: ligne }) });
  await new Promise(x => setTimeout(x, 200));
  await fini(appareil.jeton, job.id);
  assert.ok(await attendre(async () => !(await req('GET', `/api/conversations/${conv.id}`)).corps.conv.running));
  const v = await hub({ compte: 'admin', titre, details: '1 commit' });
  assert.equal((await req('GET', '/api/validations')).corps.find(x => x.id === v.id).convId, conv.id);
  return v;
}

before(async () => {
  await new Promise(r => ghApi.listen(0, '127.0.0.1', r));
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-ci-'));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: path.join(tmp, 'data'), MUXAI_KEY: 'cle-maitresse-des-essais-0123456789',
    MUXAI_HUB_TOKEN: HUB, MUXAI_GITHUB_API: `http://127.0.0.1:${ghApi.address().port}`, MUXAI_CI_PAS_MS: '150', MUXAI_CI_CALME_MS: '400' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: MOT }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.equal((await req('POST', '/api/github', { token: JETON_GH })).code, 200);
  assert.equal((await req('PATCH', '/api/github', { orgs: ['example-org'], repos: [] })).code, 200);
  const d = (await req('POST', '/api/devices', { name: 'Poste-A' })).corps;
  appareil = machine(d.token);
  appareil.prov = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude Code Poste-A', deviceId: d.id })).corps;
  assert.ok(await attendre(async () => (await req('GET', '/api/devices')).corps.find(x => x.id === d.id && x.online)));
  conv = (await req('POST', '/api/conversations', {})).corps;
});
after(() => { appareil && (appareil.stop = true); proc?.kill('SIGKILL'); ghApi.close(); });

test('CI verte : suivie en direct dans la conversation, sans réveiller l’IA', async () => {
  RUNS = [run(1, 'verification', 'main', 'completed', 'success')]; RUNS[0].head_sha = 'ancien';   // an older run: ignored
  const v = await demander('Publish Demo v1.2.3 to github.com/example-org/demo');
  const avant = appareil.jobs.length;
  await req('POST', '/api/validations/' + v.id, { decision: 'ok' });
  const ci = () => req('GET', `/api/conversations/${conv.id}/ci`).then(r => r.corps);
  const debut = await ci();
  assert.equal(debut.suivi, true);
  assert.equal((await req('GET', `/api/conversations/${conv.id}`)).corps.conv.ci, true);
  let p = pipeline(debut.message.content);
  assert.equal(p.title, 'CI Demo v1.2.3');
  assert.deepEqual(p.stages.map(s => s.status), ['queued'], 'en attente de l’envoi');
  // The publishing machine pushes: the branch and the tag start their runs.
  RUNS = [run(11, 'verification', 'main', 'in_progress'), run(12, 'publish', 'v1.2.3', 'queued'), ...RUNS];
  JOBS = { 11: [{ name: 'tests', status: 'in_progress', steps: [] }] };
  const enCours = await attendre(async () => { const x = await ci(); return x.message && /running/.test(x.message.content) && x; });
  assert.ok(enCours, 'les étapes apparaissent');
  p = pipeline(enCours.message.content);
  assert.deepEqual(p.stages.map(s => s.name), ['verification · main', 'publish · v1.2.3']);
  assert.deepEqual(p.stages[0].jobs, [{ name: 'tests', status: 'running' }]);
  assert.equal(p.url, 'https://github.com/example-org/demo/actions/runs/12');
  RUNS = [run(11, 'verification', 'main', 'completed', 'success'), run(12, 'publish', 'v1.2.3', 'completed', 'success'), RUNS[2]];
  JOBS = { 11: [{ name: 'tests', status: 'completed', conclusion: 'success' }], 12: [{ name: 'image', status: 'completed', conclusion: 'success' }] };
  assert.ok(await attendre(async () => !(await ci()).suivi), 'fini');
  const m = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages.find(x => x.ci);
  assert.match(m.content, /^✅ Demo v1\.2\.3 is published: the CI passed\./);
  assert.deepEqual(pipeline(m.content).stages.map(s => s.status), ['success', 'success']);
  assert.ok(lectures.length && lectures.every(l => l.auth === 'Bearer ' + JETON_GH), 'le jeton de MuxAI pour son organisation');
  await new Promise(x => setTimeout(x, 600));
  assert.equal(appareil.jobs.length, avant, 'aucune IA relancée');
  assert.deepEqual((await req('GET', `/api/conversations/${conv.id}`)).corps.conv.attente, []);
});

test('CI rouge : l’IA de la conversation est réveillée avec le job et l’étape en échec', async () => {
  RUNS = [];
  const v = await demander('Publish Demo v1.2.4 to github.com/example-org/demo');
  await req('POST', '/api/validations/' + v.id, { decision: 'ok' });
  RUNS = [run(21, 'verification', 'main', 'completed', 'success'), run(22, 'publish', 'v1.2.4', 'completed', 'failure')];
  JOBS = { 22: [{ name: 'image', status: 'completed', conclusion: 'failure', steps: [{ name: 'Checkout', conclusion: 'success' }, { name: 'Build', conclusion: 'failure' }] }] };
  const job = await attendre(() => appareil.jobs.find(j => j.cmd === 'claude' && /The CI of Demo v1\.2\.4 failed/.test(j.input || '')), 10000);
  assert.ok(job, 'l’IA reprend');
  assert.match(job.input, /publish → image → Build \(https:\/\/github\.com\/example-org\/demo\/actions\/runs\/22\)/);
  const m = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages.filter(x => x.ci).at(-1);
  assert.match(m.content, /^❌ Demo v1\.2\.4: the CI failed \(publish → image → Build\)/);
  assert.equal(pipeline(m.content).stages[1].jobs[0].status, 'failed');
  await fini(appareil.jeton, job.id);
  assert.ok(await attendre(async () => !(await req('GET', `/api/conversations/${conv.id}`)).corps.conv.running));
});

test('two releases approved in a row: both pipelines are followed to the end', async () => {
  RUNS = [];
  const v1 = await demander('Publish Demo v1.3.0 to github.com/example-org/demo'), v2 = await demander('Publish Demo v1.3.1 to github.com/example-org/demo');
  for (const v of [v1, v2]) await req('POST', '/api/validations/' + v.id, { decision: 'ok' });
  const ci = () => req('GET', `/api/conversations/${conv.id}/ci`).then(r => r.corps), fin = ref => `Demo ${ref} is published`;
  assert.deepEqual((await ci()).messages.slice(-2).map(m => pipeline(m.content).title), ['CI Demo v1.3.0', 'CI Demo v1.3.1']);
  RUNS = [{ ...run(31, 'publish', 'v1.3.0', 'completed', 'success'), head_sha: 'sha0' }, { ...run(32, 'publish', 'v1.3.1', 'completed', 'success'), head_sha: 'sha1' }];
  assert.ok(await attendre(async () => !(await ci()).suivi), 'both ended');
  const m = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages.filter(x => x.ci).slice(-2).map(x => x.content);
  assert.ok(m[0].includes(fin('v1.3.0'))); assert.ok(m[1].includes(fin('v1.3.1')));
});

test('titre sans dépôt : rien n’est suivi, la conversation reprend comme avant', async () => {
  const v = await demander('Publish Demo v1.2.5');
  await req('POST', '/api/validations/' + v.id, { decision: 'ok' });
  assert.equal((await req('GET', `/api/conversations/${conv.id}/ci`)).corps.suivi, false);
});
