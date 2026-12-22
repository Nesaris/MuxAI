'use strict';
// Comfort and token savings: response styles, memory, incognito, edited messages and branches, conversation
// share links, files written by an AI without file tools, compact history. Against a fake Ollama.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// Fake Ollama: answers what the test put in `reponse`, and remembers the system prompt it got.
let reponse = '', systeme = '', echanges = [], corpsOllama = {};
const ollama = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    if (rq.url === '/api/tags') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ models: [{ name: 'essai' }] })); }
    const j = JSON.parse(b || '{}');
    // The conversation title is asked for after the reply: it must not replace the request a test looks at.
    if (/^Give this conversation a short title/.test(((j.messages || []).at(-1) || {}).content || '')) { rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' }); return rs.end(JSON.stringify({ message: { content: 'Titre' } }) + '\n' + JSON.stringify({ done: true }) + '\n'); }
    corpsOllama = j; echanges = (j.messages || []).filter(m => m.role !== 'system'); systeme = ((j.messages || []).find(m => m.role === 'system') || {}).content || '';
    rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    rs.end(JSON.stringify({ message: { content: reponse } }) + '\n' + JSON.stringify({ done: true }) + '\n');
  });
});
let proc, base, cookie, cookieUser, prov;
const req = (m, chemin, corps, ck = cookie) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie: ck }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }));
const adresse = s => 'http://127.0.0.1:' + s.address().port;
async function message(conv, content) {
  const t = await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content, providerId: prov.id, model: 'essai' }) })).text();
  const fin = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done');
  assert.ok(fin, 'la réponse se termine');
  return fin.message;
}

before(async () => {
  for (const s of [ollama]) await new Promise(r => s.listen(0, '127.0.0.1', r));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-confort-')) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  prov = (await req('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: adresse(ollama) })).corps;
  await req('POST', '/api/users', { name: 'alice', password: 'mot-de-passe-solide-2', role: 'user' });
  const l = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'alice', password: 'mot-de-passe-solide-2' }) });
  cookieUser = (l.headers.get('set-cookie') || '').split(';')[0];
});
after(() => { proc?.kill('SIGKILL'); for (const s of [ollama]) s.close(); });


const envoyer = (conv, corps) => fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ providerId: prov.id, model: 'essai', ...corps }) })
  .then(r => r.text()).then(t => t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message);

test('styles : concis par défaut (détails sur demande), un style par conversation, inconnu refusé', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'ok'; await message(conv, 'bonjour');
  assert.match(systeme, /Be brief/); assert.match(systeme, /asks for details/);
  assert.equal((await req('PATCH', '/api/conversations/' + conv.id, { style: 'detaille' })).corps.style, 'detaille');
  await message(conv, 'encore'); assert.match(systeme, /thorough answers/); assert.doesNotMatch(systeme, /Be brief/);
  assert.equal((await req('PATCH', '/api/conversations/' + conv.id, { style: 'pirate' })).code, 400);
  await req('PATCH', '/api/conversations/' + conv.id, { style: '' }); await message(conv, 'et là'); assert.match(systeme, /Be brief/);
});

