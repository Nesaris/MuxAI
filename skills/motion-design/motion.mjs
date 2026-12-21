#!/usr/bin/env node
/* motion.mjs: a small After Effects made for AI agents.
   A scene is a JavaScript file: a composition, layers (shapes, paths, text, images, video, groups), keyframes with
   easing, expressions, per-letter text animators, masks, track mattes, blur, shadow, glow, blend modes and motion blur.
   Every frame is drawn by this file (anti-aliased vector rasterizer, TrueType reader with kerning), so no browser is
   involved; ffmpeg only encodes the video and reads pictures, footage and sound. Zero dependency, Node.js 18 or newer.
   Run `node motion.mjs help`. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/* ------------------------------------------------------------------ maths */
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, p) => a + (b - a) * p;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const DEG = Math.PI / 180;

const ID = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const inv = m => { const d = m[0] * m[3] - m[1] * m[2]; if (Math.abs(d) < 1e-12) return null; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const scaleOf = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/* ---------------------------------------------------------------- easings */
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = s => ((ax * s + bx) * s + cx) * s, Y = s => ((ay * s + by) * s + cy) * s, dX = s => (3 * ax * s + 2 * bx) * s + cx;
  return t => {
    if (t <= 0) return 0; if (t >= 1) return 1;
    let s = t;
    for (let i = 0; i < 8; i++) { const e = X(s) - t; if (Math.abs(e) < 1e-7) return Y(s); const d = dX(s); if (Math.abs(d) < 1e-6) break; s -= e / d; }
    let lo = 0, hi = 1; s = t;
    for (let i = 0; i < 40; i++) { const x = X(s); if (Math.abs(x - t) < 1e-7) break; if (x < t) lo = s; else hi = s; s = (lo + hi) / 2; }
    return Y(s);
  };
}
const bounceOut = t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; };
const outOf = f => t => 1 - f(1 - t), inOutOf = f => t => (t < 0.5 ? f(2 * t) / 2 : 1 - f(2 - 2 * t) / 2);
const FAMILIES = {
  sine: t => 1 - Math.cos((t * Math.PI) / 2), quad: t => t * t, cubic: t => t * t * t, quart: t => t ** 4, quint: t => t ** 5,
  expo: t => (t <= 0 ? 0 : 2 ** (10 * t - 10)), circ: t => 1 - Math.sqrt(1 - t * t), bounce: t => 1 - bounceOut(1 - t),
};
const EASES = {
  linear: t => t, hold: t => (t >= 1 ? 1 : 0),
  easyEase: bezier(0.33, 0, 0.67, 1), // After Effects "Easy Ease" (influence 33 %)
  smooth: bezier(0.65, 0, 0.35, 1), // strong ease in and out, for camera moves and big transitions
  snappy: bezier(0.16, 1, 0.3, 1), // fast start, long soft landing: UI, cards, entrances
  swift: bezier(0.4, 0, 0.2, 1), // standard UI motion
  anticipate: bezier(0.36, 0, 0.66, -0.56),
};
for (const [k, f] of Object.entries(FAMILIES)) { EASES[k + 'In'] = f; EASES[k + 'Out'] = outOf(f); EASES[k + 'InOut'] = inOutOf(f); }
Object.assign(EASES, { easeIn: EASES.cubicIn, easeOut: EASES.cubicOut, easeInOut: EASES.cubicInOut });
const PARAM_EASES = {
  backIn: (s = 1.70158) => t => (s + 1) * t ** 3 - s * t * t,
  backOut: (s = 1.70158) => t => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2,
  backInOut: (s = 1.70158) => inOutOf(t => (s + 1) * t ** 3 - s * t * t),
  elasticOut: (amp = 1, period = 0.35) => t => (t <= 0 || t >= 1 ? clamp(t) : amp * 2 ** (-10 * t) * Math.sin(((t - period / 4) * 2 * Math.PI) / period) + 1),
  elasticIn: (amp = 1, period = 0.35) => outOf(PARAM_EASES.elasticOut(amp, period)),
  spring: (bounce = 0.3) => t => (t >= 1 ? 1 : t <= 0 ? 0 : 1 - Math.exp(-6 * t) * Math.cos(Math.PI * (0.5 + 3 * clamp(bounce, 0, 2)) * t)),
};
const easeCache = new Map();
function getEase(e) {
  if (e == null) return EASES.easyEase;
  if (typeof e === 'function') return e;
  if (Array.isArray(e) && e.length === 4) return bezier(...e.map(Number));
  const k = String(e).trim();
  if (easeCache.has(k)) return easeCache.get(k);
  let f = EASES[k];
  const m = /^(\w+)\s*\(([^)]*)\)$/.exec(k);
  if (!f && PARAM_EASES[k]) f = PARAM_EASES[k]();
  if (!f && m && PARAM_EASES[m[1]]) f = PARAM_EASES[m[1]](...m[2].split(',').filter(x => x.trim()).map(Number));
  if (!f && m && m[1] === 'bezier') f = bezier(...m[2].split(',').map(Number));
  if (!f) throw new Error(`Unknown ease "${k}". Use one of: ${easeNames().join(', ')}, or [x1, y1, x2, y2]`);
  easeCache.set(k, f);
  return f;
}
const easeNames = () => [...Object.keys(EASES), ...Object.keys(PARAM_EASES).map(k => k + '()')];

