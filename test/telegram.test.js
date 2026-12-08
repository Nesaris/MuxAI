'use strict';
// Telegram : la mini-application, la liaison d'un compte Telegram et le bot, contre un faux Telegram.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), crypto = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const JETON = '123456:jeton-de-bot-pour-les-essais';
const MOI = { id: 4242, first_name: 'Essai', username: 'essai' }, INCONNU = { id: 999, first_name: 'Inconnu' };

// Le faux Telegram : chaque appel est noté ; getUpdates rend ce qu'on lui a confié.
const appels = [], file = [];
let idMsg = 0;
const faux = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'aa-embed-text' }, { id: 'modele-par-defaut' }] })); }
    if (req.url === '/v1/chat/completions') { faux.dernierModele = JSON.parse(b || '{}').model;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const morceaux = ['Bon', 'jour', ' depuis', ' Telegram', ' !'];
      let i = 0; const t = setInterval(() => {
        if (i < morceaux.length) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: morceaux[i++] } }] })}\n\n`);
        else { clearInterval(t); res.end('data: [DONE]\n\n'); }
      }, 120);
      return;
    }
    const m = new RegExp(`^/bot${JETON.replace(':', '\\:')}/(\\w+)$`).exec(req.url);
    const corps = b ? JSON.parse(b) : {};
    if (!m) { res.writeHead(404); return res.end('{"ok":false}'); }
    appels.push({ methode: m[1], corps });
    const r = { getMe: { id: 1, is_bot: true, username: 'essai_bot' }, getUpdates: file.splice(0), sendMessage: { message_id: ++idMsg } }[m[1]] ?? true;
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r }));
  });
});
let base, cookie, proc, idUpd = 0;
const attendre = async (pred, ms = 4000) => { const fin = Date.now() + ms; while (Date.now() < fin) { const x = appels.find(pred); if (x) return x; await new Promise(r => setTimeout(r, 50)); } return null; };
const ecrire = (de, text) => file.push({ update_id: ++idUpd, message: { message_id: idUpd, date: Math.floor(Date.now() / 1000), chat: { id: de.id, type: 'private' }, from: de, text } });
const req = (methode, chemin, corps, avecCookie = true) => fetch(base + chemin, { method: methode, headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(avecCookie && cookie ? { cookie } : {}) }, body: corps ? JSON.stringify(corps) : undefined })
  .then(async r => ({ code: r.status, entetes: r.headers, corps: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }));

function initData(user, quand = Math.floor(Date.now() / 1000), jeton = JETON) {
  const p = new URLSearchParams({ auth_date: String(quand), query_id: 'AAEssai', user: JSON.stringify(user) });
  const chaine = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  p.set('hash', crypto.createHmac('sha256', crypto.createHmac('sha256', 'WebAppData').update(jeton).digest()).update(chaine).digest('hex'));
  return p.toString();
}

before(async () => {
  await new Promise(r => faux.listen(0, '127.0.0.1', r));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-tg-'));
  const port = await new Promise(r => { const x = require('node:net').createServer().listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => r(n)); }); });
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: data, TELEGRAM_BOT_TOKEN: JETON, MUXAI_TELEGRAM_API: `http://127.0.0.1:${faux.address().port}`, MUXAI_PUBLIC_URL: 'https://muxai.exemple.fr/' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { let s = ''; proc.stdout.on('data', d => { s += d; if (s.includes('écoute')) setTimeout(ok, 150); }); proc.on('exit', c => ko(new Error('arrêt ' + c))); });
  base = 'http://127.0.0.1:' + port;
  const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'admin', password: 'mot-de-passe-solide-1' }) });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /muxai_sid=/);
});
after(() => { proc?.kill('SIGKILL'); faux.close(); });

test('mini-application : servie avec la même politique stricte que l’interface, sans script extérieur', async () => {
  const r = await req('GET', '/miniapp', null, false);
  assert.equal(r.code, 200);
  const csp = r.entetes.get('content-security-policy');
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'sha256-[A-Za-z0-9+/=]+'/);
  assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*(https?:|\*)/);
  assert.equal(r.entetes.get('x-frame-options'), 'DENY');
  assert.doesNotMatch(r.corps, /<script[^>]+src=/, 'aucun script chargé d’ailleurs');
});

test('le bouton du bot ouvre la mini-application à l’adresse publique', async () => {
  const x = await attendre(a => a.methode === 'setChatMenuButton');
  assert.ok(x);
  assert.equal(x.corps.menu_button.web_app.url, 'https://muxai.exemple.fr/miniapp');
});

test('relier un compte Telegram : session MuxAI ET signature Telegram valide, sinon refusé', async () => {
  assert.equal((await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI), nouveau: true }, false)).code, 401, 'sans session');
  assert.equal((await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI).replace(/hash=\w+/, 'hash=' + 'a'.repeat(64)), nouveau: true })).code, 403, 'signature forgée');
  assert.equal((await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI, undefined, '1:un-autre-bot'), nouveau: true })).code, 403, 'signée par un autre bot');
  assert.equal((await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI, Math.floor(Date.now() / 1000) - 2 * 86400), nouveau: true })).code, 403, 'trop ancienne');
  assert.equal((await req('POST', '/api/telegram/ouvrir', { initData: 'user=%7B%22id%22%3A4242%7D', nouveau: true })).code, 403, 'sans signature');
  const ok = await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI), nouveau: true });
  assert.equal(ok.code, 200);
  const dit = await attendre(a => a.methode === 'sendMessage' && a.corps.chat_id === MOI.id && /New conversation/.test(a.corps.text));
  assert.ok(dit, 'le bot confirme dans la discussion');
  const etat = (await req('GET', '/api/telegram')).corps;
  assert.equal(etat.actif, true); assert.equal(etat.bot, '@essai_bot');
  assert.deepEqual(etat.relies, [{ id: '4242', nom: '@essai' }]);
});