test('mémoire : l’IA garde un fait (jamais un secret), le retrouve ailleurs ; effaçable, désactivable', async () => {
  const c1 = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Noté.\n```memory\n- Prefers answers in French\n- password is hunter2-xyz\n```';
  const m = await message(c1, 'retiens que je préfère le français');
  assert.equal(m.memorise, 1);
  let mem = (await req('GET', '/api/memoire')).corps;
  assert.deepEqual(mem.items.map(x => x.texte), ['Prefers answers in French']);
  assert.equal((await req('GET', '/api/memoire', null, cookieUser)).corps.items.length, 0, 'la mémoire est propre à chaque compte');
  const c2 = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'ok'; await message(c2, 'salut');
  assert.match(systeme, /# Memory[\s\S]*Prefers answers in French/);
  await req('PATCH', '/api/memoire', { on: false }); await message(c2, 'encore');
  assert.doesNotMatch(systeme, /# Memory/);
  await req('PATCH', '/api/memoire', { on: true });
  mem = (await req('DELETE', '/api/memoire/' + mem.items[0].id)).corps; assert.equal(mem.items.length, 0);
});

test('incognito : ni liste, ni recherche, ni mémoire, ni partage ; effacée à la demande', async () => {
  await req('POST', '/api/memoire', { texte: 'Works on network gear' });
  const conv = (await req('POST', '/api/conversations', { incognito: true })).corps;
  assert.equal(conv.incognito, true);
  reponse = 'Secret noté.\n```memory\nOwns a red bicycle\n```';
  const m = await message(conv, 'mot-témoin-incognito');
  assert.equal(m.memorise, undefined); assert.doesNotMatch(systeme, /# Memory/);
  assert.ok(!(await req('GET', '/api/memoire')).corps.items.some(x => /bicycle/.test(x.texte)));
  assert.ok(!(await req('GET', '/api/conversations')).corps.some(x => x.id === conv.id));
  assert.equal((await req('GET', '/api/conversations?q=mot-témoin-incognito')).corps.length, 0);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/partage`)).code, 409);
  assert.equal((await req('DELETE', '/api/conversations/' + conv.id)).code, 200);
  assert.equal((await req('GET', '/api/conversations/' + conv.id)).code, 404);
});

test('modifier un message : nouvelle branche, l’ancienne reste à un clic ; l’historique rejoué suit la branche', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'réponse A'; await message(conv, 'question A');
  reponse = 'réponse A2'; await message(conv, 'suite A');
  let l = (await req('GET', '/api/conversations/' + conv.id)).corps.messages;
  const cible = l.find(x => x.content === 'question A');
  reponse = 'réponse B';
  const m = await envoyer(conv, { editId: cible.id, content: 'question B' });
  assert.equal(m.content, 'réponse B');
  assert.deepEqual(echanges.map(x => x.content), ['question B'], 'l’IA ne voit que la nouvelle branche');
  l = (await req('GET', '/api/conversations/' + conv.id)).corps.messages;
  assert.deepEqual(l.map(x => x.content), ['question B', 'réponse B']);
  assert.equal(l[0].branches.length, 2); assert.equal(l[0].bi, 1);
  const r = (await req('POST', `/api/conversations/${conv.id}/branche`, { mid: l[0].id, idx: 0 })).corps;
  assert.deepEqual(r.messages.map(x => x.content), ['question A', 'réponse A', 'suite A', 'réponse A2']);
  assert.equal(r.messages[0].bi, 0);
  reponse = 'réponse A3'; await message(conv, 'et ensuite');
  assert.deepEqual(echanges.map(x => x.content), ['question A', 'réponse A', 'suite A', 'réponse A2', 'et ensuite']);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/branche`, { mid: r.messages[0].id, idx: 9 })).code, 404);
  assert.equal((await envoyer(conv, { editId: 'ffffffffffffffff', content: 'x' }).catch(() => null)), null, 'message inconnu');
});

