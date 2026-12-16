'use strict';
// Design mode and image generation: against a fake Ollama (an AI without file tools), a fake ComfyUI and a fake
// OpenAI-compatible images API.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// Fake Ollama: answers what the test put in `reponse`, and remembers the system prompt it got.
let reponse = '', systeme = '', echanges = [];
const ollama = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    if (rq.url === '/api/tags') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ models: [{ name: 'essai' }] })); }
    const j = JSON.parse(b || '{}'); echanges = (j.messages || []).filter(m => m.role !== 'system'); systeme = ((j.messages || []).find(m => m.role === 'system') || {}).content || '';
    rs.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    rs.end(JSON.stringify({ message: { content: reponse } }) + '\n' + JSON.stringify({ done: true }) + '\n');
  });
});
// Fake ComfyUI: one checkpoint, a prompt finished at the second look at its history.
const graphes = []; let vues = 0;
const comfy = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    const u = new URL(rq.url, 'http://x'), jsonOk = v => { rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(v)); };
    if (u.pathname === '/object_info/CheckpointLoaderSimple') return jsonOk({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['sd15-essai.safetensors', 'autre.safetensors']] } } } });
    if (u.pathname === '/prompt') { graphes.push(JSON.parse(b).prompt); vues = 0; return jsonOk({ prompt_id: 'p' + graphes.length, number: 1 }); }
    if (u.pathname.startsWith('/history/')) {
      const id = u.pathname.split('/').pop();
      if (++vues < 2) return jsonOk({});
      return jsonOk({ [id]: { status: { status_str: 'success', completed: true }, outputs: { 9: { images: [{ filename: 'MuxAI_00001_.png', subfolder: '', type: 'output' }] } } } });
    }
    if (u.pathname === '/view') { rs.writeHead(200, { 'Content-Type': 'image/png' }); return rs.end(PNG); }
    rs.writeHead(404); rs.end();
  });
});
// Fake OpenAI-compatible images API (checks the key).
const demandes = [];
const oai = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    demandes.push({ auth: rq.headers.authorization, corps: JSON.parse(b || '{}') });
    rs.writeHead(rq.headers.authorization === 'Bearer cle-images-essai' ? 200 : 401, { 'Content-Type': 'application/json' });
    rs.end(JSON.stringify(rq.headers.authorization === 'Bearer cle-images-essai' ? { data: [{ b64_json: PNG.toString('base64') }] } : { error: { message: 'bad key' } }));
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
  for (const s of [ollama, comfy, oai]) await new Promise(r => s.listen(0, '127.0.0.1', r));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_IMAGES: '1', MUXAI_PREVIEW_HOST: 'preview.test', MUXAI_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-design-')) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  prov = (await req('POST', '/api/providers', { type: 'ollama', name: 'Ollama', baseUrl: adresse(ollama) })).corps;
  await req('POST', '/api/users', { name: 'alice', password: 'mot-de-passe-solide-2', role: 'user' });
  const l = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'alice', password: 'mot-de-passe-solide-2' }) });
  cookieUser = (l.headers.get('set-cookie') || '').split(';')[0];
});
after(() => { proc?.kill('SIGKILL'); for (const s of [ollama, comfy, oai]) s.close(); });

