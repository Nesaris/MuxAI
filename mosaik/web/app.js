// The shell of Mosaik: menu, tabs, home, agents, AIs, and the page of a canvas.
// Every right is checked again by the server; the interface only leaves out
// what would be refused.
import { Api, appliquerTheme, basculeTheme, dialogue, pageComptes, pageSecurite, porte } from './socle/compte.js';
import { installerDisposition } from './socle/disposition.js';
import { updateNotice } from './socle/updates.js';
import { Board, bounds } from './board.js';
import { LANGS, lang, setLang, t } from './i18n.js';
import { translateBase } from './socle-i18n.js';
import { ago, aiLogo, ask, askText, attempt, button, closePop, dot, fail, h, icon, menu, phone, popover, say, snack, touch } from './ui.js';
import { aiMenu, isGuide, talks, view } from './windows.js';
import { logo as brandLogo } from './logos.js';
const SERVICE = 'Mosaik', NS = 'http://www.w3.org/2000/svg', PAGE = Math.random().toString(36).slice(2, 12);
const svg = (tag, a = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); e.append(...kids); return e; };
// Three windows and the link between them.
export const logo = (size = 18) => svg('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', fill: 'currentColor' }, svg('rect', { x: 2.5, y: 3, width: 8, height: 10.5, rx: 2.2 }), svg('rect', { x: 13.5, y: 3, width: 8, height: 7, rx: 2.2 }), svg('rect', { x: 13.5, y: 13, width: 8, height: 8, rx: 2.2 }), svg('path', { d: 'M6.5 13v2.2a2.3 2.3 0 0 0 2.3 2.3h5', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9 }));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('mosaik:' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('mosaik:' + k, JSON.stringify(v)); } catch { /* memory only */ } } };

document.documentElement.lang = lang; translateBase(document.body); appliquerTheme();
const api = new Api({ surDeconnexion: () => parent.location.reload() });
const account = await api.get('/api/me'), admin = false, editor = true;
const updates = null;

const S = { version: '', me: { id: account.id, name: account.identifiant, role: account.role }, canvases: [], projects: [], agents: [], ais: [], limits: [], hub: false, busy: new Map() };
let tabs = store.get('tabs', []), open = null, route = { page: '', id: null }, ready = false;
const canvasOf = id => S.canvases.find(c => c.id === id);

// ---- frame ----
const railBody = h('div', { class: 'railbody' }), work = h('div', { class: 'row work' }), tabsEl = h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('Open canvases') }), tools = h('div', { class: 'ctools' }), stage = h('div', { class: 'stage' }), screen = h('div', { class: 'screen', hidden: true });
const who = h('button', { class: 'who', type: 'button', title: account.identifiant, 'aria-label': t('Account'), text: account.identifiant.slice(0, 2).toUpperCase(), onclick: () => accountMenu() });
// What this page says to MuxAI, which shows it in a frame and checks who is speaking. The message is posted by a
// statement, never as the value a function returns: Safari names MuxAI itself as the sender of a message posted
// by a tail call, and MuxAI then rightly ignores it.
const framed = parent !== window;
function tell(what) { parent.postMessage(what, location.origin); }
const logout = () => { if (framed) tell('mosaik:exit'); else location.assign('/'); };
const app = h('div', { class: 'app' },
  h('nav', { class: 'rail', 'aria-label': t('Menu') }, h('div', { class: 'mark' }, h('span', { class: 'g' }, logo(17)), h('b', { text: SERVICE }), h('span', { class: 'st-marque' }, h('span', { class: 'g' }, logo(18)), h('span', {}, h('b', { text: SERVICE }))), button('search', t('Search') + ' (Ctrl K)', () => palette(), 'find')), railBody,
    h('div', { class: 'railcard exit' }, work, h('button', { class: 'btn sm flat plein', type: 'button', title: t('Back to MuxAI'), 'aria-label': t('Back to MuxAI'), onclick: logout }, icon('sortie', 14), h('span', { text: t('Back to MuxAI') })))),
  h('div', { class: 'voile-rail', onclick: () => app.classList.remove('menu-ouvert') }),
  h('main', { class: 'main' }, updates?.bar, h('header', { class: 'top' }, h('button', { class: 'ghost menu', type: 'button', 'aria-label': t('Menu'), onclick: () => app.classList.toggle('menu-ouvert') }, icon('menu')), tabsEl, h('div', { class: 'topright' }, tools, basculeTheme(), who)), stage, screen));

function accountMenu() {
  menu(who, [{ title: account.identifiant }, { icon: 'globe', label: t('Language'), note: LANGS[lang], act: () => setTimeout(() => menu(who, Object.entries(LANGS).map(([k, l]) => ({ label: l, on: k === lang, act: () => { setLang(k); location.reload(); } })), { end: true })) }, null, { icon: 'sortie', label: t('Back to MuxAI'), act: logout }], { end: true });
}

// Opened by itself, Mosaik makes room for the keyboard of a tablet; in its frame, MuxAI does it.
if (!framed && window.visualViewport) for (const n of ['resize', 'scroll']) visualViewport.addEventListener(n, () => { const v = visualViewport, kb = Math.abs(v.scale - 1) < 0.02 && innerHeight - v.height > 120; app.style.cssText = kb ? `position:fixed;inset:0 0 auto;height:${v.height}px;transform:translateY(${Math.max(0, v.offsetTop)}px)` : ''; });

