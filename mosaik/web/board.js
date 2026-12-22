// The canvas: windows placed in a world that pans and zooms, the links between
// them, selection, guides, the small map and the full screen. It knows nothing
// of what is inside a window.
import { calm, h, icon, phone } from './ui.js';
import { t } from './i18n.js';

const MIN = 0.1, MAX = 2, GRID = 56, GAP = 48, NS = 'http://www.w3.org/2000/svg';
const LEAST = { chat: [300, 300], discussion: [420, 360], preview: [280, 220], note: [240, 180] };
const svg = (tag, a = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const typing = e => e.target.closest?.('input,textarea,select,[contenteditable]');
export const bounds = list => { const x = Math.min(...list.map(w => w.x)), y = Math.min(...list.map(w => w.y)); return { x, y, w: Math.max(...list.map(w => w.x + w.w)) - x, h: Math.max(...list.map(w => w.y + w.h)) - y }; };

export class Board {
  /** on: { layout(list), select(ids), link(a,b), unlink(id), create(point,event,from), linked(link), sticks(w,over), stick(w,over,was), close(ids), full(id|null), camera(cam) } */
  constructor({ edit, on, camera }) {
    Object.assign(this, { edit, on }); this.items = new Map(); this.links = new Map(); this.sel = new Set(); this.full = null; this.dirty = new Set(); this.moving = false;
    this.cam = camera || { x: 0, y: 0, k: 1 }; this.placed = !!camera; this.touched = 0;
    this.lines = svg('svg', { class: 'links', 'aria-hidden': 'true' }); this.rough = svg('path', { class: 'rough' }); this.guides = svg('g', { class: 'guides' }); this.lines.append(this.rough, this.guides);
    this.cut = h('button', { class: 'cutlink', type: 'button', hidden: true, title: t('Remove the link'), 'aria-label': t('Remove the link'), onclick: () => { const id = this.cutting; this.pickLink(null); this.on.unlink(id); } }, icon('croix', 12));
    this.world = h('div', { class: 'world' }, this.lines, this.cut); this.box = h('div', { class: 'marquee', hidden: true });
    this.map = svg('svg', { class: 'minimap', role: 'img', 'aria-label': t('Map of the canvas') }); this.mapView = svg('rect', { class: 'mv' });
    this.el = h('div', { class: 'board', tabindex: '-1', dataset: { edit: edit ? '1' : '' } }, this.world, this.box, this.map);
    this.pointers = new Map(); this.listen();
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(this.el);
  }
  destroy() { this.ro.disconnect(); cancelAnimationFrame(this.raf); clearTimeout(this.saving); this.flush(); document.removeEventListener('keydown', this.keys); document.removeEventListener('keyup', this.keysUp); this.el.remove(); }

  // ---- the camera ----
  get rect() { return this.el.getBoundingClientRect(); }
  at(e) { const r = this.rect; return { x: (e.clientX - r.left - this.cam.x) / this.cam.k, y: (e.clientY - r.top - this.cam.y) / this.cam.k }; }
  center() { const r = this.rect; return this.at({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); }
  draw() {
    if (this.raf2) return; this.raf2 = requestAnimationFrame(() => {
      this.raf2 = 0; const { x, y, k } = this.cam;
      if (!this.full) this.world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
      let g = GRID * k; while (g < 30) g *= 2; const s = this.el.style;
      s.setProperty('--g', g + 'px'); s.setProperty('--gx', x + 'px'); s.setProperty('--gy', y + 'px'); s.setProperty('--inv', 1 / k);
      this.el.classList.toggle('far', k < 0.3); this.drawMap(); this.on.camera?.(this.cam);
    });
  }
  move(cam, smooth = false) {
    cancelAnimationFrame(this.raf); const to = { ...cam, k: clamp(cam.k, MIN, MAX) };
    if (!smooth || calm() || document.hidden) { this.cam = to; this.draw(); return; }
    // The point in the middle travels straight, the scale geometrically.
    const from = this.cam, r = this.rect, cx = r.width / 2, cy = r.height / 2, t0 = performance.now(), mid = c => [(cx - c.x) / c.k, (cy - c.y) / c.k], a = mid(from), b = mid(to);
    const step = now => { const p = clamp((now - t0) / 380, 0, 1), e = 1 - (1 - p) ** 3, k = from.k * (to.k / from.k) ** e; this.cam = p === 1 ? to : { k, x: cx - (a[0] + (b[0] - a[0]) * e) * k, y: cy - (a[1] + (b[1] - a[1]) * e) * k }; this.draw(); if (p < 1) this.raf = requestAnimationFrame(step); };
    this.raf = requestAnimationFrame(step);
  }
  zoom(f, at) { const r = this.rect, p = at || { x: r.width / 2, y: r.height / 2 }, k = clamp(this.cam.k * f, MIN, MAX), q = k / this.cam.k; this.touched = Date.now(); this.move({ k, x: p.x - (p.x - this.cam.x) * q, y: p.y - (p.y - this.cam.y) * q }, !at); }
  show(list, { max = 1, smooth = true, pad = 56 } = {}) {
    if (!list.length) return this.move({ x: this.rect.width / 2 - 190, y: 90, k: 1 }, smooth);
    const b = bounds(list), r = this.rect, p = Math.min(pad, r.width * 0.05), foot = this.edit ? 44 : 0, k = clamp(Math.min((r.width - 2 * p) / b.w, (r.height - 2 * p - foot) / b.h), MIN, max);
    this.move({ k, x: (r.width - b.w * k) / 2 - b.x * k, y: (r.height - foot - b.h * k) / 2 - b.y * k }, smooth);
  }
  fit(smooth = true) { this.show([...this.items.values()], { smooth }); }
  visible(w, part = 0.75) { const r = this.rect, { x, y, k } = this.cam, l = w.x * k + x, tp = w.y * k + y; const iw = Math.min(r.width, l + w.w * k) - Math.max(0, l), ih = Math.min(r.height, tp + w.h * k) - Math.max(0, tp); return iw > 0 && ih > 0 && iw * ih >= part * w.w * w.h * k * k; }
  /** Selects a window and moves the view just enough to see all of it; false when it does not fit. */
  bring(w, pad = 24) {
    const r = this.rect, { k } = this.cam, foot = this.edit ? 64 : 0, W = w.w * k, H = w.h * k; if (k < 0.75 || W > r.width - 2 * pad || H > r.height - pad - foot) return false;
    const x = clamp(w.x * k + this.cam.x, pad, r.width - pad - W), y = clamp(w.y * k + this.cam.y, Math.min(pad, r.height - foot - H), r.height - foot - H); this.select([w.id]); this.move({ k, x: x - w.x * k, y: y - w.y * k }, true); return true;
  }
  go(id) { const w = this.items.get(id); if (!w) return; if (this.full) { if (this.full === id) return; this.leave(); } this.select([id]); if (phone()) return this.enter(id); this.show([w], { max: 1, pad: 40 }); }

  // ---- windows ----
  add(w, { fresh = false } = {}) {
    const grips = this.edit ? ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'].map(d => h('i', { class: 'grip g-' + d, dataset: { d } })) : [], ports = this.edit ? ['t', 'r', 'b', 'l'].map(d => h('i', { class: 'port p-' + d, title: t('Drag to another window to link them') })) : [];
    w.el = h('section', { class: `win k-${w.kind}`, dataset: { id: w.id }, 'aria-label': w.title }, w.view.head, w.view.body, h('div', { class: 'faraway', 'aria-hidden': 'true' }, w.view.far), grips, ports);
    this.items.set(w.id, w); this.place(w); this.world.append(w.el);
    if (fresh && !calm()) w.el.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.3,1)' });
    this.drawLinks(); this.drawMap();
  }
  place(w) { const s = w.el.style; s.left = w.x + 'px'; s.top = w.y + 'px'; s.width = w.w + 'px'; s.height = w.h + 'px'; s.zIndex = w.z; }
  remove(id) { const w = this.items.get(id); if (!w) return; if (this.full === id) this.leave(false); w.el.remove(); this.items.delete(id); this.sel.delete(id); this.dirty.delete(id); for (const l of [...this.links.values()]) if (l.a === id || l.b === id) this.unlink(l.id); this.drawMap(); }
  /** Positions from another page: never under the hand of the person moving a window here. */
  remote(list) { for (const p of list) { const w = this.items.get(p.id); if (!w || this.dirty.has(p.id) || (this.moving && this.sel.has(p.id))) continue; Object.assign(w, { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z }); this.place(w); } this.drawLinks(); this.drawMap(); }
  select(ids, { raise = true } = {}) {
    const next = new Set(ids); this.pickLink(null);
    for (const [id, w] of this.items) w.el.classList.toggle('sel', next.has(id));
    this.sel = next; this.el.classList.toggle('many', next.size > 1);
    if (raise && next.size === 1 && this.edit) { const w = this.items.get(ids[0]), top = Math.max(...[...this.items.values()].map(o => o.z)); if (w && w.z < top) { w.z = top + 1; w.el.style.zIndex = w.z; this.changed([w.id]); } }
    this.on.select?.(ids); for (const l of this.links.values()) l.path.classList.toggle('hot', next.has(l.a) || next.has(l.b));
  }
  changed(ids) { if (!this.edit) return; for (const id of ids) this.dirty.add(id); clearTimeout(this.saving); this.saving = setTimeout(() => this.flush(), 350); }
  flush() { if (!this.dirty.size) return; const list = [...this.dirty].map(id => this.items.get(id)).filter(Boolean).map(w => ({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h, z: w.z })); this.dirty.clear(); if (list.length) this.on.layout(list); }

  // Chats side by side, what they made above them, the discussions below with
  // theirs on their right: no link has to pass behind a window.
  tidy() {
    const all = [...this.items.values()], order = (a, b) => a.y - b.y || a.x - b.x, chats = all.filter(w => w.kind === 'chat').sort((a, b) => a.x - b.x || a.y - b.y), talks = all.filter(w => w.kind === 'discussion').sort(order), made = all.filter(w => w.kind === 'preview' || w.kind === 'note').sort(order);
    if (!all.length) return; const per = chats.length <= 8 ? 8 : Math.ceil(Math.sqrt(chats.length * 2.4)), first = chats.slice(0, per), to = new Map(); let y = 0, right = 0;
    const row = (list, y0) => { let x = 0, hh = 0; for (const w of list) { to.set(w, [x, y0]); x += w.w + GAP; hh = Math.max(hh, w.h); } return [x - GAP, hh]; };
    for (let i = 0; i < chats.length; i += per) { const [wd, hh] = row(chats.slice(i, i + per), y); right = Math.max(right, wd); y += hh + GAP; }
    const near = w => [...this.links.values()].flatMap(l => l.a === w.id ? [l.b] : l.b === w.id ? [l.a] : []), maker = new Map(made.map(w => [w, first.find(c => near(w).includes(c.id))]));
    const above = made.filter(w => maker.get(w)).sort((a, b) => first.indexOf(maker.get(a)) - first.indexOf(maker.get(b)) || order(a, b)), rest = made.filter(w => !maker.get(w));
    if (above.length) {
      let x = -Infinity, off = 0; const at = above.map(w => { const c = maker.get(w), want = to.get(c)[0] + (c.w - w.w) / 2; const l = Math.max(want, x); x = l + w.w + GAP; off += want - l; return l; });
      above.forEach((w, i) => to.set(w, [at[i] + off / above.length, -GAP * 1.75 - w.h]));
    }
    if (talks.length) { if (chats.length) y += GAP * 0.75; const [wd] = row(talks, y), off = Math.max(0, (right - wd) / 2); for (const w of talks) to.get(w)[0] += off; right = off + wd; }
    let x = right ? right + GAP * 1.75 : 0, col = 0; const top = talks.length || !chats.length ? y : 0, tall = Math.max(900, ...talks.map(w => w.h)); let yy = top;
    for (const w of rest) { if (yy > top && yy + w.h > top + tall) { x += col + GAP; yy = top; col = 0; } to.set(w, [x, yy]); yy += w.h + GAP; col = Math.max(col, w.w); }
    for (const [w, [nx, ny]] of to) { const dx = w.x - nx, dy = w.y - ny; w.x = Math.round(nx); w.y = Math.round(ny); this.place(w); if (!calm()) w.el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' }); }
    this.drawLinks(); this.changed(all.map(w => w.id)); this.fit();
  }

  // ---- links ----
  link(l) {
    if (this.links.has(l.id)) return; const path = svg('path', { class: 'link' }), hit = svg('path', { class: 'hit' });
    hit.addEventListener('pointerdown', e => { if (!this.edit || e.button) return; e.stopPropagation(); this.select([]); this.pickLink(l.id, this.at(e)); });
    this.links.set(l.id, { ...l, path, hit }); this.lines.prepend(path, hit); this.drawLinks(); this.on.linked?.(l);
  }
  unlink(id) { const l = this.links.get(id); if (!l) return; l.path.remove(); l.hit.remove(); this.links.delete(id); if (this.cutting === id) this.pickLink(null); this.drawMap(); this.on.linked?.(l); }
  pickLink(id, p) { this.links.get(this.cutting)?.path.classList.remove('picked'); this.cutting = id; this.cut.hidden = !id; if (id) { this.links.get(id).path.classList.add('picked'); this.cut.style.left = p.x + 'px'; this.cut.style.top = p.y + 'px'; } }
  busy(id, on) { this.items.get(id)?.el.classList.toggle('busy', on); for (const l of this.links.values()) if (l.a === id || l.b === id) l.path.classList.toggle('flow', !!(this.items.get(l.a)?.busy || this.items.get(l.b)?.busy)); }
  curve(a, b) {
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2, gx = Math.max(a.x - b.x - b.w, b.x - a.x - a.w), gy = Math.max(a.y - b.y - b.h, b.y - a.y - a.h);
    if (gx <= 0 && gy <= 0 && a.w && b.w) return '';
    // Several links on one side spread along it instead of meeting in a point.
    const slide = (c, half, o) => c + clamp((o - c) * 0.32, -half + 26, half - 26);
    if (gy >= Math.min(gx, 40)) { const s = Math.sign(by - ay) || 1, x1 = a.w < b.w ? ax : slide(ax, a.w / 2, bx), x2 = b.w <= a.w ? bx : slide(bx, b.w / 2, ax), y1 = ay + s * a.h / 2, y2 = by - s * b.h / 2, d = clamp(Math.abs(y2 - y1) * 0.5, 14, 220); return `M${x1} ${y1}C${x1} ${y1 + s * d} ${x2} ${y2 - s * d} ${x2} ${y2}`; }
    const s = Math.sign(bx - ax) || 1, y1 = a.h < b.h ? ay : slide(ay, a.h / 2, by), y2 = b.h <= a.h ? by : slide(by, b.h / 2, ay), x1 = ax + s * a.w / 2, x2 = bx - s * b.w / 2, d = clamp(Math.abs(x2 - x1) * 0.5, 14, 220);
    return `M${x1} ${y1}C${x1 + s * d} ${y1} ${x2 - s * d} ${y2} ${x2} ${y2}`;
  }
  drawLinks() { for (const l of this.links.values()) { const a = this.items.get(l.a), b = this.items.get(l.b), d = a && b ? this.curve(a, b) : ''; l.path.setAttribute('d', d); l.hit.setAttribute('d', d); } }

  // ---- the small map, only when something is out of sight ----
  drawMap() {
    const list = [...this.items.values()]; this.map.classList.toggle('on', list.length > 1 && !this.full && list.some(w => !this.visible(w, 0.5)));
    if (!this.map.classList.contains('on')) return;
    const r = this.rect, { x, y, k } = this.cam, v = { x: -x / k, y: -y / k, w: r.width / k, h: r.height / k }, b = bounds(list), m = Math.max(b.w, b.h) * 0.05;
    this.map.setAttribute('viewBox', `${b.x - m} ${b.y - m} ${b.w + 2 * m} ${b.h + 2 * m}`);
    this.map.replaceChildren(...list.map(w => svg('rect', { class: `m c${(w.data.color ?? 0) % 10} k-${w.kind}`, x: w.x, y: w.y, width: w.w, height: w.h, rx: 30 })), this.mapView);
    for (const [a, n] of [['x', v.x], ['y', v.y], ['width', v.w], ['height', v.h]]) this.mapView.setAttribute(a, n);
  }

  // ---- full screen: the same node, so nothing inside starts again ----
  enter(id) {
    const w = this.items.get(id); if (!w || this.full === id) return; if (this.full) this.leave(false);
    const from = w.el.getBoundingClientRect(); this.full = id; this.select([id], { raise: false }); this.world.style.transform = 'none';
    this.el.classList.add('has-full'); w.el.classList.add('full'); this.on.full?.(id); w.view.resized?.(); this.drawMap();
    const to = w.el.getBoundingClientRect(); if (!calm()) w.el.animate([{ transformOrigin: '0 0', transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width},${from.height / to.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  leave(smooth = true) {
    const w = this.items.get(this.full); if (!w) return; const from = w.el.getBoundingClientRect(); this.full = null;
    this.el.classList.remove('has-full'); w.el.classList.remove('full'); const { x, y, k } = this.cam; this.world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const to = w.el.getBoundingClientRect(); if (smooth && !calm()) { w.el.classList.add('back'); w.el.animate([{ transformOrigin: '0 0', transform: `translate(${(from.left - to.left) / k}px,${(from.top - to.top) / k}px) scale(${from.width / to.width},${from.height / to.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished.finally(() => w.el.classList.remove('back')); }
    this.on.full?.(null); w.view.resized?.(); this.draw();
  }

  // ---- hands ----
  listen() {
    const { el } = this;
    el.addEventListener('pointerdown', e => this.down(e)); el.addEventListener('pointermove', e => this.drag(e));
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => this.up(e, n === 'pointercancel'));
    el.addEventListener('lostpointercapture', e => { if (this.pointers.has(e.pointerId)) this.up(e, true); });
    el.addEventListener('wheel', e => this.wheel(e), { passive: false });
    el.addEventListener('dblclick', e => { if (!this.edit || this.full || e.target.closest('.win,.minimap,.cutlink')) return; this.on.create(this.at(e), e); });
    el.addEventListener('contextmenu', e => { if (e.target.closest('.win,.minimap') || this.full) return; e.preventDefault(); if (this.edit) this.on.create(this.at(e), e); });
    this.map.addEventListener('pointerdown', e => { e.stopPropagation(); this.map.setPointerCapture(e.pointerId); const go = ev => { const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(this.map.getScreenCTM().inverse()), r = this.rect; this.touched = Date.now(); this.move({ k: this.cam.k, x: r.width / 2 - p.x * this.cam.k, y: r.height / 2 - p.y * this.cam.k }); }; go(e); this.map.onpointermove = go; this.map.onpointerup = this.map.onpointercancel = () => { this.map.onpointermove = null; }; });
    this.keys = e => this.key(e); this.keysUp = e => { if (e.key === ' ') { this.space = false; el.classList.remove('grab'); } };
    document.addEventListener('keydown', this.keys); document.addEventListener('keyup', this.keysUp);
  }
  wheel(e) {
    if (this.full) return;
    if (!e.ctrlKey && !e.metaKey) {
      // Inside the selected window, the wheel scrolls it; anywhere else it moves the canvas.
      const win = e.target.closest?.('.win.sel');
      if (win) for (let n = e.target; n && n !== win; n = n.parentElement) { const v = Math.abs(e.deltaY) >= Math.abs(e.deltaX); if (v ? n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY) : n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return; }
    }
    e.preventDefault(); this.touched = Date.now(); const u = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1, r = this.rect;
    if (e.ctrlKey || e.metaKey) return this.zoom(Math.exp(-clamp(e.deltaY * u, -60, 60) * (e.deltaMode ? 0.006 : 0.0085)), { x: e.clientX - r.left, y: e.clientY - r.top });
    const side = e.shiftKey && !e.deltaX; this.move({ ...this.cam, x: this.cam.x - (side ? e.deltaY : e.deltaX) * u, y: this.cam.y - (side ? 0 : e.deltaY) * u });
  }
  down(e) {
    if (this.full) return; const tgt = e.target, win = tgt.closest('.win'), w = win && this.items.get(win.dataset.id), control = tgt.closest('button,a,input,textarea,select,summary');
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (this.pointers.size === 2 && e.pointerType === 'touch') { this.cancel(); const [a, b] = [...this.pointers.values()], r = this.rect; this.act = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cam: { ...this.cam }, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top }; return; }
    if (this.act || e.button > 1) return;
    const start = act => { this.act = { id: e.pointerId, ...act }; };
    if (e.button === 1 || this.space) { e.preventDefault(); return start({ kind: 'pan', cam: { ...this.cam } }); }
    if (!w) {
      if (tgt.closest('.cutlink')) return; this.pickLink(null);
      if (e.shiftKey && this.edit) return start({ kind: 'marquee', p: this.at(e), was: new Set(this.sel) });
      if (document.activeElement !== document.body) document.activeElement?.blur?.();
      return start({ kind: 'pan', cam: { ...this.cam }, clear: true });
    }
    const port = tgt.closest('.port'), grip = tgt.closest('.grip');
    if (port) { e.preventDefault(); return start({ kind: 'link', w }); }
    if (grip) { e.preventDefault(); this.select([w.id]); return start({ kind: 'size', d: grip.dataset.d, w, o: { x: w.x, y: w.y, w: w.w, h: w.h }, p: this.at(e) }); }
    if (e.shiftKey && !control && this.edit) { const s = new Set(this.sel); s.has(w.id) ? s.delete(w.id) : s.add(w.id); this.select([...s]); return; }
    const far = this.el.classList.contains('far');
    if (!this.sel.has(w.id) && !control) this.select([w.id]); else if (control && this.sel.size !== 1 || (control && !this.sel.has(w.id))) this.select([w.id]);
    if ((tgt.closest('.whead') || far) && !control) { if (tgt.closest('[contenteditable]')) return; start({ kind: this.edit ? 'drag' : 'pan', cam: { ...this.cam }, w, p: this.at(e), from: [...this.sel].map(id => { const o = this.items.get(id); return { w: o, x: o.x, y: o.y }; }), tap: true }); }
    else if (e.pointerType === 'touch' && phone() && !control && this.cam.k < 0.7) this.act = { id: e.pointerId, kind: 'tap', w, tap: true };
  }
  drag(e) {
    const p = this.pointers.get(e.pointerId), a = this.act; if (!p) return; p.x = e.clientX; p.y = e.clientY; if (!a) return;
    if (a.kind === 'pinch') { const [u, v] = [...this.pointers.values()]; if (!v) return; const r = this.rect, k = clamp(a.cam.k * Math.hypot(u.x - v.x, u.y - v.y) / a.d, MIN, MAX), q = k / a.cam.k, mx = (u.x + v.x) / 2 - r.left, my = (u.y + v.y) / 2 - r.top; this.touched = Date.now(); return this.move({ k, x: mx - (a.mx - a.cam.x) * q, y: my - (a.my - a.cam.y) * q }); }
    if (a.id !== e.pointerId) return; const dx = p.x - p.sx, dy = p.y - p.sy;
    if (!a.moved && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 3)) return;
    // Captured only once it really moves: a plain click keeps its own target.
    if (!a.moved) { a.moved = true; try { this.el.setPointerCapture(e.pointerId); } catch { /* gone */ } this.moving = a.kind === 'drag' || a.kind === 'size'; this.el.classList.add('is-' + a.kind); }
    const { k } = this.cam;
    if (a.kind === 'pan') { this.touched = Date.now(); return this.move({ k: a.cam.k, x: a.cam.x + dx, y: a.cam.y + dy }); }
    if (a.kind === 'marquee') { const q = this.at(e), b = { x: Math.min(a.p.x, q.x), y: Math.min(a.p.y, q.y), w: Math.abs(a.p.x - q.x), h: Math.abs(a.p.y - q.y) }, s = this.box.style; this.box.hidden = false; s.left = b.x * k + this.cam.x + 'px'; s.top = b.y * k + this.cam.y + 'px'; s.width = b.w * k + 'px'; s.height = b.h * k + 'px'; this.select([...new Set([...a.was, ...[...this.items.values()].filter(w => w.x < b.x + b.w && b.x < w.x + w.w && w.y < b.y + b.h && b.y < w.y + w.h).map(w => w.id)])], { raise: false }); return; }
    if (a.kind === 'link') { const q = this.at(e), over = this.under(e, a.w); for (const w of this.items.values()) w.el.classList.toggle('target', w === over); this.rough.setAttribute('d', this.curve(a.w, over || { x: q.x, y: q.y, w: 0, h: 0 })); a.over = over; return; }
    // A note over a chat: letting go sticks it there, Alt moves it freely.
    if (a.kind === 'drag' && a.from.length === 1) { const over = e.altKey ? null : this.under(e, a.w), on = over && this.on.sticks?.(a.w, over) ? over : null; if (on !== (a.over || null)) { a.over = on; for (const w of this.items.values()) w.el.classList.toggle('target', w === on); a.w.el.classList.toggle('sticking', !!on); } if (on) { a.w.x = Math.round(a.from[0].x + dx / k); a.w.y = Math.round(a.from[0].y + dy / k); this.guides.replaceChildren(); this.place(a.w); this.drawLinks(); this.drawMap(); return; } }
    if (a.kind === 'drag') { const b0 = bounds(a.from.map(f => ({ x: f.x, y: f.y, w: f.w.w, h: f.w.h }))), [sx, sy] = e.altKey ? [dx / k, dy / k] : this.snap({ x: b0.x + dx / k, y: b0.y + dy / k, w: b0.w, h: b0.h }, new Set(a.from.map(f => f.w.id))).map((v, i) => v - (i ? b0.y : b0.x)); for (const f of a.from) { f.w.x = Math.round(f.x + sx); f.w.y = Math.round(f.y + sy); this.place(f.w); } this.drawLinks(); this.drawMap(); return; }
    if (a.kind === 'size') {
      const [mw, mh] = LEAST[a.w.kind], o = a.o, w = a.w, wx = dx / k, wy = dy / k;
      if (a.d.includes('e')) w.w = clamp(Math.round(o.w + wx), mw, 6000); if (a.d.includes('s')) w.h = clamp(Math.round(o.h + wy), mh, 6000);
      if (a.d.includes('w')) { w.w = clamp(Math.round(o.w - wx), mw, 6000); w.x = o.x + o.w - w.w; } if (a.d.includes('n')) { w.h = clamp(Math.round(o.h - wy), mh, 6000); w.y = o.y + o.h - w.h; }
      this.place(w); w.view.resized?.(); this.drawLinks();
    }
  }
  up(e, dropped = false) {
    this.pointers.delete(e.pointerId); const a = this.act; if (!a) return; if (a.kind === 'pinch') { if (this.pointers.size < 2) { this.act = null; for (const p of this.pointers.values()) { p.sx = p.x; p.sy = p.y; } } return; }
    if (a.id !== e.pointerId) return; this.cancel(); this.moving = false;
    if (dropped && !a.moved) return;
    if (a.kind === 'pan' && !a.moved && a.clear) this.select([]);
    if ((a.kind === 'drag' || a.kind === 'tap' || a.kind === 'pan') && !a.moved && a.tap) { if (phone() && e.pointerType === 'touch') {
      // The click that follows this tap must not press a button of the window just opened.
      const eat = c => { c.stopPropagation(); c.preventDefault(); }; document.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', eat, true), 350); this.enter(a.w.id);
    } else if (this.el.classList.contains('far')) this.show([a.w], { max: 1, pad: 40 }); }
    if (a.kind === 'drag' && a.moved) { if (a.over && !dropped) this.beside(a.w, a.over, a.from[0]); this.changed(a.from.map(f => f.w.id)); if (a.over && !dropped) this.on.stick(a.w, a.over, a.from[0]); }
    if (a.kind === 'size' && a.moved) this.changed([a.w.id]);
    if (a.kind === 'link' && a.moved && !dropped) { if (a.over) this.on.link(a.w.id, a.over.id); else this.on.create(this.at(e), e, a.w.id); }
  }
  cancel() { const a = this.act; this.act = null; this.box.hidden = true; this.rough.setAttribute('d', ''); this.guides.replaceChildren(); for (const w of this.items.values()) w.el.classList.remove('target', 'sticking'); for (const k of ['pan', 'drag', 'size', 'link', 'marquee']) this.el.classList.remove('is-' + k); if (a?.id !== undefined) try { this.el.releasePointerCapture(a.id); } catch { /* gone */ } }
  /** Next to a window, in the free place closest to where w was; back there when there is none. */
  beside(w, to, was) {
    const others = [...this.items.values()].filter(o => o !== w), free = p => !others.some(o => p.x < o.x + o.w + GAP / 2 && o.x < p.x + w.w + GAP / 2 && p.y < o.y + o.h + GAP / 2 && o.y < p.y + w.h + GAP / 2), spots = [];
    const ys = [to.y, to.y + to.h - w.h, ...others.flatMap(o => [o.y + o.h + GAP, o.y - GAP - w.h])].filter(y => y > to.y - w.h && y < to.y + to.h), xs = [to.x, to.x + to.w - w.w, ...others.flatMap(o => [o.x + o.w + GAP, o.x - GAP - w.w])].filter(x => x > to.x - w.w && x < to.x + to.w);
    for (const y of ys) spots.push({ x: to.x + to.w + GAP, y }, { x: to.x - GAP - w.w, y }); for (const x of xs) spots.push({ x, y: to.y - GAP - w.h }, { x, y: to.y + to.h + GAP });
    const far = p => Math.hypot(p.x - was.x, p.y - was.y), best = spots.filter(free).sort((a, b) => far(a) - far(b))[0] || was; this.shift(w, best);
  }
  shift(w, p) { const dx = w.x - p.x, dy = w.y - p.y; w.x = Math.round(p.x); w.y = Math.round(p.y); this.place(w); this.drawLinks(); this.drawMap(); if (!calm()) w.el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.3,1)' }); }
  under(e, not) { const q = this.at(e); return [...this.items.values()].filter(w => w !== not && q.x > w.x - 14 && q.x < w.x + w.w + 14 && q.y > w.y - 14 && q.y < w.y + w.h + 14).sort((a, b) => b.z - a.z)[0] || null; }
  // Edges and centres that line up, and the usual gap beside a neighbour.
  snap(b, skip) {
    const tol = 7 / this.cam.k, near = [...this.items.values()].filter(w => !skip.has(w.id) && w.x < b.x + b.w + 1600 && b.x < w.x + w.w + 1600 && w.y < b.y + b.h + 1600 && b.y < w.y + w.h + 1600); let bx = null, by = null;
    const tryX = (v, line, w) => { const d = Math.abs(v - b.x); if (d < tol && (!bx || d < bx.d)) bx = { d, v, line, w }; }, tryY = (v, line, w) => { const d = Math.abs(v - b.y); if (d < tol && (!by || d < by.d)) by = { d, v, line, w }; };
    for (const w of near) { tryX(w.x, w.x, w); tryX(w.x + w.w - b.w, w.x + w.w, w); tryX(w.x + w.w / 2 - b.w / 2, w.x + w.w / 2, w); tryX(w.x + w.w + GAP, null, w); tryX(w.x - GAP - b.w, null, w); tryY(w.y, w.y, w); tryY(w.y + w.h - b.h, w.y + w.h, w); tryY(w.y + w.h / 2 - b.h / 2, w.y + w.h / 2, w); tryY(w.y + w.h + GAP, null, w); tryY(w.y - GAP - b.h, null, w); }
    const x = bx ? bx.v : b.x, y = by ? by.v : b.y, g = [];
    if (bx?.line != null) g.push(svg('line', { x1: bx.line, x2: bx.line, y1: Math.min(y, bx.w.y) - 16, y2: Math.max(y + b.h, bx.w.y + bx.w.h) + 16 }));
    if (by?.line != null) g.push(svg('line', { y1: by.line, y2: by.line, x1: Math.min(x, by.w.x) - 16, x2: Math.max(x + b.w, by.w.x + by.w.w) + 16 }));
    this.guides.replaceChildren(...g); return [x, y];
  }
  key(e) {
    if (e.defaultPrevented || !this.el.isConnected || document.querySelector('.voile,.pop,.palette')) return;
    if (e.key === 'Escape') { if (this.act) return this.cancel(); if (this.full) { e.preventDefault(); return this.leave(); } if (typing(e)) return e.target.blur(); return this.select([]); }
    if (typing(e)) return; const mod = e.metaKey || e.ctrlKey;
    if (e.key === ' ' && !e.target.closest?.('button,a')) { e.preventDefault(); if (!this.full) { this.space = true; this.el.classList.add('grab'); } return; }
    if (mod && e.key.toLowerCase() === 'a' && !this.full) { e.preventDefault(); return this.select([...this.items.keys()], { raise: false }); }
    if (mod || e.altKey) return; const one = this.sel.size === 1 ? [...this.sel][0] : null;
    if (e.key === 'f' && one) { e.preventDefault(); return this.full ? this.leave() : this.enter(one); }
    if (this.full) return;
    if (e.key === '1') return this.fit(); if (e.key === '0') return this.zoom(1 / this.cam.k); if (e.key === '+' || e.key === '=') return this.zoom(1.25); if (e.key === '-') return this.zoom(0.8);
    if (e.key === 'Enter' && one) { e.preventDefault(); this.items.get(one).view.focus?.(); return; }
    if (!this.edit || !this.sel.size) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return this.on.close([...this.sel]); }
    const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (m) { e.preventDefault(); const s = e.shiftKey ? 48 : 8; for (const id of this.sel) { const w = this.items.get(id); w.x += m[0] * s; w.y += m[1] * s; this.place(w); } this.drawLinks(); this.changed([...this.sel]); }
  }
}