test('design : l’IA sans outils de fichiers donne un bloc html, gardé comme version du design', async () => {
  const conv = (await req('POST', '/api/conversations', { design: true })).corps;
  assert.equal(conv.design, true);
  reponse = 'Voici la page.\n\n```html\n<!doctype html>\n<html><body><h1>v1</h1></body></html>\n```';
  const m1 = await message(conv, 'une page d’accueil');
  assert.match(systeme, /Design mode/); assert.match(systeme, /single ```html code block/);
  assert.deepEqual(m1.files.map(f => [f.name, f.type]), [['design-v1.html', 'text/html']]);
  reponse = 'Titre changé.\n```html\n<!DOCTYPE html><html><body><h1>v2</h1></body></html>\n```';
  const m2 = await message(conv, 'change le titre');
  assert.equal(m2.files[0].name, 'design-v2.html');
  const page = await fetch(base + `/api/conversations/${conv.id}/fichiers/${m2.files[0].id}?voir=1`, { headers: { cookie } });
  assert.match(await page.text(), /<h1>v2<\/h1>/);
  assert.match(page.headers.get('content-security-policy'), /^sandbox /, 'le design tourne dans un bac à sable, jamais sur l’origine de MuxAI');
  const pk = await fetch(base + `/api/conversations/${conv.id}/fichiers/${m2.files[0].id}?voir=1&pick=1`, { headers: { cookie } });
  assert.match(pk.headers.get('content-security-policy'), /^sandbox /, 'le mode Commenter reste dans le bac à sable');
  const t = await pk.text(); assert.match(t, /<h1>v2<\/h1>/); assert.match(t, /muxai:'picked'/);
  assert.doesNotMatch(await (await fetch(base + `/api/conversations/${conv.id}/fichiers/${m2.files[0].id}`, { headers: { cookie } })).text(), /muxai/, 'le téléchargement reste la page telle quelle');
  // A normal conversation: no design note; a snippet stays text (only a whole page opens the canvas).
  const autre = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Un bouton :\n```html\n<button>OK</button>\n```';
  const m3 = await message(autre, 'un exemple de bouton');
  assert.doesNotMatch(systeme, /Design mode/); assert.equal(m3.files, undefined);
  assert.equal((await req('GET', '/api/conversations/' + autre.id)).corps.conv.design, false);
});

test('design : pistes côte à côte, version modifiée à la main, base de la réponse suivante', async () => {
  const conv = (await req('POST', '/api/conversations', { design: true })).corps;
  reponse = 'Trois pistes.\n```html\n<!doctype html><html><body><h1>A</h1></body></html>\n```\n```html\n<!doctype html><html><body><h1>B</h1></body></html>\n```\n```html\n<!doctype html><html><body><h1>C</h1></body></html>\n```';
  const m1 = await message(conv, 'une page, propose des pistes');
  assert.match(systeme, /Directions/); assert.match(systeme, /muxai-tweaks/); assert.match(systeme, /class="slide"/);
  assert.deepEqual(m1.files.map(f => f.name), ['design-v1-a.html', 'design-v1-b.html', 'design-v1-c.html']);
  // The person keeps direction B, edits its text by hand: a new version, never sent to the AI as one of its answers.
  assert.equal((await req('POST', `/api/conversations/${conv.id}/design`, { html: '<h1>pas une page</h1>' })).code, 400);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/design`, { html: '<!doctype html><html><body><h1>B modifiée</h1></body></html>' }, cookieUser)).code, 404, 'seulement son auteur');
  const r = (await req('POST', `/api/conversations/${conv.id}/design`, { html: '<!doctype html><html><body><h1>B modifiée</h1></body></html>' })).corps;
  assert.equal(r.message.manuel, true); assert.equal(r.message.files[0].name, 'design-v2.html');
  assert.equal((await req('POST', `/api/conversations/${conv.id}/messages`, { regenerate: true, providerId: prov.id, model: 'essai' })).code, 409, 'pas de « régénérer » sur une version faite à la main');
  reponse = 'Bouton ajouté.\n```html\n<!doctype html><html><body><h1>B modifiée</h1><button>Go</button></body></html>\n```';
  const m3 = await message(conv, 'ajoute un bouton');
  assert.match(systeme, /# Current design[\s\S]*B modifiée/, 'l’IA repart de la version modifiée');
  assert.ok(echanges.every(m => m.content !== ''), 'la version manuelle n’est pas envoyée comme une réponse');
  assert.equal(echanges.at(-1).role, 'user');
  assert.equal(m3.files[0].name, 'design-v3.html');
  reponse = 'Ok.';
  await message(conv, 'merci');
  assert.doesNotMatch(systeme, /# Current design/, 'sa nouvelle page devient la base');
  // An older version picked in the canvas before sending: the AI starts from it.
  await fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'reprends la piste C', designFid: m1.files[2].id, providerId: prov.id, model: 'essai' }) }).then(x => x.text());
  assert.match(systeme, /# Current design[\s\S]*<h1>C<\/h1>/);
});

