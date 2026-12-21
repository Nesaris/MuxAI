'use strict';
// The built-in browser: an AI drives it with muxai-nav (its run ticket), the device agent runs it, the owner watches the
// last frame and can take control. First with a linked machine played by the test, then (when MUXAI_TEST_NAVIGATEUR
// points at a Chrome or Chromium) with the real agent and a real headless browser on a local page.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const NAV = path.join(racine, 'agent', 'muxai-nav.js');
const MOT = 'mot-de-passe-solide-1';
const IMAGE = Buffer.from('image-jpeg-de-test').toString('base64');
let proc, base, cookie, tmp;
const req = (m, chemin, corps, extra = {}) => fetch(base + chemin, { method: m, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), cookie, ...extra }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }));
const attendre = async (f, ms = 8000) => { const fin = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > fin) return null; await new Promise(r => setTimeout(r, 50)); } };
const nav = (ticket, ...args) => new Promise(ok => {
  const ch = spawn(process.execPath, [NAV, ...args], { env: { ...process.env, MUXAI_SERVER: base, MUXAI_PUSH_URL: '', MUXAI_PUSH_TICKET: ticket } });
  let out = '', err = ''; ch.stdout.on('data', d => { out += d; }); ch.stderr.on('data', d => { err += d; });
  ch.on('close', code => ok({ code, out: out.trim(), err: err.trim() }));
});

// A linked machine played by the test: keeps the CLI jobs (so the run and its ticket stay alive), answers browser jobs.
function appareil(jeton, version) {
  const a = { jobs: [], nav: [], stop: false, page: { url: '', titre: '' } };
  const poster = (route, corps) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify(corps) });
  (async () => {
    while (!a.stop) {
      try {
        const r = await poster('/api/device/poll', { info: { hostname: 'essai', platform: 'linux x64', version, clis: ['claude 2.0'], navigateur: 'chrome' } });
        for (const job of (await r.json()).jobs || []) {
          a.jobs.push(job);
          if (job.cmd) poster('/api/device/out', { id: job.id, data: '' }).catch(() => {});
          if (job.nav) {
            a.nav.push(job.nav);
            if (job.nav.action === 'ouvrir') a.page = { url: job.nav.url, titre: 'Page ' + job.nav.url };
            poster('/api/device/done', { id: job.id, nav: { ...a.page, image: IMAGE, taille: 'desktop', ...(job.nav.action === 'lire' ? { texte: 'Bonjour', elements: '[1] a "Suite"', defilement: '0/0' } : {}), ...(job.nav.action === 'capture' ? { png: Buffer.from('png').toString('base64') } : {}) } }).catch(() => {});
          }
        }
      } catch { await new Promise(r => setTimeout(r, 100)); }
    }
  })();
  return a;
}
async function lancer(texte, prov, a) {
  const conv = (await req('POST', '/api/conversations', {})).corps;
  fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: texte, providerId: prov.id }) }).catch(() => {});
  const job = await attendre(() => a.jobs.find(j => j.cmd && (j.input || '').includes(texte)));
  assert.ok(job, 'la tâche arrive sur l’appareil');
  return { conv, job, ticket: job.env.MUXAI_PUSH_TICKET };
}

let p8, a8, p7, a7, d8;
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-nav-'));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: path.join(tmp, 'data'), MUXAI_KEY: 'cle-maitresse-des-essais-0123456789' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: MOT }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  d8 = (await req('POST', '/api/devices', { name: 'Poste-8' })).corps; const d7 = (await req('POST', '/api/devices', { name: 'Poste-7' })).corps;
  a8 = appareil(d8.token, '8'); a7 = appareil(d7.token, '7');
  p8 = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude 8', deviceId: d8.id })).corps;
  p7 = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude 7', deviceId: d7.id })).corps;
  assert.ok(await attendre(async () => (await req('GET', '/api/devices')).corps.every(x => x.online)), 'appareils en ligne');
});
after(() => { a8 && (a8.stop = true); a7 && (a7.stop = true); proc?.kill('SIGKILL'); });

