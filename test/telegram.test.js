'use strict';
// Telegram : la mini-application, la liaison d'un compte Telegram et le bot, contre un faux Telegram.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http'), crypto = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const racine = path.join(__dirname, '..');
const JETON = '123456:jeton-de-bot-pour-les-essais';
const JETON_HUB = 'jeton-du-hub-pour-les-essais-0123456789';
const MOI = { id: 4242, first_name: 'Essai', username: 'essai' }, INCONNU = { id: 999, first_name: 'Inconnu' };

// Le faux Telegram : chaque appel est noté ; getUpdates rend ce qu'on lui a confié.
const appels = [], file = [], fichiersTg = {};
let idMsg = 0;
const faux = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'aa-embed-text' }, { id: 'modele-par-defaut' }, { id: 'zz-modele' }] })); }
    if (req.url === '/v1/chat/completions' && /^Give this conversation a short title/.test(JSON.parse(b || '{}').messages?.at(-1)?.content || '')) {
      faux.titres = (faux.titres || 0) + 1;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '« Plan de migration NAS ».\nautre ligne' } }] })}\n\ndata: [DONE]\n\n`);
    }
    if (req.url === '/v1/chat/completions') { faux.dernierModele = JSON.parse(b || '{}').model; faux.dernierCorps = JSON.parse(b || '{}');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const morceaux = ['Bon', 'jour', ' depuis', ' Telegram', ' !'];
      // Slow mode: the answer starts after 8 s (time to write a second message while it runs), then streams as usual.
      let i = 0; setTimeout(() => { const t = setInterval(() => {
        if (i < morceaux.length) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: morceaux[i++] } }] })}\n\n`);
        else { clearInterval(t); res.end('data: [DONE]\n\n'); }
      }, 120); }, faux.lent ? 8000 : 0);
      return;
    }
    if (req.url.startsWith(`/file/bot${JETON}/`)) { const f = fichiersTg[req.url.slice(`/file/bot${JETON}/`.length)]; res.writeHead(f ? 200 : 404); return res.end(f || ''); }
    const m = new RegExp(`^/bot${JETON.replace(':', '\\:')}/(\\w+)$`).exec(req.url);
    const corps = b ? JSON.parse(b) : {};
    if (!m) { res.writeHead(404); return res.end('{"ok":false}'); }
    appels.push({ methode: m[1], corps });
    const r = { getMe: { id: 1, is_bot: true, username: 'essai_bot' }, getUpdates: m[1] === 'getUpdates' ? file.splice(0) : [], sendMessage: { message_id: ++idMsg }, getFile: { file_id: corps.file_id, file_path: `documents/${corps.file_id}` } }[m[1]] ?? true;
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r }));
  });
});
let base, cookie, proc, idUpd = 0;
// Conversations are renamed by the AI after their first answer: found here by their first message.
const convOu = async pred => { for (const c of (await req('GET', '/api/conversations')).corps) { const m = (await req('GET', `/api/conversations/${c.id}`)).corps.messages; if (m[0] && pred(m[0])) return c; } return null; };
const attendre = async (pred, ms = 20000) => { const fin = Date.now() + ms; while (Date.now() < fin) { const x = appels.find(pred); if (x) return x; await new Promise(r => setTimeout(r, 50)); } return null; };
const envoyerFichier = (de, nom, contenu, extra = {}) => { const id = 'f' + (++idUpd); fichiersTg[`documents/${id}`] = Buffer.from(contenu); file.push({ update_id: idUpd, message: { message_id: idUpd, date: Math.floor(Date.now() / 1000), chat: { id: de.id, type: 'private' }, from: de, document: { file_id: id, file_name: nom, file_size: Buffer.byteLength(contenu), ...extra }, ...(extra.caption ? { caption: extra.caption } : {}) } }); };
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
  proc = spawn(process.execPath, [path.join(racine, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MUXAI_DATA: data, TELEGRAM_BOT_TOKEN: JETON, MUXAI_TELEGRAM_API: `http://127.0.0.1:${faux.address().port}`, MUXAI_PUBLIC_URL: 'https://muxai.exemple.fr/', MUXAI_HUB_TOKEN: JETON_HUB }, stdio: ['ignore', 'pipe', 'inherit'] });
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
  const fin0 = await attendre(a => appels.indexOf(a) >= avant0 && a.methode === 'sendMessage' && a.corps.text === 'Bonjour depuis Telegram !', 6000);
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
  const enCours = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && a.corps.chat_id === MOI.id && a.corps.text === '💭 Thinking…');
  assert.ok(enCours, 'un message « en réflexion » part tout de suite');
  const fin = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && a.corps.text === 'Bonjour depuis Telegram !', 6000);
  assert.ok(fin, 'puis il est remplacé par la réponse complète');
  assert.ok(appels.slice(avant).filter(a => a.methode === 'editMessageText' && a.corps.chat_id === MOI.id).every(a => /^💭 Thinking…/.test(a.corps.text)), 'pendant la réponse : seulement l’état, ni texte à moitié écrit ni commandes');
  assert.ok(appels.slice(avant).some(a => a.methode === 'deleteMessage' && a.corps.chat_id === MOI.id), 'le message d’état disparaît');
  const tgConv = await convOu(m => m.content === 'salut, réponds-moi');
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

