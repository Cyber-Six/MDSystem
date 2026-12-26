const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appendFileSync } = require('node:fs');
const { join } = require('node:path');
const execute = promisify(execFile);

function parse(text, project) {
  const prefix = project+'-';
  return text.trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))
    .filter(row=>row.Name.startsWith(prefix))
    .map(row=>({service:row.Name.slice(prefix.length),cpuPercent:parseFloat(row.CPUPerc),
      memory:row.MemUsage,blockIO:row.BlockIO}));
}

async function monitor(project,dir,work) {
  if (!/^mdse2e-\d{13}-[a-f0-9]{10}$/.test(project)) throw Error('Disposable project required');
  const options = {windowsHide:true,timeout:12000};
  const {stdout} = await execute('docker',['ps','--filter','label=com.docker.compose.project='+project,'-q'],options);
  const ids = stdout.trim().split(/\s+/);
  if (!ids.every(id=>/^[a-f0-9]{12,64}$/.test(id))) throw Error('Missing test containers');
  let pending;
  function sample() {
    if (pending) return;
    pending = execute('docker',['stats','--no-stream','--format','{{json .}}',...ids],options)
      .then(result=>{
        const containers = parse(result.stdout,project);
        appendFileSync(join(dir,'resources.jsonl'),JSON.stringify({time:new Date(),containers})+'\n');
      }).catch(()=>console.warn('Readiness resource sample unavailable'))
      .finally(()=>{pending=undefined;});
  }
  sample();
  const timer = setInterval(sample,5000);
  try { await work(); }
  finally { clearInterval(timer); await pending; }
}
module.exports = {monitor,parse};
