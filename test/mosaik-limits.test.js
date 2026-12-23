// Mosaik: the limits an AI reports, and the line that tells another one took over.
const test = require('node:test');
const assert = require('node:assert');

test('a refusal is read as a limit with the time it ends', async () => {
  const { moment, limitOf, quotaOf } = await import('../mosaik/limits.js');
  const now = Date.UTC(2026, 0, 1, 10, 0, 0);
  assert.equal(moment('30', now), now + 30_000);
  assert.equal(moment('6m0s', now), now + 360_000);
  assert.equal(moment('1 hour 2 minutes', now), now + 3_720_000);
  assert.equal(moment('250ms', now), now + 1000);
  assert.equal(moment('', now), 0);
  assert.equal(moment('soon', now), 0);
  assert.equal(moment('999999999', now), now + 7 * 86_400_000);
  assert.equal(limitOf({ status: 500, message: 'boom' }, now), null);
  assert.equal(limitOf({ status: 404, message: 'Unknown model or address.' }, now), null);
  assert.equal(limitOf({ status: 429, message: 'x', after: '120' }, now).until, now + 120_000);
  assert.equal(limitOf({ status: 429, message: 'x' }, now).until, now + 60_000);
  assert.equal(limitOf({ status: 502, message: 'Usage limit reached. Try again in 5 hours 12 minutes.' }, now).until, now + 18_720_000);
  assert.equal(limitOf({ status: 502, message: 'You have hit your usage limit' }, now).until, now + 900_000);
  const clock = limitOf({ status: 502, message: 'Usage limit reached, resets at 3pm' }, now).until;
  assert.ok(clock > now && clock <= now + 86_400_000);
  const h = new Headers({ 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '2', 'x-ratelimit-reset-requests': '6m0s', 'x-ratelimit-limit-tokens': '1000', 'x-ratelimit-remaining-tokens': '900' });
  assert.deepEqual(quotaOf(h, now), { percent: 98, until: now + 360_000 });
  assert.equal(quotaOf(new Headers(), now), null);
});

test('an AI is left alone until its limit ends, and the pages are told', async () => {
  const { Limits } = await import('../mosaik/limits.js');
  let now = 1_000_000, told = 0;
  const l = new Limits({ changed: () => told++, now: () => now });
  l.note('a', 'A', { until: now + 60_000 });
  assert.equal(l.blocked('a'), now + 60_000); assert.equal(told, 1);
  l.note('b', 'B', { percent: 50, until: now + 60_000 });
  assert.equal(l.blocked('b'), 0);
  l.note('b', 'B', { percent: 99, until: now + 60_000 });
  assert.equal(l.blocked('b'), now + 60_000);
  assert.deepEqual(l.view().map(x => x.ai), ['a', 'b']);
  l.clear('a'); assert.equal(l.blocked('a'), 0);
  now += 61_000;
  assert.equal(l.blocked('b'), 0); assert.deepEqual(l.view(), []);
  l.note('', 'none', { until: now + 5000 }); assert.deepEqual(l.view(), []);
});

test('the line of a takeover keeps names harmless and is not shown to the AIs', async () => {
  const { relayMarker, RELAY_MARKER } = await import('../mosaik/ai/blocks.js');
  const { people } = await import('../mosaik/ai/prompt.js');
  const m = relayMarker('Co]]dex>x', 'Claude: Code', 1_700_000_000_000);
  assert.equal([...m.matchAll(RELAY_MARKER)].length, 1);
  assert.ok(!/\]\].+\]\]/.test(m));
  assert.equal(people(`${m}\nHello`).trim(), 'Hello');
});