test('/new : choisir l’IA puis le modèle depuis Telegram', async () => {
  const avant = appels.length;
  ecrire(MOI, '/new');
  const ia = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && a.corps.reply_markup && /AI should answer/.test(a.corps.text));
  assert.ok(ia, 'une nouvelle conversation propose tout de suite le choix de l’IA');
  const btn = ia.corps.reply_markup.inline_keyboard.flat().find(b => /Essai/.test(b.text));
  const n = appels.length;
  file.push({ update_id: ++idUpd, callback_query: { id: 'cq-n', from: MOI, data: btn.callback_data, message: { message_id: 1, chat: { id: MOI.id } } } });
  const modeles = await attendre(a => appels.indexOf(a) >= n && a.methode === 'sendMessage' && a.corps.reply_markup && /Which model of Essai/.test(a.corps.text));
  assert.ok(modeles, 'puis le choix du modèle');
  const noms = modeles.corps.reply_markup.inline_keyboard.flat().map(b => b.text.replace(/^✅ /, ''));
  assert.deepEqual(noms, ['modele-par-defaut', 'zz-modele'], 'pas de modèle d’embeddings');
  const z = modeles.corps.reply_markup.inline_keyboard.flat().find(b => /zz-modele/.test(b.text));
  assert.match(z.callback_data, /^m:\d+$/);
  const k = appels.length;
  file.push({ update_id: ++idUpd, callback_query: { id: 'cq-m', from: MOI, data: z.callback_data, message: { message_id: 1, chat: { id: MOI.id } } } });
  assert.ok(await attendre(a => appels.indexOf(a) >= k && a.methode === 'sendMessage' && /Essai · zz-modele answers from now on/.test(a.corps.text)));
  const j = appels.length;
  ecrire(MOI, 'avec le modèle choisi');
  assert.ok(await attendre(a => appels.indexOf(a) >= j && a.methode === 'sendMessage' && a.corps.text === 'Bonjour depuis Telegram !', 6000));
  assert.equal(faux.dernierModele, 'zz-modele');
  // /model : le même choix pour la conversation en cours ; un index inconnu ne fait rien.
  const q = appels.length;
  ecrire(MOI, '/model');
  assert.ok(await attendre(a => appels.indexOf(a) >= q && a.corps.reply_markup && /Which model of Essai/.test(a.corps.text || '')));
  const w = appels.length;
  file.push({ update_id: ++idUpd, callback_query: { id: 'cq-x', from: MOI, data: 'm:99', message: { message_id: 1, chat: { id: MOI.id } } } });
  assert.ok(await attendre(a => appels.indexOf(a) >= w && /choice has expired/.test(a.corps.text || '')));
  // De retour au modèle par défaut pour la suite des essais.
  const back = (await attendre(a => appels.indexOf(a) >= q && a.corps.reply_markup && /Which model of Essai/.test(a.corps.text || ''))).corps.reply_markup.inline_keyboard.flat().find(b => /modele-par-defaut/.test(b.text));
  const v = appels.length;
  file.push({ update_id: ++idUpd, callback_query: { id: 'cq-b', from: MOI, data: back.callback_data, message: { message_id: 1, chat: { id: MOI.id } } } });
  assert.ok(await attendre(a => appels.indexOf(a) >= v && /answers from now on/.test(a.corps.text || '')));
});

