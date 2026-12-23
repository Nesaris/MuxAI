// What each AI says about its limits: a refusal with the time to wait, or how
// much of its allowance is left. Kept in memory, per AI, until the time given.
// Only times and percentages are kept, never the text of an error.
const MAX_MS = 7 * 86_400_000;
const UNKNOWN_MS = { rate: 60_000, usage: 900_000 };
const FULL = 97;                  // percent used from which an AI is left alone
const WORDS = /usage limit|rate.?limit|quota|limit reached|too many requests|overloaded|out of credits?|insufficient.{0,12}(?:credit|balance|quota)/i;
const WHEN = /(?:try again|retry|resets?|available again|back)\s*(?:in|at|after)?\s*(?:about\s*)?([^.;,)\n]{1,40})/i;

/** "30", "6m0s", "1h 2 minutes", "250ms", an HTTP date, "3pm", "15:40": the moment it ends, or 0. */
export function moment(raw, now = Date.now()) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return now + Math.min(MAX_MS, Number(s) * 1000);
  let ms = 0, found = false;
  for (const [, n, u] of s.matchAll(/(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)(?![a-z])/g)) {
    found = true;
    ms += Number(n) * (u.startsWith('ms') || u.startsWith('mil') ? 1 : u.startsWith('s') ? 1000 : u.startsWith('m') ? 60_000 : u.startsWith('h') ? 3_600_000 : 86_400_000);
  }
  if (found) return now + Math.min(MAX_MS, Math.max(1000, ms));
  const clock = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?![\d:])/.exec(s);
  if (clock && (clock[2] || clock[3])) {
    let h = Number(clock[1]); const m = Number(clock[2] || 0);
    if (clock[3] === 'pm' && h < 12) h += 12; if (clock[3] === 'am' && h === 12) h = 0;
    if (h > 23 || m > 59) return 0;
    const d = new Date(now); d.setHours(h, m, 0, 0);
    return d.getTime() > now ? d.getTime() : d.getTime() + 86_400_000;
  }
  const date = /\d{4}|gmt/.test(s) ? Date.parse(String(raw)) : NaN;
  return Number.isFinite(date) && date > now ? Math.min(date, now + MAX_MS) : 0;
}

/** A refusal read as a limit: { until } or null. after: the retry-after header. */
export function limitOf({ status = 0, message = '', after = '' }, now = Date.now()) {
  const text = String(message), said = WORDS.test(text);
  if (status !== 429 && status !== 529 && !said) return null;
  const until = moment(after, now) || moment(WHEN.exec(text)?.[1], now);
  return { until: until || now + (/usage limit|quota|credit|limit reached/i.test(text) && status !== 429 ? UNKNOWN_MS.usage : UNKNOWN_MS.rate) };
}

/** The allowance left, from the headers of a reply that went well: { percent, until } or null. */
export function quotaOf(headers, now = Date.now()) {
  let worst = null;
  for (const k of ['requests', 'tokens']) {
    const max = Number(headers.get(`x-ratelimit-limit-${k}`)), left = headers.get(`x-ratelimit-remaining-${k}`);
    if (!(max > 0) || left === null || !Number.isFinite(Number(left))) continue;
    const percent = Math.min(100, Math.max(0, Math.round(100 * (1 - Number(left) / max))));
    if (!worst || percent > worst.percent) worst = { percent, until: moment(headers.get(`x-ratelimit-reset-${k}`), now) };
  }
  return worst;
}

export class Limits {
  constructor({ changed = null, now = Date.now } = {}) { this.map = new Map(); this.changed = changed; this.now = now; }
  /** until: refused until then. percent: used, with the time it starts again. */
  note(ref, name, { until = 0, percent = null }) {
    if (!ref) return;
    const now = this.now(), was = this.blocked(ref), full = percent !== null && percent >= FULL && until > now;
    const stop = percent === null || full ? Math.min(until, now + MAX_MS) : 0;
    const e = { name: String(name || '').slice(0, 80), until: stop > now ? stop : 0, percent, reset: until > now ? until : 0 };
    if (!e.until && percent === null) return;
    this.map.set(ref, e);
    if (this.blocked(ref) !== was) this.tell();
  }
  /** The AI answered: whatever stopped it is over. */
  clear(ref) { const e = this.map.get(ref); if (!e?.until) return; e.until = 0; this.tell(); }
  /** The time until which this AI is left alone, or 0. */
  blocked(ref) { const e = this.map.get(ref); return e && e.until > this.now() ? e.until : 0; }
  view() {
    const now = this.now(), out = [];
    for (const [ref, e] of this.map) {
      if (e.until <= now && e.reset <= now) { this.map.delete(ref); continue; }
      out.push({ ai: ref, until: e.until > now ? e.until : 0, percent: e.percent });
    }
    return out;
  }
  tell() { this.changed?.(this.view()); }
}
