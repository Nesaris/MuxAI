'use strict';
// Voice mode: MuxAI relays to VOX (a fake one here) with the token the Hub derives, and Telegram voice messages.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), crypto = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const BOT = '123456:jeton-de-bot-pour-les-essais';
const SECRET_VOX = 'secret-hub-de-vox-pour-les-essais-0123456789';
const JETON_VOX = 'cer_muxai_' + crypto.createHmac('sha256', SECRET_VOX).update('cerveau:muxai').digest('hex');
const MOI = { id: 4242, first_name: 'Essai', username: 'essai' };

// Fake VOX: checks the token, notes every call.
const vox = { appels: [] };
const fauxVox = http.createServer((req, res) => {
  const morceaux = []; req.on('data', d => morceaux.push(d)); req.on('end', () => {
    const corps = Buffer.concat(morceaux), u = new URL(req.url, 'http://x');
    vox.appels.push({ chemin: u.pathname, query: u.searchParams, corps, auth: req.headers.authorization });
    if (req.headers.authorization !== 'Bearer ' + JETON_VOX) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"jeton"}'); }
    if (u.pathname === '/v1/dire/voix') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ current: { voice: 'fichier:abcdef0123456789', rate: 1 }, voices: [{ id: 'fichier:abcdef0123456789', label: 'Voix de test', moteur: 'fichier', langue: 'fr' }, { id: 'espeak:fr', label: 'eSpeak', moteur: 'espeak' }] })); }
    if (u.pathname === '/v1/transcrire') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ text: vox.texte || 'Bonjour MuxAI', lang: 'fr' })); }
    if (u.pathname === '/v1/dire') {
      const b = JSON.parse(corps.toString());
      if (b.format === 'pcm') { res.writeHead(200, { 'content-type': 'audio/L16; rate=24000; channels=1', 'x-vox-rate': '24000' }); res.write(Buffer.alloc(4800)); return setTimeout(() => res.end(Buffer.alloc(4800)), 30); }
      res.writeHead(200, { 'content-type': b.format === 'ogg' ? 'audio/ogg' : 'audio/wav' }); return res.end(Buffer.from('OggS-son-de-test'));
    }
    res.writeHead(404); res.end();
  });
});
// Fake Telegram + an OpenAI-style AI that answers in markdown.
const tg = { appels: [], file: [], fichiers: {} };
let idMsg = 0, idUpd = 0;
const faux = http.createServer((req, res) => {
  const morceaux = []; req.on('data', d => morceaux.push(d)); req.on('end', () => {
    const b = Buffer.concat(morceaux);
    if (req.url === '/v1/models') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'modele' }] })); }
    if (req.url === '/v1/chat/completions') {
      const j = JSON.parse(b.toString());
      if (/^Give this conversation a short title/.test(j.messages?.at(-1)?.content || '')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Titre' } }] })}\n\ndata: [DONE]\n\n`); }
      faux.systeme = j.messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Il fait **beau** aujourd’hui. Voir https://example.org.' } }] })}\n\ndata: [DONE]\n\n`);
    }
    if (req.url.startsWith(`/file/bot${BOT}/`)) { const f = tg.fichiers[req.url.slice(`/file/bot${BOT}/`.length)]; res.writeHead(f ? 200 : 404); return res.end(f || ''); }
    const m = new RegExp(`^/bot${BOT.replace(':', '\\:')}/(\\w+)$`).exec(req.url);
    if (!m) { res.writeHead(404); return res.end('{"ok":false}'); }
    const multipart = /multipart\/form-data/.test(req.headers['content-type'] || '');
    const corps = multipart ? { brut: b.toString('latin1') } : b.length ? JSON.parse(b) : {};
    tg.appels.push({ methode: m[1], corps });
    const r = { getMe: { id: 1, is_bot: true, username: 'essai_bot' }, getUpdates: m[1] === 'getUpdates' ? tg.file.splice(0) : [], sendMessage: { message_id: ++idMsg }, sendVoice: { message_id: ++idMsg }, getFile: { file_id: corps.file_id, file_path: `voice/${corps.file_id}.oga` } }[m[1]] ?? true;
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r }));
  });
});
let base, cookie, proc;
const port = () => new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
const req = (methode, chemin, corps) => fetch(base + chemin, { method: methode, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, entetes: r.headers, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }));
const attendre = async (pred, ms = 10000) => { const fin = Date.now() + ms; while (Date.now() < fin) { const x = tg.appels.find(pred); if (x) return x; await new Promise(r => setTimeout(r, 50)); } return null; };
function initData(user) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAEssai', user: JSON.stringify(user) });
  const chaine = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  p.set('hash', crypto.createHmac('sha256', crypto.createHmac('sha256', 'WebAppData').update(BOT).digest()).update(chaine).digest('hex'));
  return p.toString();
}
// A spoken turn as the page sends it: 16 kHz mono WAV, base64.
const wav = (() => { const n = 8000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b.toString('base64'); })();