test('fichier envoyé au bot : gardé, puis joint au message suivant (connecteur d’API : texte inclus)', async () => {
  const n0 = appels.length;
  ecrire(MOI, '/new');
  assert.ok(await attendre(a => appels.indexOf(a) >= n0 && a.corps.reply_markup && /AI should answer/.test(a.corps.text || '')));
  const avant = appels.length;
  envoyerFichier(MOI, 'notes.txt', 'Ligne une\nLigne deux');
  const recu = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && a.corps.chat_id === MOI.id && /Received: notes\.txt/.test(a.corps.text));
  assert.ok(recu, 'le bot accuse réception et demande quoi en faire');
  assert.match(recu.corps.text, /Tell me what to do with it/);
  // Visible dans MuxAI tout de suite, avant même le message qui dit quoi en faire.
  const tout = (await req('GET', '/api/conversations')).corps.find(c => c.title === 'notes.txt');
  const deja = (await req('GET', `/api/conversations/${tout.id}`)).corps.messages;
  assert.deepEqual(deja.map(m => [m.role, (m.files || []).map(f => f.name)]), [['user', ['notes.txt']]]);
  const n = appels.length;
  ecrire(MOI, 'résume ce fichier');
  assert.ok(await attendre(a => appels.indexOf(a) >= n && a.methode === 'sendMessage' && a.corps.text === 'Bonjour depuis Telegram !', 6000));
  const dernier = faux.dernierCorps.messages.at(-1).content;
  assert.match(dernier, /^résume ce fichier\n\n\[Attached file: notes\.txt\]/);
  assert.match(dernier, /Ligne une\nLigne deux/);
  const conv = await convOu(m => (m.files || []).some(f => f.name === 'notes.txt'));
  assert.ok(conv, 'la conversation prend le nom du fichier');
  const msgs = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages;
  const u = msgs.filter(m => m.role === 'user').at(-1);
  assert.equal(u.files.length, 1); assert.equal(u.files[0].name, 'notes.txt');
  const f = await fetch(`${base}/api/conversations/${conv.id}/fichiers/${u.files[0].id}`, { headers: { cookie } });
  assert.equal(await f.text(), 'Ligne une\nLigne deux', 'le fichier se télécharge depuis MuxAI');
  // Une seule fois : le message suivant n'emporte plus le fichier.
  const n2 = appels.length;
  ecrire(MOI, 'et maintenant ?');
  assert.ok(await attendre(a => appels.indexOf(a) >= n2 && a.methode === 'sendMessage' && a.corps.text === 'Bonjour depuis Telegram !', 6000));
  assert.doesNotMatch(faux.dernierCorps.messages.at(-1).content, /Attached file/);
});

test('fichier trop gros ou inconnu de Telegram : refusé poliment', async () => {
  const avant = appels.length;
  envoyerFichier(MOI, 'enorme.bin', 'x', { file_size: 11 * 1024 * 1024 });
  assert.ok(await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && /File too large/.test(a.corps.text)));
  const n = appels.length;
  file.push({ update_id: ++idUpd, message: { message_id: idUpd, date: Math.floor(Date.now() / 1000), chat: { id: MOI.id, type: 'private' }, from: MOI, document: { file_id: 'absent', file_name: 'x.txt', file_size: 3 } } });
  assert.ok(await attendre(a => appels.indexOf(a) >= n && a.methode === 'sendMessage' && /Could not download/.test(a.corps.text)));
});

test('fichier envoyé au bot avec un connecteur sur un appareil : écrit dans recus/ par l’agent, jamais ailleurs', async () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-agent-'));
  const d = (await req('POST', '/api/devices', { name: 'Poste fichiers' })).corps;
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', base, '--token', d.token, '--dir', dossier], { stdio: 'ignore', env: { ...process.env, HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-home-')) } });
  try {
    const fin = Date.now() + 8000;
    while (Date.now() < fin && !(await req('GET', '/api/devices')).corps.some(x => x.id === d.id && x.info && Number(x.info.version) >= 4)) await new Promise(r => setTimeout(r, 100));
    const p = await req('POST', '/api/providers', { type: 'claude-code', name: 'Poste', deviceId: d.id });
    assert.equal(p.code, 200, JSON.stringify(p.corps));
    const n = appels.length;
    file.push({ update_id: ++idUpd, callback_query: { id: 'cq2', from: MOI, data: 'p:' + p.corps.id, message: { message_id: 1, chat: { id: MOI.id } } } });
    assert.ok(await attendre(a => appels.indexOf(a) >= n && /Poste answers from now on/.test(a.corps.text || '')));
    assert.ok(await attendre(a => appels.indexOf(a) >= n && /Which model of Poste/.test(a.corps.text || ''), 15000), 'les modèles de Claude Code, défaut compris');
    for (const [nom, attendu] of [['design.html', 'design.html'], ['design.html', 'design-1.html'], ['../../.ssh/authorized_keys', 'authorized_keys'], ['.env', 'env']]) {
      const avant = appels.length;
      envoyerFichier(MOI, nom, '<p>' + attendu + '</p>');
      const recu = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && /Received:|⚠️/.test(a.corps.text), 15000);
      assert.ok(recu, nom);
      assert.match(recu.corps.text, new RegExp(`saved on Poste fichiers in .*recus/${attendu.replace('.', '\\.')}\\.`), recu.corps.text);
      assert.equal(fs.readFileSync(path.join(dossier, 'recus', attendu), 'utf8'), '<p>' + attendu + '</p>');
    }
    assert.deepEqual(fs.readdirSync(dossier).sort(), ['recus'], 'rien hors de recus/');
    assert.ok(!fs.existsSync(path.join(dossier, '.ssh')));
  } finally { agent.kill('SIGKILL'); }
});