test('modifier un message avec des fichiers : ils restent, sauf ceux retirés ; l’ancienne version garde les siens', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps, b64 = x => Buffer.from(x).toString('base64');
  const lire = async () => (await req('GET', '/api/conversations/' + conv.id)).corps.messages;
  await envoyer(conv, { content: 'regarde', files: [{ name: 'a.txt', data: b64('contenu-a') }, { name: 'vue.png', data: PNG.toString('base64') }, { name: 'c.txt', data: b64('contenu-c') }] });
  let u = (await lire())[0];
  assert.deepEqual(u.files.map(f => f.name), ['a.txt', 'vue.png', 'c.txt']);
  // Text only: every file stays (an older page does not send the list).
  await envoyer(conv, { editId: u.id, content: 'regarde bien' });
  u = (await lire())[0];
  assert.deepEqual(u.files.map(f => f.name), ['a.txt', 'vue.png', 'c.txt']);
  assert.match(u.content, /^regarde bien\n\n\[Attached file: a\.txt\]/); assert.match(u.content, /contenu-c/);
  // The first one taken off: neither the file nor its content goes to the AI; an unknown id adds nothing.
  await envoyer(conv, { editId: u.id, content: 'sans a', garder: [u.files[1].id, u.files[2].id, 'inconnu'] });
  u = (await lire())[0];
  assert.deepEqual(u.files.map(f => f.name), ['vue.png', 'c.txt']);
  assert.doesNotMatch(u.content, /a\.txt|contenu-a/); assert.match(u.content, /vue\.png/); assert.match(u.content, /contenu-c/);
  assert.doesNotMatch(echanges.at(-1).content, /contenu-a/);
  // No text left: a file is enough; nothing at all is refused.
  await envoyer(conv, { editId: u.id, content: '', garder: [u.files[1].id] });
  u = (await lire())[0];
  assert.deepEqual(u.files.map(f => f.name), ['c.txt']); assert.match(u.content, /^\(see the attached files\)\n\n\[Attached file: c\.txt\]/);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/messages`, { editId: u.id, content: '', garder: [], providerId: prov.id, model: 'essai' })).code, 400);
  await envoyer(conv, { editId: u.id, content: 'sans rien', garder: [] });
  u = (await lire())[0];
  assert.equal(u.content, 'sans rien'); assert.ok(!u.files);
  const r = (await req('POST', `/api/conversations/${conv.id}/branche`, { mid: u.id, idx: 0 })).corps;
  assert.deepEqual(r.messages[0].files.map(f => f.name), ['a.txt', 'vue.png', 'c.txt']);
});

test('partage d’une conversation : lecture seule, échappée, sans script, figée à la date du lien, révocable', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Réponse <script>alert(1)</script>'; await message(conv, 'Question <b>gras</b>');
  const p = (await req('POST', `/api/conversations/${conv.id}/partage`)).corps.partages.find(x => x.conv);
  assert.ok(p && p.token.length >= 43);
  await new Promise(r => setTimeout(r, 5));
  reponse = 'plus tard'; await message(conv, 'message-après-le-lien');
  const page = await fetch(base + '/p/' + p.token);
  const t = await page.text();
  assert.equal(page.status, 200);
  assert.match(t, /Question &lt;b&gt;gras&lt;\/b&gt;/); assert.match(t, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(t, /<script/i); assert.doesNotMatch(t, /message-après-le-lien/);
  assert.match(page.headers.get('content-security-policy'), /sandbox; default-src 'none'/);
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  await req('DELETE', `/api/conversations/${conv.id}/partage`);
  assert.equal((await fetch(base + '/p/' + p.token)).status, 404);
});

test('fichiers d’une IA sans outils (```file:), historique compact : pages et fichiers déjà donnés ne sont pas renvoyés', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Voici le script.\n```file:sauvegarde.sh\n#!/bin/sh\necho ok\n```\n```file:page.html\n<p>x</p>\n```\n```file:projet.zip\nimport os\n```';
  const m = await message(conv, 'un script de sauvegarde');
  assert.match(systeme, /# Files/);
  assert.deepEqual(m.files.map(f => f.name), ['sauvegarde.sh', 'page.html.txt', 'projet.zip.txt']);
  assert.match(systeme, /To give a \.zip, name each block « archive\.zip\/path/);
  const f = await fetch(base + `/api/conversations/${conv.id}/fichiers/${m.files[0].id}`, { headers: { cookie } });
  assert.equal(await f.text(), '#!/bin/sh\necho ok');
  reponse = 'ok'; await message(conv, 'merci');
  assert.match(echanges[1].content, /\[file sauvegarde\.sh given here\]/); assert.doesNotMatch(echanges[1].content, /echo ok/);
});

