#!/usr/bin/env node
'use strict';
/* muxai-nav <command> — the built-in browser of a MuxAI conversation, for the AI.
   The browser runs on this machine (headless Chrome, Edge or Chromium, driven by the MuxAI agent); the owner watches
   it live in the conversation and can take control. Works inside a MuxAI run only (MUXAI_PUSH_TICKET and the server
   address come from the device agent). Exit code 0 on success, 1 on error (message on stderr).

   open <url> · read · click <n | "text" | x y> · type "text" [--in n] [--enter] [--append] · key <Enter|Tab|Escape|…>
   scroll [down|up|<px>] · back · reload · shot [--full] · size <desktop|tablet|phone> · theme <light|dark>
   js "<expression>" · close */
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const SERVER = String(process.env.MUXAI_PUSH_URL || process.env.MUXAI_SERVER || '').replace(/\/+$/, '');
const TICKET = String(process.env.MUXAI_PUSH_TICKET || '');
const AIDE = 'usage: muxai-nav open <url> | read | click <n|"text"|x y> | type "text" [--in n] [--enter] [--append] | key <name> | scroll [down|up|px] | back | reload | shot [--full] | size desktop|tablet|phone | theme light|dark | js "expr" | close';
const erreur = t => { process.stderr.write(String(t).slice(0, 600) + '\n'); process.exit(1); };

const args = process.argv.slice(2), cmd = String(args[0] || '').toLowerCase(), reste = args.slice(1);
const drapeau = f => { const i = reste.indexOf(f); if (i < 0) return false; reste.splice(i, 1); return true; };
const valeur = f => { const i = reste.indexOf(f); if (i < 0) return ''; const v = reste[i + 1]; reste.splice(i, 2); return v || ''; };
if (!cmd || cmd === 'help' || cmd === '--help') { process.stdout.write(AIDE + '\n'); process.exit(0); }
if (!SERVER || !TICKET) erreur('muxai-nav only works inside a MuxAI conversation on a linked machine');

let corps;
switch (cmd) {
  case 'open': case 'goto': case 'go': {
    let u = String(reste[0] || '').trim();
    if (!u) erreur('usage: muxai-nav open <url>');
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = (/^(localhost|127\.|\[::1\])/.test(u) ? 'http://' : 'https://') + u;
    corps = { action: 'ouvrir', url: u }; break;
  }
  case 'read': case 'text': corps = { action: 'lire' }; break;
  case 'click': {
    if (reste.length >= 2 && reste.slice(0, 2).every(x => /^\d+(\.\d+)?$/.test(x))) corps = { action: 'cliquer', x: Number(reste[0]), y: Number(reste[1]) };
    else if (/^\[?\d+\]?$/.test(reste[0] || '')) corps = { action: 'cliquer', ref: Number(String(reste[0]).replace(/\D/g, '')) };
    else if (reste.join(' ').trim()) corps = { action: 'cliquer', texte: reste.join(' ').trim() };
    else erreur('usage: muxai-nav click <element number | "text" | x y>');
    break;
  }
  case 'type': case 'fill': {
    const dans = valeur('--in'), entree = drapeau('--enter'), ajout = drapeau('--append');
    corps = { action: 'taper', texte: reste.join(' '), entree, vider: !ajout, ...(dans ? { ref: Number(String(dans).replace(/\D/g, '')) } : {}) };
    if (!corps.texte && !entree) erreur('usage: muxai-nav type "text" [--in n] [--enter]');
    break;
  }
  case 'key': case 'press': if (!reste[0]) erreur('usage: muxai-nav key Enter|Tab|Escape|Backspace|ArrowDown|PageDown|…'); corps = { action: 'touche', touche: reste[0] }; break;
  case 'scroll': {
    const v = String(reste[0] || 'down').toLowerCase();
    corps = { action: 'defiler', ...(v === 'up' ? { dy: -600 } : v === 'down' ? {} : /^-?\d+$/.test(v) ? { dy: Number(v) } : erreur('usage: muxai-nav scroll [down|up|<pixels>]')) };
    break;
  }
  case 'back': corps = { action: 'retour' }; break;
  case 'reload': corps = { action: 'recharger' }; break;
  case 'shot': case 'screenshot': corps = { action: 'capture', complete: drapeau('--full') }; break;
  case 'size': case 'viewport': {
    const t = String(reste[0] || '').toLowerCase().replace('mobile', 'phone');
    if (!['desktop', 'tablet', 'phone'].includes(t)) erreur('usage: muxai-nav size desktop|tablet|phone');
    corps = { action: 'taille', taille: t }; break;
  }
  case 'theme': { const t = String(reste[0] || '').toLowerCase(); if (!['light', 'dark'].includes(t)) erreur('usage: muxai-nav theme light|dark'); corps = { action: 'theme', theme: t }; break; }
  case 'js': case 'eval': if (!reste.join(' ').trim()) erreur('usage: muxai-nav js "<expression>"'); corps = { action: 'js', code: reste.join(' ') }; break;
  case 'close': corps = { action: 'fermer' }; break;
  default: erreur('unknown command: ' + cmd + '\n' + AIDE);
}

(async () => {
  let r, j;
  try {
    r = await fetch(SERVER + '/api/nav', { method: 'POST', headers: { Authorization: 'Bearer ' + TICKET, 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal: AbortSignal.timeout(90000) });
    j = await r.json().catch(() => ({}));
  } catch (e) { erreur('MuxAI cannot be reached: ' + (e.message || e)); }
  if (!r.ok) erreur(j.error || 'HTTP ' + r.status);
  if (corps.action === 'fermer') { process.stdout.write('Browser closed.\n'); return; }
  const tete = (j.titre ? j.titre + ' — ' : '') + (j.url || 'blank page') + (j.taille && j.taille !== 'desktop' ? ' [' + j.taille + ']' : '');
  const lignes = [tete];
  if (corps.action === 'lire') {
    lignes.push('', j.texte || '(no text)', '', 'Elements (use their number with click / type --in):', j.elements || '(none)', '', 'Scroll: ' + (j.defilement || '0/0'));
  }
  if (corps.action === 'js') lignes.push(j.sortie ?? '');
  if (corps.action === 'capture' && j.png) {
    const f = path.join(os.tmpdir(), `muxai-nav-${Date.now()}.png`);
    fs.writeFileSync(f, Buffer.from(j.png, 'base64'), { mode: 0o600 });
    lignes.push('Screenshot: ' + f + ' (read this file to see the page)');
  }
  if (corps.action !== 'lire' && corps.action !== 'js' && corps.action !== 'capture') lignes.push('(run read to see the page text and its numbered elements)');
  process.stdout.write(lignes.join('\n') + '\n');
})();
