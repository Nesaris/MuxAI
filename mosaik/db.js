// Mosaik database (node:sqlite). What people and AIs write (messages, previews,
// notes, instructions) and the connector keys are sealed by the vault of the
// shared base: a copy of the volume alone does not read them.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const newId = () => crypto.randomBytes(9).toString('base64url');
export const ID = /^[\w-]{12}$/;

export function openDb(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'mosaik.db');
  fs.closeSync(fs.openSync(file, 'a', 0o600));
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS canvases (
      id TEXT PRIMARY KEY, owner TEXT, title TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0,
      project TEXT REFERENCES projects(id) ON DELETE SET NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS canvases_owner ON canvases(owner);
    CREATE TABLE IF NOT EXISTS windows (
      id TEXT PRIMARY KEY, canvas TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, title TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
      z INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL, deleted INTEGER);
    CREATE INDEX IF NOT EXISTS windows_canvas ON windows(canvas);
    CREATE TABLE IF NOT EXISTS links (
      id TEXT PRIMARY KEY, canvas TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
      a TEXT NOT NULL REFERENCES windows(id) ON DELETE CASCADE, b TEXT NOT NULL REFERENCES windows(id) ON DELETE CASCADE, UNIQUE(a, b));
    CREATE INDEX IF NOT EXISTS links_canvas ON links(canvas);
    CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
      win TEXT NOT NULL REFERENCES windows(id) ON DELETE CASCADE,
      role TEXT NOT NULL, author TEXT, member TEXT, name TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
      turn INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'done', error TEXT,
      tokens_in INTEGER, tokens_out INTEGER, ms INTEGER, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS messages_win ON messages(win, seq);
    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY, win TEXT NOT NULL REFERENCES windows(id) ON DELETE CASCADE, n INTEGER NOT NULL,
      content TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0, author TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'done', created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS versions_win ON versions(win, n);
    CREATE TABLE IF NOT EXISTS connectors (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, key TEXT,
      models TEXT NOT NULL DEFAULT '[]', enabled INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, color INTEGER NOT NULL DEFAULT 0, ai TEXT NOT NULL,
      model TEXT NOT NULL, instructions TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS crew (
      id TEXT PRIMARY KEY, win TEXT NOT NULL REFERENCES windows(id) ON DELETE CASCADE, parent TEXT NOT NULL, name TEXT NOT NULL,
      color INTEGER NOT NULL DEFAULT 0, ai TEXT NOT NULL, model TEXT NOT NULL, brief TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS crew_win ON crew(win);`);
  for (const f of [file, file + '-wal', file + '-shm']) if (fs.existsSync(f)) fs.chmodSync(f, 0o600);
  return db;
}

export function transaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* already closed */ } throw e; }
}

// One sub-key per column; the row id is bound to the sealed text, so a value
// copied from one row to another no longer opens.
const SEALED = [['messages', 'content'], ['versions', 'content'], ['connectors', 'key'], ['agents', 'instructions'], ['crew', 'brief']];

export class Store {
  constructor(db, vault) { this.db = db; this.vault = vault; this.cache = new Map(); }
  q(sql) { let s = this.cache.get(sql); if (!s) this.cache.set(sql, s = this.db.prepare(sql)); return s; }
  seal(table, id, text) { return this.vault.scelle('mosaik-' + table, text, id); }
  open(table, id, sealed) { return sealed ? this.vault.ouvre('mosaik-' + table, sealed, id) : ''; }

  // After a rotation of SOCLE_CLE everything sealed under the former key is
  // sealed again. Without SOCLE_CLE_ANCIENNE an unreadable row stops the start:
  // nothing is lost, put the replaced key back for one start.
  reseal() {
    const before = this.vault.precedente;
    let done = 0, lost = 0;
    transaction(this.db, () => {
      for (const [table, column] of SEALED) {
        const write = this.db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`);
        for (const r of this.db.prepare(`SELECT id, ${column} AS v FROM ${table} WHERE ${column} IS NOT NULL`).all()) {
          try { this.open(table, r.id, r.v); if (!before) return; continue; } catch { /* sealed under another key */ }
          if (!before) throw new Error('Mosaik data cannot be read with SOCLE_CLE: put the replaced key in SOCLE_CLE_ANCIENNE for one start.');
          try { write.run(this.seal(table, r.id, before.ouvre('mosaik-' + table, r.v, r.id)), r.id); done++; } catch { lost++; write.run(this.seal(table, r.id, ''), r.id); }
        }
      }
    });
    return { done, lost };
  }
}
