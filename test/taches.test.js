'use strict';
// Scheduled tasks: made on the page or asked by an AI (approved first), then run at their time like a typed message.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

let systeme = '', reponse = '', recus = [];
let finishStream;
const ollama = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    if (rq.url === '/api/tags') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ models: [{ name: 'essai' }] })); }
    const j = JSON.parse(b || '{}'), sys = ((j.messages || []).find(m => m.role === 'system') || {}).content || '';
    if (sys.includes('# Replies')) { systeme = sys; recus.push(String((j.messages || []).at(-1).content || '')); }
    rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    if (sys.includes('# Replies') && j.messages.at(-1).content === 'stream schedules') {
      const send = content => rs.write(JSON.stringify({message:{content}})+'\n');
      for (const title of ['Night','Report']) {
        send('```schedule\n'+JSON.stringify({title,prompt:'Check',every:'hours',n:1})+'\n``');
        send('`\n');
      }
      finishStream = () => rs.end('{"done":true}\n');
      return;
    }
    rs.end(JSON.stringify({ message: { content: reponse || 'Fait.' } }) + '\n' + JSON.stringify({ done: true }) + '\n');
  });
});
let proc, base, cookie, prov;
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined }).then(async r => ({ code: r.status, corps: await r.json() }));
const envoyer = async (conv, texte) => (await fetch(base + `/api/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: texte, providerId: prov.id, model: 'essai' }) })).text();
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > fin) throw new Error('délai'); await new Promise(r => setTimeout(r, 150)); } };

before(async () => {
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-taches-')), MUXAI_TACHES_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  prov = (await req('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:' + ollama.address().port })).corps;
});
after(() => { proc?.kill('SIGKILL'); ollama.close(); });

test('a schedule is checked: wrong frequency, too often, missing time or day, a moment already past', async () => {
  const base = { titre: 'T', prompt: 'P', tz: 'Europe/Paris' };
  for (const quand of [{ every: 'yearly' }, { every: 'minutes', n: 5 }, { every: 'day' }, { every: 'week', at: '08:00', days: [] }, { every: 'once', at: '08:00', date: '2020-01-01' }, { every: 'hours', n: 500 }])
    assert.equal((await req('POST', '/api/taches', { ...base, quand })).code, 400, JSON.stringify(quand));
  assert.equal((await req('POST', '/api/taches', { ...base, tz: 'Mars/Olympus', quand: { every: 'day', at: '25:00' } })).code, 400);
  const t = (await req('POST', '/api/taches', { ...base, quand: { every: 'week', at: '07:30', days: ['fri', 'mon', 'xyz'] } })).corps;
  assert.deepEqual(t.quand, { every: 'week', at: '07:30', days: ['mon', 'fri'] });
  const d = new Date(t.prochain), jour = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  assert.match(jour, /^(Mon|Fri) 07:30$/, 'the next run is a Monday or a Friday at 07:30 in Paris: ' + jour);
  assert.ok(t.prochain > Date.now() && t.prochain < Date.now() + 8 * 86400000);
  const pause = (await req('PATCH', '/api/taches/' + t.id, { actif: false })).corps;
  assert.equal(pause.actif, false); assert.equal(pause.prochain, 0);
  assert.equal((await req('DELETE', '/api/taches/' + t.id)).code, 200);
});

test('a task runs at its time in its own conversation, as a message', async () => {
  const t = (await req('POST', '/api/taches', { titre: 'Point CI', prompt: 'Vérifie la CI.', tz: 'UTC', providerId: prov.id, model: 'essai', quand: { every: 'minutes', n: 15 } })).corps;
  // Brought forward by « run now »: same path as the clock.
  recus = [];
  const r = (await req('POST', `/api/taches/${t.id}/lancer`)).corps;
  assert.ok(r.convId);
  await attendre(async () => (await req('GET', '/api/taches')).corps.find(x => x.id === t.id).dernier?.statut === 'ok');
  const conv = (await req('GET', '/api/conversations/' + r.convId)).corps;
  assert.equal(conv.conv.title, 'Point CI');
  assert.equal(conv.messages[0].role, 'user'); assert.match(conv.messages[0].content, /^⏰ Point CI\n\nVérifie la CI\.$/); assert.equal(conv.messages[0].tache, true);
  assert.equal(conv.messages[1].content, 'Fait.');
  assert.match(recus.at(-1), /Vérifie la CI\./);
  await req('DELETE', '/api/taches/' + t.id);
});

test('an AI asks for a task: nothing is scheduled before the person approves it', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Je te propose ceci.\n```schedule\n{"title": "Rappel", "prompt": "Rappelle-moi de publier.", "every": "day", "at": "09:15"}\n```';
  const t = await envoyer(conv.id, 'rappelle-moi chaque matin');
  reponse = '';
  assert.match(systeme, /# Scheduled tasks/); assert.match(systeme, /```schedule/);
  const fin = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message;
  assert.equal(fin.planifie, 1);
  assert.equal((await req('GET', '/api/taches')).corps.length, 0, 'not yet');
  const v = (await req('GET', '/api/validations')).corps.find(x => x.type === 'tache');
  assert.ok(v); assert.equal(v.statut, 'attente'); assert.equal(v.convId, conv.id);
  assert.deepEqual(v.tache.quand, { every: 'day', at: '09:15' }); assert.equal(v.tache.prompt, 'Rappelle-moi de publier.'); assert.equal(v.tache.nouvelle, false);
  assert.ok(v.expire - Date.now() > 20 * 3600000, 'a day to approve it');
  const ok = (await req('POST', '/api/validations/' + v.id, { decision: 'ok' })).corps;
  assert.equal(ok.statut, 'validee');
  const [tache] = (await req('GET', '/api/taches')).corps;
  assert.equal(tache.titre, 'Rappel'); assert.equal(tache.par, 'ia'); assert.equal(tache.convId, conv.id, 'runs in the conversation that asked'); assert.equal(tache.actif, true);
  // Refused: nothing.
  reponse = '```schedule\n{"title": "Autre", "prompt": "x", "every": "hours", "n": 2}\n```';
  await envoyer(conv.id, 'et toutes les deux heures');
  reponse = '';
  const v2 = (await req('GET', '/api/validations')).corps.find(x => x.type === 'tache' && x.statut === 'attente');
  await req('POST', '/api/validations/' + v2.id, { decision: 'non' });
  assert.equal((await req('GET', '/api/taches')).corps.length, 1);
  // A broken or too frequent block asks nothing.
  reponse = '```schedule\n{"title": "Spam", "prompt": "x", "every": "minutes", "n": 1}\n```';
  await envoyer(conv.id, 'chaque minute');
  reponse = '';
  assert.equal((await req('GET', '/api/validations')).corps.filter(x => x.type === 'tache' && x.statut === 'attente').length, 0);
});

