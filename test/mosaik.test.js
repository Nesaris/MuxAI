'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');

test('Agents uses the MuxAI session and creates only blank canvases', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'muxai-board-'));
  const child = spawn(process.execPath,[path.resolve(__dirname,'../server.js')], {
    env:{...process.env, HOST:'127.0.0.1', PORT:'0', MUXAI_DATA:dir, MUXAI_HUB_IA_URL:''}
  });
  // The server still writes while it stops: its folder goes once it is gone.
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { const gone = new Promise(r => child.once('exit',r)); child.kill('SIGKILL'); await gone; }
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const base = await new Promise((resolve,reject) => {
    child.stdout.on('data', data => {
      const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) resolve(match[0]);
    });
    child.on('exit', () => reject(new Error('Server stopped')));
  });
  const api = base + '/mosaik/api';
  assert.equal((await fetch(api+'/state')).status,401);
  const register = await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:'demo',password:require('node:crypto').randomUUID()})});
  const headers = {cookie:register.headers.get('set-cookie').split(';')[0],'Content-Type':'application/json'};
  const page = await fetch(base+'/mosaik/',{headers}), html = await page.text();
  assert.match(html,/data-gamme="studio"/);
  assert.match(page.headers.get('content-security-policy'),/default-src 'none'.*script-src 'self';.*font-src 'self'/);
  const fontUrl = base + html.match(/href="([^"]+\.woff2)"/)[1];
  const font = await fetch(fontUrl,{headers});
  assert.equal(font.headers.get('content-type'),'font/woff2');
  assert.equal(Buffer.from(await font.arrayBuffer()).toString('latin1',0,4),'wOF2');
  assert.equal((await fetch(fontUrl)).status,401);
  for (const [, ref] of html.matchAll(/(?:src|href)="(\/mosaik\/[^"]+)"/g)) assert.equal((await fetch(base+ref,{headers})).status,200,ref);
  const create = fields => fetch(api+'/canvases',{headers,method:'POST',body:JSON.stringify({title:'Example',...fields})});
  const made = await create({});
  assert.equal(made.status,200);
  const {canvas} = await made.json();
  const read = await fetch(api+'/canvases/'+canvas.id,{headers});
  assert.deepEqual((await read.json()).windows,[]);
  assert.equal((await create({template:'team'})).status,400);
});

// Safari names the wrong window as the sender of a message that a page posts to the page holding it as the value a
// function returns (a tail call). MuxAI listens to its frame only: it ignores such a message, and the way back
// from Mosaik stays shut.
test('Mosaik speaks to MuxAI by a statement, and MuxAI listens to its frame only', () => {
  const root = path.resolve(__dirname,'..'), web = path.join(root,'mosaik/web');
  const posts = fs.readdirSync(web,{recursive:true}).filter(f => f.endsWith('.js'))
    .flatMap(f => fs.readFileSync(path.join(web,f),'utf8').split('\n').filter(line => /\bparent\b[^;]*\.postMessage\b/.test(line)).map(line => f+': '+line.trim()));
  assert.deepEqual(posts,['app.js: function tell(what) { parent.postMessage(what, location.origin); }']);
  const shell = fs.readFileSync(path.join(root,'public/index.html'),'utf8');
  assert.match(shell,/if \(e\.source !== frame\.contentWindow \|\| e\.origin !== location\.origin\) return;\n\s*if \(e\.data === 'mosaik:ready'\)/);
});