/* ------------------------------------------------------- noise and random */
function hash(i, seed) { let h = Math.imul(i | 0, 374761393) ^ Math.imul(seed | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; }
function noise1(x, seed = 1) {
  const i = Math.floor(x), f = x - i, g0 = hash(i, seed) * 2 - 1, g1 = hash(i + 1, seed) * 2 - 1;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  return lerp(g0 * f, g1 * (f - 1), u) * 2;
}
function fbm(x, seed, oct = 1) { let s = 0, a = 1, n = 0; for (let o = 0; o < oct; o++) { s += noise1(x * 2 ** o, seed + o * 101) * a; n += a; a *= 0.5; } return s / n; }
function random(seed = 1) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ------------------------------------------------------------------ colors */
const NAMED = { white: '#ffffff', black: '#000000', transparent: '#00000000', none: '#00000000', red: '#ff0000', green: '#00ff00', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff', gray: '#808080', grey: '#808080', orange: '#ffa500' };
const colorCache = new Map();
function hsl2rgb(h, s, l) { h = ((h % 360) + 360) % 360 / 360; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return [f(h + 1 / 3), f(h), f(h - 1 / 3)]; }
function parseColor(c) {
  if (Array.isArray(c)) return [c[0] / 255, c[1] / 255, c[2] / 255, c.length > 3 ? c[3] : 1];
  const k = String(c).trim().toLowerCase();
  if (colorCache.has(k)) return colorCache.get(k);
  let s = NAMED[k] || k, r = null;
  if (s[0] === '#') {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map(x => x + x).join('');
    if (/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) r = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1);
  } else {
    const m = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(s);
    if (m) {
      const v = m[2].split(/[\s,/]+/).filter(Boolean), pc = x => (x.endsWith('%') ? parseFloat(x) / 100 : null);
      const a = v[3] != null ? (pc(v[3]) ?? parseFloat(v[3])) : 1;
      if (m[1].startsWith('rgb')) r = [0, 1, 2].map(i => (pc(v[i]) ?? parseFloat(v[i]) / 255)).concat(a);
      else r = hsl2rgb(parseFloat(v[0]), pc(v[1]) ?? parseFloat(v[1]), pc(v[2]) ?? parseFloat(v[2])).concat(a);
    }
  }
  if (!r || r.some(x => !Number.isFinite(x))) throw new Error(`Unknown color "${c}" (use #rrggbb, #rrggbbaa, rgb(), rgba(), hsl())`);
  r = r.map(x => clamp(x));
  colorCache.set(k, r);
  return r;
}
const isColor = v => typeof v === 'string' && (/^#|^rgba?\(|^hsla?\(/i.test(v.trim()) || NAMED[v.trim().toLowerCase()] != null);
const colorString = c => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${+c[3].toFixed(4)})`;

/* ------------------------------------------------ keyframes and expressions */
const KEYS = Symbol.for('motion.keys');
function keys(...frames) {
  if (!frames.length) throw new Error('keys(): give at least one [time, value]');
  const k = frames.map(f => {
    if (!Array.isArray(f) || f.length < 2 || !Number.isFinite(+f[0])) throw new Error('keys(): each key is [time, value] or [time, value, ease]');
    return { t: +f[0], v: f[1], e: f[2], ef: f[2] == null ? null : getEase(f[2]) };
  }).sort((a, b) => a.t - b.t);
  return { [KEYS]: k };
}
const NUMS = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
function mix(a, b, p) {
  if (p <= 0) return a; if (p >= 1 && typeof b !== 'number') return b;
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * p;
  if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => (i < b.length ? mix(x, b[i], p) : x));
  if (isColor(a) && isColor(b)) { const ca = parseColor(a), cb = parseColor(b); return colorString(ca.map((x, i) => x + (cb[i] - x) * p)); }
  if (typeof a === 'string' && typeof b === 'string') { // path morph: same commands, numbers moved
    const sa = a.replace(NUMS, '#'), sb = b.replace(NUMS, '#');
    if (sa === sb) { const nb = b.match(NUMS) || []; let i = 0; return a.replace(NUMS, x => String(+x + (+nb[i++] - +x) * p)); }
    return p < 0.5 ? a : b;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') { const o = { ...a }; for (const k of Object.keys(b)) o[k] = k in a ? mix(a[k], b[k], p) : b[k]; return o; }
  return p < 0.5 ? a : b;
}
function keyValue(k, t, ctx) {
  if (t <= k[0].t) return resolve(k[0].v, t, ctx);
  const last = k[k.length - 1];
  if (t >= last.t) return resolve(last.v, t, ctx);
  let i = 1; while (k[i].t < t) i++;
  const a = k[i - 1], b = k[i], span = b.t - a.t, p = span > 0 ? (t - a.t) / span : 1;
  return mix(resolve(a.v, t, ctx), resolve(b.v, t, ctx), (b.ef || EASES.easyEase)(p));
}
function resolve(p, t, ctx) {
  if (typeof p === 'function') return resolve(p(t, ctx), t, ctx);
  if (p && typeof p === 'object') {
    if (p[KEYS]) return keyValue(p[KEYS], t, ctx);
    if (Array.isArray(p)) return p.some(x => typeof x === 'function' || (x && typeof x === 'object')) ? p.map(x => resolve(x, t, ctx)) : p;
    if (p.kind) return p; // a layer (matte)
    let o = null;
    for (const k of Object.keys(p)) { const v = p[k]; if (typeof v === 'function' || (v && typeof v === 'object')) { o = o || { ...p }; o[k] = resolve(v, t, ctx); } }
    return o || p;
  }
  return p;
}
let wiggleSeed = 1;
/** wiggle(frequency per second, amplitude, base value or keys, seed): smooth random motion, like AE's wiggle(). */
function wiggle(freq = 2, amp = 10, base = 0, seed, octaves = 1) {
  const s0 = seed ?? wiggleSeed++ * 7919;
  return (t, ctx) => {
    const b = resolve(base, t, ctx);
    if (Array.isArray(b)) return b.map((v, i) => v + amp * fbm(t * freq, s0 + i * 31, octaves));
    return num(b, 0) + amp * fbm(t * freq, s0, octaves);
  };
}
/** count(from, to, {at, dur, ease, decimals, prefix, suffix, separator}): a number that counts, for text. */
function count(from, to, o = {}) {
  const e = getEase(o.ease ?? 'expoOut'), at = num(o.at, 0), dur = num(o.dur, 1), dec = num(o.decimals, 0);
  return t => {
    const v = lerp(from, to, e(dur > 0 ? clamp((t - at) / dur) : t >= at ? 1 : 0));
    let s = v.toFixed(dec);
    if (o.separator != null) { const [i, f] = s.split('.'); s = i.replace(/\B(?=(\d{3})+(?!\d))/g, o.separator) + (f ? '.' + f : ''); }
    return (o.prefix || '') + s + (o.suffix || '');
  };
}
/** remap(t, t0, t1, v0, v1, ease): After Effects' ease()/linear() expression helpers in one. */
const remap = (t, t0, t1, v0, v1, e = 'easyEase') => mix(v0, v1, getEase(e)(t1 > t0 ? clamp((t - t0) / (t1 - t0)) : t >= t1 ? 1 : 0));
const linearGradient = (from, to, stops) => ({ type: 'linear', from, to, stops });
const radialGradient = (center, radius, stops) => ({ type: 'radial', center, radius, stops });

/* ------------------------------------------------------------------ layers */
const COMMON = ['kind', 'name', 'x', 'y', 'position', 'anchor', 'scale', 'rotate', 'rotateX', 'rotateY', 'skew', 'opacity', 'blur', 'shadow', 'glow', 'tint', 'blend', 'mask', 'matte', 'matteMode', 'start', 'end', 'motionBlur'];
const PAINT = ['fill', 'stroke', 'strokeWidth', 'lineCap', 'lineJoin', 'trim', 'trimOffset', 'fillRule'];
const PROPS = {
  rect: [...COMMON, ...PAINT, 'w', 'h', 'radius'],
  ellipse: [...COMMON, ...PAINT, 'w', 'h', 'r'],
  star: [...COMMON, ...PAINT, 'points', 'r1', 'r2'],
  polygon: [...COMMON, ...PAINT, 'sides', 'r'],
  path: [...COMMON, ...PAINT, 'd'],
  text: [...COMMON, ...PAINT, 'text', 'font', 'size', 'align', 'tracking', 'lineHeight', 'maxWidth', 'animate'],
  image: [...COMMON, 'src', 'w', 'h'],
  video: [...COMMON, 'src', 'w', 'h', 'from', 'speed', 'volume', 'loop'],
  group: [...COMMON, 'children', 'offset'],
  shape: [...COMMON, ...PAINT, 'cmds'],
};
const layer = kind => (a, b) => {
  const o = typeof a === 'string' ? { ...(b || {}), [kind === 'text' ? 'text' : kind === 'path' ? 'd' : 'src']: a } : { ...(a || {}) };
  return { ...o, kind };
};
const rect = layer('rect'), ellipse = layer('ellipse'), star = layer('star'), polygon = layer('polygon'), path_ = layer('path'), text = layer('text'), image = layer('image'), video = layer('video');
const circle = (o = {}) => ({ ...o, w: o.w ?? (o.r ?? 50) * 2, h: o.h ?? (o.r ?? 50) * 2, kind: 'ellipse' });
function group(a, b) {
  if (Array.isArray(a)) return { kind: 'group', children: a, ...(b || {}) };
  return { ...(a || {}), kind: 'group', children: b || a?.children || [] };
}
function comp(a, b) {
  const o = { ...(a || {}) };
  const layers = Array.isArray(b) ? b : o.layers || [];
  let mb = o.motionBlur;
  if (mb === true) mb = {};
  if (mb) mb = { samples: Math.max(2, Math.round(num(mb.samples, 16))), shutter: num(mb.shutter, 180) };
  return {
    isComp: true, width: Math.round(num(o.width, 1920)), height: Math.round(num(o.height, 1080)), fps: num(o.fps, 30), duration: num(o.duration, 5),
    background: o.background ?? '#000000', motionBlur: mb || null, grain: num(o.grain, 0), vignette: num(o.vignette, 0), audio: o.audio || [], layers,
  };
}

/* --------------------------------------------------------------- geometry */
function rectCmds(w, h, r) {
  const x0 = -w / 2, y0 = -h / 2, x1 = w / 2, y1 = h / 2;
  r = Math.max(0, Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
  if (!r) return [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']];
  const k = r * 0.5523;
  return [['M', x0 + r, y0], ['L', x1 - r, y0], ['C', x1 - r + k, y0, x1, y0 + r - k, x1, y0 + r], ['L', x1, y1 - r], ['C', x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1],
    ['L', x0 + r, y1], ['C', x0 + r - k, y1, x0, y1 - r + k, x0, y1 - r], ['L', x0, y0 + r], ['C', x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0], ['Z']];
}
function ellipseCmds(rx, ry) {
  const kx = rx * 0.5523, ky = ry * 0.5523;
  return [['M', 0, -ry], ['C', kx, -ry, rx, -ky, rx, 0], ['C', rx, ky, kx, ry, 0, ry], ['C', -kx, ry, -rx, ky, -rx, 0], ['C', -rx, -ky, -kx, -ry, 0, -ry], ['Z']];
}
function polyCmds(n, rOf) {
  const c = [];
  for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n, r = rOf(i); c.push([i ? 'L' : 'M', Math.cos(a) * r, Math.sin(a) * r]); }
  c.push(['Z']);
  return c;
}
const pathCache = new Map();
function parsePath(d) {
  d = String(d || '');
  if (pathCache.has(d)) return pathCache.get(d);
  const tok = d.match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  const out = []; let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null;
  const n = () => { const v = parseFloat(tok[i++]); if (!Number.isFinite(v)) throw new Error(`Bad path data near "${tok.slice(Math.max(0, i - 3), i + 2).join(' ')}"`); return v; };
  while (i < tok.length) {
    if (/^[a-z]$/i.test(tok[i])) cmd = tok[i++];
    else if (!cmd) throw new Error('Path data must start with M');
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { out.push(['Z']); x = sx; y = sy; lc = lq = null; continue; }
    if (C === 'M') { x = ox + n(); y = oy + n(); sx = x; sy = y; out.push(['M', x, y]); cmd = rel ? 'l' : 'L'; lc = lq = null; continue; }
    if (C === 'L') { x = ox + n(); y = oy + n(); out.push(['L', x, y]); lc = lq = null; continue; }
    if (C === 'H') { x = ox + n(); out.push(['L', x, y]); lc = lq = null; continue; }
    if (C === 'V') { y = oy + n(); out.push(['L', x, y]); lc = lq = null; continue; }
    if (C === 'C') { const a = [ox + n(), oy + n(), ox + n(), oy + n(), ox + n(), oy + n()]; out.push(['C', ...a]); lc = [a[2], a[3]]; x = a[4]; y = a[5]; lq = null; continue; }
    if (C === 'S') { const c1 = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y]; const a = [ox + n(), oy + n(), ox + n(), oy + n()]; out.push(['C', c1[0], c1[1], ...a]); lc = [a[0], a[1]]; x = a[2]; y = a[3]; lq = null; continue; }
    if (C === 'Q') { const a = [ox + n(), oy + n(), ox + n(), oy + n()]; out.push(['Q', ...a]); lq = [a[0], a[1]]; x = a[2]; y = a[3]; lc = null; continue; }
    if (C === 'T') { const c1 = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y]; const a = [ox + n(), oy + n()]; out.push(['Q', c1[0], c1[1], ...a]); lq = c1; x = a[0]; y = a[1]; lc = null; continue; }
    if (C === 'A') {
      const rx = n(), ry = n(), rot = n(), large = n(), sweep = n(), ex = ox + n(), ey = oy + n();
      out.push(...arcCmds(x, y, rx, ry, rot, large, sweep, ex, ey)); x = ex; y = ey; lc = lq = null; continue;
    }
    throw new Error(`Unsupported path command "${cmd}"`);
  }
  pathCache.set(d, out);
  return out;
}
function arcCmds(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [['L', x2, y2]];
  const c = Math.cos(phi * DEG), s = Math.sin(phi * DEG), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = c * dx + s * dy, yp = -s * dx + c * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = fa !== fs ? 1 : -1;
  const co = sign * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp) / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  let t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry), dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
  const segs = Math.ceil(Math.abs(dt) / (Math.PI / 2)), d = dt / segs, k = (4 / 3) * Math.tan(d / 4), out = [];
  const pt = (a, r = 1) => { const ex = Math.cos(a) * rx * r, ey = Math.sin(a) * ry * r; return [cx + c * ex - s * ey, cy + s * ex + c * ey]; };
  for (let i = 0; i < segs; i++) {
    const a1 = t1 + i * d, a2 = a1 + d;
    const p1 = [Math.cos(a1) - k * Math.sin(a1), Math.sin(a1) + k * Math.cos(a1)], p2 = [Math.cos(a2) + k * Math.sin(a2), Math.sin(a2) - k * Math.cos(a2)];
    const tr = ([u, v]) => [cx + c * u * rx - s * v * ry, cy + s * u * rx + c * v * ry];
    out.push(['C', ...tr(p1), ...tr(p2), ...pt(a2)]);
  }
  return out;
}
function cmdsBox(cmds) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of cmds) for (let i = 1; i < c.length; i += 2) { x0 = Math.min(x0, c[i]); x1 = Math.max(x1, c[i]); y0 = Math.min(y0, c[i + 1]); y1 = Math.max(y1, c[i + 1]); }
  return x0 === Infinity ? [0, 0, 0, 0] : [x0, y0, x1, y1];
}
/** Curves flattened in device space (so they stay smooth at any zoom): [{pts: [x, y, ...], closed}]. */
function flatten(cmds, M) {
  const subs = []; let cur = null, cx = 0, cy = 0, sx = 0, sy = 0;
  const start = () => { if (!cur || cur.closed) { cur = { pts: [cx, cy], closed: false }; subs.push(cur); } };
  for (const c of cmds) {
    if (c[0] === 'M') { [cx, cy] = apply(M, c[1], c[2]); sx = cx; sy = cy; cur = { pts: [cx, cy], closed: false }; subs.push(cur); }
    else if (c[0] === 'L') { start(); [cx, cy] = apply(M, c[1], c[2]); cur.pts.push(cx, cy); }
    else if (c[0] === 'Q' || c[0] === 'C') {
      start();
      const P = [[cx, cy]]; for (let i = 1; i < c.length; i += 2) P.push(apply(M, c[i], c[i + 1]));
      let dd;
      if (P.length === 3) dd = Math.hypot(P[0][0] - 2 * P[1][0] + P[2][0], P[0][1] - 2 * P[1][1] + P[2][1]);
      else dd = Math.max(Math.hypot(P[0][0] - 2 * P[1][0] + P[2][0], P[0][1] - 2 * P[1][1] + P[2][1]), Math.hypot(P[1][0] - 2 * P[2][0] + P[3][0], P[1][1] - 2 * P[2][1] + P[3][1]));
      const n = Math.min(200, Math.max(1, Math.ceil(Math.sqrt(dd * 3))));
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        if (P.length === 3) cur.pts.push(u * u * P[0][0] + 2 * u * t * P[1][0] + t * t * P[2][0], u * u * P[0][1] + 2 * u * t * P[1][1] + t * t * P[2][1]);
        else cur.pts.push(u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0], u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]);
      }
      [cx, cy] = P[P.length - 1];
    } else if (c[0] === 'Z') { if (cur) cur.closed = true; cx = sx; cy = sy; }
  }
  for (const s of subs) { const p = s.pts, n = p.length; if (s.closed && n > 4 && Math.abs(p[0] - p[n - 2]) < 1e-6 && Math.abs(p[1] - p[n - 1]) < 1e-6) p.length = n - 2; }
  return subs.filter(s => s.pts.length >= 4);
}
/** Trim paths: keep the part between start and end (0 to 1 of the total length), shifted by offset. */
function trimSubs(subs, s, e, off = 0) {
  s = clamp(s); e = clamp(e);
  if (e < s) [s, e] = [e, s];
  if (e - s >= 0.9999) return subs;
  const segs = []; let total = 0;
  for (const sp of subs) {
    const p = sp.pts, n = p.length / 2, m = sp.closed ? n : n - 1;
    for (let i = 0; i < m; i++) { const j = (i + 1) % n, L = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]); segs.push({ sp, x0: p[2 * i], y0: p[2 * i + 1], x1: p[2 * j], y1: p[2 * j + 1], a: total, L, first: i === 0 }); total += L; }
  }
  if (!total || e - s <= 1e-6) return [];
  let a = ((s + off) % 1 + 1) % 1, ranges = [[a, a + (e - s)]];
  if (ranges[0][1] > 1) ranges = [[a, 1], [0, ranges[0][1] - 1]];
  const out = [];
  for (const [r0, r1] of ranges) {
    const A = r0 * total, B = r1 * total; let cur = null, last = null;
    for (const g of segs) {
      if (g.a + g.L < A || g.a > B || !g.L) continue;
      const t0 = clamp((A - g.a) / g.L), t1 = clamp((B - g.a) / g.L);
      const p0 = [lerp(g.x0, g.x1, t0), lerp(g.y0, g.y1, t0)], p1 = [lerp(g.x0, g.x1, t1), lerp(g.y0, g.y1, t1)];
      if (!cur || last !== g.sp || g.first) { cur = { pts: [...p0], closed: false }; out.push(cur); }
      cur.pts.push(...p1); last = g.sp;
    }
  }
  return out.filter(x => x.pts.length >= 4);
}

/* ---------------------------------------------------------------- raster */
class Surface { constructor(x, y, w, h) { this.x = x; this.y = y; this.w = w; this.h = h; this.d = new Float32Array(w * h * 4); } }
class Bounds {
  constructor() { this.isBounds = true; this.x0 = Infinity; this.y0 = Infinity; this.x1 = -Infinity; this.y1 = -Infinity; }
  add(x, y) { if (x < this.x0) this.x0 = x; if (x > this.x1) this.x1 = x; if (y < this.y0) this.y0 = y; if (y > this.y1) this.y1 = y; }
  box(x0, y0, x1, y1) { this.add(x0, y0); this.add(x1, y1); if (this.boxes) this.boxes.push(x0, y0, x1, y1); }
  get empty() { return this.x0 > this.x1; }
}
function drawLine(a, stride, H, x0, y0, x1, y1) {
  if (y0 === y1) return;
  let dir = 1;
  if (y0 > y1) { dir = -1; let t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t; }
  if (y1 <= 0 || y0 >= H) return;
  const dxdy = (x1 - x0) / (y1 - y0);
  let x = x0;
  if (y0 < 0) x -= y0 * dxdy;
  const ys = Math.max(0, Math.floor(y0)), ye = Math.min(H, Math.ceil(y1));
  for (let y = ys; y < ye; y++) {
    const ls = y * stride, dy = Math.min(y + 1, y1) - Math.max(y, y0), xn = x + dxdy * dy, d = dy * dir;
    const xa = x < xn ? x : xn, xb = x < xn ? xn : x, x0i = Math.floor(xa), x1i = Math.ceil(xb);
    if (x1i <= x0i + 1) {
      const xmf = 0.5 * (x + xn) - x0i;
      a[ls + x0i] += d - d * xmf; a[ls + x0i + 1] += d * xmf;
    } else {
      const s = 1 / (xb - xa), x0f = xa - x0i, a0 = 0.5 * s * (1 - x0f) * (1 - x0f), x1f = xb - x1i + 1, am = 0.5 * s * x1f * x1f;
      a[ls + x0i] += d * a0;
      if (x1i === x0i + 2) a[ls + x0i + 1] += d * (1 - a0 - am);
      else {
        const a1 = s * (1.5 - x0f);
        a[ls + x0i + 1] += d * (a1 - a0);
        for (let xi = x0i + 2; xi < x1i - 1; xi++) a[ls + xi] += d * s;
        const a2 = a1 + (x1i - x0i - 3) * s;
        a[ls + x1i - 1] += d * (1 - a2 - am);
      }
      a[ls + x1i] += d * am;
    }
    x = xn;
  }
}
function clipLine(a, stride, W, H, x0, y0, x1, y1) {
  if ((x0 < 0 && x1 > 0) || (x0 > 0 && x1 < 0)) { const ym = y0 + ((0 - x0) * (y1 - y0)) / (x1 - x0); clipLine(a, stride, W, H, x0, y0, 0, ym); clipLine(a, stride, W, H, 0, ym, x1, y1); return; }
  if ((x0 < W && x1 > W) || (x0 > W && x1 < W)) { const ym = y0 + ((W - x0) * (y1 - y0)) / (x1 - x0); clipLine(a, stride, W, H, x0, y0, W, ym); clipLine(a, stride, W, H, W, ym, x1, y1); return; }
  drawLine(a, stride, H, x0 < 0 ? 0 : x0 > W ? W : x0, y0, x1 < 0 ? 0 : x1 > W ? W : x1, y1);
}
/** Exact area coverage (anti-aliasing) of closed polygons over a pixel rectangle. */
function coverage(polys, rx, ry, W, H, rule) {
  const stride = W + 2, a = new Float32Array(stride * H + 2);
  for (const p of polys) {
    const n = p.length; if (n < 6) continue;
    for (let i = 0; i < n; i += 2) { const j = i + 2 < n ? i + 2 : 0; clipLine(a, stride, W, H, p[i] - rx, p[i + 1] - ry, p[j] - rx, p[j + 1] - ry); }
  }
  const cov = new Float32Array(W * H), eo = rule === 'evenodd';
  for (let y = 0; y < H; y++) {
    let s = 0; const ls = y * stride, o = y * W;
    for (let x = 0; x < W; x++) { s += a[ls + x]; let c = s < 0 ? -s : s; if (eo) { c %= 2; if (c > 1) c = 2 - c; } else if (c > 1) c = 1; cov[o + x] = c; }
  }
  return cov;
}
function polysBox(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (let i = 0; i < p.length; i += 2) { const x = p[i], y = p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
function makePaint(f, M, alpha) {
  if (f && typeof f === 'object' && !Array.isArray(f) && (f.type === 'linear' || f.type === 'radial')) {
    let stops = (f.stops || ['#fff', '#000']).map((s, i, all) => (Array.isArray(s) && typeof s[0] === 'number' ? [s[0], parseColor(s[1])] : [all.length > 1 ? i / (all.length - 1) : 0, parseColor(s)]));
    stops = stops.sort((a, b) => a[0] - b[0]);
    const lut = new Float32Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const t = i / 255; let j = 0; while (j < stops.length - 1 && stops[j + 1][0] < t) j++;
      const A = stops[j], B = stops[Math.min(j + 1, stops.length - 1)], p = B[0] > A[0] ? clamp((t - A[0]) / (B[0] - A[0])) : t >= B[0] ? 1 : 0;
      const c = A[1].map((x, k) => x + (B[1][k] - x) * p), al = c[3] * alpha;
      lut.set([c[0] * al, c[1] * al, c[2] * al, al], i * 4);
    }
    return { grad: f.type, lut, Mi: inv(M) || ID, a: f.from || [0, 0], b: f.to || [100, 0], c: f.center || [0, 0], r: num(f.radius, 100) };
  }
  const c = parseColor(f), al = c[3] * alpha;
  return { solid: [c[0] * al, c[1] * al, c[2] * al, al] };
}
function blendCoverage(T, cov, rx, ry, W, H, P) {
  const d = T.d, tw = T.w, ox = rx - T.x, oy = ry - T.y;
  if (P.solid) {
    const [r, g, b, al] = P.solid; if (al <= 0) return;
    for (let y = 0; y < H; y++) for (let x = 0, o = y * W, i = ((oy + y) * tw + ox) * 4; x < W; x++, i += 4) {
      const c = cov[o + x]; if (c < 0.001) continue;
      const sa = al * c, k = 1 - sa; d[i] = r * c + d[i] * k; d[i + 1] = g * c + d[i + 1] * k; d[i + 2] = b * c + d[i + 2] * k; d[i + 3] = sa + d[i + 3] * k;
    }
    return;
  }
  const { lut, Mi } = P, lin = P.grad === 'linear', ddx = P.b[0] - P.a[0], ddy = P.b[1] - P.a[1], L2 = ddx * ddx + ddy * ddy || 1, ir = 1 / (P.r || 1);
  for (let y = 0; y < H; y++) {
    const py = ry + y + 0.5, px0 = rx + 0.5;
    let lx = Mi[0] * px0 + Mi[2] * py + Mi[4], ly = Mi[1] * px0 + Mi[3] * py + Mi[5];
    const sx = Mi[0], sy = Mi[1];
    for (let x = 0, o = y * W, i = ((oy + y) * tw + ox) * 4; x < W; x++, i += 4, lx += sx, ly += sy) {
      const c = cov[o + x]; if (c < 0.001) continue;
      let t;
      if (lin) t = ((lx - P.a[0]) * ddx + (ly - P.a[1]) * ddy) / L2; else { const qx = lx - P.c[0], qy = ly - P.c[1]; t = Math.sqrt(qx * qx + qy * qy) * ir; }
      const j = (t <= 0 ? 0 : t >= 1 ? 255 : (t * 255 + 0.5) | 0) * 4, sa = lut[j + 3] * c, k = 1 - sa;
      d[i] = lut[j] * c + d[i] * k; d[i + 1] = lut[j + 1] * c + d[i + 1] * k; d[i + 2] = lut[j + 2] * c + d[i + 2] * k; d[i + 3] = sa + d[i + 3] * k;
    }
  }
}
function fillPolys(T, polys, paint, rule) {
  polys = polys.filter(p => p.length >= 6);
  if (!polys.length) return;
  const [x0, y0, x1, y1] = polysBox(polys);
  if (T.isBounds) { T.box(x0, y0, x1, y1); return; }
  const rx = Math.max(T.x, Math.floor(x0)), ry = Math.max(T.y, Math.floor(y0)), rw = Math.min(T.x + T.w, Math.ceil(x1) + 1) - rx, rh = Math.min(T.y + T.h, Math.ceil(y1) + 1) - ry;
  if (rw <= 0 || rh <= 0) return;
  blendCoverage(T, coverage(polys, rx, ry, rw, rh, rule), rx, ry, rw, rh, paint);
}
function orient(p) { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } if (s < 0) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; } return p; }
function circlePoly(cx, cy, r) { const n = Math.min(96, Math.max(8, Math.ceil((2 * Math.PI * r) / 2))), p = []; for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } return p; }
/** A stroke as a union of positive pieces (segments, joins, caps); coverage clamps the overlaps. */
function strokePolys(subs, width, cap = 'round', join = 'round') {
  const hw = width / 2, out = [];
  if (hw <= 0.01) return out;
  for (const sp of subs) {
    const raw = sp.pts, pts = [];
    for (let i = 0; i < raw.length; i += 2) if (!pts.length || Math.hypot(raw[i] - pts[pts.length - 2], raw[i + 1] - pts[pts.length - 1]) > 1e-4) pts.push(raw[i], raw[i + 1]);
    const n = pts.length / 2, closed = sp.closed && n > 2;
    if (n === 1) { if (cap === 'round') out.push(circlePoly(pts[0], pts[1], hw)); continue; }
    const segN = closed ? n : n - 1, nrm = [];
    for (let i = 0; i < segN; i++) {
      const j = (i + 1) % n; let x0 = pts[2 * i], y0 = pts[2 * i + 1], x1 = pts[2 * j], y1 = pts[2 * j + 1];
      const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy * hw, ny = ux * hw;
      nrm.push([nx, ny]);
      if (!closed && cap === 'square') { if (i === 0) { x0 -= ux * hw; y0 -= uy * hw; } if (i === segN - 1) { x1 += ux * hw; y1 += uy * hw; } }
      out.push(orient([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny]));
    }
    const joinAt = (v, a, b) => {
      const x = pts[2 * v], y = pts[2 * v + 1], na = nrm[a], nb = nrm[b];
      const cos = (na[0] * nb[0] + na[1] * nb[1]) / (hw * hw);
      if (cos > 0.9999) return;
      if (join === 'round' && cos < 0.97) { out.push(circlePoly(x, y, hw)); return; }
      for (const sg of [1, -1]) {
        const p1 = [x + sg * na[0], y + sg * na[1]], p2 = [x + sg * nb[0], y + sg * nb[1]];
        if (join === 'miter') {
          const mx = na[0] + nb[0], my = na[1] + nb[1], ml = Math.hypot(mx, my);
          const len = ml > 1e-6 ? hw / Math.cos(Math.acos(clamp(cos, -1, 1)) / 2) : 0;
          if (ml > 1e-6 && len < hw * 4) { out.push(orient([x, y, ...p1, x + (sg * mx * len) / ml, y + (sg * my * len) / ml, ...p2])); continue; }
        }
        out.push(orient([x, y, ...p1, ...p2]));
      }
    };
    for (let v = 1; v < (closed ? n + 1 : n - 1); v++) joinAt(v % n, (v - 1) % segN, v % segN);
    if (!closed && cap === 'round') { out.push(circlePoly(pts[0], pts[1], hw)); out.push(circlePoly(pts[2 * n - 2], pts[2 * n - 1], hw)); }
  }
  return out;
}
function boxSizes(sigma, n = 3) {
  const wI = Math.sqrt((12 * sigma * sigma) / n + 1); let wl = Math.floor(wI); if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wl + 2));
}
/** Gaussian blur (three box passes) of an interleaved buffer with ch channels; outside is transparent. */
function blurBuf(d, w, h, ch, sigma) {
  if (sigma < 0.3) return;
  const tmp = new Float32Array(Math.max(w, h) * ch);
  for (const size of boxSizes(sigma)) {
    const r = (size - 1) >> 1, k = 1 / size;
    if (r < 1) continue;
    for (let y = 0; y < h; y++) { // horizontal
      const base = y * w * ch;
      for (let c = 0; c < ch; c++) {
        let s = 0;
        for (let x = 0; x <= r && x < w; x++) s += d[base + x * ch + c];
        for (let x = 0; x < w; x++) {
          tmp[x * ch + c] = s * k;
          const add = x + r + 1, rem = x - r;
          if (add < w) s += d[base + add * ch + c];
          if (rem >= 0) s -= d[base + rem * ch + c];
        }
      }
      d.set(tmp.subarray(0, w * ch), base);
    }
    for (let x = 0; x < w; x++) { // vertical
      for (let c = 0; c < ch; c++) {
        let s = 0;
        for (let y = 0; y <= r && y < h; y++) s += d[(y * w + x) * ch + c];
        for (let y = 0; y < h; y++) {
          tmp[y * ch + c] = s * k;
          const add = y + r + 1, rem = y - r;
          if (add < h) s += d[(add * w + x) * ch + c];
          if (rem >= 0) s -= d[(rem * w + x) * ch + c];
        }
      }
      for (let y = 0; y < h; y++) for (let c = 0; c < ch; c++) d[(y * w + x) * ch + c] = tmp[y * ch + c];
    }
  }
  for (let i = 0; i < d.length; i++) if (d[i] < 0) d[i] = 0;
}
const BLEND = {
  multiply: (b, s) => b * s, screen: (b, s) => b + s - b * s, overlay: (b, s) => (b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)),
  softLight: (b, s) => (s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b)),
  darken: Math.min, lighten: Math.max, difference: (b, s) => Math.abs(b - s), hardLight: (b, s) => (s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)),
};
function composite(S, D, mode = 'normal', op = 1) {
  const x0 = Math.max(S.x, D.x), y0 = Math.max(S.y, D.y), x1 = Math.min(S.x + S.w, D.x + D.w), y1 = Math.min(S.y + S.h, D.y + D.h);
  if (x1 <= x0 || y1 <= y0 || op <= 0) return;
  const s = S.d, d = D.d, B = BLEND[mode];
  if (!B && mode !== 'normal' && mode !== 'add') throw new Error(`Unknown blend mode "${mode}" (normal, add, ${Object.keys(BLEND).join(', ')})`);
  for (let y = y0; y < y1; y++) {
    let si = ((y - S.y) * S.w + (x0 - S.x)) * 4, di = ((y - D.y) * D.w + (x0 - D.x)) * 4;
    for (let x = x0; x < x1; x++, si += 4, di += 4) {
      const sa = s[si + 3] * op; if (sa <= 0) continue;
      const sr = s[si] * op, sg = s[si + 1] * op, sb = s[si + 2] * op;
      if (mode === 'normal') { const k = 1 - sa; d[di] = sr + d[di] * k; d[di + 1] = sg + d[di + 1] * k; d[di + 2] = sb + d[di + 2] * k; d[di + 3] = sa + d[di + 3] * k; continue; }
      if (mode === 'add') { d[di] += sr; d[di + 1] += sg; d[di + 2] += sb; d[di + 3] = Math.min(1, d[di + 3] + sa); continue; }
      const da = d[di + 3];
      for (let c = 0; c < 3; c++) {
        const cs = (c === 0 ? sr : c === 1 ? sg : sb), cb = d[di + c];
        d[di + c] = cs * (1 - da) + cb * (1 - sa) + (da > 0 ? sa * da * B(cb / da, cs / sa) : 0);
      }
      d[di + 3] = sa + da - sa * da;
    }
  }
}

/* ------------------------------------------------------------------ fonts */
class Font {
  constructor(buf, file) {
    this.b = buf; this.file = file; this.gcache = new Map(); this.cpcache = new Map(); this.kcache = new Map();
    let base = 0;
    if (buf.toString('latin1', 0, 4) === 'ttcf') base = buf.readUInt32BE(12);
    const n = buf.readUInt16BE(base + 4); this.t = {};
    for (let i = 0; i < n; i++) { const o = base + 12 + i * 16; this.t[buf.toString('latin1', o, o + 4)] = { off: buf.readUInt32BE(o + 8), len: buf.readUInt32BE(o + 12) }; }
    if (!this.t.glyf || !this.t.loca) throw new Error(`${path.basename(file)}: this font has PostScript (CFF) outlines; use a TrueType (.ttf) font`);
    const head = this.t.head.off; this.upm = buf.readUInt16BE(head + 18); this.locFmt = buf.readInt16BE(head + 50);
    const hh = this.t.hhea.off; this.asc = buf.readInt16BE(hh + 4); this.desc = buf.readInt16BE(hh + 6); this.nhm = buf.readUInt16BE(hh + 34);
    this.ng = buf.readUInt16BE(this.t.maxp.off + 4);
    this.cap = this.asc * 0.7;
    const os2 = this.t['OS/2'];
    if (os2 && os2.len >= 90 && buf.readUInt16BE(os2.off) >= 2) { const c = buf.readInt16BE(os2.off + 88); if (c > 0) this.cap = c; }
    this.initCmap(); this.initKern();
  }
  u16(o) { return this.b.readUInt16BE(o); }
  initCmap() {
    const cm = this.t.cmap.off, nt = this.u16(cm + 2); let best = null, score = -1;
    for (let i = 0; i < nt; i++) {
      const pid = this.u16(cm + 4 + i * 8), eid = this.u16(cm + 6 + i * 8), sub = cm + this.b.readUInt32BE(cm + 8 + i * 8), fmt = this.u16(sub);
      const sc = fmt === 12 && (pid === 0 || (pid === 3 && eid === 10)) ? 4 : fmt === 4 && (pid === 0 || (pid === 3 && eid === 1)) ? 3 : 0;
      if (sc > score) { score = sc; best = { sub, fmt }; }
    }
    if (!best || score <= 0) throw new Error(`${path.basename(this.file)}: no Unicode character map`);
    this.cmap = best;
  }
  glyph(cp) {
    if (this.cpcache.has(cp)) return this.cpcache.get(cp);
    const { sub, fmt } = this.cmap, b = this.b; let g = 0;
    if (fmt === 4) {
      const seg = this.u16(sub + 6) / 2, ends = sub + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
      for (let i = 0; i < seg; i++) {
        if (cp > this.u16(ends + i * 2)) continue;
        const st = this.u16(starts + i * 2); if (cp < st) break;
        const ro = this.u16(ranges + i * 2), dl = b.readInt16BE(deltas + i * 2);
        if (!ro) g = (cp + dl) & 0xffff; else { g = this.u16(ranges + i * 2 + ro + 2 * (cp - st)); if (g) g = (g + dl) & 0xffff; }
        break;
      }
    } else {
      const ng = b.readUInt32BE(sub + 12);
      let lo = 0, hi = ng - 1;
      while (lo <= hi) { const m = (lo + hi) >> 1, o = sub + 16 + m * 12, s = b.readUInt32BE(o), e = b.readUInt32BE(o + 4); if (cp < s) hi = m - 1; else if (cp > e) lo = m + 1; else { g = b.readUInt32BE(o + 8) + cp - s; break; } }
    }
    this.cpcache.set(cp, g);
    return g;
  }
  advance(g) { const h = this.t.hmtx.off; return this.u16(h + 4 * Math.min(g, this.nhm - 1)); }
  initKern() {
    this.pairs = []; const b = this.b;
    const gp = this.t.GPOS;
    if (gp) try {
      const B = gp.off, fl = B + this.u16(B + 6), ll = B + this.u16(B + 8), idx = new Set();
      for (let i = 0, fc = this.u16(fl); i < fc; i++) {
        if (b.toString('latin1', fl + 2 + i * 6, fl + 6 + i * 6) !== 'kern') continue;
        const fo = fl + this.u16(fl + 6 + i * 6);
        for (let j = 0, lc = this.u16(fo + 2); j < lc; j++) idx.add(this.u16(fo + 4 + 2 * j));
      }
      for (const li of [...idx].sort((x, y) => x - y)) {
        const lo = ll + this.u16(ll + 2 + 2 * li), type = this.u16(lo);
        for (let s = 0, sc = this.u16(lo + 4); s < sc; s++) {
          let so = lo + this.u16(lo + 6 + 2 * s);
          if (type === 9) { if (this.u16(so + 2) !== 2) continue; so += b.readUInt32BE(so + 4); } else if (type !== 2) continue;
          const f = this.pairPos(so); if (f) this.pairs.push(f);
        }
      }
    } catch { this.pairs = []; }
    const k = this.t.kern;
    if (!this.pairs.length && k) try {
      if (this.u16(k.off) === 0) {
        let o = k.off + 4; const map = new Map();
        for (let i = 0, nt = this.u16(k.off + 2); i < nt; i++) {
          const len = this.u16(o + 2), cov = this.u16(o + 4);
          if (cov >> 8 === 0 && cov & 1) for (let j = 0, np = this.u16(o + 6); j < np; j++) { const p = o + 14 + j * 6; map.set(this.u16(p) * 65536 + this.u16(p + 2), b.readInt16BE(p + 4)); }
          o += len;
        }
        if (map.size) this.pairs.push((a, c) => map.get(a * 65536 + c));
      }
    } catch { /* no kerning */ }
  }
  coverageFn(o) {
    const fmt = this.u16(o), n = this.u16(o + 2);
    if (fmt === 1) return g => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = this.u16(o + 4 + m * 2); if (v === g) return m; if (v < g) lo = m + 1; else hi = m - 1; } return -1; };
    return g => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, r = o + 4 + m * 6, s = this.u16(r), e = this.u16(r + 2); if (g < s) hi = m - 1; else if (g > e) lo = m + 1; else return this.u16(r + 4) + g - s; } return -1; };
  }
  classFn(o) {
    const fmt = this.u16(o);
    if (fmt === 1) { const st = this.u16(o + 2), n = this.u16(o + 4); return g => (g >= st && g < st + n ? this.u16(o + 6 + 2 * (g - st)) : 0); }
    const n = this.u16(o + 2);
    return g => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, r = o + 4 + m * 6, s = this.u16(r), e = this.u16(r + 2); if (g < s) hi = m - 1; else if (g > e) lo = m + 1; else return this.u16(r + 4); } return 0; };
  }
  pairPos(o) {
    const pc = x => { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; };
    const fmt = this.u16(o), cov = this.coverageFn(o + this.u16(o + 2)), vf1 = this.u16(o + 4), vf2 = this.u16(o + 6);
    const s1 = 2 * pc(vf1), s2 = 2 * pc(vf2), xa = vf1 & 4 ? 2 * pc(vf1 & 3) : -1, b = this.b;
    if (fmt === 1) {
      const n = this.u16(o + 8), rec = 2 + s1 + s2;
      return (a, g2) => {
        const ci = cov(a); if (ci < 0 || ci >= n) return undefined;
        const ps = o + this.u16(o + 10 + 2 * ci); let lo = 0, hi = this.u16(ps) - 1;
        while (lo <= hi) { const m = (lo + hi) >> 1, r = ps + 2 + m * rec, v = this.u16(r); if (v === g2) return xa < 0 ? 0 : b.readInt16BE(r + 2 + xa); if (v < g2) lo = m + 1; else hi = m - 1; }
        return undefined;
      };
    }
    if (fmt === 2) {
      const cd1 = this.classFn(o + this.u16(o + 8)), cd2 = this.classFn(o + this.u16(o + 10)), c1n = this.u16(o + 12), c2n = this.u16(o + 14), rs = s1 + s2;
      return (a, g2) => { if (cov(a) < 0) return undefined; const c1 = cd1(a), c2 = cd2(g2); if (c1 >= c1n || c2 >= c2n) return undefined; return xa < 0 ? 0 : b.readInt16BE(o + 16 + (c1 * c2n + c2) * rs + xa); };
    }
    return null;
  }
  kern(a, c) {
    if (!this.pairs.length) return 0;
    const key = a * 65536 + c;
    if (this.kcache.has(key)) return this.kcache.get(key);
    let v = 0; for (const f of this.pairs) { const r = f(a, c); if (r !== undefined) { v = r; break; } }
    this.kcache.set(key, v);
    return v;
  }
  /** Outline of a glyph in font units, y up: [['M',x,y],['L',..],['Q',..],['Z']]. */
  outline(g, depth = 0) {
    if (this.gcache.has(g)) return this.gcache.get(g);
    const b = this.b, lo = this.t.loca.off, gl = this.t.glyf.off;
    const off = this.locFmt ? b.readUInt32BE(lo + g * 4) : this.u16(lo + g * 2) * 2, end = this.locFmt ? b.readUInt32BE(lo + g * 4 + 4) : this.u16(lo + g * 2 + 2) * 2;
    const cmds = [];
    if (g < this.ng && end > off && depth < 8) {
      const st = gl + off, nc = b.readInt16BE(st); let p = st + 10;
      if (nc >= 0) {
        const ends = []; for (let i = 0; i < nc; i++, p += 2) ends.push(this.u16(p));
        const np = nc ? ends[nc - 1] + 1 : 0; p += 2 + this.u16(p);
        const fl = new Uint8Array(np);
        for (let i = 0; i < np;) { const f = b[p++]; fl[i++] = f; if (f & 8) { let r = b[p++]; while (r-- > 0 && i < np) fl[i++] = f; } }
        const xs = new Float64Array(np), ys = new Float64Array(np);
        for (let i = 0, v = 0; i < np; i++) { const f = fl[i]; if (f & 2) { const d = b[p++]; v += f & 16 ? d : -d; } else if (!(f & 16)) { v += b.readInt16BE(p); p += 2; } xs[i] = v; }
        for (let i = 0, v = 0; i < np; i++) { const f = fl[i]; if (f & 4) { const d = b[p++]; v += f & 32 ? d : -d; } else if (!(f & 32)) { v += b.readInt16BE(p); p += 2; } ys[i] = v; }
        let s = 0;
        for (const e of ends) {
          let pts = []; for (let i = s; i <= e; i++) pts.push([xs[i], ys[i], fl[i] & 1]);
          s = e + 1; if (!pts.length) continue;
          let k = pts.findIndex(q => q[2]);
          if (k < 0) { const a = pts[0], z = pts[pts.length - 1]; pts.unshift([(a[0] + z[0]) / 2, (a[1] + z[1]) / 2, 1]); k = 0; }
          pts = pts.slice(k).concat(pts.slice(0, k));
          cmds.push(['M', pts[0][0], pts[0][1]]); let ctrl = null;
          for (let i = 1; i <= pts.length; i++) {
            const q = pts[i % pts.length];
            if (q[2]) { if (ctrl) { cmds.push(['Q', ctrl[0], ctrl[1], q[0], q[1]]); ctrl = null; } else cmds.push(['L', q[0], q[1]]); }
            else { if (ctrl) cmds.push(['Q', ctrl[0], ctrl[1], (ctrl[0] + q[0]) / 2, (ctrl[1] + q[1]) / 2]); ctrl = q; }
          }
          cmds.push(['Z']);
        }
      } else {
        let more = true;
        while (more) {
          const f = this.u16(p), gi = this.u16(p + 2); p += 4;
          let dx, dy;
          if (f & 1) { dx = b.readInt16BE(p); dy = b.readInt16BE(p + 2); p += 4; } else { dx = b.readInt8(p); dy = b.readInt8(p + 1); p += 2; }
          if (!(f & 2)) { dx = 0; dy = 0; }
          let a = 1, bb = 0, c = 0, d = 1;
          if (f & 8) { a = d = b.readInt16BE(p) / 16384; p += 2; }
          else if (f & 0x40) { a = b.readInt16BE(p) / 16384; d = b.readInt16BE(p + 2) / 16384; p += 4; }
          else if (f & 0x80) { a = b.readInt16BE(p) / 16384; bb = b.readInt16BE(p + 2) / 16384; c = b.readInt16BE(p + 4) / 16384; d = b.readInt16BE(p + 6) / 16384; p += 8; }
          for (const cm of this.outline(gi, depth + 1)) {
            const o = [cm[0]]; for (let i = 1; i < cm.length; i += 2) o.push(a * cm[i] + c * cm[i + 1] + dx, bb * cm[i] + d * cm[i + 1] + dy);
            cmds.push(o);
          }
          more = !!(f & 0x20);
        }
      }
    }
    this.gcache.set(g, cmds);
    return cmds;
  }
}
const FONT_DIRS = () => [
  ...(SCENE_DIR ? [SCENE_DIR, path.join(SCENE_DIR, 'fonts')] : []), path.join(os.homedir(), '.fonts'), path.join(os.homedir(), '.local/share/fonts'),
  '/usr/share/fonts', '/usr/local/share/fonts', '/Library/Fonts', '/System/Library/Fonts', path.join(os.homedir(), 'Library/Fonts'),
  'C:\\Windows\\Fonts', path.join(process.env.LOCALAPPDATA || '', 'Microsoft\\Windows\\Fonts'),
];
let fontList = null, SCENE_DIR = null;
function listFonts() {
  if (fontList) return fontList;
  const out = [], seen = new Set();
  const walk = (d, depth) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 5 && !e.name.startsWith('.') && e.name !== 'node_modules') walk(p, depth + 1);
      else if (/\.(ttf|ttc|otf)$/i.test(e.name) && !seen.has(p)) { seen.add(p); out.push(p); }
    }
  };
  for (const d of FONT_DIRS()) walk(d, SCENE_DIR && d === SCENE_DIR ? 4 : 0);
  return (fontList = out);
}
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const WEIGHTS = ['thin', 'extralight', 'light', 'regular', 'book', 'medium', 'semibold', 'bold', 'extrabold', 'black', 'heavy', 'italic', 'oblique', 'condensed'];
const DEFAULT_FONTS = ['Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Noto Sans', 'Helvetica', 'Arial', 'Liberation Sans', 'DejaVu Sans', 'Verdana', 'Segoe UI'];
const fontCache = new Map();
function findFont(q) {
  if (q && /\.(ttf|ttc|otf)$/i.test(q)) { const p = path.resolve(SCENE_DIR || '.', q); if (fs.existsSync(p)) return p; throw new Error(`Font file not found: ${q}`); }
  const files = listFonts().filter(f => !/\.otf$/i.test(f));
  const pick = name => {
    const toks = String(name).toLowerCase().split(/[\s\-_]+/).map(norm).filter(Boolean);
    const hasW = toks.some(t => WEIGHTS.includes(t));
    let best = null, bs = Infinity;
    for (const f of files) {
      const b = norm(path.basename(f).replace(/\.\w+$/, ''));
      if (!toks.every(t => b.includes(t))) continue;
      let s = b.length;
      if (!hasW && /italic|oblique/.test(b)) s += 100;
      if (!hasW && !/regular/.test(b) && WEIGHTS.some(w => w !== 'regular' && b.includes(w))) s += 50;
      if (/variable|\[/.test(path.basename(f).toLowerCase())) s += 20;
      if (s < bs) { bs = s; best = f; }
    }
    return best;
  };
  if (q) { const f = pick(q); if (f) return f; throw new Error(`Font "${q}" not found. Run "node motion.mjs fonts" to list the fonts of this machine, or put a .ttf next to the scene and use font: "file.ttf"`); }
  for (const d of DEFAULT_FONTS) { const f = pick(d); if (f) return f; }
  if (files.length) return files[0];
  throw new Error('No TrueType (.ttf) font on this machine: put one next to the scene (for example a free Google Font) and use font: "file.ttf"');
}
function loadFont(q) {
  const key = q || '';
  if (fontCache.has(key)) return fontCache.get(key);
  const file = findFont(q), f = new Font(fs.readFileSync(file), file);
  fontCache.set(key, f);
  return f;
}
const layoutCache = new Map();
function layoutText(font, str, size, tracking, lh, maxW, align) {
  const key = [font.file, str, size, tracking, lh, maxW, align].join('\u0001');
  if (layoutCache.has(key)) return layoutCache.get(key);
  const k = size / font.upm, tr = (tracking * size) / 1000;
  const width = s => { let w = 0, prev = null; for (const ch of s) { const g = font.glyph(ch.codePointAt(0)); if (prev != null) w += font.kern(prev, g) * k + tr; w += font.advance(g) * k; prev = g; } return w; };
  const lines = [];
  for (const para of String(str ?? '').split('\n')) {
    if (!maxW) { lines.push(para); continue; }
    let cur = '';
    for (const w of para.split(/(\s+)/)) { const test = cur + w; if (cur.trim() && width(test.trimEnd()) > maxW) { lines.push(cur.trimEnd()); cur = w.trimStart(); } else cur = test; }
    lines.push(cur.trimEnd());
  }
  const LH = size * lh, top = (-lines.length * LH) / 2, cap = font.cap * k, out = { glyphs: [], lines: [], size, k, cap, asc: font.asc * k, desc: -font.desc * k };
  const widths = lines.map(width), blockW = Math.max(0, ...widths);
  let word = 0, ci = 0, inWord = false;
  lines.forEach((line, li) => {
    const w = widths[li], x0 = align === 'left' ? 0 : align === 'right' ? -w : -w / 2, base = top + li * LH + LH / 2 + cap / 2;
    out.lines.push({ x: x0, w, baseline: base, top: top + li * LH, h: LH });
    let pen = 0, prev = null;
    for (const ch of line) {
      const g = font.glyph(ch.codePointAt(0)), adv = font.advance(g) * k, space = /\s/.test(ch);
      if (prev != null) pen += font.kern(prev, g) * k;
      if (space) inWord = false; else if (!inWord) { inWord = true; if (out.glyphs.some(x => !x.space)) word++; }
      out.glyphs.push({ ch, g, space, line: li, word, char: space ? -1 : ci++, cx: x0 + pen + adv / 2, cy: base - cap / 2, adv, missing: g === 0 && !space });
      pen += adv + tr; prev = g;
    }
    inWord = false;
  });
  out.width = blockW; out.height = lines.length * LH; out.chars = ci; out.words = out.glyphs.some(x => !x.space) ? word + 1 : 0; out.nlines = lines.length;
  if (layoutCache.size > 2000) layoutCache.clear();
  layoutCache.set(key, out);
  return out;
}
const glyphCmdCache = new Map();
function glyphCmds(font, gl, size) {
  const key = font.file + '|' + gl.g + '|' + size;
  let c = glyphCmdCache.get(key);
  if (!c) {
    const k = size / font.upm, dx = -gl.adv / 2, dy = (font.cap * k) / 2;
    c = font.outline(gl.g).map(cm => { const o = [cm[0]]; for (let i = 1; i < cm.length; i += 2) o.push(cm[i] * k + dx, -cm[i + 1] * k + dy); return o; });
    if (glyphCmdCache.size > 20000) glyphCmdCache.clear();
    glyphCmdCache.set(key, c);
  }
  return c;
}
/** Text animators (AE range selectors made simple): every letter, word or line enters/leaves with an offset in time. */
function textAnimState(anims, gl, lay, t) {
  const st = { dx: 0, dy: 0, rot: 0, sc: 1, op: 1, blur: 0 };
  for (const a of anims) {
    const by = a.by || 'char', n = by === 'word' ? lay.words : by === 'line' ? lay.nlines : lay.chars, idx = by === 'word' ? gl.word : by === 'line' ? gl.line : gl.char;
    const order = a.order || 'start'; let rank = idx;
    if (order === 'end') rank = n - 1 - idx;
    else if (order === 'center') rank = Math.abs(idx - (n - 1) / 2);
    else if (order === 'edges') rank = (n - 1) / 2 - Math.abs(idx - (n - 1) / 2);
    else if (order === 'random') { if (!a._perm || a._perm.length !== n) { const r = random(a.seed || 7), p = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } a._perm = p; } rank = a._perm[idx] ?? idx; }
    const s0 = num(a.at, 0) + rank * num(a.stagger, 0.03), dur = num(a.dur, 0.6), e = getEase(a.ease ?? 'expoOut')(dur > 0 ? clamp((t - s0) / dur) : t >= s0 ? 1 : 0);
    if (a.from) { const f = 1 - e, F = a.from; st.dx += num(F.x, 0) * f; st.dy += num(F.y, 0) * f; st.rot += num(F.rotate, 0) * f; st.blur += num(F.blur, 0) * f; st.op *= lerp(num(F.opacity, 1), 1, e); st.sc *= lerp(num(F.scale, 1), 1, e); }
    if (a.to) { const T = a.to; st.dx += num(T.x, 0) * e; st.dy += num(T.y, 0) * e; st.rot += num(T.rotate, 0) * e; st.blur += num(T.blur, 0) * e; st.op *= lerp(1, num(T.opacity, 1), e); st.sc *= lerp(1, num(T.scale, 1), e); }
  }
  return st;
}

/* ------------------------------------------------------- images and video */
let FFMPEG = process.env.MOTION_FFMPEG || 'ffmpeg', FFPROBE = process.env.MOTION_FFPROBE || 'ffprobe';
function needFfmpeg(why) {
  const r = spawnSync(FFMPEG, ['-version'], { stdio: 'ignore' });
  if (r.error || r.status !== 0) throw new Error(`ffmpeg was not found; it is needed ${why}. Install it (see the media-workshop skill) or set MOTION_FFMPEG.`);
}
function probe(src) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', src], { encoding: 'utf8' });
  if (r.error) throw new Error(`ffprobe was not found (it comes with ffmpeg): needed to read ${path.basename(src)}`);
  if (r.status !== 0) throw new Error(`Cannot read ${src}: ${String(r.stderr).trim().split('\n').pop()}`);
  const j = JSON.parse(r.stdout), v = (j.streams || []).find(s => s.codec_type === 'video');
  return { w: v?.width || 0, h: v?.height || 0, audio: (j.streams || []).some(s => s.codec_type === 'audio'), duration: parseFloat(j.format?.duration) || 0 };
}
function toImage(buf, w, h) {
  const d = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) { const a = buf[i + 3] / 255; d[i] = (buf[i] / 255) * a; d[i + 1] = (buf[i + 1] / 255) * a; d[i + 2] = (buf[i + 2] / 255) * a; d[i + 3] = a; }
  return { w, h, d, mips: null };
}
const imageCache = new Map();
function loadImage(src) {
  const p = path.resolve(SCENE_DIR || '.', src);
  if (imageCache.has(p)) return imageCache.get(p);
  if (!fs.existsSync(p)) throw new Error(`Image not found: ${src}`);
  needFfmpeg('to read pictures');
  const { w, h } = probe(p);
  const r = spawnSync(FFMPEG, ['-v', 'error', '-i', p, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: w * h * 4 + 1024 });
  if (r.status !== 0 || !r.stdout || r.stdout.length < w * h * 4) throw new Error(`Cannot decode ${src}`);
  const img = toImage(r.stdout, w, h);
  imageCache.set(p, img);
  return img;
}
function mipLevel(img, lvl) {
  img.mips = img.mips || [img];
  while (img.mips.length <= lvl) {
    const s = img.mips[img.mips.length - 1]; if (s.w < 2 || s.h < 2) break;
    const w = s.w >> 1, h = s.h >> 1, d = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
      const i = (y * 2 * s.w + x * 2) * 4 + c; d[(y * w + x) * 4 + c] = (s.d[i] + s.d[i + 4] + s.d[i + s.w * 4] + s.d[i + s.w * 4 + 4]) / 4;
    }
    img.mips.push({ w, h, d });
  }
  return img.mips[Math.min(lvl, img.mips.length - 1)];
}
function drawImage(T, img, M, alpha, w, h) {
  const cs = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => apply(M, x, y));
  if (T.isBounds) { T.box(Math.min(...cs.map(c => c[0])), Math.min(...cs.map(c => c[1])), Math.max(...cs.map(c => c[0])), Math.max(...cs.map(c => c[1]))); return; }
  const Mi = inv(M); if (!Mi || alpha <= 0) return;
  const xs = cs.map(c => c[0]), ys = cs.map(c => c[1]);
  const rx = Math.max(T.x, Math.floor(Math.min(...xs))), ry = Math.max(T.y, Math.floor(Math.min(...ys))), rx2 = Math.min(T.x + T.w, Math.ceil(Math.max(...xs))), ry2 = Math.min(T.y + T.h, Math.ceil(Math.max(...ys)));
  if (rx2 <= rx || ry2 <= ry) return;
  const foot = img.w / Math.max(1e-6, w * scaleOf(M)), L = foot > 1.5 ? Math.floor(Math.log2(foot)) : 0, im = L ? mipLevel(img, L) : img;
  const su = im.w / w, sv = im.h / h, s = im.d, d = T.d, iw = im.w, ih = im.h;
  for (let y = ry; y < ry2; y++) for (let x = rx; x < rx2; x++) {
    const px = x + 0.5, py = y + 0.5, lx = Mi[0] * px + Mi[2] * py + Mi[4], ly = Mi[1] * px + Mi[3] * py + Mi[5];
    const u = (lx + w / 2) * su - 0.5, v = (ly + h / 2) * sv - 0.5;
    if (u < -1 || v < -1 || u > iw || v > ih) continue;
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    let r = 0, g = 0, b = 0, a = 0;
    for (let k = 0; k < 4; k++) {
      const xx = x0 + (k & 1), yy = y0 + (k >> 1); if (xx < 0 || yy < 0 || xx >= iw || yy >= ih) continue;
      const wgt = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy), i = (yy * iw + xx) * 4;
      r += s[i] * wgt; g += s[i + 1] * wgt; b += s[i + 2] * wgt; a += s[i + 3] * wgt;
    }
    if (a <= 0.0005) continue;
    const j = ((y - T.y) * T.w + (x - T.x)) * 4, sa = a * alpha, kk = 1 - sa;
    d[j] = r * alpha + d[j] * kk; d[j + 1] = g * alpha + d[j + 1] * kk; d[j + 2] = b * alpha + d[j + 2] * kk; d[j + 3] = sa + d[j + 3] * kk;
  }
}
class VideoReader {
  constructor(file, w, h, fps) { this.file = file; this.w = w; this.h = h; this.fps = fps; this.proc = null; this.next = 0; this.last = null; this.lastIdx = -1; }
  open(idx) {
    this.close();
    const proc = (this.proc = spawn(FFMPEG, ['-v', 'error', '-ss', String(idx / this.fps), '-i', this.file, '-vf', `fps=${this.fps},scale=${this.w}:${this.h}:flags=lanczos`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'ignore'] }));
    this.next = idx; this.chunks = []; this.have = 0; this.ended = false; this.wait = null;
    proc.stdout.on('data', c => { if (this.proc !== proc) return; this.chunks.push(c); this.have += c.length; if (this.have > this.w * this.h * 8) proc.stdout.pause(); this.wake(); });
    proc.stdout.on('end', () => { if (this.proc !== proc) return; this.ended = true; this.wake(); });
    proc.on('error', () => { if (this.proc !== proc) return; this.ended = true; this.wake(); });
  }
  wake() { if (this.wait) { const w = this.wait; this.wait = null; w(); } }
  async read() {
    const n = this.w * this.h * 4;
    while (this.have < n && !this.ended) { this.proc.stdout.resume(); await new Promise(r => (this.wait = r)); }
    if (this.have < n) return null;
    const all = Buffer.concat(this.chunks), out = all.subarray(0, n);
    this.chunks = [all.subarray(n)]; this.have -= n;
    if (this.have < n * 2) this.proc.stdout.resume();
    return out;
  }
  async frame(idx) {
    if (idx === this.lastIdx && this.last) return this.last;
    if (!this.proc || idx < this.next || idx > this.next + 60) this.open(idx);
    while (this.next <= idx) { const b = await this.read(); if (!b) break; this.next++; if (this.next > idx) { this.last = toImage(b, this.w, this.h); this.lastIdx = idx; } }
    return this.last;
  }
  close() { if (this.proc) { try { this.proc.kill('SIGKILL'); } catch { /* gone */ } this.proc = null; } }
}

/* ------------------------------------------------------------- rendering */
const SHADOW_DEF = { x: 0, y: 12, blur: 24, color: '#000000', opacity: 0.35 };
function layerName(L, i) { return L.name || `${L.kind}${i != null ? ' #' + (i + 1) : ''}${L.kind === 'text' && typeof L.text === 'string' ? ` "${L.text.slice(0, 24)}"` : ''}`; }
function layerMatrix(L, P, M, top, R) {
  const pos = P.position != null ? P.position : [num(P.x, top ? R.cw / 2 : 0), num(P.y, top ? R.ch / 2 : 0)];
  let sx = 1, sy = 1;
  if (Array.isArray(P.scale)) { sx = num(P.scale[0], 1); sy = num(P.scale[1], 1); } else if (P.scale != null) sx = sy = num(P.scale, 1);
  if (P.rotateY) sx *= Math.cos(P.rotateY * DEG);
  if (P.rotateX) sy *= Math.cos(P.rotateX * DEG);
  let ax = 0, ay = 0;
  if (P.anchor === 'center' && L.kind === 'path') { const b = cmdsBox(parsePath(P.d)); ax = (b[0] + b[2]) / 2; ay = (b[1] + b[3]) / 2; }
  else if (Array.isArray(P.anchor)) { ax = num(P.anchor[0], 0); ay = num(P.anchor[1], 0); }
  const r = num(P.rotate, 0) * DEG, c = Math.cos(r), s = Math.sin(r), k = Math.tan(num(P.skew, 0) * DEG);
  let m = mul(M, [c, s, -s, c, num(pos[0], 0), num(pos[1], 0)]);
  if (k) m = mul(m, [1, 0, k, 1, 0, 0]);
  return mul(m, [sx, 0, 0, sy, -ax * sx, -ay * sy]);
}
function shapeCmds(L, P) {
  switch (L.kind) {
    case 'rect': return rectCmds(num(P.w, 100), num(P.h, 100), num(P.radius, 0));
    case 'ellipse': { const r = num(P.r, null); return ellipseCmds(num(P.w, r != null ? r * 2 : 100) / 2, num(P.h, r != null ? r * 2 : 100) / 2); }
    case 'star': { const n = Math.max(2, Math.round(num(P.points, 5))), r1 = num(P.r1, 60), r2 = num(P.r2, r1 * 0.45); return polyCmds(n * 2, i => (i % 2 ? r2 : r1)); }
    case 'polygon': return polyCmds(Math.max(3, Math.round(num(P.sides, 6))), () => num(P.r, 60));
    case 'path': return parsePath(P.d);
    case 'shape': return P.cmds;
  }
  return [];
}
function drawShape(L, P, T, M, alpha) {
  let subs = flatten(shapeCmds(L, P), M);
  const tr = P.trim;
  if (tr != null) { const [a, b] = Array.isArray(tr) ? tr : [0, tr]; subs = trimSubs(subs, num(a, 0), num(b, 1), num(P.trimOffset, 0)); }
  if (!subs.length) return;
  const fill = P.fill !== undefined ? P.fill : P.stroke ? null : '#ffffff';
  if (fill && fill !== 'none') fillPolys(T, subs.map(s => s.pts), makePaint(fill, M, alpha), P.fillRule);
  const sw = num(P.strokeWidth, P.stroke ? 4 : 0) * scaleOf(M);
  if (P.stroke && P.stroke !== 'none' && sw > 0) fillPolys(T, strokePolys(subs, sw, P.lineCap || 'round', P.lineJoin || 'round'), makePaint(P.stroke, M, alpha), 'nonzero');
}
function drawText(L, P, t, tc, T, M, alpha, R) {
  const font = loadFont(P.font), size = num(P.size, 96);
  const lay = layoutText(font, P.text ?? '', size, num(P.tracking, 0), num(P.lineHeight, 1.15), num(P.maxWidth, 0), P.align || 'center');
  const anims = P.animate ? (Array.isArray(P.animate) ? P.animate : [P.animate]) : [];
  const reveal = anims.some(a => a.reveal), nodes = reveal ? lay.lines.map(() => []) : null;
  for (const gl of lay.glyphs) {
    if (gl.space) continue;
    const st = textAnimState(anims, gl, lay, t);
    if (st.op <= 0.001 || st.sc === 0) continue;
    const node = { kind: 'shape', cmds: glyphCmds(font, gl, size), x: gl.cx + st.dx, y: gl.cy + st.dy, rotate: st.rot, scale: st.sc, opacity: st.op, blur: st.blur, fill: P.fill ?? (P.stroke ? undefined : '#ffffff'), stroke: P.stroke, strokeWidth: P.strokeWidth, lineJoin: 'round', motionBlur: L.motionBlur };
    if (reveal) nodes[gl.line].push(node); else renderLayer(node, t, tc, T, M, alpha, false, R);
  }
  if (reveal) lay.lines.forEach((ln, i) => {
    if (!nodes[i].length) return;
    const pad = size * 0.6;
    renderLayer({ kind: 'group', x: 0, y: 0, children: nodes[i], mask: { rect: [ln.x - pad, ln.baseline - lay.asc - size * 0.1, ln.w + pad * 2, lay.asc + lay.desc + size * 0.2] } }, t, tc, T, M, alpha, false, R);
  });
}
function drawContent(L, P, t, tc, T, M, alpha, R) {
  switch (L.kind) {
    case 'group': { const off = num(P.offset, 0); for (const c of L.children || []) renderLayer(c, t - off, tc - off, T, M, alpha, false, R); return; }
    case 'text': return drawText(L, P, t, tc, T, M, alpha, R);
    case 'image': { const img = loadImage(P.src); return drawImage(T, img, M, alpha, num(P.w, num(P.h, 0) ? (img.w * P.h) / img.h : img.w), num(P.h, num(P.w, 0) ? (img.h * P.w) / img.w : img.h)); }
    case 'video': { const v = L._meta; if (T.isBounds) return drawImage(T, null, M, alpha, v.dw, v.dh); const img = R.videoFrame(L, t); if (!img) return; return drawImage(T, img, M, alpha, v.dw, v.dh); }
    default: return drawShape(L, P, T, M, alpha);
  }
}
function maskSurface(S, mask, M) {
  let cmds;
  if (mask.d) cmds = parsePath(mask.d);
  else if (mask.circle) { const [cx, cy, r] = mask.circle; cmds = ellipseCmds(r, r).map(c => (c.length > 1 ? c.map((v, i) => (i === 0 ? v : i % 2 ? v + cx : v + cy)) : c)); }
  else if (mask.rect) { const [x, y, w, h] = mask.rect; cmds = rectCmds(w, h, num(mask.radius, 0)).map(c => (c.length > 1 ? c.map((v, i) => (i === 0 ? v : i % 2 ? v + x + w / 2 : v + y + h / 2)) : c)); }
  else return;
  const subs = flatten(cmds, M);
  const cov = subs.length ? coverage(subs.map(s => s.pts), S.x, S.y, S.w, S.h) : new Float32Array(S.w * S.h);
  const f = num(mask.feather, 0) * scaleOf(M);
  if (f > 0.3) blurBuf(cov, S.w, S.h, 1, f / 2);
  const d = S.d, invert = !!mask.invert, op = num(mask.opacity, 1);
  for (let i = 0; i < cov.length; i++) { let c = cov[i] * op; if (invert) c = 1 - c; if (c >= 1) continue; const j = i * 4; d[j] *= c; d[j + 1] *= c; d[j + 2] *= c; d[j + 3] *= c; }
}
function renderLayer(L, t, tc, T, M, alpha, top, R) {
  if (!L || typeof L !== 'object') return;
  if (L.motionBlur === false) t = tc;
  if (L.start != null && t < L.start) return;
  if (L.end != null && t >= L.end) return;
  const ctx = { t, time: t, lt: t - num(L.start, 0), layer: L };
  const P = {};
  for (const k of Object.keys(L)) if (k !== 'children' && k !== 'matte' && k !== 'kind' && k !== 'animate' && k[0] !== '_') P[k] = resolve(L[k], k === 'text' ? tc : t, ctx);
  P.animate = L.animate;
  const op = num(P.opacity, 1) * alpha;
  if (op <= 0.001) return;
  const Ml = layerMatrix(L, P, M, top, R);
  const blur = num(P.blur, 0), sh = P.shadow ? { ...SHADOW_DEF, ...(P.shadow === true ? {} : P.shadow) } : null, gw = P.glow ? { blur: 20, color: null, strength: 1, ...(P.glow === true ? {} : P.glow) } : null;
  const blend = P.blend || 'normal';
  const iso = blur > 0.05 || sh || gw || P.tint || P.mask || L.matte || blend !== 'normal' || (op < 0.999 && (L.kind === 'group' || (L.kind !== 'text' && P.stroke && P.fill)));
  if (!iso) { drawContent(L, P, t, tc, T, Ml, op, R); return; }
  const k = scaleOf(Ml), pad = Math.ceil(blur * k * 1.6 + (gw ? num(gw.blur, 20) * k * 1.6 : 0)) + 2;
  if (T.isBounds) {
    const b = new Bounds(); drawContent(L, P, t, tc, b, Ml, 1, R); if (b.empty) return;
    T.add(b.x0 - pad, b.y0 - pad); T.add(b.x1 + pad, b.y1 + pad);
    if (sh) { const ks = scaleOf(M), p2 = num(sh.blur, 24) * ks * 1.6; T.add(b.x0 + num(sh.x, 0) * ks - p2, b.y0 + num(sh.y, 0) * ks - p2); T.add(b.x1 + num(sh.x, 0) * ks + p2, b.y1 + num(sh.y, 0) * ks + p2); }
    return;
  }
  const b = new Bounds(); drawContent(L, P, t, tc, b, Ml, 1, R);
  if (b.empty) return;
  const sx = scaleOf(M), shPad = sh ? Math.ceil(num(sh.blur, 24) * sx * 1.6 + Math.abs(num(sh.x, 0) * sx) + Math.abs(num(sh.y, 0) * sx)) : 0;
  const PADX = pad + shPad;
  const x0 = Math.max(T.x - PADX, Math.floor(b.x0) - pad), y0 = Math.max(T.y - PADX, Math.floor(b.y0) - pad);
  const x1 = Math.min(T.x + T.w + PADX, Math.ceil(b.x1) + pad + 1), y1 = Math.min(T.y + T.h + PADX, Math.ceil(b.y1) + pad + 1);
  if (x1 <= x0 || y1 <= y0) return;
  const S = new Surface(x0, y0, x1 - x0, y1 - y0);
  drawContent(L, P, t, tc, S, Ml, 1, R);
  if (P.mask) maskSurface(S, P.mask, Ml);
  if (L.matte) {
    const Sm = new Surface(S.x, S.y, S.w, S.h);
    renderLayer(L.matte, t, tc, Sm, M, 1, top, R);
    const mode = P.matteMode || 'alpha', luma = mode.startsWith('luma'), invm = mode.endsWith('Invert'), d = S.d, m = Sm.d;
    for (let i = 0; i < d.length; i += 4) { let f = luma ? 0.2126 * m[i] + 0.7152 * m[i + 1] + 0.0722 * m[i + 2] : m[i + 3]; if (invm) f = 1 - f; if (f >= 1) continue; d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; d[i + 3] *= f; }
  }
  if (P.tint) { const tc2 = Array.isArray(P.tint) || typeof P.tint === 'string' ? { color: P.tint, amount: 1 } : P.tint, c = parseColor(tc2.color || '#ffffff'), am = num(tc2.amount, 1), d = S.d; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; d[i] = lerp(d[i], c[0] * a, am); d[i + 1] = lerp(d[i + 1], c[1] * a, am); d[i + 2] = lerp(d[i + 2], c[2] * a, am); } }
  if (blur > 0.05) blurBuf(S.d, S.w, S.h, 4, (blur * k) / 2);
  if (sh) {
    const ox = num(sh.x, 0) * sx, oy = num(sh.y, 0) * sx, sb = num(sh.blur, 24) * sx, c = parseColor(sh.color || '#000'), so = num(sh.opacity, 0.35) * c[3];
    const Sh = new Surface(S.x + Math.round(ox), S.y + Math.round(oy), S.w, S.h), d = Sh.d, s = S.d;
    for (let i = 0; i < s.length; i += 4) { const a = s[i + 3] * so; d[i] = c[0] * a; d[i + 1] = c[1] * a; d[i + 2] = c[2] * a; d[i + 3] = a; }
    blurBuf(d, Sh.w, Sh.h, 4, sb / 2);
    composite(Sh, T, 'normal', op);
  }
  composite(S, T, blend, op);
  if (gw) {
    const G = new Surface(S.x, S.y, S.w, S.h); G.d.set(S.d);
    if (gw.color) { const c = parseColor(gw.color), d = G.d; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; d[i] = c[0] * a; d[i + 1] = c[1] * a; d[i + 2] = c[2] * a; } }
    blurBuf(G.d, G.w, G.h, 4, (num(gw.blur, 20) * k) / 2);
    composite(G, T, 'add', op * num(gw.strength, 1));
  }
}
/** Bounds of a layer at time t in comp pixels (used by `check`). */
function layerBounds(L, t, R) { const b = new Bounds(); renderLayer(L, t, t, b, ID, 1, true, R); return b.empty ? null : [b.x0, b.y0, b.x1, b.y1]; }

/* ---------------------------------------------------------- frame engine */
class Renderer {
  constructor(C, o = {}) {
    this.C = C; this.scale = num(o.scale, 1); this.alpha = !!o.alpha; this.mb = o.motionBlur !== false && C.motionBlur;
    this.W = Math.max(2, Math.round(C.width * this.scale)); this.H = Math.max(2, Math.round(C.height * this.scale));
    if (o.even) { this.W += this.W % 2; this.H += this.H % 2; }
    this.cw = C.width; this.ch = C.height; this.frame = new Surface(0, 0, this.W, this.H);
    this.videos = []; this.frames = new Map();
    const bg = this.alpha ? [0, 0, 0, 0] : parseColor(C.background || '#000'); this.bg = [bg[0] * bg[3], bg[1] * bg[3], bg[2] * bg[3], bg[3]];
    walkLayers(C.layers, L => { if (L.kind === 'video') this.prepareVideo(L); });
  }
  prepareVideo(L) {
    if (L._meta) return;
    needFfmpeg('to read video layers');
    const file = path.resolve(SCENE_DIR || '.', L.src || ''); if (!fs.existsSync(file)) throw new Error(`Video not found: ${L.src}`);
    const info = probe(file), dw = num(L.w, num(L.h, 0) ? (info.w * L.h) / info.h : info.w), dh = num(L.h, num(L.w, 0) ? (info.h * L.w) / info.w : info.h);
    const s = Math.min(1, Math.max(0.05, this.scale * 1.5)), rw = Math.max(2, Math.round((dw * s) / 2) * 2), rh = Math.max(2, Math.round((dh * s) / 2) * 2);
    L._meta = { file, info, dw, dh, reader: new VideoReader(file, rw, rh, this.C.fps) };
    this.videos.push(L);
  }
  srcIndex(L, t) {
    const m = L._meta, lt = t - num(L.start, 0); let st = lt * num(L.speed, 1) + num(L.from, 0);
    if (L.loop && m.info.duration > 0) st = ((st % m.info.duration) + m.info.duration) % m.info.duration;
    return Math.max(0, Math.floor(st * this.C.fps + 1e-6));
  }
  async prefetch(times) {
    if (!this.videos.length) return;
    this.frames.clear();
    for (const t of times) {
      const want = [];
      const walk = (list, tt) => { for (const L of list || []) { if (!L) continue; const t2 = L.motionBlur === false ? t : tt; if (L.kind === 'video') want.push([L, t2]); if (L.kind === 'group') walk(L.children, t2 - num(L.offset, 0)); if (L.matte) walk([L.matte], t2); } };
      walk(this.C.layers, t);
      for (const [L, tt] of want) { const i = this.srcIndex(L, tt), key = L._meta.file + '#' + i; if (!this.frames.has(key)) this.frames.set(key, await L._meta.reader.frame(i)); }
    }
  }
  videoFrame(L, t) { return this.frames.get(L._meta.file + '#' + this.srcIndex(L, t)) || L._meta.reader.last; }
  sampleTimes(t) {
    if (!this.mb) return [t];
    const n = this.mb.samples, win = this.mb.shutter / 360 / this.C.fps;
    return Array.from({ length: n }, (_, i) => t - win / 2 + (win * i) / (n - 1));
  }
  clear() { const d = this.frame.d, [r, g, b, a] = this.bg; if (!a) { d.fill(0); return; } for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; } }
  async render(t) {
    const times = this.sampleTimes(t), M = [this.scale, 0, 0, this.scale, 0, 0];
    await this.prefetch(times);
    this.clear();
    for (const L of this.C.layers) {
      if (!L) continue;
      if (times.length === 1 || L.motionBlur === false) { renderLayer(L, t, t, this.frame, M, 1, true, this); continue; }
      // per-layer motion blur, as in After Effects: average the layer over the shutter, then composite it once;
      // the number of samples follows how far its pieces travel (a still layer is drawn once)
      const flat = { ...L, blend: 'normal' }, b0 = new Bounds(), b1 = new Bounds(), ta = times[0], tb = times[times.length - 1];
      b0.boxes = []; b1.boxes = [];
      renderLayer(flat, ta, t, b0, M, 1, true, this); renderLayer(flat, tb, t, b1, M, 1, true, this);
      let travel = 0;
      if (b0.boxes.length !== b1.boxes.length) travel = Infinity; else for (let i = 0; i < b0.boxes.length; i++) travel = Math.max(travel, Math.abs(b0.boxes[i] - b1.boxes[i]));
      const n = travel < 0.6 ? 1 : Math.min(times.length, Math.max(3, Math.ceil(travel / 1.2)));
      if (n === 1) { renderLayer(L, t, t, this.frame, M, 1, true, this); continue; }
      const ts = Array.from({ length: n }, (_, i) => ta + ((tb - ta) * i) / (n - 1)), b = new Bounds();
      b.add(Math.min(b0.x0, b1.x0), Math.min(b0.y0, b1.y0)); b.add(Math.max(b0.x1, b1.x1), Math.max(b0.y1, b1.y1));
      if (b0.empty && b1.empty) for (const x of ts) renderLayer(flat, x, t, b, M, 1, true, this);
      if (b.empty) continue;
      const x0 = Math.max(0, Math.floor(b.x0) - 1), y0 = Math.max(0, Math.floor(b.y0) - 1), x1 = Math.min(this.W, Math.ceil(b.x1) + 2), y1 = Math.min(this.H, Math.ceil(b.y1) + 2);
      if (x1 <= x0 || y1 <= y0) continue;
      const S = new Surface(x0, y0, x1 - x0, y1 - y0), acc = new Float32Array(S.d.length);
      for (const x of ts) { S.d.fill(0); renderLayer(flat, x, t, S, M, 1, true, this); for (let i = 0; i < acc.length; i++) acc[i] += S.d[i]; }
      const k = 1 / n; for (let i = 0; i < acc.length; i++) S.d[i] = acc[i] * k;
      composite(S, this.frame, resolve(L.blend, t, { t }) || 'normal', 1);
    }
    this.post(t);
    return this.frame;
  }
  post(t) {
    const { grain, vignette } = this.C, d = this.frame.d, W = this.W, H = this.H;
    if (vignette > 0) {
      if (!this.vmap) {
        const cx = W / 2, cy = H / 2, R2 = Math.hypot(cx, cy); this.vmap = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / R2, s = clamp((r - 0.35) / 0.65); this.vmap[y * W + x] = 1 - vignette * s * s * (3 - 2 * s); }
      }
      const v = this.vmap; for (let p = 0, i = 0; p < v.length; p++, i += 4) { const f = v[p]; if (f < 1) { d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; } }
    }
    if (grain > 0) {
      const rnd = random(Math.round(t * 1000) + 17);
      for (let i = 0; i < d.length; i += 4) { const n = (rnd() + rnd() - 1) * grain * d[i + 3]; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    }
  }
  /** 8-bit RGBA with a light dither (no banding in gradients); straight alpha. */
  rgba8(t) {
    const d = this.frame.d, out = Buffer.alloc(this.W * this.H * 4), rnd = random(Math.round(t * 997) + 3);
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] > 1 ? 1 : d[i + 3] < 0 ? 0 : d[i + 3], ia = a > 0.0005 ? 1 / a : 0, n = rnd() - 0.5;
      for (let c = 0; c < 3; c++) { const v = d[i + c] * (this.alpha ? ia : 1) * 255 + n; out[i + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
      out[i + 3] = Math.round((this.alpha ? a : 1) * 255);
    }
    return out;
  }
  close() { for (const L of this.videos) L._meta.reader.close(); }
}
function walkLayers(list, fn) { for (const L of list || []) { if (!L || typeof L !== 'object') continue; fn(L); if (L.kind === 'group') walkLayers(L.children, fn); if (L.matte) walkLayers([L.matte], fn); } }

/* -------------------------------------------------------------- files out */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
function encoderArgs(out, R, C, o, audioIn) {
  const ext = path.extname(out).toLowerCase(), args = ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${R.W}x${R.H}`, '-r', String(C.fps), '-i', '-'];
  const color = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  const toYuv = fmt => ['-vf', `scale=out_color_matrix=bt709:out_range=tv,format=${fmt}`];
  args.push(...audioIn.inputs);
  if (audioIn.filter) args.push('-filter_complex', audioIn.filter, '-map', '0:v', '-map', '[aout]');
  if (ext === '.gif') return [...args.slice(0, 13), '-vf', 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a', '-loop', '0', out];
  if (ext === '.webm') return [...args, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(o.crf ?? 24), '-row-mt', '1', '-pix_fmt', R.alpha ? 'yuva420p' : 'yuv420p', ...(audioIn.filter ? ['-c:a', 'libopus', '-b:a', '160k'] : []), out];
  if (ext === '.mov') return [...args, '-c:v', 'prores_ks', '-profile:v', R.alpha ? '4' : '3', ...(R.alpha ? ['-pix_fmt', 'yuva444p10le'] : toYuv('yuv422p10le')), ...color, ...(audioIn.filter ? ['-c:a', 'pcm_s16le'] : []), out];
  return [...args, '-c:v', 'libx264', '-preset', o.draft ? 'veryfast' : 'slow', '-crf', String(o.crf ?? (o.draft ? 26 : 18)), ...toYuv('yuv420p'), ...color, '-movflags', '+faststart', ...(audioIn.filter ? ['-c:a', 'aac', '-b:a', '192k'] : []), out];
}
function audioInputs(C, from, to) {
  const tracks = [];
  for (const a of C.audio || []) { const p = path.resolve(SCENE_DIR || '.', a.src); if (!fs.existsSync(p)) throw new Error(`Audio not found: ${a.src}`); tracks.push({ file: p, start: num(a.start, 0), from: num(a.from, 0), volume: num(a.volume, 1), fadeIn: num(a.fadeIn, 0), fadeOut: num(a.fadeOut, 0), end: a.end }); }
  const walk = (list, off) => { for (const L of list || []) { if (!L) continue; if (L.kind === 'group') walk(L.children, off + num(L.offset, 0)); if (L.kind === 'video' && L._meta?.info.audio && num(L.volume, 1) > 0) tracks.push({ file: L._meta.file, start: off + num(L.start, 0), from: num(L.from, 0), volume: num(L.volume, 1), fadeIn: 0, fadeOut: 0, end: L.end != null ? off + L.end : null, speed: num(L.speed, 1) }); } };
  walk(C.layers, 0);
  if (!tracks.length) return { inputs: [], filter: '' };
  const inputs = [], parts = [], dur = to - from;
  tracks.forEach((a, i) => {
    inputs.push('-ss', String(Math.max(0, a.from + Math.max(0, from - a.start))), '-i', a.file);
    const delay = Math.max(0, a.start - from) * 1000, len = (a.end != null ? a.end : to) - Math.max(a.start, from);
    const f = [`atrim=0:${Math.max(0.01, len).toFixed(3)}`, 'asetpts=PTS-STARTPTS', `volume=${a.volume}`];
    if (a.fadeIn) f.push(`afade=t=in:d=${a.fadeIn}`);
    if (a.fadeOut) f.push(`afade=t=out:st=${Math.max(0, len - a.fadeOut).toFixed(3)}:d=${a.fadeOut}`);
    f.push(`adelay=${Math.round(delay)}|${Math.round(delay)}`, 'aformat=sample_rates=48000:channel_layouts=stereo');
    parts.push(`[${i + 1}:a]${f.join(',')}[a${i}]`);
  });
  const mixf = `${tracks.map((_, i) => `[a${i}]`).join('')}amix=inputs=${tracks.length}:duration=longest:normalize=0,atrim=0:${dur.toFixed(3)}[aout]`;
  return { inputs, filter: parts.join(';') + ';' + mixf };
}
function progress(label, i, n, t0) {
  const now = Date.now(); if (i < n && now - (progress.last || 0) < 1500) return; progress.last = now;
  const el = (now - t0) / 1000, left = i ? (el / i) * (n - i) : 0;
  process.stderr.write(`${label} ${i}/${n} frames (${Math.round((i / n) * 100)} %), ${el.toFixed(0)} s, about ${left.toFixed(0)} s left\n`);
}

