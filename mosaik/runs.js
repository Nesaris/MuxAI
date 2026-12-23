// Replies being written: a queue shared by everybody, one run per AI and per
// window, group discussions, and the windows the AIs open as they write.
import { EventEmitter } from 'node:events';
import { ErreurHttp } from './core/index.js';
import { Blocks, agentMarker, marker, missedMarker, quote, relayMarker, titleOf } from './ai/blocks.js';
import { Patch } from './ai/patch.js';
import { build, people } from './ai/prompt.js';
import { reply } from './ai/stream.js';
import { SIZES, isGuide } from './canvas.js';
import { Limits } from './limits.js';
import { Team } from './team.js';

const DELTA_MS = 45, SAVE_MS = 2000;
const REPLY_MAX = 2_000_000;
const WINDOWS_PER_REPLY = 6;
const SYNTHESIS = 'Write the conclusion of this discussion for the user: what everybody agrees on, what is still disputed and why, then your recommendation. Do not announce it, go straight to the point.';

export class Runs {
  constructor({ canvases, ais, events, agents, parallel = 8, log, stream = reply }) {
    Object.assign(this, { canvases, ais, events, agents, parallel, log, stream });
    this.active = new Map();          // window id → { ac, canvas, done }
    this.running = 0; this.queue = [];
    this.live = new Map();            // version id → { text, emitter, done } while it is being written
    this.limits = new Limits({ changed: limits => events.all('limits', { limits }) });
  }
  busy(win) { return this.active.has(win); }
  get count() { return this.active.size; }

  // ---- places in the queue ----
  slot(signal) {
    if (this.running < this.parallel) { this.running++; return Promise.resolve(); }
    return new Promise((resolve, reject) => {
      const entry = { go: () => { signal.removeEventListener('abort', leave); resolve(); } };
      const leave = () => { this.queue = this.queue.filter(q => q !== entry); reject(Object.assign(new Error('Stopped.'), { stopped: true })); };
      signal.addEventListener('abort', leave, { once: true });
      this.queue.push(entry);
    });
  }
  release() { const next = this.queue.shift(); if (next) next.go(); else this.running--; }

  // ---- starting ----
  members(w, to) {
    if (w.kind === 'chat') return [{ id: 'chat', name: '', ai: w.data.ai, model: w.data.model, agent: w.data.agent || null }];
    const all = [...(w.data.members || []), ...(to?.length ? this.canvases.crew(w.id) : [])];
    return to?.length ? all.filter(m => to.includes(m.id)) : all;
  }

  /** A person's message, then the replies. Returns at once; the rest comes as events. */
  async send(session, w, text, { to = [] } = {}) {
    if (this.busy(w.id)) throw new ErreurHttp(409, 'Wait for the reply to finish, or stop it.');
    const members = this.members(w, to);
    if (!members.length) throw new ErreurHttp(409, w.kind === 'discussion' ? 'Add at least one participant first.' : 'Pick an AI first.');
    // Reserved before the first await: two sends at once cannot both start.
    const run = this.reserve(w);
    let resolved;
    try { resolved = await Promise.all(members.map(async m => ({ ...m, target: await this.target(m, w) }))); }
    catch (e) { this.finish(w, run); throw e; }
    const turn = this.nextTurn(w.id);
    const message = this.canvases.addMessage(w.id, { role: 'user', author: session.compte, name: session.compteLigne.identifiant, turn, content: text });
    this.canvases.touch(w.canvas);
    this.events.canvas(w.canvas, 'message', { message });
    // In a team, a message for chosen people is a word with them, not a goal.
    this.go(w, run, resolved, turn, { single: w.data.mode === 'team' && to.length > 0 });
    return message;
  }

