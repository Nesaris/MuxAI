#!/usr/bin/env node
'use strict';
/* MuxAI — agent d'appareil. À lancer sur le poste dont MuxAI doit piloter les CLI (Claude Code, Codex).
   Zéro dépendance, Node.js >= 20. Connexion sortante uniquement : rien à ouvrir sur le poste.

   node muxai-agent.js --server https://muxai.exemple.fr --token <jeton>
   Options : --dir <dossier de travail par défaut>   --allow <commande> (répétable ; défaut : claude, codex) */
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
const info = { hostname: os.hostname(), platform: `${os.platform()} ${os.arch()}`, version: '7', clis: [] };

/* muxai-push: fetched from the server and put first in the CLIs' PATH. With it an AI can only ASK to publish (with a
   ticket that lives as long as its run); the owner approves in MuxAI and the server pushes. No GitHub token here. */
const MX = path.join(os.homedir(), '.muxai'), BIN = path.join(MX, 'bin');
async function installerPush() {
  try {
    const r = await fetch(SERVER + '/muxai-push.js', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return;
    fs.mkdirSync(BIN, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(MX, 'muxai-push.js'), await r.text(), { mode: 0o600 });
    const js = path.join(MX, 'muxai-push.js');
    if (process.platform === 'win32') fs.writeFileSync(path.join(BIN, 'muxai-push.cmd'), `@"${process.execPath}" "${js}" %*\r\n`);
    else fs.writeFileSync(path.join(BIN, 'muxai-push'), `#!/bin/sh\nexec '${process.execPath.replace(/'/g, "'\\''")}' '${js.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o700 });
  } catch (e) { log('muxai-push non installé :', e.message); }
}
async function detect() { const found = []; for (const c of ALLOW) { const v = await version(c); if (v) found.push(`${c} ${v}`); } info.clis = found; }

/* A file the CLI just wrote, sent back to MuxAI. Only inside the home or working folder, never a hidden folder
   (.ssh, .claude, .muxai, .git…), a key or an env file, at most 2.5 MB. */
const OCTETS = 2.5 * 1024 * 1024;
async function lire(job) {
  const fin = body => post('/api/device/done', { id: job.id, ...body }, 60000).catch(() => sleep(3000).then(() => post('/api/device/done', { id: job.id, ...body }, 60000))).catch(e => log('envoi impossible :', e.message));
  try {
    const p = String(job.lire || '');
    const base = job.cwd && fs.existsSync(job.cwd) ? job.cwd : DIR;
    const reel = fs.realpathSync(path.resolve(base, p));
    const dedans = [os.homedir(), DIR].some(d => reel === d || reel.startsWith(d + path.sep));
    const parts = reel.split(/[\\/]+/).filter(Boolean);
    const cache = parts.some(x => x.startsWith('.')) || /\.(key|pem|p12|pfx|env|kdbx)$/i.test(reel) || /^(id_[a-z0-9]+|credentials|secrets?)(\.|$)/i.test(parts.at(-1) || '');
    if (!dedans || cache) return fin({ error: 'Fichier non transmis : hors du dossier de travail ou protégé' });
    const st = fs.statSync(reel);
    if (!st.isFile() || st.size > OCTETS) return fin({ error: 'Fichier non transmis : trop gros ou pas un fichier' });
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
    if (!data.length || data.length > RECU) return fin({ error: 'Fichier vide ou trop gros' });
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

const running = new Map();
function run(job) {
  if (job.lire) return lire(job);
  if (job.ecrire) return ecrire(job);
  if (job.skill) return skill(job);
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
  try { child = spawn(job.cmd, job.args || [], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
  catch (e) { return finish({ error: e.message }); }
  running.set(job.id, child);
  log('▶', job.cmd, (job.args || []).slice(0, 3).join(' '), '…', 'dans', cwd);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', d => { buf += d; if (buf.length > 65536) flushOut(); else if (!timer) timer = setTimeout(flushOut, 120); });
  child.stderr.on('data', d => { err = (err + d).slice(-2000); });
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
      const r = await post('/api/device/poll', { info });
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
