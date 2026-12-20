'use strict';
// Tools for Ollama and API connectors: calculator, web (private addresses refused), reading joined files (a zip entry
// by entry, even from an earlier message), creating files and zips, a terminal on a linked machine with each command
// approved by the owner, and the fallback for a model that cannot call tools. Against a scripted fake Ollama and a
// fake OpenAI-compatible API.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const racine = path.join(__dirname, '..');

// Fake Ollama: each request takes the next scripted answer ({ content } or { tools: [[name, args]…] } or { refuse }).
let script = [], requetes = [];
const ollama = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    if (rq.url === '/api/tags') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ models: [{ name: 'essai' }] })); }
    const j = JSON.parse(b || '{}');
    // The conversation title, asked on the side: not part of the script.
    if (/^Give this conversation a short title/.test(((j.messages || []).at(-1) || {}).content || "")) { rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' }); return rs.end(JSON.stringify({ message: { content: 'Titre' } }) + '\n' + JSON.stringify({ done: true }) + '\n'); }
    requetes.push(j);
    const s = script.shift() || { content: 'fin' };
    if (s.refuse && j.tools) { script.unshift({ content: s.refuse }); rs.writeHead(400, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ error: 'registry.ollama.ai/library/essai does not support tools' })); }
    rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const msg = s.tools ? { role: 'assistant', content: '', tool_calls: s.tools.map(([name, args]) => ({ function: { name, arguments: args } })) } : { role: 'assistant', content: s.content };
    rs.end(JSON.stringify({ message: msg }) + '\n' + JSON.stringify({ done: true }) + '\n');
  });
});
// Fake OpenAI-compatible API: tool calls streamed in pieces, as the real ones do.
let scriptApi = [], requetesApi = [];
const api = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    const j = JSON.parse(b || '{}');
    rs.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const ev = d => rs.write('data: ' + JSON.stringify({ choices: [{ delta: d }] }) + '\n\n');
    if (/^Give this conversation a short title/.test(((j.messages || []).at(-1) || {}).content || "")) { ev({ content: 'Titre' }); return rs.end('data: [DONE]\n\n'); }
    requetesApi.push(j);
    const s = scriptApi.shift() || { content: 'fin' };
    if (s.tool) {
      const args = JSON.stringify(s.tool[1]);
      ev({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: s.tool[0], arguments: '' } }] });
      ev({ tool_calls: [{ index: 0, function: { arguments: args.slice(0, 5) } }] });
      ev({ tool_calls: [{ index: 0, function: { arguments: args.slice(5) } }] });
    } else ev({ content: s.content });
    rs.end('data: [DONE]\n\n');
  });
});
// A SearXNG-like search engine chosen by the administrator.
const recherche = http.createServer((rq, rs) => {
  const q = new URL(rq.url, 'http://x').searchParams.get('q');
  rs.writeHead(200, { 'Content-Type': 'application/json' });
  rs.end(JSON.stringify({ results: [{ title: 'Résultat pour ' + q, url: 'https://example.org/page', content: 'Un extrait.' }] }));
});

let proc, base, cookie, cookieUser, prov, provApi;
const req = (m, chemin, corps, ck = cookie) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie: ck }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }));
const adresse = s => 'http://127.0.0.1:' + s.address().port;
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };
const lireFlux = r => r.text().then(t => t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))));
const envoyer = (conv, corps, p = prov, ck = cookie) => fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: ck }, body: JSON.stringify({ providerId: p.id, model: 'essai', ...corps }) })
  .then(lireFlux).then(ev => { const d = ev.find(e => e.t === 'done'); assert.ok(d, 'la réponse se termine : ' + JSON.stringify(ev.filter(e => e.t === 'error'))); return d.message; });