  /** The last turn again: its replies are replaced. member: only that participant. */
  async retry(session, w, { member = null } = {}) {
    if (this.busy(w.id)) throw new ErreurHttp(409, 'Wait for the reply to finish, or stop it.');
    const turn = this.nextTurn(w.id) - 1;
    const last = this.canvases.messages(w.id).filter(m => m.turn === turn);
    if (!last.some(m => m.role === 'user')) throw new ErreurHttp(409, 'Nothing to try again.');
    const answered = new Set(last.filter(m => m.role === 'assistant').map(m => m.member));
    const team = w.data.mode === 'team' && w.kind === 'discussion', alone = team && answered.size === 1 && !answered.has(w.data.team?.lead) ? [...answered] : null;
    if (team) member = alone?.[0] || null;     // the goal is worked on again by the whole team
    const members = this.members(w, alone).filter(m => w.kind === 'chat' || (team && !alone) || (member ? m.id === member : !answered.size || answered.has(m.id)));
    if (!members.length) throw new ErreurHttp(409, 'Add at least one participant first.');
    const run = this.reserve(w);
    let resolved;
    try { resolved = await Promise.all(members.map(async m => ({ ...m, target: await this.target(m, w) }))); }
    catch (e) { this.finish(w, run); throw e; }
    const gone = last.filter(m => m.role === 'assistant' && (!member || m.member === member)).map(m => m.id);
    for (const id of gone) this.canvases.q('DELETE FROM messages WHERE id = ?').run(id);
    if (gone.length) this.events.canvas(w.canvas, 'messages-gone', { window: w.id, ids: gone });
    this.go(w, run, resolved, turn, { single: !!member });
  }

  nextTurn(win) { return (this.canvases.q('SELECT max(turn) AS t FROM messages WHERE win = ?').get(win).t || 0) + 1; }
  async target(m, w) {
    const agent = m.agent ? this.agents.get(m.agent) : null;
    const t = await this.ais.resolve(agent?.ai || m.ai, agent?.model || m.model);
    return { ...t, ref: agent?.ai || m.ai, ai: t.name, instructions: agent?.instructions || m.brief || '', name: m.name || agent?.name || t.name };
  }

  reserve(w) {
    const ac = new AbortController();
    const run = { ac, canvas: w.canvas };
    run.done = new Promise(r => { run.resolve = r; });
    this.active.set(w.id, run);
    this.events.canvas(w.canvas, 'busy', { window: w.id, busy: true });
    return run;
  }
  finish(w, run) {
    if (this.active.get(w.id) === run) this.active.delete(w.id);
    this.events.canvas(w.canvas, 'busy', { window: w.id, busy: false });
    run.resolve();
  }
  stop(win) { const r = this.active.get(win); if (!r) return false; r.ac.abort(); return true; }
  stopCanvas(canvas) { const all = [...this.active.values()].filter(r => r.canvas === canvas); for (const r of all) r.ac.abort(); return Promise.all(all.map(r => r.done)); }
  async stopAll() { const all = [...this.active.values()]; for (const r of all) r.ac.abort(); await Promise.all(all.map(r => r.done)); }

  go(w, run, members, turn, { single = false } = {}) {
    this.play(w, run, members, turn, single).catch(e => { if (!e.stopped) this.log?.error?.('[run]', e.stack || e.message); }).finally(() => this.finish(w, run));
  }

  async play(w, run, members, turn, single) {
    const { signal } = run.ac;
    const speak = (m, extra) => this.answer(w, m, turn, signal, extra);
    if (w.kind === 'chat' || single) { await Promise.all(members.map(m => speak(m))); return; }
    if (w.data.mode === 'team') { await new Team(this, w, run, members, turn).start(); return; }
    const mode = w.data.mode || 'together', rounds = mode === 'debate' && members.length > 1 ? Math.min(4, Math.max(2, w.data.rounds || 2)) : 1;
    for (let r = 0; r < rounds && !signal.aborted; r++) {
      // Together: everybody answers the same thing, without seeing the others' reply of this round.
      if (mode === 'inturn') { for (const m of members) { if (signal.aborted) return; await speak(m); } }
      else { const until = this.lastSeq(w.id); await Promise.all(members.map(m => speak(m, { until }))); }
    }
    const last = members.length > 1 && w.data.synthesis && (this.members(w).find(m => m.id === w.data.synthesis) || members[0]);
    if (last && !signal.aborted) {
      const m = members.find(x => x.id === last.id) || { ...last, target: await this.target(last, w) };
      await speak(m, { task: SYNTHESIS, conclusion: true });
    }
  }
  /** The team of a discussion as the pages show it. */
  team(win) { return { team: this.canvases.get(win)?.data.team || null, crew: this.canvases.crew(win), todo: [...(this.active.get(win)?.team?.todo || [])] }; }
  tellTeam(win) { const w = this.canvases.get(win); if (w) this.events.canvas(w.canvas, 'team', { window: win, ...this.team(win) }); }
  names(w) { return new Map(w.kind === 'discussion' ? [...(w.data.members || []), ...this.canvases.crew(w.id)].map(m => [m.id, m.name]) : []); }
  lastSeq(win) { return this.canvases.q('SELECT max(seq) AS s FROM messages WHERE win = ?').get(win).s || 0; }