test('pièce jointe depuis le site : visible tout de suite, portée par le message suivant, réservée au propriétaire', async () => {
  const prov = (await req('GET', '/api/boot')).corps.providers.find(p => p.name === 'Essai');
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const data = Buffer.from('a,b\n1,2').toString('base64');
  const r = await req('POST', `/api/conversations/${conv.id}/fichiers`, { name: '../tableau.csv', data, providerId: prov.id });
  assert.equal(r.code, 200, JSON.stringify(r.corps));
  assert.equal(r.corps.fichier.name, 'tableau.csv');
  assert.equal((await req('POST', `/api/conversations/${conv.id}/fichiers`, { name: 'x.txt', data: '%%%' })).code, 400, 'base64 invalide');
  assert.equal((await req('POST', `/api/conversations/${conv.id}/fichiers`, { name: 'x.txt', data }, false)).code, 401, 'sans session');
  const msgs0 = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages;
  assert.equal(msgs0.length, 1); assert.equal(msgs0[0].files[0].name, 'tableau.csv');
  const env = await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'additionne', providerId: prov.id, model: 'modele-par-defaut' });
  assert.equal(env.code, 200);
  const fin = Date.now() + 6000;
  let msgs;
  while (Date.now() < fin) { msgs = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages; if (msgs.length === 2) break; await new Promise(x => setTimeout(x, 100)); }
  assert.deepEqual(msgs.map(m => m.role), ['user', 'assistant'], 'un seul message de l’utilisateur, pas deux à la suite');
  assert.match(msgs[0].content, /^additionne\n\n\[Attached file: tableau\.csv\]/);
  assert.match(faux.dernierCorps.messages.at(-1).content, /a,b\n1,2/);
  // Aperçu : une page HTML s'affiche dans un cadre isolé (origine opaque), jamais comme une page de MuxAI.
  const page = await req('POST', `/api/conversations/${conv.id}/fichiers`, { name: 'page.html', data: Buffer.from('<script>document.cookie</script>').toString('base64'), providerId: prov.id });
  const u = `${base}/api/conversations/${conv.id}/fichiers/${page.corps.fichier.id}`;
  const vu = await fetch(u + '?voir=1', { headers: { cookie } });
  assert.equal(vu.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(vu.headers.get('content-security-policy'), /^sandbox allow-scripts/);
  assert.doesNotMatch(vu.headers.get('content-security-policy'), /allow-same-origin/);
  assert.equal(vu.headers.get('x-frame-options'), 'SAMEORIGIN');
  const brut = await fetch(u, { headers: { cookie } });
  assert.equal(brut.headers.get('content-type'), 'application/octet-stream');
  assert.match(brut.headers.get('content-disposition'), /^attachment/);
  assert.equal((await fetch(u + '?voir=1')).status, 401, 'aperçu réservé au propriétaire');
  const pageApp = await fetch(base + '/', {});
  assert.match(pageApp.headers.get('content-security-policy'), /frame-src 'self'/);
});