const more = store.get('rail', {}), shut = new Set(store.get('shut', []));
function nav(ic, label, href, { count = '', cls = '', extra = null, on = route.hash === href } = {}) { return h('button', { class: `nav ${cls}${on ? ' on' : ''}`, type: 'button', title: label, 'aria-current': on ? 'page' : null, onclick: () => go(href) }, ic ? icon(ic) : null, h('span', { text: label }), extra, count !== '' ? h('span', { class: 'cnt', text: count }) : null); }
function canvasRows(list, key) {
  const n = more[key] ? list.length : 5, busy = c => [...S.busy.values()].includes(c.id);
  return [...list.slice(0, n).map(c => nav('canvas', c.title, '#/c/' + c.id, { extra: busy(c) ? h('i', { class: 'live', title: t('Replies running') }) : c.shared ? icon('utilisateurs', 12) : null })), list.length > 5 ? h('button', { class: 'nav railmore', type: 'button', onclick: () => { more[key] = !more[key]; store.set('rail', more); rail(); } }, h('span', { text: more[key] ? t('Show less') : t('{n} more', { n: list.length - 5 }) })) : null];
}
function rail() {
  const free = S.canvases.filter(c => !c.project), add = (label, act) => editor ? button('plus', label, act) : null;
  const project = p => { const list = S.canvases.filter(c => c.project === p.id), open_ = !shut.has(p.id); return h('div', { class: 'proj' }, h('button', { class: 'nav', type: 'button', 'aria-expanded': String(open_), title: p.name, onclick: () => { open_ ? shut.add(p.id) : shut.delete(p.id); store.set('shut', [...shut]); rail(); }, oncontextmenu: e => { e.preventDefault(); projectMenu(e.currentTarget, p); } }, icon('folder'), h('span', { text: p.name }), h('span', { class: 'cnt', text: list.length })), button('more', t('Actions of the project'), e => projectMenu(e.currentTarget, p), 'pm'), open_ ? h('div', { class: 'inside' }, list.length ? canvasRows(list, p.id) : h('button', { class: 'nav railmore', type: 'button', onclick: () => newCanvas({ project: p.id }) }, h('span', { text: t('New canvas') }))) : null); };
  railBody.replaceChildren(h('div', { class: 'grp' }, nav('home', t('Home'), '#/'), nav('agent', t('Agents'), '#/agents', { count: S.agents.length || '' }), nav('ai', t('AIs'), '#/ais', { count: S.ais.length || '' })),
    h('div', { class: 'grp lists' }, h('span', {}, t('Projects'), add(t('New project'), newProject)), S.projects.length ? S.projects.map(project) : editor ? h('button', { class: 'nav railmore', type: 'button', onclick: newProject }, h('span', { text: t('Create a first project') })) : null),
    h('div', { class: 'grp lists' }, h('span', {}, S.projects.length ? t('No project') : t('Canvases'), add(t('New canvas'), () => newCanvas())), canvasRows(free, 'free')));
  const n = S.busy.size; work.replaceChildren(h('i', { class: n ? 'live' : 'idle' }), h('span', { text: n === 1 ? t('1 reply running') : n ? t('{n} replies running', { n }) : t('Nothing running') }));
}
function top() {
  tabs = tabs.filter(id => !ready || canvasOf(id)); store.set('tabs', tabs);
  const busy = new Set(S.busy.values()), tab = (id) => { const c = canvasOf(id), on = route.id === id; return h('div', { class: 'tab' + (on ? ' on' : '') }, h('button', { type: 'button', role: 'tab', 'aria-selected': String(on), title: c?.title, onclick: () => go('#/c/' + id), onauxclick: e => { if (e.button === 1) closeTab(id); }, ondblclick: () => on && open?.canvas.edit && renameCanvas(c) }, busy.has(id) ? h('i', { class: 'live' }) : null, h('span', { text: c?.title || '…' })), button('croix', t('Close the tab'), () => closeTab(id))); };
  tabsEl.replaceChildren(h('div', { class: 'tab home' + (route.page === 'home' ? ' on' : '') }, h('button', { type: 'button', role: 'tab', 'aria-selected': String(route.page === 'home'), onclick: () => go('#/') }, icon('home', 15), h('span', { text: t('Home') }))), ...tabs.map(tab), editor ? button('plus', t('New canvas'), () => newCanvas(), 'addtab') : '');
  requestAnimationFrame(() => { const el = tabsEl.querySelector('.tab.on'); if (el) { const l = el.offsetLeft - tabsEl.offsetLeft; if (l < tabsEl.scrollLeft || l + el.offsetWidth > tabsEl.scrollLeft + tabsEl.clientWidth) tabsEl.scrollLeft = l - 40; } });
  const c = open?.canvas; tools.replaceChildren(...(c ? [...(c.edit ? [button('plus',t('Create'), e => createMenu(open.board.at({clientX:innerWidth/2,clientY:innerHeight/2}),e),'touch-create')] : []),!c.edit ? h('span', { class: 'chip', text: t('Read only') }) : c.shared ? h('span', { class: 'chip', title: c.owner ? t('Shared by {name}', { name: c.owner }) : '', text: t('Shared') }) : null, button('more', t('Actions of the canvas'), e => canvasMenu(e.currentTarget, canvasOf(c.id) || c), 'ghost')].filter(Boolean) : []));
  document.title = c ? `${c.title} · ${SERVICE}` : SERVICE;
}
const paint = () => { rail(); top(); if (route.page === 'home') home(); };
function closeTab(id) { const i = tabs.indexOf(id); tabs = tabs.filter(x => x !== id); if (route.id === id) go(tabs[i] || tabs[i - 1] ? '#/c/' + (tabs[i] || tabs[i - 1]) : '#/'); else top(); }

// ---- where we are ----
function go(hash) { app.classList.remove('menu-ouvert'); if (location.hash === hash) return follow(); location.hash = hash; }
async function follow() {
  const hash = location.hash || '#/', [, a = '', id] = hash.split('/'); closePop();
  const page = a === 'c' && id ? 'canvas' : ['agents', 'ais'].includes(a) && (a !== 'accounts' || admin) ? a : 'home';
  route = { page, id: page === 'canvas' ? id : null, hash: page === 'home' ? '#/' : hash };
  if (open && open.canvas.id !== route.id) leaveCanvas();
  screen.hidden = page !== 'canvas'; stage.hidden = page === 'canvas'; app.classList.toggle('on-canvas', page === 'canvas');
  if (page === 'canvas') { if (!canvasOf(id)) { route = { page: 'home', id: null, hash: '#/' }; history.replaceState(null, '', '#/'); fail(new Error('Canvas not found.')); return follow(); } if (!tabs.includes(id)) tabs.push(id); rail(); top(); return openCanvas(id); }
  rail(); top(); stage.scrollTop = 0;
  stage.classList.toggle('base-page', page === 'security' || page === 'accounts'); if (page === 'home') home(); else if (page === 'agents') agentsPage(); else if (page === 'ais') aisPage(); else stage.replaceChildren(page === 'security' ? pageSecurite(api, { service: SERVICE }) : pageComptes(api, { service: SERVICE }));
}

