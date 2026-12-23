// One reply, streamed, from any supported API: Ollama (also the Hub's gateway),
// OpenAI-compatible services and Anthropic. Every adapter is an async generator
// of { text } pieces and one { usage: { in, out } }. No tools, no file access.
import { limitOf, quotaOf } from '../limits.js';

const IDLE_MS = 120_000;
const FIRST_MS = 300_000;            // a local model may have to load first

export class AiError extends Error {
  constructor(message, { status = 0, retry = false, after = '' } = {}) { super(message); this.status = status; this.retry = retry; this.after = after; }
}

export const KINDS = {
  openai: { label: 'OpenAI', api: 'openai', url: 'https://api.openai.com/v1', key: true },
  anthropic: { label: 'Anthropic', api: 'anthropic', url: 'https://api.anthropic.com', key: true },
  gemini: { label: 'Google Gemini', api: 'openai', url: 'https://generativelanguage.googleapis.com/v1beta/openai', key: true },
  xai: { label: 'xAI', api: 'openai', url: 'https://api.x.ai/v1', key: true },
  mistral: { label: 'Mistral', api: 'openai', url: 'https://api.mistral.ai/v1', key: true },
  kimi: { label: 'Kimi', api: 'openai', url: 'https://api.moonshot.ai/v1', key: true },
  openrouter: { label: 'OpenRouter', api: 'openai', url: 'https://openrouter.ai/api/v1', key: true },
  ollama: { label: 'Ollama', api: 'ollama', url: 'http://ollama:11434', key: false },
  compatible: { label: 'OpenAI-compatible', api: 'openai', url: '', key: false },
};

const headers = p => ({
  'content-type': 'application/json',
  ...(p.api === 'anthropic' ? { 'x-api-key': p.key || '', 'anthropic-version': '2023-06-01' } : p.key ? { authorization: `Bearer ${p.key}` } : {}),
});

// What the provider answered, without ever echoing the key.
async function failure(r, p) {
  let text = '';
  try { text = (await r.text()).slice(0, 4000); } catch { /* nothing to read */ }
  let m = '';
  try { const j = JSON.parse(text); const e = Array.isArray(j) ? j[0]?.error : j.error; m = typeof e === 'string' ? e : e?.message || j.message || ''; } catch { /* not JSON */ }
  if (p.key) m = m.replaceAll(p.key, '•••');
  m = m.replace(/\b(sk|key|xai|gsk)-[\w*-]{8,}/gi, '•••').replace(/\s+/g, ' ').slice(0, 300);
  const known = { 401: 'The AI refused the key.', 403: 'The AI refused the request.', 404: 'Unknown model or address.', 429: 'The AI is receiving too many requests, or its quota is used up.', 413: 'The conversation is too long for this AI.' }[r.status];
  return new AiError([known || `The AI answered with an error (${r.status}).`, m].filter(Boolean).join(' '), { status: r.status, after: r.headers.get('retry-after') || '' });
}

// fetch with an idle timer: a reply can be long, a silent one cannot.
class Watch {
  constructor(signal, first = FIRST_MS, idle = IDLE_MS) {
    this.ac = new AbortController(); this.outer = signal; this.idle = idle; this.expired = false;
    this.stop = () => this.ac.abort();
    if (signal?.aborted) this.ac.abort(); else signal?.addEventListener('abort', this.stop, { once: true });
    this.arm(first);
  }
  arm(ms = this.idle) { clearTimeout(this.timer); this.timer = setTimeout(() => { this.expired = true; this.ac.abort(); }, ms); this.timer.unref?.(); }
  end() { clearTimeout(this.timer); this.outer?.removeEventListener('abort', this.stop); }
}

async function send(p, path, body, watch) {
  let r;
  try { r = await fetch(p.url.replace(/\/+$/, '') + path, { method: 'POST', headers: headers(p), body: JSON.stringify(body), signal: watch.ac.signal, redirect: 'error' }); }
  catch (e) { throw translate(e, watch); }
  if (!r.ok) throw await failure(r, p);
  watch.quota = quotaOf(r.headers);
  return r;
}
function translate(e, watch) {
  if (e instanceof AiError) return e;
  if (watch.outer?.aborted) return Object.assign(new AiError('Stopped.'), { stopped: true });
  if (watch.expired) return new AiError('The AI stopped answering.');
  return new AiError('This AI cannot be reached.');
}

async function* lines(r, watch) {
  const decoder = new TextDecoder(); let rest = '';
  try {
    for await (const chunk of r.body) {
      watch.arm();
      rest += decoder.decode(chunk, { stream: true });
      if (rest.length > 8_000_000) throw new AiError('The reply is too long.');
      let i;
      while ((i = rest.indexOf('\n')) >= 0) { const l = rest.slice(0, i).trim(); rest = rest.slice(i + 1); if (l) yield l; }
    }
  } catch (e) { throw translate(e, watch); }
  rest += decoder.decode();
  if (rest.trim()) yield rest.trim();
}
const parse = s => { try { return JSON.parse(s); } catch { return null; } };