test('fichiers écrits avec le message : joints à l’envoi, y compris en file pendant une réponse', async () => {
  const prov = (await req('GET', '/api/boot')).corps.providers.find(p => p.name === 'Essai');
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const b64 = t => Buffer.from(t).toString('base64');
  assert.equal((await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'x', files: [{ name: 'a.txt', data: '%%%' }], providerId: prov.id, model: 'modele-par-defaut' })).code, 400, 'base64 invalide');
  const premier = req('POST', `/api/conversations/${conv.id}/messages`, { content: 'un', files: [{ name: 'notes.txt', data: b64('bonjour') }], providerId: prov.id, model: 'modele-par-defaut' });
  await new Promise(x => setTimeout(x, 150));
  const file = await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'deux', files: [{ name: 'liste.csv', data: b64('a,b\n1,2') }], providerId: prov.id, model: 'modele-par-defaut' });
  assert.equal(file.code, 200, JSON.stringify(file.corps));
  assert.deepEqual(file.corps.attente.map(f => [f.texte, f.fichiers.map(x => x.name)]), [['deux', ['liste.csv']]], 'le fichier attend avec son message');
  const seul = await req('POST', `/api/conversations/${conv.id}/messages`, { files: [{ name: 'seul.txt', data: b64('x') }], providerId: prov.id, model: 'modele-par-defaut' });
  assert.equal(seul.code, 200, 'un fichier sans texte est un message');
  const qid = file.corps.attente[0].id;
  assert.equal((await req('PATCH', `/api/conversations/${conv.id}/attente/${qid}`, { content: '' })).code, 200, 'texte vide permis avec un fichier');
  const ed = await req('PATCH', `/api/conversations/${conv.id}/attente/${qid}`, { content: 'deux (modifié)' });
  assert.deepEqual(ed.corps.attente.map(f => f.texte), ['deux (modifié)', '(see the attached files)']);
  assert.equal((await req('PATCH', `/api/conversations/${conv.id}/attente/zzz`, { content: 'x' })).code, 404);
  await premier;
  const fin = Date.now() + 8000; let msgs = [];
  while (Date.now() < fin) { msgs = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages; if (msgs.length === 6) break; await new Promise(x => setTimeout(x, 100)); }
  const users = msgs.filter(m => m.role === 'user');
  assert.deepEqual(users.map(m => m.files.map(f => f.name)), [['notes.txt'], ['liste.csv'], ['seul.txt']]);
  assert.match(users[0].content, /^un\n\n\[Attached file: notes\.txt\]/);
  assert.match(users[1].content, /^deux \(modifié\)\n\n\[Attached file: liste\.csv\]/);
  assert.equal((await req('GET', `/api/conversations/${conv.id}/fichiers/${users[1].files[0].id}`)).code, 200);
});

test('messages écrits pendant une réponse : mis en file, puis envoyés un par un (site et Telegram)', async () => {
  const prov = (await req('GET', '/api/boot')).corps.providers.find(p => p.name === 'Essai');
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const premier = req('POST', `/api/conversations/${conv.id}/messages`, { content: 'un', providerId: prov.id, model: 'modele-par-defaut' });
  await new Promise(x => setTimeout(x, 150));
  const deux = await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'deux', providerId: prov.id, model: 'modele-par-defaut' });
  assert.equal(deux.code, 200, JSON.stringify(deux.corps));
  assert.deepEqual(deux.corps.attente.map(f => f.texte), ['deux']);
  const trois = await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'trois', providerId: prov.id, model: 'modele-par-defaut' });
  const qid = trois.corps.attente.find(f => f.texte === 'trois').id;
  assert.deepEqual((await req('DELETE', `/api/conversations/${conv.id}/attente/${qid}`)).corps.attente.map(f => f.texte), ['deux'], 'un message en attente se retire');
  await premier;
  const fin = Date.now() + 8000; let msgs = [];
  while (Date.now() < fin) { msgs = (await req('GET', `/api/conversations/${conv.id}`)).corps.messages; if (msgs.length === 4) break; await new Promise(x => setTimeout(x, 100)); }
  assert.deepEqual(msgs.map(m => [m.role, m.role === 'user' ? m.content : '']), [['user', 'un'], ['assistant', ''], ['user', 'deux'], ['assistant', '']]);
  assert.deepEqual((await req('GET', `/api/conversations/${conv.id}`)).corps.conv.attente, []);

  const n0 = appels.length;
  ecrire(MOI, '/new');
  assert.ok(await attendre(a => appels.indexOf(a) >= n0 && a.corps.reply_markup && /AI should answer/.test(a.corps.text || '')));
  const nP = appels.length;
  file.push({ update_id: ++idUpd, callback_query: { id: 'cq-q', from: MOI, data: 'p:' + prov.id, message: { message_id: 1, chat: { id: MOI.id } } } });
  assert.ok(await attendre(a => appels.indexOf(a) >= nP && /Essai answers from now on/.test(a.corps.text || '')));
  const avant = appels.length;
  faux.lent = true;
  ecrire(MOI, 'première question');
  await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && /Thinking/.test(a.corps.text || ''), 10000);
  ecrire(MOI, 'deuxième question');
  const q = await attendre(a => appels.indexOf(a) >= avant && a.methode === 'sendMessage' && /Queued \(1 waiting\)/.test(a.corps.text || ''), 10000);
  assert.ok(q, 'le bot dit que le message attend son tour');
  const fini = Date.now() + 45000;
  while (Date.now() < fini && appels.slice(avant).filter(a => a.methode === 'sendMessage' && a.corps.text === 'Bonjour depuis Telegram !').length < 2) await new Promise(x => setTimeout(x, 100));
  faux.lent = false;
  assert.equal(appels.slice(avant).filter(a => a.methode === 'sendMessage' && a.corps.text === 'Bonjour depuis Telegram !').length, 2, 'les deux questions ont leur réponse, l’une après l’autre');
});