// ---- canvases and projects ----
const freeTitle = () => { const all = new Set(S.canvases.map(c => c.title)); let i = 1; while (all.has(t('Canvas {n}', { n: i }))) i++; return t('Canvas {n}', { n: i }); };
const sketch = () => svg('svg', { viewBox: '0 0 120 64', class: 'sketch', 'aria-hidden': 'true' }, svg('path', { d: 'M60 25v14M53 32h14', class: 'p' }));
async function makeCanvas(title = freeTitle(), project) {
  const r = await attempt(() => api.post('/api/canvases', { title, project: project || undefined })); if (!r) return null;
  if (!canvasOf(r.canvas.id)) S.canvases.unshift(r.canvas); go('#/c/' + r.canvas.id); return r.canvas;
}
async function newCanvas({ project = '' } = {}) {
  if (!editor) return;
  const name = h('input', { class: 'field', maxlength: 80, value: freeTitle(), 'aria-label': t('Name') }), where = h('select', { class: 'field', 'aria-label': t('Project') }, h('option', { value: '', text: t('No project') }), S.projects.map(p => h('option', { value: p.id, text: p.name, selected: p.id === project })));
  setTimeout(() => name.select()); name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); name.closest('.dialogue').querySelector('.pied button:last-child').click(); } });
  const ok = await dialogue({ titre: t('New canvas'), large: true, contenu: [h('div', { class: S.projects.length ? 'row2 formrow' : 'formrow' }, h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('Name') }), name), S.projects.length ? h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('Project') }), where) : null)], boutons: [{ texte: t('Cancel'), classe: 'flat', valeur: false }, { texte: t('Create'), classe: 'solid', valeur: true }] });
  if (ok) makeCanvas(name.value.trim() || freeTitle(), where.value);
}
async function newProject() { const name = await askText(t('New project'), { label: t('Name'), yes: t('Create') }); if (name) attempt(() => api.post('/api/projects', { name })); }
function projectMenu(b, p) {
  if (!editor) return; menu(b, [{ title: p.name }, { icon: 'plus', label: t('New canvas'), act: () => newCanvas({ project: p.id }) }, { icon: 'crayon', label: t('Rename'), act: async () => { const name = await askText(t('Rename the project'), { value: p.name }); if (name) attempt(() => api.patch('/api/projects/' + p.id, { name })); } }, null, { icon: 'corbeille', label: t('Delete the project'), danger: true, act: async () => { if (await ask(t('Delete the project “{name}”?', { name: p.name }), t('Its canvases are kept, outside any project.'), { yes: t('Delete'), danger: true })) attempt(() => api.del('/api/projects/' + p.id)); } }]);
}
async function renameCanvas(c) { const title = await askText(t('Rename the canvas'), { value: c.title }); if (title) attempt(() => api.patch('/api/canvases/' + c.id, { title })); }
function canvasMenu(b, c) {
  const own = c.mine && editor;
  menu(b, [{ title: c.title }, c.edit ? { icon: 'crayon', label: t('Rename'), act: () => renameCanvas(c) } : undefined, editor ? { icon: 'copy', label: t('Duplicate'), act: async () => { const r = await attempt(() => api.post(`/api/canvases/${c.id}/duplicate`, { title: t('{name} (copy)', { name: c.title }).slice(0, 80) })); if (r) { if (!canvasOf(r.canvas.id)) S.canvases.unshift(r.canvas); go('#/c/' + r.canvas.id); } } } : undefined,
    own ? { icon: 'utilisateurs', label: c.shared ? t('Make private') : t('Share with everybody here'), act: async () => { if (c.shared || await ask(t('Share “{name}”?', { name: c.title }), t('Every account of this service will see it. Members can change it, readers only look.'), { yes: t('Share') })) { const r = await attempt(() => api.patch('/api/canvases/' + c.id, { shared: !c.shared })); if (r) say(r.canvas.shared ? t('Shared') : t('Private again')); } } } : undefined,
    own ? { icon: 'folder', label: t('Move to a project'), act: () => setTimeout(() => menu(b, [{ title: t('Move to a project') }, ...S.projects.map(p => ({ icon: 'folder', label: p.name, on: c.project === p.id, act: () => attempt(() => api.patch('/api/canvases/' + c.id, { project: p.id })) })), c.project ? { label: t('No project'), icon: 'croix', act: () => attempt(() => api.del(`/api/canvases/${c.id}/project`)) } : undefined, { icon: 'plus', label: t('New project'), act: async () => { const name = await askText(t('New project'), { label: t('Name'), yes: t('Create') }), r = name && await attempt(() => api.post('/api/projects', { name })); if (r) attempt(() => api.patch('/api/canvases/' + c.id, { project: r.project.id })); } }], { end: true })) } : undefined,
    own ? null : undefined, own ? { icon: 'corbeille', label: t('Delete'), danger: true, act: async () => { if (await ask(t('Delete “{name}”?', { name: c.title }), t('Its windows, messages, previews and notes are deleted for good.'), { yes: t('Delete'), danger: true })) attempt(() => api.del('/api/canvases/' + c.id)); } } : undefined], { end: true });
}

// ---- home ----
let filter = 'all', shown = 24;
function mini(c) {
  if (!c.windows.length) return h('div', { class: 'mini empty' }, icon('canvas', 22)); const b = bounds(c.windows), m = Math.max(b.w, b.h) * 0.06;
  return h('div', { class: 'mini' }, svg('svg', { viewBox: `${b.x - m} ${b.y - m} ${b.w + 2 * m} ${b.h + 2 * m}`, 'aria-hidden': 'true' }, ...c.windows.flatMap(w => [svg('rect', { x: w.x, y: w.y, width: w.w, height: w.h, rx: 26, class: `m c${w.color % 10} k-${w.kind}` }), svg('rect', { x: w.x + 30, y: w.y + 30, width: Math.min(w.w - 60, w.w * 0.42), height: 30, rx: 15, class: `t c${w.color % 10}` })])));
}
function home() {
  const all = S.canvases, shared = all.some(c => c.shared), list = all.filter(c => filter === 'all' || (filter === 'mine' ? c.mine : c.shared));
  const card = c => h('article', { class: 'card canvascard' }, h('button', { class: 'cover', type: 'button', onclick: () => go('#/c/' + c.id) }, mini(c), h('span', { class: 'info' }, h('b', { text: c.title }), h('small', { text: [c.windows.length === 1 ? t('1 window') : t('{n} windows', { n: c.windows.length }), c.owner || (c.project && S.projects.find(p => p.id === c.project)?.name), ago(c.updated)].filter(Boolean).join(' · ') }))), c.shared ? h('span', { class: 'chip', text: t('Shared') }) : null, button('more', t('Actions of the canvas'), e => canvasMenu(e.currentTarget, c)));
  stage.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'headrow' }, h('div', {}, h('h1', { class: 'title', text: all.length ? t('Canvases') : t('Start a canvas') }), h('p', { class: 'lede', text: t('Several AIs side by side, and what they make.') })), h('div', { class: 'actions' }, shared ? h('div', { class: 'views' }, [['all', t('All')], ['mine', t('Mine')], ['shared', t('Shared')]].map(([k, l]) => h('button', { class: 'view' + (filter === k ? ' on' : ''), type: 'button', 'aria-pressed': String(filter === k), text: l, onclick: () => { filter = k; home(); } }))) : null, editor ? h('button', { class: 'btn solid', type: 'button', onclick: () => newCanvas() }, icon('plus', 15), t('New canvas')) : null)),
    ready && !S.ais.length ? noAi() : null, list.length ? h('div', { class: 'canvases' }, list.slice(0, shown).map(card)) : all.length ? h('div', { class: 'card' }, h('p', { class: 'vide', text: t('No canvas here yet.') })) : editor ? h('div', { class: 'starts one' }, h('button', { class: 'card start', type: 'button', onclick: () => makeCanvas() }, sketch(), h('b', { text: t('Blank') }), h('small', { text: t('An empty canvas, to arrange as you like.') }))) : h('div', { class: 'card' }, h('p', { class: 'vide', text: t('Nobody has shared a canvas yet.') })),
    list.length > shown ? h('button', { class: 'btn showmore', type: 'button', text: t('Show more'), onclick: () => { shown += 24; home(); } }) : null));
}
const noAi = () => h('div', { class: 'note info noai' }, icon('ai', 16), h('div', {}, h('b', { text: t('No AI is connected yet.') }), ' ', S.hub ? t('Those allowed in the Hub appear here by themselves.') : t('Add your Ollama, or a service you have a key for.')), admin && route.page !== 'ais' ? h('button', { class: 'btn sm', type: 'button', text: t('Connect an AI'), onclick: () => go('#/ais') }) : null);