  // ---- context ----
  text(w) {
    if (w.kind === 'preview' || w.kind === 'note') return this.canvases.latest(w.id)?.content || '';
    const names = this.names(w);
    return this.canvases.messages(w.id, { limit: 30 }).filter(m => m.content).map(m => `${m.role === 'user' ? 'User' : m.name}: ${people(m.content, names).replace(/\[\[window:[^\]]+\]\]/g, '[a window]')}`).join('\n\n');
  }
  context(w, m, until, see) {
    const near = this.canvases.neighbours(w.id);
    const own = new Set((w.data.members || []).map(x => x.window).filter(Boolean));
    // In a discussion, the chat a participant comes from is known to it alone, and so are the instructions given to that chat.
    const mine = m.window && own.has(m.window) ? this.canvases.neighbours(m.window).filter(n => isGuide(n) && !near.some(x => x.id === n.id)) : [];
    const refs = [...near.filter(n => !own.has(n.id) || n.id === m.window), ...mine].map(n => ({ id: n.id, kind: n.kind, title: n.title, guide: isGuide(n), text: this.text(n) })).filter(r => r.text.trim());
    const windows = new Map(this.canvases.windows(w.canvas).map(x => [x.id, x]));
    const history = this.canvases.messages(w.id, { limit: 400 }).filter(x => x.state !== 'waiting' && x.state !== 'running' && (until === undefined || x.seq <= until) && (!see || see(x)));
    return { refs, windows, history };
  }