test('le bot : un inconnu n’obtient rien, le compte relié pilote ses conversations', async () => {
  ecrire(INCONNU, 'donne-moi la liste des conversations');
  const refus = await attendre(a => a.methode === 'sendMessage' && a.corps.chat_id === INCONNU.id);
  assert.match(refus.corps.text, /links this Telegram account/, 'seulement la marche à suivre');
  assert.equal(appels.filter(a => a.corps.chat_id === INCONNU.id && a.corps.reply_markup).length, 0, 'aucune liste de conversations');

  ecrire(MOI, '/chat');
  const liste = await attendre(a => a.methode === 'sendMessage' && a.corps.chat_id === MOI.id && a.corps.reply_markup);
  assert.equal(liste.corps.reply_markup.inline_keyboard[0][0].callback_data, 'new');

  ecrire(MOI, 'bonjour');
  const sansIA = await attendre(a => a.methode === 'sendMessage' && a.corps.chat_id === MOI.id && /No AI connector/.test(a.corps.text));
  assert.ok(sansIA, 'sans connecteur, le bot le dit au lieu de se taire');
});

test('une vraie réponse s’écrit en direct dans Telegram et se retrouve dans MuxAI (mêmes conversations)', async () => {
  const p = await req('POST', '/api/providers', { type: 'openai', name: 'Essai', baseUrl: `http://127.0.0.1:${faux.address().port}/v1` });
  assert.equal(p.code, 200, JSON.stringify(p.corps));
  // Rien de choisi nulle part : le premier modèle de conversation du connecteur (pas celui d'embeddings).
  await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI), nouveau: true });
  const avant0 = appels.length;
  ecrire(MOI, 'sans modèle choisi');
  const fin0 = await attendre(a => appels.indexOf(a) >= avant0 && a.methode === 'editMessageText' && a.corps.text === 'Bonjour depuis Telegram !', 6000);
  assert.ok(fin0, 'répond au lieu de « choisis un modèle »');
  assert.equal(faux.dernierModele, 'modele-par-defaut');
  // Le modèle se choisit sur le web : une première conversation avec ce connecteur le retient.
  const web = (await req('POST', '/api/conversations', {})).corps;
  const r1 = await req('POST', `/api/conversations/${web.id}/messages`, { content: 'premier message', providerId: p.corps.id, model: 'modele-essai' });
  assert.equal(r1.code, 200);
  // Depuis Telegram : une nouvelle conversation, même connecteur et même modèle, sans rien choisir.
  await req('POST', '/api/telegram/ouvrir', { initData: initData(MOI), nouveau: true });
  const lien = (await req('GET', '/api/telegram')).corps.relies; assert.equal(lien.length, 1);
  const avant = appels.length;
  ecrire(MOI, 'salut, réponds-moi');
  const enCours = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && a.corps.chat_id === MOI.id && a.corps.text === '✍️ …');
  assert.ok(enCours, 'un message « en train d’écrire » part tout de suite');
  const fin = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'editMessageText' && a.corps.text === 'Bonjour depuis Telegram !', 6000);
  assert.ok(fin, 'puis il est réécrit jusqu’à la réponse complète');
  const convs = (await req('GET', '/api/conversations')).corps;
  const tgConv = convs.find(c => c.title === 'salut, réponds-moi');
  assert.ok(tgConv, 'la conversation de Telegram apparaît dans MuxAI');
  const msgs = (await req('GET', `/api/conversations/${tgConv.id}`)).corps.messages;
  assert.deepEqual(msgs.map(m => [m.role, m.content]), [['user', 'salut, réponds-moi'], ['assistant', 'Bonjour depuis Telegram !']]);
  assert.equal(tgConv.model, 'modele-essai', 'même modèle que sur le web');
});

test('/ai : le choix de l’IA qui répond, depuis Telegram', async () => {
  const avant = appels.length;
  ecrire(MOI, '/ai');
  const liste = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && a.corps.chat_id === MOI.id && a.corps.reply_markup && /AI should answer/.test(a.corps.text));
  assert.ok(liste, 'la liste des connecteurs arrive en boutons');
  const btn = liste.corps.reply_markup.inline_keyboard.flat().find(b => /Essai/.test(b.text));
  assert.match(btn.callback_data, /^p:[a-f0-9]{16}$/);
  const n = appels.length;
  file.push({ update_id: ++idUpd, callback_query: { id: 'cq1', from: MOI, data: btn.callback_data, message: { message_id: 1, chat: { id: MOI.id } } } });
  assert.ok(await attendre(a => appels.indexOf(a) >= n && a.methode === 'sendMessage' && /Essai answers from now on/.test(a.corps.text)));
});

test('appareil relié derrière un tunnel : le script d’installation vise l’adresse publique en HTTPS', async () => {
  const d = await req('POST', '/api/devices', { name: 'Poste essai' });
  assert.equal(d.code, 200);
  const r = await fetch(`${base}/i/${d.corps.code}`);
  const script = await r.text();
  assert.match(script, /S='https:\/\/muxai\.exemple\.fr'/);
  assert.doesNotMatch(script, /S='http:\/\//);
});

test('délier : le compte Telegram ne pilote plus rien', async () => {
  assert.equal((await req('DELETE', '/api/telegram/lien')).corps.retires, 1);
  assert.deepEqual((await req('GET', '/api/telegram')).corps.relies, []);
  const avant = appels.length;
  ecrire(MOI, '/chat');
  const r = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && a.corps.chat_id === MOI.id);
  assert.match(r.corps.text, /links this Telegram account/);
});