// ---- agents ----
const aiName = ref => S.ais.find(a => a.ref === ref)?.name || t('AI unavailable');
function agentsPage() {
  const card = a => h('article', { class: 'card agent' }, h('header', {}, dot(a.color), h('h2', { text: a.name }), a.shared ? h('span', { class: 'chip', text: a.mine ? t('Shared') : t('From another account') }) : null, a.mine && editor ? button('more', t('Actions of the agent'), e => menu(e.currentTarget, [{ icon: 'crayon', label: t('Edit'), act: () => editAgent(a) }, { icon: 'copy', label: t('Duplicate'), act: () => editAgent({ ...a, id: null, name: t('{name} (copy)', { name: a.name }).slice(0, 60), shared: false }) }, null, { icon: 'corbeille', label: t('Delete'), danger: true, act: async () => { if (await ask(t('Delete “{name}”?', { name: a.name }), t('The windows that use it keep their messages and answer with the same AI, without its instructions.'), { yes: t('Delete'), danger: true })) attempt(() => api.del('/api/agents/' + a.id)); } }], { end: true })) : null),
    h('p', { class: 'instr' + (a.instructions ? '' : ' none'), text: a.instructions || t('No instructions.') }), h('footer', {}, aiLogo(S.ais.find(i => i.ref === a.ai), a.model, 14), h('span', { text: `${aiName(a.ai)} · ${a.model.split('/').pop()}` })));
  stage.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'headrow' }, h('div', {}, h('h1', { class: 'title', text: t('Agents') }), h('p', { class: 'lede', text: t('An AI with a role: its name, its model and the instructions it always follows. Use it in any chat or discussion.') })), editor && S.ais.length ? h('div', { class: 'actions' }, h('button', { class: 'btn solid', type: 'button', onclick: () => editAgent() }, icon('plus', 15), t('New agent'))) : null),
    !S.ais.length ? noAi() : null, S.agents.length ? h('div', { class: 'agents' }, S.agents.map(card)) : S.ais.length ? h('div', { class: 'agents' }, editor ? IDEAS().map(i => h('button', { class: 'card start idea2', type: 'button', onclick: () => editAgent(i) }, h('b', {}, dot(i.color), i.name), h('small', { text: i.instructions }))) : h('div', { class: 'card' }, h('p', { class: 'vide', text: t('No agent yet.') }))) : null));
}
const IDEAS = () => [{ name: t('Critic'), color: 5, instructions: t('Look for what is wrong, missing or risky in what you are given. Be specific and say how to fix each point.') }, { name: t('Designer'), color: 3, instructions: t('You design clear, sober web pages. Always give a complete page in a preview window, readable on a phone.') }, { name: t('Summariser'), color: 2, instructions: t('Sum up in five points at most, the most important first. No introduction.') }];
async function editAgent(a = {}) {
  let ai = a.ai || S.ais[0]?.ref, model = a.model || S.ais[0]?.models[0]?.id, color = a.color ?? S.agents.length % 8;
  const name = h('input', { class: 'field', maxlength: 60, value: a.name || '' }), instructions = h('textarea', { class: 'field tall', maxlength: 20000, placeholder: t('What it must do, how it answers, what it must avoid…') }); instructions.value = a.instructions || '';
  const pick = h('button', { class: 'field pickfield', type: 'button', onclick: () => aiMenu(pick, { state: S }, { current: { ai, model }, agents: false, onPick: x => { ai = x.ai; model = x.model; label(); } }) }), label = () => pick.replaceChildren(aiLogo(S.ais.find(i => i.ref === ai), model), h('span', { text: ai ? `${aiName(ai)} · ${String(model).split('/').pop()}` : t('Pick an AI') }), icon('down', 14)); label();
  const sw = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': t('Colour') }), draw = () => sw.replaceChildren(...Array.from({ length: 10 }, (_, i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(i === color), 'aria-label': t('Colour {n}', { n: i + 1 }), class: i === color ? 'on' : '', onclick: () => { color = i; draw(); } }, dot(i)))); draw();
  const shared = h('button', { class: 'toggle', type: 'button', role: 'switch', 'aria-checked': String(!!a.shared), 'aria-label': t('Usable by every account'), onclick: () => shared.setAttribute('aria-checked', String(shared.getAttribute('aria-checked') !== 'true')) }), err = h('p', { class: 'erreur', role: 'alert' });
  await dialogue({ titre: a.id ? t('Edit the agent') : t('New agent'), large: true, contenu: [h('div', { class: 'row2 formrow' }, h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('Name') }), name), h('div', { class: 'champ' }, h('span', { class: 'lbl', text: t('AI') }), pick)), h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('Instructions') }), instructions), h('div', { class: 'champ' }, h('span', { class: 'lbl', text: t('Colour') }), sw), h('div', { class: 'champ inlinef' }, h('span', { text: t('Usable by every account') }), shared), err],
    boutons: [{ texte: t('Cancel'), classe: 'flat', valeur: false }, { texte: t('Save'), classe: 'solid', agir: async () => { if (!name.value.trim()) { err.textContent = t('Give it a name.'); return false; } const b = { name: name.value.trim(), color, ai, model, instructions: instructions.value.trim(), shared: shared.getAttribute('aria-checked') === 'true' }; try { await (a.id ? api.put('/api/agents/' + a.id, b) : api.post('/api/agents', b)); return true; } catch (e) { err.textContent = t(e.message); return false; } } }] });
}

