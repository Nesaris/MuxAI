'use strict';
// The motion design skill: motion.mjs draws every frame itself (no browser) and only needs ffmpeg to encode video.
// These tests need neither ffmpeg nor a font: they draw shapes and read the pixels back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { pathToFileURL } = require('node:url');

const dossier = path.join(__dirname, '..', 'skills', 'motion-design');
const charger = () => import(pathToFileURL(path.join(dossier, 'motion.mjs')).href);
const scene = (src) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'muxai-motion-')), f = path.join(d, 'scene.mjs'); fs.writeFileSync(f, src); return f; };
const pixel = (S, x, y) => Array.from(S.d.subarray((y * S.w + x) * 4, (y * S.w + x) * 4 + 4)).map(v => Math.round(v * 255));

test('motion design: the skill is complete and its engine has no dependency', () => {
  assert.deepEqual(fs.readdirSync(dossier).sort(), ['SKILL.md', 'api.md', 'craft.md', 'example.mjs', 'motion.mjs']);
  const md = fs.readFileSync(path.join(dossier, 'SKILL.md'), 'utf8');
  assert.match(md, /^---\nname: motion-design\ndescription: .*After Effects/);
  assert.match(md, /no browser/);
  assert.match(md, /ask the user before installing anything/i);
  const code = fs.readFileSync(path.join(dossier, 'motion.mjs'), 'utf8');
  const imports = [...code.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]);
  assert.ok(imports.length && imports.every(m => m.startsWith('node:')), 'only Node.js modules: ' + imports.join(', '));
  assert.ok(!/chrom|puppeteer|playwright/i.test(code), 'no browser');
  assert.ok(!/(^|[^\w])fetch\(/m.test(code) && !imports.some(x => /^node:(https?|net|dgram|tls)$/.test(x)), 'no network');
});

test('motion design: keyframes, easings, expressions', async () => {
  const m = await charger();
  assert.equal(m.ease('linear')(0.25), 0.25);
  assert.ok(Math.abs(m.ease('easyEase')(0.5) - 0.5) < 1e-6, 'easy ease is symmetric');
  assert.ok(m.ease('expoOut')(0.2) > 0.7, 'ease out starts fast');
  assert.ok(m.ease('backOut(2)')(0.6) > 1, 'back overshoots');
  assert.ok(m.ease([0.33, 0, 0.67, 1])(0.1) < 0.1);
  assert.throws(() => m.ease('bouncy'), /Unknown ease/);
  const k = m.keys([1, 0], [2, 100, 'linear'], [3, 50]);
  assert.equal(m.valueAt(k, 0), 0, 'holds before the first key');
  assert.equal(m.valueAt(k, 1.5), 50);
  assert.equal(m.valueAt(k, 9), 50, 'holds after the last key');
  assert.deepEqual(m.valueAt(m.keys([0, [0, 10]], [1, [100, 20], 'linear']), 0.5), [50, 15]);
  assert.equal(m.valueAt(m.keys([0, '#000000'], [1, '#ffffff', 'linear']), 0.5), 'rgba(128,128,128,1)');
  assert.equal(m.valueAt(m.keys([0, 'M 0 0 L 10 0'], [1, 'M 0 0 L 20 10', 'linear']), 0.5), 'M 0 0 L 15 5', 'paths morph');
  assert.equal(m.valueAt(m.count(0, 1000, { at: 0, dur: 1, ease: 'linear', separator: ',', suffix: ' users' }), 2), '1,000 users');
  const w = m.wiggle(2, 10, 50, 3);
  assert.equal(m.valueAt(w, 1.3), m.valueAt(w, 1.3), 'wiggle is the same on every render');
  assert.ok(Math.abs(m.valueAt(w, 1.3) - 50) <= 10);
});

test('motion design: frames are drawn without a browser (shapes, gradients, masks, groups, anti-aliasing)', async () => {
  const m = await charger();
  const f = scene(`export default comp({ width: 200, height: 100, duration: 1, background: '#000000' }, [
    rect({ x: 50, y: 50, w: 60, h: 60, fill: '#ff0000' }),
    group({ x: 150, y: 50, opacity: keys([0, 0], [1, 1, 'linear']) }, [ circle({ r: 30, fill: '#00ff00' }) ]),
    rect({ x: 100, y: 10, w: 200, h: 4, fill: linearGradient([-100, 0], [100, 0], ['#000000', '#ffffff']) }),
    rect({ x: 50, y: 90, w: 100, h: 10, fill: '#0000ff', mask: { rect: [-50, -5, 50, 10] } }),
    ellipse({ x: 10, y: 50, w: 9.5, h: 9.5, fill: '#ffffff' }),
  ]);`);
  const C = await m.loadScene(f);
  const R = new m.Renderer(C);
  const S = await R.render(0.5);
  assert.deepEqual(pixel(S, 50, 50), [255, 0, 0, 255], 'red square');
  const g = pixel(S, 150, 50); assert.ok(Math.abs(g[1] - 128) <= 2 && g[0] === 0, 'group at half opacity: ' + g);
  const left = pixel(S, 20, 10)[0], right = pixel(S, 180, 10)[0];
  assert.ok(left < 50 && right > 200, 'gradient runs left to right');
  assert.deepEqual(pixel(S, 25, 90), [0, 0, 255, 255], 'inside the mask');
  assert.deepEqual(pixel(S, 75, 90), [0, 0, 0, 255], 'outside the mask');
  const edge = pixel(S, 14, 50)[0]; assert.ok(edge > 10 && edge < 245, 'edges are anti-aliased: ' + edge);
  const png = m.encodePng(R.W, R.H, R.rgba8(0.5));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 200);
});

test('motion design: anchor, scale and motion blur behave like After Effects', async () => {
  const m = await charger();
  const C = await m.loadScene(scene(`export default comp({ width: 200, height: 40, duration: 1, background: '#000', motionBlur: true }, [
    rect({ x: 50, y: 10, anchor: [-50, 0], w: 100, h: 10, fill: '#fff', scale: [0.5, 1] }),
    rect({ x: t => t * 600, y: 30, w: 10, h: 10, fill: '#fff' }),
  ]);`));
  const S = await new m.Renderer(C).render(0.1);
  const row = y => Array.from({ length: 200 }, (_, x) => pixel(S, x, y)[0]);
  const bar = row(10).map((v, x) => (v > 128 ? x : -1)).filter(x => x >= 0);
  assert.deepEqual([bar[0], bar[bar.length - 1]], [50, 99], 'scales from its anchor');
  const blur = row(30).filter(v => v > 5 && v < 250).length;
  assert.ok(blur > 6, 'a fast layer is smeared by motion blur: ' + blur);
});

test('motion design: check finds mistakes an agent cannot see', async () => {
  const m = await charger();
  const C = await m.loadScene(scene(`export default comp({ width: 200, height: 100, duration: 2 }, [
    rect({ w: 20, h: 20, opacty: 0.5, x: keys([0, 0], [5, 100]) }),
    rect({ w: 20, h: 20, x: -500 }),
  ]);`));
  const issues = m.check(C).join('\n');
  assert.match(issues, /unknown property "opacty" \(did you mean "opacity"\?\)/);
  assert.match(issues, /outside the composition/);
  const C2 = await m.loadScene(scene(`export default comp({ width: 200, height: 100, duration: 2 }, [ rect({ w: 20, h: 20, x: -500 }) ]);`));
  assert.match(m.check(C2).join('\n'), /stays outside the frame/);
});
