// Live updates: one SSE stream per open page. Each event goes to the accounts
// that may see the canvas it is about, and to nobody else.
const HEARTBEAT_MS = 15_000;
const PER_ACCOUNT = 12;

export class Events {
  constructor({ canvases, accounts, log }) {
    this.canvases = canvases; this.accounts = accounts; this.log = log; this.clients = new Set();
    this.timer = setInterval(() => this.beat(), HEARTBEAT_MS); this.timer.unref?.();
  }

  open(ctx, session) {
    const mine = [...this.clients].filter(c => c.session.compte === session.compte);
    if (mine.length >= PER_ACCOUNT) this.drop(mine[0]);
    const { res } = ctx;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.write('retry: 2000\n\nevent: hello\ndata: {}\n\n');
    const client = { res, session, token: ctx.jeton };
    this.clients.add(client);
    res.on('close', () => this.clients.delete(client));
    res.on('error', () => this.clients.delete(client));
  }
  drop(c) { this.clients.delete(c); try { c.res.end(); } catch { /* closed */ } }

  // A stream neither outlives a revoked session nor keeps an idle one alive.
  beat() {
    for (const c of this.clients) {
      const role = this.accounts.compte(c.session.compte)?.role;
      if (!role || !this.accounts.sessionVivante(c.token)) { this.drop(c); continue; }
      if (role !== c.session.compteLigne.role) { this.drop(c); continue; }
      c.res.write(': \n\n');
    }
  }

  // A page too slow to follow is cut: it reconnects and reloads its state.
  write(c, type, data) {
    if (c.res.writableLength > 8_000_000) return this.drop(c);
    c.res.write(`event: ${type}\ndata: ${data}\n\n`);
  }
  canvas(id, type, payload) {
    const canvas = this.canvases.q('SELECT * FROM canvases WHERE id = ?').get(id);
    if (!canvas) return;
    const data = JSON.stringify({ canvas: id, ...payload });
    for (const c of this.clients) if (this.canvases.right(c.session, canvas)) this.write(c, type, data);
  }
  // Built for each account: what it sees of a canvas depends on who it is.
  meta(canvas, gone = false) {
    for (const c of this.clients) {
      if (!gone && this.canvases.right(c.session, canvas)) this.write(c, 'canvas', JSON.stringify({ canvas: canvas.id, item: this.canvases.summary(canvas, c.session) }));
      else this.write(c, 'canvas-gone', JSON.stringify({ canvas: canvas.id }));
    }
  }
  account(id, type, payload) { for (const c of this.clients) if (c.session.compte === id) this.write(c, type, JSON.stringify(payload)); }
  all(type, payload = {}) { const d = JSON.stringify(payload); for (const c of this.clients) this.write(c, type, d); }
  close() { clearInterval(this.timer); for (const c of [...this.clients]) this.drop(c); }
}