// ---- AIs ----
async function aisPage(refresh) {
  const box = h('div', { class: 'page' }); if (route.page !== 'ais') return; if (!stage.querySelector('.aispage')) stage.replaceChildren(box);
  if (refresh) { const r = await attempt(() => api.get('/api/ais?refresh=1')); if (r) S.ais = r.ais; } const own = admin ? await attempt(() => api.get('/api/connectors')) : null; if (route.page !== 'ais') return;
  const fam = { local: t('Local'), cloud: t('Cloud'), subscription: t('Subscription') }, hub = S.ais.filter(a => a.source === 'hub'), others = S.ais.filter(a => a.source !== 'hub');
  const row = (a, end) => { const all = a.models.map(m => m.name || m); return h('div', { class: 'flowrow' }, h('div', { class: 'itile' }, brandLogo(a.brand, 20) || icon('ai')), h('div', {}, h('strong', { text: a.name }), h('small', { title: all.join(', '), text: all.length ? all.slice(0, 4).join(', ') + (all.length > 4 ? ` ${t('and {n} more', { n: all.length - 4 })}` : '') : t('No model') })), h('div', { class: 'fin' }, end)); };
  const group = (title, note, rows, empty) => h('section', { class: 'card' }, h('header', {}, h('h2', { text: title }), note), rows.length ? rows : h('p', { class: 'vide', text: empty }));
  const mine = own ? own.connectors.map(c => row({ name: c.name, brand: c.brand, models: c.models }, [h('span', { class: 'chip', text: c.enabled ? c.label : t('Off') }), h('button', { class: 'btn sm flat', type: 'button', text: t('Edit'), onclick: () => editConnector(own.kinds, c) })])) : others.map(a => row(a, h('span', { class: 'chip', text: fam[a.family] })));
  stage.replaceChildren(h('div', { class: 'page aispage' }, h('div', { class: 'headrow' }, h('div', {}, h('h1', { class: 'title', text: t('AIs') }), h('p', { class: 'lede', text: t('The ones every canvas can use. A key is kept encrypted and never shown again.') })), h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: e => { e.currentTarget.setAttribute('aria-busy', 'true'); aisPage(true); } }, icon('retry', 14), t('Refresh')), admin ? h('button', { class: 'btn solid', type: 'button', onclick: () => editConnector(own.kinds) }, icon('plus', 15), t('Connect an AI')) : null)),
    h('div', { class: 'stack' }, S.hub ? group(t('From the Hub'), null, hub.map(a => row(a, h('span', { class: 'chip', text: fam[a.family] }))), own?.hub?.error ? t('The Hub did not answer: {why}', { why: t(own.hub.error) }) : t('The Hub allows no AI for Mosaik yet. Add one in the Hub, under AIs.')) : null, admin || others.length ? group(t('Connected here'), null, mine, t('None. Add an Ollama of your network, or a service you have a key for.')) : null)));
}
async function editConnector(kinds, c = null) {
  let list = c?.models || []; const chosen = new Set(list);
  const kind = h('select', { class: 'field' }, kinds.map(k => h('option', { value: k.kind, text: k.label, selected: k.kind === (c?.kind || 'ollama') }))), info = () => kinds.find(k => k.kind === kind.value);
  const name = h('input', { class: 'field', maxlength: 40, value: c?.name || '' }), url = h('input', { class: 'field mono', maxlength: 300, value: c?.url || '', spellcheck: false, autocapitalize: 'none' }), key = h('input', { class: 'field mono', type: 'password', maxlength: 500, autocomplete: 'new-password', placeholder: c?.hasKey ? t('Already set: leave empty to keep it') : '' });
  const models = h('div', { class: 'models' }), err = h('p', { class: 'erreur', role: 'alert' }), test = h('button', { class: 'btn', type: 'button', onclick: () => probe() }, t('Test and list the models')), on = h('button', { class: 'toggle', type: 'button', role: 'switch', 'aria-checked': String(c?.enabled ?? true), 'aria-label': t('Usable'), onclick: () => on.setAttribute('aria-checked', String(on.getAttribute('aria-checked') !== 'true')) });
  const typed = h('input', { class: 'field mono', placeholder: t('Name of a model'), 'aria-label': t('Name of a model'), onkeydown: e => { if (e.key === 'Enter' && typed.value.trim()) { e.preventDefault(); list = [...new Set([...list, typed.value.trim()])]; chosen.add(typed.value.trim()); typed.value = ''; draw(); } } });
  const draw = () => models.replaceChildren(...list.slice(0, 200).map(m => h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: chosen.has(m), onchange: e => e.target.checked ? chosen.add(m) : chosen.delete(m) }), h('span', { text: m })))); draw();
  const kindChanged = () => { const k = info(); url.placeholder = k.url || 'https://ai.example.org/v1'; if (!c) { name.placeholder = k.label; } }; kind.addEventListener('change', () => { if (!c) { list = []; chosen.clear(); draw(); } kindChanged(); }); kindChanged();
  const base = () => ({ kind: kind.value, ...(url.value.trim() ? { url: url.value.trim() } : {}), ...(key.value ? { key: key.value.trim() } : {}) });
  async function probe() { err.textContent = ''; test.setAttribute('aria-busy', 'true'); try { const r = await api.post('/api/connectors/models', { ...base(), ...(c ? { id: c.id } : {}) }); list = [...new Set([...r.models, ...chosen])]; if (!chosen.size) for (const m of list.slice(0, 5)) chosen.add(m); draw(); if (!r.models.length) err.textContent = t('It answers, but gives no model: type a name.'); } catch (e) { err.textContent = t(e.message); } finally { test.removeAttribute('aria-busy'); } }
  const ok = await dialogue({ titre: c ? t('Edit the connection') : t('Connect an AI'), large: true, contenu: [h('div', { class: 'row2 formrow' }, h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('Kind') }), kind), h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('Name') }), name)), h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('Address') }), url), h('label', { class: 'champ' }, h('span', { class: 'lbl', text: t('API key') }), key), h('div', { class: 'champ' }, h('span', { class: 'lbl', text: t('Models') }), h('div', { class: 'modelbar' }, test, typed), models), h('div', { class: 'champ inlinef' }, h('span', { text: t('Usable') }), on), err],
    boutons: [...(c ? [{ texte: t('Remove'), classe: 'flat danger', valeur: 'remove' }] : []), { texte: t('Cancel'), classe: 'flat', valeur: false }, { texte: t('Save'), classe: 'solid', agir: async () => {
      if (typed.value.trim()) chosen.add(typed.value.trim()); if (!chosen.size) { await probe(); if (!chosen.size) { err.textContent ||= t('Choose at least one model.'); return false; } }
      try { const b = { ...base(), name: name.value.trim() || info().label, models: [...chosen], enabled: on.getAttribute('aria-checked') === 'true' }; await (c ? api.put('/api/connectors/' + c.id, b) : api.post('/api/connectors', b)); say(t('Connected.')); return true; } catch (e) { err.textContent = t(e.message); return false; } } }] });
  if (ok === 'remove' && await ask(t('Remove “{name}”?', { name: c.name }), t('The windows that use it stop answering until another AI is chosen.'), { yes: t('Remove'), danger: true })) attempt(() => api.del('/api/connectors/' + c.id));
}

