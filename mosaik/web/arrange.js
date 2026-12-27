// Where each window goes when the canvas is tidied. Pure: windows and links in, positions out.
//
// First the plain layout (rows): chats on top, each with what is linked to it on its right; discussions
// below, each with its own on its right. When a link of it would pass behind a window or cross another
// link, the windows linked together are placed one by one instead (search), where their links stay in
// sight. Some canvases have no perfect answer: the one that hides the least is kept.
export const GAP = 48;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** The curve drawn between two windows: start, two handles, end. Null when they overlap. */
export function route(a, b) {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2, gx = Math.max(a.x - b.x - b.w, b.x - a.x - a.w), gy = Math.max(a.y - b.y - b.h, b.y - a.y - a.h);
  if (gx <= 0 && gy <= 0 && a.w && b.w) return null;
  // Several links on one side spread along it instead of meeting in a point.
  const slide = (c, half, o) => c + clamp((o - c) * 0.32, -half + 26, half - 26);
  if (gy >= Math.min(gx, 40)) { const s = Math.sign(by - ay) || 1, x1 = a.w < b.w ? ax : slide(ax, a.w / 2, bx), x2 = b.w <= a.w ? bx : slide(bx, b.w / 2, ax), y1 = ay + s * a.h / 2, y2 = by - s * b.h / 2, d = clamp(Math.abs(y2 - y1) * 0.5, 14, 220); return [x1, y1, x1, y1 + s * d, x2, y2 - s * d, x2, y2]; }
  const s = Math.sign(bx - ax) || 1, y1 = a.h < b.h ? ay : slide(ay, a.h / 2, by), y2 = b.h <= a.h ? by : slide(by, b.h / 2, ay), x1 = ax + s * a.w / 2, x2 = bx - s * b.w / 2, d = clamp(Math.abs(x2 - x1) * 0.5, 14, 220);
  return [x1, y1, x1 + s * d, y1, x2 - s * d, y2, x2, y2];
}
const WIDE = GAP * 1.75, STRETCH = GAP * 3.5;

/** Reading order: rows from top to bottom, and from left to right in a row, even when it is not quite straight. */
function reading(list) {
  const out = []; let band = [];
  const close = () => { out.push(...band.sort((a, b) => a.x - b.x || a.y - b.y)); band = []; };
  for (const w of [...list].sort((a, b) => a.y - b.y || a.x - b.x)) { if (band.length && w.y > band[0].y + band[0].h / 2) close(); band.push(w); }
  close(); return out;
}

