import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {LearnerService, publicQuestion} from '../src/services/studies/learner';

const payload = () => ({format:'ABCDE',stem:'Calcule o resultado.',difficulty:2,
 options:['A','B','C','D','E'].map(id=>({id,text:`Opção ${id}`,editorial_secret:'not public'})),
 correct_option_id:'A',explanation:'Primeiro passo.\n\n---\n\nSegundo passo.\n\n:::concept Regra\nJustificativa.\n:::',
 distractor_explanations:{B:'B: erro de sinal.',C:'C: falta uma constante.',D:'D: domínio inadequado.',E:'E: operação incorreta.'},
 generation_metadata:{private:true},difficulty_rationale:'editorial only'});
const feedback=(ack:any,p:any)=>(Object.create(LearnerService.prototype) as any).publicAck(ack,p.explanation,p);

describe('accepted-answer option explanations',()=>{
 test('hydrates every incorrect option verbatim and preserves structured explanation notation',()=>{
  const p=payload(),ack=Object.freeze({correct:false,correct_answer:'A'});
  expect(feedback(ack,p)).toEqual({...ack,explanation:p.explanation,distractor_explanations:p.distractor_explanations});
  expect(ack).not.toHaveProperty('explanation');
 });
 test('filters unknown keys, correct-option entries, inherited properties and non-text metadata',()=>{
  const p:any=payload();p.distractor_explanations=Object.assign(Object.create({C:'inherited secret'}),
   {A:'correct answer duplicate',B:'B original',D:{secret:true},E:'  ',Z:'unknown private feedback',__proto__:'bad'});
  p.options.push({id:'Z',text:'hostile extra option'},{id:'__proto__',text:'hostile prototype'});
  expect(feedback({},p).distractor_explanations).toEqual({B:'B original'});
 });
 test.each(['CE','legacy'])('%s payload falls back to the original worked explanation without invented option reasoning',format=>{
  const p:any={explanation:'Original shared explanation.',...(format==='CE'?{format,correct_boolean:true}:{}),
   distractor_explanations:{A:'must not leak'},options:[{id:'A',text:'not applicable'}]};
  expect(feedback({},p)).toEqual({explanation:p.explanation,distractor_explanations:{}});
 });
 test('ABCD excludes E and a missing distractor map remains a valid legacy response',()=>{
  const p:any=payload();p.format='ABCD';
  expect(Object.keys(feedback({},p).distractor_explanations)).toEqual(['B','C','D']);
  delete p.distractor_explanations;expect(feedback({},p).distractor_explanations).toEqual({});
 });
 test('stored historical explanation is preserved without mutating its acknowledgement',()=>{
  const p=payload(),ack=Object.freeze({explanation:'Historical accepted explanation.',correct_answer:'A'});
  expect(feedback(ack,p).explanation).toBe(ack.explanation);expect(ack).not.toHaveProperty('distractor_explanations');
 });
 // O conteúdo de estudos (supabase/study-content) fica fora do repositório público; sem ele a suíte é pulada.
 (fs.existsSync(path.resolve(__dirname,'../../supabase/study-content/calculo1-curso-20261019'))?test:test.skip)('all 1,020 published Cálculo questions expose four exact distractor explanations only after answering',()=>{
  const root=path.resolve(__dirname,'../../supabase/study-content');
  const dirs=['calculo1-unidade1-20261017','calculo1-curso-20261019'];let count=0;
  for(const dir of dirs){
   const folder=path.join(root,dir);
   const files=dir==='calculo1-curso-20261019'
    ?JSON.parse(fs.readFileSync(path.join(folder,'question-banks.index.json'),'utf8')).manifests.map((row:{file:string})=>row.file)
    :['manifest.draft.json','manifest.part-02.draft.json'];
   for(const file of files){
   const manifest=JSON.parse(fs.readFileSync(path.join(root,dir,file),'utf8'));
   for(const q of manifest.contents.filter((c:any)=>c.kind==='question')){
    count++;const result=feedback({correct_answer:q.payload.correct_option_id},q.payload);
    expect(result.explanation).toBe(q.payload.explanation);expect(result.distractor_explanations).toEqual(q.payload.distractor_explanations);
    expect(Object.keys(result.distractor_explanations)).toHaveLength(4);
    const question=publicQuestion({...q,item_id:q.id} as any);
    for(const key of ['explanation','distractor_explanations','correct_option_id','correct_boolean','generation_metadata'])expect(question).not.toHaveProperty(key);
   }
  }
  }
  expect(count).toBe(1020);
 });
});

/** Runs real service transaction/ownership/serialization code against an in-memory ledger.
 * It does not claim a PostgreSQL integration test; fixture queries assert immutable joins. */
