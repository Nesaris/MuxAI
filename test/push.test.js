'use strict';
// muxai-push: the one-command publication of the AIs, against a local bare repository standing in for GitHub.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const script = path.join(__dirname, '..', 'agent', 'muxai-push.js');
let tmp, bare, work, ghFile;
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.org', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.org' } }).trim();
const lancer = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: work, encoding: 'utf8', env: {
    ...process.env, MUXAI_GH_FILE: ghFile, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.org', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.org',
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${bare}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/' } });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};
const ouvrir = (orgs, repos) => fs.writeFileSync(ghFile, JSON.stringify({ token: 'jeton-d-essai', orgs, repos }));

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-push-'));
  bare = path.join(tmp, 'bare'); work = path.join(tmp, 'work'); ghFile = path.join(tmp, 'github.json');
  fs.mkdirSync(path.join(bare, 'example-org'), { recursive: true });
  git(tmp, 'init', '-q', '--bare', path.join(bare, 'example-org', 'demo.git'));
  git(tmp, 'init', '-q', '-b', 'main', work);
  git(work, 'remote', 'add', 'origin', 'https://github.com/example-org/demo.git');
  fs.writeFileSync(path.join(work, 'a.txt'), 'un');
});

test('muxai-push : un dépôt non ouvert aux IA n’est jamais poussé', () => {
  ouvrir([], []);
  const r = lancer('first');
  assert.equal(r.code, 1); assert.match(r.err, /example-org\/demo is not opened to the AIs/);
  assert.equal(git(bare + '/example-org/demo.git', 'branch', '--list'), '');
});

test('muxai-push : un message est obligatoire, un nom de branche est vérifié', () => {
  ouvrir(['example-org'], []);
  assert.match(lancer().err, /^usage/);
  assert.match(lancer('m', '--branch', '../x').err, /invalid branch/);
});

test('muxai-push : commit et push en une commande, une seule ligne de sortie', () => {
  ouvrir(['example-org'], []);
  const r = lancer('first commit');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^pushed [0-9a-f]{7,} to example-org\/demo@main \(1 file\)$/);
  assert.equal(r.out.split('\n').length, 1);
  assert.equal(git(bare + '/example-org/demo.git', 'log', '--format=%s', 'main'), 'first commit');
});

test('muxai-push : rien de nouveau, ou une branche à part, ou un seul dépôt ouvert', () => {
  ouvrir([], ['example-org/demo']);
  assert.match(lancer('again').out, /\(nothing new to commit\)$/);
  fs.writeFileSync(path.join(work, 'b.txt'), 'deux');
  const r = lancer('on a branch', '--branch', 'feature-x');
  assert.match(r.out, /example-org\/demo@feature-x \(1 file\)$/, r.err);
  assert.match(git(bare + '/example-org/demo.git', 'branch', '--list'), /feature-x/);
});

test('muxai-push : un fichier qui ressemble à un secret n’est ni validé ni poussé', () => {
  ouvrir(['example-org'], []);
  fs.writeFileSync(path.join(work, '.env'), 'TOKEN=abc');
  const r = lancer('with secret');
  assert.equal(r.code, 1); assert.match(r.err, /refused: \.env looks like a secret/);
  assert.equal(git(work, 'diff', '--cached', '--name-only'), '', 'l’index est remis à zéro');
  assert.doesNotMatch(git(bare + '/example-org/demo.git', 'log', '--all', '--format=%s'), /with secret/);
});

test('muxai-push : GitHub non connecté, ou origine qui n’est pas GitHub', () => {
  fs.writeFileSync(ghFile, JSON.stringify({ token: '', orgs: ['example-org'], repos: [] }));
  assert.match(lancer('x').err, /not connected/);
  ouvrir(['example-org'], []);
  git(work, 'remote', 'set-url', 'origin', 'https://example.org/demo.git');
  assert.match(lancer('x').err, /not a GitHub repository/);
});
