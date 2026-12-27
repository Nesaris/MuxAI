// Small pieces shared by every screen: icons, popovers, notices, dialogs.
// Nothing is ever injected as markup: everything goes through h(), as text.
import { ajouterPictos, dialogue, h, icone, toast } from './socle/compte.js';
import { lang, t } from './i18n.js';
import { brandOf, logo } from './logos.js';
export { h, icone as icon };

ajouterPictos({
  home: '<path d="M4 11.2 12 4.5l8 6.7V19a1 1 0 0 1-1 1h-4.6v-5.4H9.6V20H5a1 1 0 0 1-1-1z"/>',
  canvas: '<rect x="3.5" y="4" width="7" height="9" rx="1.6"/><rect x="13.5" y="4" width="7" height="6" rx="1.6"/><rect x="8" y="16" width="12.5" height="4.5" rx="1.6"/>',
  chat: '<path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.8V16h-1A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z"/>',
  talk: '<path d="M4.5 4.5h10A1.5 1.5 0 0 1 16 6v5a1.5 1.5 0 0 1-1.5 1.5H9L6 15v-2.5H4.5A1.5 1.5 0 0 1 3 11V6a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M19 9.5h.500A1.5 1.5 0 0 1 21 11v5a1.5 1.5 0 0 1-1.5 1.5H18V20l-3-2.5h-4"/>',
  team: '<rect x="8.5" y="3.5" width="7" height="5" rx="1.4"/><rect x="3" y="15.5" width="7" height="5" rx="1.4"/><rect x="14" y="15.5" width="7" height="5" rx="1.4"/><path d="M12 8.5V12M6.5 15.5V13.5A1.5 1.5 0 0 1 8 12h8a1.5 1.5 0 0 1 1.5 1.5v2"/>',
  preview: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.2"/><path d="M3.5 9h17M6.5 6.8h.01M9 6.8h.01"/>',
  note: '<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
  agent: '<circle cx="12" cy="8" r="3.6"/><path d="M5 19.5a7 7 0 0 1 14 0"/>',
  ai: '<path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4"/><rect x="8" y="8" width="8" height="8" rx="2.2"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m15.5 15.5 4.5 4.5"/>',
  folder: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.3h8A1.5 1.5 0 0 1 20.5 9.3V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', unfull: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  send: '<path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.6" fill="currentColor"/>',
  retry: '<path d="M19.5 11.5a7.5 7.5 0 1 0-1.8 5.6"/><path d="M20 5.5v5h-5"/>', code: '<path d="m8.5 7.5-5 4.5 5 4.5M15.5 7.5l5 4.5-5 4.5"/>',
  fit: '<path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"/><rect x="8.5" y="8.5" width="7" height="7" rx="1"/>', tidy: '<rect x="4" y="4" width="4.5" height="7" rx="1"/><rect x="9.8" y="4" width="4.5" height="7" rx="1"/><rect x="15.5" y="4" width="4.5" height="7" rx="1"/><rect x="6" y="14.5" width="12" height="5.5" rx="1"/>',
  minus: '<path d="M5 12h14"/>', phone: '<rect x="7" y="3" width="10" height="18" rx="2.4"/><path d="M11 17.8h2"/>', tablet: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M11 17.5h2"/>', desk: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/>',
  globe: '<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8M12 3.6c2.3 2.4 3.4 5.2 3.4 8.4s-1.1 6-3.4 8.4c-2.3-2.4-3.4-5.2-3.4-8.4s1.1-6 3.4-8.4z"/>', tab: '<path d="M13 4.5h6.5V11M19 5l-8 8"/><path d="M10 6.5H5.5v12h12V14"/>',
  share: '<circle cx="6.5" cy="12" r="2.5"/><circle cx="17" cy="6.5" r="2.5"/><circle cx="17" cy="17.5" r="2.5"/><path d="m8.7 10.8 6-3.1M8.7 13.2l6 3.1"/>', present: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="m10.5 8 4 2.5-4 2.5zM9 20h6"/>', news: '<path d="M12 4v3M12 17v3M4 12h3M17 12h3M6.5 6.5l2 2M15.5 15.5l2 2M6.5 17.5l2-2M15.5 8.5l2-2"/>',
  down: '<path d="m7 10 5 5 5-5"/>', at: '<path d="M5 12h12M12 7l5 5-5 5"/>', sort: '<path d="M7 5v14M4 16l3 3 3-3M14 7h6M14 12h4.5M14 17h3"/>', copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 5.5v-1h-11v11h1"/>',
});

export const button = (name, label, act, cls = '') => h('button', { class: 'ib ' + cls, type: 'button', title: label, 'aria-label': label, onclick: e => { e.stopPropagation(); act(e); } }, icone(name, 16));
export const dot = c => h('i', { class: `dot c${(c ?? 0) % 10}` });
/** The logo of an AI (its own, or the one its model says when it serves several), else the general sign. */
const SERVERS = new Set(['ollama', 'openrouter', 'lmstudio', 'vllm', 'groq']);
export const aiLogo = (ai, model, size = 16) => logo((model && (!ai?.brand || SERVERS.has(ai.brand)) && brandOf(String(model).split('/').pop())) || ai?.brand, size) || icone('ai', size);
/** Who speaks: the logo of the AI, with the colour of its window as a small mark. */
export const face = (color, ai, model, size = 16) => h('span', { class: 'face' }, aiLogo(ai, ai?.brand ? null : model, size), dot(color));
export const phone = () => matchMedia('(max-width:760px)').matches;
/** Fingers rather than a mouse: a tablet, a touch screen. */
export const touch = () => matchMedia('(pointer:coarse)').matches;
export const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
export const fail = e => toast(t(e?.message || 'Something went wrong.'), true);
export const say = m => toast(m);
/** Runs an action and shows what went wrong; undefined when it failed. */
export async function attempt(f) { try { return await f(); } catch (e) { fail(e); return undefined; } }

