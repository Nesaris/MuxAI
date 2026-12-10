'use strict';
// Publishing for the AIs (muxai-push asks, the owner decides, the server pushes), the token kept away from every AI
// process, the machine kept per conversation and project, no fallback to another machine, the server's CLI kept to
// internal tasks. Against a fake GitHub (API) and local bare repositories standing in for github.com.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const PUSH = path.join(racine, 'agent', 'muxai-push.js');
const JETON_GH = 'gho_jeton-de-github-pour-les-essais';
const MOT = 'mot-de-passe-solide-1';
const AUTEUR = { GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.org', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.org' };

let proc, base, cookie, data, tmp, gh, travail, vm, mac, projet, conv, ticket;
const ghApi = http.createServer((rq, rs) => {
  const json = (o, c = 200) => { rs.writeHead(c, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(o)); };
  if (rq.url === '/user') return rq.headers.authorization === 'Bearer ' + JETON_GH ? json({ login: 'octo-example', id: 4242 }) : json({ message: 'Bad credentials' }, 401);
  json({}, 404);
});
const req = (m, chemin, corps, extra = {}) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie, ...extra }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }));
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, ...AUTEUR } }).trim();
// Run asynchronously: the test's own connections to the server keep being served meanwhile.
const pousser = (...args) => new Promise(ok => {
  const ch = spawn(process.execPath, [PUSH, ...args], { cwd: travail, env: { ...process.env, ...AUTEUR, MUXAI_SERVER: base, MUXAI_PUSH_URL: base, MUXAI_PUSH_TICKET: ticket, MUXAI_PUSH_WAIT: '1' } });
  let out = ''; ch.stdout.on('data', d => { out += d; }); ch.stderr.on('data', d => { out += d; });
  ch.on('close', code => ok({ code, out: out.trim() }));
});
const surGithub = () => git(path.join(gh, 'example-org', 'demo.git'), 'log', '--format=%s', 'main').split('\n');
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };

// A linked machine played by the test: it long-polls the server and keeps the jobs it is given (never answering them,
// so the run of the conversation, and its publish ticket, stay alive).
function appareil(jeton) {
  const a = { jobs: [], stop: false, jeton };
  (async () => {
    while (!a.stop) {
      try {
        const r = await fetch(base + '/api/device/poll', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify({ info: { hostname: 'essai', platform: 'linux x64', version: '7', clis: ['claude 2.0'] } }) });
        const j = await r.json();
        for (const job of j.jobs || []) { a.jobs.push(job); if (job.cmd) fetch(base + '/api/device/out', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify({ id: job.id, data: '' }) }); }
      } catch { await new Promise(r => setTimeout(r, 100)); }
    }
  })();
  return a;
}