/** The plain layout. @returns {Map<object, [number, number]>} */
function rows(all, links) {
  const to = new Map(), chats = reading(all.filter(w => w.kind === 'chat')), talks = reading(all.filter(w => w.kind === 'discussion')), made = reading(all.filter(w => w.kind === 'preview' || w.kind === 'note'));
  const linked = (a, b) => links.some(l => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id));
  const chatsOf = new Map(made.map(m => [m, chats.filter(c => linked(m, c))])), talksOf = new Map(made.map(m => [m, talks.filter(d => linked(m, d))]));

  // Each window, then the column of what goes with it. Two that share something become neighbours.
  const units = (hosts, of, mine) => {
    const left = [...hosts], out = [], taken = new Set(); let next = null;
    while (left.length) {
      const host = next || left[0]; left.splice(left.indexOf(host), 1);
      const own = mine.filter(m => !taken.has(m) && of.get(m).includes(host)); own.forEach(m => taken.add(m));
      next = left.find(o => own.some(m => of.get(m).includes(o))) || null;
      // What is also linked to a discussion goes last: nearest to it.
      if (hosts === chats) own.sort((a, b) => !!talksOf.get(a).length - !!talksOf.get(b).length);
      const cols = []; for (const m of own) { const c = cols.at(-1); if (c && c.h + GAP + m.h <= Math.max(host.h * 1.5, 900)) { c.list.push(m); c.h += GAP + m.h; c.w = Math.max(c.w, m.w); } else cols.push({ list: [m], w: m.w, h: m.h }); }
      out.push({ host, cols });
    }
    return out;
  };
  // Puts the units side by side from x = 0. Returns the width and the height taken.
  const row = (list, y, target = 0) => {
    const cells = list.flatMap(u => [{ list: [u.host], w: u.host.w, h: u.host.h }, ...u.cols.map(c => ({ ...c, side: true }))]);
    const gaps = cells.slice(1).map((c, i) => (c.side || cells[i].side ? WIDE : GAP)), sum = a => a.reduce((n, v) => n + v, 0), wide = sum(cells.map(c => c.w));
    // A little narrower than the discussion below: opened up to end on the same edge.
    const even = gaps.length ? (target - wide) / gaps.length : 0, spread = even >= Math.max(...gaps) && even <= STRETCH;
    let x = 0; cells.forEach((c, i) => { let yy = y; for (const w of c.list) { to.set(w, [x, yy]); yy += w.h + GAP; } x += c.w + (i < gaps.length ? (spread ? even : gaps[i]) : 0); });
    return [x, Math.max(...cells.map(c => c.h))];
  };

  const above = made.filter(m => chatsOf.get(m).length > 2), beside = made.filter(m => chatsOf.get(m).length && !above.includes(m)), below = made.filter(m => !chatsOf.get(m).length && talksOf.get(m).length), rest = made.filter(m => !chatsOf.get(m).length && !talksOf.get(m).length);
  const top = units(chats, chatsOf, beside), size = u => 1 + u.cols.length, total = top.reduce((n, u) => n + size(u), 0), per = total <= 8 ? 8 : Math.ceil(Math.sqrt(total * 2.4));
  const lines = []; let used = Infinity; for (const u of top) { if (used + size(u) > per) { lines.push([]); used = 0; } lines.at(-1).push(u); used += size(u); }
  let y = 0, right = 0;
  for (const r of lines) { const [w, hh] = row(r, y, lines.length === 1 && talks.length ? talks[0].w : 0); right = Math.max(right, w); y += hh + GAP; }
  if (above.length) {
    let x = -Infinity, off = 0; const mid = m => { const c = chatsOf.get(m).map(o => to.get(o)[0] + o.w / 2); return c.reduce((n, v) => n + v, 0) / c.length; };
    above.sort((a, b) => mid(a) - mid(b)); const at = above.map(m => { const want = mid(m) - m.w / 2, l = Math.max(want, x); x = l + m.w + GAP; off += want - l; return l; });
    above.forEach((m, i) => to.set(m, [at[i] + off / above.length, -WIDE - m.h]));
  }
  const floor = chats.length ? y + WIDE - GAP : 0;
  if (talks.length) {
    const group = units(talks, talksOf, below), [w] = row(group, floor), shift = Math.max(0, (right - w) / 2);
    for (const u of group) for (const o of [u.host, ...u.cols.flatMap(c => c.list)]) to.get(o)[0] += shift;
    right = Math.max(right, shift + w);
  }
  // What is linked to nothing: in columns on the far right.
  const start = talks.length ? floor : 0, tall = Math.max(900, ...talks.map(w => w.h)); let x = right ? right + WIDE : 0, col = 0, yy = start;
  for (const w of rest) { if (yy > start && yy + w.h > start + tall) { x += col + GAP; yy = start; col = 0; } to.set(w, [x, yy]); yy += w.h + GAP; col = Math.max(col, w.w); }
  return to;
}

