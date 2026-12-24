import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=new URL('..',import.meta.url).pathname;const db=new PGlite();
await db.exec('create role anon; create role authenticated;');
for(let i=0;i<2;i++){await db.exec(await fs.readFile(root+'/supabase/leaderboard.sql','utf8'));await db.exec(await fs.readFile(root+'/supabase/study-social.sql','utf8'));}
const A='a'.repeat(40),B='b'.repeat(64),C='c'.repeat(64);
const rpc=async(name,args)=>{const values=args.map((_,i)=>`$${i+1}`).join(',');return(await db.query(`select public.${name}(${values}) as out`,args)).rows[0].out;};
const wk=(await db.query('select public.study_week_start()::text as week')).rows[0].week;
for(const [id,name,exp,realm,seconds]of [[A,'测试甲',100,'斗者 · 一星',1200],[B,'测试乙',200,'斗师 · 一星',600],[C,'测试丙',300,'斗者 · 三星',1800]])assert.equal((await rpc('study_submit',[id,name,exp,realm,wk,seconds,300])).status,'ok');
const codeB=(await rpc('study_board',[A,'all','exp',200])).rows.find(x=>x.nickname==='测试乙').public_id;
let r=await rpc('study_board',[A,'realm','exp',1]);assert.equal(r.rows.length,1);assert.equal(r.rows[0].nickname,'测试丙');assert.equal(r.my_rank,2); // rank computed before LIMIT
assert.equal((await rpc('study_friend_action',[A,codeB,'request',300])).status,'ok');
const reqs=await rpc('study_friends',[B]);assert.equal(reqs[0].incoming,true);assert.equal(reqs[0].status,'pending');
assert.equal((await rpc('study_friend_action',[A,codeB,'accept',300])).status,'not_allowed');
const codeA=(await rpc('study_friends',[B]))[0].public_id;
assert.equal((await rpc('study_friend_action',[B,codeA,'accept',300])).status,'ok');
r=await rpc('study_board',[A,'friends','exp',200]);assert.deepEqual(r.rows.map(x=>x.nickname),['测试乙','测试甲']);assert.equal(r.my_rank,2);
r=await rpc('study_board',[A,'friends','week',200]);assert.equal(r.my_rank,1);assert.equal(r.rows[0].week_seconds,1200);
assert.equal((await rpc('study_friend_action',[B,codeA,'goal',450])).status,'ok');assert.equal((await rpc('study_friends',[A]))[0].weekly_target_minutes,450);
assert.equal((await rpc('study_submit',[A,'测试乙',200,'斗师',wk,1,1])).status,'nickname_taken');
await rpc('study_friend_action',[B,codeA,'remove',300]);assert.equal((await rpc('study_friends',[A])).length,0);
assert.equal((await rpc('study_board',[A,'friends','exp',200])).rows.length,1);
// Public role cannot enumerate private account IDs from tables or call helper functions.
await db.exec('set role anon;');
await assert.rejects(()=>db.query('select * from public.study_friendships'));
await assert.rejects(()=>db.query('select account_id from public.vocab_leaderboard'));
assert.equal((await rpc('study_board',[A,'all','exp',1])).rows.length,1);
console.log('PASS SQL: repeat migration, scoped rank before limit, requests/acceptance, friends/week ranking, shared goal, rename conflict, removal, RLS');
await db.close();
