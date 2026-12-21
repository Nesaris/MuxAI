const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
test('A partial reply resumes once ahead of a full queue', () => {
  const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const waiting = Array.from({length:10}, (_,id) => ({id}));
  const conv = {id:'chat', file:waiting.slice()};
  const msgs = [];
  const ctx = { db:{convs:[conv],telegram:{}}, newId:()=>11, save(){},
    runs:new Map([['chat',{msgId:'partial',text:'hello',tools:[],captures:[]}]]),
    loadMsgs:()=>msgs, saveMsgs(){}, I18N:{pick:()=> 'en', t:(_,s)=>s} };
  vm.runInNewContext(src.slice(src.indexOf('function garderRunsInterrompus'), src.indexOf('const REPRENDRE_TEXTE')),ctx);
  const restart = src.slice(src.indexOf('const REPRENDRE_TEXTE'),src.indexOf('// Messages waiting in a queue'));
  for (let i=0;i<2;i++) {
    ctx.garderRunsInterrompus();
    vm.runInNewContext(restart,{...ctx});
  }
  assert.equal(msgs.length,1);
  assert.equal(msgs[0].content,'hello');
  assert.equal(conv.file[0].reprise,true);
  assert.deepEqual(conv.file.slice(1),waiting);
});
test('Draft text survives reload, expires and clears on send', () => {
  const html = fs.readFileSync(require.resolve('../public/index.html'), 'utf8');
  const data = new Map();
  const ctx = { S: { me: { id: 'a' } }, store: { get: k => data.get(k), set: (k,v) => data.set(k,v) } };
  vm.runInNewContext(html.slice(html.indexOf('const cleBrouillons ='), html.indexOf('let noterT =')), ctx);
  ctx.noterBrouillon('one','hello');
  ctx.S.me.id = 'b';
  assert.equal(ctx.lireBrouillon('one'),'');
  ctx.S.me.id = 'a';
  assert.equal(ctx.lireBrouillon('one'),'hello');
  ctx.noterBrouillon('one','');
  assert.equal(ctx.lireBrouillon('one'),'');
  ctx.noterBrouillon('two','expired');
  data.values().next().value.two.ts = 1;
  assert.equal(ctx.lireBrouillon('two'),'');
});
