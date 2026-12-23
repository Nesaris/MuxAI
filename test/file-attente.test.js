'use strict';
// The queue of waiting messages: stopping a reply sends the next one, « Send now », and a validation code typed in the
// message field never reaching the AI. Against a fake linked machine and a fake Telegram.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), crypto = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const BOT = '123456:jeton-de-bot-pour-les-essais';
const HUB = 'jeton-du-hub-pour-les-essais-0123456789';
const MOI = { id: 4242, first_name: 'Essai' };
const envois = [], maj = [];
const tg = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    const m = /\/bot[^/]+\/(\w+)$/.exec(rq.url), corps = b ? JSON.parse(b) : {};
    if (m && m[1] === 'sendMessage') envois.push(corps);
    const r = m && m[1] === 'getUpdates' ? maj.splice(0) : m && m[1] === 'getMe' ? { id: 1, is_bot: true, username: 'essai_bot' } : m && m[1] === 'sendMessage' ? { message_id: envois.length } : true;
    setTimeout(() => { rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify({ ok: true, result: r })); }, m && m[1] === 'getUpdates' ? 300 : 0);
  });
});
let proc, base, cookie, poste, prov, jetonPoste;
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }));
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };
function initData(user) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAEssai', user: JSON.stringify(user) });
  const chaine = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  p.set('hash', crypto.createHmac('sha256', crypto.createHmac('sha256', 'WebAppData').update(BOT).digest()).update(chaine).digest('hex'));
  return p.toString();
}
// The linked machine: keeps every job running until the server cancels it.
function appareil(jeton) {
  const a = { jobs: [], stop: false };
  const poster = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify(corps) });
  (async () => {
    while (!a.stop) {
      try {
        const j = await (await poster('/api/device/poll', { info: { hostname: 'essai', platform: 'linux x64', version: '7', clis: ['claude 2.0'] } })).json();
        for (const id of j.cancel || []) poster('/api/device/done', { id, code: 143 }).catch(() => {});   // the server may be gone once the tests end
        for (const job of j.jobs || []) { a.jobs.push(job); if (job.cmd) poster('/api/device/out', { id: job.id, data: JSON.stringify({ type: 'system', subtype: 'init', session_id: 'session-' + job.id }) + '\n' }).catch(() => {}); }
      } catch { await new Promise(r => setTimeout(r, 100)); }
    }
  })();
  return a;
}
const jobDe = texte => poste.jobs.find(j => j.cmd === 'claude' && (j.input || '').includes(texte));

before(async () => {
  await new Promise(r => tg.listen(0, '127.0.0.1', r));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-file-')), MUXAI_WAIT_TEXT_MS: '1500',
    MUXAI_ATTENTE_MS: '1500', TELEGRAM_BOT_TOKEN: BOT, MUXAI_TELEGRAM_API: `http://127.0.0.1:${tg.address().port}`, MUXAI_HUB_TOKEN: HUB }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  const d = (await req('POST', '/api/devices', { name: 'Poste-A' })).corps;
  jetonPoste = d.token; poste = appareil(d.token);
  prov = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude Code Poste-A', deviceId: d.id })).corps;
  assert.ok(await attendre(async () => (await req('GET', '/api/devices')).corps.find(x => x.id === d.id && x.online)));
});
after(() => { poste && (poste.stop = true); proc?.kill('SIGKILL'); tg.close(); });

// A conversation with a reply running on Poste-A and messages waiting behind it.
async function enCours(...attente) {
  const conv = (await req('POST', '/api/conversations', {})).corps, premier = 'premier ' + conv.id;
  fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: premier, providerId: prov.id }) }).catch(() => {});
  assert.ok(await attendre(() => jobDe(premier)), 'la réponse tourne');
  const ids = [];
  for (const t of attente) { const r = await req('POST', `/api/conversations/${conv.id}/messages`, { content: t, providerId: prov.id }); assert.equal(r.code, 200, JSON.stringify(r.corps)); ids.push(r.corps.attente.at(-1).id); }
  return { conv, ids };
}