test('the AI learns muxai-nav only where the agent has a browser', async () => {
  const { job } = await lancer('Ouvre le site', p8, a8);
  const prompt = job.args[job.args.indexOf('--append-system-prompt') + 1];
  assert.match(prompt, /# Built-in browser/);
  assert.match(prompt, /muxai-nav open <url>/);
  assert.match(prompt, /Never type a password/);
  assert.match(prompt, /# Your tools in MuxAI\n[\s\S]*on the user's linked machine[\s\S]*saved on this machine at path[\s\S]*`muxai-nav` command/);
  assert.doesNotMatch(prompt, /no shell, no file system/);
  const r7 = await lancer('Sans navigateur', p7, a7);
  assert.doesNotMatch(r7.job.args[r7.job.args.indexOf('--append-system-prompt') + 1], /muxai-nav/);
  assert.equal((await nav(r7.ticket, 'open', 'example.org')).code, 1, 'agent 7: refused');
  assert.match((await nav(r7.ticket, 'open', 'example.org')).err, /Update the MuxAI agent on "Poste-7"/);
});

test('muxai-nav drives the browser through MuxAI; the owner sees the frame, takes control, hands it back', async () => {
  const { conv, ticket } = await lancer('Navigue', p8, a8);
  let r = await nav(ticket, 'open', 'example.org/page');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Page https:\/\/example\.org\/page — https:\/\/example\.org\/page/);
  assert.deepEqual(a8.nav.at(-1), { conv: conv.id, action: 'ouvrir', url: 'https://example.org/page' });
  r = await nav(ticket, 'read'); assert.match(r.out, /Bonjour[\s\S]*\[1\] a "Suite"/);
  r = await nav(ticket, 'click', '1'); assert.equal(a8.nav.at(-1).ref, 1);
  r = await nav(ticket, 'click', 'Suite'); assert.equal(a8.nav.at(-1).texte, 'Suite');
  r = await nav(ticket, 'type', 'bonjour', '--in', '2', '--enter'); assert.deepEqual(a8.nav.at(-1), { conv: conv.id, action: 'taper', texte: 'bonjour', entree: true, vider: true, ref: 2 });
  r = await nav(ticket, 'shot'); assert.equal(r.code, 0, r.err);
  const png = /Screenshot: (\S+\.png)/.exec(r.out)[1]; assert.equal(fs.readFileSync(png, 'utf8'), 'png'); fs.rmSync(png);
  // Only http(s); nothing else of the machine.
  for (const u of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)']) { r = await nav(ticket, 'open', u); assert.equal(r.code, 1, u); assert.match(r.err, /Only http and https/); }
  assert.equal((await nav('mxp_' + 'x'.repeat(32), 'read')).code, 1, 'a made-up ticket is refused');

  // The owner: the last frame, without asking the machine.
  const vus = a8.nav.length;
  let v = await req('GET', `/api/conversations/${conv.id}/navigateur`);
  assert.equal(v.corps.actif, true); assert.equal(v.corps.url, 'https://example.org/page'); assert.equal(v.corps.image, IMAGE); assert.equal(v.corps.main, 'ia');
  v = await req('GET', `/api/conversations/${conv.id}/navigateur?depuis=${v.corps.ts}`); assert.equal(v.corps.image, undefined, 'unchanged frame not sent again');
  assert.equal(a8.nav.length, vus);
  // Clicking in the page takes control: the AI is then refused, except to look.
  v = await req('POST', `/api/conversations/${conv.id}/navigateur`, { action: 'cliquer', x: 10, y: 20 });
  assert.equal(v.code, 200); assert.equal(v.corps.main, 'user'); assert.deepEqual(a8.nav.at(-1), { conv: conv.id, action: 'cliquer', x: 10, y: 20 });
  r = await nav(ticket, 'click', '1'); assert.equal(r.code, 1); assert.match(r.err, /The user has taken control/);
  assert.equal((await nav(ticket, 'read')).code, 0);
  // The owner may not run scripts or take files through this route.
  assert.equal((await req('POST', `/api/conversations/${conv.id}/navigateur`, { action: 'js', code: '1' })).code, 400);
  assert.equal((await req('POST', `/api/conversations/${conv.id}/navigateur`, { action: 'ouvrir', url: 'file:///etc/passwd' })).code, 400);
  v = await req('POST', `/api/conversations/${conv.id}/navigateur`, { action: 'main', prendre: false }); assert.equal(v.corps.main, 'ia');
  assert.equal((await nav(ticket, 'click', '1')).code, 0, 'handed back');
  // Another account sees nothing.
  const autre = await fetch(base + '/api/conversations/' + conv.id + '/navigateur', { headers: { cookie: 'muxai=faux' } });
  assert.equal(autre.status, 401);
  r = await nav(ticket, 'close'); assert.equal(r.out, 'Browser closed.');
  assert.equal((await req('GET', `/api/conversations/${conv.id}/navigateur`)).corps.actif, false);
});

test('the agent and muxai-nav are served to linked machines; the agent is version 11', async () => {
  const r = await fetch(base + '/muxai-nav.js'); assert.equal(r.status, 200);
  assert.match(await r.text(), /muxai-nav <command>/);
  assert.match(fs.readFileSync(path.join(racine, 'agent', 'muxai-agent.js'), 'utf8'), /version: '11'/);
});

// The real thing: the agent with a headless browser, on a local page.
const NAVIGATEUR = process.env.MUXAI_TEST_NAVIGATEUR;
test('real browser: open, read, type, click, screenshot', { skip: !NAVIGATEUR && 'MUXAI_TEST_NAVIGATEUR not set' }, async () => {
  const site = http.createServer((q, s) => {
    s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (q.url.startsWith('/merci')) return s.end(`<title>Merci</title><h1>Merci ${new URL(q.url, 'http://x').searchParams.get('nom')}</h1>`);
    s.end('<title>Formulaire</title><h1>Inscription</h1><form action="/merci"><input name="nom" placeholder="Votre nom"><button>Envoyer</button></form><a href="/merci?nom=lien">Lien direct</a>');
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const maison = path.join(tmp, 'maison'), bin = path.join(tmp, 'bin');
  fs.mkdirSync(maison); fs.mkdirSync(bin);
  // A stand-in for claude: keeps the run alive and hands its ticket to the test.
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\n[ "$1" = "--version" ] && { echo "2.0.0 (stand-in)"; exit 0; }\ncommand -v muxai-nav > "${tmp}/chemin"\necho "$MUXAI_PUSH_TICKET" > "${tmp}/ticket.tmp"\nmv "${tmp}/ticket.tmp" "${tmp}/ticket"\nsleep 60\n`, { mode: 0o755 });
  const d = (await req('POST', '/api/devices', { name: 'Vrai' })).corps;
  const prov = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Claude vrai', deviceId: d.id })).corps;
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', base, '--token', d.token, '--dir', maison], { env: { ...process.env, MUXAI_PUSH_URL: '', HOME: maison, USERPROFILE: maison, PATH: bin + path.delimiter + process.env.PATH, MUXAI_NAVIGATEUR: NAVIGATEUR }, stdio: ['ignore', 'pipe', 'pipe'] });
  let journal = ''; agent.stdout.on('data', x => { journal += x; }); agent.stderr.on('data', x => { journal += x; });
  try {
    assert.ok(await attendre(async () => (await req('GET', '/api/devices')).corps.find(x => x.id === d.id && x.info.version === '11' && x.info.navigateur), 15000), 'agent 11 with a browser: ' + journal);
    const conv = (await req('POST', '/api/conversations', {})).corps;
    fetch(base + `/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Teste le formulaire', providerId: prov.id }) }).catch(() => {});
    assert.ok(await attendre(() => fs.existsSync(path.join(tmp, 'ticket')) && fs.readFileSync(path.join(tmp, 'ticket'), 'utf8').trim(), 15000), journal);
    const ticket = fs.readFileSync(path.join(tmp, 'ticket'), 'utf8').trim();
    assert.equal(fs.readFileSync(path.join(tmp, 'chemin'), 'utf8').trim(), path.join(maison, '.muxai', 'bin', 'muxai-nav'), 'muxai-nav installed in the CLI PATH');
    const page = `http://127.0.0.1:${site.address().port}/`;
    let r = await nav(ticket, 'open', page); assert.equal(r.code, 0, r.err + journal);
    assert.match(r.out, /^Formulaire — http:\/\/127\.0\.0\.1/);
    r = await nav(ticket, 'read'); assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Inscription/);
    assert.match(r.out, /\[1\] input:text "Votre nom"/);
    assert.match(r.out, /\[2\] button "Envoyer"/);
    r = await nav(ticket, 'type', 'Alice', '--in', '1', '--enter'); assert.equal(r.code, 0, r.err);
    assert.match(r.out, /^Merci — .*\/merci\?nom=Alice/);
    r = await nav(ticket, 'back'); assert.match(r.out, /^Formulaire/);
    r = await nav(ticket, 'click', 'Lien direct'); assert.match(r.out, /^Merci — .*nom=lien/);
    r = await nav(ticket, 'js', 'document.querySelector("h1").textContent'); assert.match(r.out, /Merci lien/);
    r = await nav(ticket, 'size', 'phone'); assert.match(r.out, /\[phone\]/);
    r = await nav(ticket, 'shot'); const png = /Screenshot: (\S+\.png)/.exec(r.out)[1];
    const b = fs.readFileSync(png); assert.equal(b.subarray(1, 4).toString(), 'PNG'); assert.equal(b.readUInt32BE(16), 390, 'phone width'); fs.rmSync(png);
    // The owner's view: a real JPEG frame; the owner types in the page.
    const v = await req('GET', `/api/conversations/${conv.id}/navigateur`);
    assert.equal(Buffer.from(v.corps.image, 'base64').subarray(0, 2).toString('hex'), 'ffd8');
    await req('POST', `/api/conversations/${conv.id}/navigateur`, { action: 'retour' });
    const w = await req('POST', `/api/conversations/${conv.id}/navigateur`, { action: 'voir' });
    assert.equal(w.corps.titre, 'Formulaire'); assert.equal(w.corps.main, 'user');
    r = await nav(ticket, 'close'); assert.equal(r.code, 1, 'the owner has control: the AI cannot close it');
    await req('POST', `/api/conversations/${conv.id}/navigateur`, { action: 'main', prendre: false });
    r = await nav(ticket, 'close'); assert.equal(r.code, 0, r.err);
  } finally { agent.kill(); site.close(); }
});
