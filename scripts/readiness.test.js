const test = require('node:test');
const assert = require('node:assert/strict');
const {settings,summarize,stage} = require('../e2e/readiness.cjs');
const {parse,monitor} = require('./readiness-monitor');

test('limits work before Compose starts',()=>{
  assert.deepEqual(settings({}).stages,[1,5,10,25]);
  for (const env of [{READINESS_STAGES:'0'},{READINESS_STAGES:'101'},{READINESS_STAGES:'1,'},
    {READINESS_SECONDS:'301'},{READINESS_PAUSE_MS:'-1'},{READINESS_ERROR_BPS:'10001'}])
    assert.throws(()=>settings(env));
});
test('reports nearest rank, counts errors and strips other fields',()=>{
  const samples = Array.from({length:20},(_,i)=>({ms:20-i,body:'private'}));
  samples[0].error='http_503';
  assert.deepEqual(summarize(samples),{requests:20,failed:1,errors:{http_503:1},p95Ms:19});
});
test('filters container stats by exact project prefix',async()=>{
  const data = ['qa-1-patient-1','qa-11-staff-1'].map(Name=>JSON.stringify({
    Name,CPUPerc:'4.1%',MemUsage:'20MiB',BlockIO:'2MB',ID:'private',
  })).join('\n');
  assert.deepEqual(parse(data,'qa-1'),[{service:'patient-1',cpuPercent:4.1,memory:'20MiB',blockIO:'2MB'}]);
  await assert.rejects(monitor('mdsystem'),/Disposable/);
});
test('marks a 200 HTML fallback and an HTTP error as failures',async t=>{
  t.mock.method(global,'fetch',async url=>{
    if(url.endsWith('/mine')) return new Response('<html>');
    return new Response('',{status:503});
  });
  const result=await stage(5,{seconds:0.1,pauseMs:1000,p95LimitMs:1000,errorLimitBps:0},['test','test']);
  assert.equal(result.passed,false);
  assert.equal(result.failed,5);
  assert.equal(result.errors.http_503,3);
  assert.equal(result.errors.transport_or_json,2);
});
