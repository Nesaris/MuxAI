'use strict';
// Default skills of a project, and the questions form every AI is told about.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

// A stored (uncompressed) zip, as codeload.github.com serves a repository.
function zipEssai(entrees) {
  const loc = [], cen = []; let o = 0;
  for (const [nom, txt] of Object.entries(entrees)) {
    const n = Buffer.from(nom), d = Buffer.from(txt), crc = require('node:zlib').crc32(d);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(o, 42);
    loc.push(h, n, d); cen.push(c, n); o += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cen.length / 2, 8); e.writeUInt16LE(cen.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(o, 16);
  return Buffer.concat([...loc, cd, e]);
}
let systeme = '', reponse = '';
const ollama = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    if (/^\/o\/r\/zip\/(HEAD|main)$/.test(rq.url)) { rs.writeHead(200, { 'Content-Type': 'application/zip' }); return rs.end(zipEssai({ 'r-HEAD/README.md': '# r', 'r-HEAD/skills/alpha/SKILL.md': '---\nname: alpha\ndescription: A\n---\nAlpha.', 'r-HEAD/skills/beta/SKILL.md': '---\nname: beta\ndescription: B\n---\nBeta.' })); }
    if (rq.url.startsWith('/o/')) { rs.writeHead(404); return rs.end(); }
    if (rq.url === '/api/tags') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ models: [{ name: 'essai' }] })); }
    { const sys = ((JSON.parse(b || '{}').messages || []).find(m => m.role === 'system') || {}).content || ''; if (sys.includes('# Replies')) systeme = sys; }   // title requests aside
    rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    rs.end(JSON.stringify({ message: { content: reponse || 'Deux questions.\n```questions\n{"questions":[{"question":"Which layout?","options":["Sidebar","Top bar"]}]}\n```' } }) + '\n' + JSON.stringify({ done: true }) + '\n');
  });
});
let proc, base, cookie, prov;
const req = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie }, body: corps ? JSON.stringify(corps) : undefined }).then(async r => ({ code: r.status, corps: await r.json() }));

before(async () => {
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-proj-')), MUXAI_CODELOAD: 'http://127.0.0.1:' + ollama.address().port }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  prov = (await req('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:' + ollama.address().port })).corps;
});
after(() => { proc?.kill('SIGKILL'); ollama.close(); });

const skill = async nom => (await req('POST', '/api/skills', { name: 'SKILL.md', data: Buffer.from(`---\nname: ${nom}\ndescription: test skill ${nom}\n---\nDo it well.\n`).toString('base64') })).corps.skills[0];

test('un projet active ses skills par défaut dans chaque nouvelle conversation', async () => {
  const a = await skill('audit-essai'), b = await skill('redaction-essai');
  const p = (await req('POST', '/api/projects', { name: 'Essai', skillIds: [a.id, 'inconnu', a.id] })).corps;
  assert.deepEqual(p.skillIds, [a.id], 'seulement des skills installés, sans doublon');
  const c1 = (await req('POST', '/api/conversations', { projectId: p.id })).corps;
  assert.deepEqual(c1.skillIds, [a.id]);
  const c2 = (await req('POST', '/api/conversations', { projectId: p.id, skillIds: [b.id] })).corps;
  assert.deepEqual(c2.skillIds, [b.id], 'ce qui est coché avant le premier message l’emporte');
  const c3 = (await req('POST', '/api/conversations', { projectId: p.id, skillIds: [] })).corps;
  assert.deepEqual(c3.skillIds, [], 'tout décocher reste possible');
  assert.deepEqual((await req('POST', '/api/conversations', {})).corps.skillIds, [], 'hors projet : aucun');
  await req('DELETE', '/api/skills/' + a.id);
  assert.deepEqual((await req('GET', '/api/boot')).corps.projects.find(x => x.id === p.id).skillIds, [], 'un skill retiré quitte aussi les projets');
});