test('design : outils de la page (réglages, présentation, impression), export PowerPoint, lien de partage', async () => {
  const conv = (await req('POST', '/api/conversations', { design: true })).corps;
  reponse = '```html\n<!doctype html><html><head><style>:root{--gap:16px}</style><script type="application/json" id="muxai-tweaks">[{"var":"--gap","label":"Spacing","min":0,"max":48,"step":2,"unit":"px","value":16}]</script></head><body>'
    + '<section class="slide"><h1>Plan &amp; objectifs</h1><p>Premier point</p><ul><li>Détail un</li><li>Détail &lt;deux&gt;</li></ul></section><section class="slide"><h2>Résultats</h2><p>Hausse de 12 %</p></section></body></html>\n```';
  const m = await message(conv, 'un deck de deux slides');
  const f = m.files[0], url = `/api/conversations/${conv.id}/fichiers/${f.id}`;
  for (const q of ['present', 'print']) {
    const r = await fetch(base + url + `?voir=1&${q}=1`, { headers: { cookie } });
    assert.match(r.headers.get('content-security-policy'), /^sandbox /); assert.match(await r.text(), /id="muxai-js"/);
  }
  const x = await fetch(base + url + '/pptx', { headers: { cookie } });
  assert.equal(x.status, 200); assert.match(x.headers.get('content-disposition'), /design-v1\.pptx/);
  const zipb = Buffer.from(await x.arrayBuffer());
  assert.equal(zipb.readUInt32LE(0), 0x04034b50, 'un vrai zip');
  // Every part of the zip: its CRC and sizes match its content.
  const zlib = require('node:zlib'), parts = {};
  for (let o = 0; zipb.readUInt32LE(o) === 0x04034b50;) {
    const nl = zipb.readUInt16LE(o + 26), cl = zipb.readUInt32LE(o + 18), nom = zipb.toString('utf8', o + 30, o + 30 + nl);
    parts[nom] = zlib.inflateRawSync(zipb.subarray(o + 30 + nl, o + 30 + nl + cl)).toString('utf8'); o += 30 + nl + cl;
  }
  assert.ok(parts['ppt/slides/slide2.xml'] && !parts['ppt/slides/slide3.xml'], 'une diapositive par section');
  assert.match(parts['ppt/slides/slide1.xml'], /<a:t>Plan &amp; objectifs<\/a:t>[\s\S]*<a:t>Détail &lt;deux&gt;<\/a:t>/);
  if (process.env.MUXAI_PPTX_OUT) fs.writeFileSync(process.env.MUXAI_PPTX_OUT, zipb);
  assert.equal((await fetch(base + url + '/pptx', { headers: { cookie: cookieUser } })).status, 404);
  // Share: a read-only link, for this page only, sandboxed, revocable.
  assert.equal((await req('POST', url + '/partage', null, cookieUser)).code, 404);
  const p = (await req('POST', url + '/partage')).corps.partages;
  assert.equal(p.length, 1); assert.match(p[0].token, /^[\w-]{43}$/);
  assert.deepEqual((await req('POST', url + '/partage')).corps.partages, p, 'le même lien une deuxième fois');
  assert.deepEqual((await req('GET', '/api/conversations/' + conv.id)).corps.partages, p);
  const pub = await fetch(base + '/p/' + p[0].token);
  assert.equal(pub.status, 200);
  assert.match(pub.headers.get('content-security-policy'), /^sandbox [^;]*;[^;]*; frame-ancestors 'none'/);
  assert.match(pub.headers.get('x-robots-tag'), /noindex/);
  const corps = await pub.text(); assert.match(corps, /Plan &amp; objectifs/); assert.doesNotMatch(corps, /muxai-js/);
  assert.equal((await fetch(base + '/p/' + 'x'.repeat(43))).status, 404);
  await req('DELETE', url + '/partage');
  assert.equal((await fetch(base + '/p/' + p[0].token)).status, 404, 'lien révoqué');
  // Publish: the version under a chosen name on the preview host, which serves nothing else.
  const surApercu = (chemin, methode = 'GET') => new Promise((ok, ko) => {
    const u = new URL(base); const r = http.request({ host: u.hostname, port: u.port, path: chemin, method: methode, headers: { host: 'preview.test' } }, rs => { let b = ''; rs.on('data', d => { b += d; }); rs.on('end', () => ok({ code: rs.statusCode, h: rs.headers, corps: b })); });
    r.on('error', ko); r.end();
  });
  assert.equal((await req('POST', url + '/publication', { nom: 'la-demo' }, cookieUser)).code, 404, 'pas la conversation d’un autre');
  assert.equal((await req('POST', url + '/publication', { nom: 'La Démo!' })).code, 400);
  const pb = (await req('POST', url + '/publication', { nom: 'la-demo' })).corps;
  assert.equal(pb.apercu, 'preview.test'); assert.deepEqual(pb.publications, [{ fid: f.id, nom: 'la-demo' }]);
  assert.deepEqual((await req('GET', '/api/conversations/' + conv.id)).corps.publications, pb.publications);
  const vue = await surApercu('/la-demo');
  assert.equal(vue.code, 200); assert.match(vue.corps, /Plan &amp; objectifs/); assert.doesNotMatch(vue.corps, /muxai-js/);
  assert.match(vue.h['content-security-policy'], /^sandbox /); assert.doesNotMatch(vue.h['content-security-policy'], /allow-same-origin/);
  for (const autre of ['/', '/api/boot', '/healthz', '/p/' + p[0].token, '/icone-512.png', '/inconnue']) assert.equal((await surApercu(autre)).code, 404, autre);
  assert.equal((await surApercu('/la-demo', 'POST')).code, 405);
  assert.equal((await fetch(base + '/la-demo')).status, 404, 'rien sur l’adresse de MuxAI');
  const conv2 = (await req('POST', '/api/conversations', { design: true }, cookieUser)).corps;
  reponse = '```html\n<!doctype html><html><body><p>autre</p></body></html>\n```';
  const m2 = await (async () => { const t = await (await fetch(base + `/api/conversations/${conv2.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: cookieUser }, body: JSON.stringify({ content: 'x', providerId: prov.id, model: 'essai' }) })).text(); return t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done'); })();
  if (m2 && m2.message && m2.message.files && m2.message.files[0]) {
    assert.equal((await req('POST', `/api/conversations/${conv2.id}/fichiers/${m2.message.files[0].id}/publication`, { nom: 'la-demo' }, cookieUser)).code, 409, 'nom pris par un autre compte');
  }
  await req('DELETE', url + '/publication');
  assert.equal((await surApercu('/la-demo')).code, 404, 'page retirée');
});

test('images : seul un administrateur règle un générateur ; la clé ne revient jamais', async () => {
  assert.equal((await req('POST', '/api/images', { type: 'comfyui', name: 'ComfyUI', url: adresse(comfy) }, cookieUser)).code, 403);
  assert.equal((await req('POST', '/api/images', { type: 'comfyui', name: 'X', url: 'file:///etc/passwd' })).code, 400);
  assert.equal((await req('POST', '/api/images', { type: 'comfyui', name: 'X', url: adresse(comfy), workflow: '{"nodes":[]}' })).code, 400, 'un workflow « normal » au lieu d’un export API');
  assert.equal((await req('POST', '/api/images', { type: 'comfyui', name: 'X', url: adresse(comfy), workflow: '{"1":{"class_type":"X","inputs":{}}}' })).code, 400, 'sans {{prompt}}');
  const o = (await req('POST', '/api/images', { type: 'openai', name: 'API images', url: adresse(oai) + '/v1', apiKey: 'cle-images-essai', model: 'gpt-image-1' })).corps;
  assert.equal(o.hasKey, true); assert.equal(o.apiKey, undefined);
  assert.doesNotMatch(JSON.stringify((await req('GET', '/api/boot')).corps), /cle-images-essai/);
  const vu = (await req('GET', '/api/images', null, cookieUser)).corps;
  assert.deepEqual(Object.keys(vu[0]).sort(), ['id', 'name', 'type'], 'un utilisateur ne voit que le nom et le type');
  await req('DELETE', '/api/images/' + o.id);
});

test('images : ComfyUI génère depuis /image, l’image est gardée avec la conversation', async () => {
  const g = (await req('POST', '/api/images', { type: 'comfyui', name: 'ComfyUI', url: adresse(comfy), negative: 'flou' })).corps;
  assert.deepEqual((await req('GET', `/api/images/${g.id}/modeles`)).corps.modeles, ['sd15-essai.safetensors', 'autre.safetensors']);
  const conv = (await req('POST', '/api/images/studio', {}, cookieUser)).corps;
  assert.equal(conv.studio, true);
  assert.equal((await req('POST', '/api/images/studio', {}, cookieUser)).corps.id, conv.id, 'un seul studio par personne');
  const t = await (await fetch(base + `/api/conversations/${conv.id}/images`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: cookieUser }, body: JSON.stringify({ prompt: 'un phare', width: 5000, height: 300, steps: 500, seed: 42, n: 9 }) })).text();
  const fin = t.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.t === 'done').message;
  assert.equal(fin.error, undefined);
  assert.deepEqual(fin.files.map(f => [f.name, f.type]), [['image-42.png', 'image/png']]);
  const gr = graphes.at(-1);
  assert.equal(gr[4].inputs.ckpt_name, 'sd15-essai.safetensors', 'premier modèle de ComfyUI par défaut');
  assert.equal(gr[6].inputs.text, 'un phare'); assert.equal(gr[7].inputs.text, 'flou');
  assert.deepEqual([gr[5].inputs.width, gr[5].inputs.height, gr[5].inputs.batch_size, gr[3].inputs.steps, gr[3].inputs.seed], [2048, 320, 4, 80, 42], 'réglages bornés, multiples de 64');
  const img = await fetch(base + `/api/conversations/${conv.id}/fichiers/${fin.files[0].id}?voir=1`, { headers: { cookie: cookieUser } });
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  assert.equal((await fetch(base + `/api/conversations/${conv.id}/fichiers/${fin.files[0].id}?voir=1`, { headers: { cookie } })).status, 404, 'l’image n’est qu’à son auteur');
  await req('DELETE', '/api/images/' + g.id);
});

test('images : un workflow ComfyUI exporté, rempli avec les réglages', async () => {
  const wf = { 1: { class_type: 'CLIPTextEncode', inputs: { text: 'style net, {{prompt}}' } }, 2: { class_type: 'KSampler', inputs: { seed: '{{seed}}', steps: '{{steps}}' } }, 3: { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}', batch_size: 1 } } };
  const g = (await req('POST', '/api/images', { type: 'comfyui', name: 'Flux', url: adresse(comfy), workflow: JSON.stringify(wf) })).corps;
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const t = await (await fetch(base + `/api/conversations/${conv.id}/images`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ imagerId: g.id, prompt: 'un chat', seed: 7, steps: 4, width: 768, height: 512 }) })).text();
  assert.match(t, /image-7\.png/);
  assert.deepEqual(graphes.at(-1), { 1: { class_type: 'CLIPTextEncode', inputs: { text: 'style net, un chat' } }, 2: { class_type: 'KSampler', inputs: { seed: 7, steps: 4 } }, 3: { class_type: 'EmptyLatentImage', inputs: { width: 768, height: 512, batch_size: 1 } } });
  await req('DELETE', '/api/images/' + g.id);
});

test('images : une IA demande une image dans sa réponse, elle est jointe à la réponse', async () => {
  const g = (await req('POST', '/api/images', { type: 'openai', name: 'API images', url: adresse(oai) + '/v1', apiKey: 'cle-images-essai', model: 'gpt-image-1' })).corps;
  const conv = (await req('POST', '/api/conversations', {})).corps;
  reponse = 'Voilà.\n```image\n{"prompt": "a red fox in snow", "width": 1024, "height": 1024}\n```';
  const m = await message(conv, 'dessine un renard');
  assert.match(systeme, /# Images/); assert.match(systeme, /API images/);
  assert.equal(m.error, undefined);
  assert.deepEqual(m.files.map(f => f.type), ['image/png']);
  assert.ok(m.tools.some(t => t.name === 'Image' && /red fox/.test(t.detail)));
  assert.deepEqual(demandes.at(-1), { auth: 'Bearer cle-images-essai', corps: { prompt: 'a red fox in snow', n: 1, size: '1024x1024', model: 'gpt-image-1' } });
  await req('PATCH', '/api/images/' + g.id, { apiKey: 'mauvaise' });
  const m2 = await message(conv, 'encore');
  assert.match(m2.error, /API images answered 401: bad key/, 'l’erreur du générateur est dite, la réponse est gardée');
  assert.match(m2.content, /Voilà/);
  await req('DELETE', '/api/images/' + g.id);
});
