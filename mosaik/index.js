import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { openDb, Store } from './db.js';
import { Agents } from './agents.js';
import { Canvases } from './canvas.js';
import { Events } from './events.js';
import { Runs } from './runs.js';
import { createApi } from './api.js';
import { ErreurHttp, Debit } from './core/index.js';
import { brandOf } from './web/logos.js';

export function init({DATA, seal, unseal, db, canUse, probe, baseUrl, audit}) {
  const store = new Store(openDb(DATA), {scelle: (_, v) => seal(v), ouvre: (_, v) => unseal(v)});
  const canvases = new Canvases({store}), agents = new Agents({store});
  const accounts = {
    compte: id => db.users.some(u => u.id === id) && {role:'membre'},
    sessionVivante: check => check()
  };
  const events = new Events({canvases, accounts, log:console});
  const current = new AsyncLocalStorage();
  const providers = () => db.providers.filter(p => ['ollama','openai'].includes(p.type) && canUse(current.getStore(),p));
  const catalog = new WeakMap();
  async function groups(p) {
    const models = (await probe(p)).models, byId = new Map();
    for (const m of models) {
      if (!m.id || m.id.length > 200 || /embed/i.test(m.id)) continue;
      const name = m.connection || p.name;
      const ref = 'hub/' + createHash('sha256').update(p.id + ':' + name).digest('hex').slice(0,32);
      const family = m.family || (p.type === 'ollama' ? 'local' : 'cloud');
      if (!byId.has(ref)) byId.set(ref,{ref,name,brand:brandOf(p.brand || '',name,p.type),source:'hub',family,models:[]});
      byId.get(ref).models.push({id:m.id,name:m.connection && family !== 'local' ? m.id.slice(m.id.indexOf('/')+1) : m.id});
    }
    catalog.set(p, [...byId.values()]);
    return catalog.get(p);
  }
  const ais = {
    known: id => providers().flatMap(p => catalog.get(p) || []).find(a => a.ref === id)?.name,
    async list() {
      return (await Promise.all(providers().map(p => groups(p).catch(() => [])))).flat();
    },
    async resolve(id, model) {
      for (const p of providers()) {
        const a = (await groups(p).catch(() => [])).find(a => a.ref === id);
        const selected = a?.models.find(m => m.id === model);
        if (selected) return {provider:{api:p.type,url:baseUrl(p),key:p.apiKey},name:a.name,model,label:selected.name,family:a.family};
      }
      throw new ErreurHttp(403,'AI unavailable');
    }
  };
  const runs = new Runs({canvases,ais,events,agents,parallel:4,log:console});
  const socle = {portail:{exiger: ctx => ctx.session},journal:{ecrire: e => audit(e.action,{compte:e.acteur,objet:e.objet})}};
  const api = createApi({socle,cfg:{perMinute:30,hubAi:true},canvases,ais,agents,runs,events});
  const rate = new Debit({max:1200});
  return async function handle({req,res,url,user,check,ip}) {
    url.pathname = url.pathname.slice('/mosaik'.length);
    const path = url.pathname;
    res.setHeader('Cache-Control','no-store');
    if (!rate.prendre(user.id)) throw new ErreurHttp(429,'Too many requests');
    if (req.method === 'GET' && (path === '/' || /^\/(socle\/)?[a-z0-9-]+\.(js|css)$/.test(path) || /^\/base\/[a-z-]+\.js$/.test(path) || /^\/socle\/polices\/[a-z0-9-]+\.woff2$/.test(path))) {
      const file = new URL('./web' + (path === '/' ? '/index.html' : path),import.meta.url);
      if (!fs.existsSync(file)) throw new ErreurHttp(404,'Not found');
      if (path.endsWith('.woff2')) { res.setHeader('Content-Type','font/woff2'); res.setHeader('Cache-Control','private, max-age=31536000, immutable'); return res.end(fs.readFileSync(file)); }
      res.setHeader('Content-Type',(path === '/' ? 'text/html' : path.endsWith('.js') ? 'text/javascript' : 'text/css')+'; charset=utf-8');
      if (path === '/') {
        res.setHeader('X-Frame-Options','SAMEORIGIN');
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self' data: blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
      }
      return res.end(fs.readFileSync(file));
    }
    const session = {compte:user.id,compteLigne:{role:'membre',identifiant:user.name}};
    if (path === '/api/me' && req.method === 'GET') return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({id:user.id, ...session.compteLigne}));
    if (path.startsWith('/preview/')) res.setHeader('X-Frame-Options','SAMEORIGIN');
    if (!await current.run(user, () => api.handle({req,res,url,ip,session,jeton:check}))) throw new ErreurHttp(404,'Not found');
  };
}
