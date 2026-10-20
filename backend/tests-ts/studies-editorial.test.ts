import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import { digest, Manifest, orderedNodes, parseManifest, sha } from '../src/services/studies/contracts';
import { localPool, transaction } from '../src/services/studies/database';
import { EditorialService } from '../src/services/studies/editorial';
import { LocalTestValidator, Validator, ValidationPacket } from '../src/services/studies/validator';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

dotenv.config({path:path.resolve(__dirname,'../../.env.local'),quiet:true});
const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;
describe('editorial contracts',()=>{
  test('rejects hosted/other local DB targets before opening a socket',()=>{
    for(const url of ['postgres://x:y@remote.supabase.co:5432/postgres','postgres://x:y@127.0.0.1:5432/postgres',
      'postgres://x:y@127.0.0.1:58422/other','postgres://x:y@127.0.0.1:58422/postgres?host=remote'])
      expect(()=>localPool(url)).toThrow('LOCAL_DATABASE_REQUIRED');
  });
  test('handles deep trees iteratively and rejects cycles/orphans',()=>{
    const nodes:Manifest['nodes']=Array.from({length:10000},(_,i)=>({id:randomUUID(),parent_id:null,title:String(i),position:i,topic_revision_id:null}));
    for(let i=1;i<nodes.length;i++) nodes[i].parent_id=nodes[i-1].id;
    expect(orderedNodes([...nodes].reverse())).toHaveLength(10000);
    nodes[0].parent_id=nodes[nodes.length-1].id;
    expect(()=>orderedNodes(nodes)).toThrow('TREE_CYCLE');
    nodes[0].parent_id=randomUUID();expect(()=>orderedNodes(nodes)).toThrow('TREE_ORPHAN');
  });
  test('more than 100 affected revisions is rejected before reserving or dispatching',async()=>{
    const pool=localPool('postgres://test:test@127.0.0.1:58422/postgres');
    const validator=new LocalTestValidator();const reserve=jest.spyOn(validator,'reserveMicrousd');const dispatch=jest.spyOn(validator,'validate');
    const s=new EditorialService(pool,'x'.repeat(48),validator,true);
    jest.spyOn(s,'preview').mockResolvedValue({validation_revision_ids:Array.from({length:101},()=>randomUUID())} as ValidationPacket);
    await expect(s.validate('unused-token',randomUUID())).rejects.toThrow('VALIDATION_TOO_LARGE_SPLIT_BATCH');
    expect(reserve).not.toHaveBeenCalled();expect(dispatch).not.toHaveBeenCalled();await pool.end();
  });
  test('canonical hashes ignore object property order and retain array order',()=>{
    expect(digest({b:2,a:1})).toBe(digest({a:1,b:2}));
    expect(digest([1,2])).not.toBe(digest([2,1]));
  });
});