const resultats = j => (j.messages || []).filter(m => m.role === 'tool').map(m => m.content);
function zip(entrees) {
  const zlib = require('node:zlib'); const locs = [], cent = []; let o = 0;
  for (const [nom, contenu, deflate] of entrees) {
    const d = Buffer.from(contenu), c = deflate ? zlib.deflateRawSync(d) : d, n = Buffer.from(nom);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(deflate ? 8 : 0, 8); l.writeUInt32LE(c.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(n.length, 26);
    const h = Buffer.alloc(46); h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(deflate ? 8 : 0, 10); h.writeUInt32LE(c.length, 20); h.writeUInt32LE(d.length, 24); h.writeUInt16LE(n.length, 28); h.writeUInt32LE(o, 42);
    locs.push(l, n, c); cent.push(h, n); o += 30 + n.length + c.length;
  }
  const cd = Buffer.concat(cent), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entrees.length, 8); e.writeUInt16LE(entrees.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(o, 16);
  return Buffer.concat([...locs, cd, e]);
}

function entreesZip(buf) {
  const zlib = require('node:zlib'); let e = buf.length - 22; while (buf.readUInt32LE(e) !== 0x06054b50) e--;
  const out = {}; let o = buf.readUInt32LE(e + 16);
  for (let i = 0; i < buf.readUInt16LE(e + 10); i++) {
    const meth = buf.readUInt16LE(o + 10), cs = buf.readUInt32LE(o + 20), ln = buf.readUInt16LE(o + 28), lx = buf.readUInt16LE(o + 30), lc = buf.readUInt16LE(o + 32), loc = buf.readUInt32LE(o + 42);
    const nom = buf.slice(o + 46, o + 46 + ln).toString(); o += 46 + ln + lx + lc;
    const d = loc + 30 + buf.readUInt16LE(loc + 26) + buf.readUInt16LE(loc + 28), brut = buf.slice(d, d + cs);
    out[nom] = meth === 8 ? zlib.inflateRawSync(brut) : brut;
  }
  return out;
}


before(async () => {
  for (const s of [ollama, api, recherche]) await new Promise(r => s.listen(0, '127.0.0.1', r));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_PUSH_URL: '', MUXAI_SEARCH_URL: adresse(recherche) + '/search', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-outils-')) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  prov = (await req('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: adresse(ollama) })).corps;
  provApi = (await req('POST', '/api/providers', { type: 'openai', name: 'API', baseUrl: adresse(api) + '/v1', apiKey: 'cle-essai' })).corps;
  await req('POST', '/api/users', { name: 'alice', password: 'mot-de-passe-solide-2', role: 'user' });
  const l = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'alice', password: 'mot-de-passe-solide-2' }) });
  cookieUser = (l.headers.get('set-cookie') || '').split(';')[0];
});
after(() => { proc?.kill('SIGKILL'); for (const s of [ollama, api, recherche]) s.close(); });

test('calculatrice : l’IA calcule par l’outil, le résultat revient au modèle, l’outil s’affiche', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  requetes = []; script = [{ tools: [['calculator', { expression: '(1250*1.2)^2 / 4 + sqrt(16)' }], ['calculator', { expression: '2 + eval(1)' }], ['calculator', { expression: '5!' }]] }, { content: 'Le total est 562504.' }];
  const m = await envoyer(conv, { content: 'calcule' });
  assert.equal(m.content, 'Le total est 562504.');
  assert.deepEqual(resultats(requetes[1]).map(x => x.replace(/^Error: .*/, 'Error')), ['562504', 'Error', '120']);
  assert.ok(requetes[1].messages.some(m => m.role === 'assistant' && m.tool_calls), 'the call is in the history sent back');
  assert.deepEqual((m.tools || []).map(t => t.name), ['Calculator', 'Calculator', 'Calculator']);
});

test('fichiers : create_file donne un fichier et un vrai zip ; un chemin qui sort du zip est ignoré', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  script = [{ tools: [['create_file', { name: 'notes.md', content: '# Notes\n```js\nx()\n```' }], ['create_file', { name: 'site.zip/index.html', content: '<h1>Salut</h1>' }], ['create_file', { name: 'site.zip/css/a.css', content: 'body{}' }], ['create_file', { name: 'site.zip/../../etc/passwd', content: 'non' }]] }, { content: 'Voilà.' }];
  const m = await envoyer(conv, { content: 'un site' });
  assert.deepEqual(m.files.map(f => f.name).sort(), ['notes.md', 'site.zip']);
  const get = f => fetch(base + `/api/conversations/${conv.id}/fichiers/${f.id}`, { headers: { cookie } }).then(r => r.arrayBuffer()).then(b => Buffer.from(b));
  assert.equal((await get(m.files.find(f => f.name === 'notes.md'))).toString(), '# Notes\n```js\nx()\n```', 'a file with ``` inside is kept whole');
  assert.deepEqual(Object.keys(entreesZip(await get(m.files.find(f => f.name === 'site.zip')))).sort(), ['css/a.css', 'index.html']);
});

