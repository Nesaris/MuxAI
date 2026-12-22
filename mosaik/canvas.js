// Projects, canvases, windows and links: who may see them, and every change.
import { ErreurHttp } from './core/index.js';
import { newId, transaction } from './db.js';

export const SIZES = { chat: [380, 514], discussion: [860, 700], preview: [720, 520], note: [380, 420] };
export const GAP = 48;
export const LIMIT = { windows: 200, canvases: 500, members: 8, crew: 12 };
const KEEP_DELETED_MS = 24 * 3600e3;
const round = n => Math.round(n * 10) / 10;

/** A note the linked AIs must follow: written by a person, unless it was set otherwise. */
export const isGuide = w => w.kind === 'note' && (w.data.guide ?? !w.data.from);

export class Canvases {
  constructor({ store }) { this.store = store; this.q = store.q.bind(store); }

  // ---- access ----
  // A private canvas belongs to its owner. A shared one is open to everybody
  // here: members edit it, readers look. One whose owner left stays shared.
  right(session, canvas) {
    if (!canvas) return null;
    const role = session.compteLigne.role;
    if (canvas.owner === session.compte) return role === 'lecture' ? 'view' : 'edit';
    if (!canvas.shared) return null;
    return role === 'lecture' ? 'view' : 'edit';
  }
  canvas(session, id, need = 'view') {
    const c = this.q('SELECT * FROM canvases WHERE id = ?').get(id);
    const r = this.right(session, c);
    if (!r) throw new ErreurHttp(404, 'Canvas not found.');
    if (need !== 'view' && r !== 'edit') throw new ErreurHttp(403, 'This canvas is read-only for you.');
    if (need === 'own' && c.owner !== session.compte && !(c.owner === null && session.compteLigne.role === 'admin')) throw new ErreurHttp(403, 'Only its owner can do that.');
    return c;
  }
  window(session, id, need = 'view', deleted = false) {
    const w = this.q('SELECT * FROM windows WHERE id = ?').get(id);
    if (!w || (!deleted && w.deleted)) throw new ErreurHttp(404, 'Window not found.');
    return { w: this.shape(w), canvas: this.canvas(session, w.canvas, need) };
  }

  // ---- reading ----
  summary(c, session) {
    const windows = this.q('SELECT kind, x, y, w, h, z, data FROM windows WHERE canvas = ? AND deleted IS NULL ORDER BY z').all(c.id)
      .map(w => ({ kind: w.kind, x: w.x, y: w.y, w: w.w, h: w.h, color: JSON.parse(w.data).color ?? 0 }));
    return { ...this.meta(c, session), windows };
  }
  meta(c, session) { return { id: c.id, title: c.title, shared: !!c.shared, project: c.owner === session.compte ? c.project : null, mine: c.owner === session.compte, edit: this.right(session, c) === 'edit', owner: c.owner === session.compte ? null : this.nameOf(c.owner), created: c.created, updated: c.updated }; }
  nameOf(account) { return account ? this.q('SELECT identifiant FROM socle_comptes WHERE id = ?').get(account)?.identifiant || null : null; }
  list(session) {
    return this.q('SELECT * FROM canvases WHERE owner = ? OR shared = 1 ORDER BY updated DESC').all(session.compte).map(c => this.summary(c, session));
  }
  projects(session) { return this.q('SELECT id, name FROM projects WHERE owner = ? ORDER BY created').all(session.compte); }
  shape(w) { return { id: w.id, canvas: w.canvas, kind: w.kind, title: w.title, x: w.x, y: w.y, w: w.w, h: w.h, z: w.z, data: typeof w.data === 'string' ? JSON.parse(w.data) : w.data, created: w.created }; }
  windows(canvas) { return this.q('SELECT * FROM windows WHERE canvas = ? AND deleted IS NULL ORDER BY created, rowid').all(canvas).map(w => this.shape(w)); }
  links(canvas) {
    return this.q(`SELECT l.id, l.a, l.b FROM links l JOIN windows a ON a.id = l.a JOIN windows b ON b.id = l.b
      WHERE l.canvas = ? AND a.deleted IS NULL AND b.deleted IS NULL`).all(canvas).map(l => ({ ...l }));
  }
  neighbours(id) {
    return this.q(`SELECT w.* FROM links l JOIN windows w ON w.id = CASE WHEN l.a = ?1 THEN l.b ELSE l.a END
      WHERE (l.a = ?1 OR l.b = ?1) AND w.deleted IS NULL ORDER BY w.created`).all(id).map(w => this.shape(w));
  }