// ---- the page of a canvas ----
const cams = store.get('cams', {}), drafts = new Map(); let bar, zoomB, camTimer;
function leaveCanvas() { for (const w of open.board.items.values()) w.view.destroy(); open.board.destroy(); open = null; screen.replaceChildren(); app.classList.remove('is-full'); }
const mark = w => { w.busy = S.busy.has(w.id) || w.busy; return w; };
function addWindow(w, o) { const { board, ctx } = open; if (board.items.has(w.id)) return board.items.get(w.id); w.versions ||= []; w.view = view(mark(w), ctx); board.add(w, o); w.view.sync(); if (w.busy) board.busy(w.id, true); w.view.resized(); named(w.id); hint(); return w; }
async function openCanvas(id) {
  if (open?.canvas.id === id) return; const r = await attempt(() => api.get('/api/canvases/' + id)); if (route.id !== id || open?.canvas.id === id) return; if (!r) return go('#/');
  const edit = r.canvas.edit, cam = phone() ? null : cams[id];
  const board = new Board({ edit, camera: cam && [cam.x, cam.y, cam.k].every(Number.isFinite) ? cam : null, on: {
    layout: list => attempt(() => api.post(`/api/canvases/${id}/layout`, { windows: list, page: PAGE })), select: () => {}, link: (a, b) => { if (!linkOf(a, b)) attempt(() => api.post(`/api/canvases/${id}/links`, { a, b })); }, unlink: l => unlink(l),
    linked: l => { for (const x of [l.a, l.b]) board.items.get(x)?.view.linked(); }, sticks: (w, over) => w.kind === 'note' && talks(over) && !linkOf(w.id, over.id), stick: (w, over, was) => stick(w, over, was),
    create: (p, e, from) => createMenu(p, e, from), close: closeWindows, full: f => { app.classList.toggle('is-full', !!f); for (const w of board.items.values()) w.view.wide(w.id === f); document.querySelector('.snack')?.remove(); },
    camera: c => { if (zoomB) zoomB.textContent = Math.round(c.k * 100) + ' %'; clearTimeout(camTimer); camTimer = setTimeout(() => { if (open?.canvas.id !== id) return; cams[id] = { x: Math.round(c.x), y: Math.round(c.y), k: c.k }; const keys = Object.keys(cams); while (keys.length > 60) delete cams[keys.shift()]; store.set('cams', cams); }, 400); } } });
  const near = wid => [...board.links.values()].flatMap(l => l.a === wid ? [l.b] : l.b === wid ? [l.a] : []).map(x => board.items.get(x)).filter(Boolean);
  const stick = async (w, over, was) => { const x = await attempt(() => api.post(`/api/canvases/${id}/links`, { a: w.id, b: over.id })); if (open?.board !== board) return; const back = () => { if (was && board.items.has(w.id)) { board.shift(w, was); board.changed([w.id]); } }; if (!x) return back(); board.link(x.link); if (!board.visible(w, 0.9)) board.bring(w); const who = over.view.whom(); snack(isGuide(w) ? t('{name} now follows “{title}”', { name: who, title: w.title }) : t('{name} now reads “{title}”', { name: who, title: w.title }), t('Undo'), () => { unlink(x.link.id); back(); }); };
  const linkOf = (a, b) => [...board.links.values()].find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a))?.id, unlink = lid => attempt(() => api.del('/api/links/' + lid));
  const ctx = { api, board, edit, drafts, state: S, me: S.me, window: wid => board.items.get(wid), windows: () => [...board.items.values()], linkOf, unlink, near, stick, close: closeWindows, create, reload: sync, patch: async (wid, b) => { const x = await attempt(() => api.patch('/api/windows/' + wid, b)); if (x) windowChanged({ window: x.window }); } };
  open = { canvas: r.canvas, board, ctx }; screen.replaceChildren(board.el, toolbar(edit, board)); for (const w of r.windows) addWindow(w); for (const l of r.links) board.link(l); for (const w of board.items.values()) w.view.sync(); for (const w of r.windows) board.busy(w.id, w.busy);
  if (edit) drops(board); if (!board.placed) board.fit(false); else board.draw(); hint(); top();
}
function toolbar(edit, board) {
  const b = (ic, label, act, cls = '') => h('button', { class: 'tb ' + cls, type: 'button', title: label, 'aria-label': label, onclick: e => act(e.currentTarget) }, icon(ic, 17), h('span', { text: label }));
  zoomB = h('button', { class: 'tb zoom', type: 'button', title: t('Actual size'), onclick: () => board.zoom(1 / board.cam.k) });
  const small = (ic, label, act, cls = '') => h('button', { class: 'tb only ' + cls, type: 'button', title: label, 'aria-label': label, onclick: act }, icon(ic, 17));
  return bar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('Canvas') }, edit ? small('tidy', t('Tidy up'), () => board.tidy(), 'wide') : null, small('fit', t('See everything'), () => board.fit()), small('minus', t('Zoom out'), () => board.zoom(0.8), 'wide'), zoomB, small('plus', t('Zoom in'), () => board.zoom(1.25), 'wide'));
}
function hint() { if (!open) return; screen.querySelector('.hintbox')?.remove(); if (open.board.items.size) return; screen.append(h('div', { class: 'hintbox' }, h('b', { text: t('An empty canvas') }), h('p', { text: open.canvas.edit ? (phone() || touch() ? '+ · ' + t('Create') : t('Right-click or double-click to add a window.')) : t('Nothing has been added yet.') }))); }
// A team: the chats of the canvas when there are several, else every AI there is.
function newTeam(o = {}) {
  const chats = open.ctx.windows().filter(w => w.kind === 'chat' && w.data.ai).length, taken = new Set(), name = n => { let x = n.slice(0, 56), i = 2; while (taken.has(x.toLowerCase())) x = `${n.slice(0, 56)} ${i++}`; taken.add(x.toLowerCase()); return x; };
  create('discussion', { ...o, title: t('Team'), data: { mode: 'team', ...(chats < 2 ? { members: S.ais.filter(a => a.models.length).slice(0, 8).map((a, i) => ({ name: name(a.name), ai: a.ref, model: a.models[0].id, color: i })) } : {}) }, ...(chats < 2 ? { link: o.link || [] } : {}) });
}
const lastAi = () => { const l = store.get('ai', null); return l && S.ais.some(a => a.ref === l.ai && a.models.some(m => m.id === l.model)) ? l : null; };
function newChat(anchor, o = {}) {
  const add = x => { store.set('ai', { ai: x.ai, model: x.model }); create('chat', { ...o, title: x.name, data: { ai: x.ai, model: x.model, ...(x.agent ? { agent: x.agent } : {}), color: x.color ?? open.ctx.windows().filter(w => w.kind === 'chat').length % 8 } }); };
  if (S.ais.length === 1 && S.ais[0].models.length === 1 && !S.agents.length) return add({ ai: S.ais[0].ref, model: S.ais[0].models[0].id, name: S.ais[0].name });
  aiMenu(anchor, open.ctx, { current: lastAi() || {}, onPick: add });
}
function createMenu(p, e, from) {
  const at = { x: e.clientX, y: e.clientY }, o = { ...(from ? { link: [from] } : {}), at: p };
  menu(null, [{ icon: 'chat', label: t('New chat'), act: () => setTimeout(() => { const a = h('i', { class: 'anchor' }); a.style.left = at.x + 'px'; a.style.top = at.y + 'px'; document.body.append(a); newChat(a, o); setTimeout(() => a.remove(), 60000); }) }, { icon: 'talk', label: t('Discussion'), act: () => create('discussion', o) }, { icon: 'team', label: t('Team'), act: () => newTeam(o) }, { icon: 'preview', label: t('Preview'), act: () => create('preview', o) }, { icon: 'note', label: t('Note'), act: () => create('note', o) }, ...(from ? [] : [null, { icon: 'tidy', label: t('Tidy up'), act: () => open.board.tidy() }, { icon: 'fit', label: t('See everything'), act: () => open.board.fit() }])], { at });
}
const SIZES = { chat: [380, 514], discussion: [860, 700], preview: [720, 520], note: [380, 420] };
async function create(kind, { near, link, at, title, data, content } = {}) {
  if (!open?.canvas.edit) return; const { board, canvas, ctx } = open, sel = [...board.sel], all = ctx.windows(); if (board.full) board.leave();
  // A discussion gathers the selected chats, or every chat of the canvas.
  if (kind === 'discussion' && !link) { const chats = all.filter(w => w.kind === 'chat'), some = chats.filter(w => board.sel.has(w.id)); link = (some.length > 1 ? some : chats).slice(0, 8).map(w => w.id); if (!at && link.length) { const b = bounds(link.map(id => board.items.get(id))), [w] = SIZES.discussion, y = b.y + b.h + 130, x = b.x + (b.w - w) / 2; if (!all.some(o => o.x < x + w && x < o.x + o.w && o.y < y + 700 && y < o.y + o.h)) at = { x, y, exact: true }; } }
  // A note added while a chat is selected is stuck to it.
  if (!near && !at) { near = sel.length === 1 ? sel[0] : null; if (kind === 'note' && !link && near && talks(board.items.get(near))) link = [near]; } if (!near && !at && !all.length) { const c = board.center(), [w, hh] = SIZES[kind]; at = { x: c.x - w / 2, y: c.y - hh / 2, exact: true }; }
  const names = { discussion: t('Discussion'), preview: t('Preview'), note: t('Note'), chat: t('Chat') };
  const r = await attempt(() => api.post(`/api/canvases/${canvas.id}/windows`, { kind, title: title || names[kind], ...(at ? { x: Math.round(at.exact ? at.x : at.x - 40), y: Math.round(at.exact ? at.y : at.y - 20) } : near ? { near } : {}), ...(data ? { data } : {}), ...(content ? { content } : {}), ...(link?.length ? { link } : {}) })); if (!r || open?.canvas.id !== canvas.id) return;
  const w = addWindow({ ...r.window, messages: [], versions: r.version ? [r.version] : [], content: content || '' }, { fresh: true }); if (phone()) board.enter(w.id); else if (!board.bring(w)) board.go(w.id); if (kind !== 'preview' && !(kind === 'note' && content)) setTimeout(() => w.view.focus(), 60); return w;
}
async function closeWindows(ids) {
  if (!open?.canvas.edit) return; const { board, canvas } = open, busy = ids.some(id => S.busy.has(id)); if (busy && !await ask(t('Close while it is answering?'), t('The reply is stopped.'), { yes: t('Close') })) return;
  const done = []; for (const id of ids) { const x = await attempt(() => api.del('/api/windows/' + id)); if (x) { done.push(id); goneWindow(id); } } if (!done.length) return; board.el.focus({ preventScroll: true });
  snack(done.length === 1 ? t('Window closed') : t('{n} windows closed', { n: done.length }), t('Undo'), async () => { for (const id of done) await attempt(() => api.post(`/api/windows/${id}/restore`)); if (open?.canvas.id === canvas.id) sync(); });
}
function goneWindow(id) { const w = open?.board.items.get(id); if (!w) return; w.view.destroy(); open.board.remove(id); named(id); hint(); }
/** The messages that name this window or version say what it is now. */
function named(id) { for (const c of open.ctx.windows()) if (c.view?.rows) for (const r of c.view.rows.values()) if (r.m.content.includes(id)) c.view.paint(r); }
function drops(board) {
  board.el.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  board.el.addEventListener('drop', async e => {
    if (!e.dataTransfer.files.length) return; e.preventDefault(); const p = board.at(e), over = board.items.get(e.target.closest?.('.win')?.dataset.id); let i = 0;
    for (const f of [...e.dataTransfer.files].slice(0, 5)) {
      if (f.size > 900_000) { fail(new Error('This file is too big.')); continue; } const text = await f.text(); if (text.includes('\u0000')) { fail(new Error('Only text files can be dropped here.')); continue; }
      if (over && (over.kind === 'chat' || over.kind === 'discussion')) { over.view.draft(`${f.name}\n\`\`\`\n${text.slice(0, 90_000)}\n\`\`\`\n\n`); continue; }
      const html = /\.(html?|svg)$/i.test(f.name); await create(html ? 'preview' : 'note', { at: { x: p.x + i * 60, y: p.y + i++ * 60 }, title: f.name.slice(0, 80), content: text, ...(html ? {} : { data: { guide: false } }) });
    } });
}

