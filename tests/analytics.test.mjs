import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { questions } from '../questions.js';
import { topics } from '../topics.js';

test('anonymous collection and protected aggregated stats', async () => {
  assert.equal(questions.length,50);
  assert.equal(topics.length,50);
  const listener=net.createServer();
  listener.listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port;
  await new Promise(r=>listener.close(r));
  const dir=await mkdtemp(join(tmpdir(),'tamavi-test-'));
  const password='integration-secret-not-production';
  const server=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url), env:{...process.env,PORT:String(port),HOST:'127.0.0.1',ADMIN_PASSWORD:password,RESULTS_DB:join(dir,'test.sqlite')},stdio:['ignore','pipe','pipe']});
  try {
    await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('server exited')})]);
    const base='http://127.0.0.1:'+port;
    const headers={'Content-Type':'application/json'};
    const api=(body,extra={})=>fetch(base+'/api/results',{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
    const auth={'Authorization':'Basic '+Buffer.from('admin:'+password).toString('base64')};
    assert.equal((await fetch(base+'/admin')).status,401);
    assert.equal((await fetch(base+'/admin/stats.json')).status,401);
    assert.equal((await fetch(base+'/private-data/results.sqlite')).status,404);
    assert.equal((await fetch(base+'/analytics-config.js')).status,200);
    const answers=questions.map(q=>q.answer), id=randomUUID();
    assert.equal((await api({id,answers:[0]})).status,400);
    assert.equal((await api({id,answers},{'sec-fetch-site':'cross-site'})).status,403);
    assert.equal((await api({id,answers,interest:null,level:'A1'})).status,200);
    assert.equal((await api({id,answers,interest:'yes'})).status,200);
    const wrong=[...answers];wrong[5]=(wrong[5]+1)%4;
    assert.equal((await api({id,answers:wrong,interest:null})).status,409);
    assert.equal((await api({id:randomUUID(),answers:wrong,interest:'maybe'})).status,200);
    const stats=await(await fetch(base+'/admin/stats.json',{headers:auth})).json();
    assert.equal(stats.total,2);
    assert.equal(stats.levels.B2,2);
    assert.equal(stats.interest.yes,1);
    assert.equal(stats.interest.maybe,1);
    assert.equal(stats.questions[5].errors,1);
    assert.equal(stats.topics.find(t=>t.topic==='Question formation').errors,1);
    assert.match(await(await fetch(base+'/admin',{headers:auth})).text(),/Статистика теста/);
    const filtered=await(await fetch(base+'/admin/stats.json?level=A1',{headers:auth})).json();
    assert.equal(filtered.filtered,0);
  } finally {
    const stopped=once(server,'exit');server.kill();await stopped;await rm(dir,{recursive:true,force:true});
  }
});
