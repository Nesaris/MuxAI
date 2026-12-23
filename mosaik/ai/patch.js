// Changes to a window that already exists, applied while the AI writes them, so
// a small change does not cost the whole page again:
//
//   <<<<<<< SEARCH
//   the lines to find, as they are in the window
//   =======
//   the lines that replace them
//   >>>>>>> REPLACE
//
// The first place where the text is found is replaced. When it is not found as
// written, the same lines are looked for without their indentation. A change
// that finds nothing is counted and left out; the rest still applies.
const FIND = /^\s*<{5,}\s*(search)?\s*$/i, MIDDLE = /^\s*={5,}\s*$/, PUT = /^\s*>{5,}\s*(replace)?\s*$/i;

export function swap(text, find, put) {
  find = find.replace(/\r/g, ''); put = put.replace(/\r/g, '');
  if (!find.trim()) return null;
  const exact = find.replace(/\n$/, ''), i = text.indexOf(exact);
  if (i >= 0) return text.slice(0, i) + put.replace(/\n$/, '') + text.slice(i + exact.length);
  const lines = text.split('\n'), bare = lines.map(l => l.trim()), wanted = find.trim().split('\n').map(l => l.trim());
  for (let at = 0; at + wanted.length <= bare.length; at++) {
    if (!wanted.every((l, k) => bare[at + k] === l)) continue;
    return [...lines.slice(0, at), put.replace(/\n$/, ''), ...lines.slice(at + wanted.length)].join('\n');
  }
  return null;
}

export class Patch {
  constructor(text) { Object.assign(this, { text, buffer: '', state: 'out', find: '', put: '', done: 0, missed: 0 }); }

  /** True when the text of the window changed. */
  feed(chunk) {
    let changed = false;
    this.buffer += chunk;
    for (let i; (i = this.buffer.indexOf('\n')) >= 0;) {
      const line = this.buffer.slice(0, i + 1);
      this.buffer = this.buffer.slice(i + 1);
      changed = this.line(line) || changed;
    }
    return changed;
  }
  line(line) {
    const bare = line.replace(/\r?\n$/, '');
    if (this.state === 'out') { if (FIND.test(bare)) { this.state = 'find'; this.find = this.put = ''; } return false; }
    if (this.state === 'find') { if (MIDDLE.test(bare)) this.state = 'put'; else this.find += line; return false; }
    if (!PUT.test(bare)) { this.put += line; return false; }
    return this.apply();
  }
  apply() {
    this.state = 'out';
    const next = swap(this.text, this.find, this.put);
    if (next === null) { this.missed++; return false; }
    this.done++;
    if (next === this.text) return false;
    this.text = next;
    return true;
  }
  /** The reply is over. A last change whose closing line is missing still counts when the reply went well. */
  end(whole = true) {
    let changed = false;
    if (this.buffer) { const l = this.buffer; this.buffer = ''; changed = this.line(l); }
    if (this.state === 'put' && whole) changed = this.apply() || changed;
    else if (this.state !== 'out' && whole) this.missed++;
    this.state = 'out';
    return changed;
  }
}