// ---- live ----
function windowChanged({ window: w, isNew, version, content }) {
  if (!open || w.canvas !== open.canvas.id) return; const { board, ctx } = open; let o = board.items.get(w.id);
  if (!o) {
    o = addWindow({ ...w, messages: [], versions: version ? [version] : [], content: content || '' }, { fresh: true }); const from = w.data.from && board.items.get(w.data.from);
    if (isNew && from && !board.full) { if (board.sel.has(from.id) && Date.now() - board.touched > 1500) { if (!board.visible(o)) board.show([from, o], { max: 1 }); } else if (!board.visible(o, 0.3)) snack(t('“{title}” was added to the canvas', { title: o.title }), t('Show'), () => board.go(o.id)); } else if (isNew && from && board.full) snack(t('“{title}” was added to the canvas', { title: o.title }), t('Show'), () => { board.leave(); board.go(o.id); });
    return;
  }
  Object.assign(o, { title: w.title, data: w.data }); if (content !== undefined) o.content = content;
  if (version) { const i = o.versions.findIndex(v => v.id === version.id); if (i >= 0) o.versions[i] = version; else o.versions.push(version); o.view.version?.(version); }
  o.view.sync(); for (const n of ctx.near(o.id)) n.view.linked(); board.drawMap(); if (version) named(version.id);
}
let syncing = null;
/** Brings the open canvas in line with the server, without touching what has not changed. */
function sync() {
  return syncing ||= (async () => {
    const { canvas, board } = open || {}; if (!canvas) return; const r = await attempt(() => api.get('/api/canvases/' + canvas.id)); if (!r || open?.canvas.id !== canvas.id) return; open.canvas = r.canvas;
    const ids = new Set(r.windows.map(w => w.id)); for (const id of [...board.items.keys()]) if (!ids.has(id)) goneWindow(id);
    for (const w of r.windows) {
      const o = board.items.get(w.id); if (!o) { addWindow(w); continue; } Object.assign(o, { title: w.title, data: w.data, busy: w.busy, crew: w.crew, todo: w.todo }); if (w.versions) { o.versions = w.versions; o.content = w.content; }
      if (w.messages) { const old = [...o.view.rows.values()].map(x => x.m), sig = l => l.map(m => m.id + m.state + m.content.length).join(); if (sig(old.slice(-w.messages.length)) !== sig(w.messages)) o.view.reset(w.messages); } o.view.busy(); o.view.sync();
    }
    board.remote(r.windows); const links = new Set(r.links.map(l => l.id)); for (const id of [...board.links.keys()]) if (!links.has(id)) board.unlink(id); for (const l of r.links) board.link(l); for (const w of r.windows) board.busy(w.id, w.busy); hint(); top();
  })().finally(() => { syncing = null; });
}
// MuxAI brings this page on screen once it is drawn: its fonts are loaded and a frame went by. A page that is not
// shown yet may wait seconds for its turn to paint (Safari), so a short delay counts as drawn too.
function arrived() {
  if (!framed) return;
  let said = false; const say = () => { if (!said) { said = true; tell('mosaik:ready'); } };
  document.fonts.ready.then(() => { requestAnimationFrame(say); setTimeout(say, 120); });
}
async function refresh() {
  const s = await attempt(() => api.get('/api/state')); if (!s) return; Object.assign(S, s, { busy: new Map(s.busy.map(b => [b.window, b.canvas])) }); const first = !ready; ready = true;
  if (first) { follow(); return arrived(); } if (route.id && !canvasOf(route.id)) return go('#/'); paint(); if (open) sync();
}
function live() {
  const es = new EventSource('/mosaik/api/events'), on = (n, f) => es.addEventListener(n, e => { const d = JSON.parse(e.data); f(d); }), here = f => d => { const w = open?.board.items.get(d.window || d.message?.window); if (w) f(w, d); };
  let late; es.onerror = () => { clearTimeout(late); late = setTimeout(() => { if (es.readyState !== 1) app.classList.add('offline'); if (es.readyState === 2) { es.close(); live(); } }, 4000); };
  on('hello', () => { clearTimeout(late); app.classList.remove('offline'); refresh(); });
  on('canvas', d => { const i = S.canvases.findIndex(c => c.id === d.canvas); if (i >= 0) S.canvases[i] = d.item; else S.canvases.unshift(d.item); S.canvases.sort((a, b) => b.updated - a.updated); if (open?.canvas.id === d.canvas) { const was = open.canvas.edit; open.canvas = { ...open.canvas, ...d.item }; if (was !== d.item.edit) { leaveCanvas(); openCanvas(d.canvas); } } paint(); });
  on('canvas-gone', d => { S.canvases = S.canvases.filter(c => c.id !== d.canvas); tabs = tabs.filter(x => x !== d.canvas); if (route.id === d.canvas) go('#/'); else paint(); });
  on('projects', d => { S.projects = d.projects; paint(); }); on('refresh', async d => { const r = await attempt(() => api.get(d.what === 'agents' ? '/api/agents' : '/api/ais')); if (!r) return; if (d.what === 'agents') S.agents = r.agents; else S.ais = r.ais; paint(); if (open) for (const w of open.ctx.windows()) w.view.sync(); if (route.page === 'agents') agentsPage(); if (route.page === 'ais') aisPage(); });
  on('window', windowChanged); on('window-gone', d => goneWindow(d.window)); on('reload', d => { if (open?.canvas.id === d.canvas) sync(); });
  on('layout', d => { if (d.page !== PAGE && open?.canvas.id === d.canvas) open.board.remote(d.windows); }); on('link', d => { if (open?.canvas.id === d.canvas) open.board.link(d.link); }); on('link-gone', d => { if (open?.canvas.id === d.canvas) open.board.unlink(d.link); });
  on('message', here((w, d) => w.view.message?.(d.message))); on('messages-gone', here((w, d) => w.view.gone?.(d))); on('delta', here((w, d) => w.view.delta?.(d))); on('writing', here((w, d) => w.view.progress?.(d.size, d.rev)));
  on('team', here((w, d) => { w.data.team = d.team; w.crew = d.crew; w.todo = d.todo; w.view.crewed?.(); }));
  on('limits', d => { S.limits = d.limits; if (open) for (const w of open.board.items.values()) if (w.kind === 'discussion') w.view.crewed?.(); });
  on('busy', d => { d.busy ? S.busy.set(d.window, d.canvas) : S.busy.delete(d.window); const w = open?.board.items.get(d.window); if (w) { w.busy = d.busy; w.view.busy(); open.board.busy(w.id, d.busy); } rail(); top(); });
  addEventListener('pagehide', () => es.close(), { once: true }); addEventListener('pageshow', e => { if (e.persisted) location.reload(); }, { once: true });
}