/* ------------------------------------------------------------- the scene */
async function loadScene(file) {
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) throw new Error(`Scene not found: ${file}`);
  SCENE_DIR = path.dirname(abs); fontList = null;
  Object.assign(globalThis, API);
  const mod = await import(pathToFileURL(abs).href + '?v=' + Date.now());
  let C = mod.default ?? mod.scene;
  if (typeof C === 'function') C = await C(API);
  if (!C || !C.isComp) throw new Error('The scene must `export default comp({...}, [layers])`');
  return C;
}
/** Problems an agent can fix without looking at a frame: typos, timing, fonts, text leaving the frame. */
function check(C) {
  const issues = [], warn = (lvl, msg) => issues.push(`${lvl}: ${msg}`);
  const R = new Renderer(C, { scale: 1, motionBlur: false });
  const lev = (a, b) => { const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) m[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return m[a.length][b.length]; };
  const visit = (list, where, off) => (list || []).forEach((L, i) => {
    if (!L || typeof L !== 'object' || !L.kind) { warn('error', `${where} item ${i + 1} is not a layer (use rect(), text(), group()...)`); return; }
    const name = `${where}${layerName(L, i)}`, known = PROPS[L.kind];
    if (!known) { warn('error', `${name}: unknown kind "${L.kind}"`); return; }
    for (const k of Object.keys(L)) if (!known.includes(k) && k[0] !== '_') { const best = known.map(x => [x, lev(k, x)]).sort((a, b) => a[1] - b[1])[0]; warn('error', `${name}: unknown property "${k}"${best && best[1] <= 3 ? ` (did you mean "${best[0]}"?)` : ''}`); }
    for (const [k, v] of Object.entries(L)) if (v && typeof v === 'object' && v[KEYS]) for (const kf of v[KEYS]) if (kf.t + off < 0 || kf.t + off > C.duration + 0.001) warn('warning', `${name}: key of "${k}" at ${kf.t}s is outside the composition (0 to ${C.duration}s)`);
    if (L.kind === 'text') {
      try {
        const f = loadFont(typeof L.font === 'string' ? L.font : undefined), str = typeof L.text === 'string' ? L.text : '';
        const miss = [...new Set([...str].filter(ch => !/\s/.test(ch) && f.glyph(ch.codePointAt(0)) === 0))];
        if (miss.length) warn('error', `${name}: font ${path.basename(f.file)} has no glyph for ${miss.map(c => `"${c}"`).join(' ')}`);
      } catch (e) { warn('error', `${name}: ${e.message}`); }
      for (const a of L.animate ? [].concat(L.animate) : []) { try { getEase(a.ease ?? 'expoOut'); } catch (e) { warn('error', `${name}: ${e.message}`); } for (const k of Object.keys(a)) if (!['by', 'from', 'to', 'at', 'dur', 'stagger', 'ease', 'order', 'reveal', 'seed'].includes(k)) warn('error', `${name}: unknown animator option "${k}"`); }
    }
    if (L.kind === 'group') visit(L.children, name + ' > ', off + num(L.offset, 0));
  });
  visit(C.layers, '', 0);
  if (issues.some(x => x.startsWith('error'))) return issues;
  const N = Math.max(8, Math.min(40, Math.round(C.duration * 4))), safeX = C.width * 0.05, safeY = C.height * 0.05;
  C.layers.forEach((L, i) => {
    if (!L) return;
    let seen = 0, outSafe = 0, offFrame = 0;
    for (let s = 0; s < N; s++) {
      const t = ((s + 0.5) / N) * C.duration;
      let b; try { b = layerBounds(L, t, R); } catch (e) { warn('error', `${layerName(L, i)} at ${t.toFixed(2)}s: ${e.message}`); return; }
      if (!b) continue; seen++;
      if (L.kind === 'text' && (b[0] < safeX || b[1] < safeY || b[2] > C.width - safeX || b[3] > C.height - safeY)) outSafe++;
      if (b[2] < 0 || b[3] < 0 || b[0] > C.width || b[1] > C.height) offFrame++;
    }
    if (!seen) warn('warning', `${layerName(L, i)} is never visible (opacity 0, out of its start/end, or empty)`);
    else if (offFrame === seen) warn('warning', `${layerName(L, i)} stays outside the frame the whole time`);
    if (outSafe > seen * 0.3) warn('warning', `${layerName(L, i)} goes beyond the title-safe area (5 % margin) for ${Math.round((outSafe / N) * 100)} % of the time`);
  });
  R.close();
  return issues;
}