// ---- what a layout hides ----
const STEPS = 14, NEAR = 10;
/** The same curve as points, with its box. */
function trace(a, b) {
  const c = route(a, b); if (!c) return null; const p = []; let l = Infinity, t = Infinity, r = -Infinity, d = -Infinity;
  for (let i = 0; i <= STEPS; i++) { const k = i / STEPS, m = 1 - k, q0 = m * m * m, q1 = 3 * m * m * k, q2 = 3 * m * k * k, q3 = k * k * k, x = q0 * c[0] + q1 * c[2] + q2 * c[4] + q3 * c[6], y = q0 * c[1] + q1 * c[3] + q2 * c[5] + q3 * c[7]; p.push(x, y); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); d = Math.max(d, y); }
  return { p, l, t, r, d };
}
/** Does the curve pass behind (or graze) this window? */
function behind(c, w) {
  const l = w.x - NEAR, t = w.y - NEAR, r = w.x + w.w + NEAR, d = w.y + w.h + NEAR; if (c.r <= l || c.l >= r || c.d <= t || c.t >= d) return false;
  for (let i = 0; i < c.p.length - 2; i += 2) {
    const x = c.p[i], y = c.p[i + 1], dx = c.p[i + 2] - x, dy = c.p[i + 3] - y; let a = 0, b = 1, out = false;
    for (const [q, v] of [[-dx, x - l], [dx, r - x], [-dy, y - t], [dy, d - y]]) { if (!q) { if (v <= 0) out = true; } else if (q < 0) a = Math.max(a, v / q); else b = Math.min(b, v / q); }
    if (!out && a < b) return true;
  }
  return false;
}
function crossing(c, o) {
  if (c.r <= o.l || o.r <= c.l || c.d <= o.t || o.d <= c.t) return false; const p = c.p, q = o.p, side = (ax, ay, bx, by, x, y) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  for (let i = 0; i < p.length - 2; i += 2) for (let j = 0; j < q.length - 2; j += 2) if (side(p[i], p[i + 1], p[i + 2], p[i + 3], q[j], q[j + 1]) * side(p[i], p[i + 1], p[i + 2], p[i + 3], q[j + 2], q[j + 3]) < 0 && side(q[j], q[j + 1], q[j + 2], q[j + 3], p[i], p[i + 1]) * side(q[j], q[j + 1], q[j + 2], q[j + 3], p[i + 2], p[i + 3]) < 0) return true;
  return false;
}
const HIDDEN = 1e6, CROSSED = 1e5;
/** What a layout hides: a link behind a window counts far more than two links crossing. 0 = nothing. */
export function faults(to, links) {
  const at = new Map([...to].map(([w, [x, y]]) => [w.id, { x, y, w: w.w, h: w.h }])), done = [], seen = new Set(); let n = 0;
  for (const l of links) {
    const pair = [l.a, l.b].sort().join(' '); if (seen.has(pair)) continue; seen.add(pair);
    const a = at.get(l.a), b = at.get(l.b); if (!a || !b || a === b) continue; const c = trace(a, b); if (!c) { n += HIDDEN; continue; }
    for (const w of at.values()) if (w !== a && w !== b && behind(c, w)) n += HIDDEN;
    for (const o of done) if (crossing(c, o)) n += CROSSED; done.push(c);
  }
  return n;
}