before(async () => {
  await new Promise(r => faux.listen(0, '127.0.0.1', r));
  await new Promise(r => fauxVox.listen(0, '127.0.0.1', r));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-voix-')), p = await port();
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(p), HOST: '127.0.0.1', MUXAI_DATA: data, TELEGRAM_BOT_TOKEN: BOT, MUXAI_TELEGRAM_API: `http://127.0.0.1:${faux.address().port}`, MUXAI_VOX_URL: `http://127.0.0.1:${fauxVox.address().port}/`, MUXAI_VOX_JETON: JETON_VOX }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + p;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(() => { proc?.kill('SIGKILL'); faux.close(); fauxVox.close(); });

test('the microphone is allowed for MuxAI itself only; media from MuxAI only', async () => {
  const r = await fetch(base + '/');
  assert.match(r.headers.get('permissions-policy'), /microphone=\(self\)/);
  assert.match(r.headers.get('permissions-policy'), /camera=\(\)/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*connect-src 'self'/);
  // 0.36.0: MuxAI's own player reads the conversation's videos and sounds, from MuxAI only; never blob: or another origin.
  assert.match(r.headers.get('content-security-policy'), /media-src 'self';/);
  assert.doesNotMatch(r.headers.get('content-security-policy'), /blob:|media-src 'self' /);
});

test('voice routes: signed-in accounts only, VOX gets the Hub-derived token, the browser never sees it', async () => {
  const sans = await fetch(base + '/api/voix');
  assert.equal(sans.status, 401);
  assert.equal((await req('GET', '/api/boot')).corps.voix, true);
  const l = await req('GET', '/api/voix');
  assert.equal(l.code, 200);
  assert.equal(l.corps.actif, true);
  assert.equal(l.corps.courante, 'fichier:abcdef0123456789');
  assert.deepEqual(l.corps.voices.map(v => v.id), ['fichier:abcdef0123456789', 'espeak:fr']);
  assert.ok(!JSON.stringify(l.corps).includes(JETON_VOX));
  assert.ok(vox.appels.every(a => a.auth === 'Bearer ' + JETON_VOX));
});

test('transcribe: the spoken turn goes to VOX as audio, the text comes back', async () => {
  const r = await req('POST', '/api/voix/transcrire', { audio: wav, lang: 'fr' });
  assert.equal(r.code, 200);
  assert.deepEqual(r.corps, { text: 'Bonjour MuxAI', lang: 'fr' });
  const a = vox.appels.filter(x => x.chemin === '/v1/transcrire').at(-1);
  assert.equal(a.query.get('lang'), 'fr');
  assert.equal(a.corps.subarray(0, 4).toString(), 'RIFF');
  assert.equal((await req('POST', '/api/voix/transcrire', { audio: wav, lang: '../x' })).code, 200);
  assert.equal(vox.appels.filter(x => x.chemin === '/v1/transcrire').at(-1).query.get('lang'), 'auto', 'unknown language → auto');
  assert.equal((await req('POST', '/api/voix/transcrire', { audio: 'pas du base64 !' })).code, 400);
  assert.equal((await req('POST', '/api/voix/transcrire', {})).code, 400);
});

test('speak: one sentence, markdown and links removed, PCM streamed back with its rate', async () => {
  const r = await req('POST', '/api/voix/dire', { text: 'Voici **le plan** : [la page](https://example.org/x) et `ls`.', voice: 'fichier:abcdef0123456789', rate: 9, format: 'pcm' });
  assert.equal(r.code, 200);
  assert.match(r.entetes.get('content-type'), /^audio\/L16/);
  assert.equal(r.entetes.get('x-vox-rate'), '24000');
  assert.equal(r.corps.length, 9600);
  const b = JSON.parse(vox.appels.filter(x => x.chemin === '/v1/dire').at(-1).corps);
  assert.equal(b.text, 'Voici le plan : la page et ls.');
  assert.equal(b.rate, 2, 'speed kept between 0.5 and 2');
  assert.equal((await req('POST', '/api/voix/dire', { text: 'Salut', voice: '../../etc' })).code, 200);
  assert.equal(JSON.parse(vox.appels.filter(x => x.chemin === '/v1/dire').at(-1).corps).voice, undefined, 'an invalid voice is not passed on');
  assert.equal((await req('POST', '/api/voix/dire', { text: '```\ncode seul\n```' })).code, 400);
});

test('a spoken message tells the AI its answer is read aloud (and not the questions or progress notes)', async () => {
  const p = await req('POST', '/api/providers', { type: 'openai', name: 'Essai', baseUrl: `http://127.0.0.1:${faux.address().port}/v1` });
  const c = await req('POST', '/api/conversations', {});
  const r = await fetch(`${base}/api/conversations/${c.corps.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Quel temps fait-il ?', vocal: true, providerId: p.corps.id, model: 'modele' }) });
  await r.text();
  assert.match(faux.systeme, /# Voice/);
  assert.doesNotMatch(faux.systeme, /# Asking questions|# Progress/);
  const m = (await req('GET', `/api/conversations/${c.corps.id}`)).corps.messages;
  assert.equal(m[0].vocal, true);
  const r2 = await fetch(`${base}/api/conversations/${c.corps.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ content: 'Et demain ?', providerId: p.corps.id, model: 'modele' }) });
  await r2.text();
  assert.doesNotMatch(faux.systeme, /# Voice/, 'a typed message is a normal turn');
  assert.match(faux.systeme, /# Asking questions/);
});

test('Telegram: a voice message is written down by VOX, answered, and the answer comes back as a voice message', async () => {
  assert.equal((await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI), nouveau: true })).code, 200);
  vox.texte = 'Quel temps fait-il demain ?';
  tg.fichiers['voice/v1.oga'] = Buffer.from('OggS-message-vocal');
  tg.file.push({ update_id: ++idUpd, message: { message_id: idUpd, date: Math.floor(Date.now() / 1000), chat: { id: MOI.id, type: 'private' }, from: MOI, voice: { file_id: 'v1', duration: 3, mime_type: 'audio/ogg', file_size: 18 } } });
  const ecrit = await attendre(a => a.methode === 'sendMessage' && /🎙 Quel temps fait-il demain/.test(a.corps.text));
  assert.ok(ecrit, 'the transcription is shown');
  assert.equal(vox.appels.filter(x => x.chemin === '/v1/transcrire').at(-1).corps.toString(), 'OggS-message-vocal');
  assert.ok(await attendre(a => a.methode === 'sendMessage' && /Il fait \*\*beau\*\*/.test(a.corps.text)), 'the answer as text');
  const voix = await attendre(a => a.methode === 'sendVoice');
  assert.ok(voix, 'the answer as a voice message');
  assert.match(voix.corps.brut, /name="voice"; filename="muxai.ogg"/);
  assert.match(voix.corps.brut, /OggS-son-de-test/);
  const d = JSON.parse(vox.appels.filter(x => x.chemin === '/v1/dire').at(-1).corps);
  assert.equal(d.format, 'ogg');
  assert.equal(d.text, 'Il fait beau aujourd’hui. Voir', 'read without markdown or links');
  assert.match(faux.systeme, /# Voice/);
});

test('Telegram: a voice message that says nothing gets a polite answer, no AI call', async () => {
  vox.texte = ' ';
  const avant = tg.appels.length;
  tg.fichiers['voice/v2.oga'] = Buffer.from('OggS-silence');
  tg.file.push({ update_id: ++idUpd, message: { message_id: idUpd, date: Math.floor(Date.now() / 1000), chat: { id: MOI.id, type: 'private' }, from: MOI, voice: { file_id: 'v2', duration: 1, file_size: 12 } } });
  const x = await attendre(a => tg.appels.indexOf(a) >= avant && a.methode === 'sendMessage' && /could not hear anything/.test(a.corps.text));
  assert.ok(x);
});