  // ---- canvases ----
  touch(id) { this.q('UPDATE canvases SET updated = ? WHERE id = ?').run(Date.now(), id); }
  create(session, { title, project = null }) {
    if (this.q('SELECT count(*) AS n FROM canvases WHERE owner = ?').get(session.compte).n >= LIMIT.canvases) throw new ErreurHttp(409, 'Too many canvases: delete a few first.');
    if (project) this.project(session, project);
    const id = newId(), t = Date.now();
    this.q('INSERT INTO canvases (id, owner, title, project, created, updated) VALUES (?,?,?,?,?,?)').run(id, session.compte, title, project, t, t);
    return this.q('SELECT * FROM canvases WHERE id = ?').get(id);
  }
  update(session, id, { title, shared, project }) {
    const c = this.canvas(session, id, title !== undefined && shared === undefined && project === undefined ? 'edit' : 'own');
    if (project) this.project(session, project);
    this.q('UPDATE canvases SET title = ?, shared = ?, project = ?, updated = ? WHERE id = ?')
      .run(title ?? c.title, shared === undefined ? c.shared : shared ? 1 : 0, project === undefined ? c.project : project || null, Date.now(), id);
    return this.q('SELECT * FROM canvases WHERE id = ?').get(id);
  }
  remove(session, id) { const c = this.canvas(session, id, 'own'); this.q('DELETE FROM canvases WHERE id = ?').run(id); return c; }

