// Finds the windows an AI opens inside its reply while the reply is still being
// written. An AI opens one with a fenced block:
//
//   ```window preview "Pricing page"     one self-contained HTML document
//   ```window note "Meeting summary"     Markdown
//   ```window edit "Pricing page"      changes to a window that exists (patch.js)
//
// In a team, an AI also creates agents and gives them work (only when asked for
// with { agents: true }):
//
//   ```agent "Researcher" using "Gemini" after "Writer"     what it must do
//
// A plain ```html block holding a whole document opens a preview as well, so a
// model that ignores the convention still gets its page on the canvas.
//
// feed() and end() return a list of events: { text } for the visible reply,
// { open: { kind, title } }, { code } for the window content, { close: true },
// { agent: { name, using, after } }, { task } for its text, { agentEnd: true }.
const WINDOW = /^ {0,3}(`{3,}|~{3,})\s*window[\s:_-]+(preview|note|edit)\b\s*(.*)$/i;
const AGENT = /^ {0,3}(`{3,}|~{3,})\s*agent\b[\s:_-]*(\S.*)$/i;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const DOCUMENT = /^\s*(<!--[\s\S]*?-->\s*)?<(!doctype\s+html|html[\s>])/i;

const cleanTitle = s => String(s || '').replace(/^["'“«\s]+|["'”»\s]+$/g, '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 80);
export const titleOf = html => cleanTitle((/<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1] || '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));

/** "Name" using "AI" after "X", "Y" — quotes are optional around a single name. */
export function agentHeader(s) {
  const list = x => { const q = [...String(x || '').matchAll(/["“«]\s*([^"”»]+?)\s*["”»]/g)].map(m => m[1]); return (q.length ? q : String(x || '').split(',')).map(cleanTitle).filter(Boolean); };
  const [head, after = ''] = s.split(/\s+after\s*[:=]?\s*(?=["“«\w])/i), [name, using = ''] = head.split(/\s+using\s*[:=]?\s*(?=["“«\w])/i);
  return { name: (list(name)[0] || '').slice(0, 40), using: list(using)[0] || '', after: list(after).slice(0, 8) };
}

export class Blocks {
  constructor({ agents = false } = {}) {
    this.agents = agents;
    this.state = 'text';      // text | plain (ordinary code block) | maybe (```html, not known yet) | window | agent
    this.buffer = '';         // characters whose meaning is not known yet
    this.open = false;        // the current line has already been partly emitted
    this.fence = '';
  }

  feed(chunk) {
    const out = [];
    this.buffer += chunk;
    for (;;) {
      const i = this.buffer.indexOf('\n');
      if (i < 0) break;
      const line = this.buffer.slice(0, i + 1);
      this.buffer = this.buffer.slice(i + 1);
      this.line(line, out);
      this.open = false;
    }
    // A partial line leaves at once unless it may still turn out to be a fence.
    if (this.buffer && this.state !== 'maybe' && (this.open || !/^ {0,3}([`~].*)?$/.test(this.buffer))) {
      this.emit(this.buffer, out); this.buffer = ''; this.open = true;
    }
    return merge(out);
  }

  end() {
    const out = [];
    if (this.buffer) { const l = this.buffer; this.buffer = ''; this.line(l, out); }
    if (this.state === 'maybe') this.settle(out, true);
    if (this.state === 'window') out.push({ close: true });
    if (this.state === 'agent') out.push({ agentEnd: true });
    this.state = 'text';
    return merge(out);
  }

  emit(s, out) {
    if (!s) return;
    if (this.state === 'window') { this.fresh &&= !s.trim(); out.push({ code: s }); } else out.push(this.state === 'agent' ? { task: s } : { text: s });
  }

  line(line, out) {
    if (this.open) return this.emit(line, out);
    const bare = line.replace(/\r?\n$/, '');
    if (this.state === 'text') {
      if (this.skipFence) { this.skipFence = false; if (/^ {0,3}(`{3,}|~{3,})\s*$/.test(bare)) return; }
      const w = WINDOW.exec(bare);
      if (w) {
        this.state = 'window'; this.fence = w[1]; this.fresh = true; this.nested = false;
        const quoted = /["“«]([^"”»]+)["”»]/.exec(w[3]);
        out.push({ open: { kind: w[2].toLowerCase(), title: cleanTitle(quoted ? quoted[1] : w[3]) } });
        return;
      }
      const a = this.agents && AGENT.exec(bare), agent = a && agentHeader(a[2]);
      if (agent?.name) { this.state = 'agent'; this.fence = a[1]; this.inner = ''; out.push({ agent }); return; }
      const f = FENCE.exec(bare);
      if (f) {
        this.fence = f[1];
        if (/^\s*html?\b/i.test(f[2])) { this.state = 'maybe'; this.held = line; this.body = ''; return; }
        this.state = 'plain';
      }
      return this.emit(line, out);
    }
    if (this.state === 'maybe') {
      if (this.closes(bare)) { this.settle(out, true); if (this.state === 'window') { out.push({ close: true }); } else this.emit(line, out); this.state = 'text'; return; }
      this.body += line;
      if (this.body.trim().length >= 15) this.settle(out, false);
      return;
    }
    if (this.state === 'window' && this.fresh && /^ {0,3}(`{3,}|~{3,})\s*(html?|markdown|md)?\s*$/i.test(bare) && !(this.closes(bare) && !/[a-z]/i.test(bare))) {
      this.nested = true; return;              // ```window preview followed by ```html: one block, not two
    }
    if (this.state === 'agent') {
      // A code block inside the task does not end it.
      const f = FENCE.exec(bare);
      if (this.inner) { if (f && !f[2].trim() && f[1][0] === this.inner[0] && f[1].length >= this.inner.length) this.inner = ''; return this.emit(line, out); }
      if (f && f[2].trim()) { this.inner = f[1]; return this.emit(line, out); }
      if (this.closes(bare)) { this.state = 'text'; out.push({ agentEnd: true }); return; }
      return this.emit(line, out);
    }
    if (this.closes(bare)) {
      if (this.state === 'window') { out.push({ close: true }); this.skipFence = this.nested; } else this.emit(line, out);
      this.state = 'text';
      return;
    }
    this.emit(line, out);
  }

  closes(line) {
    const f = FENCE.exec(line);
    return !!f && !f[2].trim() && f[1][0] === this.fence[0] && f[1].length >= this.fence.length;
  }

  settle(out, final) {
    if (DOCUMENT.test(this.body)) { this.state = 'window'; this.fresh = false; this.nested = false; out.push({ open: { kind: 'preview', title: '' } }, { code: this.body }); }
    else if (final || this.body.trim().length >= 15) { this.state = 'plain'; out.push({ text: this.held + this.body }); }
    this.held = this.body = '';
  }
}

function merge(events) {
  const out = [];
  for (const e of events) {
    const last = out.at(-1);
    if (last && e.text !== undefined && last.text !== undefined) last.text += e.text;
    else if (last && e.code !== undefined && last.code !== undefined) last.code += e.code;
    else if (last && e.task !== undefined && last.task !== undefined) last.task += e.task;
    else out.push({ ...e });
  }
  return out;
}

// In a stored reply, a window is a marker: its content lives in its versions.
export const marker = (win, version) => `[[window:${win}:${version}]]`;
export const MARKER = /\[\[window:([\w-]{12}):([\w-]{12})\]\]/g;
// The same for the work given to an agent: a marker, then its text as a quote.
export const agentMarker = id => `[[agent:${id}]]`;
export const AGENT_MARKER = /\[\[agent:([\w-]{12})\]\]((?:\n>[^\n]*)*)/g;
export const quote = s => s.trim().split('\n').map(l => ('> ' + l).trimEnd()).join('\n');
export const unquote = s => s.replace(/^> ?/gm, '').trim();
// A vote for the lead: "Lead: Name" on a line of its own.
export const leadMarker = id => `[[lead:${id}]]`;
export const LEAD_MARKER = /\[\[lead:([\w-]{12})\]\]/g;
// Changes an AI wrote that found nothing to replace; 0: the window itself was not found.
// Another AI wrote in place of one at its limit: [[relay:until:From>To]], until in seconds, 0 when unknown.
const plainName = s => String(s || '').replace(/[\[\]>:\n]/g, ' ').trim().slice(0, 60);
export const relayMarker = (from, to, until = 0) => `[[relay:${Math.floor(until / 1000)}:${plainName(from)}>${plainName(to)}]]`;
export const RELAY_MARKER = /\[\[relay:(\d{1,12}):([^\]>]{0,60})>([^\]>]{0,60})\]\]/g;
export const missedMarker = n => `[[missed:${n}]]`;
export const MISSED_MARKER = /\[\[missed:(\d{1,3})\]\]/g;
export const LEAD_LINE = /^[\s>*_#-]*lead[\s*_]*[:：][\s*_"“«]*([^\n]+?)[\s*_"”».]*$/im;
