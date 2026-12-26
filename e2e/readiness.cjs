// Runs only in the disposable Compose test-runner. Never accept a target URL.
const { setTimeout: pause } = require('node:timers/promises');
const { writeFileSync } = require('node:fs');
const urls = ['http://patient:3000','http://staff:3001'];

function settings(env) {
  function integer(input, min, max) {
    const n = Number(input);
    if (!Number.isInteger(n) || n < min || n > max) throw Error('Invalid readiness setting');
    return n;
  }
  const stages = (env.READINESS_STAGES ?? '1,5,10,25').split(',').map(n=>integer(n,1,100));
  if (stages.length > 10) throw Error('Too many stages');
  return {
    stages, seconds:integer(env.READINESS_SECONDS ?? 10,1,300),
    pauseMs:integer(env.READINESS_PAUSE_MS ?? 500,100,10000),
    p95LimitMs:integer(env.READINESS_P95_MS ?? 1000,1,10000),
    errorLimitBps:integer(env.READINESS_ERROR_BPS ?? 100,0,10000),
  };
}

function summarize(samples) {
  const times = samples.map(s=>s.ms).sort((a,b)=>a-b);
  const failures = samples.filter(s=>s.error);
  const errors = {};
  for (const item of failures) errors[item.error] = (errors[item.error] || 0)+1;
  return {requests:times.length, failed:failures.length, errors,
    p95Ms:times[Math.ceil(times.length*0.95)-1] ?? null};
}

const routes = [
  [0,'/clinic-queue/mine',body=>Object.hasOwn(body,'visit')],
  [1,'/automation-inbox',Array.isArray],
  [0,'/engagement/mine',body=>Array.isArray(body.tasks)],
  [1,'/clinic-queue/config',body=>Array.isArray(body.clinics)],
  [0,'/automation-inbox',Array.isArray],
];

async function stage(workers,config,tokens) {
  const samples = [];
  const startedAt = new Date().toISOString();
  const start = performance.now();
  const end = start+config.seconds*1000;
  await Promise.all(Array.from({length:workers},async (_,index)=>{
    let i=index;
    while (performance.now()<end) {
      const [role,path,valid] = routes[i++ % routes.length];
      const before = performance.now();
      let error;
      try {
        const response = await fetch(urls[role]+path,{
          headers:{authorization:'Bearer '+tokens[role]},redirect:'error',signal:AbortSignal.timeout(10000),
        });
        if (!response.ok) {
          error = 'http_'+response.status;
          await response.body?.cancel();
        } else if (!valid(await response.json())) error='shape';
      } catch { error='transport_or_json'; }
      samples.push({route:(role?'staff':'patient')+path,ms:Math.ceil(performance.now()-before),error});
      if (performance.now()+config.pauseMs>=end) break;
      await pause(config.pauseMs);
    }
  }));
  await pause(Math.max(0,end-performance.now()));
  const elapsed = performance.now()-start;
  const metrics = summarize(samples);
  const byRoute = Object.fromEntries([...new Set(samples.map(s=>s.route))]
    .map(route=>[route,summarize(samples.filter(s=>s.route===route))]));
  const passed = Object.keys(byRoute).length===routes.length &&
    Object.values(byRoute).every(m=>m.p95Ms<=config.p95LimitMs && m.failed*10000<=config.errorLimitBps*m.requests);
  return {workers,startedAt,...metrics,requestsPerSecond:Number((samples.length*1000/elapsed).toFixed(2)),byRoute,passed};
}

async function main(env) {
  if (env.E2E_CORE!=='1' || env.E2E_PATIENT_URL!==urls[0] || env.E2E_STAFF_URL!==urls[1] ||
      env.MAILPIT_URL!=='http://smtp:8025') throw Error('Disposable runner required');
  const config = settings(env);
  const { chromium } = require('@playwright/test');
  const { signIn } = require('./core/auth');
  const browser = await chromium.launch();
  const tokens = [];
  try {
    for (const [role,email] of [env.E2E_PATIENT_EMAIL,env.E2E_STAFF_EMAIL].entries()) {
      const page = await browser.newPage();
      tokens.push((await signIn(page,urls[role],email)).accessToken);
      await page.close();
    }
  } finally { await browser.close(); }
  const report = {config,architecture:process.arch,syntheticSessions:2,stages:[]};
  for (const workers of config.stages) {
    const result = await stage(workers,config,tokens);
    report.stages.push(result);
    writeFileSync('/tests/e2e-results/readiness.json',JSON.stringify(report,null,2));
    console.log('Readiness',workers,'workers',result.requests,'requests',result.p95Ms,'ms p95',result.failed,'errors');
    if (!result.passed) throw Error('Stage missed acceptance criteria');
  }
}
if (require.main===module) main(process.env).catch(()=>{
  console.error('Readiness failed. Check test stack, synthetic login and readiness.json if generated.');
  process.exitCode=1;
});
module.exports = {settings,summarize,stage};