// ---- windows linked together, placed one by one ----
const EFFORT = 30000;   // work done at most, all tries together: a count, not a clock, so the same canvas always gives the same result
function search(group, links) {
  const near = new Map(group.map(w => [w.id, []])); for (const l of links) { near.get(l.a).push(l.b); near.get(l.b).push(l.a); }
  const kind = new Map(group.map(w => [w.id, w.kind])), size = [...group].sort((a, b) => near.get(b.id).length - near.get(a.id).length || b.w * b.h - a.w * a.h);
  let effort = EFFORT;
  const boxOf = l => { let x = Infinity, y = Infinity, r = -Infinity, d = -Infinity; for (const w of l) { x = Math.min(x, w.x); y = Math.min(y, w.y); r = Math.max(r, w.x + w.w); d = Math.max(d, w.y + w.h); } return [x, y, r, d]; };
  // Two linked windows side by side start at the same height; one above the other, they share an edge.
  const askew = (a, b) => (a.x + a.w <= b.x || b.x + b.w <= a.x ? (Math.abs(a.y - b.y) > 1 ? 160 : 0) : Math.abs(a.x - b.x) > 1 && Math.abs(a.x + a.w - b.x - b.w) > 1 ? 160 : 0);
  const gapOf = (a, b) => askew(a, b) + Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w) + Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h) + 0.25 * (Math.abs(a.x + a.w / 2 - b.x - b.w / 2) + Math.abs(a.y + a.h / 2 - b.y - b.h / 2));
  // The best free place for a window among those already there: beside, above or below one of them, in line with one of them.
  const put = (w, on) => {
    const list = [...on.values()], mine = near.get(w.id).filter(id => on.has(id)), [bx, by, br, bd] = boxOf(list), hosts = mine.length ? mine.map(id => on.get(id)) : list;
    const drawn = []; for (const l of links) if (on.has(l.a) && on.has(l.b)) { const c = trace(on.get(l.a), on.get(l.b)); if (c) drawn.push(c); }
    const slots = (from, x, side) => { const s = new Set(); for (const o of from) { const n = side ? w.w : w.h, m = side ? o.w : o.h, v = o[x]; s.add(v).add(v + m - n).add(Math.round(v + (m - n) / 2)).add(v + m + WIDE).add(v - WIDE - n); } return s; };
    const small = list.length < 9, xs = slots(small ? list : hosts, 'x', true), ys = slots(small ? list : hosts, 'y', false), spots = [];
    if (!small) { xs.add(bx - WIDE - w.w).add(br + WIDE); ys.add(by - WIDE - w.h).add(bd + WIDE); }
    for (const x of xs) for (const y of ys) {
      const s = { id: w.id, x, y, w: w.w, h: w.h }; if (list.some(o => x < o.x + o.w + GAP && o.x < x + w.w + GAP && y < o.y + o.h + GAP && o.y < y + w.h + GAP)) continue;
      const W = Math.max(br, x + w.w) - Math.min(bx, x), H = Math.max(bd, y + w.h) - Math.min(by, y); let cost = 0.35 * (Math.max(W, H * 1.6) + Math.max(H, W / 2.6));
      for (const o of hosts) { cost += gapOf(s, o) / (mine.length ? 1 : hosts.length); const up = kind.get(w.id) === 'discussion' ? o : kind.get(o.id) === 'discussion' ? s : null; if (up) { const low = up === o ? s : o; if (kind.get(up.id) === 'chat' && up.y > low.y) cost += 300; } }
      spots.push([cost, s]);
    }
    effort -= xs.size * ys.size / 40; spots.sort((a, b) => a[0] - b[0]); let best = null, least = Infinity;
    for (const [cost, s] of spots) {
      if (cost >= least) break; effort -= 1 + drawn.length / 8; let sum = cost; for (const c of drawn) if (behind(c, s)) sum += HIDDEN;
      const own = []; for (const id of mine) { if (sum >= least) break; const c = trace(s, on.get(id)); if (!c) { sum += HIDDEN; continue; } for (const o of list) if (o.id !== id && behind(c, o)) sum += HIDDEN; for (const o of drawn) if (crossing(c, o)) sum += CROSSED; own.push(c); }
      if (sum < least) { least = sum; best = s; }
    }
    on.set(w.id, best); return least;
  };
  const weigh = on => {
    effort -= links.length * (links.length + on.size) / 30;
    const l = [...on.values()], [x, y, r, d] = boxOf(l), W = r - x, H = d - y; let n = faults(new Map(l.map(s => [s, [s.x, s.y]])), links) + 0.35 * (Math.max(W, H * 1.6) + Math.max(H, W / 2.6));
    for (const k of links) { const a = on.get(k.a), b = on.get(k.b); n += gapOf(a, b); for (const [u, v] of [[a, b], [b, a]]) if (kind.get(u.id) === 'chat' && kind.get(v.id) === 'discussion' && u.y > v.y) n += 300; }
    return n;
  };
  let best = null, least = Infinity, seed = 11; const dice = k => (seed = (seed * 48271) % 2147483647) % k;
  for (let turn = 0; turn < 40 && (effort > 0 || !best); turn++) {
    // Another window first each time, then its neighbours, the most linked ones before the others.
    const root = size[turn % size.length], on = new Map([[root.id, { id: root.id, x: 0, y: 0, w: root.w, h: root.h }]]), left = size.filter(w => w !== root);
    while (left.length) { const open = left.filter(w => near.get(w.id).some(id => on.has(id))), w = turn < size.length ? open[0] : open[dice(open.length)]; left.splice(left.indexOf(w), 1); put(w, on); }
    let now = weigh(on);
    // Then each window is taken out and put back where it is now best, until nothing gets better.
    for (let pass = 0; pass < 6 && effort > 0; pass++) {
      const was = now; for (const w of size) { if (effort <= 0) break; const old = on.get(w.id); on.delete(w.id); put(w, on); const n = weigh(on); if (n < now - 0.5) now = n; else on.set(w.id, old); } if (now >= was) break;
    }
    if (now < least) { least = now; best = on; }
    if (least < CROSSED && turn >= Math.min(size.length, 10) - 1) break;
  }
  const [x, y] = boxOf([...best.values()]); return new Map(group.map(w => { const s = best.get(w.id); return [w, [s.x - x, s.y - y]]; }));
}