  // ---- one reply ----
  // team, see, delegate: for the members of a team (team.js). finish: last touch to the text.
  // relay: gives the AI that writes instead of one at its limit, the ones already tried left out.
  async answer(w, m, turn, signal, { until, task = '', conclusion = false, team = '', see = null, delegate = null, finish = null, relay = null } = {}) {
    const c = this.canvases, canvas = w.canvas;
    let t = m.target, unavailable = null;
    if (!t) try { t = await this.target(m, w); } catch (e) { unavailable = e; t = { name: m.name, label: m.model, instructions: '' }; }
    const { refs, windows, history } = this.context(w, m, until, see);
    const message = c.addMessage(w.id, { role: 'assistant', member: m.id === 'chat' ? null : m.id, name: t.name, model: conclusion ? `${t.label} · conclusion` : t.label, turn, state: 'waiting' });
    this.events.canvas(canvas, 'message', { message });
    const started = Date.now();
    let content = '', sent = 0, saved = 0, usage = null, timer = null, slot = false, total = 0;
    let blocks = new Blocks({ agents: !!delegate });
    let given = null;                   // the task being written for an agent
    let current = null, opened = 0;     // the window being written

    const flush = () => {
      clearTimeout(timer); timer = null;
      if (content.length > sent) { this.events.canvas(canvas, 'delta', { window: w.id, message: message.id, at: sent, text: content.slice(sent) }); sent = content.length; }
      if (current && !current.skip) this.events.canvas(canvas, 'writing', { window: current.window.id, version: current.id, size: current.live.text.length, rev: current.rev });
      if (Date.now() - saved > SAVE_MS) { saved = Date.now(); c.writeMessage(message.id, content); if (current) c.writeVersion(current.id, current.live.text, 'running'); }
    };
    const later = () => { timer ??= setTimeout(flush, DELTA_MS); };
    const open = ({ kind, title }) => {
      if (opened++ >= WINDOWS_PER_REPLY) { current = { skip: true, live: { text: '' } }; return; }
      if (kind === 'edit') {
        // Changes to a window that exists: a new version that starts as the last one.
        const target = this.made(w, title), base = target && c.latest(target.id);
        if (!base || base.state === 'running') { current = { skip: true, live: { text: '' } }; line(missedMarker(0)); return; }
        current = this.openWindow(w, target.kind, target.title, t.name, m.color ?? w.data.color ?? 0, base.content);
      } else current = this.openWindow(w, kind, title, t.name, m.color ?? w.data.color ?? 0);
      content += (content && !content.endsWith('\n') ? '\n' : '') + marker(current.window.id, current.id) + '\n';
    };
    const close = state => {
      if (!current) return;
      const cur = current; current = null;
      if (cur.skip) return;
      if (cur.patch) {
        if (cur.patch.end(state === 'done')) { cur.live.text = cur.patch.text; cur.rev++; }
        this.events.canvas(canvas, 'writing', { window: cur.window.id, version: cur.id, size: cur.live.text.length, rev: cur.rev });
        if (cur.patch.missed) line(missedMarker(cur.patch.missed));
      }
      this.closeWindow(cur, state);
    };
    const line = s => { content += (content && !content.endsWith('\n') ? '\n' : '') + s; };
    const apply = events => {
      for (const e of events) {
        if (e.text !== undefined) content += e.text;
        else if (e.agent) { const order = delegate.open(e.agent); given = { order, text: '', name: e.agent.name }; line(order ? agentMarker(order.node.id) : `**${e.agent.name}**`); }
        else if (e.task !== undefined && given) given.text += e.task;
        else if (e.agentEnd && given) { const g = given; given = null; if (g.text.trim()) line(quote(g.text)); line('\n'); if (g.order) delegate.close(g.order, g.text); }
        else if (e.open) open(e.open);
        else if (e.code !== undefined && current?.patch) { if (current.patch.feed(e.code)) { current.live.text = current.patch.text; current.rev++; } }
        else if (e.code !== undefined && current && !current.skip) { current.live.text += e.code; current.live.emitter.emit('text', e.code); }
        else if (e.close) close('done');
      }
    };

    // Another AI of the team takes the reply over, from its start: what was written is set aside.
    const tried = new Set(); let handed = '';
    const pass = () => {
      if (!relay || !t.ref) return false;
      tried.add(t.ref);
      const next = relay(tried);
      if (!next) return false;
      if (current) close('stopped');
      given = null; delegate?.reset?.();
      handed = relayMarker(t.ai || t.label, next.ai || next.label, this.limits.blocked(t.ref));
      t = { ...next, name: t.name, instructions: t.instructions };     // the same member, written by another AI
      blocks = new Blocks({ agents: !!delegate }); total = 0; usage = null; opened = 0;
      content = handed + '\n'; sent = content.length;
      message.model = conclusion ? `${t.label} · conclusion` : t.label; message.content = content;
      c.q('UPDATE messages SET model = ? WHERE id = ?').run(message.model, message.id);
      c.writeMessage(message.id, content, { state: message.state });
      this.events.canvas(canvas, 'message', { message });
      return true;
    };

    let state = 'done', error = null;
    for (;;) try {
      if (unavailable) throw unavailable;
      if (this.limits.blocked(t.ref) && !tried.has(t.ref)) pass();
      if (!slot) { await this.slot(signal); slot = true; }
      message.state = 'running';
      c.writeMessage(message.id, content, { state: 'running' });
      this.events.canvas(canvas, 'message', { message });
      const request = build({ kind: w.kind, me: { id: m.id, name: t.name, instructions: t.instructions }, others: (w.data.members || []).filter(x => x.id !== m.id).map(x => x.name), history, refs, windows, versionText: id => c.version(id)?.content, family: t.family, task, team, names: this.names(w) });
      if (t.viaHub && t.family !== 'local') delete request.contextTokens;
      for await (const e of this.stream(t.provider, { ...request, model: t.model, signal })) {
        if (e.usage) { usage = e.usage; continue; }
        if (e.quota) { this.limits.note(t.ref, t.ai, e.quota); continue; }
        total += e.text.length;
        if (total > REPLY_MAX) throw new Error('The reply is too long.');
        apply(blocks.feed(e.text)); later();
      }
      if (!total) throw new Error('The AI returned an empty reply.');
      apply(blocks.end());
      this.limits.clear(t.ref);
      break;
    } catch (e) {
      if (signal.aborted || e.stopped) state = 'stopped';
      else {
        if (e.limit) { this.limits.note(t.ref, t.ai, e.limit); if (pass()) continue; }
        state = 'error'; error = String(e.message || 'Error').slice(0, 500); this.log?.warn?.(`[ai] ${t.name}: ${error}`);
      }
      break;
    }
    if (slot) this.release();
    const windowWas = current;
    apply(blocks.end().filter(e => !e.close && !e.agentEnd));
    if (given?.text.trim()) line(quote(given.text));
    if (windowWas || current) close(state === 'done' ? 'done' : 'stopped');
    clearTimeout(timer);
    // The windows may have been deleted with their canvas while the AI was writing.
    if (!c.get(w.id)) return { state: 'stopped' };
    content = content.trimEnd();
    if (finish && state === 'done') content = finish(content);
    c.writeMessage(message.id, content, { state, error, usage, ms: Date.now() - started });
    c.touch(canvas);
    this.events.canvas(canvas, 'message', { message: c.findMessage(message.id) });
    return { state, error };
  }

