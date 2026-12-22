// The six languages of the interface. English is both the key and the fallback.
import { ENTRIES } from './words.js';

export const LANGS = { en: 'English', fr: 'Français', es: 'Español', de: 'Deutsch', pt: 'Português', it: 'Italiano' };
const codes = Object.keys(LANGS), saved = (() => { try { return localStorage.getItem('mosaik:lang'); } catch { return null; } })();
export const lang = codes.includes(saved) ? saved : (navigator.languages || []).map(l => l.slice(0, 2)).find(l => codes.includes(l)) || 'en';
export const setLang = l => { try { localStorage.setItem('mosaik:lang', l); } catch { /* memory only */ } };
const words = new Map(lang === 'en' ? [] : ENTRIES.map(e => [e[0], e[codes.indexOf(lang)]]));
// "Known sentence. What the provider said": only the first part is ours.
function sentence(key) {
  const code = /^The AI answered with an error( \(\d+\))\.([^]*)$/.exec(key);
  if (code) return t('The AI answered with an error.').replace(/\.$/, '') + code[1] + '.' + code[2];
  const m = /^([^.]+\.)( [^]+)$/.exec(key);
  return m && words.has(m[1]) ? words.get(m[1]) + m[2] : key;
}
export const t = (key, v) => { const s = words.get(key) || sentence(key); return v ? s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m) : s; };