test('arrêt d’une réponse : le premier message en attente part aussitôt', async () => {
  const { conv } = await enCours('suite A1', 'suite A2');
  assert.equal((await req('POST', `/api/conversations/${conv.id}/stop`)).code, 200);
  const a1 = await attendre(() => jobDe('suite A1'));
  assert.ok(a1, 'le message suivant démarre après l’arrêt');
  assert.equal(a1.input, 'suite A1', 'un simple arrêt : pas de consigne de reprise');
  const v = (await req('GET', `/api/conversations/${conv.id}`)).corps;
  assert.equal(v.conv.running, true);
  assert.deepEqual(v.conv.attente.map(q => q.texte), ['suite A2'], 'le deuxième attend toujours');
  assert.ok(!jobDe('suite A2'));
});

test('« Envoyer maintenant » : la réponse en cours s’arrête et ce message-là part, avant les autres', async () => {
  const { conv, ids } = await enCours('suite B1', 'suite B2');
  const r = await req('POST', `/api/conversations/${conv.id}/attente/${ids[1]}/maintenant`);
  assert.equal(r.code, 200);
  const b2 = await attendre(() => jobDe('suite B2'));
  assert.ok(b2, 'B2 part tout de suite');
  assert.ok(!jobDe('suite B1'));
  // Not a fresh start: the same CLI session, with everything done so far, and the AI carries on with its task after.
  const premier = poste.jobs.find(j => j.cmd === 'claude' && (j.input || '').startsWith('premier ' + conv.id));
  assert.equal(b2.args[b2.args.indexOf('--resume') + 1], 'session-' + premier.id, 'la session interrompue est reprise');
  assert.match(b2.input, /^\[MuxAI: the user sent this while you were working[^\]]*carry on with the task you were doing[^\]]*\]\n\nsuite B2$/);
  const hist = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages.filter(m => m.role === 'user').map(m => m.content);
  assert.ok(hist.includes('suite B2') && !hist.some(t => /MuxAI:/.test(t)), 'la consigne ne va qu’à l’IA, pas dans l’historique');
  assert.deepEqual((await req('GET', `/api/conversations/${conv.id}`)).corps.conv.attente.map(q => q.texte), ['suite B1']);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/attente/0123456789abcdef/maintenant`)).code, 404);
});

test('a scheduled task does not wait: the reply in progress stops for it, ahead of the queue, and is resumed after', async () => {
  const jobsDe = texte => poste.jobs.filter(j => j.cmd === 'claude' && (j.input || '').includes(texte));
  const tache = async titre => (await req('POST', '/api/taches', { titre, prompt: 'consigne ' + titre, tz: 'UTC', providerId: prov.id, quand: { every: 'hours', n: 1 } })).corps;
  const lancer = async t => (await req('POST', `/api/taches/${t.id}/lancer`)).corps;
  const t1 = await tache('T1'), conv = (await lancer(t1)).convId;
  assert.ok(await attendre(() => jobDe('consigne T1')));
  await req('POST', `/api/conversations/${conv}/stop`);
  assert.ok(await attendre(async () => !(await req('GET', `/api/conversations/${conv}`)).corps.conv.running));
  // Work asked by the person runs in the task's conversation, with a message waiting behind it.
  fetch(base + `/api/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'long travail', providerId: prov.id }) }).catch(() => {});
  const travail = await attendre(() => jobDe('long travail')); assert.ok(travail);
  assert.equal((await req('POST', `/api/conversations/${conv}/messages`, { content: 'derrière', providerId: prov.id })).code, 200);
  await lancer(t1);
  const force = await attendre(() => jobsDe('consigne T1')[1]);
  assert.ok(force, 'the task starts at once');
  assert.match(force.input, /^\[MuxAI: the user sent this while you were working[^\]]*\]\n\n⏰ T1\n\nconsigne T1$/);
  assert.equal(force.args[force.args.indexOf('--resume') + 1], 'session-' + travail.id, 'the interrupted session goes on');
  assert.ok(!jobDe('derrière'));
  const v = (await req('GET', `/api/conversations/${conv}`)).corps;
  assert.deepEqual(v.conv.attente.map(q => q.texte), ['derrière'], 'the waiting message is kept');
  assert.equal(v.messages.at(-1).tache, true);
  // That run also carries the interrupted work: the next time is forced through too. A plain task's run is left to finish.
  await lancer(t1);
  assert.ok(await attendre(() => jobsDe('consigne T1')[2]));
  await req('POST', `/api/conversations/${conv}/stop`);
  assert.ok(await attendre(() => jobDe('derrière')));
  await req('POST', `/api/conversations/${conv}/stop`);
  assert.ok(await attendre(async () => !(await req('GET', `/api/conversations/${conv}`)).corps.conv.running));
  await lancer(t1); assert.ok(await attendre(() => jobsDe('consigne T1')[3]));
  await lancer(t1); await lancer(t1); await new Promise(r => setTimeout(r, 400));
  assert.equal(jobsDe('consigne T1').length, 4, 'a task does not cut its own run');
  assert.equal((await req('GET', `/api/conversations/${conv}`)).corps.conv.attente.length, 1, 'one place in the queue');
  await req('DELETE', '/api/taches/' + t1.id);
});

