// What is inside a window: a chat, a discussion between AIs, the preview of a
// page one of them wrote, a note. Each view gives its header, its body and the
// label shown when the canvas is seen from far away.
import { ago, aiLogo, ask, askText, attempt, button, calm, closePop, copy, dot, download, face, fail, grow, h, icon, kb, menu, popover, say } from './ui.js';
import { markdown } from './markdown.js';
import { t } from './i18n.js';

const MARK = /^\[\[window:([\w-]{12}):([\w-]{12})\]\]$/;
const ORDER = /^\[\[agent:([\w-]{12})\]\]$/, VOTE = /^\[\[lead:([\w-]{12})\]\]$/, MISSED = /^\[\[missed:(\d{1,3})\]\]$/, RELAY = /^\[\[relay:(\d{1,12}):([^\]>]*)>([^\]>]*)\]\]$/;
const clock = ms => new Date(ms).toLocaleString([], ms - Date.now() > 72_000_000 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
const short = m => String(m || '').split('/').pop();
/** A note the linked AIs follow: written by a person, unless it was set otherwise. */
export const isGuide = w => w.kind === 'note' && (w.data.guide ?? !w.data.from);
export const talks = w => w.kind === 'chat' || w.kind === 'discussion';
const firstLine = s => String(s || '').trim().split('\n')[0];

// ---- which AI answers ----
export function aiMenu(anchor, ctx, { current = {}, agents = true, end = false, onPick }) {
  popover(anchor, (el, close, place) => {
    const { ais, agents: mine } = ctx.state, total = ais.reduce((n, a) => n + a.models.length, 0) + mine.length, list = h('div', { class: 'pop-scroll' });
    const paint = q => {
      const hit = (...s) => !q || s.some(x => String(x).toLowerCase().includes(q)), out = [];
      const row = (sign, label, note, on, act) => h('button', { class: 'pop-item', type: 'button', 'aria-checked': String(on), onclick: () => { close(); act(); } }, sign, h('span', { text: label }), note ? h('small', { text: note }) : null, on ? icon('verifie', 14) : null);
      if (agents) { const a = mine.filter(x => hit(x.name, x.model)); if (a.length) out.push(h('div', { class: 'pop-title', text: t('Agents') }), ...a.map(x => row(face(x.color, ais.find(i => i.ref === x.ai), x.model), x.name, short(x.model), current.agent === x.id, () => onPick({ ai: x.ai, model: x.model, agent: x.id, name: x.name, color: x.color })))); }
      // One model: the AI is the choice. Several: they are listed under its name.
      const one = ais.filter(a => a.models.length === 1 && hit(a.name, a.models[0].name));
      if (one.length) out.push(out.length ? h('div', { class: 'pop-title', text: t('AIs') }) : null, ...one.map(a => row(aiLogo(a, a.models[0].id), a.name, a.models[0].name, !current.agent && current.ai === a.ref && current.model === a.models[0].id, () => onPick({ ai: a.ref, model: a.models[0].id, agent: '', name: a.name }))));
      for (const a of ais.filter(x => x.models.length > 1)) { const ms = a.models.filter(m => hit(a.name, m.name)); if (ms.length) out.push(h('div', { class: 'pop-title' }, a.name, a.family === 'local' ? h('em', { text: t('local') }) : null), ...ms.slice(0, q ? 60 : 12).map(m => row(aiLogo(a, m.id), m.name, '', !current.agent && current.ai === a.ref && current.model === m.id, () => onPick({ ai: a.ref, model: m.id, agent: '', name: a.name }))), ms.length > 12 && !q ? h('div', { class: 'pop-more', text: t('{n} more: search by name', { n: ms.length - 12 }) }) : null); }
      list.replaceChildren(...(out.length ? out.filter(Boolean) : [h('p', { class: 'pop-more', text: ais.length ? t('Nothing found.') : t('No AI is connected yet. An administrator adds them in “AIs”.') })])); place();
    };
    if (total > 9) { const f = h('input', { class: 'pop-find', type: 'search', placeholder: t('Search'), 'aria-label': t('Search'), oninput: () => paint(f.value.trim().toLowerCase()) }); el.append(f); }
    el.append(list); requestAnimationFrame(() => paint('')); paint('');
  }, { cls: 'pop-ai', end });
}

class View {
  constructor(w, ctx) {
    this.w = w; this.ctx = ctx; this.edit = ctx.edit;
    this.title = h('b', { class: 'wtitle', ondblclick: () => this.rename() }); this.sub = h('span', { class: 'wsub' }); this.tint = h('span', { class: 'wdot' }); this.acts = h('span', { class: 'wacts' });
    this.fullB = button('full', t('Full screen'), () => ctx.board.full === w.id ? ctx.board.leave() : ctx.board.enter(w.id), 'bfull');
    this.moreB = button('more', t('More'), () => menu(this.moreB, [...this.menu(), ...this.common()], { end: true }));
    this.head = h('header', { class: 'whead' }, this.tint, this.title, this.sub, this.acts, this.moreB, this.fullB, this.edit ? button('croix', t('Close the window'), () => ctx.close([w.id]), 'bclose') : null);
    this.farTitle = h('b'); this.farSub = h('span'); this.farSign = h('i', { class: 'farsign' }); this.far = [this.farSign, this.farTitle, this.farSub];
  }
  paintHead(sub) { const { w } = this; this.title.textContent = this.farTitle.textContent = w.title; w.el?.setAttribute('aria-label', w.title); this.title.title = w.title; this.sub.textContent = this.farSub.textContent = sub === w.title ? '' : sub; const s = this.sign?.(); this.tint.replaceChildren(s ? face(w.data.color, ...s) : dot(w.data.color)); this.farSign.replaceChildren(...(s ? [aiLogo(s[0], s[0]?.brand ? null : s[1], 24)] : [])); }
  async rename() { if (!this.edit) return; const v = await askText(t('Rename the window'), { value: this.w.title }); if (v) this.ctx.patch(this.w.id, { title: v }); }
  menu() { return []; }
  common() {
    if (!this.edit) return [];
    return [{ icon: 'crayon', label: t('Rename'), act: () => this.rename() }, { icon: 'soleil', label: t('Colour'), act: () => this.colours() }, null, { icon: 'croix', label: t('Close the window'), danger: true, act: () => this.ctx.close([this.w.id]) }];
  }
  colours() { popover(this.moreB, (el, close) => { el.append(h('div', { class: 'swatches' }, Array.from({ length: 10 }, (_, i) => h('button', { type: 'button', class: (this.w.data.color ?? 0) === i ? 'on' : '', 'aria-label': t('Colour {n}', { n: i + 1 }), onclick: () => { close(); this.ctx.patch(this.w.id, { data: { color: i } }); } }, dot(i))))); }, { end: true }); }
  wide(on) { this.fullB.replaceChildren(icon(on ? 'unfull' : 'full', 16)); this.fullB.title = on ? t('Leave full screen') : t('Full screen'); this.fullB.setAttribute('aria-label', this.fullB.title); }
  linked() {} sync() {} busy() {} destroy() {} resized() {} focus() {}
}

// ---- a chat, and a discussion: the same thread, one AI or several ----
class Chat extends View {
  constructor(w, ctx) {
    super(w, ctx); this.group = w.kind === 'discussion'; this.only = null; this.rows = new Map(); this.skip = new Set(); this.stick = true;
    this.thread = h('div', { class: 'thread' + (this.group ? ' group' : ''), tabindex: '-1', role: 'log', 'aria-label': t('Messages') }); for (const n of ['wheel', 'pointerdown', 'touchmove']) this.thread.addEventListener(n, () => { this.top = null; }, { passive: true });
    this.thread.addEventListener('scroll', () => { const e = this.thread; this.stick = e.scrollHeight - e.scrollTop - e.clientHeight < 48; if (e.scrollTop < 40) this.older(); }, { passive: true });
    this.members = this.group ? h('div', { class: 'members' }) : null; this.side = this.group ? h('aside', { class: 'crew', hidden: true, 'aria-label': t('Team') }) : null;
    this.input = h('textarea', { rows: 1, 'aria-label': t('Message'), maxlength: 100000 }); this.fit = grow(this.input);
    this.input.addEventListener('input', () => this.goB.classList.toggle('ready', !!this.input.value.trim()));
    this.input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !(matchMedia('(pointer:coarse)').matches)) { e.preventDefault(); this.send(); } });
    this.chipB = h('button', { class: 'mchip', type: 'button', onclick: () => this.group ? this.modes() : this.pick() }); this.ruleB = h('button', { class: 'mchip rules', type: 'button', hidden: true, onclick: () => this.rules() }); this.goB = h('button', { class: 'go', type: 'button', onclick: () => this.w.busy ? this.stop() : this.send() });
    this.foot = this.edit ? h('div', { class: 'composer' }, this.input, h('div', { class: 'crow' }, this.chipB, this.ruleB, this.whoB = h('button', { class: 'towho', type: 'button', onclick: () => this.everybody() }), this.goB)) : h('div', { class: 'composer ro', text: t('Read only') });
    this.body = h('div', { class: 'wbody' }, this.members, this.side, this.thread, this.foot); this.sync(); this.linked(); this.reset(w.messages || []); this.busy();
    const kept = ctx.drafts.get(w.id); if (kept) { this.input.value = kept; ctx.drafts.delete(w.id); this.goB.classList.add('ready'); }
  }
  destroy() { if (this.input.value.trim()) this.ctx.drafts.set(this.w.id, this.input.value); }
  aiOf(ref) { return this.ctx.state.ais.find(a => a.ref === ref); }
  /** The time until which this AI is at its limit, or 0. */
  held(ref) { const l = (this.ctx.state.limits || []).find(x => x.ai === ref); return l && l.until > Date.now() ? l.until : 0; }
  sign() { const d = this.w.data; return !this.group && d.ai ? [this.aiOf(d.ai), d.model] : null; }
  agent() { return this.ctx.state.agents.find(a => a.id === this.w.data.agent); }
  name() { return this.agent()?.name || this.ctx.state.ais.find(a => a.ref === this.w.data.ai)?.name || (this.w.data.ai ? t('AI unavailable') : ''); }
  list() { return this.w.data.members || []; }
  // ---- the notes stuck to it, that every reply follows ----
  guides() { return this.ctx.near(this.w.id).filter(isGuide); }
  whom() { return this.group ? this.w.title : this.name() || this.w.title; }
  linked() {
    const all = this.guides(), n = all.length; this.ruleB.hidden = !n; if (!n) return; const say = n === 1 ? t('Follows “{title}”', { title: all[0].title }) : t('Follows {n} notes', { n });
    this.ruleB.replaceChildren(icon('note', 13), h('span', { text: n === 1 ? all[0].title : t('{n} notes', { n }) })); this.ruleB.title = say; this.ruleB.setAttribute('aria-label', say);
  }
  rules() { const { ctx } = this; menu(this.ruleB, [{ title: t('Instructions followed here') }, ...this.guides().map(w => ({ icon: 'note', label: w.title, act: () => ctx.board.go(w.id) })), null, this.edit && { icon: 'plus', label: t('Add instructions'), act: () => this.newRule() }]); }
  newRule() { return this.ctx.create('note', { near: this.w.id, link: [this.w.id], title: t('Instructions') }); }
  get team() { return this.group && this.w.data.mode === 'team'; }
  sync() {
    const { w } = this; this.body.classList.toggle('team', !!this.team);
    if (this.group) { this.members.hidden = !!this.team; this.side.hidden = !this.team; }
    if (this.team) this.syncTeam();
    else if (this.group) {
      const all = this.list(); for (const id of this.skip) if (!all.some(m => m.id === id)) this.skip.delete(id);
      this.paintHead(all.length === 1 ? t('1 participant') : t('{n} participants', { n: all.length }));
      this.members.replaceChildren(...all.map(m => h('button', { class: 'member' + (this.skip.has(m.id) ? ' off' : ''), type: 'button', title: `${m.name} · ${short(m.model)}`, disabled: !this.edit, onclick: e => this.memberMenu(e.currentTarget, m) }, face(m.color, this.aiOf(m.ai), m.model, 14), h('span', { text: m.name }))), this.edit ? h('button', { class: 'member add', type: 'button', title: t('Add a participant'), 'aria-label': t('Add a participant'), onclick: e => aiMenu(e.currentTarget, this.ctx, { onPick: x => this.addMember(x) }) }, icon('plus', 13)) : '');
      const mode = { together: t('Together'), inturn: t('In turn'), debate: t('Debate, {n} rounds', { n: w.data.rounds || 2 }) }[w.data.mode || 'together'];
      this.chipB.replaceChildren(icon('talk', 13), h('span', { text: mode + (w.data.synthesis ? ' + ' + t('conclusion') : '') }), icon('down', 12));
      const on = all.filter(m => !this.skip.has(m.id)); if (this.whoB) this.whoB.textContent = this.skip.size && on.length ? t('To {names}', { names: on.map(m => m.name).join(', ') }) : '';
      const names = on.map(m => m.name); this.input.placeholder = !all.length ? t('Add participants first') : names.length > 3 ? t('Ask {names} and {n} more…', { names: names.slice(0, 2).join(', '), n: names.length - 2 }) : t('Ask {names}…', { names: names.join(', ') });
    } else {
      const n = this.name(); this.paintHead(n && n !== w.title ? n : short(w.data.model)); this.input.placeholder = n ? t('Ask {names}…', { names: n }) : t('Pick an AI first');
      this.chipB.replaceChildren(aiLogo(this.aiOf(w.data.ai), w.data.model, 14), h('span', { text: this.agent()?.name || short(w.data.model) || t('Pick an AI') }), icon('down', 12));
    }
    if (!this.rows.size) this.empty();
  }
  empty() {
    const n = this.name(), ideas = this.team ? [t('Make a landing page for my project'), t('Compare the options and recommend one')] : this.group ? [t('Compare your approaches'), t('Find the weak points')] : [t('Make a landing page for my project'), t('Write a plan and put it in a note')];
    this.thread.replaceChildren(h('div', { class: 'nothing' }, h('p', { text: this.team ? t('Give a goal: they choose who leads, share the work out and create the agents they need.') : this.group ? t('One question, every AI answers here.') : n ? t('{name} can answer, open a preview or write a note on the canvas.', { name: n }) : t('Pick the AI that answers in this window.') }),
      this.edit && (this.group ? this.list().length : n) ? ideas.map(i => h('button', { type: 'button', class: 'idea', text: i, onclick: () => { this.input.value = i; this.input.dispatchEvent(new Event('input')); this.input.focus(); } })) : null));
  }
  pick() { aiMenu(this.chipB, this.ctx, { current: this.w.data, onPick: x => this.ctx.patch(this.w.id, { data: { ai: x.ai, model: x.model, agent: x.agent, ...(x.color !== undefined ? { color: x.color } : {}) }, ...(this.w.title === this.name() ? { title: x.name } : {}) }) }); }
  modes() {
    const d = this.w.data, set = data => this.ctx.patch(this.w.id, { data }), mode = d.mode || 'together';
    const lead = d.team?.lead, pinned = d.team?.by === 'user' && lead, last = this.team ? [{ title: t('Led by') }, { label: t('Whoever they choose'), note: lead && !pinned ? this.who(lead)?.name : undefined, on: !pinned, act: () => this.setLead(null) }, ...this.list().map(m => ({ label: m.name, color: m.color, on: pinned === m.id, act: () => this.setLead(m.id) }))]
      : [{ title: t('Conclusion written by') }, { label: t('Nobody'), on: !d.synthesis, act: () => set({ synthesis: '' }) }, ...this.list().map(m => ({ label: m.name, color: m.color, on: d.synthesis === m.id, act: () => set({ synthesis: m.id }) }))];
    menu(this.chipB, [{ title: t('How they answer') }, { label: t('As a team'), note: t('a lead, agents, one result'), on: mode === 'team', act: () => set({ mode: 'team' }) }, { label: t('Together'), note: t('at the same time'), on: mode === 'together', act: () => set({ mode: 'together' }) }, { label: t('In turn'), note: t('each reads the others'), on: mode === 'inturn', act: () => set({ mode: 'inturn' }) },
      ...[2, 3, 4].map(n => ({ label: t('Debate, {n} rounds', { n }), on: mode === 'debate' && (d.rounds || 2) === n, act: () => set({ mode: 'debate', rounds: n }) })), ...last]);
  }
  addMember(x) {
    if (this.list().length >= 8) return fail(new Error('Eight participants at most.'));
    const taken = new Set(this.list().map(m => m.name.toLowerCase())); let n = x.name.slice(0, 56), i = 2; while (taken.has(n.toLowerCase())) n = `${x.name.slice(0, 56)} ${i++}`;
    const used = this.list().map(m => m.color), color = x.color ?? Array.from({ length: 8 }, (_, c) => c).find(c => !used.includes(c)) ?? 0;
    this.ctx.patch(this.w.id, { data: { members: [...this.list(), { name: n, ai: x.ai, model: x.model, color, ...(x.agent ? { agent: x.agent } : {}) }] } });
  }
  // ---- the team: who leads, who was created by whom, what each is doing ----
  get crew() { return this.w.crew || []; }
  who(id) { return this.list().find(m => m.id === id) || this.crew.find(a => a.id === id); }
  get lead() { return this.list().find(m => m.id === this.w.data.team?.lead) || null; }
  get turn() { let n = 0; for (const r of this.rows.values()) n = Math.max(n, r.m.turn); return n; }
  boss(id) { const a = this.crew.find(x => x.id === id), lead = this.lead; return !lead || id === lead.id ? null : a && this.who(a.parent) || lead; }
  level(id) { let n = 0; for (let b = this.boss(id); b && n < 3; b = this.boss(b.id)) n++; return n; }
  under(id) { const used = this.w.data.team?.used || []; return [...this.list().filter(m => used.includes(m.id)), ...this.crew].filter(x => this.boss(x.id)?.id === id); }
  state(id) {
    const last = [...this.rows.values()].filter(r => r.m.member === id && r.m.turn === this.turn).at(-1)?.m; if (last?.state === 'running') return 'working';
    if ((this.w.todo || []).includes(id) || last?.state === 'waiting') return 'queued'; if (this.w.busy && this.under(id).some(x => ['working', 'queued'].includes(this.state(x.id)))) return 'queued';
    return last && !VOTE.test(last.content.trim().split('\n').at(-1)) ? last.state : '';
  }
  syncTeam() {
    const all = this.list(), { lead } = this, n = this.crew.length; if (this.only && !this.who(this.only)) this.only = null; const only = this.only && this.who(this.only);
    this.paintHead(lead ? t('Led by {name}', { name: lead.name }) + (n ? ' · ' + (n === 1 ? t('1 agent') : t('{n} agents', { n })) : '') : all.length === 1 ? t('1 participant') : t('{n} participants', { n: all.length }));
    this.chipB.replaceChildren(icon('team', 13), h('span', { text: t('As a team') }), icon('down', 12)); if (this.whoB) { this.whoB.textContent = only ? t('To {names}', { names: only.name }) : ''; this.whoB.title = only ? t('Ask the whole team') : ''; }
    this.input.placeholder = !all.length ? t('Add participants first') : only ? t('Ask {names}…', { names: only.name }) : t('Give the team a goal…'); this.tree();
  }
  /** The hierarchy, drawn from who gave work to whom. */
  tree() {
    if (!this.team) return; const { lead } = this, said = { working: t('writing…'), queued: t('waiting'), done: t('done'), error: t('failed'), stopped: t('Stopped') };
    const mark = s => s === 'working' ? h('i', { class: 'live' }) : s === 'queued' ? dot(0) : s === 'done' ? icon('verifie', 13) : s === 'error' ? icon('alerte', 13) : null;
    const node = m => { const s = this.state(m.id), kids = this.under(m.id), top = m === lead, held = this.held(m.ai), note = held ? t('At its limit until {time}', { time: clock(held) }) : top ? t('Leads the team') : firstLine(m.brief) || short(m.model); const mk = mark(s); if (s === 'queued') mk.className = 'dot none';
      return h('li', {}, h('button', { class: `node ${s}${held ? ' held' : ''}${top ? ' chief' : ''}${this.only === m.id ? ' on' : ''}`, type: 'button', title: [m.name, short(m.model), m.brief].filter(Boolean).join('\n').slice(0, 600), onclick: e => this.nodeMenu(e.currentTarget, m) }, face(m.color, this.aiOf(m.ai), m.model, 16), h('span', {}, h('b', { text: m.name }), h('small', { text: note })), said[s] ? h('em', { role: 'img', 'aria-label': said[s], title: said[s] }, mk) : null), kids.length ? h('ul', {}, kids.map(node)) : null); };
    const used = new Set([lead?.id, ...(this.w.data.team?.used || [])]), rest = this.list().filter(m => !lead || !used.has(m.id)), n = this.crew.length;
    const chip = m => h('button', { class: 'member' + (this.only === m.id ? ' on' : '') + (this.held(m.ai) ? ' held' : ''), type: 'button', title: [`${m.name} · ${short(m.model)}`, this.held(m.ai) ? t('At its limit until {time}', { time: clock(this.held(m.ai)) }) : ''].filter(Boolean).join('\n'), onclick: e => this.nodeMenu(e.currentTarget, m) }, face(m.color, this.aiOf(m.ai), m.model, 14), h('span', { text: m.name }));
    const keep = this.side.scrollTop; this.side.classList.toggle('shut', !this.unfolded);
    this.side.replaceChildren(h('button', { class: 'crewbar', type: 'button', 'aria-expanded': String(!!this.unfolded), onclick: () => { this.unfolded = !this.unfolded; this.tree(); this.bottom(); } }, icon('team', 14), h('b', { text: t('Team') }), h('span', { class: 'faces' }, [lead, ...this.crew].filter(Boolean).slice(0, 7).map(m => face(m.color, this.aiOf(m.ai), m.model, 14))), icon('down', 13)),
      h('div', { class: 'crewin' }, lead ? h('ul', { class: 'tree' }, node(lead)) : h('p', { class: 'crewnote', text: t('With the first goal, they choose who leads. The hierarchy then builds itself here.') }),
        rest.length || this.edit ? h('div', { class: 'spare' }, h('h4', { text: lead ? t('Available') : t('Participants') }), h('div', {}, rest.map(chip), this.edit ? h('button', { class: 'member add', type: 'button', title: t('Add a participant'), 'aria-label': t('Add a participant'), onclick: e => aiMenu(e.currentTarget, this.ctx, { onPick: x => this.addMember(x) }) }, icon('plus', 13)) : null)) : null));
    this.side.scrollTop = keep;
  }
  redraw() { this.drawing ||= requestAnimationFrame(() => { this.drawing = 0; this.tree(); }); }
  /** The hierarchy has changed: the tree, and the messages that name its people. */
  crewed() { this.sync(); if (!this.team) return; const { turn } = this; for (const r of this.rows.values()) if (r.m.turn === turn || /\[\[(agent|lead):/.test(r.m.content)) this.paint(r); this.bottom(); }
  async setTeam(f) { const r = await attempt(f); if (r) { Object.assign(this.w, { crew: r.crew, todo: r.todo }); this.w.data.team = r.team; this.crewed(); } return r; }
  setLead(member) { return this.setTeam(() => this.ctx.api.put(`/api/windows/${this.w.id}/team/lead`, member ? { member } : {})); }
  reveal(id) { const r = [...this.rows.values()].filter(x => x.m.member === id).at(-1); if (!r) return; this.top = null; this.stick = false; r.open = true; this.paint(r); this.thread.scrollTo({ top: r.el.offsetTop - 14, behavior: calm() ? 'auto' : 'smooth' }); }
  nodeMenu(b, m) {
    const mine = this.crew.includes(m), { busy } = this.w, url = `/api/windows/${this.w.id}/team/${m.id}`, spoke = [...this.rows.values()].some(r => r.m.member === m.id), lead = this.lead?.id === m.id;
    menu(b, [{ title: `${this.aiOf(m.ai)?.name || t('AI unavailable')} · ${short(m.model)}` }, { icon: 'chat', label: t('See its work'), off: !spoke, act: () => this.reveal(m.id) }, ...(!this.edit ? [] : [this.only === m.id ? { icon: 'team', label: t('Ask the whole team'), act: () => this.everybody() } : { icon: 'at', label: t('Ask only {name}', { name: m.name }), act: () => { this.only = m.id; this.sync(); this.focus(); } },
      mine ? undefined : lead && this.w.data.team?.by === 'user' ? { icon: 'retry', label: t('Let them choose the lead again'), off: busy, act: () => this.setLead(null) } : { icon: 'team', label: t('Make {name} the lead', { name: m.name }), off: busy, act: () => this.setLead(m.id) },
      { icon: 'ai', label: t('Change the AI'), off: busy, act: () => setTimeout(() => mine ? aiMenu(b, this.ctx, { current: m, agents: false, onPick: x => this.setTeam(() => this.ctx.api.patch(url, { ai: x.ai, model: x.model })) }) : this.changeAi(b, m)) },
      mine ? { icon: 'agent', label: t('Keep in Agents'), act: async () => { if (await attempt(() => this.ctx.api.post('/api/agents', { name: m.name, color: m.color, ai: m.ai, model: m.model, instructions: m.brief, shared: false }))) say(t('Saved in Agents.')); } } : undefined,
      null, { icon: 'croix', label: t('Remove from the team'), off: busy, danger: true, act: () => mine ? this.setTeam(() => this.ctx.api.del(url)) : this.dropMember(m) }])]);
  }
  everybody() { this.only = null; this.skip.clear(); this.sync(); }
  dropMember(m) { const l = m.window && this.ctx.linkOf(this.w.id, m.window); l ? this.ctx.unlink(l) : this.ctx.patch(this.w.id, { data: { members: this.list().filter(x => x.id !== m.id) } }); }
  changeAi(b, m) { aiMenu(b, this.ctx, { current: m, onPick: x => this.ctx.patch(this.w.id, { data: { members: this.list().map(o => { if (o.id !== m.id) return o; const n = { ...o, ai: x.ai, model: x.model }; delete n.window; delete n.agent; if (x.agent) n.agent = x.agent; n.name = this.list().some(z => z.id !== m.id && z.name === x.name) ? o.name : x.name; return n; }) } }) }); }
  memberMenu(b, m) {
    const off = this.skip.has(m.id);
    menu(b, [{ title: short(m.model) }, { icon: 'chat', label: off ? t('Let {name} answer', { name: m.name }) : t('Leave out for now'), act: () => { off ? this.skip.delete(m.id) : this.skip.add(m.id); this.sync(); } }, { icon: 'at', label: t('Ask only {name}', { name: m.name }), act: () => { this.skip = new Set(this.list().filter(x => x.id !== m.id).map(x => x.id)); this.sync(); this.focus(); } }, this.skip.size ? { icon: 'talk', label: t('Ask everybody'), act: () => this.everybody() } : undefined,
      { icon: 'ai', label: t('Change the AI'), act: () => setTimeout(() => this.changeAi(b, m)) },
      null, { icon: 'croix', label: t('Remove from the discussion'), danger: true, act: () => this.dropMember(m) }]);
  }
  menu() {
    const busy = this.w.busy, any = this.rows.size > 0;
    return [{ icon: 'copy', label: t('Copy the conversation'), off: !any, act: () => copy(this.text()) }, { icon: 'telecharge', label: t('Download as Markdown'), off: !any, act: () => download(this.w.title + '.md', this.text(), 'text/markdown') },
      ...(this.edit ? [{ icon: 'note', label: t('Add instructions'), act: () => this.newRule() }, !this.group && { icon: 'talk', label: t('Start a discussion from here'), act: () => this.ctx.create('discussion', { near: this.w.id, link: [this.w.id] }) }, { icon: 'corbeille', label: t('Clear the conversation'), off: !any || busy, act: async () => { if (await ask(t('Clear the conversation?'), t('Every message of this window is deleted. The previews and notes stay.'), { yes: t('Clear'), danger: true })) attempt(() => this.ctx.api.del(`/api/windows/${this.w.id}/messages`)); } }] : []), null];
  }
  text() { return `# ${this.w.title}\n\n` + [...this.rows.values()].map(r => r.m).filter(m => m.content).map(m => `**${m.name}**\n\n${this.plain(m.content)}`).join('\n\n---\n\n') + '\n'; }
  /** Without the markers: a window leaves nothing, an agent and a vote their name. */
  plain(s) { const n = id => this.who(id)?.name || t('Agent'); return s.replace(/\[\[(window|missed|relay):[^\]]+\]\]\n?/g, '').replace(/\[\[agent:([^\]]+)\]\]/g, (_, id) => `**${n(id)}**`).replace(/\[\[lead:([^\]]+)\]\]/g, (_, id) => t('Votes for {name}', { name: n(id) })).trim(); }

  // ---- messages ----
  reset(list) { this.rows.clear(); this.thread.replaceChildren(); this.more = list.length >= 100; for (const m of list) this.message(m, true); if (this.team) for (const r of this.rows.values()) this.paint(r); if (!list.length) this.empty(); this.bottom(true); }
  bottom(force) {
    // In a discussion, the question stays at the top while the answers fill in below it.
    if (this.top?.el.isConnected) { this.thread.scrollTop = this.top.el.offsetTop - 14; return; }
    if (force) this.stick = true; if (this.stick) { this.thread.scrollTop = this.thread.scrollHeight; requestAnimationFrame(() => { if (this.stick) this.thread.scrollTop = this.thread.scrollHeight; }); }
  }
  async older() {
    if (!this.more || this.loading) return; this.loading = true; const first = [...this.rows.values()][0]?.m.seq, r = await attempt(() => this.ctx.api.get(`/api/windows/${this.w.id}/messages?before=${first}`)); this.loading = false; if (!r) return; this.more = r.messages.length >= 100;
    const was = this.thread.scrollHeight, old = this.rows; this.rows = new Map(); const nodes = r.messages.map(m => { const row = this.row(m); this.rows.set(m.id, row); return row.el; }); for (const [k, v] of old) this.rows.set(k, v); this.thread.prepend(...nodes); this.thread.scrollTop += this.thread.scrollHeight - was;
  }
  row(m) { const r = { m, el: h('article', { class: `msg ${m.role === 'user' ? 'me' : 'ai'}` }) }; this.paint(r); return r; }
  message(m, quiet) {
    const r = this.rows.get(m.id); if (r) { const was = r.m.state; r.m = m; this.paint(r); if (was !== m.state) this.redraw(); this.bottom(); return; }
    if (!this.rows.size) this.thread.replaceChildren(); const row = this.row(m); this.rows.set(m.id, row); this.thread.append(row.el); if (this.team) { this.redraw(); if (m.role === 'user') this.top = null; } else if (this.group && m.role === 'user' && !quiet) this.top = row; if (!quiet) this.bottom(m.role === 'user' && m.by === this.ctx.me.name);
  }
  delta({ message, at, text }) { const r = this.rows.get(message); if (!r) return; const c = r.m.content; if (at > c.length) return this.ctx.reload(); r.m.content = c.slice(0, at) + text; if (!r.due) r.due = requestAnimationFrame(() => { r.due = 0; this.paint(r); this.bottom(); }); }
  gone({ ids, all }) { if (all) this.rows.clear(); for (const id of ids || []) { this.rows.get(id)?.el.remove(); this.rows.delete(id); } if (!this.rows.size) this.empty(); }
  opened(line) {
    line = line.trim(); if (!line.startsWith('[[')) return null; const o = ORDER.exec(line), v0 = VOTE.exec(line), p = (o || v0) && this.who((o || v0)[1]);
    if (o) return h('button', { class: 'order', type: 'button', disabled: !p, title: p ? t('See its work') : '', onclick: () => this.reveal(p.id) }, p ? face(p.color, this.aiOf(p.ai), p.model) : icon('agent', 15), h('b', { text: p?.name || t('Agent removed') }), h('small', { text: p ? this.aiOf(p.ai)?.name || short(p.model) : '' }));
    if (v0) return h('span', { class: 'vote' }, p ? face(p.color, this.aiOf(p.ai), p.model, 14) : null, h('span', { text: t('Votes for {name}', { name: p?.name || '?' }) }));
    const rl = RELAY.exec(line); if (rl) return h('span', { class: 'vote relay' }, icon('retry', 14), h('span', { text: +rl[1] ? t('{to} takes over: {from} is at its limit until {time}', { to: rl[3], from: rl[2], time: clock(+rl[1] * 1000) }) : t('{to} takes over: {from} is at its limit', { to: rl[3], from: rl[2] }) }));
    const lost = MISSED.exec(line); if (lost) return h('span', { class: 'vote missed' }, icon('alerte', 14), h('span', { text: +lost[1] > 1 ? t('{n} changes were not applied', { n: +lost[1] }) : +lost[1] ? t('1 change was not applied') : t('No window to change with this title') }));
    const x = MARK.exec(line); if (!x) return null; const w = this.ctx.window(x[1]), v = w?.versions?.find(o => o.id === x[2]);
    return h('button', { class: 'made', type: 'button', disabled: !w, onclick: () => { this.ctx.board.go(w.id); w.view.choose?.(x[2]); } }, icon(w?.kind === 'note' ? 'note' : 'preview', 15), h('span', { text: w ? w.title : t('Window closed') }), h('small', { text: v ? (v.state === 'running' ? t('writing…') : t('version {n}', { n: v.n })) : '' }));
  }
  paint(r) {
    const { m, el } = r; el.className = `msg ${m.role === 'user' ? 'me' : 'ai'} ${m.state}`;
    if (m.role === 'user') { el.replaceChildren(m.by && m.by !== this.ctx.me.name ? h('small', { class: 'by', text: m.by }) : '', h('div', { class: 'bubble', text: m.content })); return; }
    const { team } = this, member = this.group && this.who(m.member), boss = team && this.turnLed(m) && this.boss(m.member), result = team && this.isResult(m), live = m.state === 'running' || m.state === 'waiting', text = h('div', { class: 'md' }, markdown(m.content, l => this.opened(l)));
    const parts = [this.group ? h('header', {}, face(member?.color ?? 9, this.aiOf(member?.ai), m.model), h('b', { text: m.name }), h('small', { text: boss ? t('for {name}', { name: boss.name }) : short(m.model) }), result ? h('span', { class: 'chip', text: t('Result') }) : null) : null, m.content ? text : null];
    if (team) { el.classList.add('lv' + (boss ? Math.min(2, this.level(m.member)) : 0)); el.classList.toggle('result', result); }
    if (live) parts.push(h('div', { class: 'pending', 'aria-label': t('Writing') }, h('i'), h('i'), h('i')));
    if (m.state === 'error') parts.push(h('div', { class: 'broken' }, icon('alerte', 14), h('span', { text: t(m.error || 'The reply failed.') })));
    if (m.state === 'stopped') parts.push(h('div', { class: 'halted', text: t('Stopped') }));
    if (!live) parts.push(h('footer', {}, m.content ? button('copy', t('Copy'), () => copy(this.plain(m.content))) : null, this.edit && (!team || result || !this.turnLed(m) || (m.state !== 'done' && !boss)) ? button('retry', t('Try again'), () => this.retry(m)) : null, this.edit && m.content ? button('at', t('Send to another window'), e => this.pass(e.currentTarget, m)) : null, h('small', { title: new Date(m.created).toLocaleString(), text: [m.ms > 1000 ? `${Math.round(m.ms / 1000)} s` : '', m.tokens ? t('{n} tokens', { n: m.tokens }) : ''].filter(Boolean).join(' · ') })));
    el.replaceChildren(...parts.filter(Boolean));
    // In a discussion, a long answer is folded so that all of them can be seen.
    if (this.group && m.content.length > (team ? 420 : 900) && !live && !r.open && !result) { text.classList.add('fold'); text.after(h('button', { class: 'unfold', type: 'button', text: t('Show all'), onclick: () => { r.open = true; this.paint(r); } })); }
  }
  // In a turn where work was given: false for a word with one of them only, and for the votes.
  turnLed(m) { return !!this.lead && !/\[\[lead:/.test(m.content) && [...this.rows.values()].some(r => r.m.turn === m.turn && r.m.content.includes('[[agent:')); }
  isResult(m) { if (m.state !== 'done' || !this.turnLed(m) || m.content.includes('[[agent:') || (this.w.busy && m.turn === this.turn)) return false; const all = [...this.rows.values()].filter(r => r.m.turn === m.turn && r.m.role !== 'user'), first = all.find(r => r.m.content.includes('[[agent:')); return all.at(-1)?.m.id === m.id && first?.m.member === m.member; }
  pass(b, m) {
    const to = this.ctx.windows().filter(w => w.id !== this.w.id && talks(w));
    menu(b, [{ title: t('Send to') }, ...to.map(w => ({ label: w.title, note: w.view.sub.textContent, color: w.data.color, act: () => { this.ctx.board.go(w.id); w.view.draft(t('{name} wrote:', { name: m.name }) + '\n\n' + this.plain(m.content) + '\n\n'); } })), to.length ? null : undefined, { icon: 'note', label: t('A new note'), act: () => this.ctx.create('note', { near: this.w.id, data: { guide: false }, content: this.plain(m.content), title: (this.plain(m.content).split('\n')[0].replace(/[#*_`]/g, '').trim() || t('Note')).slice(0, 60) }) }]);
  }
  draft(s) { this.input.value = s + this.input.value; this.input.dispatchEvent(new Event('input')); this.input.focus({ preventScroll: true }); this.input.setSelectionRange(this.input.value.length, this.input.value.length); }
  focus() { this.input.focus({ preventScroll: true }); }
  async send(text = this.input.value) {
    if (!text.trim() || this.w.busy || this.sending) return; if (!this.group && !this.w.data.ai) return this.pick(); if (this.group && !this.list().length) return fail(new Error('Add at least one participant first.'));
    const to = this.team ? this.only ? [this.only] : [] : this.skip.size ? this.list().filter(m => !this.skip.has(m.id)).map(m => m.id) : []; if (!this.team && this.skip.size && !to.length) return fail(new Error('Everybody is left out: choose who answers.'));
    this.sending = true; const own = text === this.input.value; if (own) { this.input.value = ''; this.fit(); this.goB.classList.remove('ready'); }
    try { await this.ctx.api.post(`/api/windows/${this.w.id}/messages`, { text, ...(to.length ? { to } : {}) }); } catch (e) { if (own && !this.input.value) { this.input.value = text; this.fit(); this.goB.classList.add('ready'); } fail(e); } finally { this.sending = false; }
  }
  stop() { attempt(() => this.ctx.api.post(`/api/windows/${this.w.id}/stop`)); }
  retry(m) { const last = Math.max(...[...this.rows.values()].map(r => r.m.turn)); if (m.turn !== last) { const q = [...this.rows.values()].find(r => r.m.turn === m.turn && r.m.role === 'user'); if (q) this.draft(q.m.content); return; } attempt(() => this.ctx.api.post(`/api/windows/${this.w.id}/retry`, m.member ? { member: m.member } : {})); }
  busy() { const b = !!this.w.busy; if (this.team && this.wasBusy && !b) this.ended(); this.wasBusy = b; if (this.team) this.redraw(); this.goB.classList.toggle('stop', b); this.goB.title = b ? t('Stop') : t('Send'); this.goB.setAttribute('aria-label', this.goB.title); this.goB.replaceChildren(icon(b ? 'stop' : 'send', 16)); }
  // The goal is reached: its last answer is the result, shown from its first line.
  ended() { const { turn } = this, follow = this.stick; let last; for (const r of this.rows.values()) if (r.m.turn === turn) { this.paint(r); last = r; } if (follow && last && this.isResult(last.m)) { this.top = last; this.bottom(); } }
  resized() { this.fit(); this.bottom(); }
}

// ---- versions, common to a preview and a note ----
class Made extends View {
  constructor(w, ctx) { super(w, ctx); this.verB = h('button', { class: 'ver', type: 'button', onclick: () => this.pickVersion() }); this.acts.append(this.verB); }
  get last() { return this.w.versions.at(-1); }
  get now() { return this.w.versions.find(v => v.id === this.shown) || this.last; }
  paintVersion() { const v = this.now; this.verB.replaceChildren(v ? `v${v.n}` : '', icon('down', 11)); this.verB.hidden = this.w.versions.length < 2; this.verB.title = t('Versions'); this.verB.classList.toggle('old', v !== this.last); }
  pickVersion() { menu(this.verB, [{ title: t('Versions') }, ...this.w.versions.slice().reverse().slice(0, 30).map(v => ({ label: `v${v.n}` + (v.author ? ` · ${v.author}` : ''), note: ago(v.created), on: v === this.now, act: () => this.choose(v.id) })), this.edit && this.now !== this.last ? null : undefined, this.edit && this.now !== this.last ? { icon: 'retry', label: t('Bring back this version'), act: () => this.restore() } : undefined], { end: true }); }
  choose(id) { this.shown = id === this.last?.id ? null : id; this.sync(true); }
  source() { const v = this.now; return v ? this.ctx.api.get('/api/versions/' + v.id).then(r => r.content) : Promise.resolve(''); }
  async restore() { const r = await attempt(async () => this.ctx.api.post(`/api/windows/${this.w.id}/versions`, { content: await this.source() })); if (r) { this.shown = null; say(t('This version is the current one again.')); } }
  maker() { const c = this.w.data.from && this.ctx.window(this.w.data.from); return c && talks(c) ? c : null; }
  askChange() { const c = this.maker(); if (!c) return; this.ctx.board.go(c.id); c.view.draft(t('In “{title}”: ', { title: this.w.title })); }
}

const DEVICES = { full: ['desk', 'Full width'], tablet: ['tablet', 'Tablet'], phone: ['phone', 'Phone'] };
class Preview extends Made {
  constructor(w, ctx) {
    super(w, ctx); this.frame = null; this.strip = h('div', { class: 'strip', hidden: true }); this.size = h('span', { class: 'wsize' }); this.area = h('div', { class: 'stagebox' });
    this.codeB = button('code', t('See the code'), () => { this.code = !this.code; this.sync(true); }); this.devB = button('desk', t('Width of the page'), () => menu(this.devB, Object.entries(DEVICES).map(([k, [i, l]]) => ({ icon: i, label: t(l), on: (w.data.device || 'full') === k, act: () => this.device(k) })), { end: true }));
    this.playB = button('present', t('Show only the page'), () => this.frame?.requestFullscreen?.().catch(() => say(t('This browser has no full screen for a page.'))), 'onlyfull');
    this.acts.append(this.size, this.codeB, this.devB, button('retry', t('Reload the page'), () => this.load(true)), this.playB);
    // Until the window is selected, the page inside does not take the wheel or the clicks.
    this.body = h('div', { class: 'wbody' }, this.area, h('div', { class: 'shield' }), this.strip);
    this.listen = e => { if (!this.frame || e.source !== this.frame.contentWindow || !e.data || typeof e.data.mosaik !== 'string') return; if (e.data.mosaik === 'escape') { if (document.fullscreenElement) return; ctx.board.full === w.id ? ctx.board.leave() : ctx.board.el.focus({ preventScroll: true }); } else if (e.data.mosaik === 'scroll') this.y = Math.max(0, Math.round(+e.data.y) || 0); else if (e.data.mosaik === 'error') this.trouble(String(e.data.text || '').slice(0, 500)); else if (e.data.mosaik === 'blocked') this.blocked(); };
    addEventListener('message', this.listen); this.sync();
  }
  destroy() { removeEventListener('message', this.listen); this.frame?.remove(); }
  device(k) { if (this.edit) this.ctx.patch(this.w.id, { data: { device: k } }); else { this.w.data.device = k; this.sync(); } }
  sync(force) {
    const v = this.now, run = v?.state === 'running', by = this.maker()?.title || v?.author || ''; this.paintHead(by); this.paintVersion();
    this.w.el?.classList.toggle('writing', run); this.size.textContent = run ? kb(this.bytes || v.size || 0) : ''; this.codeB.classList.toggle('on', !!this.code);
    const d = this.w.data.device || 'full'; this.devB.replaceChildren(icon(DEVICES[d][0], 16)); this.area.dataset.device = d;
    const key = this.code ? 'code:' + v?.id + v?.state : `${v?.id}:${!!this.w.data.web}`; if (key !== this.key || force) { this.key = key; this.code ? this.showCode() : this.load(); }
  }
  load(again) {
    const v = this.now; if (!again && v?.edit && v.state === 'running' && this.frame?.isConnected) return this.refresh();
    this.next = null; this.y = 0; this.strip.hidden = true; this.code = false; this.codeB.classList.remove('on'); if (again) this.key = `${v?.id}:${!!this.w.data.web}`; if (!v || (!v.size && v.state !== 'running')) { this.frame = null; this.area.replaceChildren(h('div', { class: 'nothing' }, h('p', { text: t('Empty. Link this window to a chat and ask for a page, or paste HTML.') }), this.edit ? h('button', { class: 'idea', type: 'button', text: t('Paste HTML'), onclick: () => this.editCode('') }) : null)); return; }
    this.frame = this.sheet(v); this.area.replaceChildren(this.frame);
  }
  sheet(v, y = 0) { return h('iframe', { title: this.w.title, sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', src: '/mosaik/preview/' + v.id + (y ? '#y=' + y : '') }); }
  // A page being changed is drawn behind the one on screen and takes its place
  // once loaded, where the reader was: no blank between two changes.
  refresh() {
    const v = this.now, old = this.frame; if (this.code || !v) return; if (!old?.isConnected) return this.load(true);
    if (this.next) { this.stale = true; return; }
    const f = this.next = this.sheet(v, this.y); f.classList.add('behind'); this.stale = false;
    const done = () => {
      if (this.next !== f) return; clearTimeout(late); this.next = null;
      if (old.isConnected) { old.remove(); f.classList.remove('behind'); this.frame = f; } else f.remove();
      if (this.stale) setTimeout(() => { if (this.stale && !this.next) this.refresh(); }, 250);
    };
    const late = setTimeout(done, 4000); f.addEventListener('load', done, { once: true }); this.area.append(f);
  }
  async showCode() { const s = await attempt(() => this.source()); if (s === undefined || !this.code) return; this.frame = null; this.area.replaceChildren(h('pre', { class: 'source', tabindex: '0' }, h('code', { text: s })), this.edit ? h('button', { class: 'btn sm editcode', type: 'button', onclick: () => this.editCode(s) }, icon('crayon', 13), t('Edit')) : ''); }
  editCode(s) {
    const a = h('textarea', { class: 'source', spellcheck: 'false', 'aria-label': t('Code of the page') }); a.value = s; this.frame = null;
    this.area.replaceChildren(a, h('div', { class: 'editbar' }, h('button', { class: 'btn sm', type: 'button', text: t('Cancel'), onclick: () => this.load(true) }), h('button', { class: 'btn sm solid', type: 'button', text: t('Save a version'), onclick: async () => { const r = await attempt(() => this.ctx.api.post(`/api/windows/${this.w.id}/versions`, { content: a.value })); if (r) { this.code = false; this.shown = null; this.sync(true); } } }))); a.focus({ preventScroll: true });
  }
  trouble(text) {
    if (!text || this.now?.state === 'running' && !this.w.el) return; const c = this.edit && this.maker(); this.strip.hidden = false;
    this.strip.replaceChildren(icon('alerte', 14), h('span', { text, title: text }), c ? h('button', { type: 'button', text: t('Ask {name} to fix it', { name: c.view.name?.() || c.title }), onclick: () => { this.strip.hidden = true; const m = `The page in the window "${this.w.title}" reports this error: ${text}\nFind the cause and write the corrected page.`; if (c.kind === 'chat' && !c.busy) c.view.send(m); else { this.ctx.board.go(c.id); c.view.draft(m); } } }) : '', button('croix', t('Dismiss'), () => { this.strip.hidden = true; }));
  }
  blocked() { if (this.w.data.web || !this.strip.hidden) return; this.strip.hidden = false; this.strip.replaceChildren(icon('globe', 14), h('span', { text: t('This page asks for resources from the web.') }), this.edit ? h('button', { type: 'button', text: t('Allow'), onclick: () => this.web() }) : '', button('croix', t('Dismiss'), () => { this.strip.hidden = true; })); }
  async web() { if (!this.w.data.web && !await ask(t('Allow resources from the web?'), t('The page may then load scripts, fonts and images from other sites, and send them what it holds. It still has no access to Mosaik.'), { yes: t('Allow') })) return; this.ctx.patch(this.w.id, { data: { web: !this.w.data.web } }); }
  progress(size, rev) { this.bytes = size; const v = this.now; if (v?.state === 'running') this.size.textContent = kb(size); if (rev && rev !== this.rev) { this.rev = rev; if (v === this.last) this.refresh(); } }
  version(v) { if (v.state === 'running') { this.shown = null; this.bytes = 0; this.code = false; this.rev = 0; } }
  menu() {
    const v = this.now, c = this.maker();
    return [this.edit && c ? { icon: 'crayon', label: t('Ask for a change'), act: () => this.askChange() } : undefined, { icon: 'tab', label: t('Open in a new tab'), off: !v, act: () => window.open('/mosaik/preview/' + v.id, '_blank', 'noopener') }, { icon: 'copy', label: t('Copy the code'), off: !v, act: async () => copy(await this.source()) }, { icon: 'telecharge', label: t('Download the page'), off: !v, act: async () => { const s = await attempt(() => this.source()); if (s !== undefined) download(this.w.title + '.html', s, 'text/html'); } },
      this.edit ? { icon: 'globe', label: t('Resources from the web'), on: !!this.w.data.web, act: () => this.web() } : undefined, null];
  }
}

class Note extends Made {
  constructor(w, ctx) {
    super(w, ctx); this.page = h('div', { class: 'md paper', tabindex: '-1', ondblclick: () => this.start() }); this.area = h('textarea', { class: 'paper', 'aria-label': t('Text of the note'), placeholder: t('Write in Markdown…'), hidden: true });
    this.area.addEventListener('input', () => { this.typed = true; clearTimeout(this.timer); this.timer = setTimeout(() => this.save(), 700); }); this.area.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== this.area && !document.hidden) this.finish(); }, 120));
    this.area.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); this.finish(); ctx.board.el.focus({ preventScroll: true }); } });
    this.editB = this.edit ? button('crayon', t('Edit'), () => this.editing ? this.finish() : this.start()) : null; this.acts.append(this.editB || ''); this.band = h('button', { class: 'forwhom', type: 'button', hidden: true, disabled: !this.edit, onclick: () => this.give(this.band) }); this.body = h('div', { class: 'wbody' }, this.band, this.page, this.area); this.sync();
  }
  sync(force) {
    const v = this.now; this.linked(); this.paintVersion(); this.w.el?.classList.toggle('writing', v?.state === 'running');
    if (this.editing && !force) return; if (this.shown) { this.source().then(s => this.show(s), fail); return; } this.show(this.w.content || '');
  }
  show(s) { this.page.replaceChildren(...(s.trim() ? markdown(s) : [h('div', { class: 'nothing' }, h('p', { text: this.edit ? t('An empty note. Double-click to write.') : t('An empty note.') }))])); }
  version(v) { if (v.state === 'running') this.shown = null; }
  progress() { if (this.pulling) return; this.pulling = true; setTimeout(async () => { this.pulling = false; const v = this.last; if (v?.state !== 'running') return; try { this.show((await this.ctx.api.get('/api/versions/' + v.id)).content); } catch { /* the end will tell */ } }, 350); }
  /** A line under the header says who follows it, or who reads it. */
  linked() {
    const to = this.ctx.near(this.w.id).filter(talks), guide = isGuide(this.w), maker = this.maker(), names = to.filter(w => guide || w !== maker).map(w => w.view.whom()); this.band.hidden = !names.length; this.band.classList.toggle('guide', guide); this.paintHead(maker?.title || (names.length ? '' : this.now?.author) || '');
    const who = names.length > 2 ? t('{n} windows', { n: names.length }) : names.join(', '); this.band.replaceChildren(icon(guide ? 'note' : 'copy', 13), h('span', { text: guide ? t('Instructions for {names}', { names: who }) : t('Read by {names}', { names: who }) })); this.band.title = names.join(', ');
  }
  give(from = this.moreB) {
    const { ctx, w } = this, to = ctx.windows().filter(talks); if (!to.length) return say(t('Add a chat first.'));
    menu(from, [{ title: t('Give this note to') }, ...to.map(c => { const l = ctx.linkOf(w.id, c.id); return { label: c.title, note: c.view.sub.textContent, color: c.data.color ?? 0, on: !!l, act: () => l ? ctx.unlink(l) : ctx.stick(w, c) }; })], { end: from === this.moreB });
  }
  start() { if (!this.edit || this.last?.state === 'running') return; this.shown = null; this.editing = true; this.typed = false; this.mine = null; this.area.value = this.w.content || ''; this.page.hidden = true; this.area.hidden = false; this.editB.replaceChildren(icon('verifie', 16)); this.area.focus({ preventScroll: true }); }
  async save() { if (!this.typed) return; this.typed = false; const content = this.area.value; this.w.content = content; const r = await attempt(() => this.ctx.api.post(`/api/windows/${this.w.id}/versions`, { content, ...(this.mine ? { replace: this.mine } : {}) })); if (r) this.mine = r.version.id; }
  finish() { if (!this.editing) return; clearTimeout(this.timer); this.save(); this.editing = false; this.page.hidden = false; this.area.hidden = true; this.editB.replaceChildren(icon('crayon', 16)); this.sync(true); }
  destroy() { clearTimeout(this.timer); this.save(); }
  focus() { this.start(); }
  menu() { const guide = isGuide(this.w), set = v => this.ctx.patch(this.w.id, { data: { guide: v } }); return [...(this.edit ? [{ title: t('For the AIs it is given to') }, { label: t('Instructions'), note: t('they follow it'), on: guide, act: () => set(true) }, { label: t('Document'), note: t('they only read it'), on: !guide, act: () => set(false) }, null, { icon: 'at', label: t('Give to a chat…'), act: () => this.give() }] : []), this.edit && !guide && this.maker() ? { icon: 'crayon', label: t('Ask for a change'), act: () => this.askChange() } : undefined, { icon: 'copy', label: t('Copy the text'), act: async () => copy(await this.source()) }, { icon: 'telecharge', label: t('Download as Markdown'), act: async () => download(this.w.title + '.md', await this.source(), 'text/markdown') }, null]; }
}

export const view = (w, ctx) => new ({ chat: Chat, discussion: Chat, preview: Preview, note: Note }[w.kind])(w, ctx);
export { closePop };
