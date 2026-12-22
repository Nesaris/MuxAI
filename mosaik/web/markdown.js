// Markdown to nodes, never to markup: what an AI writes stays text. Links go
// to http(s) and mailto only.
import { copy, h, icon } from './ui.js';
import { t } from './i18n.js';

const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?!\w)|(?<![\w_])_(?!\s)([^_\n]+?)_(?!\w)|\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>()\]]+[^\s<>()\].,;:!?'"])/g;
const safe = u => { try { return ['http:', 'https:', 'mailto:'].includes(new URL(u).protocol) ? u : null; } catch { return null; } };
export function inline(s) {
  const out = []; let at = 0;
  for (const m of s.matchAll(INLINE)) {
    if (m.index > at) out.push(s.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[2] !== undefined) out.push(h('code', { text: m[2].replace(/^ (.+) $/, '$1') }));
    else if (m[3] ?? m[4]) out.push(h('strong', {}, inline(m[3] ?? m[4])));
    else if (m[5]) out.push(h('del', {}, inline(m[5])));
    else if (m[6] ?? m[7]) out.push(h('em', {}, inline(m[6] ?? m[7])));
    else { const u = safe(m[9] || m[10]); out.push(u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, m[8] || m[10]) : m[8] || m[0]); }
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
const lines = s => s.split('\n').flatMap((l, i) => i ? [h('br'), ...inline(l)] : inline(l));
const ITEM = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/;
const cells = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

function list(rows, i, depth) {
  const first = ITEM.exec(rows[i]), el = h(/\d/.test(first[2]) ? 'ol' : 'ul', {}); if (/\d/.test(first[2]) && parseInt(first[2]) > 1) el.setAttribute('start', parseInt(first[2]));
  let li = null;
  while (i < rows.length) {
    const m = ITEM.exec(rows[i]);
    if (!m) { if (/^\s{2,}\S/.test(rows[i]) && li) { li.append(h('br'), ...inline(rows[i].trim())); i++; continue; } if (!rows[i].trim() && ITEM.test(rows[i + 1] || '')) { i++; continue; } break; }
    const d = m[1].replace(/\t/g, '  ').length;
    if (d < depth) break;
    if (d > depth + 1 && li) { const [sub, next] = list(rows, i, d); li.append(sub); i = next; continue; }
    const task = /^\[([ xX])\]\s+(.*)$/.exec(m[3]);
    li = h('li', { class: task ? 'task' : null }, task ? h('i', { class: 'box' + (task[1] === ' ' ? '' : ' on') }, task[1] === ' ' ? null : icon('verifie', 11)) : null, h('span', {}, inline(task ? task[2] : m[3]))); el.append(li); i++;
  }
  return [el, i];
}
export function codeBlock(code, name = '') {
  return h('div', { class: 'codebox' }, h('div', { class: 'codehead' }, h('span', { text: name || t('Code') }), h('button', { type: 'button', title: t('Copy'), 'aria-label': t('Copy'), onclick: () => copy(code) }, icon('copy', 13))), h('pre', {}, h('code', { text: code })));
}
/** marker(line): a node for a line that is not text (an opened window), or null. */
export function markdown(src, marker = () => null) {
  const rows = src.replace(/\r\n?/g, '\n').split('\n'), out = []; let i = 0;
  while (i < rows.length) {
    const l = rows[i]; let m;
    if (!l.trim()) { i++; continue; }
    const own = marker(l); if (own) { out.push(own); i++; continue; }
    if ((m = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(l))) { const buf = []; i++; while (i < rows.length && !new RegExp(`^\\s*${m[1][0]}{${m[1].length},}\\s*$`).test(rows[i])) buf.push(rows[i++]); i++; out.push(codeBlock(buf.join('\n'), m[2])); continue; }
    if ((m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(l))) { out.push(h('h' + Math.min(6, m[1].length + 2), { class: 'h' + m[1].length }, inline(m[2]))); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push(h('hr')); i++; continue; }
    if (/^\s*>/.test(l)) { const buf = []; while (i < rows.length && /^\s*>/.test(rows[i])) buf.push(rows[i++].replace(/^\s*> ?/, '')); out.push(h('blockquote', {}, markdown(buf.join('\n')))); continue; }
    if (l.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(rows[i + 1] || '') && (rows[i + 1].includes('|'))) {
      const head = cells(l), body = []; i += 2; while (i < rows.length && rows[i].includes('|')) body.push(cells(rows[i++]));
      out.push(h('div', { class: 'mdtable' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(c => h('th', {}, inline(c))))), h('tbody', {}, body.map(r => h('tr', {}, head.map((_, k) => h('td', {}, inline(r[k] || '')))))))));
      continue;
    }
    if ((m = ITEM.exec(l))) { const [el, next] = list(rows, i, m[1].replace(/\t/g, '  ').length); out.push(el); i = Math.max(next, i + 1); continue; }
    const buf = [l]; i++;
    while (i < rows.length && rows[i].trim() && !marker(rows[i]) && !/^\s*(`{3,}|~{3,}|#{1,6}\s|>|([-*+]|\d{1,4}[.)])\s)/.test(rows[i])) buf.push(rows[i++]);
    out.push(h('p', {}, lines(buf.join('\n'))));
  }
  return out;
}