/* ------------------------------------------------------------------- CLI */
const API = { comp, rect, ellipse, circle, star, polygon, path: path_, text, image, video, group, keys, wiggle, count, remap, ease: getEase, lerp, clamp, noise: noise1, random, linearGradient, radialGradient };
const valueAt = (prop, t) => resolve(prop, t, { t, time: t, lt: t });
export { valueAt, comp, rect, ellipse, circle, star, polygon, path_ as path, text, image, video, group, keys, wiggle, count, remap, getEase as ease, lerp, clamp, noise1 as noise, random, linearGradient, radialGradient, Renderer, loadScene, check, encodePng, easeNames, parsePath, Font };

const HELP = `motion.mjs: a small After Effects for AI agents (no browser; ffmpeg encodes).

  node motion.mjs new scene.mjs                 write a starter scene
  node motion.mjs check scene.mjs               find mistakes (typos, fonts, timing, text out of frame)
  node motion.mjs still scene.mjs 0.5 1.2 3     render frames at these seconds (PNG) [-o dir] [--scale 0.5]
  node motion.mjs sheet scene.mjs               contact sheet of the whole animation (PNG) [-o file] [--n 12]
  node motion.mjs render scene.mjs -o out.mp4   render (.mp4, .mov, .webm, .gif, or a folder/ for PNGs)
       --draft (half size, no motion blur)  --scale 0.5  --from 2 --to 4  --alpha (.mov/.webm/PNG)  --crf 18
  node motion.mjs fonts [name]                  list the TrueType fonts found
  node motion.mjs eases                         list the easing names`;
