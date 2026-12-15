'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const debut = src.indexOf('const OLLAMA_CTX_MAX');
const fin = src.indexOf('/* ───────────── Tools for Ollama');
const { ajusterOllama, contexteOllama } = new Function('process', src.slice(debut, fin) + '\nreturn { ajusterOllama, contexteOllama };')({ env: {} });
const taille = ms => ms.reduce((n, m) => n + String(m.content).length, 0);
const budget = Math.floor((32768 - 2048) * 2.5);

test('a short request is left whole', () => {
  const ms = [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hello' }];
  assert.deepStrictEqual(ajusterOllama(ms), ms);
});

test('a long history fits the context, oldest messages first', () => {
  const ms = [{ role: 'system', content: 's'.repeat(20000) }];
  for (let i = 0; i < 30; i++) ms.push({ role: i % 2 ? 'assistant' : 'user', content: String(i).padEnd(4000, '.') });
  ms.push({ role: 'user', content: 'last question' });
  const out = ajusterOllama(ms);
  assert.ok(taille(out) <= budget);
  assert.strictEqual(out[0].content, ms[0].content);
  assert.strictEqual(out.at(-1).content, 'last question');
  assert.match(out[1].content, /omitted/);
  assert.ok(contexteOllama(out) <= 32768);
});

test('a single huge message is shortened in its middle', () => {
  const ms = [{ role: 'system', content: 'sys' }, { role: 'user', content: 'A'.repeat(60000) + 'B'.repeat(60000) }];
  const out = ajusterOllama(ms);
  assert.ok(taille(out) <= budget);
  assert.match(out[1].content, /^A+/);
  assert.match(out[1].content, /B+$/);
  assert.match(out[1].content, /characters cut by MuxAI/);
});
