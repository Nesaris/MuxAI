// Mosaik API. Every route checks the session, the role and the right on the
// canvas; every body and query is validated field by field, unknown ones refused.
import { Debit, ErreurHttp, Routeur, egal, lireCorps, repondreJson, valider } from './core/index.js';
import { ID, newId } from './db.js';
import { GAP, LIMIT, SIZES } from './canvas.js';
import { KINDS } from './ai/stream.js';
import { servePreview } from './preview.js';
import pkg from '../package.json' with { type: 'json' };
const VERSION = pkg.version;

const id = (required = false) => ({ type: 'chaine', max: 12, motif: ID, requis: required });
const title = (required = false) => ({ type: 'chaine', min: 1, max: 80, requis: required });
const coord = { type: 'nombre', min: -1e6, max: 1e6 };
const size = { type: 'nombre', min: 120, max: 6000 };
const color = { type: 'entier', min: 0, max: 9 };
const ref = required => ({ type: 'chaine', max: 80, motif: /^(hub\/[a-z0-9-]{1,40}|c\/[\w-]{12})$/, requis: required });
const model = required => ({ type: 'chaine', min: 1, max: 200, requis: required });
const MEMBER = { id: id(), name: { type: 'chaine', min: 1, max: 60, requis: true }, ai: ref(true), model: model(true), agent: id(), color, window: id() };
const DATA = {
  chat: { ai: ref(), model: model(), agent: { type: 'chaine', max: 12 }, color },
  discussion: { members: { type: 'liste', max: LIMIT.members, de: { type: 'objet', champs: MEMBER } }, mode: { type: 'chaine', parmi: ['together', 'inturn', 'debate', 'team'] }, rounds: { type: 'entier', min: 2, max: 4 }, synthesis: { type: 'chaine', max: 12 }, color },
  preview: { web: { type: 'booleen' }, device: { type: 'chaine', parmi: ['full', 'phone', 'tablet'] }, color },
  note: { guide: { type: 'booleen' }, color },
};
const LAYOUT = { id: id(true), x: { ...coord, requis: true }, y: { ...coord, requis: true }, w: { ...size, requis: true }, h: { ...size, requis: true }, z: { type: 'entier', min: 0, max: 1e9, requis: true } };
const AGENT = { name: { type: 'chaine', min: 1, max: 60, requis: true }, color, ai: ref(true), model: model(true), instructions: { type: 'chaine', max: 20_000, defaut: '' }, shared: { type: 'booleen' } };
const URL_ = { type: 'chaine', max: 300 };
const KEY = { type: 'chaine', max: 500, motif: /^[\x21-\x7e]+$/ };
const kindOf = { type: 'chaine', parmi: Object.keys(KINDS), requis: true };
const CONNECTOR = { kind: kindOf, name: { type: 'chaine', min: 1, max: 40, requis: true }, url: URL_, key: KEY, models: { type: 'liste', max: 400, de: model(true), requis: true }, enabled: { type: 'booleen' } };
const CONTENT = { type: 'chaine', max: 1_000_000, requis: true };