test('read_file : un zip joint plus tôt se relit fichier par fichier, même hors du message', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const archive = zip([['cineva/README.md', '# Cineva', true], ['cineva/server.py', 'print("serveur")', true], ['cineva/logo.png', Buffer.from([0, 1, 2, 0xff]), false]]);
  script = [{ content: 'reçu' }];
  await envoyer(conv, { content: 'voici le projet', files: [{ name: 'Cineva.zip', data: archive.toString('base64') }] });
  requetes = []; script = [{ tools: [['read_file', {}], ['read_file', { name: 'Cineva.zip' }], ['read_file', { name: 'cineva.zip', path: 'cineva/server.py' }], ['read_file', { name: 'Cineva.zip', path: 'cineva/logo.png' }], ['read_file', { name: 'absent.txt' }]] }, { content: 'lu' }];
  await envoyer(conv, { content: 'relis server.py' });
  const r = resultats(requetes[1]);
  // The last message reminds the model of the joined files and of read_file, even though it said it could not.
  assert.match(requetes[0].messages.at(-1).content, /^relis server\.py\n\n\[MuxAI: files joined to this conversation: Cineva\.zip\. You can read them now with the read_file tool/);
  assert.match(r[0], /- Cineva\.zip \(\d+ bytes\)/);
  assert.match(r[1], /holds 3 files[\s\S]*cineva\/server\.py/);
  assert.match(r[2], /print\("serveur"\)/);
  assert.match(r[3], /binary file/);
  assert.match(r[4], /No joined file named « absent\.txt »/);
  // A file joined while Claude Code answered on a machine (only its path in the message): Ollama gets its content.
  requetes = []; script = [{ content: 'vu' }];
  await envoyer(conv, { content: 'et ça\n\n[Attached file: notes.md, saved on this machine at /home/essai/recus/notes.md]', files: [{ name: 'notes.md', data: Buffer.from('# Ordre du jour').toString('base64') }] });
  assert.match(requetes[0].messages.at(-1).content, /notes\.md[\s\S]*# Ordre du jour/);
  assert.doesNotMatch(requetes[0].messages.at(-1).content, /saved on this machine/);
});

test('web : recherche par le moteur choisi ; adresses privées, locales et ports exotiques refusés', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  requetes = []; script = [{ tools: [['web_search', { query: 'node fetch' }], ['open_url', { url: 'http://127.0.0.1/api/tags' }], ['open_url', { url: 'http://localhost:8080/' }], ['open_url', { url: 'http://10.0.0.1/' }], ['open_url', { url: 'http://[::1]/' }], ['open_url', { url: 'http://169.254.169.254/latest/meta-data/' }], ['open_url', { url: 'https://example.org:22/' }], ['open_url', { url: 'file:///etc/passwd' }], ['open_url', { url: 'http://user:pw@example.org/' }], ['open_url', { url: 'http://[::ffff:10.0.0.1]/' }]] }, { content: 'ok' }];
  await envoyer(conv, { content: 'cherche' });
  const r = resultats(requetes[1]);
  assert.match(r[0], /Résultat pour node fetch[\s\S]*https:\/\/example\.org\/page/);
  for (const k of [1, 2, 3, 4, 5]) assert.match(r[k], /^Error: This address is on a private network/, 'refused: ' + k);
  assert.match(r[6], /^Error: Only the usual web ports/);
  assert.match(r[7], /^Error: Only http and https/);
  assert.match(r[8], /^Error: Only http and https addresses, without a login/);
  assert.match(r[9], /^Error: This address is on a private network/, 'IPv4-mapped IPv6 refused');
});

test('API compatible OpenAI : appels d’outils reçus en morceaux, résultat renvoyé avec tool_call_id', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  requetesApi = []; scriptApi = [{ tool: ['calculator', { expression: '7*6' }] }, { content: '42' }];
  const m = await envoyer(conv, { content: 'combien ?' }, provApi);
  assert.equal(m.content, '42');
  assert.ok(requetesApi[0].tools.some(t => t.function.name === 'create_file'));
  assert.deepEqual(requetesApi[1].messages.filter(x => x.role === 'tool'), [{ role: 'tool', tool_call_id: 'call_1', content: '42' }]);
  assert.equal(requetesApi[1].messages.find(x => x.tool_calls).tool_calls[0].function.arguments, '{"expression":"7*6"}');
});

