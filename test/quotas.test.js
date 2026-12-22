const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const server = fs.readFileSync(require.resolve('../server.js'),'utf8');
const html = fs.readFileSync(require.resolve('../public/index.html'),'utf8');
const ctx = {save(){},Date};
vm.runInNewContext(server.slice(server.indexOf('function usageIA('),server.indexOf('function providerView('))+html.slice(html.indexOf('function quotaVue('),html.indexOf('function majQuota(')),ctx);
test('Claude warning, rejection and expiry across windows',()=>{
  const p={};
  const event=(status,rateLimitType,h)=>ctx.quotaCLI(p,{type:'rate_limit_event',rate_limit_info:{status,rateLimitType,utilization:.91,resetsAt:Date.now()/1000+h*3600}});
  event('allowed_warning','session',2);
  assert.equal(ctx.quotaVue(p).percent,91);
  assert.equal(ctx.quotaVue(p).blocked,false);
  event('rejected','session',2);
  event('rejected','weekly',5);
  assert.match(ctx.quotaVue(p).label,/5h/);
  p.windows.forEach(w=>w.until=1);
  assert.ok(!ctx.quotaVue(p).blocked);
});
test('Codex usage and retry, HTTP retry without an invented deadline',()=>{
  const p={};
  ctx.quotaCLI(p,{type:'turn.completed',usage:{input_tokens:15,output_tokens:7}});
  assert.equal(p.meter.tokens,22);
  ctx.quotaHTTP(p,{status:429,headers:new Headers()});
  assert.ok(!ctx.quotaVue(p).blocked);
  ctx.quotaCLI(p,{type:'turn.failed',error:{message:'Usage limit reached. Try again in 10 minutes'}});
  assert.match(ctx.quotaVue(p).label,/10min/);
  ctx.quotaHTTP(p,{status:429,headers:new Headers({'retry-after':'7200'})});
  assert.match(ctx.quotaVue(p).label,/2h/);
});
test('a successful Claude retry clears only the earlier blocks', () => {
  const p = {};
  const event = (rateLimitType, status) => ctx.quotaCLI(p, {
    type: 'rate_limit_event', rate_limit_info: {
      rateLimitType, status, resetsAt: Date.now() / 1000 + 7200,
    },
  });
  event('session', 'rejected');
  event('weekly', 'rejected');
  event('other', 'allowed');
  const before = p.windows.filter(w => w.blocked);
  ctx.clearClaudeBlocks(p, before, { subtype: 'error_during_execution', is_error: true });
  assert.equal(p.windows.filter(w => w.blocked).length, 2);
  event('weekly', 'rejected');
  ctx.clearClaudeBlocks(p, before, { subtype: 'success', usage: { output_tokens: 10 } });
  assert.equal(p.windows.map(w => w.key).join(','), 'other,weekly');
  assert.equal(ctx.quotaVue(p).blocked, true);
  ctx.clearClaudeBlocks(p, p.windows.filter(w => w.blocked), { subtype: 'success', usage: { output_tokens: 10 } });
  assert.equal(ctx.quotaVue(p).blocked, false);
});
