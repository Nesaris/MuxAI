'use strict';
// The « Sources » list at the end of an answer is drawn as a chip that unfolds the links.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = index.slice(index.indexOf('const RE_SOURCES'), index.indexOf('function lisible('));
const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const doc = { addEventListener() {} };
const { sourcesDe, mdSources } = new Function('md', 'esc', 'P', 'document', code + ';return { sourcesDe, mdSources };')(x => `<md>${x}</md>`, esc, { globe: 'G' }, doc);

test('a trailing Sources list becomes a chip', () => {
  const s = sourcesDe('Answer [1] and [2].\n\n## Sources\n1. [Node docs](https://nodejs.org/api/http.html)\n2. MDN — https://developer.mozilla.org/en-US/docs/Web\n');
  assert.strictEqual(s.corps, 'Answer [1] and [2].');
  assert.deepStrictEqual(s.liens.map(l => [l.n, l.titre, l.hote]), [['1', 'Node docs', 'nodejs.org'], ['2', 'MDN', 'developer.mozilla.org']]);
  const html = mdSources('Text.\n\n**Sources :**\n- [1] First, https://example.org/a\n- [2] <https://www.example.com/b>');
  assert.match(html, /^<md>Text\.<\/md><details class="src"/);
  assert.match(html, /Sources <b>2<\/b>/);
  assert.match(html, /href="https:\/\/example\.org\/a" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /<span>First<\/span>/);
});

test('other endings are left as they are', () => {
  for (const t of ['Sources\nno link here', 'See https://example.org', 'Sources:\n- [x](javascript:alert(1))', '']) {
    assert.strictEqual(sourcesDe(t), null, t);
    assert.strictEqual(mdSources(t), `<md>${t}</md>`);
  }
});

test('titles and addresses are escaped', () => {
  const html = mdSources('Sources\n- [<img src=x onerror=alert(1)>](https://example.org/"x)');
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /href="https:\/\/example\.org\/"x/);
});
