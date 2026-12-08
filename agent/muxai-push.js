#!/usr/bin/env node
'use strict';
/* muxai-push "message" [--branch name]
   One command for an AI to publish its work: stage, commit and push the current repository, then print ONE line.
   Replaces status / diff / add / commit / push (and their long outputs) so that publishing costs few tokens.
   It only pushes to a GitHub repository the MuxAI administrator opened to the AIs, and refuses files that look like secrets. */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const fin = (texte, code = 1) => { (code ? process.stderr : process.stdout).write(String(texte).split('\n').filter(Boolean)[0].slice(0, 220) + '\n'); process.exit(code); };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }).trim();
const erreur = e => String((e.stderr || e.message || e)).trim().split('\n').filter(l => !/^(hint|remote: (Create|Resolving))/.test(l)).join('\n');

const args = process.argv.slice(2);
let message = '', branche = '';
for (let i = 0; i < args.length; i++) { if (args[i] === '--branch') branche = String(args[++i] || ''); else if (!message) message = args[i]; }
if (!message.trim()) fin('usage: muxai-push "commit message" [--branch name]');
if (branche && !/^[\w][\w./-]{0,80}$/.test(branche)) fin('invalid branch name');

const SECRET = /(^|\/)(\.env(\..+)?|.*\.pem|.*\.key|id_(rsa|ed25519|ecdsa)(\.pub)?|credentials\.json|secrets?\.(json|ya?ml)|.*\.p12|\.npmrc|\.netrc)$/i;
try {
  git('rev-parse', '--show-toplevel');
  const url = git('config', '--get', 'remote.origin.url'), m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url);
  if (!m) fin('origin is not a GitHub repository');
  const owner = m[1].toLowerCase(), repo = owner + '/' + m[2].toLowerCase();
  let g; try { g = JSON.parse(fs.readFileSync(process.env.MUXAI_GH_FILE || '', 'utf8')); } catch { fin('GitHub is not connected in MuxAI'); }
  if (!g.token) fin('GitHub is not connected in MuxAI');
  if (!(g.orgs || []).includes(owner) && !(g.repos || []).includes(repo)) fin(`${repo} is not opened to the AIs (MuxAI > GitHub)`);
  if (branche) git('checkout', '-q', '-B', branche);
  git('add', '-A');
  const staged = git('diff', '--cached', '--name-only').split('\n').filter(Boolean);
  const secret = staged.find(f => SECRET.test(f));
  if (secret) { git('reset', '-q'); fin(`refused: ${secret} looks like a secret; add it to .gitignore`); }
  if (staged.length) git('commit', '-q', '-m', message.slice(0, 500));
  const nom = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (nom === 'HEAD') fin('detached HEAD: pass --branch name');
  git('push', '-q', '-u', 'origin', nom);
  fin(`pushed ${git('rev-parse', '--short', 'HEAD')} to ${repo}@${nom}${staged.length ? ` (${staged.length} file${staged.length > 1 ? 's' : ''})` : ' (nothing new to commit)'}`, 0);
} catch (e) { fin('failed: ' + erreur(e)); }