  duplicate(session, id, title) {
    const from = this.canvas(session, id);
    return transaction(this.store.db, () => {
      const to = this.create(session, { title });
      const ids = new Map(), versions = new Map(), people = new Map();
      const windows = this.windows(from.id);
      for (const w of windows) ids.set(w.id, newId());
      for (const w of windows) {
        const data = structuredClone(w.data);
        for (const m of data.members || []) if (m.window) m.window = ids.get(m.window);
        const crew = this.crew(w.id); for (const a of crew) people.set(a.id, newId());
        this.q('INSERT INTO windows (id, canvas, kind, title, x, y, w, h, z, data, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(ids.get(w.id), to.id, w.kind, w.title, w.x, w.y, w.w, w.h, w.z, JSON.stringify(data), w.created);
        for (const a of crew) this.addCrew(ids.get(w.id), { ...a, id: people.get(a.id), parent: people.get(a.parent) || a.parent });
        for (const v of this.q('SELECT * FROM versions WHERE win = ? ORDER BY n').all(w.id)) {
          const vid = newId(); versions.set(v.id, vid);
          this.q('INSERT INTO versions (id, win, n, content, size, author, state, created) VALUES (?,?,?,?,?,?,?,?)').run(vid, ids.get(w.id), v.n, this.store.seal('versions', vid, this.store.open('versions', v.id, v.content)), v.size, v.author, v.state === 'running' ? 'stopped' : v.state, v.created);
        }
      }
      for (const w of windows) for (const m of this.q('SELECT * FROM messages WHERE win = ? ORDER BY seq').all(w.id)) {
        const mid = newId();
        const text = this.store.open('messages', m.id, m.content).replace(/\[\[window:([\w-]{12}):([\w-]{12})\]\]/g, (all, a, b) => ids.has(a) && versions.has(b) ? `[[window:${ids.get(a)}:${versions.get(b)}]]` : all)
          .replace(/\[\[agent:([\w-]{12})\]\]/g, (all, a) => people.has(a) ? `[[agent:${people.get(a)}]]` : all);
        this.q('INSERT INTO messages (id, win, role, author, member, name, model, turn, content, state, error, tokens_in, tokens_out, ms, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(mid, ids.get(w.id), m.role, m.author, people.get(m.member) || m.member, m.name, m.model, m.turn, this.store.seal('messages', mid, text), m.state === 'running' ? 'stopped' : m.state, m.error, m.tokens_in, m.tokens_out, m.ms, m.created);
      }
      for (const l of this.links(from.id)) this.q('INSERT INTO links (id, canvas, a, b) VALUES (?,?,?,?)').run(newId(), to.id, ids.get(l.a), ids.get(l.b));
      return to;
    });
  }

  // ---- projects ----
  project(session, id) { const p = this.q('SELECT * FROM projects WHERE id = ? AND owner = ?').get(id, session.compte); if (!p) throw new ErreurHttp(404, 'Project not found.'); return p; }
  addProject(session, name) { const id = newId(); this.q('INSERT INTO projects (id, owner, name, created) VALUES (?,?,?,?)').run(id, session.compte, name, Date.now()); return { id, name }; }

  // ---- windows ----
  add(canvas, { kind, title, x, y, w, h, data = {} }) {
    if (this.q('SELECT count(*) AS n FROM windows WHERE canvas = ? AND deleted IS NULL').get(canvas).n >= LIMIT.windows) throw new ErreurHttp(409, 'This canvas is full: close a few windows first.');
    const id = newId(), [dw, dh] = SIZES[kind];
    const z = (this.q('SELECT max(z) AS z FROM windows WHERE canvas = ?').get(canvas).z || 0) + 1;
    this.q('INSERT INTO windows (id, canvas, kind, title, x, y, w, h, z, data, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, canvas, kind, title, round(x), round(y), w || dw, h || dh, z, JSON.stringify(data), Date.now());
    this.touch(canvas);
    return this.get(id);
  }
  get(id) { const w = this.q('SELECT * FROM windows WHERE id = ?').get(id); return w ? this.shape(w) : null; }
  setData(id, data) { this.q('UPDATE windows SET data = ? WHERE id = ?').run(JSON.stringify(data), id); }
  rename(id, title) { this.q('UPDATE windows SET title = ? WHERE id = ?').run(title, id); }
  layout(canvas, items) {
    const set = this.q('UPDATE windows SET x = ?, y = ?, w = ?, h = ?, z = ? WHERE id = ? AND canvas = ? AND deleted IS NULL');
    transaction(this.store.db, () => { for (const i of items) set.run(round(i.x), round(i.y), round(i.w), round(i.h), i.z, i.id, canvas); this.touch(canvas); });
  }
  close(id) { this.q('UPDATE windows SET deleted = ? WHERE id = ?').run(Date.now(), id); }
  restore(id) { this.q('UPDATE windows SET deleted = NULL WHERE id = ?').run(id); }
  purge() { return this.q('DELETE FROM windows WHERE deleted IS NOT NULL AND deleted < ?').run(Date.now() - KEEP_DELETED_MS).changes; }

  link(canvas, a, b) {
    if (a === b) throw new ErreurHttp(400, 'A window cannot be linked to itself.');
    const old = this.q('SELECT id, a, b FROM links WHERE (a = ?1 AND b = ?2) OR (a = ?2 AND b = ?1)').get(a, b);
    if (old) return { ...old };
    const id = newId();
    this.q('INSERT INTO links (id, canvas, a, b) VALUES (?,?,?,?)').run(id, canvas, a, b);
    return { id, a, b };
  }

  // The nearest free spot beside a window: right of it, then rings around.
  place(canvas, near, [w, h]) {
    const all = this.windows(canvas);
    const free = (x, y) => all.every(o => x + w + GAP * 0.6 <= o.x || o.x + o.w + GAP * 0.6 <= x || y + h + GAP * 0.6 <= o.y || o.y + o.h + GAP * 0.6 <= y);
    if (!near) return all.length ? { x: Math.max(...all.map(o => o.x + o.w)) + GAP, y: Math.min(...all.map(o => o.y)) } : { x: 0, y: 0 };
    const candidates = [];
    const xs = new Set([near.x + near.w + GAP, near.x - w - GAP, near.x]), ys = new Set([near.y, near.y + near.h + GAP, near.y - h - GAP]);
    for (const o of all) { xs.add(o.x + o.w + GAP); xs.add(o.x - w - GAP); xs.add(o.x); ys.add(o.y + o.h + GAP); ys.add(o.y - h - GAP); ys.add(o.y); }
    const cx = near.x + near.w / 2, cy = near.y + near.h / 2;
    for (const x of xs) for (const y of ys) if (free(x, y)) {
      const dx = x + w / 2 - cx, dy = y + h / 2 - cy;
      candidates.push({ x, y, cost: Math.hypot(dx, dy * 1.25) + (dx < 0 ? 260 : 0) + (dy < -near.h / 2 ? 200 : 0) + (y === near.y && dx > 0 ? -160 : 0) });
    }
    candidates.sort((a, b) => a.cost - b.cost);
    return candidates[0] || { x: near.x + near.w + GAP, y: near.y };
  }

  // ---- the agents a team created in a discussion ----
  crewOf(a) { return { id: a.id, parent: a.parent, name: a.name, color: a.color, ai: a.ai, model: a.model, brief: this.store.open('crew', a.id, a.brief) }; }
  crew(win) { return this.q('SELECT * FROM crew WHERE win = ? ORDER BY created, rowid').all(win).map(a => this.crewOf(a)); }
  addCrew(win, { id = newId(), parent, name, color = 0, ai, model, brief = '' }) {
    this.q('INSERT INTO crew (id, win, parent, name, color, ai, model, brief, created) VALUES (?,?,?,?,?,?,?,?,?)').run(id, win, parent, name, color, ai, model, this.store.seal('crew', id, brief), Date.now());
    return { id, parent, name, color, ai, model, brief };
  }
  briefCrew(id, brief) { this.q('UPDATE crew SET brief = ? WHERE id = ?').run(this.store.seal('crew', id, brief), id); }
  setCrew(win, id, { ai, model }) { return this.q('UPDATE crew SET ai = ?, model = ? WHERE id = ? AND win = ?').run(ai, model, id, win).changes > 0; }
  /** Those it had created report to the one above. */
  removeCrew(win, id) {
    const a = this.q('SELECT parent FROM crew WHERE id = ? AND win = ?').get(id, win);
    if (!a) return false;
    transaction(this.store.db, () => { this.q('UPDATE crew SET parent = ? WHERE win = ? AND parent = ?').run(a.parent, win, id); this.q('DELETE FROM crew WHERE id = ?').run(id); });
    return true;
  }
  /** Who leads, and which participants were given work. */
  setTeam(win, team) { const w = this.get(win); if (!w) return; const data = { ...w.data, team }; if (!team) delete data.team; this.setData(win, data); }
  clearCrew(win) { this.q('DELETE FROM crew WHERE win = ?').run(win); this.setTeam(win, null); }

  // ---- versions of a preview or a note ----
  versions(win) { return this.q('SELECT id, n, size, author, state, created FROM versions WHERE win = ? ORDER BY n').all(win).map(v => ({ ...v })); }
  version(id) { const v = this.q('SELECT * FROM versions WHERE id = ?').get(id); return v ? { ...v, content: this.store.open('versions', v.id, v.content) } : null; }
  latest(win) { const v = this.q('SELECT id FROM versions WHERE win = ? ORDER BY n DESC LIMIT 1').get(win); return v ? this.version(v.id) : null; }
  addVersion(win, { content, author = '', state = 'done' }) {
    const id = newId(), n = (this.q('SELECT max(n) AS n FROM versions WHERE win = ?').get(win).n || 0) + 1;
    this.q('INSERT INTO versions (id, win, n, content, size, author, state, created) VALUES (?,?,?,?,?,?,?,?)').run(id, win, n, this.store.seal('versions', id, content), content.length, author, state, Date.now());
    // The last hundred are kept: enough to go back, bounded on disk.
    this.q('DELETE FROM versions WHERE win = ? AND n <= ?').run(win, n - 100);
    return { id, n, size: content.length, author, state, created: Date.now() };
  }
  writeVersion(id, content, state) { this.q('UPDATE versions SET content = ?, size = ?, state = ? WHERE id = ?').run(this.store.seal('versions', id, content), content.length, state, id); }

  // ---- messages ----
  messages(win, { before = Number.MAX_SAFE_INTEGER, limit = 200 } = {}) {
    return this.q('SELECT * FROM messages WHERE win = ? AND seq < ? ORDER BY seq DESC LIMIT ?').all(win, before, limit).reverse().map(m => this.message(m));
  }
  message(m) {
    return { seq: m.seq, id: m.id, window: m.win, role: m.role, by: m.role === 'user' ? m.name : undefined, member: m.member || undefined, name: m.name, model: m.model, turn: m.turn,
      content: this.store.open('messages', m.id, m.content), state: m.state, error: m.error || undefined, tokens: m.tokens_out || undefined, tokensIn: m.tokens_in || undefined, ms: m.ms || undefined, created: m.created };
  }
  addMessage(win, { role, author = null, member = null, name = '', model = '', turn, content = '', state = 'done' }) {
    const id = newId();
    this.q('INSERT INTO messages (id, win, role, author, member, name, model, turn, content, state, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, win, role, author, member, name, model, turn, this.store.seal('messages', id, content), state, Date.now());
    return this.message(this.q('SELECT * FROM messages WHERE id = ?').get(id));
  }
  writeMessage(id, content, { state = 'running', error = null, usage = null, ms = null } = {}) {
    this.q('UPDATE messages SET content = ?, state = ?, error = ?, tokens_in = coalesce(?, tokens_in), tokens_out = coalesce(?, tokens_out), ms = ? WHERE id = ?').run(this.store.seal('messages', id, content), state, error, usage?.in ?? null, usage?.out ?? null, ms, id);
  }
  findMessage(id) { const m = this.q('SELECT * FROM messages WHERE id = ?').get(id); return m ? this.message(m) : null; }

  // Replies cut by a restart are marked as stopped, not left spinning.
  recover() {
    this.q("UPDATE messages SET state = 'stopped' WHERE state IN ('running', 'waiting')").run();
    this.q("UPDATE versions SET state = 'stopped' WHERE state = 'running'").run();
  }

  // ---- account data ----
  export(account) {
    return {
      projects: this.q('SELECT name, created FROM projects WHERE owner = ?').all(account).map(p => ({ ...p })),
      agents: this.q('SELECT * FROM agents WHERE owner = ?').all(account).map(a => ({ name: a.name, model: a.model, instructions: this.store.open('agents', a.id, a.instructions) })),
      canvases: this.q('SELECT * FROM canvases WHERE owner = ? ORDER BY created').all(account).map(c => ({
        title: c.title, shared: !!c.shared, created: c.created,
        windows: this.windows(c.id).map(w => ({ kind: w.kind, title: w.title, messages: this.messages(w.id, { limit: 100_000 }).map(m => ({ role: m.role, name: m.name, content: m.content, created: m.created })), content: this.latest(w.id)?.content })),
      })),
    };
  }
  forget(account) {
    transaction(this.store.db, () => {
      this.q('DELETE FROM canvases WHERE owner = ? AND shared = 0').run(account);
      this.q('UPDATE canvases SET owner = NULL, project = NULL WHERE owner = ?').run(account);
      this.q("UPDATE messages SET author = NULL, name = '' WHERE author = ?").run(account);
      this.q('DELETE FROM projects WHERE owner = ?').run(account);
      this.q('DELETE FROM agents WHERE owner = ?').run(account);
    });
  }
}