export function createApi({ socle, cfg, canvases, ais, agents, runs, events }) {
  const r = new Routeur();
  const sends = new Debit({ max: cfg.perMinute });
  const { portail, journal } = socle;
  const viewer = ctx => portail.exiger(ctx, { role: 'lecture' });
  const editor = ctx => portail.exiger(ctx, { role: 'membre' });
  const admin = (ctx, fresh = true) => portail.exiger(ctx, { role: 'admin', renfort: fresh });
  const body = async (ctx, schema, limite = 256 * 1024) => valider(await lireCorps(ctx.req, { limite }), schema);
  const spend = s => { if (!sends.prendre(s.compte)) throw new ErreurHttp(429, 'Too many messages in a minute. Wait a little.'); };
  const canvasOf = cid => canvases.q('SELECT * FROM canvases WHERE id = ?').get(cid);

  // ---- state ----
  r.get('/api/state', async ctx => {
    const s = viewer(ctx);
    return { version: VERSION, me: { id: s.compte, name: s.compteLigne.identifiant, role: s.compteLigne.role },
      canvases: canvases.list(s), projects: canvases.projects(s), agents: agents.list(s.compte), ais: await ais.list(),
      hub: !!cfg.hubAi, limits: runs.limits.view(), busy: [...runs.active].filter(([, x]) => canvases.right(s, canvasOf(x.canvas))).map(([window, x]) => ({ window, canvas: x.canvas })) };
  });
  r.get('/api/events', ctx => { events.open(ctx, viewer(ctx)); });
  r.get('/api/ais', async ctx => { viewer(ctx); return { ais: await ais.list(ctx.q.refresh === '1') }; }, { query: { refresh: { type: 'chaine', parmi: ['1'] } } });

  // ---- canvases ----
  r.post('/api/canvases', async ctx => {
    const s = editor(ctx);
    const b = await body(ctx, { title: title(true), project: id() });
    const c = canvases.create(s, b);
    events.meta(canvasOf(c.id));
    return { canvas: canvases.summary(canvasOf(c.id), s) };
  });

  const unique = (name, taken) => { let n = name.slice(0, 56), i = 2; while (taken.has(n.toLowerCase())) n = `${name.slice(0, 56)} ${i++}`; taken.add(n.toLowerCase()); return n; };

  r.get('/api/canvases/:id', ctx => {
    const s = viewer(ctx), c = canvases.canvas(s, ctx.params.id);
    const windows = canvases.windows(c.id).map(w => ({ ...w, busy: runs.busy(w.id),
      ...(w.kind === 'chat' || w.kind === 'discussion' ? { messages: canvases.messages(w.id, { limit: 100 }) } : { versions: canvases.versions(w.id) }),
      ...(w.kind === 'discussion' ? runs.team(w.id) : {}),
      ...(w.kind === 'note' ? { content: canvases.latest(w.id)?.content || '' } : {}) }));
    return { canvas: canvases.meta(c, s), windows, links: canvases.links(c.id) };
  });
  r.patch('/api/canvases/:id', async ctx => {
    const s = editor(ctx);
    const b = await body(ctx, { title: title(), shared: { type: 'booleen' }, project: { type: 'chaine', max: 12, defaut: undefined } });
    const c = canvases.update(s, ctx.params.id, b);
    if (b.shared !== undefined) journal.ecrire({ acteur: s.compte, action: b.shared ? 'canvas.shared' : 'canvas.private', objet: c.id, ip: ctx.ip });
    events.meta(c);
    return { canvas: canvases.summary(c, s) };
  });
  // Out of a project: its own route, an empty field means "not sent".
  r.del('/api/canvases/:id/project', ctx => { const s = editor(ctx); const c = canvases.update(s, ctx.params.id, { project: null }); events.meta(c); return { canvas: canvases.summary(c, s) }; });
  r.del('/api/canvases/:id', async ctx => {
    const s = editor(ctx);
    canvases.canvas(s, ctx.params.id, 'own');
    await runs.stopCanvas(ctx.params.id);
    const c = canvases.remove(s, ctx.params.id);
    events.meta(c, true);
    return { ok: true };
  });
  r.post('/api/canvases/:id/duplicate', async ctx => {
    const s = editor(ctx), b = await body(ctx, { title: title(true) });
    const c = canvases.duplicate(s, ctx.params.id, b.title);
    events.meta(c);
    return { canvas: canvases.summary(c, s) };
  });

  // ---- projects ----
  r.post('/api/projects', async ctx => { const s = editor(ctx), b = await body(ctx, { name: title(true) }); const project = canvases.addProject(s, b.name); events.account(s.compte, 'projects', { projects: canvases.projects(s) }); return { project }; });
  r.patch('/api/projects/:id', async ctx => { const s = editor(ctx), b = await body(ctx, { name: title(true) }); canvases.project(s, ctx.params.id); canvases.q('UPDATE projects SET name = ? WHERE id = ?').run(b.name, ctx.params.id); events.account(s.compte, 'projects', { projects: canvases.projects(s) }); return { ok: true }; });
  // The canvases of a deleted project are kept, outside any project.
  r.del('/api/projects/:id', ctx => {
    const s = editor(ctx); canvases.project(s, ctx.params.id);
    const inside = canvases.q('SELECT id FROM canvases WHERE project = ?').all(ctx.params.id);
    canvases.q('DELETE FROM projects WHERE id = ?').run(ctx.params.id);
    events.account(s.compte, 'projects', { projects: canvases.projects(s) });
    for (const c of inside) events.meta(canvasOf(c.id));
    return { ok: true };
  });

  // ---- windows ----
  function checkData(s, kind, data) {
    const d = valider(data || {}, DATA[kind]);
    if (d.agent) agents.usable(s.compte, d.agent);
    for (const m of d.members || []) { if (m.agent) agents.usable(s.compte, m.agent); m.id ||= newId(); }
    if (d.members && new Set(d.members.map(m => m.id)).size !== d.members.length) throw new ErreurHttp(400, 'The same participant twice.');
    return d;
  }
  r.post('/api/canvases/:id/windows', async ctx => {
    const s = editor(ctx), c = canvases.canvas(s, ctx.params.id, 'edit');
    const b = await body(ctx, { kind: { type: 'chaine', parmi: Object.keys(SIZES), requis: true }, title: title(true), x: coord, y: coord, w: size, h: size, near: id(), data: { type: 'json' }, content: { ...CONTENT, requis: false }, link: { type: 'liste', max: LIMIT.members, de: id(true) } }, 4 * 1048576);
    const data = checkData(s, b.kind, b.data);
    const near = b.near ? inCanvas(c.id, b.near) : null;
    const at = b.x !== undefined && b.y !== undefined ? { x: b.x, y: b.y } : canvases.place(c.id, near, [b.w || SIZES[b.kind][0], b.h || SIZES[b.kind][1]]);
    for (const o of b.link || []) inCanvas(c.id, o);
    const w = canvases.add(c.id, { ...b, ...at, data });
    let version = null;
    if (b.kind === 'preview' || b.kind === 'note') version = canvases.addVersion(w.id, { content: b.content || '', author: s.compteLigne.identifiant });
    events.canvas(c.id, 'window', { window: w, isNew: true, version, content: b.kind === 'note' ? b.content || '' : undefined });
    for (const o of b.link || []) connect(c, o, w.id);
    return { window: canvases.get(w.id), version };
  });
  const inCanvas = (cid, wid) => { const w = canvases.get(wid); if (!w || w.canvas !== cid) throw new ErreurHttp(404, 'Window not found.'); return w; };

  r.patch('/api/windows/:id', async ctx => {
    const s = editor(ctx), { w } = canvases.window(s, ctx.params.id, 'edit');
    const b = await body(ctx, { title: title(), data: { type: 'json' } });
    if (b.title) canvases.rename(w.id, b.title);
    if (b.data) {
      if (runs.busy(w.id) && w.kind === 'discussion' && b.data.members) throw new ErreurHttp(409, 'Wait for the reply to finish, or stop it.');
      const data = { ...w.data, ...checkData(s, w.kind, b.data) };
      if (b.data.agent === '') delete data.agent;
      if (b.data.synthesis === '') delete data.synthesis;
      canvases.setData(w.id, data);
      if (w.kind === 'chat') follow(canvases.get(w.id));
    }
    canvases.touch(w.canvas);
    const now = canvases.get(w.id);
    events.canvas(w.canvas, 'window', { window: now });
    return { window: now };
  });
  // A participant that comes from a chat window follows the AI of that chat.
  function follow(chat) {
    for (const d of canvases.neighbours(chat.id).filter(n => n.kind === 'discussion')) {
      const m = d.data.members?.find(x => x.window === chat.id);
      if (!m) continue;
      Object.assign(m, participant(d, chat, m.id));
      if (!m.agent) delete m.agent;
      canvases.setData(d.id, d.data);
      events.canvas(d.canvas, 'window', { window: canvases.get(d.id) });
    }
  }
  function participant(d, chat, mid = newId()) {
    const agent = chat.data.agent ? agents.get(chat.data.agent) : null;
    const taken = new Set((d.data.members || []).filter(m => m.id !== mid).map(m => m.name.toLowerCase()));
    const known = ais.known(chat.data.ai);
    return { id: mid, name: unique(agent?.name || known || chat.title, taken), ai: chat.data.ai, model: chat.data.model, agent: chat.data.agent || undefined, color: chat.data.color ?? 0, window: chat.id };
  }

  r.del('/api/windows/:id', async ctx => {
    const s = editor(ctx), { w } = canvases.window(s, ctx.params.id, 'edit');
    runs.stop(w.id);
    canvases.close(w.id); canvases.touch(w.canvas);
    events.canvas(w.canvas, 'window-gone', { window: w.id });
    return { ok: true };
  });
  r.post('/api/windows/:id/restore', ctx => {
    const s = editor(ctx), { w } = canvases.window(s, ctx.params.id, 'edit', true);
    canvases.restore(w.id); canvases.touch(w.canvas);
    events.canvas(w.canvas, 'reload', {});
    return { ok: true };
  });
  r.post('/api/canvases/:id/layout', async ctx => {
    const s = editor(ctx), c = canvases.canvas(s, ctx.params.id, 'edit');
    const b = await body(ctx, { windows: { type: 'liste', max: LIMIT.windows, de: { type: 'objet', champs: LAYOUT }, requis: true }, page: { type: 'chaine', max: 20 } });
    canvases.layout(c.id, b.windows);
    events.canvas(c.id, 'layout', { windows: b.windows, page: b.page });
    return { ok: true };
  });

  // ---- links ----
  function connect(c, a, b) {
    const link = canvases.link(c.id, a, b);
    events.canvas(c.id, 'link', { link });
    const pair = [canvases.get(a), canvases.get(b)];
    const d = pair.find(x => x.kind === 'discussion'), chat = pair.find(x => x.kind === 'chat');
    if (d && chat?.data.ai && !(d.data.members || []).some(m => m.window === chat.id) && (d.data.members || []).length < LIMIT.members) {
      canvases.setData(d.id, { ...d.data, members: [...(d.data.members || []), participant(d, chat)] });
      events.canvas(c.id, 'window', { window: canvases.get(d.id) });
    }
    return link;
  }
  r.post('/api/canvases/:id/links', async ctx => {
    const s = editor(ctx), c = canvases.canvas(s, ctx.params.id, 'edit');
    const b = await body(ctx, { a: id(true), b: id(true) });
    inCanvas(c.id, b.a); inCanvas(c.id, b.b);
    return { link: connect(c, b.a, b.b) };
  });
  r.del('/api/links/:id', ctx => {
    const s = editor(ctx), l = canvases.q('SELECT * FROM links WHERE id = ?').get(ctx.params.id);
    if (!l) throw new ErreurHttp(404, 'Not found.');
    canvases.canvas(s, l.canvas, 'edit');
    canvases.q('DELETE FROM links WHERE id = ?').run(l.id);
    events.canvas(l.canvas, 'link-gone', { link: l.id });
    for (const [d, other] of [[l.a, l.b], [l.b, l.a]]) {
      const w = canvases.get(d);
      if (w?.kind !== 'discussion' || !w.data.members?.some(m => m.window === other) || runs.busy(d)) continue;
      canvases.setData(d, { ...w.data, members: w.data.members.filter(m => m.window !== other) });
      events.canvas(l.canvas, 'window', { window: canvases.get(d) });
    }
    return { ok: true };
  });

  // ---- messages ----
  const talk = (s, wid) => { const { w } = canvases.window(s, wid, 'edit'); if (w.kind !== 'chat' && w.kind !== 'discussion') throw new ErreurHttp(400, 'This window is not a chat.'); return w; };
  r.post('/api/windows/:id/messages', async ctx => {
    const s = editor(ctx), w = talk(s, ctx.params.id);
    const b = await body(ctx, { text: { type: 'chaine', min: 1, max: 100_000, requis: true }, to: { type: 'liste', max: LIMIT.members + LIMIT.crew, de: id(true) } }, 1048576);
    if (!b.text.trim()) throw new ErreurHttp(400, 'Write a message first.');
    spend(s);
    return { message: await runs.send(s, w, b.text, { to: b.to }) };
  });
  r.get('/api/windows/:id/messages', ctx => { const { w } = canvases.window(viewer(ctx), ctx.params.id); return { messages: canvases.messages(w.id, { before: ctx.q.before, limit: 100 }) }; }, { query: { before: { type: 'entier', min: 1 } } });
  r.post('/api/windows/:id/stop', ctx => { const s = editor(ctx); talk(s, ctx.params.id); return { stopped: runs.stop(ctx.params.id) }; });
  r.post('/api/windows/:id/retry', async ctx => { const s = editor(ctx), w = talk(s, ctx.params.id); const b = await body(ctx, { member: id() }); spend(s); await runs.retry(s, w, { member: b.member }); return { ok: true }; });
  r.del('/api/windows/:id/messages', ctx => {
    const s = editor(ctx), w = talk(s, ctx.params.id);
    if (runs.busy(w.id)) throw new ErreurHttp(409, 'Wait for the reply to finish, or stop it.');
    canvases.q('DELETE FROM messages WHERE win = ?').run(w.id);
    if (w.kind === 'discussion') { canvases.clearCrew(w.id); runs.tellTeam(w.id); }
    events.canvas(w.canvas, 'messages-gone', { window: w.id, all: true });
    return { ok: true };
  });

  // ---- the team of a discussion ----
  const teamOf = (ctx, s) => { const w = talk(s, ctx.params.id); if (w.kind !== 'discussion') throw new ErreurHttp(400, 'This window has no team.'); if (runs.busy(w.id)) throw new ErreurHttp(409, 'Wait for the reply to finish, or stop it.'); return w; };
  const teamChanged = w => { canvases.touch(w.canvas); runs.tellTeam(w.id); return runs.team(w.id); };
  // No lead: the AIs choose one again with the next goal.
  r.put('/api/windows/:id/team/lead', async ctx => {
    const s = editor(ctx), b = await body(ctx, { member: id() }), w = teamOf(ctx, s);
    if (b.member && !w.data.members?.some(m => m.id === b.member)) throw new ErreurHttp(404, 'Participant not found.');
    const was = w.data.team;
    canvases.setTeam(w.id, b.member ? { lead: b.member, by: 'user', used: [...(was?.used || []), ...(was?.lead && was.lead !== b.member ? [was.lead] : [])].filter((x, i, all) => x !== b.member && all.indexOf(x) === i) } : null);
    return teamChanged(w);
  });
  r.patch('/api/windows/:id/team/:agent', async ctx => { const s = editor(ctx), b = await body(ctx, { ai: ref(true), model: model(true) }), w = teamOf(ctx, s); if (!canvases.setCrew(w.id, ctx.params.agent, b)) throw new ErreurHttp(404, 'Agent not found.'); return teamChanged(w); });
  r.del('/api/windows/:id/team/:agent', ctx => { const s = editor(ctx), w = teamOf(ctx, s); if (!canvases.removeCrew(w.id, ctx.params.agent)) throw new ErreurHttp(404, 'Agent not found.'); return teamChanged(w); });

  // ---- versions ----
  const versionOf = (s, vid) => { const v = canvases.version(vid); if (!v) throw new ErreurHttp(404, 'Not found.'); const { w } = canvases.window(s, v.win, 'view', true); return { v, w }; };
  r.get('/api/versions/:id', ctx => { const { v } = versionOf(viewer(ctx), ctx.params.id); return { id: v.id, n: v.n, author: v.author, state: v.state, created: v.created, content: runs.live.get(v.id)?.text ?? v.content }; });
  r.post('/api/windows/:id/versions', async ctx => {
    const s = editor(ctx), { w } = canvases.window(s, ctx.params.id, 'edit');
    if (w.kind !== 'preview' && w.kind !== 'note') throw new ErreurHttp(400, 'This window has no versions.');
    const b = await body(ctx, { content: { ...CONTENT, requis: false, defaut: '' }, replace: id() }, 4 * 1048576);
    let version;
    // Typing in a note writes over the version this person is editing, for ten minutes.
    const last = canvases.latest(w.id);
    if (b.replace && last?.id === b.replace && last.state !== 'running' && last.author === s.compteLigne.identifiant && Date.now() - last.created < 600e3) { canvases.writeVersion(last.id, b.content, 'done'); version = canvases.versions(w.id).at(-1); }
    else version = canvases.addVersion(w.id, { content: b.content, author: s.compteLigne.identifiant });
    canvases.touch(w.canvas);
    events.canvas(w.canvas, 'window', { window: w, version, content: w.kind === 'note' ? b.content : undefined });
    return { version };
  });

  // ---- agents ----
  const agentsChanged = (s, shared) => (shared ? events.all('refresh', { what: 'agents' }) : events.account(s.compte, 'refresh', { what: 'agents' }));
  r.get('/api/agents', ctx => ({ agents: agents.list(viewer(ctx).compte) }));
  r.post('/api/agents', async ctx => { const s = editor(ctx); const agent = agents.save(s.compte, null, await body(ctx, AGENT)); agentsChanged(s, agent.shared); return { agent }; });
  r.put('/api/agents/:id', async ctx => { const s = editor(ctx); const agent = agents.save(s.compte, ctx.params.id, await body(ctx, AGENT)); agentsChanged(s, true); return { agent }; });
  r.del('/api/agents/:id', ctx => { const s = editor(ctx); agents.remove(s.compte, ctx.params.id); agentsChanged(s, true); return { ok: true }; });

  // ---- connectors (administrator, identity confirmed again for any change) ----
  return {
    routeur: r,
    async handle(ctx) {
      const p = ctx.url.pathname;
      const pv = /^\/preview\/([\w-]{12})$/.exec(p);
      if (pv && ctx.req.method === 'GET') {
        const { v, w } = versionOf(viewer(ctx), pv[1]);
        if (w.kind !== 'preview') throw new ErreurHttp(404, 'Not found.');
        servePreview({ res: ctx.res, version: v, live: runs.live.get(v.id), web: !!w.data.web });
        return true;
      }
      if (!p.startsWith('/api/')) return false;
      const t = r.trouver(ctx.req.method, p);
      if (!t) throw new ErreurHttp(404, 'Unknown route.');
      if (t.methodes) { ctx.res.setHeader('Allow', t.methodes.join(', ')); throw new ErreurHttp(405, 'Method not allowed.'); }
      ctx.params = t.params;
      const schema = t.route.options?.query;
      if (!schema && ctx.url.search) throw new ErreurHttp(400, 'Unexpected query parameters.');
      Object.defineProperty(ctx, 'q', { configurable: true, get: () => valider(Object.fromEntries(ctx.url.searchParams), schema || {}) });
      const answer = await t.route.gestionnaire(ctx);
      if (answer !== undefined) repondreJson(ctx.res, 200, answer);
      return true;
    },
  };
}
