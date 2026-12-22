import http from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { questions } from './questions.js';
import { scoreAnswers } from './scoring.js';
import { topics } from './topics.js';

const root = dirname(fileURLToPath(import.meta.url));
const password = process.env.ADMIN_PASSWORD;
if (!password || password.length < 16) throw new Error('Set ADMIN_PASSWORD (at least 16 characters).');
if (topics.length !== questions.length) throw new Error('Question/topic mapping mismatch');
const dbPath = resolve(process.env.RESULTS_DB || './private-data/results.sqlite');
mkdirSync(dirname(dbPath), {recursive:true, mode:0o700});
const allowedOrigin = 'https://englatati.github.io';
const version = createHash('sha256').update(JSON.stringify(questions)).digest('hex').slice(0,16);
const db = new DatabaseSync(dbPath);
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS attempts (
 id TEXT PRIMARY KEY, version TEXT NOT NULL, created_at TEXT NOT NULL,
 answers TEXT NOT NULL, level TEXT NOT NULL, score TEXT NOT NULL, interest TEXT
);`);
const insert = db.prepare(`INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?)
 ON CONFLICT(id) DO UPDATE SET interest=COALESCE(excluded.interest, attempts.interest)
 WHERE attempts.version=excluded.version AND attempts.answers=excluded.answers`);
const all = db.prepare('SELECT * FROM attempts WHERE version=? ORDER BY created_at DESC');
const files = new Map([
 ['/', ['index.html','text/html']], ['/index.html',['index.html','text/html']],
 ...['app','questions','scoring','results','topics'].map(n => ['/'+n+'.js',[n+'.js','text/javascript']]),
 ['/styles.css',['styles.css','text/css']]
]);
const esc = s => String(s).replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function send(res, code, type, body) {
 res.writeHead(code, {'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'"});
 res.end(body);
}
const json = (res,code,body) => send(res,code,'application/json',JSON.stringify(body));
function authorized(req) {
 const expected = Buffer.from('Basic '+Buffer.from('admin:'+password).toString('base64'));
 const actual = Buffer.from(req.headers.authorization || '');
 return actual.length === expected.length && timingSafeEqual(actual,expected);
}
function getStats(level = null) {
 const rows = all.all(version);
 const levels = Object.create(null), interest = {yes:0,maybe:0,no:0,unanswered:0};
 for(const r of rows){levels[r.level]=(levels[r.level]||0)+1;interest[r.interest || 'unanswered']++;}
 const sample = rows.filter(r=>!level || r.level===level).map(r=>JSON.parse(r.answers));
 const byQuestion = questions.map((q,i)=>{
  const selections = [0,0,0,0];
  for(const a of sample) selections[a[i]]++;
  const errors = sample.length-selections[q.answer];
  return {number:i+1, topic:topics[i], sentence:q.sentence, correct:q.choices[q.answer], errors, n:sample.length, answers:selections, options:q.choices};
 });
 const group = new Map();
 for(const q of byQuestion){
  const item = group.get(q.topic)||{topic:q.topic, questions:0, errors:0, n:0};
  item.questions++; item.errors+=q.errors; item.n+=q.n; group.set(q.topic,item);
 }
 const percent = (x) => x.n ? x.errors/x.n : 0;
 return {version,total:rows.length,filtered:sample.length,levels,interest,
  topics:[...group.values()].sort((a,b)=>percent(b)-percent(a)),questions:byQuestion};
}
function adminPage(stats,selected) {
 const pct = x=>x.n ? Math.round(x.errors/x.n*100)+'%' : '—';
 const rows = (items,fn)=>items.map(fn).join('');
 return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Статистика · english.tamavi</title>
 <style>body{font:16px system-ui;color:#242820;background:#f7f5ef;margin:0}main{max-width:980px;margin:auto;padding:24px}h1{font-size:2rem}section{background:white;border:1px solid #dedbd1;border-radius:14px;padding:16px;margin:16px 0;overflow:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:10px;border-bottom:1px solid #ddd;vertical-align:top}button,select{font:inherit;padding:8px}a{color:#325741} small {color:#555}</style>
 <main><h1>Статистика теста</h1><p>Версия ${esc(stats.version)} · ${stats.total} завершённых отправок с согласием</p>
 <p>Повторные прохождения учитываются отдельно. Уровень ориентировочный, только по грамматике.</p>
 <section><h2>Уровни</h2><table>${rows(Object.entries(stats.levels),([k,v])=>`<tr><td>${esc(k)}</td><td>${v}</td></tr>`) || '<tr><td>Пока нет результатов</td></tr>'}</table></section>
 <section><h2>Интерес к группам</h2><table>${rows([['Да',stats.interest.yes],['Возможно',stats.interest.maybe],['Нет',stats.interest.no],['Не ответили',stats.interest.unanswered]],([k,v])=>`<tr><td>${k}</td><td>${v}</td></tr>`)}</table></section>
 <form method="get"><label>Уровень <select name="level"><option value="">Все</option>${rows(Object.keys(stats.levels),k=>`<option ${k===selected?'selected':''}>${esc(k)}</option>`)}</select></label> <button>Показать</button></form>
 <p>В выборке: ${stats.filtered}. <a href="/admin/stats.json${selected?'?level='+encodeURIComponent(selected):''}">Данные JSON</a></p>
 <section><h2>Ошибки по темам</h2><table><thead><tr><th>Тема</th><th>Заданий</th><th>Ошибок / ответов</th><th>Доля ошибок</th></tr></thead><tbody>${rows(stats.topics,x=>`<tr><td>${esc(x.topic)}</td><td>${x.questions}</td><td>${x.errors} / ${x.n}</td><td>${pct(x)}</td></tr>`)}</tbody></table><small>Некоторые темы представлены всего одним заданием. Процент служит ориентиром.</small></section>
 <section><h2>Отдельные вопросы</h2><table><thead><tr><th>Вопрос</th><th>Ошибок</th><th>Выбор вариантов</th></tr></thead><tbody>${rows(stats.questions,q=>`<tr><td>${q.number}. ${esc(q.sentence)}<br><small>${esc(q.topic)} · ключ: ${esc(q.correct)}</small></td><td>${q.errors} / ${q.n}</td><td>${rows(q.options,(v,i)=>`<div>${esc(v)} — ${q.answers[i]}</div>`)}</td></tr>`)}</tbody></table></section></main></html>`;
}
const server = http.createServer(async (req,res)=>{
 try {
  const url = new URL(req.url,'http://localhost');
  if (req.method==='GET' && url.pathname==='/analytics-config.js') return send(res,200,'text/javascript','export const analyticsEnabled = true; export const analyticsEndpoint = "./api/results";');
  if (req.method==='GET' && files.has(url.pathname)) {
   const [name,mime] = files.get(url.pathname);
   return send(res,200,mime,readFileSync(resolve(root,name)));
  }
  if (url.pathname==='/api/results') {
   const origin = req.headers.origin;
   const crossSite = req.headers['sec-fetch-site'] === 'cross-site';
   if(origin === allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin',allowedOrigin);
    res.setHeader('Vary','Origin');
   } else if (crossSite || (origin && req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    return json(res,403,{error:'origin not allowed'});
   }
   if(req.method === 'OPTIONS') {
    if(origin !== allowedOrigin) return json(res,403,{error:'origin not allowed'});
    res.writeHead(204, {'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600'});
    return res.end();
   }
  }
  if (url.pathname==='/api/results' && req.method==='POST'){
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) return json(res,415,{error:'JSON required'});
   let size=0, chunks=[];
   for await(const chunk of req){size+=chunk.length;if(size>4096)return json(res,413,{error:'too large'});chunks.push(chunk);}
   let p; try{p=JSON.parse(Buffer.concat(chunks).toString())}catch{return json(res,400,{error:'invalid JSON'});}
   if(!p || typeof p!=='object' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(p.id||'')
      || !Array.isArray(p.answers) || p.answers.length!==questions.length || !p.answers.every(a=>Number.isInteger(a)&&a>=0&&a<=3)
      || ![null,'yes','maybe','no'].includes(p.interest ?? null)) return json(res,400,{error:'invalid submission'});
   if(p.version !== version) return json(res,409,{error:'question version mismatch'});
   const result = scoreAnswers(questions,p.answers);
   const saved=insert.run(p.id,version,new Date().toISOString(),JSON.stringify(p.answers),result.level,JSON.stringify(result.scores),p.interest??null);
   if(saved.changes===0) return json(res,409,{error:'attempt mismatch'});
   return json(res,200,{ok:true});
  }
  if (req.method==='GET' && ['/admin','/admin/stats.json'].includes(url.pathname)){
   if(!authorized(req)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="TAMAVI statistics"','Cache-Control':'no-store'});return res.end('Authentication required');}
   const level=url.searchParams.get('level')||null;
   const s=getStats(level);
   return url.pathname.endsWith('.json') ? json(res,200,s) : send(res,200,'text/html',adminPage(s,level));
  }
  return json(res,404,{error:'not found'});
 }catch(err){console.error('Request failed:',err.name);if(!res.headersSent)json(res,500,{error:'server error'});else res.end();}
});
server.requestTimeout=15000;
server.listen(Number(process.env.PORT || 8000), process.env.HOST || '127.0.0.1',()=>console.log('Grammar test server ready'));
