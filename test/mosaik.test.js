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
  t.after(() => { child.kill(); fs.rmSync(dir,{recursive:true,force:true}); });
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
  const create = fields => fetch(api+'/canvases',{headers,method:'POST',body:JSON.stringify({title:'Example',...fields})});
  const made = await create({});
  assert.equal(made.status,200);
  const {canvas} = await made.json();
  const read = await fetch(api+'/canvases/'+canvas.id,{headers});
  assert.deepEqual((await read.json()).windows,[]);
  assert.equal((await create({template:'team'})).status,400);
});