test('skills : installés depuis un fichier (SKILL.md ou .zip), choisis par conversation, donnés à l’IA', async () => {
  const md = '---\nname: audit-essai\ndescription: Audit de sécurité pour les essais\n---\n# Audit\nToujours vérifier les en-têtes.';
  const r = await req('POST', '/api/skills', { name: 'SKILL.md', data: Buffer.from(md).toString('base64') });
  assert.equal(r.code, 200, JSON.stringify(r.corps));
  assert.equal(r.corps.skills[0].titre, 'audit-essai');
  assert.ok((await req('POST', '/api/skills', { url: 'https://exemple.invalid/pas-de-skill' })).code >= 400, 'une page sans skill n’installe rien');
  // Un .zip à la main (méthode « stockée ») : un dossier avec SKILL.md, une référence, et un chemin piégé ignoré.
  const zip = (() => {
    const entrees = [['outil/SKILL.md', '---\nname: outil-essai\n---\nUtilise reference.md'], ['outil/reference.md', 'Détail utile'], ['outil/.cache/x.md', 'caché'], ['../evasion.md', 'non']];
    const locaux = [], centraux = []; let o = 0;
    for (const [nom, texte] of entrees) {
      const n = Buffer.from(nom), d = Buffer.from(texte), crc = 0;
      const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt32LE(crc, 14); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(n.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(o, 42);
      locaux.push(l, n, d); centraux.push(c, n); o += 30 + n.length + d.length;
    }
    const cd = Buffer.concat(centraux), fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(entrees.length, 8); fin.writeUInt16LE(entrees.length, 10); fin.writeUInt32LE(cd.length, 12); fin.writeUInt32LE(o, 16);
    return Buffer.concat([...locaux, cd, fin]);
  })();
  const z = await req('POST', '/api/skills', { name: 'outil.skill', data: zip.toString('base64') });
  assert.equal(z.code, 200, JSON.stringify(z.corps));
  assert.deepEqual(z.corps.skills[0].fichiers, ['SKILL.md', 'reference.md'], 'ni dossier caché ni chemin hors de l’archive');
  const boot = (await req('GET', '/api/boot')).corps;
  const prov = boot.providers.find(p => p.name === 'Essai'), sk = boot.skills.find(k => k.titre === 'audit-essai');
  const conv = (await req('POST', '/api/conversations', {})).corps;
  const p = await req('PATCH', `/api/conversations/${conv.id}`, { skillIds: [sk.id, 'inconnu00000000'] });
  assert.deepEqual(p.corps.skillIds, [sk.id]);
  await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'audite ce site', providerId: prov.id, model: 'modele-par-defaut' });
  const systeme = faux.dernierCorps.messages[0];
  const sansProjet = systeme.content;
  assert.doesNotMatch(sansProjet, /# Conversation «/, 'hors projet, pas de titre ajouté');
  assert.equal(systeme.role, 'system');
  assert.match(systeme.content, /Skills enabled for this conversation[\s\S]*Toujours vérifier les en-têtes/);
  assert.doesNotMatch(systeme.content, /Utilise reference/, 'seulement les skills choisis');
});

test('skills sur un appareil : écrits par l’agent dans ~/.muxai/skills, le CLI reçoit leur chemin', async () => {
  const maison = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-home-'));
  const d = (await req('POST', '/api/devices', { name: 'Poste skills' })).corps;
  const agent = spawn(process.execPath, [path.join(racine, 'agent', 'muxai-agent.js'), '--server', base, '--token', d.token, '--dir', maison], { stdio: 'ignore', env: { ...process.env, HOME: maison } });
  try {
    const fin = Date.now() + 8000;
    while (Date.now() < fin && !(await req('GET', '/api/devices')).corps.some(x => x.id === d.id && x.info && Number(x.info.version) >= 6)) await new Promise(r => setTimeout(r, 100));
    const p = (await req('POST', '/api/providers', { type: 'claude-code', name: 'Poste S', deviceId: d.id })).corps;
    const sk = (await req('GET', '/api/boot')).corps.skills.find(k => k.titre === 'outil-essai');
    const conv = (await req('POST', '/api/conversations', {})).corps;
    await req('PATCH', `/api/conversations/${conv.id}`, { skillIds: [sk.id] });
    await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'vas-y', providerId: p.id });
    const f = path.join(maison, '.muxai', 'skills', 'outil-essai');
    const fin2 = Date.now() + 8000;
    while (Date.now() < fin2 && !fs.existsSync(path.join(f, 'reference.md'))) await new Promise(r => setTimeout(r, 100));
    assert.equal(fs.readFileSync(path.join(f, 'reference.md'), 'utf8'), 'Détail utile');
    assert.match(fs.readFileSync(path.join(f, 'SKILL.md'), 'utf8'), /Utilise reference\.md/);
  } finally { agent.kill('SIGKILL'); }
});