test('suivi de progression : un bloc plan devient titre et étapes, gardé avec la réponse, retiré de l’historique', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Je commence.\n```plan\nMise en production\n[x] Construire l’image\n[x] Lancer les tests\n[>] Publier\n[ ] Vérifier la CI\n```\nC’est parti.';
  const t = await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'mets en prod', providerId: prov.id, model: 'essai' }) })).text();
  const evs = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6)));
  assert.match(systeme, /```plan block/, 'chaque IA sait montrer sa progression');
  const p = evs.find(e => e.t === 'plan');
  assert.ok(p, 'la progression est envoyée pendant la réponse');
  assert.equal(p.plan.titre, 'Mise en production');
  assert.deepEqual(p.plan.etapes.map(e => e.etat), ['fait', 'fait', 'encours', 'attente']);
  const m = evs.find(e => e.t === 'done').message;
  assert.deepEqual(m.plan, p.plan, 'gardée avec la réponse');
  assert.ok(m.duree >= 0);
  reponse = 'ok'; await message(conv, 'merci');
  assert.ok(!echanges.some(x => /```plan/.test(x.content)), 'le bloc n’est pas renvoyé à l’IA');
  // Junk is dropped: no step, no plan; 20 steps at most.
  reponse = '```plan\nTitre seul\n```'; assert.equal((await message(conv, 'a')).plan, undefined);
  reponse = '```plan\nLong\n' + Array.from({ length: 30 }, (_, i) => `[ ] étape ${i}`).join('\n') + '\n```'; assert.equal((await message(conv, 'b')).plan.etapes.length, 20);
});

// A .zip made here: stored and deflated entries, a folder, a binary file and macOS clutter.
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

test('pièces jointes pour Ollama : un .zip est lu (liste + fichiers texte), un fichier de code aussi, le contexte suit', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const archive = zip([['cineva/', '', false], ['cineva/README.md', '# Cineva\nA movie night planner.', true], ['cineva/package.json', '{"name":"cineva"}', false],
    ['cineva/logo.png', PNG, false], ['__MACOSX/cineva/._README.md', 'x', false], ['cineva/src/app.kt', 'fun main() = println("hi")', true]]);
  reponse = 'vu';
  await envoyer(conv, { content: 'À quoi sert cette app ?', files: [{ name: 'Cineva.zip', data: archive.toString('base64') }, { name: 'outil.py', data: Buffer.from('print("bonjour")').toString('base64') }] });
  const u = echanges.at(-1).content;
  assert.match(u, /\[Attached file: Cineva\.zip, a zip archive of 5 files\. MuxAI has already opened it/);
  assert.match(u, /- cineva\/logo\.png \(\d+ bytes\)/);
  assert.match(u, /File cineva\/README\.md:\n````\n# Cineva\nA movie night planner\./);
  assert.match(u, /File cineva\/src\/app\.kt:/);
  assert.doesNotMatch(u, /File cineva\/logo\.png:|File __MACOSX/);
  assert.match(u, /\[Attached file: outil\.py\]\n````\nprint\("bonjour"\)/);
  assert.doesNotMatch(u, /not readable/);
  assert.ok(!corpsOllama.options || corpsOllama.options.num_ctx <= 8192, 'a short prompt keeps a small window');
  await envoyer(conv, { content: 'Et ce long texte ?', files: [{ name: 'long.txt', data: Buffer.from('mot '.repeat(15000)).toString('base64') }] });
  assert.ok(corpsOllama.options.num_ctx >= 16384 && corpsOllama.options.num_ctx <= 32768, String(corpsOllama.options.num_ctx));
});

test('un fichier joint avant la mise à jour (marqué illisible) est relu depuis sa copie gardée', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const archive = zip([['app/README.md', '# Cineva\nA movie night planner.', true]]);
  reponse = 'vu';
  // The old note, as 0.28 wrote it, next to the stored copy of the same file.
  await envoyer(conv, { content: `Regarde.\n\n[Attached file: Cineva.zip (application/zip, ${archive.length} bytes), not readable by this connector]`, files: [{ name: 'Cineva.zip', data: archive.toString('base64') }] });
  await envoyer(conv, { content: 'Tu peux le lire maintenant ?' });
  const ancien = echanges.find(m => m.role === 'user' && m.content.startsWith('Regarde.')).content;
  assert.doesNotMatch(ancien, /not readable/);
  assert.match(ancien, /File app\/README\.md:\n````\n# Cineva/);
});

test('une note de zip écrite par 0.29.0–0.29.2 reçoit la formulation claire', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'vu';
  await envoyer(conv, { content: 'Regarde.\n\n[Attached file: Cineva.zip, a zip archive of 3 files]\nFiles in the archive:\n- a.md (3 bytes)' });
  assert.match(echanges.at(-1).content, /a zip archive of 3 files\. MuxAI has already opened it for you/);
});

