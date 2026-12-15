import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {privatePracticeKey,loadPrivatePractice,savePrivatePractice,cleanPracticeBoard} from '../lib/private-practice.ts';
const empty=()=>Array(36).fill(null);
const device=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}};
const a=device(),b=device(),key=privatePracticeKey('lesson','team'),owned=new Set(['a','b']);
const old=empty();old[0]='a';
assert.deepEqual(loadPrivatePractice(a,key,owned,old),old);
const draft=empty();draft[7]='b';assert.ok(savePrivatePractice(a,key,draft));
assert.deepEqual(loadPrivatePractice(a,key,owned,old),draft);
assert.deepEqual(loadPrivatePractice(b,key,owned,old),old);
assert.ok(savePrivatePractice(b,key,old));assert.ok(savePrivatePractice(a,key,empty()));
assert.deepEqual(loadPrivatePractice(b,key,owned),old);
assert.deepEqual(loadPrivatePractice(a,key,owned,old),empty()); // empty is a saved choice, not legacy migration
assert.deepEqual(loadPrivatePractice(a,privatePracticeKey('other','team'),owned),empty());
assert.deepEqual(loadPrivatePractice(a,privatePracticeKey('lesson','other'),owned),empty());
a.setItem(key,'broken JSON');assert.deepEqual(loadPrivatePractice(a,key,owned,old),old);
assert.deepEqual(cleanPracticeBoard(['a','a','foreign',7,...empty()],owned).slice(0,4),['a',null,null,null]);
assert.equal(cleanPracticeBoard([],owned).length,36);
const denied={getItem(){throw Error('blocked')},setItem(){throw Error('quota')}};
assert.deepEqual(loadPrivatePractice(denied,key,owned,old),old);assert.equal(savePrivatePractice(denied,key,draft),false);
console.log('PASS independent device storage, per-lesson/team isolation, reload restoration, private clearing, one-time legacy copy, malformed/foreign/duplicate cards, unavailable-storage fallback');
const base=process.env.TEST_ROAD_URL||'http://127.0.0.1:5173';
const auth=process.env.TEST_ROAD_COOKIE?{Cookie:process.env.TEST_ROAD_COOKIE}:{};
async function call(body,token){const r=await fetch(base+'/api/game',{method:'POST',headers:{...auth,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
const made=await call({action:'create',title:'개인 연습판 · 스크롤 확인',names:['연습 1모둠','다른 모둠'],pin:'246810',cardCount:60,searchMinutes:30,solveMinutes:10,allNumbers:false});
assert.equal(made.status,200);const {id,adminToken,game:g}=made.data,t=g.teams[0],ids=g.cards.map(c=>c.id);
const request=(action,extra={},token=adminToken)=>call({action,id,...extra},token);
const state=()=>fetch(base+'/api/game?id='+id,{headers:{...auth,Authorization:'Bearer '+adminToken}}).then(r=>r.json());
assert.equal((await request('start')).status,200);
for(const c of g.cards.slice(0,40))assert.equal((await request('claim',{code:c.secret},t.token)).status,200);
const before=await state(),board=empty();board[0]=ids[0];
for(const token of [t.token,adminToken]){const r=await request('practice',{teamId:t.id,board,boardVersion:0},token);assert.equal(r.status,409);assert.match(r.data.error,/개인별/);}
assert.equal((await request('board',{teamId:t.id,board,boardVersion:0},t.token)).status,403);
assert.equal((await request('submit',{teamId:t.id,incomplete:true},t.token)).status,403);
const after=await state();assert.equal(after.revision,before.revision);assert.deepEqual(after.game,before.game);
assert.equal((await request('return',{teamId:t.id})).status,200);
assert.equal((await request('solve',{teamId:t.id})).status,200);
assert.equal((await request('board',{teamId:t.id,board,boardVersion:0})).status,200);
assert.equal((await request('submit',{teamId:t.id,incomplete:true})).status,200);
assert.equal((await request('practice',{teamId:t.id,board:empty(),boardVersion:0},t.token)).status,409);
const final=await state();assert.deepEqual(final.game.teams[0].board,board);assert.equal(final.game.teams[0].status,'submitted');assert.equal(final.game.teams[0].practiceBoard,undefined);
if(!process.env.TEST_ROAD_COOKIE){mkdirSync('.sites-runtime',{recursive:true});writeFileSync('.sites-runtime/private-practice-ui.json',JSON.stringify({id,adminToken,token:t.token,teamId:t.id,ids}));}
console.log('PASS old shared writes blocked without mutation, official teacher board/submission unchanged, student official-write protection');