test('modèle sans outils : redemandé sans, prévenu, et plus d’outils ensuite ; « Sans outils » les retire', async () => {
  const p = (await req('POST', '/api/providers', { type: 'ollama', name: 'Petit', baseUrl: adresse(ollama) })).corps;
  const conv = (await req('POST', '/api/conversations', {})).corps;
  requetes = []; script = [{ refuse: 'je réponds sans outils' }, { content: 'encore' }];
  assert.equal((await envoyer(conv, { content: 'salut' }, p)).content, 'je réponds sans outils');
  assert.ok(requetes[0].tools && !requetes[1].tools);
  assert.match(requetes[1].messages[0].content, /this model cannot call tools/);
  await envoyer(conv, { content: 'et là' }, p);
  assert.ok(!requetes[2].tools); assert.match(requetes[2].messages[0].content, /no shell, no file system, no internet access/);
  await req('PATCH', '/api/providers/' + prov.id, { outilsOff: true });
  requetes = []; script = [{ content: 'ok' }];
  await envoyer(conv, { content: 'sans' });
  assert.ok(!requetes[0].tools); assert.match(requetes[0].messages[0].content, /no tool calls/);
  await req('PATCH', '/api/providers/' + prov.id, { outilsOff: false });
});

test('terminal : sur une machine reliée avec un shell, chaque commande validée ; refus, « toujours », pas pour un simple membre', async () => {
  const d = (await req('POST', '/api/devices', { name: 'Poste' })).corps;
  const jobs = []; let stop = false;
  const poster = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + d.token }, body: JSON.stringify(corps) });
  (async () => { while (!stop) { try { const r = await (await poster('/api/device/poll', { info: { hostname: 'essai', platform: 'linux x64', version: '9', clis: [], shell: 'bash' } })).json();
    for (const j of r.jobs || []) { jobs.push(j); await poster('/api/device/out', { id: j.id, data: 'sortie de ' + j.args.at(-1) + '\n' }); await poster('/api/device/done', { id: j.id, code: 0, err: '' }); } } catch { await new Promise(r => setTimeout(r, 100)); } } })();
  try {
    assert.ok(await attendre(async () => (await req('GET', '/api/devices')).corps.find(x => x.id === d.id)?.online));
    await req('PATCH', '/api/providers/' + prov.id, { toolDeviceId: d.id });
    const conv = (await req('POST', '/api/conversations', {})).corps;
    // Approved once.
    requetes = []; script = [{ tools: [['terminal', { command: 'uname -a' }]] }, { content: 'fait' }];
    const p1 = envoyer(conv, { content: 'lance uname' });
    let v = await attendre(async () => (await req('GET', '/api/validations')).corps.find(x => x.statut === 'attente' && x.type === 'terminal'));
    assert.ok(v, 'the owner is asked'); assert.equal(v.machine, 'Poste'); assert.match(v.details, /uname -a/);
    assert.equal(jobs.length, 0, 'nothing runs before the answer');
    await req('POST', '/api/validations/' + v.id, { decision: 'ok' });
    await p1;
    assert.deepEqual(jobs.map(j => [j.cmd, j.args]), [['bash', ['-c', 'uname -a']]]);
    assert.match(resultats(requetes[1])[0], /^exit code 0\nsortie de uname -a/);
    // Refused: not run, the AI is told.
    requetes = []; script = [{ tools: [['terminal', { command: 'rm -rf /tmp/x' }]] }, { content: 'compris' }];
    const p2 = envoyer(conv, { content: 'supprime' });
    v = await attendre(async () => (await req('GET', '/api/validations')).corps.find(x => x.statut === 'attente' && x.type === 'terminal'));
    await req('POST', '/api/validations/' + v.id, { decision: 'non' });
    await p2;
    assert.equal(jobs.length, 1); assert.match(resultats(requetes[1])[0], /refused this command/);
    // Always in this conversation: the next ones run without asking.
    script = [{ tools: [['terminal', { command: 'echo un' }]] }, { content: 'a' }];
    const p3 = envoyer(conv, { content: 'un' });
    v = await attendre(async () => (await req('GET', '/api/validations')).corps.find(x => x.statut === 'attente' && x.type === 'terminal'));
    await req('POST', '/api/validations/' + v.id, { decision: 'toujours' });
    await p3;
    script = [{ tools: [['terminal', { command: 'echo deux' }]] }, { content: 'b' }];
    await envoyer(conv, { content: 'deux' });
    assert.deepEqual(jobs.map(j => j.args.at(-1)), ['uname -a', 'echo un', 'echo deux']);
    // A member's conversation gets no terminal.
    await req('PATCH', '/api/providers/' + prov.id, { adminOnly: false });
    const convU = (await req('POST', '/api/conversations', {}, cookieUser)).corps;
    requetes = []; script = [{ content: 'ok' }];
    await envoyer(convU, { content: 'salut' }, prov, cookieUser);
    assert.ok(!requetes[0].tools.some(t => t.function.name === 'terminal'));
    assert.match(requetes[0].messages[0].content, /No terminal/);
  } finally { stop = true; await req('PATCH', '/api/providers/' + prov.id, { toolDeviceId: '' }); }
});