test('toutes les IA savent poser des questions en formulaire', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const t = await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'fais-moi une page', providerId: prov.id, model: 'essai' }) })).text();
  assert.match(systeme, /# Asking questions/); assert.match(systeme, /```questions/);
  assert.match(systeme, /# Visual answers/); assert.match(systeme, /```pipeline/);
  const fin = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message;
  assert.match(fin.content, /```questions\n\{"questions"/, 'le bloc est gardé tel quel : l’interface en fait le formulaire');
});

test('l’IA ouvre le design toute seule quand elle rend une page entière', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  assert.equal(conv.design, false);
  reponse = 'Voici la page.\n```html\n<!doctype html><html><body><h1>Accueil</h1></body></html>\n```';
  const t = await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'dessine une page d’accueil', providerId: prov.id, model: 'essai' }) })).text();
  reponse = '';
  assert.match(systeme, /# Design canvas/, 'hors mode design, l’IA sait qu’elle peut ouvrir le canevas');
  const fin = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message;
  assert.ok((fin.files || []).some(f => f.type === 'text/html'), 'la page devient la première version');
  assert.equal((await req('GET', '/api/conversations/' + conv.id)).corps.conv.design, true);
  // Closed by the user: the next page does not reopen it; turned back on, it opens again.
  assert.equal((await req('PATCH', '/api/conversations/' + conv.id, { design: false })).corps.design, false);
  reponse = 'Encore.\n```html\n<!doctype html><html><body><h1>v2</h1></body></html>\n```';
  await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'une autre', providerId: prov.id, model: 'essai' }) })).text();
  reponse = '';
  assert.equal((await req('GET', '/api/conversations/' + conv.id)).corps.conv.design, false, 'fermé par l’utilisateur, il reste fermé');
  assert.equal((await req('PATCH', '/api/conversations/' + conv.id, { design: true })).corps.design, true);
});

test('une page renvoyée en réponse à un fichier joint n’ouvre pas le design', async () => {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Voici index.html :\n```html\n<!doctype html><html><body><h1>Site</h1></body></html>\n```';
  const files = [{ name: 'index.html', data: Buffer.from('<!doctype html><html><body><h1>Site</h1></body></html>').toString('base64') }];
  await (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'analyse ce projet', files, providerId: prov.id, model: 'essai' }) })).text();
  reponse = '';
  assert.equal((await req('GET', '/api/conversations/' + conv.id)).corps.conv.design, false);
});

test('la génération d’images est coupée pour l’instant', async () => {
  assert.equal((await req('GET', '/api/images')).code, 404);
  assert.equal((await req('POST', '/api/images', { type: 'comfyui', name: 'X', url: 'http://192.0.2.10:8188' })).code, 404);
  assert.deepEqual((await req('GET', '/api/boot')).corps.imagers, []);
  assert.doesNotMatch(systeme, /# Images/);
});

test('« npx skills add owner/repo » dans un message : MuxAI installe les skills lui-même et le dit à l’IA', async () => {
  const envoyer = async content => { const conv = (await req('POST', '/api/conversations', {})).corps; return (await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content, providerId: prov.id, model: 'essai' }) })).text(); };
  reponse = 'Installé.';
  let t = await envoyer('installe ce skill : npx skills@latest add o/r --skill beta');
  assert.match(systeme, /# Skills installed by MuxAI[\s\S]*: beta\./);
  assert.match(t, /Installed in MuxAI: beta/, 'l’action est visible dans le message');
  assert.deepEqual((await req('GET', '/api/skills')).corps.map(k => k.nom).filter(n => /^(alpha|beta)$/.test(n)), ['beta'], '--skill ne prend que celui demandé');
  await envoyer('\`npx skills add https://github.com/o/r\`');
  assert.deepEqual((await req('GET', '/api/skills')).corps.map(k => k.nom).filter(n => /^(alpha|beta)$/.test(n)).sort(), ['alpha', 'beta']);
  await envoyer('npx skills add o/absent');
  assert.match(systeme, /# Skills install failed[\s\S]*not found/i, 'un échec est dit à l’IA, qui le dit à l’utilisateur');
  await envoyer('les skills add du sens à ma vie');
  assert.doesNotMatch(systeme, /# Skills install/, 'sans commande, rien');
  const page = await req('POST', '/api/skills', { url: 'npx skills add o/r -s alpha' });
  assert.deepEqual(page.corps.skills.map(k => k.nom), ['alpha'], 'la page Skills prend aussi la commande ou « compte/depot »');
  reponse = '';
});

test('une description de skill sur plusieurs lignes (« >- » ou « | ») est lue en entier', async () => {
  const md = '---\nname: plusieurs-lignes\ndescription: >-\n  Première ligne\n  et la suite.\nmetadata:\n  version: 1\n---\nCorps.\n';
  const k = (await req('POST', '/api/skills', { name: 'SKILL.md', data: Buffer.from(md).toString('base64') })).corps.skills[0];
  assert.equal(k.description, 'Première ligne et la suite.');
  const md2 = '---\nname: "barre"\ndescription: |\n  a\n  b\n---\nx';
  assert.equal((await req('POST', '/api/skills', { name: 'SKILL.md', data: Buffer.from(md2).toString('base64') })).corps.skills[0].description, 'a\nb');
});

test('skills rangés dans des dossiers : à la main, ou par l’IA avec un bloc ```skills', async () => {
  const a = await skill('dossier-un'), b = await skill('dossier-deux');
  let r = await req('PATCH', '/api/skills/' + a.id, { dossier: '  Design/UI\n' });
  assert.equal(r.corps.dossier, 'Design/UI', 'nom de dossier nettoyé, « / » fait un sous-dossier');
  r = await req('POST', '/api/skills/dossiers', { dossiers: { [b.id]: 'Réseau', inconnu: 'X' } });
  assert.deepEqual(r.corps.ok, ['dossier-deux']);
  // The AI sees the list and the format only when the message is about skills.
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const envoyer = content => fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content, providerId: prov.id, model: 'essai' }) }).then(x => x.text());
  reponse = 'Bonjour.';
  await envoyer('bonjour');
  assert.doesNotMatch(systeme, /# Skills\n/);
  reponse = 'Je les range.\n```skills\n{"folders": {"dossier-un": "Rédaction", "dossier-deux": ""}, "install": ["https://github.com/o/r/blob/main/skills/beta/SKILL.md"]}\n```';
  const t = await envoyer('range mes skills par thème');
  assert.match(systeme, /# Skills\n[\s\S]*```skills[\s\S]*- dossier-un · Design\/UI · test skill dossier-un/);
  assert.match(t, /Installed: beta/, 'un lien vers un SKILL.md GitHub installe son dossier');
  assert.match(t, /Sorted into folders: 2 skills/);
  assert.match(t, /"skillsFait":true/);
  const l = (await req('GET', '/api/skills')).corps;
  assert.equal(l.find(k => k.nom === 'dossier-un').dossier, 'Rédaction');
  assert.equal(l.find(k => k.nom === 'dossier-deux').dossier, '', '"" sort du dossier');
  reponse = '';
});