test('two approvals appear before the stream ends and are not duplicated', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const stream = envoyer(conv.id, 'stream schedules');
  const list = async () => (await req('GET','/api/validations')).corps.filter(v=>v.convId===conv.id);
  try {
    await attendre(async()=>finishStream && (await list()).length===2);
    assert.ok((await list()).every(v=>v.statut==='attente'));
    for (const v of await list()) await req('POST','/api/validations/'+v.id,{decision:'non'});
  } finally { finishStream?.(); await stream; }
  assert.equal((await list()).length,2);
});

test('the next time comes from the schedule: an interval from now, a single run on its date', async () => {
  const t = (await req('POST', '/api/taches', { titre: 'Horloge', prompt: 'Tic.', tz: 'UTC', providerId: prov.id, quand: { every: 'minutes', n: 15 } })).corps;
  assert.ok(t.prochain > Date.now() + 14 * 60000);
  recus = [];
  // No way to wait 15 minutes: a task that is due is the same as one whose time came.
  const t2 = (await req('POST', '/api/taches', { titre: 'Une fois', prompt: 'Une seule fois.', tz: 'UTC', providerId: prov.id, quand: { every: 'once', date: new Date(Date.now() + 86400000).toISOString().slice(0, 10), at: '00:00' } })).corps;
  assert.equal(t2.quand.every, 'once');
  await req('DELETE', '/api/taches/' + t.id); await req('DELETE', '/api/taches/' + t2.id);
});

test('« always »: the next tasks are scheduled at once, without duplicates, until it is turned off', async () => {
  for (const t of (await req('GET', '/api/taches')).corps) await req('DELETE', '/api/taches/' + t.id);
  assert.equal((await req('GET', '/api/taches-auto')).corps.on, false, 'off by default');
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const demander = async (title, n = 1) => {
    reponse = '```schedule\n' + JSON.stringify({ title, prompt: 'Check', every: 'hours', n }) + '\n```';
    const t = await envoyer(conv.id, 'planifie ' + title); reponse = '';
    return t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message;
  };
  const attente = async () => (await req('GET', '/api/validations')).corps.filter(v => v.convId === conv.id && v.statut === 'attente');
  const titres = async () => (await req('GET', '/api/taches')).corps.map(t => t.titre).sort();
  assert.equal((await demander('Un')).planifie, 1);
  const [v] = await attente();
  const d = (await req('POST', '/api/validations/' + v.id, { decision: 'toujours' })).corps;
  assert.equal(d.statut, 'validee'); assert.equal(d.toujours, true);
  assert.equal((await req('GET', '/api/taches-auto')).corps.on, true);
  const m = await demander('Deux');
  assert.equal(m.planifieAuto, 1); assert.equal(m.planifie, undefined);
  assert.match(systeme, /accepts these tasks in advance/);
  assert.equal((await attente()).length, 0); assert.deepEqual(await titres(), ['Deux', 'Un']);
  assert.equal((await demander('Deux')).planifieAuto, undefined, 'the same block again makes nothing');
  await demander('Trop long', 9999);
  assert.deepEqual(await titres(), ['Deux', 'Un'], 'same checks as before');
  assert.equal((await req('PATCH', '/api/taches-auto', { on: false })).corps.on, false);
  assert.equal((await demander('Trois')).planifie, 1);
  assert.equal((await attente()).length, 1); assert.deepEqual(await titres(), ['Deux', 'Un']);
});
