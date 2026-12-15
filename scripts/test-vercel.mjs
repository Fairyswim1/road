import {PGlite} from '@electric-sql/pglite';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const db=await PGlite.create();
const server=new PGLiteSocketServer({db,port:55492,host:'127.0.0.1',maxConnections:15});
await server.start();
const base="http://127.0.0.1:3398";
// Isolate both servers from deployment secrets. Only seed cookies inside this disposable database.
const next=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','3398','-H','127.0.0.1'],{stdio:'inherit',env:{...process.env,VERCEL:"",GOOGLE_CLIENT_ID:"test",DATABASE_URL:'postgres://postgres:postgres@127.0.0.1:55492/postgres'}});
try{
for(let i=0;i<50;i++){try{if(next.exitCode!==null)throw Error('test port unavailable');if((await fetch(base)).ok)break}catch{} await new Promise(r=>setTimeout(r,400))}
async function call(path,body,role='teacher',cookie='A',expected=200){
 const r=await fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base,Authorization:'Bearer '+role,Cookie:'__Host-road='+cookie,...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
 const json=r.headers.get('content-type')?.includes('application/json')?await r.json():await r.arrayBuffer();
 if(r.status!==expected)throw Error(path.split('?')[0]+' '+body?.action+' '+r.status+' '+json.error);
 return json;
}
for(const path of ['/ar-game','/ar-lab','/ar-game.js'])assert.equal((await fetch(base+path)).status,200);
await call('teacher',null,'teacher','anonymous');
for(const [key,owner] of [['A','one'],['B','one'],['C','two']])await db.query('insert into teacher_sessions (hash,subject,email,expires) values ($1,$2,$3,$4)',[createHash('sha256').update(key).digest('hex'),owner,owner+'@test.invalid',Date.now()+1000000]);
const opts={action:'create',competition:'solo',title:'AR',mode:'ar',cardCount:1200,names:Array.from({length:40},(_,i)=>String(i+1)),searchMinutes:10,solveMinutes:5,pin:'222333'};
await call('game',opts,'teacher','missing',401);
const {game:g,id}=await call('game',opts);
assert.equal(g.teams.length,40);assert.equal(g.cards.length,1200);
assert.equal((await call('teacher',null,'teacher','B')).lessons[0].id,id);
assert.equal((await call('teacher',null,'teacher','C')).lessons.length,0);
for(const path of ['game','game-ar','problem-bank'])await call(path+'?id='+id,null,'teacher','C',403);
const bank=await call('problem-bank?id='+id);
assert.equal(bank.count,1060);
assert.ok((await call('problem-bank?id='+id+'&entry='+bank.problems[0].id)).answer);
console.log("PASS routes, 40 solo, 1060 bank, cross-device and owner checks");
const [a,b]=g.teams.map(t=>t.token);
const game=async(action,x={},who='teacher',code=200)=>call('game',{action,id,...x},who,'B',code);
const ar=(action,data,who='teacher')=>call('game-ar?id='+id+'&action='+action,data,who);
const read=async(who='teacher')=>(await call('game?id='+id,null,who)).game;
const form=new FormData();
for(const key of ['photo','target'])form.set(key,new Blob([new Uint8Array(350).fill(13)]),key);
for(const [k,v] of Object.entries({version:0,question:'1 + 1',answers:'["2"]',cards:JSON.stringify(g.cards.slice(0,40).map(c=>c.id))}))form.set(k,String(v));
await ar('upload',form);
const {targets:[{id:targetId}],version}=(await read()).ar;
await ar('publish',{version});
await game('start');
assert.equal((await read(a)).teams.length,1);
assert.equal((await read(a)).ar,undefined);
assert.equal((await call('game-ar?id='+id+'&asset=bundle&part=0',null,a)).byteLength,350);
await game('claim',{code:g.cards[0].secret},a,403);
for(const who of [a,b]){
 const q=await ar('answer',{targetId,answer:'2'},who);
 assert.ok(q.code);
 await game('claim',{code:q.code},who);
}
await game('claim',{code:g.cards[2].secret},a,409);
assert.notEqual((await read(a)).cards[0].id,(await read(b)).cards[0].id);
await game('stop');
await game('solve',{teamId:'t2'},a,403);
await game('solve',{teamId:'t1'},a);
const started=(await read(a)).teams[0].startedAt;
await game('solve',{teamId:'t2'},b);
await game('solve',{teamId:'t1'},a);
assert.equal((await read(a)).teams[0].startedAt,started);
assert.ok((await read(b)).teams[0].startedAt);
const board=Array(36).fill(null);board[0]=g.cards[0].id;
await game('board',{teamId:'t1',boardVersion:0,board},a);
await game('submit',{teamId:'t1',incomplete:true},a);
assert.equal((await read(a)).teams[0].status,'submitted');
await game('pause',{teamId:'t2'},b,403);
assert.equal((await read(b)).teams[0].board[0],null);
const copy=await game('clone',{competition:'team',title:'copy',pin:'123456',names:['x','y'],requestId:randomUUID().replaceAll('-','')});
await call('game',{action:'start',id:copy.id});
await call('game',{action:'stop',id:copy.id});
await call('game',{action:'solve',id:copy.id,teamId:'t1'},copy.game.teams[0].token,'B',403);
assert.equal(copy.game.teams.length,2);assert.equal(copy.game.ar.targets.length,1);
assert.equal(copy.game.cards.filter(c=>c.owner).length,0);
await call('teacher',{action:'hide',id});
assert.ok((await call('teacher')).lessons.find(l=>l.id===id).hidden);
await call('teacher',{action:'restore',id});
process.env.TEST_ROAD_URL=base;
process.env.TEST_ROAD_COOKIE='__Host-road=B';
await import('./test-card-drop.mjs');
await import('./test-practice.mjs');
await call('teacher',{action:'logout'});
await call('game?id='+id,null,'teacher','A',403);
console.log('PASS AR binary, question, claim, per-user cards & board, clone, hide, restore, logout');
}finally{next.kill();await server.stop();await db.close()}