test('code à 6 chiffres pendant une demande sensible : jamais transmis à l’IA (site et Telegram)', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  // Without a request waiting for a code, six digits are an ordinary message.
  const libre = await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: '424242', providerId: prov.id }) });
  assert.equal(libre.status, 200);
  assert.ok(await attendre(() => jobDe('424242')));
  await req('POST', `/api/conversations/${conv.id}/stop`);
  assert.equal((await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI), conv: conv.id })).code, 200);
  const v = await fetch(base + '/api/hub/validations', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + HUB }, body: JSON.stringify({ compte: 'admin', titre: 'Push example-org/demo@main', sensible: true, raisons: ['CI workflows changed'] }) });
  assert.equal(v.status, 200);
  const code = /Code: (\d{6})/.exec(envois.at(-1).text)[1];
  await attendre(async () => !(await req('GET', `/api/conversations/${conv.id}`)).corps.conv.running);
  const avant = poste.jobs.length;
  const r = await req('POST', `/api/conversations/${conv.id}/messages`, { content: ` ${code} `, providerId: prov.id });
  assert.equal(r.code, 409); assert.match(r.corps.error, /looks like a validation code: it was not sent to the AI/);
  await new Promise(x => setTimeout(x, 300));
  assert.ok(!poste.jobs.slice(avant).some(j => (j.input || '').includes(code)), 'rien vers l’IA');
  assert.ok(!(await req('GET', `/api/conversations/${conv.id}`)).corps.messages.some(m => (m.content || '').includes(code)), 'ni dans la conversation');
  // Not queued either while a reply runs; sent only when the person insists.
  const { conv: c2 } = await enCours();
  assert.equal((await req('POST', `/api/conversations/${c2.id}/messages`, { content: code, providerId: prov.id })).code, 409);
  assert.equal((await req('GET', `/api/conversations/${c2.id}`)).corps.conv.attente.length, 0);
  assert.equal((await req('POST', `/api/conversations/${c2.id}/messages`, { content: code, providerId: prov.id, forcer: true })).code, 200);
  await req('POST', `/api/conversations/${c2.id}/stop`);
  assert.ok(await attendre(() => jobDe(code)), 'envoyé quand même, à la demande');
  await req('POST', `/api/conversations/${c2.id}/stop`);
  // Sent to the bot: answered with a warning, never given to the AI.
  const n = envois.length, j0 = poste.jobs.length;
  maj.push({ update_id: 1, message: { message_id: 1, date: Math.floor(Date.now() / 1000), chat: { id: MOI.id, type: 'private' }, from: MOI, text: code } });
  assert.ok(await attendre(() => envois.slice(n).find(e => /looks like a validation code/.test(e.text))), 'le bot prévient');
  assert.ok(!poste.jobs.slice(j0).some(j => (j.input || '').includes(code)));
  // The code still works where it belongs.
  assert.equal((await req('POST', '/api/validations/' + (await v.json()).id, { decision: 'ok', code })).corps.statut, 'validee');
});