const TEMPLATE = `// Scene for motion.mjs. Run: node motion.mjs check scene.mjs, then sheet, then render.
const W = 1920, H = 1080;
export default comp({ width: W, height: H, fps: 30, duration: 4, background: '#0e0f13', motionBlur: true, grain: 0.03, vignette: 0.25 }, [
  // a soft light behind everything, drifting slowly (the camera is never completely still)
  ellipse({ x: W / 2, y: H / 2, w: 1400, h: 900, fill: radialGradient([0, 0], 700, ['#3b3f8f66', '#0e0f1300']), scale: keys([0, 0.9], [4, 1.05, 'linear']) }),
  // accent line that draws itself
  path({ d: 'M -300 0 L 300 0', x: W / 2, y: H / 2 + 90, stroke: '#8b8cff', strokeWidth: 6, trim: [0, keys([0.5, 0], [1.3, 1, 'expoOut'])] }),
  // title: letters rise from behind a mask, one after another
  text({ text: 'Your title here', size: 120, x: W / 2, y: H / 2 - 20, fill: '#ffffff', tracking: -10,
    animate: { by: 'char', from: { y: 140 }, at: 0.2, dur: 0.9, stagger: 0.025, ease: 'expoOut', reveal: true } }),
  text({ text: 'A subtitle that fades in', size: 40, x: W / 2, fill: '#a9abc4',
    opacity: keys([1.0, 0], [1.6, 1]), y: keys([1.0, H / 2 + 190], [1.8, H / 2 + 160, 'expoOut']) }),
]);
`;
async function main(argv) {
  const [cmd, ...rest] = argv, opts = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '-o' || a === '--out') opts.out = rest[++i];
    else if (a.startsWith('--')) { const k = a.slice(2); if (['draft', 'alpha', 'no-blur'].includes(k)) opts[k] = true; else opts[k] = rest[++i]; }
    else opts._.push(a);
  }
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { console.log(HELP); return; }
  if (cmd === 'eases') { console.log(easeNames().join('\n')); return; }
  if (cmd === 'fonts') { SCENE_DIR = process.cwd(); const q = norm(opts._[0] || ''); const l = listFonts().filter(f => norm(path.basename(f)).includes(q)); console.log(l.length ? l.join('\n') : 'No font found.'); return; }
  if (cmd === 'new') { const f = opts._[0] || 'scene.mjs'; if (fs.existsSync(f)) throw new Error(`${f} already exists`); fs.writeFileSync(f, TEMPLATE); console.log(`Wrote ${f}`); return; }
  const scene = opts._[0]; if (!scene) throw new Error('Give the scene file: node motion.mjs ' + cmd + ' scene.mjs');
  const C = await loadScene(scene), base = path.basename(scene).replace(/\.\w+$/, '');
  if (cmd === 'check') {
    const issues = check(C);
    console.log(`${C.width}x${C.height}, ${C.fps} fps, ${C.duration}s, ${C.layers.length} layers${C.motionBlur ? ', motion blur' : ''}`);
    console.log(issues.length ? issues.join('\n') : 'No problem found.');
    if (issues.some(x => x.startsWith('error'))) process.exitCode = 1;
    return;
  }
  if (cmd === 'still') {
    const times = opts._.slice(1).map(Number).filter(Number.isFinite);
    if (!times.length) times.push(C.duration / 2);
    const R = new Renderer(C, { scale: num(+opts.scale, 1), alpha: opts.alpha, motionBlur: !opts['no-blur'] }), dir = opts.out && !/\.png$/i.test(opts.out) ? opts.out : null;
    if (dir) fs.mkdirSync(dir, { recursive: true });
    for (const t of times) {
      await R.render(t);
      const f = opts.out && /\.png$/i.test(opts.out) && times.length === 1 ? opts.out : path.join(dir || '.', `${base}-${t.toFixed(2)}s.png`);
      fs.writeFileSync(f, encodePng(R.W, R.H, R.rgba8(t))); console.log(f);
    }
    R.close(); return;
  }
  if (cmd === 'sheet') {
    const n = Math.max(2, Math.min(48, parseInt(opts.n || '12', 10))), cols = Math.min(n, parseInt(opts.cols || '4', 10)), rows = Math.ceil(n / cols);
    const tileW = Math.min(480, C.width), sc = tileW / C.width, R = new Renderer(C, { scale: sc, motionBlur: !opts['no-blur'] }), gap = 8, label = 30;
    const sheet = new Surface(0, 0, cols * (R.W + gap) + gap, rows * (R.H + gap + label) + gap); sheet.d.fill(0.12);
    let font = null; try { font = loadFont(); } catch { /* no labels */ }
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : (i / (n - 1)) * Math.max(0, C.duration - 1 / C.fps);
      const f = await R.render(t), cx = gap + (i % cols) * (R.W + gap), cy = gap + Math.floor(i / cols) * (R.H + gap + label);
      const tile = new Surface(cx, cy, R.W, R.H); tile.d.set(f.d); composite(tile, sheet);
      if (font) renderLayer({ kind: 'text', text: `${t.toFixed(2)}s  (frame ${Math.round(t * C.fps)})`, size: 18, align: 'left', fill: '#d8d8e0' }, 0, 0, sheet, [1, 0, 0, 1, cx + 4, cy + R.H + label / 2], 1, false, R);
    }
    for (let i = 3; i < sheet.d.length; i += 4) sheet.d[i] = 1;
    const out = opts.out || `${base}-sheet.png`, buf = Buffer.alloc(sheet.w * sheet.h * 4);
    for (let i = 0; i < sheet.d.length; i++) buf[i] = clamp(sheet.d[i]) * 255;
    fs.writeFileSync(out, encodePng(sheet.w, sheet.h, buf)); R.close(); console.log(out); return;
  }
  if (cmd === 'render') {
    const draft = !!opts.draft, scale = num(+opts.scale, draft ? 0.5 : 1), from = clamp(num(+opts.from, 0), 0, C.duration), to = clamp(num(+opts.to, C.duration), from, C.duration);
    const out = opts.out || `${base}.mp4`, seq = out.endsWith('/') || out.endsWith(path.sep) || (fs.existsSync(out) && fs.statSync(out).isDirectory());
    const R = new Renderer(C, { scale, alpha: opts.alpha, motionBlur: !draft && !opts['no-blur'], even: !seq });
    const f0 = Math.round(from * C.fps), f1 = Math.max(f0 + 1, Math.round(to * C.fps)), n = f1 - f0, t0 = Date.now();
    if (opts.alpha && !seq && !/\.(mov|webm)$/i.test(out)) throw new Error('--alpha needs a .mov, .webm or a folder of PNGs');
    if (seq) {
      fs.mkdirSync(out, { recursive: true });
      for (let f = f0; f < f1; f++) { const t = f / C.fps; await R.render(t); fs.writeFileSync(path.join(out, `frame-${String(f).padStart(5, '0')}.png`), encodePng(R.W, R.H, R.rgba8(t))); progress('render', f - f0 + 1, n, t0); }
      R.close(); console.log(`${out} (${n} PNG frames, ${R.W}x${R.H})`); return;
    }
    needFfmpeg('to encode video');
    const ff = spawn(FFMPEG, encoderArgs(out, R, C, { draft, crf: opts.crf }, /\.gif$/i.test(out) ? { inputs: [], filter: '' } : audioInputs(C, from, to)), { stdio: ['pipe', 'inherit', 'pipe'] });
    let err = ''; ff.stderr.on('data', d => { err += d; });
    let closed = false; const done = new Promise(r => ff.on('close', c => { closed = true; r(c); }));
    ff.stdin.on('error', () => {});
    for (let f = f0; f < f1; f++) {
      const t = f / C.fps; await R.render(t);
      if (!ff.stdin.write(R.rgba8(t)) && !closed) await Promise.race([new Promise(r => ff.stdin.once('drain', r)), done]);
      if (closed) break;
      progress('render', f - f0 + 1, n, t0);
    }
    ff.stdin.end(); const code = await done; R.close();
    if (code !== 0) throw new Error(`ffmpeg failed: ${err.trim().split('\n').slice(-3).join(' | ')}`);
    console.log(`${out} (${R.W}x${R.H}, ${C.fps} fps, ${((f1 - f0) / C.fps).toFixed(2)}s, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    return;
  }
  throw new Error(`Unknown command "${cmd}".\n\n${HELP}`);
}
const isMain = (() => { try { return process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname); } catch { return false; } })();
if (isMain) main(process.argv.slice(2)).catch(e => { console.error('Error: ' + (e && e.message ? e.message : e)); process.exit(1); });
