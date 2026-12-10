#!/usr/bin/env node
'use strict';
/* muxai-push "message" [--branch name]      muxai-push --wait <id>
   How an AI publishes its work from a MuxAI conversation, in one command and one line of output. It stages and commits
   in the current repository, then ASKS: the commits go to MuxAI as a git bundle, the owner approves (or types the
   Telegram code when the push is sensitive), and the MuxAI server pushes to GitHub itself. The AI never holds a GitHub
   token and never pushes. Runs on a linked machine, inside a MuxAI run (MUXAI_PUSH_TICKET and the server address come
   from the device agent). Exit code: 0 pushed, nothing to push or handed to the owner, 1 refused or failed.
   It waits one minute at most: an owner who answers later must not keep an AI polling (every check costs a turn).
   Past that minute the request stays with MuxAI, which pushes on approval and tells the owner; the AI ends its turn. */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const fin = (texte, code = 1) => { (code === 1 ? process.stderr : process.stdout).write(String(texte).split('\n').filter(Boolean)[0].slice(0, 240) + '\n'); process.exit(code); };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, maxBuffer: 64 * 1024 * 1024 }).trim();
const erreur = e => String((e.stderr || e.message || e)).trim().split('\n').filter(l => !/^hint/.test(l)).join('\n');

const SERVER = String(process.env.MUXAI_PUSH_URL || process.env.MUXAI_SERVER || '').replace(/\/+$/, '');
const TICKET = String(process.env.MUXAI_PUSH_TICKET || '');
const ATTENTE = Math.max(1, Number(process.env.MUXAI_PUSH_WAIT) || 60) * 1000;

const args = process.argv.slice(2);
/* muxai-push --agents: Claude Code's PreToolUse hook before it launches a sub-agent. It asks the owner (yes once,
   always in this conversation, no) and waits for the answer. Exit 0 lets the agent start; exit 2 blocks it and tells
   the AI why. Any doubt (no answer, MuxAI unreachable, expired ticket) blocks: never fail open. */