/* The AI waits for the user inside its reply (/api/run/wait with its run ticket). */
const duPoste = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jetonPoste }, body: JSON.stringify(corps) });
const ecrit = (job, text) => duPoste('/api/device/out', { id: job.id, data: JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } }) + '\n' });
const attendreUser = job => fetch(base + '/api/run/wait', { method: 'POST', headers: { Authorization: 'Bearer ' + job.env.MUXAI_PUSH_TICKET } }).then(r => r.json());
async function etat(conv) {
  const ac = new AbortController(), r = await fetch(base + `/api/conversations/${conv.id}/stream`, { headers: { cookie }, signal: ac.signal });
  const lecteur = r.body.getReader(); let s = '';
  while (!s.includes('\n\n')) { const { value, done } = await lecteur.read(); if (done) break; s += Buffer.from(value).toString(); }
  ac.abort(); return JSON.parse(s.slice(s.indexOf('data: ') + 6, s.indexOf('\n\n')));
}

test('l’IA attend la réponse dans son message : le formulaire ou un message tapé lui parvient, et la réponse continue', async () => {
  const { conv } = await enCours();
  const job = jobDe('premier ' + conv.id);
  const sys = job.args[job.args.indexOf('--append-system-prompt') + 1];
  assert.match(sys, /# Waiting for the user/); assert.match(sys, /\/api\/run\/wait/); assert.doesNotMatch(sys, /holding JSON, then end your turn/);
  await ecrit(job, 'Avant de continuer :\n```questions\n{"questions":[{"question":"Quelle option ?","options":["A","B"]}]}\n```\n');
  const w = attendreUser(job);
  assert.ok(await attendre(async () => (await etat(conv)).head.attente), 'la réponse s’affiche « en attente de ta réponse »');
  const r = await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'Mes réponses : A', providerId: prov.id });
  assert.equal(r.code, 200); assert.deepEqual(r.corps.attente, [], 'pas mis en file : donné à l’IA');
  assert.deepEqual(await w, { answer: 'Mes réponses : A', note: 'This is the user\'s answer (or the owner\'s decision). Go on with your task in this same reply.' });
  const e = await etat(conv); assert.ok(!e.head.attente); assert.match(e.text, /```reponse\nMes réponses : A\n```/);
  // Waiting again without asking anything new: refused, the AI is told to end its reply.
  const rien = await attendreUser(job);
  assert.equal(rien.stopped, true); assert.match(rien.note, /asks the user nothing/);
  assert.ok(!(await etat(conv)).head.attente, 'rien n’est affiché « en attente »');
  // A new question whose text lands after the wait call (the device sends its output in batches): still a question,
  // no answer in time, the AI is told to wait again.
  const tard = attendreUser(job);
  await new Promise(r => setTimeout(r, 400));
  await ecrit(job, 'Je garde le thème sombre ?');
  assert.equal((await tard).waiting, true, 'the question written just before the wait call is seen');
  // The reply ends while it waits: the wait is released.
  const w2 = attendreUser(job);
  assert.ok(await attendre(async () => (await etat(conv)).head.attente));
  await ecrit(job, 'Option A retenue, c’est fait.');
  await duPoste('/api/device/done', { id: job.id, code: 0, err: '' });
  assert.equal((await w2).stopped, true, 'la réponse finie libère l’attente');
  const m = await attendre(async () => (await req('GET', `/api/conversations/${conv.id}`)).corps.messages.find(x => x.role === 'assistant'));
  assert.match(m.content, /```questions[\s\S]*```reponse\nMes réponses : A\n```[\s\S]*Option A retenue/);
  assert.equal(m.attente, undefined);
});

test('a scheduled task is never taken as the answer the AI waits for: that reply stops, the task goes', async () => {
  const t = (await req('POST', '/api/taches', { titre: 'T2', prompt: 'consigne T2', tz: 'UTC', providerId: prov.id, quand: { every: 'hours', n: 1 } })).corps;
  const conv = (await req('POST', `/api/taches/${t.id}/lancer`)).corps.convId;
  assert.ok(await attendre(() => jobDe('consigne T2')));
  await req('POST', `/api/conversations/${conv}/stop`);
  assert.ok(await attendre(async () => !(await etat({ id: conv }).catch(() => null))));
  fetch(base + `/api/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'demande-moi', providerId: prov.id }) }).catch(() => {});
  const job = await attendre(() => jobDe('demande-moi'));
  await ecrit(job, 'Option A ou B ?');
  const w = attendreUser(job);
  assert.ok(await attendre(async () => (await etat({ id: conv })).head.attente));
  await req('POST', `/api/taches/${t.id}/lancer`);
  const rep = await w; assert.equal(rep.stopped, true); assert.equal(rep.answer, undefined);
  assert.ok(await attendre(() => poste.jobs.filter(j => (j.input || '').includes('consigne T2'))[1]));
  await req('DELETE', '/api/taches/' + t.id);
});