test('sans outils : un gros zip donne d’abord le vrai code, nomme ce qui manque, et les fichiers utiles à la question sont ajoutés', async () => {
  const p = (await req('POST', '/api/providers', { type: 'ollama', name: 'SansOutils', baseUrl: adresse(ollama) })).corps;
  await req('PATCH', '/api/providers/' + p.id, { outilsOff: true });
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const gros = n => 'x'.repeat(n);
  const archive = zip([
    ['app/page.html', '<html>' + gros(60000) + '</html>', true],
    ['app/page.html.bak', '<html>' + gros(40000) + '</html>', true],
    ['app/server.py', 'def demarrer():\n    pass\n', true],
    ['app/vendor.js', gros(40000) + '\nconst QUOTA_EXPORT = 5;\n' + gros(40000), true],
    ['app/README.md', '# App', true]]);
  requetes = []; script = [{ content: 'reçu' }];
  await envoyer(conv, { content: 'voici', files: [{ name: 'app.zip', data: archive.toString('base64') }] }, p);
  const note = requetes[0].messages.at(-1).content;
  assert.match(note, /File app\/server\.py:/, 'the small code file comes first');
  assert.doesNotMatch(note, /File app\/page\.html\.bak:/, 'the backup copy comes last');
  assert.match(note, /more text files not included, too large for one message: [^)]*app\/vendor\.js/);
  requetes = []; script = [{ content: 'vu' }];
  await envoyer(conv, { content: 'où est réglé QUOTA_EXPORT ?' }, p);
  const der = requetes[0].messages.at(-1).content;
  assert.ok(!requetes[0].tools);
  assert.match(der, /^où est réglé QUOTA_EXPORT \?\n\n\[MuxAI: from the files joined/);
  assert.match(der, /Excerpt of app\.zip\/app\/vendor\.js[\s\S]*const QUOTA_EXPORT = 5;/);
  assert.ok(der.length < 30000, 'only the lines around the match');
  requetes = []; script = [{ content: 'ok' }];
  await envoyer(conv, { content: 'merci' }, p);
  assert.doesNotMatch(requetes[0].messages.at(-1).content, /from the files joined/, 'nothing added when no word matches');
});

test('Ollama avec outils : les fichiers utiles à la question viennent quand même avec elle', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const archive = zip([['web/page.html', '<html>' + 'y'.repeat(120000) + '\n<button id="bouton-envoi">Envoyer</button>\n' + 'y'.repeat(1000) + '</html>', true], ['web/a.txt', 'a', true]]);
  script = [{ content: 'reçu' }];
  await envoyer(conv, { content: 'voici', files: [{ name: 'web.zip', data: archive.toString('base64') }] });
  requetes = []; script = [{ content: 'vu' }];
  await envoyer(conv, { content: 'que fait bouton-envoi ?' });
  assert.ok(requetes[0].tools && requetes[0].tools.length, 'the tools are still offered');
  assert.match(requetes[0].messages.at(-1).content, /Excerpt of web\.zip\/web\/page\.html[\s\S]*id="bouton-envoi"/);
  assert.match(requetes[0].messages.at(-1).content, /You can read them now with the read_file tool/);
});