test('installer un skill depuis un lien : page web publique seulement, pas d’adresse privée', async () => {
  for (const url of ['http://127.0.0.1/skill', 'http://192.168.1.10/SKILL.md', 'https://intranet.local/x']) {
    const r = await req('POST', '/api/skills', { url });
    assert.ok(r.code >= 400, url);
    assert.match(r.corps.error, /private network|not reachable|Unknown site/i, url);
  }
  const r = await req('POST', '/api/skills', { url: 'https://github.com/o/r/tree/HEAD/skills/alpha' });
  assert.deepEqual(r.corps.skills.map(k => k.nom), ['alpha']);
});

test('project form: the default skills are grouped by folder, one box ticks a whole folder', () => {
  const index = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(index, /k: 'skillIds', label: 'Skills activés par défaut', type: 'checks', options: [^\n]*groups: tousDossiers\(\)\.filter\(g => g\.direct\.length\)/);
  assert.match(index, /tout\.addEventListener\('change', \(\) => \{ for \(const c of cases\) c\.checked = tout\.checked; maj\(\); \}\)/, 'the folder box ticks or unticks its skills');
  assert.match(index, /tout\.indeterminate = n > 0 && n < cases\.length/, 'a folder half ticked shows it');
  assert.match(index, /const tout = h\('input', \{ type: 'checkbox', 'aria-label'/, 'the folder box has no name: it is not sent with the form');
  assert.match(index, /'Tout cocher \/ décocher'/);
});
