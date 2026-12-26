// Where each window goes when the canvas is tidied. Pure: windows and links in, positions out.
//
// Chats on top, each with what is linked to it on its right; discussions below, each with its own on
// its right. What two neighbours share stands between them; what three chats or more share stands above
// them. So a link goes from a window to the one beside or below it, not behind a third one.
export const GAP = 48;
const WIDE = GAP * 1.75, STRETCH = GAP * 3.5;

/** Reading order: rows from top to bottom, and from left to right in a row, even when it is not quite straight. */
function reading(list) {
  const out = []; let band = [];
  const close = () => { out.push(...band.sort((a, b) => a.x - b.x || a.y - b.y)); band = []; };
  for (const w of [...list].sort((a, b) => a.y - b.y || a.x - b.x)) { if (band.length && w.y > band[0].y + band[0].h / 2) close(); band.push(w); }
  close(); return out;
}

/** @returns {Map<object, [number, number]>} */
export function arrange(all, links) {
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
  const rows = []; let used = Infinity; for (const u of top) { if (used + size(u) > per) { rows.push([]); used = 0; } rows.at(-1).push(u); used += size(u); }
  let y = 0, right = 0;
  for (const r of rows) { const [w, hh] = row(r, y, rows.length === 1 && talks.length ? talks[0].w : 0); right = Math.max(right, w); y += hh + GAP; }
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
