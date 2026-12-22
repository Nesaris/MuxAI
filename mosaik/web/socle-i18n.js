// The shared base speaks French only. Its screens are translated here as they
// are drawn: exact sentences and sentences with holes, never what people typed.
import { lang } from './i18n.js';
import signIn from './base/sign-in.js';
import account from './base/account.js';
import setup from './base/setup.js';

const column = { en: 1, es: 2, de: 3, pt: 4, it: 5 }[lang];
const exact = new Map(), holes = [];
const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
if (column) for (const row of [...signIn, ...account, ...setup]) {
  if (!/\{\d\}/.test(row[0])) { exact.set(row[0], row[column]); continue; }
  holes.push([new RegExp('^' + row[0].split(/\{\d\}/).map(literal).join('([^]+?)') + '$'), row[column], row[0].replace(/\{\d\}/g, '').length]);
}
holes.sort((a, b) => b[2] - a[2]);

export function baseWord(text, depth = 0) {
  if (!column) return text;
  const s = text.trim(); if (!s) return text;
  const direct = exact.get(text) ?? exact.get(s);
  if (direct !== undefined) return text === s ? direct : text.replace(s, () => direct);
  if (s.length > 600) return text;
  for (const [re, to] of holes) {
    const m = re.exec(s); if (!m) continue;
    const out = to.replace(/\{(\d)\}/g, (_, n) => depth < 3 ? baseWord(m[n], depth + 1) : m[n]);
    return text === s ? out : text.replace(s, () => out);
  }
  // "one · two", "Known (detail)", "Known « what people typed »".
  if (depth < 3) {
    if (s.includes(' · ')) return s.split(' · ').map(p => baseWord(p, depth + 1)).join(' · ');
    const m = /^(.+?) (?:\((.+?)\))?( ?«.+»)?$/.exec(s);
    if (m && exact.has(m[1])) return [exact.get(m[1]), m[2] && `(${baseWord(m[2], depth + 1)})`, m[3]?.trim()].filter(Boolean).join(' ');
  }
  return text;
}

// Only the base's own screens: ours are translated by t(), and what people or
// AIs wrote must stay as it is.
const ZONES = '.porte, .voile, .toasts, .base-page, .bascule-theme, [class*="disposition"]';
const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];
const typed = n => n.closest('textarea, input, code, .mono:not(td), [translate="no"], .board');

function word(node) {
  const p = node.parentElement; if (!p?.closest(ZONES) || typed(p)) return;
  const v = baseWord(node.data); if (v !== node.data) node.data = v;
}
function attrs(el) {
  if (!el.closest(ZONES) || el.closest('.board')) return;
  for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const w = baseWord(v); if (w !== v) el.setAttribute(a, w); } }
}
function walk(root) {
  if (root.nodeType === 3) return word(root);
  if (root.nodeType !== 1) return;
  attrs(root); for (const el of root.querySelectorAll('[title],[aria-label],[placeholder],[alt]')) attrs(el);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (w.nextNode()) word(w.currentNode);
}
export function translateBase(root) {
  if (!column) return;
  // The base writes its dates for France: same dates, in the chosen language.
  const Dates = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (l, o) { return new Dates(l === 'fr-FR' ? lang : l, o); };
  walk(root);
  new MutationObserver(list => {
    for (const m of list) if (m.type === 'childList') m.addedNodes.forEach(walk); else if (m.type === 'attributes') attrs(m.target); else word(m.target);
  }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