  // The same title, in a window linked to this chat: a new version of it.
  // Never the instructions of the user: an AI does not write its own.
  /** The window an AI means by a title, among those made from this chat; the only one when the title is not known. */
  made(source, title) {
    const all = this.canvases.neighbours(source.id).filter(n => (n.kind === 'preview' || n.kind === 'note') && !isGuide(n));
    return all.find(n => n.title.toLowerCase() === title.toLowerCase()) || (all.length === 1 ? all[0] : null);
  }
  // from: the text it starts with, for changes made piece by piece.
  openWindow(source, kind, title, author, color = 0, from = null) {
    const c = this.canvases;
    const wanted = title || (kind === 'note' ? 'Note' : 'Preview');
    let window = c.neighbours(source.id).find(n => n.kind === kind && !isGuide(n) && n.title.toLowerCase() === wanted.toLowerCase()) || null;
    const isNew = !window;
    if (!window) {
      const size = SIZES[kind];
      window = c.add(source.canvas, { kind, title: wanted, ...c.place(source.canvas, c.get(source.id) || source, size), w: size[0], h: size[1], data: { from: source.id, color } });
      const link = c.link(source.canvas, source.id, window.id);
      this.events.canvas(source.canvas, 'link', { link });
    }
    const edit = from !== null, v = { ...c.addVersion(window.id, { content: from || '', author, state: 'running' }), ...(edit ? { edit } : {}) };
    const live = { text: from || '', emitter: new EventEmitter().setMaxListeners(0), done: false, whole: edit };
    this.live.set(v.id, live);
    this.events.canvas(source.canvas, 'window', { window, isNew, version: v });
    return { id: v.id, window, live, untitled: !title && isNew, version: v, ...(edit ? { patch: new Patch(from), rev: 0 } : {}) };
  }
  closeWindow({ id, window, live, untitled, version }, state) {
    const c = this.canvases;
    live.done = true; live.emitter.emit('end'); this.live.delete(id);
    if (!c.get(window.id)) return;
    c.writeVersion(id, live.text, state);
    if (untitled) { const t = titleOf(live.text); if (t) c.rename(window.id, t); }
    this.events.canvas(window.canvas, 'window', { window: c.get(window.id), version: { ...version, state, size: live.text.length }, ...(window.kind === 'note' ? { content: live.text } : {}) });
  }
}
