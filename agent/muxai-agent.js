#!/usr/bin/env node
'use strict';
/* MuxAI — agent d'appareil. À lancer sur le poste dont MuxAI doit piloter les CLI (Claude Code, Codex).
   Zéro dépendance, Node.js >= 20. Connexion sortante uniquement : rien à ouvrir sur le poste.

   node muxai-agent.js --server https://muxai.exemple.fr --token <jeton>
   Options : --dir <dossier de travail par défaut>   --allow <commande> (répétable ; défaut : claude, codex ; un shell, bash ou powershell, ouvre le terminal aux IA, chaque commande validée) */
const { spawn } = require('node:child_process');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const argv = process.argv.slice(2), opt = { allow: [] };
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, '');
  if (k === 'allow') opt.allow.push(argv[++i]); else opt[k] = argv[++i];
}
// Sans options, l'agent lit ~/.muxai/config.json (écrit par la commande d'installation courte).
let saved = {};
try { saved = JSON.parse(fs.readFileSync(opt.config || path.join(os.homedir(), '.muxai', 'config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch {}
const SERVER = String(opt.server || process.env.MUXAI_SERVER || saved.server || '').replace(/\/+$/, '');
const TOKEN = opt.token || process.env.MUXAI_TOKEN || saved.token;
const DIR = path.resolve(opt.dir || process.env.MUXAI_DIR || saved.dir || os.homedir());
const ALLOW = new Set((opt.allow.length ? opt.allow : ['claude', 'codex']).map(s => s.toLowerCase()));
if (!SERVER || !TOKEN) { console.error('Usage : node muxai-agent.js --server <url> --token <jeton> [--dir <dossier>] [--allow <commande>]'); process.exit(1); }

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function post(route, body, timeout = 40000) {
  const r = await fetch(SERVER + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  if (r.status === 401) { console.error('Jeton refusé par le serveur : cet appareil a été supprimé ou le jeton est faux.'); process.exit(1); }
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
/* Seules les commandes autorisées au lancement de l'agent peuvent être exécutées. */
const allowed = cmd => ALLOW.has(path.basename(String(cmd)).toLowerCase().replace(/\.(exe|cmd|bat)$/, ''));

function version(cmd) {
  return new Promise(resolve => {
    let out = '';
    try {
      const c = spawn(cmd, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      c.stdout.on('data', d => { out += d; });
      c.on('error', () => resolve(null));
      c.on('close', () => resolve(out.trim().split('\n')[0].slice(0, 60) || null));
      setTimeout(() => { c.kill(); resolve(null); }, 8000);
    } catch { resolve(null); }
  });
}
// A shell given with --allow (bash, sh, zsh, pwsh, powershell or cmd) is offered to Ollama and API connectors as a
// terminal: MuxAI asks the owner before each command it sends.
const SHELL = ['bash', 'zsh', 'sh', 'pwsh', 'powershell', 'cmd'].find(x => ALLOW.has(x)) || '';
const info = { hostname: os.hostname(), platform: `${os.platform()} ${os.arch()}`, version: '13', clis: [], navigateur: '', shell: SHELL };

/* muxai-push: fetched from the server and put first in the CLIs' PATH. With it an AI can only ASK to publish (with a
   ticket that lives as long as its run); the owner approves in MuxAI and the server pushes. No GitHub token here. */
const MX = path.join(os.homedir(), '.muxai'), BIN = path.join(MX, 'bin');
async function installerOutil(nom) {
  try {
    const r = await fetch(SERVER + '/' + nom + '.js', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return;
    fs.mkdirSync(BIN, { recursive: true, mode: 0o700 });
    const js = path.join(MX, nom + '.js');
    fs.writeFileSync(js, await r.text(), { mode: 0o600 });
    if (process.platform === 'win32') fs.writeFileSync(path.join(BIN, nom + '.cmd'), `@"${process.execPath}" "${js}" %*\r\n`);
    else fs.writeFileSync(path.join(BIN, nom), `#!/bin/sh\nexec '${process.execPath.replace(/'/g, "'\\''")}' '${js.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o700 });
  } catch (e) { log(nom + ' non installé :', e.message); }
}
// muxai-nav: the same for the built-in browser (the AI drives it, the owner watches it in MuxAI).
const installerPush = () => Promise.all([installerOutil('muxai-push'), installerOutil('muxai-nav')]);
async function detect() { const found = []; for (const c of ALLOW) { if (c === SHELL || ['bash', 'zsh', 'sh', 'pwsh', 'powershell', 'cmd'].includes(c)) continue; const v = await version(c); if (v) found.push(`${c} ${v}`); } info.clis = found; info.navigateur = path.basename(trouverNavigateur()).slice(0, 60); }

/* A file the CLI just wrote, sent back to MuxAI. Only inside the home or working folder, never a hidden folder
   (.ssh, .claude, .muxai, .git…), a key or an env file, at most 2.5 MB (50 MB for video, sound and 3D). */
const OCTETS = 2.5 * 1024 * 1024, MEDIA = 50 * 1024 * 1024;
// Video, sound and 3D files (a cut, a render, a mix, a model): 50 MB, both ways (MuxAI 0.36.0, agent 11).
const estMedia = n => /\.(mp4|m4v|webm|mov|mp3|m4a|wav|ogg|opus|flac|blend|glb|stl)$/i.test(String(n || ''));
async function lire(job) {
  const delai = estMedia(job.lire) ? 600000 : 60000;
  const fin = body => post('/api/device/done', { id: job.id, ...body }, delai).catch(() => sleep(3000).then(() => post('/api/device/done', { id: job.id, ...body }, delai))).catch(e => log('envoi impossible :', e.message));
  try {
    const p = String(job.lire || '');
    const base = job.cwd && fs.existsSync(job.cwd) ? job.cwd : DIR;
    // « ~/x » or « $HOME/x », as the AI writes it: in the home folder.
    const reel = fs.realpathSync(/^(~|\$HOME)[\\/]/.test(p) ? path.join(os.homedir(), p.replace(/^(~|\$HOME)[\\/]/, '')) : path.resolve(base, p));
    const dedans = [os.homedir(), DIR].some(d => reel === d || reel.startsWith(d + path.sep));
    const parts = reel.split(/[\\/]+/).filter(Boolean);
    const cache = parts.some(x => x.startsWith('.')) || /\.(key|pem|p12|pfx|env|kdbx)$/i.test(reel) || /^(id_[a-z0-9]+|credentials|secrets?)(\.|$)/i.test(parts.at(-1) || '');
    if (!dedans || cache) return fin({ error: 'Fichier non transmis : hors du dossier de travail ou protégé' });
    const st = fs.statSync(reel);
    if (!st.isFile() || st.size > (estMedia(reel) ? MEDIA : OCTETS)) return fin({ error: 'Fichier non transmis : trop gros ou pas un fichier' });
    log('📎', path.basename(reel), st.size, 'octets');
    return fin({ fichier: { name: path.basename(reel), data: fs.readFileSync(reel).toString('base64') } });
  } catch (e) { return fin({ error: 'Fichier introuvable' }); }
}

/* A file the owner sent (Telegram), written to <working folder>/recus/. Plain name only, never hidden or a key,
   never over an existing file, at most 10 MB, and only inside the home or working folder. */
const RECU = 10 * 1024 * 1024;
async function ecrire(job) {
  const fin = body => post('/api/device/done', { id: job.id, ...body }, 60000).catch(() => sleep(3000).then(() => post('/api/device/done', { id: job.id, ...body }, 60000))).catch(e => log('envoi impossible :', e.message));
  try {
    const nom = String(job.ecrire || '');
    if (!nom || nom !== path.basename(nom) || /[\\/\0]/.test(nom) || nom.startsWith('.') || nom.length > 120 || /\.(key|pem|p12|pfx|env|kdbx)$/i.test(nom)) return fin({ error: 'Nom de fichier refusé' });
    const data = Buffer.from(String(job.data || ''), 'base64');
    if (!data.length || data.length > (estMedia(nom) ? MEDIA : RECU)) return fin({ error: 'Fichier vide ou trop gros' });
    const base = job.cwd && fs.existsSync(job.cwd) ? job.cwd : DIR;
    const dedans = p => [os.homedir(), DIR].some(d => p === d || p.startsWith(d + path.sep));
    const dossier = path.join(fs.realpathSync(base), 'recus');
    fs.mkdirSync(dossier, { recursive: true, mode: 0o755 });
    if (!dedans(fs.realpathSync(dossier))) return fin({ error: 'Dossier de réception hors du dossier de travail' });
    const ext = path.extname(nom), racine = nom.slice(0, nom.length - ext.length);
    for (let i = 0; i < 100; i++) {
      const cible = path.join(dossier, i ? `${racine}-${i}${ext}` : nom);
      try { fs.writeFileSync(cible, data, { flag: 'wx', mode: 0o644 }); log('📥', path.basename(cible), data.length, 'octets'); return fin({ chemin: cible }); }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    return fin({ error: 'Trop de fichiers du même nom' });
  } catch (e) { return fin({ error: 'Fichier non enregistré' }); }
}

/* A MuxAI skill (folder with a SKILL.md), written to ~/.muxai/skills/<name>/ so the CLI can read it. Plain relative
   paths only (no .., no hidden part, no absolute path), text files, replaced as a whole on each update. */
async function skill(job) {
  const fin = body => post('/api/device/done', { id: job.id, ...body }, 60000).catch(() => sleep(3000).then(() => post('/api/device/done', { id: job.id, ...body }, 60000))).catch(e => log('envoi impossible :', e.message));
  try {
    const nom = String(job.skill || '');
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(nom)) return fin({ error: 'Nom de skill refusé' });
    const fichiers = Array.isArray(job.fichiers) ? job.fichiers.slice(0, 80) : [];
    const racine = path.join(os.homedir(), '.muxai', 'skills'), dossier = path.join(racine, nom), neuf = dossier + '.neuf';
    fs.mkdirSync(racine, { recursive: true, mode: 0o700 });
    fs.rmSync(neuf, { recursive: true, force: true });
    let total = 0;
    for (const f of fichiers) {
      const rel = String(f.path || '');
      if (!rel || path.isAbsolute(rel) || rel.split(/[\\/]/).some(x => !x || x === '..' || x.startsWith('.'))) continue;
      const cible = path.join(neuf, rel), contenu = String(f.contenu || '');
      if (!cible.startsWith(neuf + path.sep) || (total += contenu.length) > 1024 * 1024) continue;
      fs.mkdirSync(path.dirname(cible), { recursive: true, mode: 0o700 });
      fs.writeFileSync(cible, contenu, { mode: 0o600 });
    }
    fs.rmSync(dossier, { recursive: true, force: true });
    fs.renameSync(neuf, dossier);
    log('🧩 skill', nom);
    return fin({ chemin: dossier });
  } catch (e) { return fin({ error: 'Skill non installé' }); }
}

/* Built-in browser: one headless Chromium (Chrome, Edge, Chromium or Playwright's) driven over the DevTools protocol
   through a pipe (no port opened), with its own profile in ~/.muxai/navigateur. One tab per conversation; the AI drives
   it with muxai-nav, the owner watches it live in MuxAI and can take over. Only http(s) pages, closed when idle. */
const NAV_PROFIL = path.join(MX, 'navigateur');
const TAILLES = { desktop: [1280, 800, false], tablet: [820, 1180, true], phone: [390, 844, true] };
function trouverNavigateur() {
  if (process.env.MUXAI_NAVIGATEUR) return fs.existsSync(process.env.MUXAI_NAVIGATEUR) ? process.env.MUXAI_NAVIGATEUR : '';
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (process.platform !== 'win32') {
    for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser'])
      for (const d of dirs) { const p = path.join(d, n); try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {} }
  }
  const fixes = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']
    : process.platform === 'win32'
      ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap(b => [path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(b, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')])
      : [];
  for (const p of fixes) if (fs.existsSync(p)) return p;
  // Playwright's own Chromium, when the machine has it.
  const pw = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright') : process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'ms-playwright') : path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const d of fs.readdirSync(pw).filter(x => /^chromium-\d+$/.test(x)).sort().reverse())
      for (const rel of [['chrome-linux', 'chrome'], ['chrome-linux64', 'chrome'], ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'], ['chrome-win', 'chrome.exe'], ['chrome-win64', 'chrome.exe']]) {
        const p = path.join(pw, d, ...rel); if (fs.existsSync(p)) return p;
      }
  } catch {}
  return '';
}
const nav = { bin: '', proc: null, seq: 0, attente: new Map(), ecoute: new Set(), onglets: new Map(), lancement: null };
function cdp(method, params = {}, sessionId, delai = 20000) {
  if (!nav.proc) return Promise.reject(new Error('browser closed'));
  const id = ++nav.seq;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { nav.attente.delete(id); reject(new Error(method + ': no answer')); }, delai);
    nav.attente.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
    nav.proc.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
}
function lancerNavigateur() {
  if (nav.proc) return Promise.resolve();
  if (nav.lancement) return nav.lancement;
  return nav.lancement = new Promise((resolve, reject) => {
    nav.bin = nav.bin || trouverNavigateur();
    if (!nav.bin) return reject(new Error('No Chrome, Edge or Chromium found on this machine (install one, or set MUXAI_NAVIGATEUR to its path)'));
    fs.mkdirSync(NAV_PROFIL, { recursive: true, mode: 0o700 });
    const flags = ['--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + NAV_PROFIL, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--disable-default-apps', '--mute-audio', '--hide-scrollbars', '--password-store=basic', '--window-size=1280,800'];
    if (process.getuid && process.getuid() === 0) flags.push('--no-sandbox');
    let p, err = '';
    try { p = spawn(nav.bin, [...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { nav.lancement = null; return reject(e); }
    nav.proc = p;
    p.stderr.on('data', d => { err = (err + d).slice(-1500); });
    let buf = '';
    p.stdio[4].on('data', d => {
      buf += d;
      for (let i; (i = buf.indexOf('\0')) >= 0;) {
        const s = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(s); } catch { continue; }
        if (m.id) { const w = nav.attente.get(m.id); if (w) { nav.attente.delete(m.id); m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result || {}); } }
        else for (const f of nav.ecoute) f(m);
      }
    });
    p.stdio[3].on('error', () => {});
    const fini = () => {
      nav.proc = null; nav.lancement = null; nav.onglets.clear();
      for (const w of nav.attente.values()) w.reject(new Error('browser closed'));
      nav.attente.clear();
    };
    p.on('error', e => { fini(); reject(e); });
    p.on('exit', code => { if (nav.lancement) log('navigateur arrêté', code ?? '', err.split('\n').filter(Boolean).pop() || ''); fini(); reject(new Error('The browser stopped: ' + (err.split('\n').filter(Boolean).pop() || 'code ' + code).slice(0, 200))); });
    cdp('Browser.getVersion', {}, null, 30000).then(v => { log('🌐', v.product, '(' + path.basename(nav.bin) + ')'); resolve(); }, e => { try { p.kill(); } catch {} reject(e); });
  });
}
async function onglet(conv, creer) {
  let o = nav.onglets.get(conv);
  if (o || !creer) { if (o) o.vu = Date.now(); return o; }
  await lancerNavigateur();
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  o = { targetId, sessionId, vu: Date.now(), taille: 'desktop', theme: '', charge: 0 };
  nav.onglets.set(conv, o);
  await cdp('Page.enable', {}, sessionId);
  await tailleOnglet(o, 'desktop');
  return o;
}
function tailleOnglet(o, t) {
  const [width, height, mobile] = TAILLES[t] || TAILLES.desktop; o.taille = TAILLES[t] ? t : 'desktop';
  return cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height }, o.sessionId)
    .then(() => cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 }, o.sessionId).catch(() => {}));
}
const evaluer = (o, expression, attendre = false) => cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: attendre, userGesture: true }, o.sessionId).then(r => {
  if (r.exceptionDetails) throw new Error(((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text || 'script error').split('\n')[0].slice(0, 300));
  return (r.result || {}).value;
});
// After an action: wait until the page has loaded (a click may navigate), at most ~10 s, then let it settle.
async function stable(o, max = 10000) {
  await sleep(250);
  for (const fin = Date.now() + max; Date.now() < fin;) {
    try { if (await evaluer(o, 'document.readyState') === 'complete') break; } catch {}
    await sleep(250);
  }
  await sleep(300);
}
const urlPermise = u => { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.href : ''; } catch { return ''; } };
async function aller(o, url) {
  const r = await cdp('Page.navigate', { url }, o.sessionId, 30000);
  if (r.errorText) throw new Error(r.errorText + ' — ' + url);
  await stable(o, 15000);
}
const souris = (o, type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra }, o.sessionId);
async function cliquerXY(o, x, y) { await souris(o, 'mouseMoved', x, y, { button: 'none' }); await souris(o, 'mousePressed', x, y); await souris(o, 'mouseReleased', x, y); }
// The numbered elements of the page (links, buttons, fields), as muxai-nav read shows them; the number stays on the element.
const LIRE = `(() => {
  const sel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=switch],[role=option],[contenteditable=""],[contenteditable=true],[onclick]';
  document.querySelectorAll('[data-muxai-ref]').forEach(e => e.removeAttribute('data-muxai-ref'));
  const out = []; let n = 0;
  for (const e of document.querySelectorAll(sel)) {
    const r = e.getBoundingClientRect(), st = getComputedStyle(e);
    if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.display === 'none' || e.disabled) continue;
    if (n >= 200) break;
    e.setAttribute('data-muxai-ref', ++n);
    const tag = e.tagName.toLowerCase(), type = tag === 'input' ? (e.type || 'text') : '';
    const val = type && !['password', 'checkbox', 'radio', 'submit', 'button'].includes(type) && e.value ? ' = "' + e.value.slice(0, 40) + '"' : '';
    const coche = ['checkbox', 'radio'].includes(type) ? (e.checked ? ' [x]' : ' [ ]') : '';
    const lab = (e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.innerText || e.placeholder || e.title || e.alt || e.name || (type === 'submit' ? e.value : '') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
    const href = tag === 'a' ? ' → ' + (e.getAttribute('href') || '').slice(0, 80) : '';
    const hors = r.bottom < 0 || r.top > innerHeight ? ' (scroll to see)' : '';
    out.push('[' + n + '] ' + (e.getAttribute('role') || tag) + (type ? ':' + type : '') + ' ' + JSON.stringify(lab) + val + coche + href + hors);
  }
  const texte = document.body ? document.body.innerText.replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim() : '';
  return { texte: texte.slice(0, 12000) + (texte.length > 12000 ? '\\n…' : ''), elements: out.join('\\n'), defilement: Math.round(scrollY) + '/' + Math.max(0, document.documentElement.scrollHeight - innerHeight) };
})()`;
async function centreRef(o, ref) {
  const c = await evaluer(o, `(() => { const e = document.querySelector('[data-muxai-ref="${Number(ref)}"]'); if (!e) return null; e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  if (!c) throw new Error('No element [' + ref + '] on this page: run read again');
  return c;
}
async function centreTexte(o, texte) {
  const c = await evaluer(o, `(() => { const t = ${JSON.stringify(String(texte).toLowerCase())}; const all = [...document.querySelectorAll('a,button,input[type=submit],input[type=button],summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[onclick]')];
    const vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
    const txt = e => (e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const e = all.find(e => vis(e) && txt(e) === t) || all.find(e => vis(e) && txt(e).includes(t)); if (!e) return null;
    e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  if (!c) throw new Error('Nothing clickable with the text "' + String(texte).slice(0, 60) + '"');
  return c;
}
const TOUCHES = { Enter: [13, '\r'], Tab: [9, ''], Escape: [27, ''], Backspace: [8, ''], Delete: [46, ''], ArrowUp: [38, ''], ArrowDown: [40, ''], ArrowLeft: [37, ''], ArrowRight: [39, ''], PageUp: [33, ''], PageDown: [34, ''], Home: [36, ''], End: [35, ''], Space: [32, ' '] };
async function touche(o, nom) {
  const k = Object.keys(TOUCHES).find(x => x.toLowerCase() === String(nom).toLowerCase());
  if (!k) throw new Error('Unknown key: ' + String(nom).slice(0, 20) + ' (' + Object.keys(TOUCHES).join(', ') + ')');
  const [code, text] = TOUCHES[k], key = k === 'Space' ? ' ' : k;
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: k === 'Space' ? 'Space' : k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, ...(text ? { text } : {}) }, o.sessionId);
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: k === 'Space' ? 'Space' : k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code }, o.sessionId);
}
async function etat(o, avecImage = true) {
  let url = '', titre = '';
  try { const h = await cdp('Target.getTargetInfo', { targetId: o.targetId }); url = h.targetInfo.url; titre = h.targetInfo.title; } catch {}
  const r = { url: url === 'about:blank' ? '' : url, titre: titre === 'about:blank' ? '' : titre, taille: o.taille, theme: o.theme || 'light' };
  if (avecImage) { try { r.image = (await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 60 }, o.sessionId)).data; } catch {} }
  return r;
}
async function actionNav(n) {
  const conv = String(n.conv || ''), a = String(n.action || '');
  if (!/^[\w-]{1,64}$/.test(conv)) throw new Error('bad request');
  if (a === 'fermer') { const o = nav.onglets.get(conv); if (o) { nav.onglets.delete(conv); await cdp('Target.closeTarget', { targetId: o.targetId }).catch(() => {}); } finNavigateur(); return { ferme: true }; }
  const o = await onglet(conv, a === 'ouvrir');
  if (!o) throw new Error('The browser is not open: start with open <url>');
  const sortie = {};
  switch (a) {
    case 'ouvrir': {
      if (n.url) { const u = urlPermise(n.url); if (!u) throw new Error('Only http and https addresses can be opened'); await aller(o, u); }
      break;
    }
    case 'voir': break;
    case 'lire': Object.assign(sortie, await evaluer(o, LIRE)); break;
    case 'cliquer': {
      const [x, y] = n.ref ? await centreRef(o, n.ref) : n.texte ? await centreTexte(o, n.texte) : [Number(n.x), Number(n.y)];
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Click where? Give an element number, a text or x y');
      await cliquerXY(o, x, y); await stable(o); break;
    }
    case 'taper': {
      if (n.ref) { const [x, y] = await centreRef(o, n.ref); await cliquerXY(o, x, y); if (n.vider !== false) await evaluer(o, `(() => { const e = document.activeElement; if (e && 'value' in e && !/^(checkbox|radio|file|submit|button)$/.test(e.type)) { e.select && e.select(); } })()`); }
      await cdp('Input.insertText', { text: String(n.texte || '').slice(0, 5000) }, o.sessionId);
      if (n.entree) { await touche(o, 'Enter'); await stable(o); } else await sleep(150);
      break;
    }
    case 'touche': await touche(o, n.touche); await stable(o, 5000); break;
    case 'defiler': {
      const [w, h] = TAILLES[o.taille] || TAILLES.desktop, dy = Math.max(-20000, Math.min(20000, Number(n.dy) || Math.round(h * 0.8)));
      await souris(o, 'mouseWheel', Number(n.x) || w / 2, Number(n.y) || h / 2, { button: 'none', deltaX: 0, deltaY: dy }); await sleep(400); break;
    }
    case 'retour': await evaluer(o, 'history.back()').catch(() => {}); await stable(o); break;
    case 'recharger': await cdp('Page.reload', {}, o.sessionId); await stable(o, 15000); break;
    case 'taille': await tailleOnglet(o, n.taille); await sleep(300); break;
    case 'theme': o.theme = n.theme === 'dark' ? 'dark' : 'light'; await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: o.theme }] }, o.sessionId); await sleep(300); break;
    case 'js': { const v = await evaluer(o, String(n.code || '').slice(0, 20000), true); sortie.sortie = (v === undefined ? 'undefined' : typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 8000); break; }
    case 'capture': {
      let clip;
      if (n.complete) { const m = await cdp('Page.getLayoutMetrics', {}, o.sessionId); const s = m.cssContentSize || m.contentSize; clip = { x: 0, y: 0, width: Math.ceil(s.width), height: Math.min(Math.ceil(s.height), 8000), scale: 1 }; }
      sortie.png = (await cdp('Page.captureScreenshot', { format: 'png', ...(clip ? { clip, captureBeyondViewport: true } : {}) }, o.sessionId, 40000)).data;
      break;
    }
    default: throw new Error('Unknown browser action: ' + a.slice(0, 20));
  }
  return { ...(await etat(o)), ...sortie };
}
// Idle tabs close after 20 minutes; with no tab left the browser stops.
function finNavigateur() { if (nav.proc && !nav.onglets.size) { const p = nav.proc; setTimeout(() => { if (p === nav.proc && !nav.onglets.size) try { p.kill(); } catch {} }, 60000).unref(); } }
setInterval(() => {
  for (const [conv, o] of nav.onglets) if (Date.now() - o.vu > 20 * 60000) { nav.onglets.delete(conv); cdp('Target.closeTarget', { targetId: o.targetId }).catch(() => {}); }
  finNavigateur();
}, 60000).unref();
process.on('exit', () => { try { nav.proc && nav.proc.kill(); } catch {} });
async function navJob(job) {
  const fin = body => post('/api/device/done', { id: job.id, ...body }, 60000).catch(() => sleep(3000).then(() => post('/api/device/done', { id: job.id, ...body }, 60000))).catch(e => log('envoi impossible :', e.message));
  try {
    const r = await Promise.race([actionNav(job.nav || {}), sleep(50000).then(() => { throw new Error('The page took too long to answer'); })]);
    return fin({ nav: r });
  } catch (e) { return fin({ error: 'Browser: ' + String(e.message || e).slice(0, 300) }); }
}

/* Codex sign-in in the browser (work accounts, where one-time codes are off): after signing in, the user's browser lands on
   http://127.0.0.1:1455/auth/callback?… of THIS machine, where `codex login` waits. The user pastes that address in MuxAI and
   the agent opens it here. Only that page of a local port: nothing else can be reached this way. */
async function rappel(job) {
  const fin = body => post('/api/device/done', { id: job.id, ...body }, 60000).catch(e => log('envoi impossible :', e.message));
  let u;
  try { u = new URL(String(job.rappel || '')); } catch { return fin({ error: 'Not a valid address' }); }
  const port = Number(u.port);
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname) || port < 1024 || port > 65535 || u.pathname !== '/auth/callback' || u.username || u.password) return fin({ error: 'Only the sign-in return address of this machine is accepted' });
  try {
    const r = await fetch(`http://127.0.0.1:${port}/auth/callback${u.search}`, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
    // Codex then sends the browser to its own /success page and only finishes once that page is opened: open it too,
    // on the same local port only.
    let suite = null;
    try { suite = r.status >= 300 && r.status < 400 ? new URL(r.headers.get('location') || '', `http://127.0.0.1:${port}/`) : null; } catch {}
    if (suite && suite.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(suite.hostname) && Number(suite.port) === port && /^\/success\b/.test(suite.pathname))
      await fetch(`http://127.0.0.1:${port}${suite.pathname}${suite.search}`, { redirect: 'manual', signal: AbortSignal.timeout(10000) }).then(x => x.arrayBuffer()).catch(() => {});
    return fin({ code: r.status < 400 ? 0 : r.status, err: r.status < 400 ? '' : `HTTP ${r.status}` });
  } catch (e) { return fin({ error: 'Codex no longer waits for this sign-in: start it again (' + String(e.message || e).slice(0, 120) + ')' }); }
}

const running = new Map();
function run(job) {
  if (job.rappel) return rappel(job);
  if (job.lire) return lire(job);
  if (job.ecrire) return ecrire(job);
  if (job.skill) return skill(job);
  if (job.nav) return navJob(job);
  let chain = Promise.resolve(), buf = '', timer = null, err = '';
  // Output is sent in order and never dropped: when the server is briefly unreachable (redeploy, proxy reload), each
  // piece is retried for up to two minutes before giving up.
  const envoi = async (route, body) => {
    for (let essai = 0, attente = 1000, fin = Date.now() + 120000; ; essai++) {
      try { return await post(route, body, 20000); }
      catch (e) { if (Date.now() + attente > fin) { log('envoi impossible :', e.message); return; } if (!essai) log('serveur injoignable, nouvel essai…', e.message); await sleep(attente); attente = Math.min(attente * 2, 10000); }
    }
  };
  const send = (route, body) => { chain = chain.then(() => envoi(route, body)); return chain; };
  const flushOut = () => { clearTimeout(timer); timer = null; if (buf) { const data = buf; buf = ''; send('/api/device/out', { id: job.id, data }); } };
  const finish = body => { running.delete(job.id); flushOut(); send('/api/device/done', { id: job.id, ...body }); };
  send('/api/device/out', { id: job.id, data: '' }); // accusé de réception
  if (!allowed(job.cmd)) return finish({ error: `Commande non autorisée sur cet appareil : ${job.cmd} (relance l'agent avec --allow)` });
  const cwd = job.cwd && fs.existsSync(job.cwd) ? job.cwd : DIR;
  let child;
  // The CLI gets muxai-push and the server's address, never this device's own token.
  const env = { ...process.env, ...(job.env || {}), PATH: BIN + path.delimiter + ((job.env && job.env.PATH) || process.env.PATH || ''), MUXAI_SERVER: SERVER };
  delete env.MUXAI_TOKEN;
  if (!(job.env && job.env.MUXAI_PUSH_URL)) delete env.MUXAI_PUSH_URL;
  try { child = spawn(job.cmd, job.args || [], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
  catch (e) { return finish({ error: e.message }); }
  running.set(job.id, child);
  log('▶', job.cmd, (job.args || []).slice(0, 3).join(' '), '…', 'dans', cwd);
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', d => { buf += d; if (buf.length > 65536) flushOut(); else if (!timer) timer = setTimeout(flushOut, 120); });
  child.stderr.on('data', d => { err = (err + d).slice(-2000); if (job.stderr) { buf += d; if (!timer) timer = setTimeout(flushOut, 120); } });   // stderr: a CLI that prints its sign-in link there
  child.on('error', e => finish({ error: e.code === 'ENOENT' ? `Commande introuvable sur l'appareil : ${job.cmd}` : e.code === 'EINVAL' ? `Impossible de lancer ${job.cmd} : indique le chemin complet du .exe dans le connecteur` : e.message }));
  child.on('close', code => { if (running.has(job.id)) { log('■ terminé, code', code); finish({ code, err: err.trim() }); } });
  child.stdin.on('error', () => {});
  child.stdin.end(job.input || '');
}

(async () => {
  await detect();
  await installerPush();
  setInterval(detect, 600000).unref();
  log(`Agent MuxAI sur ${info.hostname} → ${SERVER}`);
  log('Commandes autorisées :', [...ALLOW].join(', '), '| détectées :', info.clis.join(', ') || 'aucune');
  let wait = 1000, up = false;
  for (;;) {
    try {
      const r = await post('/api/device/poll', { info }, 180000);   // a reply may carry a 50 MB file
      if (!up) { up = true; log('Connecté au serveur.'); }
      wait = 1000;
      for (const id of r.cancel || []) { const c = running.get(id); if (c) c.kill(); }
      for (const job of r.jobs || []) run(job);
    } catch (e) {
      if (up) { up = false; log('Serveur injoignable, nouvelle tentative…', e.message); }
      await sleep(wait); wait = Math.min(wait * 2, 30000);
    }
  }
})();