function ledgerFixture(){
 const user=randomUUID(),other=randomUUID(),subject=randomUUID(),session=randomUUID(),slot=randomUUID(),unanswered=randomUUID(),item=randomUUID(),revision=randomUUID(),topic=randomUUID();
 const original=payload();let current:any={item_id:item,revision_id:revision,kind:'question',payload:original,evidence_hash:'original',assessed_topics:[topic]};
 let stored:any=null;const calls:{sql:string;params:any[]}[]=[];
 const query=jest.fn(async(sql:string,params:any[]=[])=>{
  calls.push({sql,params});const rows=(r:any[])=>({rows:r,rowCount:r.length});
  if(sql.includes('FROM study.learner_attempts a')&&sql.includes('WHERE a.event_id=$1')){
   expect(sql).toContain('r.id=l.revision_id');return rows(stored&&params[0]===stored.ack.event_id?[{user_id:user,request_hash:stored.hash,ack:stored.ack,payload:original}]:[]);
  }
  if(sql.includes('FROM study.learner_slots l')&&sql.includes('s.user_id=$3')){
   expect(sql).toContain('r.id=l.revision_id');return rows(params[2]===user&&params[0]===slot&&params[1]===session?[{id:slot,item_id:item,revision_id:revision,subject_id:subject,evidence_hash:'original',payload:original}]:[]);
  }
  if(sql.startsWith('SELECT 1 FROM study.learner_attempts'))return rows(stored?[{exists:1}]:[]);
  if(sql.includes('FROM study.learner_cards'))return rows([]);
  if(sql.includes("nextval('study.learner_attempts"))return rows([{accepted_seq:'42',accepted_at:new Date('2026-10-19T12:00:00Z')}]);
  if(sql.startsWith('INSERT INTO study.learner_attempts')){stored={hash:params[5],answer:JSON.parse(params[6]),ack:structuredClone(params[10])};return rows([]);}
  if(sql.startsWith('SELECT id,subject_id')&&sql.includes('study.learner_sessions'))return rows(params[0]===session&&params[1]===user?[{id:session,subject_id:subject}]:[]);
  if(sql.includes('FROM study.learner_slots l')&&sql.includes('WHERE l.session_id=$1')){
   expect(sql).toContain('r.id=l.revision_id');expect(sql).toContain('a.answer');
   return rows([{id:slot,position:0,item_id:item,revision_id:revision,evidence_hash:'original',payload:original,ack:stored?.ack??null,answer:stored?.answer??null},
    {id:unanswered,position:1,item_id:item,revision_id:revision,evidence_hash:'original',payload:original,ack:null,answer:null}]);
  }
  if(sql.includes('FROM study.learner_attempts a')&&sql.includes('ORDER BY a.accepted_seq DESC LIMIT $4')){
   expect(sql).toContain('r.id=l.revision_id');expect(sql).toContain('a.user_id=$1 AND s.subject_id=$2');expect(params[3]).toBeLessThanOrEqual(100);
   return rows(stored&&params[0]===user?[{session_id:session,slot_id:slot,item_id:item,revision_id:revision,topic_revision_id:topic,evidence_hash:'original',payload:original,ack:stored.ack,answer:stored.answer,accepted_seq:'42',stale_at_accept:false}]:[]);
  }
  return rows([]);
 });
 const pool={connect:async()=>({query,release:jest.fn()})} as unknown as Pool;
 const service=new LearnerService(pool,false,false,{verify:async()=>undefined,lockCatalog:async()=>undefined}) as any;
 service.context=jest.fn(async()=>({id:subject}));service.roster=jest.fn(async()=>[current]);
 const event={event_id:randomUUID(),session_id:session,slot_id:slot,answer:'B',client_answered_at:'2026-10-19T12:00:00Z'};
 return {service,user,other,subject,session,slot,original,event,calls,get stored(){return stored;},
  correctCurrent(){current={...current,revision_id:randomUUID(),evidence_hash:'corrected',payload:{...payload(),explanation:'Later correction.',distractor_explanations:{B:'Later B'}}};}};
}

describe('post-answer service boundaries and immutable feedback',()=>{
 test('unanswered session exposes no solutions; fresh ACK, replay, recovered session and history hydrate the original revision',async()=>{
  const f=ledgerFixture();const before=await f.service.session(f.user,f.session);
  expect(JSON.stringify(before)).not.toContain('explanation');expect(before.slots.every((s:any)=>s.ack===null&&s.answer===null)).toBe(true);
  const ack=await f.service.submit(f.user,f.event);
  expect(ack).toMatchObject({correct:false,correct_answer:'A',explanation:f.original.explanation,distractor_explanations:f.original.distractor_explanations});
  for(const key of ['explanation','distractor_explanations','question'])expect(f.stored.ack).not.toHaveProperty(key);
  f.correctCurrent();expect(await f.service.submit(f.user,f.event)).toEqual(ack);
  const recovered=await f.service.session(f.user,f.session);
  expect(recovered.slots[0]).toMatchObject({ack,answer:'B',current_evidence_valid:false});expect(recovered.slots[1].ack).toBeNull();expect(recovered.slots[1].answer).toBeNull();
  const history=await f.service.history(f.user,f.subject,7);
  expect(history.items[0]).toMatchObject({...ack,answer:'B',evidence_valid:false,question:{revision_id:recovered.slots[0].revision_id,options:f.original.options.map(({id,text})=>({id,text}))}});
  expect(history.items[0].question).toEqual(recovered.slots[0].question);
  expect(JSON.stringify(history)).not.toContain('editorial_secret');expect(JSON.stringify(history)).not.toContain('Later correction');
  expect(f.calls.filter(c=>c.sql.startsWith('INSERT INTO study.learner_attempts'))).toHaveLength(1);
 });
 test('another account cannot recover a session, replay an event, submit a slot or read history explanations',async()=>{
  const f=ledgerFixture();await f.service.submit(f.user,f.event);
  await expect(f.service.session(f.other,f.session)).rejects.toThrow('NOT_FOUND');
  await expect(f.service.submit(f.other,f.event)).rejects.toThrow('NOT_FOUND');
  await expect(f.service.submit(f.other,{...f.event,event_id:randomUUID()})).rejects.toThrow('NOT_FOUND');
  expect((await f.service.history(f.other,f.subject)).items).toEqual([]);
 });
 test('changed retry rejects conflict and an invalid answer cannot return explanations or insert an attempt',async()=>{
  const f=ledgerFixture();await expect(f.service.submit(f.user,{...f.event,answer:'Z'})).rejects.toThrow('INVALID_ANSWER');expect(f.stored).toBeNull();
  await f.service.submit(f.user,f.event);await expect(f.service.submit(f.user,{...f.event,answer:'C'})).rejects.toThrow('EVENT_CONFLICT');
 });
});
