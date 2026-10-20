import {randomUUID} from 'node:crypto';
import {Pool,PoolClient} from 'pg';
import {LearnerService} from '../src/services/studies/learner';
import {StudyCommunity,COMMUNITY_TERMS_VERSION,ModerationEvent} from '../src/services/studies/community';
import {StudyRuntimeTarget} from '../src/services/studies/runtime-target';
import {PRODUCTION_STUDY_TARGET} from '../src/services/studies/production';
import {createCommunityFixture,localDatabaseUrl,localAdminUrl,testPool} from './helpers/study-community-fixture';

// Integration against the enrolled local database after migration 0027 (STUDY_INTEGRATION=1). Every user created here is
// a throwaway auth.users row; nothing alters roles or commits production_runtime on the shared database.
const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;
type Fx={subject:string;topic:string;item:string;revision:string};
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const ROLE_TARGET:StudyRuntimeTarget={verify:async()=>undefined,lockCatalog:async()=>undefined};

integration('community safety (0027): blocking, reports, deletion, suspension, terms, roles',()=>{
 let pool:Pool,raw:Pool,admin:Pool,learner:LearnerService,community:StudyCommunity,main:Fx,paged:Fx;
 const events:ModerationEvent[]=[];const made:string[]=[];const admins:string[]=[];const suspensions:string[]=[];const timeout=120000;

 async function fixture():Promise<Fx>{
  const {subject,topic}=await createCommunityFixture(pool);const probe=randomUUID();await raw.query('INSERT INTO auth.users(id) VALUES($1)',[probe]);
  const dl:any=await learner.download(probe,subject,topic);const t=dl.theories[0];return {subject,topic,item:t.item_id,revision:t.revision_id};
 }
 async function user(f:Fx,o:{terms?:boolean;read?:boolean;admin?:boolean}={}):Promise<string>{
  const id=randomUUID();await raw.query('INSERT INTO auth.users(id) VALUES($1)',[id]);
  if(o.read!==false)await learner.theoryRead(id,{event_id:randomUUID(),subject_id:f.subject,item_id:f.item,revision_id:f.revision,client_read_at:new Date().toISOString()});
  if(o.terms!==false)await community.acceptTerms(id,{version:COMMUNITY_TERMS_VERSION});
  if(o.admin){await raw.query("INSERT INTO public.admins(auth_id,role) VALUES($1,'superadmin')",[id]);admins.push(id);}
  return id;
 }
 async function say(f:Fx,u:string,body='Comentário de teste legítimo sobre SaaS',parent:string|null=null):Promise<string>{
  const r:any=await community.comment(u,f.subject,f.item,{event_id:randomUUID(),body,parent_id:parent});made.push(r.id);return r.id;
 }
 /** Raw insert (postgres) with a controlled timestamp; the comment guard only watches UPDATE/DELETE. */
 async function seed(f:Fx,u:string,at:string,o:{status?:string;parent?:string|null;body?:string}={}):Promise<string>{
  const id=randomUUID();await raw.query("INSERT INTO study.comments(id,user_id,subject_id,item_id,revision_id,parent_id,body,status,request_hash,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'seed',$9::timestamptz)",[id,u,f.subject,f.item,f.revision,o.parent??null,o.body??'seed',o.status??'visible',at]);made.push(id);return id;
 }
 async function pages(f:Fx,u:string,svc:StudyCommunity=community){
  const out:any[]=[];let before:string|undefined;do{const p:any=await svc.comments(u,f.subject,f.item,before,true);out.push(p);before=p.next_before??undefined;}while(before);return out;
 }
 async function ids(f:Fx,u:string,svc:StudyCommunity=community){return new Set((await pages(f,u,svc)).flatMap(p=>p.items.map((c:any)=>c.id as string)));}
 const status=async(id:string)=>(await raw.query('SELECT status FROM study.comments WHERE id=$1',[id])).rows[0]?.status as string|undefined;
 const report=(f:Fx,u:string,id:string,reason:string)=>community.react(u,f.subject,f.item,id,{reason},true);
 let mod:string;

 beforeAll(async()=>{
  const url=localDatabaseUrl();pool=testPool(url);raw=new Pool({connectionString:url,max:4});admin=new Pool({connectionString:localAdminUrl(),max:3});
  learner=new LearnerService(pool,true,true);community=new StudyCommunity(pool,true,true,undefined,{notify:e=>{events.push(e);}});
  main=await fixture();paged=await fixture();mod=await user(main,{admin:true});
 },timeout);
 afterAll(async()=>{
  // Leave the shared moderation queue clean: mark every comment made here as reviewed, lift suspensions, drop test admins.
  if(community&&mod){for(const id of suspensions)await community.lift(mod,id).catch(()=>undefined);for(const id of made)await community.moderate(mod,id,'visible').catch(()=>undefined);}
  if(raw&&admins.length)await raw.query('DELETE FROM public.admins WHERE auth_id=ANY($1::uuid[])',[admins]).catch(()=>undefined);
  await pool?.end();await raw?.end();await admin?.end();
 },timeout);

 describe('blocking',()=>{
  test('hides the author in comments and replies, answers without ids, replays only through the same comment',async()=>{
   const A=await user(main),B=await user(main),C=await user(main);
   const a1=await say(main,A,'a1'),a2=await say(main,A,'a2'),c1=await say(main,C,'c1');const reply=await say(main,A,'resposta de A',c1);
   const res=await community.block(B,main.subject,main.item,a1);expect(res).toEqual({blocked:true});expect(JSON.stringify(res)).not.toContain(A);
   const seen=await ids(main,B);expect([a1,a2,reply].some(id=>seen.has(id))).toBe(false);expect(seen.has(c1)).toBe(true);
   expect(await community.block(B,main.subject,main.item,a1)).toEqual({blocked:true,replayed:true});
   await expect(community.block(B,main.subject,main.item,a2)).rejects.toMatchObject({code:'NOT_FOUND'});
   const mine=await ids(main,A);expect(mine.has(a1)&&mine.has(c1)).toBe(true); // one-way: the blocked author is not affected
   const list:any=await community.blocks(B);expect(list).toHaveLength(1);expect(list[0]).toMatchObject({kind:'theory',has_excerpt:true});expect(list[0]).not.toHaveProperty('excerpt');expect(JSON.stringify(list)).not.toContain(A);
   expect(((await community.blocks(B,true)) as any)[0].excerpt).toBe('a1');
   expect(await community.unblock(B,list[0].id)).toEqual({unblocked:true});expect(await community.unblock(B,list[0].id)).toEqual({unblocked:true});
   expect((await ids(main,B)).has(a1)).toBe(true);
  },timeout);
  test('refused (NOT_FOUND) for held, hidden, deleted, reported-by-caller and unknown comments; own comment and missing gate have their own codes',async()=>{
   const A=await user(main),B=await user(main),R1=await user(main),R2=await user(main),stranger=await user(main,{read:false});
   const held=await say(main,A,'held');await report(main,R1,held,'abuse');expect(await status(held)).toBe('held');
   const hidden=await say(main,A,'hidden');await community.moderate(mod,hidden,'hidden');
   const gone=await say(main,A,'gone');await community.deleteOwn(A,gone);
   const reported=await say(main,A,'reported');await report(main,B,reported,'spam');
   const ok=await say(main,A,'ok');
   for(const id of [held,hidden,gone,reported,randomUUID()])await expect(community.block(B,main.subject,main.item,id)).rejects.toMatchObject({code:'NOT_FOUND'});
   await expect(community.block(A,main.subject,main.item,ok)).rejects.toMatchObject({code:'INVALID_OWN_COMMENT_TARGET'});
   await expect(community.block(stranger,main.subject,main.item,ok)).rejects.toMatchObject({code:'ANSWER_OR_READ_REQUIRED'});
   expect(await community.block(R2,main.subject,main.item,ok)).toEqual({blocked:true});
  },timeout);
  test('daily quota of 20: the 21st block is refused, unblocking always works and does not refund the quota',async()=>{
   const B=await user(main);const authors:string[]=[];for(let i=0;i<21;i++)authors.push(await say(main,await user(main),'autor '+i));
   for(const c of authors.slice(0,20))await community.block(B,main.subject,main.item,c);
   await expect(community.block(B,main.subject,main.item,authors[20])).rejects.toMatchObject({code:'BLOCK_QUOTA_REACHED'});
   const list:any=await community.blocks(B);expect(list).toHaveLength(20);await community.unblock(B,list[0].id);
   await expect(community.block(B,main.subject,main.item,authors[20])).rejects.toMatchObject({code:'BLOCK_QUOTA_REACHED'});
   expect((await raw.query("SELECT actions FROM study.comment_block_actions WHERE user_id=$1",[B])).rows[0].actions).toBe(20);
  },timeout);
  test('limit of 500 active blocks; erasing those 500 accounts through Auth cleans the blocks',async()=>{
   const B=await user(main);const target=await say(main,await user(main),'alvo');
   const blocked=(await raw.query('INSERT INTO auth.users(id) SELECT gen_random_uuid() FROM generate_series(1,500) RETURNING id')).rows.map(r=>r.id as string);
   try{
    await raw.query('INSERT INTO study.comment_blocks(blocker_id,blocked_id) SELECT $1,unnest($2::uuid[])',[B,blocked]);
    await expect(community.block(B,main.subject,main.item,target)).rejects.toMatchObject({code:'BLOCK_LIMIT_REACHED'});
   }finally{await raw.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])',[blocked]);}
   expect((await raw.query('SELECT count(*)::int n FROM study.comment_blocks WHERE blocker_id=$1',[B])).rows[0].n).toBe(0);
  },timeout);
  test('equal timestamps: the blocked author disappears from every page and no other row is lost or repeated',async()=>{
   const A=await user(main),B=await user(main),C=await user(main);const at='2003-01-01T00:00:00Z';
   const a0=await say(main,A,'a0');const fromA:string[]=[],fromC:string[]=[];
   for(let i=0;i<70;i++){fromA.push(await seed(main,A,at));fromC.push(await seed(main,C,at));}
   await community.block(B,main.subject,main.item,a0);
   const all=(await pages(main,B)).flatMap(p=>p.items.map((c:any)=>c.id as string));
   expect(new Set(all).size).toBe(all.length);expect(fromA.some(id=>all.includes(id))).toBe(false);expect(fromC.every(id=>all.includes(id))).toBe(true);
  },timeout);
  test('hidden_by_you is computed per page window (first, middle, last)',async()=>{
   const A=await user(paged),B=await user(paged),C=await user(paged);const base=Date.parse('2001-01-01T00:00:00Z');const t=(s:number)=>new Date(base+s*1000).toISOString();
   const a0=await seed(paged,A,t(100.5));await seed(paged,A,t(-100));
   for(let i=1;i<=120;i++)await seed(paged,C,t(i));
   await community.block(B,paged.subject,paged.item,a0);
   const ps=await pages(paged,B);expect(ps.map(p=>p.items.length)).toEqual([50,50,20]);expect(ps.map(p=>p.hidden_by_you)).toEqual([true,false,true]);
   const none=await pages(paged,C);expect(none.every(p=>p.hidden_by_you===false)).toBe(true);
  },timeout);
  test('a block is a pending signal in the moderation queue',async()=>{
   const A=await user(main),B=await user(main);const c=await say(main,A,'sinal de bloqueio');await community.block(B,main.subject,main.item,c);
   const q:any=await community.reports(mod,'pending');const item=q.items.find((i:any)=>i.id===c);expect(item).toBeTruthy();expect(item.blocks).toBe(1);expect(item.body).toBe('sinal de bloqueio');
   await expect(community.reports(B,'pending')).rejects.toMatchObject({code:'SUPERADMIN_REQUIRED'});
   await community.moderate(mod,c,'visible');expect(((await community.reports(mod,'pending')) as any).items.some((i:any)=>i.id===c)).toBe(false);
  },timeout);
  test('block counters: block() purges the caller\'s old days lazily, the job purges everyone\'s',async()=>{
   const B=await user(main),C=await user(main),A=await user(main);const c=await say(main,A,'purga');
   await raw.query("INSERT INTO study.comment_block_actions(user_id,day,actions) VALUES($1,(now() AT TIME ZONE 'America/Sao_Paulo')::date-5,3),($2,(now() AT TIME ZONE 'America/Sao_Paulo')::date-5,2)",[B,C]);
   await community.block(B,main.subject,main.item,c);
   const rows=async(u:string)=>(await raw.query("SELECT count(*)::int n FROM study.comment_block_actions WHERE user_id=$1 AND day<(now() AT TIME ZONE 'America/Sao_Paulo')::date-1",[u])).rows[0].n;
   expect(await rows(B)).toBe(0);expect(await rows(C)).toBe(1);
   const hk=await community.housekeeping();expect(hk.ran).toBe(true);expect(hk.purged).toBeGreaterThanOrEqual(1);expect(await rows(C)).toBe(0);
   expect(typeof hk.pending_over_12h).toBe('number');
  },timeout);
 });

 describe('reports',()=>{
  test('serious reasons hide the comment for the reporter only; upgrade but never downgrade a reason; three serious reports hold it',async()=>{
   const A=await user(main),R1=await user(main),R2=await user(main),R3=await user(main),R4=await user(main);
   const x=await say(main,A,'denunciado');const reason=async(u:string)=>(await raw.query('SELECT reason FROM study.comment_reports WHERE comment_id=$1 AND user_id=$2',[x,u])).rows[0]?.reason;
   await report(main,R1,x,'spam');expect((await ids(main,R1)).has(x)).toBe(false);expect((await ids(main,R2)).has(x)).toBe(true);expect(await status(x)).toBe('visible');
   await expect(report(main,R1,x,'spam')).resolves.toEqual({accepted:true}); // idempotent retry of the caller's own serious report
   await report(main,R2,x,'factual');expect((await ids(main,R2)).has(x)).toBe(true);await report(main,R2,x,'spoiler');expect(await reason(R2)).toBe('factual');
   await expect(report(main,A,x,'abuse')).rejects.toMatchObject({code:'INVALID_OWN_COMMENT_TARGET'});
   await report(main,R2,x,'other');expect(await reason(R2)).toBe('other');expect(await status(x)).toBe('visible');
   const before=events.length;await report(main,R3,x,'spam');expect(await status(x)).toBe('held');
   expect((await raw.query("SELECT actor_id,source FROM study.comment_moderations WHERE comment_id=$1 AND source='auto_reports'",[x])).rows).toEqual([{actor_id:null,source:'auto_reports'}]);
   expect(events.slice(before)).toEqual([expect.objectContaining({comment_id:x,reason:'spam'})]);expect(JSON.stringify(events.slice(before))).not.toContain(A);
   expect((await ids(main,R4)).has(x)).toBe(false);const own=(await pages(main,A))[0].items.find((c:any)=>c.id===x);expect(own).toMatchObject({status:'held',own:true});
   expect((await ids(main,R4)).has(x)).toBe(false);
  },timeout);
  test('retries are idempotent: same or weaker reason is accepted even when the caller\'s own report hides the comment; a stronger reason upgrades',async()=>{
   const A=await user(main),R1=await user(main);const x=await say(main,A,'retentativa');const reason=async()=>(await raw.query('SELECT reason FROM study.comment_reports WHERE comment_id=$1 AND user_id=$2',[x,R1])).rows[0]?.reason;
   await report(main,R1,x,'factual');expect(await reason()).toBe('factual');
   await expect(report(main,R1,x,'factual')).resolves.toEqual({accepted:true});await expect(report(main,R1,x,'spoiler')).resolves.toEqual({accepted:true});expect(await reason()).toBe('factual');
   await expect(report(main,R1,x,'spam')).resolves.toEqual({accepted:true});expect(await reason()).toBe('spam'); // upgrade from a non-serious reason on a still-visible comment
   expect((await ids(main,R1)).has(x)).toBe(false);expect(await status(x)).toBe('visible');
   await expect(report(main,R1,x,'spam')).resolves.toEqual({accepted:true});await expect(report(main,R1,x,'factual')).resolves.toEqual({accepted:true});expect(await reason()).toBe('spam'); // same / weaker while hidden by the own report
   await expect(report(main,A,x,'spam')).rejects.toMatchObject({code:'INVALID_OWN_COMMENT_TARGET'});
   const y=await say(main,A,'retentativa-abuso');await report(main,R1,y,'abuse');expect(await status(y)).toBe('held');
   await expect(report(main,R1,y,'spam')).resolves.toEqual({accepted:true}); // weaker retry on a now-held comment still answers 200
   const R2=await user(main);await expect(report(main,R2,y,'spam')).rejects.toMatchObject({code:'NOT_FOUND'}); // no prior report: held stays unreportable
  },timeout);
  test('one abuse report holds at once and alerts once; a non-author status is never exposed',async()=>{
   const A=await user(main),R1=await user(main),R2=await user(main);const y=await say(main,A,'abuso');const before=events.length;
   await report(main,R1,y,'abuse');expect(await status(y)).toBe('held');expect(events.slice(before)).toHaveLength(1);
   await expect(report(main,R2,y,'abuse')).rejects.toMatchObject({code:'NOT_FOUND'}); // held comments are no longer reportable
   const visible=await say(main,A,'visivel');const view=(await pages(main,R2))[0].items.find((c:any)=>c.id===visible);expect(view).toBeTruthy();expect(view).not.toHaveProperty('status');expect(view.own).toBe(false);
  },timeout);
  test('two spam reports do not hold; a legacy self-report and a suspended reporter do not count',async()=>{
   const A=await user(main),R1=await user(main),R2=await user(main),R3=await user(main),S=await user(main);
   const z=await say(main,A,'autodenuncia');await raw.query("INSERT INTO study.comment_reports(comment_id,user_id,reason) VALUES($1,$2,'abuse')",[z,A]);
   await report(main,R1,z,'spam');await report(main,R2,z,'spam');expect(await status(z)).toBe('visible');
   const w=await say(main,A,'suspenso denuncia');const sc=await say(main,S,'comentario do suspenso');const s:any=await community.suspend(mod,sc,{reason:'teste de denunciante suspenso'});suspensions.push(s.id);
   const before=events.length;await report(main,S,w,'abuse');expect(await status(w)).toBe('visible');expect(events.length).toBe(before);
   expect((await ids(main,S)).has(w)).toBe(false); // still hidden for the suspended reporter
   expect((await raw.query('SELECT count(*)::int n FROM study.comment_reports WHERE comment_id=$1 AND user_id=$2',[w,S])).rows[0].n).toBe(1);
   const q:any=await community.reports(mod,'pending');expect(q.items.find((i:any)=>i.id===w)?.reporters_suspended).toBe(1);
   await report(main,R3,z,'spam');expect(await status(z)).toBe('held');
  },timeout);
  test('after "keep visible" old reports stop counting; a new abuse report holds again',async()=>{
   const A=await user(main),R1=await user(main),R2=await user(main),R3=await user(main),R4=await user(main),R5=await user(main);
   const k=await say(main,A,'revisado');await report(main,R1,k,'abuse');expect(await status(k)).toBe('held');
   await community.moderate(mod,k,'visible');expect(await status(k)).toBe('visible');
   await report(main,R2,k,'spam');await report(main,R3,k,'spam');expect(await status(k)).toBe('visible');
   const q:any=await community.reports(mod,'pending');expect(q.items.find((i:any)=>i.id===k)?.reasons).toMatchObject({spam:2,abuse:0});
   await report(main,R4,k,'abuse');expect(await status(k)).toBe('held');await expect(report(main,R5,k,'spam')).rejects.toMatchObject({code:'NOT_FOUND'});
  },timeout);
  test('race: two connections making serious=2 become 3 produce exactly one held transition and one auto_reports row',async()=>{
   for(let round=0;round<3;round++){
    const A=await user(main),R1=await user(main),R2=await user(main),R3=await user(main),R4=await user(main);const r=await say(main,A,'corrida '+round);
    await report(main,R1,r,'spam');await report(main,R2,r,'spam');
    const out=await Promise.allSettled([report(main,R3,r,'spam'),report(main,R4,r,'spam')]);
    // The loser either completes against the (already) held comment or is told it is gone; never a server fault.
    for(const o of out)if(o.status==='rejected')expect((o.reason as any).code).toBe('NOT_FOUND');
    expect(await status(r)).toBe('held');
    expect((await raw.query("SELECT count(*)::int n FROM study.comment_moderations WHERE comment_id=$1 AND source='auto_reports'",[r])).rows[0].n).toBe(1);
   }
  },timeout);
  test('queue: held first, counts per reason, oldest pending first; held auto-hold stays pending until a human decides',async()=>{
   const A=await user(main),R1=await user(main),R2=await user(main);
   const older=await say(main,A,'mais antigo');await report(main,R1,older,'other');await sleep(15);
   const newer=await say(main,A,'mais novo');await report(main,R1,newer,'spam');await report(main,R2,newer,'other');
   const h=await say(main,A,'em analise');await report(main,R2,h,'abuse');
   const q:any=await community.reports(mod,'pending');const order=q.items.map((i:any)=>i.id as string);
   expect(order.indexOf(h)).toBeGreaterThanOrEqual(0);expect(order.indexOf(h)).toBeLessThan(order.indexOf(older));expect(order.indexOf(older)).toBeLessThan(order.indexOf(newer));
   const heldFirst=q.items.map((i:any)=>i.status==='held');expect(heldFirst.join(',')).not.toMatch(/false,.*true/);
   const item=q.items.find((i:any)=>i.id===newer);expect(item.reasons).toEqual({spoiler:0,factual:0,abuse:0,spam:1,other:1});expect(item.age_hours).toBeGreaterThanOrEqual(0);expect(typeof item.oldest_pending_at).toBe('string');
   expect(q.held).toBeGreaterThanOrEqual(1);expect(q.pending).toBeGreaterThanOrEqual(3);
   await community.moderate(mod,h,'hidden');expect(((await community.reports(mod,'pending')) as any).items.some((i:any)=>i.id===h)).toBe(false);
   await expect(community.reports(mod,'bogus' as any)).rejects.toMatchObject({code:'INVALID_REQUEST'});
  },timeout);
 });

 describe('author deletion',()=>{
  test('owner deletes (text and hash replaced), others get NOT_FOUND, retries replay, the creation event replays without comparison',async()=>{
   const A=await user(main),B=await user(main);const event=randomUUID();const first:any=await community.comment(A,main.subject,main.item,{event_id:event,body:'texto original'});made.push(first.id);
   await expect(community.deleteOwn(B,event)).rejects.toMatchObject({code:'NOT_FOUND'});await expect(community.deleteOwn(A,randomUUID())).rejects.toMatchObject({code:'NOT_FOUND'});
   expect(await community.deleteOwn(A,event)).toMatchObject({accepted:true,replayed:false});expect(await community.deleteOwn(A,event)).toMatchObject({accepted:true,replayed:true});
   const row=(await raw.query('SELECT status,body,request_hash,deleted_at FROM study.comments WHERE id=$1',[event])).rows[0];expect(row).toMatchObject({status:'deleted_by_author',body:'[removido pelo autor]',request_hash:'deleted'});expect(row.deleted_at).toBeTruthy();
   expect((await raw.query("SELECT source,actor_id,status FROM study.comment_moderations WHERE comment_id=$1",[event])).rows).toEqual([{source:'author',actor_id:A,status:'deleted_by_author'}]);
   expect(await community.comment(A,main.subject,main.item,{event_id:event,body:'outro texto qualquer'})).toMatchObject({id:event,replayed:true});
   await expect(community.comment(B,main.subject,main.item,{event_id:event,body:'texto original'})).rejects.toMatchObject({code:'EVENT_CONFLICT'});
   expect((await ids(main,A)).has(event)).toBe(false);
   await expect(community.comment(B,main.subject,main.item,{event_id:randomUUID(),body:'resposta',parent_id:event})).rejects.toMatchObject({code:'INVALID_REPLY_PARENT'});
   await expect(community.moderate(mod,event,'visible')).rejects.toMatchObject({code:'COMMENT_ALREADY_DELETED'});
  },timeout);
  test('the table guard refuses DELETE, identity changes and leaving deleted_by_author',async()=>{
   const A=await user(main),B=await user(main);const p=await say(main,A,'pai'),c=await say(main,A,'filho',p),d=await say(main,A,'apagado');await community.deleteOwn(A,d);
   await expect(raw.query('DELETE FROM study.comments WHERE id=$1',[p])).rejects.toThrow(/IMMUTABLE/);
   await expect(raw.query('UPDATE study.comments SET user_id=$2 WHERE id=$1',[p,B])).rejects.toThrow(/IMMUTABLE/);
   await expect(raw.query('UPDATE study.comments SET parent_id=NULL WHERE id=$1',[c])).rejects.toThrow(/IMMUTABLE/);
   await expect(raw.query("UPDATE study.comments SET status='visible' WHERE id=$1",[d])).rejects.toThrow(/IMMUTABLE/);
   await expect(raw.query("UPDATE study.comments SET body='x' WHERE id=$1",[p])).rejects.toThrow(/IMMUTABLE/);
  },timeout);
  test('race moderate x deleteOwn ends in 409-class outcomes only, never a server fault',async()=>{
   for(let i=0;i<5;i++){
    const A=await user(main);const c=await say(main,A,'corrida '+i);
    const out=await Promise.allSettled([community.deleteOwn(A,c),community.moderate(mod,c,'hidden')]);
    expect(out[0].status).toBe('fulfilled');if(out[1].status==='rejected')expect((out[1].reason as any).code).toBe('COMMENT_ALREADY_DELETED');
    expect(await status(c)).toBe('deleted_by_author');
   }
  },timeout);
 });

 describe('suspension',()=>{
  test('refuses new comments, hides visible and held comments, rejects a second suspension, lift restores the right to comment',async()=>{
   const A=await user(main),R=await user(main);const v=await say(main,A,'visivel'),h=await say(main,A,'retido');await report(main,R,h,'abuse');expect(await status(h)).toBe('held');
   const s:any=await community.suspend(mod,v,{reason:'violou as regras'});suspensions.push(s.id);expect(s).toMatchObject({accepted:true,hidden:2});
   expect(await status(v)).toBe('hidden');expect(await status(h)).toBe('hidden');
   expect((await raw.query("SELECT count(*)::int n FROM study.comment_moderations WHERE source='suspension' AND comment_id=ANY($1::uuid[])",[[v,h]])).rows[0].n).toBe(2);
   await expect(community.comment(A,main.subject,main.item,{event_id:randomUUID(),body:'tentando'})).rejects.toMatchObject({code:'COMMENT_SUSPENDED'});
   await expect(community.suspend(mod,v,{reason:'de novo'})).rejects.toMatchObject({code:'SUSPENSION_ALREADY_ACTIVE'});
   await expect(community.suspend(A,v,{reason:'x'})).rejects.toMatchObject({code:'SUPERADMIN_REQUIRED'});
   await expect(community.suspend(mod,v,{reason:''})).rejects.toMatchObject({code:'INVALID_REQUEST'});
   const list:any=await community.suspensions(mod);const mine=list.items.find((i:any)=>i.id===s.id);expect(mine).toMatchObject({source_comment_id:v,reason:'violou as regras'});expect(JSON.stringify(mine)).not.toContain(A);
   await expect(community.suspensions(A)).rejects.toMatchObject({code:'SUPERADMIN_REQUIRED'});
   expect(await community.lift(mod,s.id)).toEqual({accepted:true});await expect(community.lift(mod,s.id)).rejects.toMatchObject({code:'NOT_FOUND'});
   expect(await status(v)).toBe('hidden'); // comments never come back by themselves
   await expect(say(main,A,'depois do fim')).resolves.toBeTruthy();
  },timeout);
  test('race: comments sent while the author is suspended end hidden or refused, never visible',async()=>{
   for(let round=0;round<3;round++){
    const A=await user(main);const first=await say(main,A,'antes');
    const out=await Promise.allSettled([community.suspend(mod,first,{reason:'corrida'}),...[1,2,3].map(i=>community.comment(A,main.subject,main.item,{event_id:randomUUID(),body:'concorrente '+i}))]);
    const s=out[0];expect(s.status).toBe('fulfilled');if(s.status==='fulfilled')suspensions.push((s.value as any).id);
    for(const o of out.slice(1)){if(o.status==='fulfilled')made.push((o.value as any).id);else expect((o.reason as any).code).toBe('COMMENT_SUSPENDED');}
    expect((await raw.query("SELECT count(*)::int n FROM study.comments WHERE user_id=$1 AND status IN ('visible','held')",[A])).rows[0].n).toBe(0);
   }
  },timeout);
 });

 describe('rules acceptance',()=>{
  test('without acceptance the list is empty and requires terms; posting is refused; acceptance is per version and idempotent',async()=>{
   const U=await user(main,{terms:false});
   expect(await community.comments(U,main.subject,main.item)).toEqual({items:[],next_before:null,hidden_by_you:false,terms_required:true,terms_version:COMMUNITY_TERMS_VERSION});
   await expect(community.comment(U,main.subject,main.item,{event_id:randomUUID(),body:'sem aceite'})).rejects.toMatchObject({code:'COMMENT_TERMS_REQUIRED'});
   await expect(community.acceptTerms(U,{version:'1999-01-01'})).rejects.toMatchObject({code:'INVALID_REQUEST'});
   await raw.query("INSERT INTO study.community_terms_acceptances(user_id,version) VALUES($1,'2020-01-01')",[U]); // an older version does not count
   expect(await community.terms(U)).toEqual({version:COMMUNITY_TERMS_VERSION,accepted:false});
   await community.acceptTerms(U,{version:COMMUNITY_TERMS_VERSION});await community.acceptTerms(U,{version:COMMUNITY_TERMS_VERSION});
   expect((await raw.query('SELECT count(*)::int n FROM study.community_terms_acceptances WHERE user_id=$1 AND version=$2',[U,COMMUNITY_TERMS_VERSION])).rows[0].n).toBe(1);
   expect(await community.terms(U)).toEqual({version:COMMUNITY_TERMS_VERSION,accepted:true});expect((await community.comments(U,main.subject,main.item) as any).terms_required).toBe(false);
  },timeout);
  test('the filter refuses before anything is stored and the accepted comment records the filter version',async()=>{
   const U=await user(main);const before=(await raw.query('SELECT count(*)::int n FROM study.comments WHERE user_id=$1',[U])).rows[0].n;
   await expect(community.comment(U,main.subject,main.item,{event_id:randomUUID(),body:'fale comigo em fulano@gmail.com'})).rejects.toMatchObject({code:'INVALID_COMMENT_CONTACT'});
   await expect(community.comment(U,main.subject,main.item,{event_id:randomUUID(),body:'seu idiota'})).rejects.toMatchObject({code:'INVALID_COMMENT_TERMS'});
   expect((await raw.query('SELECT count(*)::int n FROM study.comments WHERE user_id=$1',[U])).rows[0].n).toBe(before);
   const id=await say(main,U);expect((await raw.query('SELECT filter_version FROM study.comments WHERE id=$1',[id])).rows[0].filter_version).toMatch(/^2026-/);
  },timeout);
 });

 describe('concurrent account erasure (DELETE FROM auth.users in another connection)',()=>{
  async function withErasure(A:string,during:()=>Promise<unknown>,holdMs:number,end:'COMMIT'|'ROLLBACK'){
   const e:PoolClient=await raw.connect();let outcome:PromiseSettledResult<unknown>;
   try{
    await e.query('BEGIN');await e.query('DELETE FROM auth.users WHERE id=$1',[A]);
    const p=during();const settled=p.then(v=>({status:'fulfilled',value:v}) as PromiseSettledResult<unknown>,r=>({status:'rejected',reason:r}) as PromiseSettledResult<unknown>);
    await sleep(holdMs);await e.query(end);outcome=await settled;
   }catch(err){await e.query('ROLLBACK').catch(()=>undefined);throw err;}finally{e.release();}
   return outcome;
  }
  test('like, reply and block aimed at the erased author\'s comment answer NOT_FOUND, never the generic 503',async()=>{
   const B=await user(main);
   for(const act of ['like','reply','block'] as const){
    const A=await user(main);const x=await say(main,A,'alvo '+act);
    const out:any=await withErasure(A,()=>act==='like'?community.react(B,main.subject,main.item,x,{liked:true}):act==='reply'?community.comment(B,main.subject,main.item,{event_id:randomUUID(),body:'resposta',parent_id:x}):community.block(B,main.subject,main.item,x),1500,'COMMIT');
    expect([act,out.status,out.reason?.code]).toEqual([act,'rejected','NOT_FOUND']);
    expect((await raw.query('SELECT count(*)::int n FROM study.comments WHERE id=$1',[x])).rows[0].n).toBe(0);
   }
  },timeout);
  test('when the erasure holds the lock past lock_timeout (5 s) the caller gets COMMENT_BUSY',async()=>{
   const B=await user(main),A=await user(main);const x=await say(main,A,'alvo ocupado');
   const out:any=await withErasure(A,()=>community.react(B,main.subject,main.item,x,{liked:true}),6500,'ROLLBACK');
   expect(out.status).toBe('rejected');expect(out.reason.code).toBe('COMMENT_BUSY');expect(await status(x)).toBe('visible');
  },timeout);
  test('erasing an author with comments, replies, blocks, counters, acceptance and a suspension works and keeps other people\'s data',async()=>{
   const A=await user(main),B=await user(main),C=await user(main);
   const ax=await say(main,A,'de A'),bx=await say(main,B,'de B'),reply=await say(main,B,'resposta de B a A',ax);const gone=await say(main,A,'apagado');await community.deleteOwn(A,gone);
   await report(main,C,ax,'factual');await community.react(B,main.subject,main.item,ax,{liked:true});
   await community.block(A,main.subject,main.item,bx);await community.block(B,main.subject,main.item,ax);const cx=await say(main,C,'de C');await community.block(C,main.subject,main.item,ax);
   const s:any=await community.suspend(mod,ax,{reason:'antes de excluir'});suspensions.push(s.id);
   await raw.query('DELETE FROM auth.users WHERE id=$1',[A]);
   const n=async(sql:string,p:unknown[])=>(await raw.query(sql,p)).rows[0].n as number;
   expect(await n('SELECT count(*)::int n FROM study.comments WHERE user_id=$1',[A])).toBe(0);
   expect(await n('SELECT count(*)::int n FROM study.comment_blocks WHERE blocker_id=$1 OR blocked_id=$1',[A])).toBe(0);
   expect(await n('SELECT count(*)::int n FROM study.comment_block_actions WHERE user_id=$1',[A])).toBe(0);
   expect(await n('SELECT count(*)::int n FROM study.community_terms_acceptances WHERE user_id=$1',[A])).toBe(0);
   expect(await n('SELECT count(*)::int n FROM study.comment_suspensions WHERE user_id=$1',[A])).toBe(0);
   expect(await n('SELECT count(*)::int n FROM study.comments WHERE id=ANY($1::uuid[])',[[bx,cx,reply]])).toBe(3);
   expect((await raw.query('SELECT parent_id FROM study.comments WHERE id=$1',[reply])).rows[0].parent_id).toBeNull();
   expect(await n('SELECT count(*)::int n FROM study.comment_likes WHERE comment_id=$1',[ax])).toBe(0);
  },timeout);
  test('a moderator with decisions cannot be erased through Auth (the maintainer decides)',async()=>{
   const M=await user(main,{admin:true});const A=await user(main);const c=await say(main,A,'decisao');await community.moderate(M,c,'hidden');
   await expect(raw.query('DELETE FROM auth.users WHERE id=$1',[M])).rejects.toThrow(/MODERATOR_ERASURE_REQUIRES_MAINTAINER/);
   await raw.query('DELETE FROM public.admins WHERE auth_id=$1',[M]);
  },timeout);
 });

 describe('privileges',()=>{
  test('every new private ledger rejects direct browser roles, and no browser role executes a new function',async()=>{
   for(const role of ['anon','authenticated'])for(const table of ['comments','comment_likes','comment_reports','comment_moderations','comment_blocks','comment_block_actions','comment_suspensions','community_terms_acceptances'])
    expect((await raw.query("SELECT has_table_privilege($1,$2,'SELECT') allowed",[role,'study.'+table])).rows[0].allowed).toBe(false);
   const fns=(await raw.query("SELECT p.oid::regprocedure::text fn,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='study' AND (p.proname LIKE 'comment\\_%' OR p.proname='_comment_moderator')")).rows;
   expect(fns.map(f=>f.proname).sort()).toEqual(expect.arrayContaining(['_comment_moderator','comment_active_suspensions','comment_delete_own','comment_lift_suspension','comment_moderate','comment_moderation_housekeeping','comment_moderation_queue','comment_report','comment_suspend_author']));
   for(const role of ['service_role','anon','authenticated','public'])for(const f of fns)expect([role,f.fn,(await raw.query("SELECT has_function_privilege($1,$2::regprocedure,'EXECUTE') ok",[role,f.fn])).rows[0].ok]).toEqual([role,f.fn,false]);
   for(const f of fns)expect([f.fn,(await raw.query("SELECT has_function_privilege('study_learner',$1::regprocedure,'EXECUTE') ok",[f.fn])).rows[0].ok]).toEqual([f.fn,f.proname!=='_comment_moderator']);
  },timeout);

  /** Pool-like wrapper whose connections run as the real production role. supabase_admin may SET ROLE; nothing is altered permanently. */
  function asLearner():Pool{
   return {connect:async()=>{const c=await admin.connect();await c.query('SET ROLE study_learner');const release=c.release.bind(c);(c as any).release=()=>{void c.query('RESET ROLE').then(()=>release(),()=>release(true));};return c;}} as unknown as Pool;
  }
  test('SET ROLE study_learner: the whole community flow works under RLS with the real role',async()=>{
   const role=new StudyCommunity(asLearner(),true,true,ROLE_TARGET);
   const A=await user(main,{terms:false}),B=await user(main,{terms:false}),R1=await user(main),R2=await user(main),R3=await user(main),M=await user(main,{admin:true});
   expect(((await role.comments(A,main.subject,main.item)) as any).terms_required).toBe(true);
   await role.acceptTerms(A,{version:COMMUNITY_TERMS_VERSION});await role.acceptTerms(B,{version:COMMUNITY_TERMS_VERSION});
   const a=(await role.comment(A,main.subject,main.item,{event_id:randomUUID(),body:'pelo papel de produção'}) as any).id;made.push(a);
   expect((await ids(main,B,role)).has(a)).toBe(true);
   await role.react(B,main.subject,main.item,a,{liked:true});expect(((await role.comments(B,main.subject,main.item,undefined,true)) as any).items.find((c:any)=>c.id===a)).toMatchObject({likes:1,liked:true,body:'pelo papel de produção'});
   await role.react(B,main.subject,main.item,a,{liked:false});
   await role.block(B,main.subject,main.item,a);expect((await ids(main,B,role)).has(a)).toBe(false);const list:any=await role.blocks(B,true);expect(list).toHaveLength(1);expect(list[0].excerpt).toBe('pelo papel de produção');await role.unblock(B,list[0].id);expect((await ids(main,B,role)).has(a)).toBe(true);
   const events2:ModerationEvent[]=[];const alerting=new StudyCommunity(asLearner(),true,true,ROLE_TARGET,{notify:e=>events2.push(e)});
   await alerting.react(R1,main.subject,main.item,a,{reason:'spam'},true);await alerting.react(R2,main.subject,main.item,a,{reason:'other'},true);expect(await status(a)).toBe('visible');
   await alerting.react(R3,main.subject,main.item,a,{reason:'spam'},true);expect(await status(a)).toBe('held');expect(events2).toHaveLength(1);
   // the held comment is invisible to others and visible, flagged, to its author, as seen through RLS
   expect((await ids(main,B,role)).has(a)).toBe(false);expect((await pages(main,A,role))[0].items.find((c:any)=>c.id===a)).toMatchObject({status:'held',own:true});
   await expect(role.reports(B,'pending')).rejects.toMatchObject({code:'SUPERADMIN_REQUIRED'});
   const queue:any=await role.reports(M,'pending');expect(queue.items.some((i:any)=>i.id===a)).toBe(true);await role.moderate(M,a,'visible');expect(await status(a)).toBe('visible');
   const s:any=await role.suspend(M,a,{reason:'papel de produção'});suspensions.push(s.id);await expect(role.comment(A,main.subject,main.item,{event_id:randomUUID(),body:'suspensa'})).rejects.toMatchObject({code:'COMMENT_SUSPENDED'});
   expect(((await role.suspensions(M)) as any).items.some((i:any)=>i.id===s.id)).toBe(true);expect(await role.lift(M,s.id)).toEqual({accepted:true});
   const b=(await role.comment(B,main.subject,main.item,{event_id:randomUUID(),body:'para apagar'}) as any).id;made.push(b);expect(await role.deleteOwn(B,b)).toMatchObject({accepted:true});expect(await status(b)).toBe('deleted_by_author');
   expect(await role.housekeeping()).toMatchObject({ran:expect.any(Boolean),purged:expect.any(Number)});
  },timeout);
  test('SET ROLE study_learner: no UPDATE/DELETE on comments, foreign hidden rows are invisible, inserts are pinned to the caller and to visible',async()=>{
   const A=await user(main),B=await user(main);const x=await say(main,A,'visivel'),y=await say(main,A,'oculto');await community.moderate(mod,y,'hidden');
   const c=await admin.connect();
   try{
    await c.query('SET ROLE study_learner');
    const as=async(u:string,sql:string,p:unknown[]=[])=>{await c.query('BEGIN');try{await c.query("SELECT set_config('app.study_user',$1,true)",[u]);return await c.query(sql,p);}finally{await c.query('ROLLBACK');}};
    await expect(as(A,"UPDATE study.comments SET status='visible' WHERE id=$1",[y])).rejects.toMatchObject({code:'42501'});
    await expect(as(A,'DELETE FROM study.comments WHERE id=$1',[x])).rejects.toMatchObject({code:'42501'});
    expect((await as(B,'SELECT count(*)::int n FROM study.comments WHERE id=$1',[y])).rows[0].n).toBe(0);
    expect((await as(A,'SELECT count(*)::int n FROM study.comments WHERE id=$1',[y])).rows[0].n).toBe(1);
    expect((await as(B,'SELECT count(*)::int n FROM study.comments WHERE id=$1',[x])).rows[0].n).toBe(1);
    const ins=(user_id:string,st:string)=>as(A,"INSERT INTO study.comments(id,user_id,subject_id,item_id,revision_id,body,status,request_hash) VALUES(gen_random_uuid(),$1,$2,$3,$4,'x',$5,'h')",[user_id,main.subject,main.item,main.revision,st]);
    await expect(ins(B,'visible')).rejects.toMatchObject({code:'42501'});await expect(ins(A,'hidden')).rejects.toMatchObject({code:'42501'});
    await expect(as(A,'SELECT study._comment_moderator()')).rejects.toMatchObject({code:'42501'});
    await expect(as(A,"INSERT INTO study.comment_moderations(comment_id,actor_id,status,source) VALUES($1,$2,'hidden','moderator')",[x,A])).rejects.toMatchObject({code:'42501'});
    await expect(as(A,"INSERT INTO study.comment_suspensions(user_id,actor_id,reason) VALUES($1,$1,'x')",[B])).rejects.toMatchObject({code:'42501'});
   }finally{await c.query('RESET ROLE').catch(()=>undefined);c.release();}
  },timeout);
  test('PRODUCTION_STUDY_TARGET.verify() passes on the migrated schema (independent of search_path and of a missing 0027 function) and still refuses an extra EXECUTE',async()=>{
   const c=await admin.connect();const user0=randomUUID();
   try{
    await c.query('BEGIN'); // everything below is rolled back: production_runtime is never committed on the shared database
    await c.query("INSERT INTO study.production_runtime(singleton,project_ref,enabled) VALUES(true,'lijmhbstgdinsukovyfl',true) ON CONFLICT(singleton) DO UPDATE SET enabled=true");
    await c.query('SET LOCAL ROLE study_learner');await expect(PRODUCTION_STUDY_TARGET.verify(c,user0)).resolves.toBeUndefined();
    await c.query('SET LOCAL search_path=study,public');await expect(PRODUCTION_STUDY_TARGET.verify(c,user0)).resolves.toBeUndefined();
    await c.query('RESET ROLE');await c.query('DROP FUNCTION study.comment_moderation_housekeeping()'); // the database as it was at 0026
    await c.query('SET LOCAL ROLE study_learner');await expect(PRODUCTION_STUDY_TARGET.verify(c,user0)).resolves.toBeUndefined();
    await c.query('RESET ROLE');await c.query('CREATE FUNCTION study.zz_extra_probe() RETURNS int LANGUAGE sql AS $$SELECT 1$$');await c.query('GRANT EXECUTE ON FUNCTION study.zz_extra_probe() TO study_learner');
    await c.query('SET LOCAL ROLE study_learner');await expect(PRODUCTION_STUDY_TARGET.verify(c,user0)).rejects.toThrow('UNENROLLED_PRODUCTION_DATABASE');
   }finally{await c.query('ROLLBACK').catch(()=>undefined);c.release();}
   expect((await raw.query('SELECT count(*)::int n FROM study.production_runtime WHERE enabled')).rows[0].n).toBe(0);
  },timeout);
 });
});
