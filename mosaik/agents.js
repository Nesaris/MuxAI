// Agents: an AI, a model and a role, saved under a name to be reused in any
// chat or discussion. Private, or shared with everybody here.
import { ErreurHttp } from './core/index.js';
import { newId } from './db.js';

export class Agents {
  constructor({ store }) { this.store = store; this.q = store.q.bind(store); }
  shape(a, account) {
    const mine = a.owner === account;
    // The instructions of a shared agent stay readable by those who use it.
    return { id: a.id, name: a.name, color: a.color, ai: a.ai, model: a.model, instructions: this.store.open('agents', a.id, a.instructions), shared: !!a.shared, mine };
  }
  list(account) { return this.q('SELECT * FROM agents WHERE owner = ? OR shared = 1 ORDER BY created').all(account).map(a => this.shape(a, account)); }
  usable(account, id) { const a = this.q('SELECT * FROM agents WHERE id = ? AND (owner = ? OR shared = 1)').get(id, account); if (!a) throw new ErreurHttp(404, 'Agent not found.'); return this.shape(a, account); }
  // While replying: the right to use it was checked when it was put in the window.
  get(id) { const a = this.q('SELECT * FROM agents WHERE id = ?').get(id); return a ? this.shape(a, null) : null; }
  save(account, id, { name, color = 0, ai, model, instructions = '', shared = false }) {
    const old = id ? this.q('SELECT * FROM agents WHERE id = ? AND owner = ?').get(id, account) : null;
    if (id && !old) throw new ErreurHttp(404, 'Agent not found.');
    if (!id && this.q('SELECT count(*) AS n FROM agents WHERE owner = ?').get(account).n >= 100) throw new ErreurHttp(409, 'Too many agents: delete a few first.');
    const rid = id || newId();
    this.q(`INSERT INTO agents (id, owner, name, color, ai, model, instructions, shared, created) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, ai = excluded.ai, model = excluded.model, instructions = excluded.instructions, shared = excluded.shared`)
      .run(rid, account, name, color, ai, model, this.store.seal('agents', rid, instructions), shared ? 1 : 0, old?.created || Date.now());
    return this.shape(this.q('SELECT * FROM agents WHERE id = ?').get(rid), account);
  }
  remove(account, id) { if (!this.q('DELETE FROM agents WHERE id = ? AND owner = ?').run(id, account).changes) throw new ErreurHttp(404, 'Agent not found.'); }
}
