// The page an AI wrote, served alone. It is code nobody reviewed: it runs in an
// opaque origin (CSP sandbox, on the response itself, so also when opened in
// its own tab), without cookies, storage or access to Mosaik, and without
// network unless the window's "Web resources" switch is on.
const WEB = 'https:';

export function previewPolicy(web = false) {
  const w = web ? ' ' + WEB : '';
  return ['sandbox allow-scripts', "default-src 'none'", `script-src 'unsafe-inline' 'unsafe-eval' blob: data:${w}`, `style-src 'unsafe-inline'${w}`,
    `img-src data: blob:${w}`, `font-src data:${w}`, `media-src data: blob:${w}`, `connect-src ${web ? WEB : "'none'"}`, 'worker-src blob:', "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'"].join('; ');
}

// Runs first in the page: tells the window about script errors, and lets
// Escape leave the full screen. Text only, read by the page that owns the frame.
const HELPER = `<script>(()=>{const s=(t,m)=>{try{parent.postMessage({mosaik:t,text:String(m||'').slice(0,500)},'*')}catch{}};` +
  `addEventListener('error',e=>s('error',e.message?e.message+(e.lineno?' (line '+e.lineno+')':''):'A resource could not be loaded: '+(e.target&&(e.target.src||e.target.href)||'')),true);` +
  `addEventListener('unhandledrejection',e=>s('error',e.reason&&e.reason.message||e.reason));` +
  `addEventListener('keydown',e=>{if(e.key==='Escape')s('escape')});` +
  // A page that is being changed comes back where the reader was.
  `let k=0;addEventListener('scroll',()=>{k||=setTimeout(()=>{k=0;try{parent.postMessage({mosaik:'scroll',y:Math.round(scrollY)},'*')}catch{}},150)},{passive:true});` +
  `const y=+(/^#y=(\\d{1,7})$/.exec(location.hash)||[])[1];if(y)addEventListener('load',()=>scrollTo(0,y));` +
  `addEventListener('securitypolicyviolation',e=>{if(/^https?:/.test(e.blockedURI))s('blocked',e.blockedURI)})})()</script>`;

// Where the helper goes: after <head>, else after <html>, else after the doctype.
export function inject(html, final = false) {
  const m = /<head\b[^>]*>/i.exec(html) || ((final || html.length > 2000) && (/<html\b[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html)));
  if (m) return html.slice(0, m.index + m[0].length) + HELPER + html.slice(m.index + m[0].length);
  return final || html.length > 2000 ? HELPER + html : null;
}

export function servePreview({ res, version, live, web }) {
  res.setHeader('Content-Security-Policy', previewPolicy(web));
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  if (!live) return res.end(inject(version.content, true));
  // Being changed piece by piece: the page as it is now, asked again after each change.
  if (live.whole) return res.end(inject(live.text, true));
  // Still being written: the page is sent as it comes and takes shape on screen.
  let head = live.text, started = false;
  const push = () => { if (started) return; const h = inject(head); if (h) { started = true; res.write(h); } };
  const more = t => { if (started) res.write(t); else { head += t; push(); } };
  const end = () => { if (!started) res.write(inject(head, true)); res.end(); off(); };
  const off = () => { live.emitter.off('text', more); live.emitter.off('end', end); };
  live.emitter.on('text', more); live.emitter.on('end', end);
  res.on('close', off);
  push();
}