before(async () => {
  await new Promise(r => ghApi.listen(0, '127.0.0.1', r));
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-pub-'));
  data = path.join(tmp, 'data'); gh = path.join(tmp, 'gh'); travail = path.join(tmp, 'travail');
  // « GitHub » : example-org/demo with one commit, and the AI's copy of it on its machine.
  fs.mkdirSync(path.join(gh, 'example-org'), { recursive: true });
  git(tmp, 'init', '-q', '--bare', '-b', 'main', path.join(gh, 'example-org', 'demo.git'));
  git(tmp, 'clone', '-q', path.join(gh, 'example-org', 'demo.git'), travail);
  git(travail, 'checkout', '-q', '-b', 'main');
  fs.writeFileSync(path.join(travail, 'package.json'), '{"name":"demo","version":"1.0.0"}\n');
  fs.writeFileSync(path.join(travail, 'README.md'), '# demo\n');
  git(travail, 'add', '-A'); git(travail, 'commit', '-q', '-m', 'first');
  git(travail, 'push', '-q', 'origin', 'main');
  git(travail, 'remote', 'set-url', 'origin', 'https://github.com/example-org/demo.git');

  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: data, MUXAI_KEY: 'cle-maitresse-des-essais-0123456789',
    MUXAI_HUB_TOKEN: 'jeton-du-hub-pour-les-essais-0123456789', MUXAI_GITHUB_API: `http://127.0.0.1:${ghApi.address().port}`, MUXAI_GITHUB_GIT: gh, MUXAI_GITHUB_CLIENT_SECRET: 'secret-oauth-essai', MUXAI_RELANCE_LU_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: MOT }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.equal((await req('POST', '/api/github', { token: JETON_GH })).code, 200);
  assert.equal((await req('PATCH', '/api/github', { orgs: ['example-org'], repos: [] })).code, 200);

  // Poste-A is linked and online; « Mac » is linked but never connects.
  const d1 = (await req('POST', '/api/devices', { name: 'Poste-A' })).corps, d2 = (await req('POST', '/api/devices', { name: 'Mac' })).corps;
  vm = { appareil: appareil(d1.token), prov: (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude Code Poste-A', deviceId: d1.id })).corps };
  mac = { jeton: d2.token, prov: (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude Code Mac', deviceId: d2.id })).corps };
  assert.ok(await attendre(async () => (await req('GET', '/api/devices')).corps.find(x => x.id === d1.id && x.online)), 'Poste-A en ligne');
  projet = (await req('POST', '/api/projects', { name: 'demo', repo: 'example-org/demo' })).corps;
  conv = (await req('POST', '/api/conversations', { projectId: projet.id })).corps;
  // A message to Poste-A: its job carries the publish ticket of this run, and nothing else of the server's.
  fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Publie le travail', providerId: vm.prov.id }) }).catch(() => {});
  const job = await attendre(() => vm.appareil.jobs.find(j => j.cmd === 'claude' && /Publie le travail/.test(j.input || '')));
  assert.ok(job, 'la tâche arrive sur Poste-A');
  ticket = job.env.MUXAI_PUSH_TICKET;
  assert.match(ticket, /^mxp_[\w-]{30,}$/);
  vm.job = job;
});
after(() => { vm && (vm.appareil.stop = true); proc?.kill('SIGKILL'); ghApi.close(); });

test('la tâche d’une IA ne porte ni le jeton GitHub ni un secret du serveur, et lui apprend muxai-push', () => {
  const texte = JSON.stringify(vm.job);
  for (const secret of [JETON_GH, 'cle-maitresse', 'jeton-du-hub', 'secret-oauth']) assert.ok(!texte.includes(secret), secret);
  assert.deepEqual(Object.keys(vm.job.env).sort(), ['MUXAI_PUSH_TICKET']);
  const prompt = vm.job.args[vm.job.args.indexOf('--append-system-prompt') + 1];
  assert.match(prompt, /muxai-push "commit message"/);
  assert.match(prompt, /Never run git push/);
  assert.match(prompt, /never wait or poll/, 'une IA ne tourne pas en boucle en attendant le propriétaire');
});

test('demande de la machine de publication : rattachée à la conversation dont l’IA travaille sur un appareil', async () => {
  const hub = corps => fetch(base + '/api/hub/validations', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jeton-du-hub-pour-les-essais-0123456789' }, body: JSON.stringify(corps) }).then(r => r.json());
  assert.equal((await req('GET', `/api/conversations/${conv.id}`)).corps.conv.running, true, 'la réponse de la conversation tourne sur Poste-A');
  const r = await hub({ compte: 'admin', titre: 'Publish Demo v1.2.3', details: '1 commit' });
  const v = (await req('GET', '/api/validations')).corps.find(x => x.id === r.id);
  assert.equal(v.convId, conv.id, 'affichée dans cette conversation seulement, avec le point orange dans la liste');
  // Another conversation starts on the machine afterwards: the request still goes to the one whose AI ran hub-agent publish.
  const autre = (await req('POST', '/api/conversations', {})).corps;
  fetch(base + `/api/conversations/${autre.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Autre tâche', providerId: vm.prov.id }) }).catch(() => {});
  assert.ok(await attendre(() => vm.appareil.jobs.find(j => j.cmd === 'claude' && /Autre tâche/.test(j.input || ''))), 'la deuxième conversation tourne aussi sur Poste-A');
  const ligne = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'cd ~/projets/demo && sudo hub-agent publish ~/projets/demo' } }] } }) + '\n';
  await fetch(base + '/api/device/out', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + vm.appareil.jeton }, body: JSON.stringify({ id: vm.job.id, data: ligne }) });
  await new Promise(x => setTimeout(x, 200));
  const r2 = await hub({ compte: 'admin', titre: 'Publish Demo v1.2.4', details: '1 commit' });
  assert.equal((await req('GET', '/api/validations')).corps.find(x => x.id === r2.id).convId, conv.id, 'la conversation qui a lancé la publication, pas la dernière démarrée');
  const r3 = await hub({ compte: 'admin', titre: 'Publish Demo v1.2.5', details: '1 commit' });
  assert.equal((await req('GET', '/api/validations')).corps.find(x => x.id === r3.id).convId, autre.id, 'sans commande vue : la dernière démarrée sur une machine');
  for (const x of [r2, r3]) await req('POST', '/api/validations/' + x.id, { decision: 'non' });
  await req('POST', `/api/conversations/${autre.id}/stop`);
  await req('POST', '/api/validations/' + r.id, { decision: 'ok' });
  const enFile = async () => (await req('GET', `/api/conversations/${conv.id}`)).corps.conv.attente;
  assert.deepEqual(await enFile(), [], 'pas tout de suite : la machine de publication doit d’abord lire la réponse et pousser');
  const lu = await fetch(base + '/api/hub/validations/' + r.id, { headers: { Authorization: 'Bearer jeton-du-hub-pour-les-essais-0123456789' } }).then(x => x.json());
  assert.equal(lu.statut, 'validee');
  const f = await attendre(async () => (await enFile()).find(x => x.texte === 'Approved: Publish Demo v1.2.3. Continue.'), 10000);
  assert.ok(f, 'la conversation reprend seule, comme « Continuer » (en file tant que la réponse tourne)');
  await req('DELETE', `/api/conversations/${conv.id}/attente/${f.id}`);
});

test('push refusé sans validation : rien ne part tant que le propriétaire n’a pas répondu, ni après un refus', async () => {
  fs.writeFileSync(path.join(travail, 'a.txt'), 'un\n');
  const r = await pousser('feat: a');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /end your turn now, do not wait or check again\.$/, 'après une minute, l’IA rend la main au lieu d’attendre (zéro jeton)');
  const id = /^request ([a-f0-9]{16}) sent/.exec(r.out)?.[1];
  assert.ok(id, r.out);
  assert.equal(r.out.split('\n').length, 1, 'une seule ligne');
  assert.deepEqual(surGithub(), ['first'], 'rien sur GitHub sans accord');
  const v = (await req('GET', '/api/validations')).corps.find(x => x.id === id);
  assert.equal(v.statut, 'attente'); assert.equal(v.sensible, false);
  assert.equal(v.convId, conv.id, 'la demande appartient à la conversation qui l’a faite');
  assert.equal(v.titre, 'Push example-org/demo@main · v1.0.0');
  assert.match(v.details, /1 commit:\n• [0-9a-f]+ feat: a/);
  assert.match(v.details, /Changes: 1 file, \+1 −0/);
  assert.match(v.details, /Asked by Claude Code Poste-A on Poste-A/);
  assert.equal((await req('POST', '/api/validations/' + id, { decision: 'non' })).corps.statut, 'refusee');
  const w = await pousser('--wait', id);
  assert.equal(w.code, 1); assert.match(w.out, /^refused by the owner: nothing was pushed$/);
  assert.deepEqual(surGithub(), ['first']);
  assert.equal((await req('POST', '/api/validations/' + id, { decision: 'ok' })).code, 409, 'un refus est définitif');
  assert.deepEqual(fs.readdirSync(path.join(data, 'pushes')), [], 'la copie de la demande est effacée');
});

test('push validé : c’est le serveur qui pousse, en avance rapide, puis plus rien à pousser', async () => {
  const r = await pousser('feat: a');
  assert.equal(r.code, 0, r.out);
  const id = /^request ([a-f0-9]{16}) sent/.exec(r.out)[1];
  assert.equal((await req('POST', '/api/validations/' + id, { decision: 'ok' })).corps.statut, 'validee');
  const w = await pousser('--wait', id);
  assert.equal(w.code, 0, w.out);
  assert.match(w.out, /^pushed [0-9a-f]{7} \(approved by the owner\)$/);
  assert.deepEqual(surGithub(), ['feat: a', 'first']);
  git(travail, 'update-ref', 'refs/remotes/origin/main', 'main');
  assert.match((await pousser('rien')).out, /^nothing to push/);
});

test('push sensible (fichier supprimé, workflow CI) : jamais un simple bouton, le code Telegram est exigé', async () => {
  fs.rmSync(path.join(travail, 'README.md'));
  let r = await pousser('chore: remove readme');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /sensitive publish \(1 file\(s\) deleted: README\.md\) needs a Telegram account/);
  git(travail, 'reset', '-q', '--hard', 'origin/main');
  fs.mkdirSync(path.join(travail, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(travail, '.github', 'workflows', 'ci.yml'), 'on: push\n');
  r = await pousser('ci: add');
  assert.match(r.out, /CI workflows changed: \.github\/workflows\/ci\.yml/);
  git(travail, 'reset', '-q', '--hard', 'origin/main');
  assert.deepEqual(surGithub(), ['feat: a', 'first']);
  assert.ok(!(await req('GET', '/api/validations')).corps.some(v => v.sensible && v.statut === 'attente'));
});

test('ticket de publication : faux ou absent refusé, dépôt non ouvert refusé, secret jamais publié', async () => {
  const api = (m, chemin, corps, t) => fetch(base + chemin, { method: m, headers: { ...(t ? { Authorization: 'Bearer ' + t } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined }).then(async r => ({ code: r.status, corps: await r.json() }));
  assert.equal((await api('POST', '/api/push', { repo: 'example-org/demo', branch: 'main', bundle: 'eA==' })).code, 401);
  assert.equal((await api('POST', '/api/push', { repo: 'example-org/demo', branch: 'main', bundle: 'eA==' }, 'mxp_' + 'x'.repeat(32))).code, 401);
  assert.equal((await api('GET', '/api/push/0123456789abcdef', null, cookie)).code, 401, 'une session ne remplace pas le ticket');
  const r = await api('POST', '/api/push', { repo: 'autre-org/x', branch: 'main', bundle: Buffer.alloc(40).toString('base64') }, ticket);
  assert.equal(r.code, 403); assert.match(r.corps.error, /not opened to the AIs/);
  fs.writeFileSync(path.join(travail, '.env'), 'TOKEN=abc');
  assert.match((await pousser('secret')).out, /refused: \.env looks like a secret/);
  fs.rmSync(path.join(travail, '.env'));
});

test('jeton illisible depuis un processus d’IA, git push direct impossible : Claude Code du serveur sans outils ni secrets', async () => {
  const sortie = path.join(tmp, 'ia.json'), faux = path.join(tmp, 'faux-claude.js');
  fs.writeFileSync(faux, `#!${process.execPath}
const fs = require('fs'), { execFileSync } = require('child_process'), path = require('path');
const lire = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const g = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const data = ${JSON.stringify(data)};
fs.writeFileSync(process.env.SORTIE, JSON.stringify({ env: process.env, args: process.argv.slice(2), cwd: process.cwd(),
  fichiers: fs.readdirSync(data), github: lire(path.join(data, 'github.json')), base: lire(path.join(data, 'db.json')),
  helper: g('config', '--get-urlmatch', 'credential.helper', 'https://github.com/example-org/demo'), entete: g('config', '--get-urlmatch', 'http.extraheader', 'https://github.com/example-org/demo') }));
process.stdout.write(JSON.stringify({ type: 'result', result: 'OK' }) + '\\n');
`, { mode: 0o755 });
  const p = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude Code serveur', command: faux, env: 'SORTIE=' + sortie, extraArgs: '--dangerously-skip-permissions', permissionMode: 'bypassPermissions' })).corps;
  const c = await req('POST', `/api/providers/${p.id}/check`);
  assert.equal(c.corps.ok, true, JSON.stringify(c.corps));
  const vu = JSON.parse(fs.readFileSync(sortie, 'utf8'));
  const tout = JSON.stringify(vu.env);
  for (const secret of [JETON_GH, 'cle-maitresse', 'jeton-du-hub', 'secret-oauth']) assert.ok(!tout.includes(secret), secret);
  for (const k of ['MUXAI_GH_FILE', 'MUXAI_KEY', 'MUXAI_HUB_TOKEN', 'MUXAI_GITHUB_CLIENT_SECRET', 'GIT_CONFIG_COUNT']) assert.ok(!(k in vu.env), k);
  assert.ok(!vu.fichiers.includes('github.json') && !vu.github, 'aucune copie du jeton sur le disque');
  assert.ok(vu.base && !vu.base.includes(JETON_GH), 'la base est scellée');
  assert.equal(vu.helper, ''); assert.equal(vu.entete, '', 'aucun moyen de s’authentifier auprès de GitHub');
  assert.deepEqual(vu.args.slice(vu.args.indexOf('--tools'), vu.args.indexOf('--tools') + 2), ['--tools', '']);
  assert.ok(vu.args.includes('--strict-mcp-config'));
  assert.ok(!vu.args.some(a => /dangerously|bypassPermissions|permission-mode/.test(a)), vu.args.join(' '));
  assert.equal(vu.cwd, path.join(data, 'interne'));
  // On the linked machine, the agent hands the CLI muxai-push and the server address, never its own token.
  const agent = fs.readFileSync(path.join(racine, 'agent', 'muxai-agent.js'), 'utf8');
  assert.match(agent, /delete env\.MUXAI_TOKEN/);
});

test('Claude Code du serveur refusé sur un dépôt, dans une conversation et en contrôle à distance', async () => {
  const p = (await req('GET', '/api/boot')).corps.providers.find(x => x.name === 'Claude Code serveur');
  assert.equal(p.interne, true);
  const c = (await req('POST', '/api/conversations', { projectId: projet.id })).corps;
  const r = await req('POST', `/api/conversations/${c.id}/messages`, { content: 'travaille sur le dépôt', providerId: p.id });
  assert.equal(r.code, 403); assert.match(r.corps.error, /only do internal tasks: pick a linked machine/);
  assert.equal((await req('PATCH', `/api/conversations/${c.id}`, { providerId: p.id })).code, 403);
  assert.equal((await req('POST', `/api/providers/${p.id}/remote`, { cwd: travail })).code, 403);
  assert.equal((await req('POST', '/api/projects', { name: 'x', providerId: p.id })).corps.providerId, '');
});

test('machine retenue par conversation et par projet : la suivante du projet démarre sur Poste-A', async () => {
  const c = (await req('POST', '/api/conversations', { projectId: projet.id })).corps;
  assert.equal(c.providerId, vm.prov.id, 'le projet était déjà sur Poste-A');
  const autre = (await req('POST', '/api/projects', { name: 'autre' })).corps;
  const c2 = (await req('POST', '/api/conversations', { projectId: autre.id })).corps;
  assert.equal(c2.providerId, null);
  assert.equal((await req('PATCH', `/api/conversations/${c2.id}`, { providerId: mac.prov.id, model: 'opus' })).corps.providerId, mac.prov.id);
  assert.equal((await req('GET', `/api/conversations/${c2.id}`)).corps.conv.providerId, mac.prov.id);
  const p = (await req('GET', '/api/boot')).corps.projects.find(x => x.id === autre.id);
  assert.equal(p.providerId, mac.prov.id); assert.equal(p.model, 'opus');
  const c3 = (await req('POST', '/api/conversations', { projectId: autre.id })).corps;
  assert.equal(c3.providerId, mac.prov.id); assert.equal(c3.model, 'opus');
});

test('machine hors ligne : MuxAI le dit et attend, rien ne part sur une autre machine, puis tout part à son retour', async () => {
  const c = (await req('POST', '/api/conversations', {})).corps;
  const avant = vm.appareil.jobs.length;
  const r = await req('POST', `/api/conversations/${c.id}/messages`, { content: 'Message pour le Mac', providerId: mac.prov.id });
  assert.equal(r.code, 200);
  assert.equal(r.corps.horsLigne, 'Mac'); assert.equal(r.corps.running, false);
  assert.equal(r.corps.attente.length, 1);
  await new Promise(x => setTimeout(x, 300));
  assert.ok(!vm.appareil.jobs.slice(avant).some(j => /Message pour le Mac/.test(j.input || '')), 'jamais sur Poste-A');
  assert.equal((await req('GET', `/api/conversations/${c.id}`)).corps.conv.horsLigne, 'Mac');
  const m = appareil(mac.jeton);
  try {
    const job = await attendre(() => m.jobs.find(j => /Message pour le Mac/.test(j.input || '')));
    assert.ok(job, 'parti sur le Mac dès son retour');
    const v = (await req('GET', `/api/conversations/${c.id}`)).corps;
    assert.equal(v.conv.running, true); assert.equal(v.conv.horsLigne, ''); assert.equal(v.conv.attente.length, 0);
  } finally { m.stop = true; }
});

test('effort : gardé par conversation et par projet, passé à Claude Code, valeur inconnue ignorée', async () => {
  const c = (await req('POST', '/api/conversations', { projectId: projet.id })).corps;
  assert.equal(c.effort, '', 'Auto par défaut');
  assert.equal((await req('PATCH', `/api/conversations/${c.id}`, { effort: 'medium' })).corps.effort, 'medium');
  assert.equal((await req('GET', '/api/boot')).corps.projects.find(x => x.id === projet.id).effort, 'medium');
  assert.equal((await req('POST', '/api/conversations', { projectId: projet.id })).corps.effort, 'medium', 'la suivante du projet aussi');
  assert.equal((await req('PATCH', `/api/conversations/${c.id}`, { effort: 'ultra; rm -rf /' })).corps.effort, '', 'seules les cinq valeurs passent');
  await req('PATCH', `/api/conversations/${c.id}`, { effort: 'max' });
  fetch(base + `/api/conversations/${c.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Réfléchis fort', providerId: vm.prov.id }) }).catch(() => {});
  const job = await attendre(() => vm.appareil.jobs.find(j => j.cmd === 'claude' && /Réfléchis fort/.test(j.input || '')));
  assert.ok(job);
  assert.equal(job.args[job.args.indexOf('--effort') + 1], 'max');
  await req('PATCH', `/api/conversations/${c.id}`, { effort: '' });
  await req('PATCH', `/api/projects/${projet.id}`, { effort: '' });
});

test('Ollama qui agit sur une machine : Claude Code de l’appareil pointé sur Ollama, avec son modèle', async () => {
  const d1 = (await req('GET', '/api/devices')).corps.find(x => x.name === 'Poste-A');
  assert.equal((await req('POST', '/api/providers', { type: 'claude-code', name: 'Ollama', ollama: 'http://192.0.2.10:11434' })).code, 400, 'il faut une machine');
  assert.equal((await req('POST', '/api/providers', { type: 'claude-code', name: 'Ollama', deviceId: d1.id, ollama: 'file:///etc/passwd' })).code, 400);
  assert.equal((await req('POST', '/api/providers', { type: 'claude-code', name: 'Ollama', deviceId: d1.id, ollama: 'http://u:p@192.0.2.10:11434' })).code, 400, 'pas d’identifiants dans l’adresse');
  const p = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Ollama', deviceId: d1.id, ollama: 'http://192.0.2.10:11434/', models: 'qwen3.8:9b', adminOnly: true })).corps;
  assert.equal(p.ollama, 'http://192.0.2.10:11434');
  const c = (await req('POST', '/api/conversations', {})).corps;
  await req('PATCH', `/api/conversations/${c.id}`, { effort: 'high' });
  fetch(base + `/api/conversations/${c.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Liste les fichiers', providerId: p.id }) }).catch(() => {});
  const job = await attendre(() => vm.appareil.jobs.find(j => j.cmd === 'claude' && /Liste les fichiers/.test(j.input || '')));
  assert.ok(job, 'la tâche part sur la machine');
  assert.equal(job.env.ANTHROPIC_BASE_URL, 'http://192.0.2.10:11434');
  assert.equal(job.env.ANTHROPIC_AUTH_TOKEN, 'ollama');
  assert.equal(job.args[job.args.indexOf('--model') + 1], 'qwen3.8:9b', 'le modèle Ollama, jamais un alias Anthropic');
  assert.ok(!job.args.includes('--effort'), 'pas d’effort pour un modèle Ollama');
});


test('agents : le hook demande au propriétaire (oui une fois, toujours dans la conversation, non), et bloque au moindre doute', async () => {
  const c = (await req('POST', '/api/conversations', { projectId: projet.id })).corps;
  fetch(base + `/api/conversations/${c.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Audit avec agents', providerId: vm.prov.id }) }).catch(() => {});
  const job = await attendre(() => vm.appareil.jobs.find(j => j.cmd === 'claude' && /Audit avec agents/.test(j.input || '')));
  assert.ok(job);
  const reglages = JSON.parse(job.args[job.args.indexOf('--settings') + 1]);
  const pre = reglages.hooks.PreToolUse[0];
  assert.ok(new RegExp(pre.matcher).test('Agent') && new RegExp(pre.matcher).test('Task') && !new RegExp(pre.matcher).test('Bash'));
  assert.equal(pre.hooks[0].command, 'muxai-push --agents');
  const t = job.env.MUXAI_PUSH_TICKET;
  // The hook as Claude Code runs it: the tool call on stdin, exit 0 = go on, 2 = blocked with a reason.
  const hook = (env = {}) => new Promise(ok => {
    const ch = spawn(process.execPath, [PUSH, '--agents'], { cwd: travail, env: { ...process.env, MUXAI_SERVER: base, MUXAI_PUSH_URL: base, MUXAI_PUSH_TICKET: t, MUXAI_AGENTS_WAIT: '20', ...env } });
    let out = ''; ch.stderr.on('data', d => { out += d; });
    ch.stdin.end(JSON.stringify({ tool_name: 'Agent', tool_input: { description: 'Audit the auth code', subagent_type: 'general-purpose' } }));
    ch.on('close', code => ok({ code, out: out.trim() }));
  });
  const enAttente = () => attendre(async () => (await req('GET', '/api/validations')).corps.find(v => v.type === 'agents' && v.statut === 'attente' && v.convId === c.id));
  // Yes, once.
  let h = hook(), v = await enAttente();
  assert.ok(v, 'la demande s’affiche dans la conversation');
  assert.equal(v.ia, 'Claude Code Poste-A'); assert.match(v.titre, /wants to launch agents/); assert.match(v.details, /general-purpose: Audit the auth code/);
  // Two agents launched together: one request.
  const h2 = hook();
  assert.ok(await attendre(async () => (await req('GET', '/api/validations')).corps.find(x => x.id === v.id).details.split('\n').filter(l => l.startsWith('•')).length === 2), 'le deuxième agent s’ajoute à la même demande');
  assert.equal((await req('GET', '/api/validations')).corps.filter(x => x.type === 'agents' && x.statut === 'attente').length, 1);
  assert.equal((await req('POST', '/api/validations/' + v.id, { decision: 'ok' })).code, 200);
  const R1 = await h, R2 = await h2; assert.equal(R1.code, 0, R1.out); assert.equal(R2.code, 0, R2.out);
  // No.
  h = hook(); v = await enAttente();
  await req('POST', '/api/validations/' + v.id, { decision: 'non' });
  let r = await h; assert.equal(r.code, 2); assert.match(r.out, /refused.*do the work yourself/);
  // No answer in time, MuxAI unreachable, no ticket: blocked.
  r = await hook({ MUXAI_AGENTS_WAIT: '5' }); assert.equal(r.code, 2); assert.match(r.out, /did not answer/);
  r = await hook({ MUXAI_PUSH_URL: 'http://127.0.0.1:9', MUXAI_SERVER: 'http://127.0.0.1:9' }); assert.equal(r.code, 2);
  r = await hook({ MUXAI_PUSH_TICKET: 'mxp_' + 'x'.repeat(32) }); assert.equal(r.code, 2);
  // Always in this conversation: no more requests, until taken back.
  v = await enAttente(); await req('POST', '/api/validations/' + v.id, { decision: 'non' });
  h = hook(); v = await enAttente();
  assert.equal((await req('POST', '/api/validations/' + v.id, { decision: 'toujours' })).corps.toujours, true);
  assert.equal((await h).code, 0);
  assert.equal((await req('GET', `/api/conversations/${c.id}`)).corps.conv.agentsOk, true);
  const avant = (await req('GET', '/api/validations')).corps.length;
  assert.equal((await hook()).code, 0);
  assert.equal((await req('GET', '/api/validations')).corps.length, avant, 'plus rien à demander');
  assert.equal((await req('PATCH', `/api/conversations/${c.id}`, { agentsOk: false })).corps.agentsOk, false, 'retiré d’un geste');
  assert.equal((await req('PATCH', `/api/conversations/${c.id}`, { agentsOk: true })).corps.agentsOk, false, '« toujours » ne se donne pas par cette route');
  // The run ends: what was pending lapses, the hook is told no.
  h = hook(); v = await enAttente();
  await req('POST', `/api/conversations/${c.id}/stop`);
  r = await h; assert.equal(r.code, 2);
});