test('chaque IA apprend ses outils : Ollama a calculatrice, web, fichiers, pas de terminal sans machine', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'ok'; await message(conv, 'Que peux-tu faire ?');
  assert.match(systeme, /# Your tools in MuxAI/);
  assert.match(systeme, /`calculator` tool/); assert.match(systeme, /`web_search`/); assert.match(systeme, /`read_file`/); assert.match(systeme, /`create_file` tool/);
  assert.match(systeme, /No terminal: you cannot run commands/);
  assert.deepEqual(corpsOllama.tools.map(t => t.function.name), ['calculator', 'web_search', 'open_url', 'read_file', 'create_file']);
  assert.match(systeme, /```file:name blocks/);
  assert.match(systeme, /```questions block/);
  assert.doesNotMatch(systeme, /muxai-nav|linked machine/);
  assert.ok(systeme.indexOf('# Your tools in MuxAI') < systeme.indexOf('# Files'), 'the list comes before the details');
});

// Entries of a zip MuxAI made (central directory, stored or deflated).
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

test('zip d’une IA sans outils : blocs archive.zip/chemin → vrai zip ; un zip joint est modifié, le reste gardé octet pour octet', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  // A new archive from blocks.
  reponse = 'Voici.\n```file:site.zip/index.html\n<h1>Salut</h1>\n```\n```file:site.zip/css/style.css\nbody{margin:0}\n```\n```file:site.zip/../../etc/passwd\nnon\n```';
  let m = await envoyer(conv, { content: 'un petit site en zip' });
  assert.deepEqual(m.files.map(f => [f.name, f.type]), [['site.zip', 'application/zip']]);
  let z = entreesZip(Buffer.from(await (await fetch(base + `/api/conversations/${conv.id}/fichiers/${m.files[0].id}`, { headers: { cookie } })).arrayBuffer()));
  assert.deepEqual(Object.keys(z).sort(), ['css/style.css', 'index.html'], 'a path that climbs out of the archive is dropped');
  assert.equal(z['index.html'].toString(), '<h1>Salut</h1>');
  // Changing an attached zip: only the given files change, a binary file stays as it was, [delete] removes.
  const archive = zip([['cineva/README.md', '# Cineva', true], ['cineva/package.json', '{"name":"cineva"}', false], ['cineva/logo.png', PNG, false], ['cineva/app.js', 'ancien()', true]]);
  reponse = 'vu';
  await envoyer(conv, { content: 'modifie-le', files: [{ name: 'Cineva.zip', data: archive.toString('base64') }] });
  assert.match(echanges.at(-1).content, /```file:Cineva\.zip\/path blocks/);
  reponse = 'Fait.\n```file:Cineva.zip/cineva/app.js\nnouveau()\n```\n```file:Cineva.zip/cineva/src/ajout.js\nplus()\n```\n```file:Cineva.zip/cineva/package.json\n[delete]\n```';
  m = await envoyer(conv, { content: 'vas-y' });
  assert.deepEqual(m.files.map(f => f.name), ['Cineva.zip']);
  z = entreesZip(Buffer.from(await (await fetch(base + `/api/conversations/${conv.id}/fichiers/${m.files[0].id}`, { headers: { cookie } })).arrayBuffer()));
  assert.deepEqual(Object.keys(z).sort(), ['cineva/README.md', 'cineva/app.js', 'cineva/logo.png', 'cineva/src/ajout.js']);
  assert.equal(z['cineva/app.js'].toString(), 'nouveau()');
  assert.equal(z['cineva/README.md'].toString(), '# Cineva');
  assert.ok(z['cineva/logo.png'].equals(Buffer.from(PNG)), 'binary file kept byte for byte');
  reponse = '';
});