export function ago(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000), f = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
  if (s < 60) return t('just now');
  for (const [unit, n, max] of [['minute', 60, 3600], ['hour', 3600, 86400], ['day', 86400, 86400 * 14]]) if (s < max) return f.format(-Math.floor(s / n), unit);
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(ts);
}
export const kb = n => n < 1000 ? t('{n} characters', { n }) : `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n / 1000)} KB`;

// ---- popovers: one at a time ----
let shut = null;
export const closePop = () => shut?.();
export function popover(anchor, fill, { cls = '', at = null, end = false } = {}) {
  const again = shut?.anchor === anchor && anchor; shut?.();
  if (again) return null;
  const before = document.activeElement, el = h('div', { class: 'pop ' + cls });
  const outside = e => { if (!el.contains(e.target) && !anchor?.contains?.(e.target)) close(); };
  const key = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); before?.focus?.({ preventScroll: true }); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...el.querySelectorAll('button:not(:disabled)')]; if (!all.length) return;
    e.preventDefault(); all[(all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
  };
  const close = () => { if (shut === close) shut = null; el.remove(); anchor?.removeAttribute?.('aria-expanded'); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); window.removeEventListener('blur', close); };
  const place = () => {
    const r = at ? { left: at.x, right: at.x, top: at.y, bottom: at.y } : anchor.getBoundingClientRect(), w = el.offsetWidth, hh = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, end ? r.right - w : r.left))}px`;
    const below = r.bottom + 6; el.style.top = `${below + hh <= innerHeight - 8 ? below : Math.max(8, r.top - hh - 6)}px`;
  };
  fill(el, close, place); document.body.append(el); place(); anchor?.setAttribute?.('aria-expanded', 'true');
  close.anchor = anchor; shut = close;
  document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true); window.addEventListener('blur', close);
  (el.querySelector('input') || (before?.matches?.(':focus-visible') ? el.querySelector('button') : null))?.focus({ preventScroll: true });
  return close;
}
/** items: { icon, label, note, act, danger, on, off } | { title } | null for a line */
export function menu(anchor, items, o = {}) {
  return popover(anchor, (el, close) => {
    el.setAttribute('role', 'menu');
    for (const i of items.filter(x => x !== undefined && x !== false)) el.append(!i ? h('hr') : i.title ? h('div', { class: 'pop-title', text: i.title })
      : h('button', { class: 'pop-item' + (i.danger ? ' danger' : ''), type: 'button', role: i.on === undefined ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': i.on === undefined ? null : String(!!i.on), disabled: !!i.off, onclick: () => { close(); i.act(); } },
        i.color !== undefined ? dot(i.color) : i.icon ? icone(i.icon, 15) : null, h('span', { text: i.label }), i.note ? h('small', { text: i.note }) : null, i.on ? icone('verifie', 14) : null));
  }, o);
}

export const ask = (title, text, { yes = t('Confirm'), danger = false } = {}) => dialogue({ titre: title, texte: text, boutons: [{ texte: t('Cancel'), classe: 'flat', valeur: false }, { texte: yes, classe: danger ? 'danger solid' : 'solid', valeur: true }] }).then(Boolean);
export async function askText(title, { value = '', label = title, yes = t('Save'), max = 80 } = {}) {
  const input = h('input', { class: 'field', type: 'text', maxlength: max, 'aria-label': label, autocomplete: 'off' }); input.value = value;
  setTimeout(() => input.select()); let go;
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); go = input.closest('.dialogue').querySelector('.pied button:last-child'); go.click(); } });
  const ok = await dialogue({ titre: title, contenu: [input], boutons: [{ texte: t('Cancel'), classe: 'flat', valeur: false }, { texte: yes, classe: 'solid', agir: () => (input.value.trim() ? true : false) }] });
  return ok ? input.value.trim() : null;
}
// A notice with one action, for what can be undone.
let snackEl;
export function snack(text, label, act, ms = 8000) {
  snackEl?.remove();
  const el = snackEl = h('div', { class: 'snack', role: 'status' }, h('span', { text }), label ? h('button', { type: 'button', text: label, onclick: () => { el.remove(); act(); } }) : null);
  document.body.append(el); setTimeout(() => el.remove(), ms);
}
export async function copy(text) { try { await navigator.clipboard.writeText(text); say(t('Copied')); } catch { fail(new Error('The browser refused the copy.')); } }
export function download(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type })), a = h('a', { href: url, download: name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 80) || 'file' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function grow(area, max = 180) { const f = () => { area.style.height = 'auto'; area.style.height = `${Math.min(max, area.scrollHeight)}px`; }; area.addEventListener('input', f); requestAnimationFrame(f); return f; }