if (args[0] === '--agents') {
  const non = t => { process.stderr.write(t + '\n'); process.exit(2); };
  (async () => {
    let entree = {};
    try { entree = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
    const ti = entree.tool_input || {};
    if (!SERVER || !TICKET) non('Launching agents needs the owner\'s approval in MuxAI, which cannot be asked here: do the work yourself, without agents.');
    const appel = async (m, route, corps) => {
      const r = await fetch(SERVER + route, { method: m, headers: { Authorization: 'Bearer ' + TICKET, ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined, signal: AbortSignal.timeout(30000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      return j;
    };
    try {
      let s = await appel('POST', '/api/subagents', { type: String(ti.subagent_type || '').slice(0, 60), description: String(ti.description || '').slice(0, 200) });
      const id = s.id;
      for (const limite = Date.now() + Math.max(5, Number(process.env.MUXAI_AGENTS_WAIT) || 840) * 1000; s.statut === 'attente' && Date.now() < limite;) {
        await new Promise(r => setTimeout(r, 2000));
        s = await appel('GET', '/api/push/' + id);
      }
      if (s.statut === 'validee') process.exit(0);
      non(s.statut === 'refusee' ? 'The owner refused to launch agents: do the work yourself, without agents.' : 'The owner did not answer the request to launch agents: do the work yourself, without agents.');
    } catch (e) { non('Launching agents was not approved (' + String(e.message || e).slice(0, 120) + '): do the work yourself, without agents.'); }
  })();
  return;
}
let message = '', branche = '', attendre = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--branch') branche = String(args[++i] || '');
  else if (args[i] === '--wait') attendre = String(args[++i] || '');
  else if (!message) message = args[i];
}
if (!SERVER || !TICKET) fin('muxai-push only works inside a MuxAI conversation on a linked machine');
if (!attendre && !message.trim()) fin('usage: muxai-push "commit message" [--branch name] | muxai-push --wait <id>');
if (branche && (!/^[\w][\w./-]{0,99}$/.test(branche) || branche.includes('..'))) fin('invalid branch name');
if (attendre && !/^[a-f0-9]{16}$/.test(attendre)) fin('invalid request id');

async function api(methode, route, corps) {
  let r;
  try { r = await fetch(SERVER + route, { method: methode, headers: { Authorization: 'Bearer ' + TICKET, ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined, signal: AbortSignal.timeout(180000) }); }
  catch (e) { fin('MuxAI cannot be reached: ' + (e.cause && e.cause.code || e.message)); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) fin((r.status === 401 ? 'publish ticket expired: this only works during the MuxAI run that asked' : 'refused by MuxAI: ' + (j.error || 'HTTP ' + r.status)));
  return j;
}
const pause = ms => new Promise(r => setTimeout(r, ms));
async function suivre(id, repo, nom, sensible) {
  for (const limite = Date.now() + ATTENTE; ;) {
    const s = await api('GET', '/api/push/' + id);
    if (s.statut === 'refusee') fin('refused by the owner: nothing was pushed');
    if (s.statut === 'expiree') fin('the request expired without an answer (30 min): nothing was pushed');
    if (s.resultat && s.resultat.ok) {
      // The local branch now matches GitHub: the next bundle only carries what is new.
      if (repo && nom) { try { git('update-ref', 'refs/remotes/origin/' + nom, 'refs/heads/' + nom); } catch {} }
      fin(`pushed ${s.resultat.sha}${repo ? ` to ${repo}@${nom}` : ''} (approved by the owner)`, 0);
    }
    if (s.resultat) fin('approved, but the push failed: ' + s.resultat.erreur);
    if (Date.now() > limite) fin(`request ${id} sent for the owner's approval${(sensible ?? s.sensible) ? ' (sensitive: code required)' : ''}; MuxAI pushes it once approved and tells the owner. Nothing left to do: end your turn now, do not wait or check again.`, 0);
    await pause(3000);
  }
}

(async () => {
  if (attendre) return suivre(attendre);
  const SECRET = /(^|\/)(\.env(\..+)?|[^/]*\.(pem|key|p12|pfx|kdbx)|id_(rsa|ed25519|ecdsa)(\.pub)?|credentials\.json|secrets?\.(json|ya?ml)|\.npmrc|\.netrc)$/i;
  let repo, nom, staged, paquet;
  try {
    git('rev-parse', '--show-toplevel');
    const url = git('config', '--get', 'remote.origin.url'), m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url);
    if (!m) fin('origin is not a GitHub repository');
    repo = (m[1] + '/' + m[2]).toLowerCase();
    if (branche) git('checkout', '-q', '-B', branche);
    git('add', '-A');
    staged = git('diff', '--cached', '--name-only').split('\n').filter(Boolean);
    const secret = staged.find(f => SECRET.test(f));
    if (secret) { git('reset', '-q'); fin(`refused: ${secret} looks like a secret; add it to .gitignore`); }
    if (staged.length) git('commit', '-q', '-m', message.slice(0, 500));
    nom = git('rev-parse', '--abbrev-ref', 'HEAD');
    if (nom === 'HEAD') fin('detached HEAD: pass --branch name');
    // Only what GitHub does not have yet, as far as this copy knows (the server checks it against GitHub).
    paquet = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-push-')), 'push.bundle');
    const distants = git('for-each-ref', '--format=%(refname)', 'refs/remotes/origin').split('\n').filter(Boolean);
    try { git('bundle', 'create', '-q', paquet, 'refs/heads/' + nom, ...(distants.length ? ['--not', ...distants] : [])); }
    catch (e) { if (/empty bundle/i.test(erreur(e))) fin(`nothing to push: ${repo}@${nom} has no new commit`, 0); throw e; }
  } catch (e) { fin('failed: ' + erreur(e)); }
  const bundle = fs.readFileSync(paquet).toString('base64');
  fs.rmSync(path.dirname(paquet), { recursive: true, force: true });
  const r = await api('POST', '/api/push', { repo, branch: nom, bundle });
  if (r.statut === 'rien') fin(`nothing to push: GitHub already has ${repo}@${nom}`, 0);
  return suivre(r.id, repo, nom, r.sensible);
})();