test('interface : au retour sur la page, la conversation se recharge et reprend la réponse en cours', () => {
  const index = fs.readFileSync(path.join(racine, 'public', 'index.html'), 'utf8');
  assert.match(index, /addEventListener\('visibilitychange', \(\) => \{ if \(!document\.hidden\) resync\(\); \}\)/);
  assert.match(index, /addEventListener\('online', resync\)/);
  assert.match(index, /conv && !S\.live && \(conv\.horsLigne \|\| \(conv\.attente \|\| \[\]\)\.length\)/, 'messages en attente sans réponse affichée : vérifiés toutes les quelques secondes');
  assert.doesNotMatch(index, /!ev\.message\.stopped && \(S\.cur\.conv\.attente/, 'après un arrêt aussi, la suite est reprise');
});

test('interface : une connexion coupée ne cache pas la demande et ne montre pas « Load failed »', () => {
  const index = fs.readFileSync(path.join(racine, 'public', 'index.html'), 'utf8');
  assert.match(index, /#toast\{position:fixed;left:50%;top:[^}]*pointer-events:none/, 'le message s’affiche en haut et laisse passer les touchers');
  assert.doesNotMatch(index, /#toast\{[^}]*bottom:/, 'plus jamais par-dessus la zone de validation');
  assert.match(index, /if \(method !== 'GET' \|\| essai >= 2\) throw Object\.assign\(new Error\(RESEAU\), \{ reseau: true \}\)/, 'les lectures sont réessayées, le reste dit clairement que la connexion a coupé');
  assert.match(index, /const reseau = estReseau\(e\); if \(!reseau\) toast\(e\.message\)/, 'un flux coupé par le réseau reprend sans message');
  assert.match(index, /if \(estReseau\(e\)\) \{ await majValidations\(\); if \(!S\.vlist\.some\(x => x\.id === v\.id\)\)/, 'Valider pendant une coupure : la liste dit si la décision est passée');
});

test('the list follows the latest message: a conversation goes back on top when one is sent, queued or received', async () => {
  const { conv: a } = await enCours(), { conv: b } = await enCours();
  const liste = async (vu = '') => (await req('GET', '/api/conversations?vu=' + vu)).corps, premier = l => l.convs[0].id;
  const l1 = await liste();
  assert.equal(premier(l1), b.id);
  const rien = await liste(l1.v);
  assert.equal(rien.v, l1.v); assert.equal('convs' in rien, false, 'nothing changed: the list does not travel again');
  await req('POST', `/api/conversations/${a.id}/messages`, { content: 'en attente', providerId: prov.id });
  const l2 = await liste(l1.v);
  assert.notEqual(l2.v, l1.v); assert.equal(premier(l2), a.id, 'a message put in the queue moves it up too');
  assert.equal((await req('POST', `/api/conversations/${b.id}/stop`)).code, 200);
  const l3 = await attendre(async () => { const l = await liste(l2.v); return l.convs && premier(l) === b.id && l; });
  assert.ok(l3, 'the reply received moves it up'); assert.equal(l3.convs[0].running, false);
  assert.ok(Array.isArray((await req('GET', '/api/conversations')).corps), 'without `vu`, the plain list as before');
});