/** Tidied until tidying again would move nothing. @returns {Map<object, [number, number]>} */
export function arrange(all, links) {
  let now = all, to = null;
  for (let i = 0; i < 4; i++) {
    const next = [...once(now, links)], byId = new Map(next.map(([w, [x, y]]) => [w.id, [Math.round(x), Math.round(y)]])), still = now.every(w => w.x === byId.get(w.id)[0] && w.y === byId.get(w.id)[1]);
    to = byId; if (still) break; now = all.map(w => ({ id: w.id, kind: w.kind, w: w.w, h: w.h, x: byId.get(w.id)[0], y: byId.get(w.id)[1] }));
  }
  return new Map(all.map(w => [w, to.get(w.id)]));
}
function once(all, given) {
  const byId = new Map(all.map(w => [w.id, w])), links = [], seen = new Set();
  for (const l of given) { const k = [l.a, l.b].sort().join(' '); if (l.a !== l.b && byId.has(l.a) && byId.has(l.b) && !seen.has(k)) { seen.add(k); links.push({ a: l.a, b: l.b }); } }
  const plain = rows(all, links); if (!faults(plain, links)) return plain;
  // Each set of windows linked together on its own; the ones linked to nothing, together at the end.
  const root = new Map(all.map(w => [w.id, w.id])), top = id => { while (root.get(id) !== id) id = root.get(id); return id; }; for (const l of links) root.set(top(l.a), top(l.b));
  const groups = new Map(); for (const w of all) { const k = links.some(l => l.a === w.id || l.b === w.id) ? top(w.id) : ''; groups.set(k, [...(groups.get(k) || []), w]); }
  const alone = groups.get(''); groups.delete('');
  const parts = [...groups.values()].map(g => { const own = links.filter(l => g.some(w => w.id === l.a)), first = rows(g, own), n = faults(first, own); if (!n) return first; const other = search(g, own); return faults(other, own) <= n ? other : first; });
  if (alone) parts.push(rows(alone, []));
  const boxes = parts.map(p => { const e = [...p], x = Math.min(...e.map(([, a]) => a[0])), y = Math.min(...e.map(([, a]) => a[1])); return { e, x, y, w: Math.max(...e.map(([w, a]) => a[0] + w.w)) - x, h: Math.max(...e.map(([w, a]) => a[1] + w.h)) - y }; });
  const wide = Math.max(...boxes.map(b => b.w), Math.sqrt(boxes.reduce((n, b) => n + b.w * b.h, 0) * 1.8)), to = new Map(); let x = 0, y = 0, tall = 0;
  for (const b of boxes) { if (x && x + b.w > wide) { x = 0; y += tall + WIDE; tall = 0; } for (const [w, [px, py]] of b.e) to.set(w, [x + px - b.x, y + py - b.y]); x += b.w + WIDE * 1.5; tall = Math.max(tall, b.h); }
  return to;
}