test('conversation d’un projet : son titre est donné à l’IA (une conversation par service)', async () => {
  const prov = (await req('GET', '/api/boot')).corps.providers.find(p => p.name === 'Essai');
  const projet = (await req('POST', '/api/projects', { name: 'services' })).corps;
  const conv = (await req('POST', '/api/conversations', { projectId: projet.id })).corps;
  await req('PATCH', `/api/conversations/${conv.id}`, { title: 'VIGIE' });
  await req('POST', `/api/conversations/${conv.id}/messages`, { content: 'état ?', providerId: prov.id, model: 'modele-par-defaut' });
  assert.match(faux.dernierCorps.messages[0].content, /# Conversation « VIGIE » du projet « services »/);
});

test('titre trouvé par l’IA après la première réponse, jamais par-dessus un titre choisi', async () => {
  const prov = (await req('GET', '/api/boot')).corps.providers.find(p => p.name === 'Essai');
  const titreDe = async id => (await req('GET', '/api/conversations')).corps.find(c => c.id === id);
  const attendreTitre = async (id, ms = 5000) => { const fin = Date.now() + ms; let c; while (Date.now() < fin) { c = await titreDe(id); if (c && !c.titrage && !c.running && c.title === 'Plan de migration NAS') return c; await new Promise(r => setTimeout(r, 100)); } return c; };
  const auto = (await req('POST', '/api/conversations', {})).corps;
  await req('POST', `/api/conversations/${auto.id}/messages`, { content: 'je veux déplacer mes sauvegardes vers le nouveau NAS, par où commencer', providerId: prov.id, model: 'modele-par-defaut' });
  assert.equal((await attendreTitre(auto.id)).title, 'Plan de migration NAS');
  // Second answer: the title is not looked for again.
  const n = faux.titres;
  await req('POST', `/api/conversations/${auto.id}/messages`, { content: 'et ensuite ?', providerId: prov.id, model: 'modele-par-defaut' });
  await new Promise(r => setTimeout(r, 400));
  assert.equal(faux.titres, n);
  // A title chosen by hand (or by the Hub) stays.
  const choisi = (await req('POST', '/api/conversations', {})).corps;
  await req('PATCH', `/api/conversations/${choisi.id}`, { title: 'Relay' });
  await req('POST', `/api/conversations/${choisi.id}/messages`, { content: 'état du service', providerId: prov.id, model: 'modele-par-defaut' });
  await new Promise(r => setTimeout(r, 400));
  assert.equal((await titreDe(choisi.id)).title, 'Relay');
  assert.equal(faux.titres, n);
  // Asked explicitly from the menu, it renames anyway.
  const r = await req('POST', `/api/conversations/${choisi.id}/titre`);
  assert.equal(r.code, 200); assert.equal(r.corps.title, 'Plan de migration NAS');
  // Someone else's conversation: not found.
  const vide = (await req('POST', '/api/conversations', {})).corps;
  assert.equal((await req('POST', `/api/conversations/${vide.id}/titre`)).code, 400);
  assert.equal((await req('POST', `/api/conversations/${vide.id}/titre`, null, false)).code, 401);
});

test('validations : bouton pour une demande ordinaire, code recopié dans MuxAI pour une demande sensible', async () => {
  const hub = (m, chemin, corps) => fetch(base + chemin, { method: m, headers: { Authorization: 'Bearer ' + JETON_HUB, ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined }).then(async r => ({ code: r.status, corps: await r.json().catch(() => null) }));
  const cliquer = data => file.push({ update_id: ++idUpd, callback_query: { id: 'cq-v' + idUpd, from: MOI, data, message: { message_id: 1, chat: { id: MOI.id } } } });
  assert.equal((await fetch(base + '/api/hub/validations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  // Ordinary: two buttons on Telegram, one click approves.
  let n = appels.length;
  const a = await hub('POST', '/api/hub/validations', { compte: 'admin', titre: 'Publish Relay v2.9.0', details: '3 commits, 5 files' });
  assert.equal(a.code, 200); assert.equal(a.corps.telegram, 1);
  const msg = await attendre(x => appels.indexOf(x) >= n && x.methode === 'sendMessage' && /Publish Relay v2\.9\.0/.test(x.corps.text || ''));
  const boutons = msg.corps.reply_markup.inline_keyboard.flat().map(b => b.callback_data).filter(Boolean);
  assert.deepEqual(boutons, [`v:${a.corps.id}:ok`, `v:${a.corps.id}:no`]);
  assert.doesNotMatch(msg.corps.text, /\b\d{6}\b/, 'pas de code pour une demande ordinaire');
  n = appels.length; cliquer(`v:${a.corps.id}:ok`);
  assert.ok(await attendre(x => appels.indexOf(x) >= n && x.methode === 'editMessageText' && /Approved/.test(x.corps.text)));
  assert.equal((await hub('GET', '/api/hub/validations/' + a.corps.id)).corps.statut, 'validee');
  assert.equal((await req('POST', '/api/validations/' + a.corps.id, { decision: 'non' })).code, 409, 'décidée une seule fois');
  // Sensitive: the code goes to Telegram, a Telegram click cannot approve, MuxAI needs the exact code.
  n = appels.length;
  const b = await hub('POST', '/api/hub/validations', { compte: 'admin', titre: 'Delete 12 files in Vigie', details: 'removes the old parser', sensible: true, raisons: ['12 files deleted'] });
  const m2 = await attendre(x => appels.indexOf(x) >= n && x.methode === 'sendMessage' && /Delete 12 files/.test(x.corps.text || ''));
  const code = /\b(\d{6})\b/.exec(m2.corps.text)[1];
  assert.deepEqual(m2.corps.reply_markup.inline_keyboard.flat().map(x => x.callback_data).filter(Boolean), [`v:${b.corps.id}:no`], 'seulement Refuser sur Telegram');
  cliquer(`v:${b.corps.id}:ok`); await new Promise(r => setTimeout(r, 300));
  assert.equal((await hub('GET', '/api/hub/validations/' + b.corps.id)).corps.statut, 'attente');
  const liste = (await req('GET', '/api/validations')).corps;
  assert.ok(liste.some(v => v.id === b.corps.id && v.sensible && !('code' in v) && !('codeHash' in v)), 'le code ne sort jamais vers l’interface');
  const faux = code === '000000' ? '111111' : '000000';
  assert.equal((await req('POST', '/api/validations/' + b.corps.id, { decision: 'ok', code: faux })).code, 403);
  assert.equal((await req('POST', '/api/validations/' + b.corps.id, { decision: 'ok', code })).code, 200);
  assert.equal((await hub('GET', '/api/hub/validations/' + b.corps.id)).corps.statut, 'validee');
  // Three wrong codes: refused for good.
  const c3 = await hub('POST', '/api/hub/validations', { compte: 'admin', titre: 'New public repository', sensible: true });
  for (let i = 0; i < 3; i++) await req('POST', '/api/validations/' + c3.corps.id, { decision: 'ok', code: '123456' === code ? '654321' : '123456' });
  assert.equal((await hub('GET', '/api/hub/validations/' + c3.corps.id)).corps.statut, 'refusee');
  assert.match(m2.corps.text, /MuxAI → Validations/, 'le texte nomme la vraie page');
  // A Telegram click can refuse a sensitive request (never approve it).
  n = appels.length;
  const c4 = await hub('POST', '/api/hub/validations', { compte: 'admin', titre: 'CI workflow changed', sensible: true, raisons: ['.github/workflows/ci.yml changed'] });
  cliquer(`v:${c4.corps.id}:no`);
  assert.ok(await attendre(x => appels.indexOf(x) >= n && x.methode === 'editMessageText' && /Refused/.test(x.corps.text)));
  assert.equal((await hub('GET', '/api/hub/validations/' + c4.corps.id)).corps.statut, 'refusee');
  assert.equal((await req('POST', '/api/validations/' + c4.corps.id, { decision: 'ok', code })).code, 409, 'refusée : plus rien à approuver, même avec un code');
  // GitHub: no OAuth app set → no button; the callback refuses an unknown state; no token to hand out yet.
  assert.equal((await req('POST', '/api/github/oauth')).code, 409);
  const cb = await fetch(base + '/github/callback?code=abcd&state=inconnu', { redirect: 'manual', headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(cb.status, 302); assert.equal(cb.headers.get('location'), '/?github=refuse');
  assert.equal((await hub('POST', '/api/hub/github/jeton')).code, 409);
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