// ---- the search box ----
function palette() {
  document.querySelector('.palette')?.remove(); closePop(); const before = document.activeElement, input = h('input', { type: 'search', placeholder: t('Search a canvas, a window, an action…'), 'aria-label': t('Search'), autocomplete: 'off' }), list = h('div', { class: 'plist', role: 'listbox' }); let at = 0, rows = [];
  const close = () => { el.remove(); before?.focus?.({ preventScroll: true }); }, el = h('div', { class: 'palette', onpointerdown: e => { if (e.target === el) close(); } }, h('div', { class: 'pbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Search') }, h('label', {}, icon('search', 17), input), list));
  const items = [...(open ? open.ctx.windows().map(w => ({ ic: { chat: 'chat', discussion: w.data.mode === 'team' ? 'team' : 'talk', preview: 'preview', note: 'note' }[w.kind], label: w.title, note: w.view.sub.textContent || t('Window'), act: () => open.board.go(w.id) })) : []), ...S.canvases.map(c => ({ ic: 'canvas', label: c.title, note: ago(c.updated), act: () => go('#/c/' + c.id) })), ...(editor ? [{ ic: 'plus', label: t('New canvas'), act: () => newCanvas() }, { ic: 'folder', label: t('New project'), act: newProject }] : []), ...(open?.canvas.edit ? [{ ic: 'chat', label: t('New chat'), act: () => newChat(zoomB) }, { ic: 'talk', label: t('New discussion'), act: () => create('discussion') }, { ic: 'team', label: t('New team'), act: () => newTeam() }, { ic: 'tidy', label: t('Tidy up'), act: () => open.board.tidy() }] : []), { ic: 'agent', label: t('Agents'), act: () => go('#/agents') }, { ic: 'ai', label: t('AIs'), act: () => go('#/ais') }, { ic: 'bouclier', label: t('Security'), act: () => go('#/security') }];
  const norm = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), draw = () => { const q = norm(input.value.trim()); rows = items.filter(i => q.split(/\s+/).every(p => norm(`${i.label} ${i.note || ''}`).includes(p))).slice(0, 9); at = Math.max(0, Math.min(at, rows.length - 1)); list.replaceChildren(...(rows.length ? rows.map((r, i) => h('button', { type: 'button', role: 'option', 'aria-selected': String(i === at), onclick: () => { close(); r.act(); } }, icon(r.ic, 16), h('span', { text: r.label }), r.note ? h('small', { text: r.note }) : null)) : [h('p', { class: 'vide', text: t('Nothing found.') })])); };
  input.addEventListener('input', () => { at = 0; draw(); }); el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % (rows.length || 1); draw(); } else if (e.key === 'Enter' && rows[at]) { e.preventDefault(); close(); rows[at].act(); } });
  draw(); document.body.append(el); input.focus();
}

document.body.append(app); installerDisposition({ rail: app.querySelector('nav.rail') });
document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('.voile')) { e.preventDefault(); palette(); } });
addEventListener('hashchange', () => { if (ready) follow(); }); live();