integration('local PostgreSQL editorial workflow',()=>{
  let pool:Pool, service:EditorialService, subject:string, otherSubject:string, token:string, otherToken:string;
  let noSharedToken:string, readOnlyToken:string, topic:string, taxonomy:string, category:string, baseItem:string, baseRevision:string;
  const secret=randomBytes(48).toString('base64url');
  const fixtureSource=()=>({id:randomUUID(),revision_id:randomUUID(),key:'editorial-test-source-'+randomUUID(),
    title:'Synthetic cloud fixture for local pipeline testing',kind:'author_reference' as const,
    excerpt:'Controlled local fixture: SaaS supplies a managed application. IaaS supplies infrastructure resources. This text is synthetic test evidence, not an official exam or a fetched reference.',
    locator:'Synthetic fixture paragraph 1',rights_notes:'Original local test fixture; not for learner delivery.',reference_date:'2026-10-13'});
  const payload=()=>({format:'CE',stem:'Nesta situação de teste, uma aplicação pronta gerenciada é oferecida como SaaS.',correct_boolean:true,
    explanation:'A afirmação corresponde à definição estabelecida no extrato de teste.',difficulty:1,difficulty_rationale:'Reconhecimento direto da definição.'});
  async function issue(subjectId:string,caps:string[]):Promise<string> {
    const key='study_test_'+randomBytes(32).toString('base64url');
    await pool.query(`INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'test',ARRAY[$2::uuid],$3,now()+interval '1 hour')`,[sha(key),subjectId,caps]);
    return key;
  }
  async function build():Promise<Manifest> {
    const m=await service.prepare(token,subject,'Synthetic local editorial release','Verify atomic publication') as Manifest;
    const s=fixtureSource();m.sources.push(s);
    const node=m.nodes.find(n=>n.topic_revision_id!==null)!;
    m.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'question',origin:'ai_generated',expected_library_revision_id:null,
      payload:payload(),family_id:randomUUID(),family_label:'Synthetic direct recognition',author_label:'local-test',generation_metadata:{test_fixture:true},
      alignments:[{topic_revision_id:node.topic_revision_id!,role:'primary',objective_keys:[]},
        {topic_revision_id:node.topic_revision_id!,role:'assesses',objective_keys:['classificar-servico']}],
      sources:[{source_revision_id:s.revision_id,locator:s.locator}],placements:[{node_id:node.id,purpose:'guided'}]});
    return m;
  }
  async function stage(m:Manifest):Promise<any> {return service.stage(token,m,'test-'+randomUUID());}
  async function publish(m:Manifest):Promise<any> {const b=await stage(m);await service.validate(token,b.id);return service.publish(token,b.id,b.version);}
  beforeAll(async()=>{
    pool=localPool(process.env.STUDY_DATABASE_URL??'');
    service=new EditorialService(pool,secret,new LocalTestValidator(),true);
    await transaction(pool,async c=>{
      const t=(await c.query(`SELECT r.id FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id
        WHERE t.slug='modelos-servico-nuvem' AND r.status='published' ORDER BY r.revision_no DESC LIMIT 1`)).rows[0];
      topic=t.id;
      const cl=(await c.query('SELECT taxonomy_release_id,category_id FROM study.topic_classifications WHERE topic_revision_id=$1 AND valid_to_seq IS NULL LIMIT 1',[topic])).rows[0];
      taxonomy=cl.taxonomy_release_id;category=cl.category_id;
      subject=randomUUID();otherSubject=randomUUID();
      for(const id of [subject,otherSubject]) {
        await c.query(`INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Synthetic editorial test','concurso',$3)`,
          [id,'editorial-test-'+id,{test_fixture:true}]);
        const rel=randomUUID();const root=randomUUID();const leaf=randomUUID();
        await c.query(`INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Synthetic baseline')`,[rel,id]);
        await c.query(`INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,topic_revision_id) VALUES($1,$2,NULL,'Root',NULL),($1,$3,$2,'Cloud',$4)`,[rel,root,leaf,topic]);
        await c.query('SELECT study.publish_curriculum_release($1)',[rel]);
        await c.query('INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2)',[id,rel]);
      }
      const s=fixtureSource();
      await c.query('INSERT INTO study.sources(id,source_key,title,kind) VALUES($1,$2,$3,$4)',[s.id,s.key,s.title,s.kind]);
      await c.query(`INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,checksum_kind,excerpt,locator,rights_notes,reference_date)
        VALUES($1,$2,1,$3,'excerpt_utf8_sha256',$4,$5,$6,$7)`,[s.revision_id,s.id,sha(s.excerpt),s.excerpt,s.locator,s.rights_notes,s.reference_date]);
      await c.query('SELECT study.publish_source_revision($1)',[s.revision_id]);
      baseItem=randomUUID();baseRevision=randomUUID();const family=randomUUID();
      await c.query(`INSERT INTO study.question_families(id,label) VALUES($1,'Synthetic baseline')`,[family]);
      await c.query(`INSERT INTO study.content_items(id,kind,origin) VALUES($1,'question','ai_generated')`,[baseItem]);
      await c.query(`INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label) VALUES($1,$2,'question',1,$3,$4,'local-test')`,[baseRevision,baseItem,payload(),family]);
      await c.query(`INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys)
        VALUES($1,$2,'primary','{}'),($1,$2,'assesses',ARRAY['classificar-servico'])`,[baseRevision,topic]);
      await c.query('INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator) VALUES($1,$2,$3)',[baseRevision,s.revision_id,s.locator]);
      const receipt=(await c.query('SELECT study.record_local_validation($1) AS id',[baseRevision])).rows[0].id;
      await c.query('SELECT study.publish_content_revision($1,$2,NULL,$3)',[baseRevision,receipt,'test-seed-'+baseRevision]);
      await c.query('INSERT INTO study.editorial_item_owners(item_id,subject_id) VALUES($1,$2)',[baseItem,subject]);
      for(const id of [subject,otherSubject]) {
        const head=(await c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[id])).rows[0].release_id;
        const node=(await c.query('SELECT id FROM study.curriculum_nodes WHERE release_id=$1 AND topic_revision_id=$2',[head,topic])).rows[0].id;
        await c.query('SELECT study.adopt_content($1,$2,$3,$4,NULL)',[head,baseRevision,JSON.stringify([{node_id:node,purpose:'guided'}]),'Synthetic baseline']);
      }
    });
    token=await issue(subject,['read','read_library','stage','validate','publish','shared_write']);
    otherToken=await issue(otherSubject,['read','stage','validate','publish']);
    noSharedToken=await issue(subject,['read','read_library','stage','validate','publish']);
    readOnlyToken=await issue(subject,['read']);
  },30000);
  afterAll(async()=>{if(pool) {await pool.query(`UPDATE study.editorial_keys SET revoked_at=now() WHERE label='test' AND subject_ids&&$1::uuid[]`,[[subject,otherSubject]]);await pool.end();}});
  test('scoped reads deny other subject, hidden by-ID and library scope; read-only cannot stage',async()=>{
    await expect(service.tree(otherToken,subject)).rejects.toThrow('FORBIDDEN');
    await expect(service.inventory(otherToken,{subject_id:otherSubject,scope:'library'})).rejects.toThrow('FORBIDDEN');
    const hidden=(await pool.query(`SELECT id FROM study.content_revisions WHERE status='published' AND item_id<>$1 ORDER BY created_at LIMIT 1`,[baseItem])).rows[0].id;
    await expect(service.content(otherToken,hidden)).rejects.toThrow('NOT_FOUND');
    await expect(service.stage(readOnlyToken,await build(),'denied')).rejects.toThrow('FORBIDDEN');
    expect((await service.content(otherToken,baseRevision) as any).content.validation_mode).toBe('legacy_structural');
  });
  test('adopted inventory exposes exact placements needed by AI reassignment',async()=>{
    const inventory=await service.inventory(token,{subject_id:subject,scope:'adopted',kind:'question',limit:100}) as any;
    expect(inventory.items.length).toBeGreaterThan(0);
    for(const item of inventory.items) {
      const resolved=(await pool.query('SELECT placements FROM study.resolve_adoptions($1,$2) WHERE item_id=$3',
        [inventory.release_id,inventory.snapshot_seq,item.item_id])).rows[0];
      expect(item.placements).toEqual(resolved.placements);
      expect(item.placements.length).toBeGreaterThan(0);
      expect(item.placements[0]).toEqual(expect.objectContaining({node_id:expect.any(String),purpose:expect.any(String)}));
    }
  });
  test('creates question and theory atomically with source bytes and truthful local-test provenance',async()=>{
    const m=await build();const q=m.contents[0];
    m.contents.push({...q,id:randomUUID(),revision_id:randomUUID(),kind:'theory',family_id:null,family_label:undefined,
      payload:{summary:'SaaS em uma fixture de teste',body_markdown:'Uma aplicação pronta gerenciada é SaaS. Fórmula de demonstração: $x^2$.'},
      alignments:[{topic_revision_id:topic,role:'teaches',objective_keys:['classificar-servico']}],placements:[{node_id:m.nodes.find(n=>n.topic_revision_id===topic)!.id,purpose:'theory'}]});
    const b=await stage(m);
    const before=(await pool.query('SELECT committed_seq FROM study.catalog_clock')).rows[0].committed_seq;
    const p=await service.preview(token,b.id);
    expect(p.grounding).toBe(true);expect(p.content).toHaveLength(2);
    expect(p.content[0].sources[0]).toMatchObject({reference_date:'2026-10-13',capture_method:'author_supplied_excerpt'});
    expect((await pool.query('SELECT committed_seq FROM study.catalog_clock')).rows[0].committed_seq).toBe(before);
    expect((await service.validate(token,b.id) as any).decision).toBe('pass');
    const result=await service.publish(token,b.id,1) as any;
    expect(result.mode).toBe('local_test');
    expect(await service.publish(token,b.id,1)).toEqual(result);
    expect((await service.recover(token,b.id) as any).result).toEqual(result);
    await expect(service.recover(otherToken,b.id)).rejects.toThrow('NOT_FOUND');
    const rows=await service.inventory(token,{subject_id:subject,scope:'adopted'}) as any;
    expect(rows.total).toBe(3);expect(rows.items.filter((x:any)=>x.validation_mode==='local_test')).toHaveLength(2);
    expect((await service.content(token,q.revision_id) as any).content.validation_mode).toBe('local_test');
  });
  test('rejects unsafe markup and malformed objective questions before publication',async()=>{
    const m=await build();m.contents[0].payload.stem='<script>alert(1)</script>';
    expect(()=>parseManifest(m)).toThrow('UNSAFE_MARKUP');
    m.contents[0].payload.stem='Safe';m.contents[0].payload.difficulty=8;
    const b=await stage(m);const count=(await pool.query('SELECT count(*) FROM study.content_items')).rows[0].count;
    await expect(service.preview(token,b.id)).rejects.toThrow('INVALID_QUESTION_ENVELOPE');
    expect((await pool.query('SELECT count(*) FROM study.content_items')).rows[0].count).toBe(count);
  });
  test('idempotency binds exact bytes and replacing a batch invalidates receipts',async()=>{
    const m=await build();const idem='idem-'+randomUUID();const b=await service.stage(token,m,idem) as any;
    expect((await service.stage(token,m,idem) as any).id).toBe(b.id);
    await expect(service.stage(token,{...m,title:'Changed'},idem)).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    await service.validate(token,b.id);
    const updated=await service.replace(token,b.id,1,{...m,title:'Updated'}) as any;
    expect(updated.version).toBe(2);expect(updated.receipt_id).toBeNull();
    await expect(service.publish(token,b.id,2)).rejects.toThrow('VALIDATION_REQUIRED');
  });
  test('adoption-only and parenting-only batches validate, with affected material in packet',async()=>{
    let m=await service.prepare(token,subject,'Adoption only','Move existing material') as Manifest;
    const target=m.nodes.find(n=>n.topic_revision_id===topic)!;
    m.adoptions=[{item_id:baseItem,revision_id:baseRevision,expected_revision_id:baseRevision,
      placements:[{node_id:target.id,purpose:'general'}],rationale:'Change practice placement'}];
    let b=await stage(m);let p=await service.preview(token,b.id);
    expect(p.content.map(x=>x.revision_id)).toContain(baseRevision);await service.validate(token,b.id);await service.publish(token,b.id,1);
    m=await service.prepare(token,subject,'Parenting only','Add a grouping ancestor') as Manifest;
    const grouping=randomUUID();const leaf=m.nodes.find(n=>n.topic_revision_id===topic)!;
    m.nodes.push({id:grouping,parent_id:leaf.parent_id,title:'Service model grouping',position:0,topic_revision_id:null});leaf.parent_id=grouping;
    b=await stage(m);p=await service.preview(token,b.id);
    expect(p.validation_revision_ids).toContain(baseRevision);await service.validate(token,b.id);await service.publish(token,b.id,1);
  });
  test('shared heads require explicit capability; a split preserves item/family and the other consumer',async()=>{
    const m=await service.prepare(token,subject,'Split into SaaS and IaaS','Refine synthetic cloud content') as Manifest;
    const leaf=m.nodes.find(n=>n.topic_revision_id===topic)!;leaf.topic_revision_id=null;
    const children=['saas','iaas'].map((slug)=>({id:randomUUID(),revision_id:randomUUID(),slug:'editorial-test-'+slug+'-'+randomUUID(),
      title:slug.toUpperCase(),scope:'Controlled recognition of '+slug,depth:'introductory',aliases:[],exclusions:[],normative_context:[],
      objectives:[{key:'classificar-servico',description:'Recognize the model in this controlled fixture.'}],taxonomy_release_id:taxonomy,category_id:category}));
    m.topics=children;
    children.forEach((t,i)=>m.nodes.push({id:randomUUID(),parent_id:leaf.id,title:t.title,position:i,topic_revision_id:t.revision_id}));
    const inv=await service.inventory(token,{subject_id:subject,scope:'adopted'}) as any;
    for(const [i,x] of inv.items.entries()) {
      const entry=await service.prepareRevision(token,x.revision_id) as Manifest['contents'][number];const t=children[i%2];
      const node=m.nodes.find(n=>n.topic_revision_id===t.revision_id)!;
      entry.alignments=entry.kind==='question'?[{topic_revision_id:t.revision_id,role:'primary',objective_keys:[]},
        {topic_revision_id:t.revision_id,role:'assesses',objective_keys:['classificar-servico']}]:[{topic_revision_id:t.revision_id,role:'teaches',objective_keys:['classificar-servico']}];
      entry.placements=[{node_id:node.id,purpose:entry.kind==='question'?'guided':'theory'}];m.contents.push(entry);
    }
    await expect(service.stage(noSharedToken,m,'no-shared-'+randomUUID())).rejects.toThrow('SHARED_WRITE_REQUIRED');
    const before=await service.inventory(otherToken,{subject_id:otherSubject,scope:'adopted'}) as any;
    const result=await publish(m);
    expect(result.coverage.filter((x:any)=>x.topic_revision_id)).toHaveLength(2);
    expect(result.coverage.filter((x:any)=>x.topic_revision_id).every((x:any)=>x.needs_more_questions)).toBe(true);
    const after=await service.inventory(otherToken,{subject_id:otherSubject,scope:'adopted'}) as any;
    expect(after.items[0].revision_id).toBe(before.items[0].revision_id);
    const current=await service.inventory(token,{subject_id:subject,scope:'adopted'}) as any;
    expect(current.total).toBe(inv.total);
    const oldFamily=inv.items.find((x:any)=>x.item_id===baseItem).family_id;
    expect(current.items.find((x:any)=>x.item_id===baseItem).family_id).toBe(oldFamily);
    const oldScope=await service.inventory(token,{subject_id:subject,scope:'adopted',release_id:before.release_id}).catch(()=>null);
    expect(oldScope).toBeNull(); // Other subject's release never becomes addressable through this key.
  });
  test('two validated writers conflict without partially publishing the loser',async()=>{
    const m1=await build(),m2=await build();const b1=await stage(m1),b2=await stage(m2);
    await service.validate(token,b1.id);await service.validate(token,b2.id);await service.publish(token,b1.id,1);
    await expect(service.publish(token,b2.id,1)).rejects.toThrow('SUBJECT_HEAD_CONFLICT');
    expect((await pool.query('SELECT 1 FROM study.content_items WHERE id=$1',[m2.contents[0].id])).rowCount).toBe(0);
  });
  test('signed pagination preserves exact count/snapshot across publication and rejects scope changes',async()=>{
    const filter={subject_id:subject,scope:'adopted' as const,kind:'question' as const,limit:1};
    const first=await service.inventory(token,filter) as any;
    await publish(await build());
    const items=[...first.items];let cursor=first.next_cursor;
    while(cursor) {const page=await service.inventory(token,{...filter,cursor}) as any;expect(page.total).toBe(first.total);items.push(...page.items);cursor=page.next_cursor;}
    expect(items).toHaveLength(first.total);expect(new Set(items.map(x=>x.item_id)).size).toBe(items.length);
    if(first.next_cursor) {
      await expect(service.inventory(token,{...filter,kind:'theory',cursor:first.next_cursor})).rejects.toThrow('CURSOR_SCOPE_MISMATCH');
      await expect(service.inventory(readOnlyToken,{...filter,cursor:first.next_cursor})).rejects.toThrow('CURSOR_SCOPE_MISMATCH');
    }
  });
  test('global category descendants return Math questions and exact counts',async()=>{
    const math=(await pool.query(`SELECT release_id,id FROM study.taxonomy_nodes WHERE title='Matemática' ORDER BY release_id LIMIT 1`)).rows[0];
    expect(math).toBeDefined();
    const found=await service.inventory(token,{subject_id:subject,scope:'library',kind:'question',
      taxonomy_release_id:math.release_id,category_id:math.id,limit:100}) as any;
    expect(found.total).toBe(80);expect(found.items).toHaveLength(80);
    expect(found.next_cursor).toBeNull();
  });
  test('concurrent publication yields one committed writer and one conflict',async()=>{
    const m1=await build(),m2=await build();const b1=await stage(m1),b2=await stage(m2);
    await service.validate(token,b1.id);await service.validate(token,b2.id);
    const results=await Promise.allSettled([service.publish(token,b1.id,1),service.publish(token,b2.id,1)]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);
    const published=(await pool.query(`SELECT count(*)::int AS n FROM study.content_items WHERE id=ANY($1::uuid[])`,
      [[m1.contents[0].id,m2.contents[0].id]])).rows[0].n;
    expect(published).toBe(1);
  });
  test('receipt detects changed source identity metadata and rolls all tentative writes back',async()=>{
    const m=await build();const inspected=await service.content(token,baseRevision) as any;
    const source=inspected.sources[0];m.contents[0].sources=[{source_revision_id:source.id,locator:source.content_locator}];
    const b=await stage(m);await service.validate(token,b.id);
    const oldTitle=(await pool.query('SELECT title FROM study.sources WHERE id=$1',[source.source_id])).rows[0].title;
    await pool.query('UPDATE study.sources SET title=$2 WHERE id=$1',[source.source_id,'Changed after validation']);
    try {
      await expect(service.publish(token,b.id,1)).rejects.toThrow('VALIDATION_RECEIPT_STALE');
      expect((await pool.query('SELECT 1 FROM study.content_items WHERE id=$1',[m.contents[0].id])).rowCount).toBe(0);
    } finally {await pool.query('UPDATE study.sources SET title=$2 WHERE id=$1',[source.source_id,oldTitle]);}
  });
  test('failure late in commit rolls back release, content, clock, and preserves the validated batch',async()=>{
    const m=await build();const b=await stage(m);await service.validate(token,b.id);
    const head=(await pool.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[subject])).rows[0].release_id;
    const seq=(await pool.query('SELECT committed_seq FROM study.catalog_clock')).rows[0].committed_seq;
    await pool.query(`CREATE FUNCTION study._editorial_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.subject_id='${subject}'::uuid THEN RAISE EXCEPTION 'INJECTED_FAILURE'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER editorial_test_failure BEFORE UPDATE ON study.subject_heads FOR EACH ROW EXECUTE FUNCTION study._editorial_test_fail()`);
    try {await expect(service.publish(token,b.id,1)).rejects.toThrow('INJECTED_FAILURE');}
    finally {await pool.query('DROP TRIGGER editorial_test_failure ON study.subject_heads; DROP FUNCTION study._editorial_test_fail()');}
    expect((await pool.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[subject])).rows[0].release_id).toBe(head);
    expect((await pool.query('SELECT committed_seq FROM study.catalog_clock')).rows[0].committed_seq).toBe(seq);
    expect((await pool.query('SELECT 1 FROM study.content_items WHERE id=$1',[m.contents[0].id])).rowCount).toBe(0);
    expect((await service.recover(token,b.id) as any).status).toBe('validated');
    await service.publish(token,b.id,1);
  });
  test('revocation during validation reconciles budget and prevents a usable receipt/publication',async()=>{
    const transient=await issue(subject,['read','stage','validate','publish']);
    const m=await build();const b=await service.stage(transient,m,'revoke-'+randomUUID()) as any;
    const validator:Validator={provider:'local-test',model:'structural-fixture-v1',mode:'local_test',reserveMicrousd:()=>0,
      validate:async packet=>{await pool.query('UPDATE study.editorial_keys SET revoked_at=now() WHERE secret_hash=$1',[sha(transient)]);return new LocalTestValidator().validate(packet);}};
    const s=new EditorialService(pool,secret,validator,true);
    expect((await s.validate(transient,b.id) as any).status).toBe('authorization_changed');
    await expect(s.publish(transient,b.id,1)).rejects.toThrow('FORBIDDEN');
    expect((await pool.query('SELECT status FROM study.validation_jobs WHERE batch_id=$1',[b.id])).rows[0].status).toBe('settled');
  });
  test('unknown provider outcomes retain reservations and are visible on recovery',async()=>{
    const m=await build();const b=await stage(m);
    const broken:Validator={provider:'local-test',model:'structural-fixture-v1',mode:'local_test',reserveMicrousd:()=>500,
      validate:async()=>{throw new Error('Do not leak a provider error or secret');}};
    const s=new EditorialService(pool,secret,broken,true);
    await expect(s.validate(token,b.id)).rejects.toThrow('VALIDATOR_UNAVAILABLE_RESERVATION_HELD');
    const jobs=(await s.recover(token,b.id) as any).validation_jobs;
    expect(jobs[0]).toMatchObject({status:'unknown',reserved_microusd:'500',actual_microusd:null});
    await expect(s.publish(token,b.id,1)).rejects.toThrow('VALIDATION_REQUIRED');
  });
  test('global budget blocks dispatch and semantic mode rejects test-only carried content',async()=>{
    const m=await build();const b=await stage(m);let dispatched=0;
    const expensive:Validator={provider:'local-test',model:'structural-fixture-v1',mode:'local_test',reserveMicrousd:()=>50000001,
      validate:async p=>{dispatched++;return new LocalTestValidator().validate(p);}};
    await expect(new EditorialService(pool,secret,expensive,true).validate(token,b.id)).rejects.toThrow('VALIDATION_BUDGET_EXHAUSTED');expect(dispatched).toBe(0);
    const semantic:Validator={...expensive,mode:'semantic',reserveMicrousd:()=>1};
    await expect(new EditorialService(pool,secret,semantic).validate(token,b.id)).rejects.toThrow('UNVALIDATED_CARRIED_CONTENT');
    expect(dispatched).toBe(0);
  });
  test('budget reservation serializes concurrent requests from separate batches',async()=>{
    const original=(await pool.query('SELECT monthly_limit_microusd FROM study.validation_budget')).rows[0].monthly_limit_microusd;
    const b1=await stage(await build()),b2=await stage(await build());
    let signalStarted!:()=>void;const started=new Promise<void>(r=>{signalStarted=r;});
    let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});let requests=0;
    const v:Validator={provider:'local-test',model:'structural-fixture-v1',mode:'local_test',reserveMicrousd:()=>700000,
      validate:async p=>{requests++;signalStarted();await gate;return new LocalTestValidator().validate(p);}};
    const s=new EditorialService(pool,secret,v,true);
    await pool.query('UPDATE study.validation_budget SET monthly_limit_microusd=1000000');
    const first=s.validate(token,b1.id);
    try {
      await started;await expect(s.validate(token,b2.id)).rejects.toThrow('VALIDATION_BUDGET_EXHAUSTED');
      expect(requests).toBe(1);release();await first;
    } finally {release();await first.catch(()=>{});await pool.query('UPDATE study.validation_budget SET monthly_limit_microusd=$1',[original]);}
  });
  test('interrupted inflight validation is recoverable and never automatically dispatched again',async()=>{
    const b=await stage(await build());
    await pool.query(`INSERT INTO study.validation_jobs(batch_id,batch_version,packet_hash,provider,model,month_utc,reserved_microusd,status)
      VALUES($1,1,$2,'local-test','structural-fixture-v1',date_trunc('month',now() AT TIME ZONE 'UTC')::date,1,'inflight')`,[b.id,'a'.repeat(64)]);
    await expect(service.validate(token,b.id)).rejects.toThrow('VALIDATION_IN_PROGRESS');
    expect((await service.recover(token,b.id) as any).validation_jobs[0].status).toBe('inflight');
  });
  test('unknown validation and independently wrong answer cannot become pass',async()=>{
    const b=await stage(await build());
    const wrong:Validator={provider:'local-test',model:'structural-fixture-v1',mode:'local_test',reserveMicrousd:()=>0,
      validate:async p=>{const answer=await new LocalTestValidator().validate(p);const report=answer.result as any;
        report.items.forEach((i:any)=>{i.answer={correct_boolean:false};});return answer;}};
    const s=new EditorialService(pool,secret,wrong,true);
    expect((await s.validate(token,b.id) as any).decision).toBe('uncertain');
    await expect(s.publish(token,b.id,1)).rejects.toThrow('VALIDATION_REQUIRED');
  });
  test('browser database roles cannot access editorial keys or batches',async()=>{
    for(const role of ['anon','authenticated']) {
      const c=await pool.connect();
      try {await c.query('BEGIN');await c.query('SET LOCAL ROLE '+role);
        await expect(c.query('SELECT * FROM study.editorial_keys')).rejects.toThrow('permission denied');
      } finally {await c.query('ROLLBACK');c.release();}
    }
  });
  test('all alignment contracts appear even when a prerequisite topic is outside the tree',async()=>{
    const m=await build();const other=(await pool.query(`SELECT r.id FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id
      WHERE t.slug='teorema-euler-modular' AND r.status='published' LIMIT 1`)).rows[0].id;
    m.contents[0].alignments.push({topic_revision_id:other,role:'requires',objective_keys:[]});
    const b=await stage(m);const packet=await service.preview(token,b.id);
    expect(packet.nodes.some(n=>n.topic_revision_id===other)).toBe(false);
    expect(packet.topics.find(t=>t.id===other)).toMatchObject({id:other,objectives:expect.any(Array),scope:expect.any(String)});
  });
  test('late provider response cannot overwrite operator reconciliation or create a receipt',async()=>{
    const b=await stage(await build());let signal!:()=>void;const started=new Promise<void>(r=>{signal=r;});
    let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});
    const v:Validator={provider:'local-test',model:'structural-fixture-v1',mode:'local_test',reserveMicrousd:()=>0,
      validate:async p=>{signal();await gate;return new LocalTestValidator().validate(p);}};
    const s=new EditorialService(pool,secret,v,true);const pending=s.validate(token,b.id);
    try {await started;await pool.query(`UPDATE study.validation_jobs SET status='settled',actual_microusd=0,
      finished_at=now(),reconciliation_notes='Synthetic stopped-worker recovery' WHERE batch_id=$1`,[b.id]);
      release();expect((await pending as any).status).toBe('already_reconciled');
      expect((await s.recover(token,b.id) as any).validation_jobs[0].reconciliation_notes).toBe('Synthetic stopped-worker recovery');
      expect((await s.recover(token,b.id) as any).receipt_id).toBeNull();
    } finally {release();await pending.catch(()=>{});}
  });
  test('actual stdio MCP handshake and authoring workflow use the shared service',async()=>{
    const client=new Client({name:'editorial-local-integration',version:'1.0.0'});
    const transport=new StdioClientTransport({command:process.execPath,
      args:[path.resolve(__dirname,'../node_modules/tsx/dist/cli.mjs'),path.resolve(__dirname,'../src/studies-mcp.ts')],
      env:{...Object.fromEntries(Object.entries(process.env).filter((x):x is [string,string]=>x[1]!==undefined)),
        STUDY_EDITORIAL_KEY:token,STUDY_CURSOR_SECRET:secret,STUDY_VALIDATOR:'local_test',STUDY_ALLOW_LOCAL_TEST:'true'},stderr:'pipe'});
    try {
      await client.connect(transport);
      const tools=await client.listTools();expect(tools.tools.map(t=>t.name)).toContain('studies_publish_batch');
      expect(((await client.readResource({uri:'studies://authoring-guide'})).contents[0] as {text:string}).text).toContain('Fluxo de autoria para modelos');
      const call=async(name:string,args:any={}):Promise<any> => {
        const response=await client.callTool({name,arguments:args});
        expect(response.isError).not.toBe(true);
        return JSON.parse((response.content as any[])[0].text);
      };
      expect((await call('studies_subjects'))[0].id).toBe(subject);
      const m=await build();const b=await call('studies_stage_batch',{manifest:m,idempotency_key:'mcp-'+randomUUID()});
      expect((await call('studies_preview_batch',{batch_id:b.id})).validation_revision_ids).toContain(m.contents[0].revision_id);
      expect((await call('studies_validate_batch',{batch_id:b.id})).decision).toBe('pass');
      const result=await call('studies_publish_batch',{batch_id:b.id,expected_version:b.version});
      expect(result.mode).toBe('local_test');
      expect((await call('studies_recover_batch',{batch_id:b.id})).result).toEqual(result);
    } finally {await client.close();}
  },30000);
});