async function* ollama(p, { model, system, messages, contextTokens }, watch) {
  const body = { model, stream: true, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages], options: contextTokens ? { num_ctx: contextTokens } : {} };
  const r = await send(p, '/api/chat', body, watch);
  let ended = false;
  for await (const l of lines(r, watch)) {
    const j = parse(l);
    if (!j) continue;
    if (j.error) throw new AiError(String(j.error).replace(/\s+/g, ' ').slice(0, 300));
    if (j.message?.content) yield { text: j.message.content };
    if (j.done) { ended = true; yield { usage: { in: j.prompt_eval_count || 0, out: j.eval_count || 0 } }; }
  }
  if (!ended) throw new AiError('The connection was cut before the end of the reply.');
}

async function* openai(p, { model, system, messages }, watch) {
  const body = { model, stream: true, stream_options: { include_usage: true }, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages] };
  let r;
  try { r = await send(p, '/chat/completions', body, watch); }
  catch (e) { if (![400, 422].includes(e.status)) throw e; delete body.stream_options; r = await send(p, '/chat/completions', body, watch); }
  let ended = false;
  for await (const l of lines(r, watch)) {
    if (!l.startsWith('data:')) continue;
    const d = l.slice(5).trim();
    if (d === '[DONE]') { ended = true; continue; }
    const j = parse(d);
    if (!j) continue;
    if (j.error) throw new AiError(String(j.error.message || j.error).replace(/\s+/g, ' ').slice(0, 300));
    const c = j.choices?.[0];
    if (typeof c?.delta?.content === 'string' && c.delta.content) yield { text: c.delta.content };
    if (c?.finish_reason) ended = true;
    if (j.usage) yield { usage: { in: j.usage.prompt_tokens || 0, out: j.usage.completion_tokens || 0 } };
  }
  if (!ended) throw new AiError('The connection was cut before the end of the reply.');
}

async function* anthropic(p, { model, system, messages }, watch) {
  const body = { model, stream: true, max_tokens: 32000, ...(system ? { system } : {}), messages };
  let r;
  try { r = await send(p, '/v1/messages', body, watch); }
  catch (e) {
    // Older models accept fewer output tokens; the error says how many.
    const max = e.status === 400 && /max_tokens/.test(e.message) && Math.max(0, ...(e.message.match(/\d{4,6}/g) || []).map(Number).filter(n => n < body.max_tokens));
    if (!max) throw e;
    r = await send(p, '/v1/messages', { ...body, max_tokens: max }, watch);
  }
  let input = 0, ended = false;
  for await (const l of lines(r, watch)) {
    if (!l.startsWith('data:')) continue;
    const j = parse(l.slice(5).trim());
    if (!j) continue;
    if (j.type === 'error') throw new AiError(String(j.error?.message || 'The AI answered with an error.').slice(0, 300));
    if (j.type === 'message_start') input = j.message?.usage?.input_tokens || 0;
    if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') yield { text: j.delta.text };
    if (j.type === 'message_delta' && j.usage) yield { usage: { in: input, out: j.usage.output_tokens || 0 } };
    if (j.type === 'message_stop') ended = true;
  }
  if (!ended) throw new AiError('The connection was cut before the end of the reply.');
}

const ADAPTERS = { ollama, openai, anthropic };

/** provider: { api, url, key } — request: { model, system, messages, contextTokens, signal }. Ends with { quota } when the AI told what is left. */
export async function* reply(provider, request) {
  const watch = new Watch(request.signal, request.first, request.idle);
  try {
    yield* ADAPTERS[provider.api](provider, request, watch);
    if (watch.quota) yield { quota: watch.quota };
  } catch (e) {
    // A limit of the AI: said with the time it ends, so that another one can take over.
    if (e instanceof AiError && !e.stopped) e.limit = limitOf(e);
    throw e;
  } finally { watch.end(); watch.ac.abort(); }
}

/** The models a connector offers, to fill the list in the interface. */
export async function listModels(p) {
  const path = p.api === 'ollama' ? '/api/tags' : p.api === 'anthropic' ? '/v1/models?limit=100' : '/models';
  let r;
  try { r = await fetch(p.url.replace(/\/+$/, '') + path, { headers: headers(p), signal: AbortSignal.timeout(15_000), redirect: 'error' }); }
  catch { throw new AiError('This AI cannot be reached.'); }
  if (!r.ok) throw await failure(r, p);
  const text = await r.text();
  const j = text.length < 4_000_000 ? parse(text) : null;
  const list = p.api === 'ollama' ? j?.models : j?.data;
  if (!Array.isArray(list)) throw new AiError('Unexpected answer: is this the right address?');
  const names = list.map(m => String(p.api === 'ollama' ? m.name : m.id || '').replace(/^models\//, '')).filter(n => n && n.length <= 200 && !/embed|whisper|tts|dall-e|moderation|imagen|veo|aqa|transcribe|realtime|sora|image/i.test(n));
  return { names: [...new Set(names)].sort().slice(0, 400), raw: p.api === 'ollama' ? list : null };
}
