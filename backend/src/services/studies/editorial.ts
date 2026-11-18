import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { digest, EditorialError, Manifest, orderedNodes, parseManifest, POLICY, requireCondition, sha, uuid } from './contracts';
import { transaction } from './database';
import { ValidationPacket, Validator, validationResultSchema } from './validator';

/** Curriculum titles are navigation copy; topic contracts own the learning scope.
 * Preserve revalidation for every identity, parent, ordering or topic binding change.
 */
export function curriculumLearningShape(node:Record<string,unknown>|null|undefined):unknown {
  if(!node)return null;
  const {title:_title,...shape}=node;
  return shape;
}

type Key = {id: string; subject_ids: string[]; capabilities: string[]};
type Batch = {id: string; key_id: string; subject_id: string; manifest: Manifest;
  manifest_hash: string; version: number; status: string; receipt_id: string|null; result: unknown};
export type InventoryInput = {subject_id: string; scope: 'library'|'adopted'; release_id?: string;
  topic_revision_id?: string; node_id?: string; category_id?: string; taxonomy_release_id?: string;
  kind?: 'question'|'theory'; purpose?: string; query?: string; limit?: number; cursor?: string};

export class EditorialService {
  constructor(readonly pool: Pool, private readonly cursorSecret: string,
    private readonly validator: Validator, private readonly allowLocalTest = false, private readonly allowLocalReview = false) {
    requireCondition(cursorSecret.length>=32, 'CURSOR_SECRET_REQUIRED');
    requireCondition(validator.mode!=='local_test' || allowLocalTest, 'LOCAL_TEST_VALIDATOR_DISABLED');
    requireCondition(validator.mode!=='local_review' || allowLocalReview, 'LOCAL_REVIEW_VALIDATOR_DISABLED');
  }
  private async auth(c: PoolClient, token: string, capability: string, subject?: string): Promise<Key> {
    requireCondition(typeof token==='string' && token.length>=32 && token.length<=200, 'UNAUTHORIZED');
    const r = await c.query(`SELECT id,subject_ids,capabilities FROM study.editorial_keys
      WHERE secret_hash=$1 AND revoked_at IS NULL AND expires_at>now() FOR SHARE`,[sha(token)]);
    const key = r.rows[0] as Key|undefined;
    requireCondition(key && key.capabilities.includes(capability), 'FORBIDDEN');
    requireCondition(!subject || key.subject_ids.includes(subject), 'FORBIDDEN');
    return key;
  }
  private async developmentAuthority(c: PoolClient, token: string, subject: string): Promise<void> {
    if(this.validator.mode!=='local_review') return;
    requireCondition(this.allowLocalReview, 'LOCAL_REVIEW_VALIDATOR_DISABLED');
    await this.auth(c,token,'load_development',subject);
    requireCondition((await c.query("SELECT 1 FROM study.subjects WHERE id=$1 AND slug LIKE 'cgu-infra-dev-%' AND context @> '{\"local_development_dataset\":true}'::jsonb",[subject])).rowCount, 'DEVELOPMENT_SUBJECT_REQUIRED');
  }
  private async batch(c: PoolClient, key: Key, id: string, lock=false): Promise<Batch> {
    const r = await c.query(`SELECT * FROM study.editorial_batches WHERE id=$1 AND key_id=$2 ${lock?'FOR UPDATE':''}`,[id,key.id]);
    requireCondition(r.rows[0] && key.subject_ids.includes(r.rows[0].subject_id), 'NOT_FOUND');
    return r.rows[0] as Batch;
  }
  private cursor(value: unknown): string {
    const body = Buffer.from(JSON.stringify(value)).toString('base64url');
    return body+'.'+createHmac('sha256',this.cursorSecret).update(body).digest('base64url');
  }
  private decodeCursor(value: string): Record<string, any> {
    requireCondition(value.length<4096, 'INVALID_CURSOR');
    const [body,mac,extra] = value.split('.');
    requireCondition(body && mac && !extra, 'INVALID_CURSOR');
    const actual = Buffer.from(mac,'base64url');
    const expected = createHmac('sha256',this.cursorSecret).update(body).digest();
    requireCondition(actual.length===expected.length && timingSafeEqual(actual,expected), 'INVALID_CURSOR');
    try { return JSON.parse(Buffer.from(body,'base64url').toString('utf8')); }
    catch { throw new EditorialError('INVALID_CURSOR'); }
  }
  async subjects(token: string): Promise<unknown> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read');
      return (await c.query(`SELECT s.*,h.release_id FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id
        WHERE s.id=ANY($1::uuid[]) ORDER BY s.slug`,[key.subject_ids])).rows;
    });
  }
  async tree(token: string, subject: string, release?: string): Promise<unknown> {
    return transaction(this.pool,async c=>{
      await this.auth(c,token,'read',subject);
      const r=await c.query(`SELECT r.* FROM study.curriculum_releases r
        JOIN study.subject_heads h ON h.subject_id=r.subject_id
        WHERE r.subject_id=$1 AND r.id=coalesce($2::uuid,h.release_id) AND r.status='published'`,[subject,release??null]);
      requireCondition(r.rows[0], 'NOT_FOUND');
      return {release:r.rows[0],nodes:(await c.query(`SELECT n.*,t.title AS topic_title,t.scope,t.objectives,t.contract_hash
        FROM study.curriculum_nodes n LEFT JOIN study.topic_revisions t ON t.id=n.topic_revision_id
        WHERE n.release_id=$1 ORDER BY n.position,n.id`,[r.rows[0].id])).rows};
    });
  }
  async topics(token: string, query='', limit=50): Promise<unknown> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read');
      requireCondition(query.length<=200 && limit>=1 && limit<=100,'INVALID_QUERY');
      return (await c.query(`SELECT t.id,t.slug,t.aliases,r.id AS revision_id,r.title,r.scope,r.objectives,r.exclusions,
        r.depth,r.normative_context,r.contract_hash,
        coalesce((SELECT jsonb_agg(jsonb_build_object('taxonomy_release_id',cl.taxonomy_release_id,'category_id',cl.category_id,
          'category_title',n.title)) FROM study.topic_classifications cl JOIN study.taxonomy_nodes n
          ON n.release_id=cl.taxonomy_release_id AND n.id=cl.category_id
          WHERE cl.topic_revision_id=r.id AND cl.valid_to_seq IS NULL),'[]') AS classifications
        FROM study.topics t JOIN study.topic_revisions r ON r.topic_id=t.id AND r.status='published'
        WHERE ($1::boolean OR EXISTS(SELECT 1 FROM study.curriculum_nodes n JOIN study.curriculum_releases cr ON cr.id=n.release_id
          WHERE n.topic_revision_id=r.id AND cr.subject_id=ANY($2::uuid[]) AND cr.status='published'))
        AND ($3='' OR strpos(lower(r.title||' '||r.scope||' '||array_to_string(t.aliases,' ')),lower($3))>0)
        ORDER BY t.slug,r.revision_no DESC LIMIT $4`,[key.capabilities.includes('read_library'),key.subject_ids,query,limit])).rows;
    });
  }
  async topic(token: string, revision: string): Promise<unknown> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read');
      const r=(await c.query(`SELECT t.slug,t.aliases,r.* FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id
        WHERE r.id=$1 AND r.status='published' AND ($2::boolean OR EXISTS(
          SELECT 1 FROM study.curriculum_nodes n JOIN study.curriculum_releases cr ON cr.id=n.release_id
          WHERE n.topic_revision_id=r.id AND cr.subject_id=ANY($3::uuid[]) AND cr.status='published'))`,
        [revision,key.capabilities.includes('read_library'),key.subject_ids])).rows[0];
      requireCondition(r,'NOT_FOUND');
      return {topic:r,classifications:(await c.query(`SELECT cl.taxonomy_release_id,cl.category_id,n.title,cl.rationale
        FROM study.topic_classifications cl JOIN study.taxonomy_nodes n ON n.release_id=cl.taxonomy_release_id AND n.id=cl.category_id
        WHERE cl.topic_revision_id=$1 AND cl.valid_to_seq IS NULL ORDER BY cl.taxonomy_release_id,cl.category_id`,[revision])).rows,
        prior_knowledge:(await c.query(`SELECT p.required_topic_revision_id,t.title,p.rationale FROM study.topic_prior_knowledge p
          JOIN study.topic_revisions t ON t.id=p.required_topic_revision_id WHERE p.topic_revision_id=$1`,[revision])).rows};
    });
  }
  async inventory(token: string, input: InventoryInput): Promise<unknown> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read',input.subject_id);
      requireCondition(input.scope!=='library' || key.capabilities.includes('read_library'),'FORBIDDEN');
      const limit=input.limit??50;
      requireCondition(Number.isInteger(limit) && limit>0 && limit<=100 && (input.query??'').length<=200, 'INVALID_QUERY');
      requireCondition(!input.purpose || input.scope==='adopted','PURPOSE_REQUIRES_ADOPTED');
      requireCondition(!input.category_id || input.taxonomy_release_id,'TAXONOMY_RELEASE_REQUIRED');
      const {cursor,limit:_ignoredLimit,...filters}=input;
      const filterHash=digest(filters);
      const page=cursor?this.decodeCursor(cursor):null;
      if(page) requireCondition(page.key_id===key.id && page.filter_hash===filterHash && page.expires>Date.now(),'CURSOR_SCOPE_MISMATCH');
      const seq=page?.seq??String((await c.query('SELECT committed_seq FROM study.catalog_clock WHERE singleton')).rows[0].committed_seq);
      const rel=page?.release_id??input.release_id??(await c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[input.subject_id])).rows[0]?.release_id;
      requireCondition(rel,'NOT_FOUND');
      requireCondition((await c.query(`SELECT 1 FROM study.curriculum_releases WHERE id=$1 AND subject_id=$2 AND status='published'`,[rel,input.subject_id])).rowCount,'FORBIDDEN');
      if(input.node_id) requireCondition((await c.query('SELECT 1 FROM study.curriculum_nodes WHERE release_id=$1 AND id=$2',[rel,input.node_id])).rowCount,'NOT_FOUND');
      const params=[seq,rel,input.scope,input.topic_revision_id??null,input.node_id??null,input.kind??null,
        input.purpose??null,input.query??'',input.category_id??null,input.taxonomy_release_id??null];
      const cte=`WITH RECURSIVE subtree AS (
        SELECT id,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$2 AND id=$5::uuid
        UNION SELECT n.id,n.topic_revision_id FROM study.curriculum_nodes n JOIN subtree p ON n.parent_id=p.id WHERE n.release_id=$2
      ), categories AS (
        SELECT id FROM study.taxonomy_nodes WHERE release_id=$10::uuid AND id=$9::uuid
        UNION SELECT n.id FROM study.taxonomy_nodes n JOIN categories p ON n.parent_id=p.id WHERE n.release_id=$10::uuid
      ), bindings AS (
        SELECT b.item_id,b.revision_id,NULL::uuid AS adoption_id,NULL::jsonb AS placements FROM study.library_bindings b
          WHERE $3='library' AND b.valid_from_seq<=$1::bigint AND (b.valid_to_seq IS NULL OR b.valid_to_seq>$1::bigint)
        UNION ALL SELECT a.item_id,a.revision_id,a.id,a.placements FROM study.resolve_adoptions($2::uuid,$1::bigint) a
          WHERE $3='adopted'
      ), matching AS (
        SELECT r.id AS revision_id,r.item_id,r.kind,r.family_id,r.payload,r.payload_hash,i.origin,b.adoption_id,b.placements,
          coalesce(pm.mode,'legacy_structural') AS validation_mode
        FROM bindings b JOIN study.content_revisions r ON r.id=b.revision_id JOIN study.content_items i ON i.id=r.item_id
        LEFT JOIN study.editorial_publication_modes pm ON pm.revision_id=r.id
        WHERE r.status='published' AND ($6::text IS NULL OR r.kind=$6)
        AND ($8='' OR r.search_fts @@ plainto_tsquery('pg_catalog.portuguese'::regconfig,$8))
        AND ($4::uuid IS NULL OR EXISTS(SELECT 1 FROM study.content_alignments a WHERE a.content_revision_id=r.id
          AND a.topic_revision_id=$4 AND a.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END))
        AND ($5::uuid IS NULL OR EXISTS(SELECT 1 FROM study.content_alignments a JOIN subtree st ON st.topic_revision_id=a.topic_revision_id
          WHERE a.content_revision_id=r.id AND a.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END)
          OR EXISTS(SELECT 1 FROM jsonb_array_elements(b.placements) ap JOIN subtree st ON st.id=(ap->>'node_id')::uuid))
        AND ($7::text IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(b.placements) ap WHERE ap->>'purpose'=$7))
        AND ($9::uuid IS NULL OR EXISTS(SELECT 1 FROM study.content_alignments a JOIN study.topic_classifications cl ON cl.topic_revision_id=a.topic_revision_id
          JOIN categories cat ON cat.id=cl.category_id WHERE a.content_revision_id=r.id AND EXISTS(SELECT 1 FROM study.taxonomy_releases tr WHERE tr.id=cl.taxonomy_release_id AND tr.status='published')
          AND cl.valid_from_seq<=$1::bigint AND (cl.valid_to_seq IS NULL OR cl.valid_to_seq>$1::bigint)
          AND a.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END))
      )`;
      // Both queries run in the same repeatable-read snapshot; temporal seq pins later pages.
      const totals=(await c.query(cte+` SELECT count(*)::int AS total,count(DISTINCT family_id)::int AS question_families FROM matching`,params)).rows[0];
      const rows=(await c.query(cte+` SELECT * FROM matching WHERE ($11::uuid IS NULL OR item_id>$11) ORDER BY item_id LIMIT $12`,
        [...params,page?.after??null,limit+1])).rows;
      const hasMore=rows.length>limit; const items=rows.slice(0,limit);
      return {...totals,scope:input.scope,release_id:rel,snapshot_seq:seq,items,
        next_cursor:hasMore?this.cursor({key_id:key.id,filter_hash:filterHash,seq,release_id:rel,
          after:items[items.length-1].item_id,expires:Date.now()+3600000}):null};
    });
  }
  async content(token: string, revision: string): Promise<unknown> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read');
      const r=await c.query(`SELECT r.*,i.origin,i.source_identity,coalesce(pm.mode,'legacy_structural') AS validation_mode FROM study.content_revisions r
        JOIN study.content_items i ON i.id=r.item_id LEFT JOIN study.editorial_publication_modes pm ON pm.revision_id=r.id
        WHERE r.id=$1 AND r.status='published'
        AND ($2::boolean OR EXISTS(SELECT 1 FROM study.adoption_references a WHERE a.revision_id=r.id AND a.subject_id=ANY($3::uuid[])))`,
        [revision,key.capabilities.includes('read_library'),key.subject_ids]);
      requireCondition(r.rows[0],'NOT_FOUND');
      return {content:r.rows[0],alignments:(await c.query('SELECT * FROM study.content_alignments WHERE content_revision_id=$1',[revision])).rows,
        sources:(await c.query(`SELECT s.*,v.*,x.locator AS content_locator FROM study.content_sources x
          JOIN study.source_revisions v ON v.id=x.source_revision_id JOIN study.sources s ON s.id=v.source_id WHERE x.content_revision_id=$1`,[revision])).rows};
    });
  }
  async stage(token: string, input: unknown, idempotencyKey: string): Promise<unknown> {
    const manifest=parseManifest(input); const hash=digest(manifest);
    requireCondition(idempotencyKey.length>0 && idempotencyKey.length<=200,'IDEMPOTENCY_KEY_REQUIRED');
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'stage',manifest.subject_id);
      const old=await c.query('SELECT * FROM study.editorial_batches WHERE key_id=$1 AND idempotency_key=$2',[key.id,idempotencyKey]);
      if(old.rows[0]) { requireCondition(old.rows[0].manifest_hash===hash,'IDEMPOTENCY_CONFLICT'); return this.publicBatch(old.rows[0]); }
      await this.checkAuthority(c,key,manifest);
      const b=await c.query(`INSERT INTO study.editorial_batches(key_id,subject_id,idempotency_key,manifest,manifest_hash)
        VALUES($1,$2,$3,$4,$5) RETURNING *`,[key.id,manifest.subject_id,idempotencyKey,manifest,hash]);
      return this.publicBatch(b.rows[0]);
    });
  }
  async replace(token: string, id: string, version: number, input: unknown): Promise<unknown> {
    const manifest=parseManifest(input);
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'stage',manifest.subject_id); const b=await this.batch(c,key,id,true);
      requireCondition(b.status!=='published' && b.version===version,'BATCH_CONFLICT');
      requireCondition(b.subject_id===manifest.subject_id,'BATCH_SUBJECT_IMMUTABLE');
      await this.checkAuthority(c,key,manifest);
      return this.publicBatch((await c.query(`UPDATE study.editorial_batches SET manifest=$2,manifest_hash=$3,version=version+1,
        status='staged',receipt_id=NULL,updated_at=now() WHERE id=$1 RETURNING *`,[id,manifest,digest(manifest)])).rows[0]);
    });
  }
  private publicBatch(b: Batch): unknown {
    return {id:b.id,subject_id:b.subject_id,version:b.version,status:b.status,manifest_hash:b.manifest_hash,
      receipt_id:b.receipt_id,result:b.result,manifest:b.manifest};
  }
  async recover(token: string, id: string): Promise<unknown> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read'); const b=await this.batch(c,key,id);
      return {...this.publicBatch(b) as object,validation_jobs:(await c.query(`SELECT id,batch_version,provider,model,status,
        reserved_microusd,actual_microusd,month_utc,created_at,finished_at,reconciliation_notes FROM study.validation_jobs WHERE batch_id=$1 ORDER BY created_at,id`,[id])).rows};
    });
  }
  private async checkAuthority(c: PoolClient, key: Key, m: Manifest): Promise<void> {
    requireCondition(key.subject_ids.includes(m.subject_id),'FORBIDDEN');
    const head=(await c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1 FOR UPDATE',[m.subject_id])).rows[0];
    requireCondition(head && head.release_id===m.expected_release_id,'SUBJECT_HEAD_CONFLICT');
    requireCondition(m.release_id!==m.expected_release_id,'NEW_RELEASE_REQUIRED');
    // No adoption reassigns another subject; canonical shared heads require a distinct capability.
    for(const x of m.contents) {
      const existing=(await c.query('SELECT kind,origin,source_identity FROM study.content_items WHERE id=$1',[x.id])).rows[0];
      if(existing) {
        requireCondition(existing.kind===x.kind && existing.origin===x.origin
          && (existing.source_identity??null)===(x.source_identity??null),'CONTENT_IDENTITY_IMMUTABLE');
        const owner=(await c.query('SELECT subject_id FROM study.editorial_item_owners WHERE item_id=$1',[x.id])).rows[0];
        const shared=(await c.query('SELECT 1 FROM study.adoption_references WHERE item_id=$1 AND subject_id<>$2 LIMIT 1',[x.id,m.subject_id])).rowCount;
        requireCondition(key.capabilities.includes('shared_write') || (owner?.subject_id===m.subject_id && !shared),'SHARED_WRITE_REQUIRED');
      } else requireCondition(x.expected_library_revision_id===null,'NEW_ITEM_EXPECTATION_REQUIRED');
      const head=(await c.query('SELECT revision_id FROM study.library_bindings WHERE item_id=$1 AND valid_to_seq IS NULL',[x.id])).rows[0]?.revision_id??null;
      requireCondition(head===x.expected_library_revision_id,'LIBRARY_HEAD_CONFLICT');
      if(x.origin==='official') requireCondition(key.capabilities.includes('official_import'),'OFFICIAL_IMPORT_REQUIRED');
    }
    for(const source of m.sources) if(source.kind==='official_exam') requireCondition(key.capabilities.includes('official_import'),'OFFICIAL_IMPORT_REQUIRED');
    const newTopics=new Set(m.topics.map(t=>t.revision_id));
    const referenced=new Set([...m.nodes.flatMap(n=>n.topic_revision_id?[n.topic_revision_id]:[]),
      ...m.contents.flatMap(x=>x.alignments.map(a=>a.topic_revision_id))]);
    for(const topic of referenced) if(!newTopics.has(topic)) {
      requireCondition((await c.query(`SELECT 1 FROM study.topic_revisions t WHERE t.id=$1 AND t.status='published'
        AND ($2::boolean OR EXISTS(SELECT 1 FROM study.curriculum_nodes n JOIN study.curriculum_releases r ON r.id=n.release_id
          WHERE n.topic_revision_id=t.id AND r.subject_id=ANY($3::uuid[]) AND r.status='published'))`,
        [topic,key.capabilities.includes('read_library'),key.subject_ids])).rowCount,'TOPIC_NOT_VISIBLE');
    }
    for(const x of m.adoptions) {
      const old=(await c.query('SELECT revision_id FROM study.resolve_adoptions($1) WHERE item_id=$2',
        [m.expected_release_id,x.item_id])).rows[0]?.revision_id??null;
      requireCondition(old===x.expected_revision_id,'ADOPTION_HEAD_CONFLICT');
      requireCondition((await c.query(`SELECT 1 FROM study.content_revisions r WHERE r.id=$1 AND r.item_id=$2 AND r.status='published'
        AND ($3::boolean OR EXISTS(SELECT 1 FROM study.adoption_references a WHERE a.revision_id=r.id AND a.subject_id=ANY($4::uuid[])))`,
        [x.revision_id,x.item_id,key.capabilities.includes('read_library'),key.subject_ids])).rowCount,'CONTENT_NOT_VISIBLE');
    }
    const newSources=new Set(m.sources.map(s=>s.revision_id));
    for(const x of m.contents) for(const s of x.sources) if(!newSources.has(s.source_revision_id)) {
      requireCondition((await c.query(`SELECT 1 FROM study.source_revisions v WHERE v.id=$1 AND v.status='published'
        AND ($2::boolean OR EXISTS(SELECT 1 FROM study.content_sources cs JOIN study.adoption_references a ON a.revision_id=cs.content_revision_id
          WHERE cs.source_revision_id=v.id AND a.subject_id=ANY($3::uuid[])))`,
        [s.source_revision_id,key.capabilities.includes('read_library'),key.subject_ids])).rowCount,'SOURCE_NOT_VISIBLE');
    }
  }
  /** Materialize a complete candidate inside a transaction. Preview rolls every write back. */
  private async materialize(c: PoolClient, key: Key, b: Batch, publishing=false): Promise<ValidationPacket> {
    const m=b.manifest;
    await this.checkAuthority(c,key,m);
    // Consistent lock order with the foundation helpers; prevents clock/item-head races.
    await c.query('SELECT 1 FROM study.catalog_clock WHERE singleton FOR UPDATE');
    if(m.taxonomy_extension){
      const t=m.taxonomy_extension;
      // Preview is a rolled-back candidate. Persisting a global extension requires separate shared authority.
      if(publishing)requireCondition(key.capabilities.includes('shared_write'),'SHARED_WRITE_REQUIRED');
      const prior=(await c.query("SELECT id,revision_no FROM study.taxonomy_releases WHERE status='published' ORDER BY revision_no DESC LIMIT 1 FOR UPDATE")).rows[0];
      requireCondition(prior&&prior.id===t.expected_release_id,'TAXONOMY_HEAD_CONFLICT');requireCondition(t.release_id!==prior.id,'NEW_TAXONOMY_RELEASE_REQUIRED');
      const existing=(await c.query('SELECT id,parent_id,slug,title,position FROM study.taxonomy_nodes WHERE release_id=$1',[prior.id])).rows;
      requireCondition(!t.nodes.some(n=>existing.some(e=>e.id===n.id||e.slug===n.slug)),'TAXONOMY_EXTENSION_COLLISION');
      const all=[...existing,...t.nodes];const ordered=orderedNodes(all.map(n=>({...n,topic_revision_id:null})));
      await c.query('INSERT INTO study.taxonomy_releases(id,revision_no,title) VALUES($1,$2,$3)',[t.release_id,prior.revision_no+1,t.title]);
      for(const n of ordered){const source=all.find(x=>x.id===n.id)!;await c.query('INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES($1,$2,$3,$4,$5,$6)',[t.release_id,source.id,source.parent_id,source.slug,source.title,source.position]);}
      await c.query('SELECT study.publish_taxonomy_release($1)',[t.release_id]);
    }
    for(const s of m.sources) {
      await c.query('INSERT INTO study.sources(id,source_key,title,url,kind) VALUES($1,$2,$3,$4,$5)',[s.id,s.key,s.title,s.url??null,s.kind]);
      await c.query(`INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,checksum_kind,locator,excerpt,rights_notes,reference_date)
        VALUES($1,$2,1,$3,'excerpt_utf8_sha256',$4,$5,$6,$7)`,[s.revision_id,s.id,sha(s.excerpt),s.locator,s.excerpt,s.rights_notes,s.reference_date??null]);
      await c.query('SELECT study.publish_source_revision($1)',[s.revision_id]);
    }
    for(const t of m.topics) {
      await c.query('INSERT INTO study.topics(id,slug,aliases) VALUES($1,$2,$3)',[t.id,t.slug,t.aliases]);
      await c.query(`INSERT INTO study.topic_revisions(id,topic_id,revision_no,title,scope,objectives,exclusions,depth,normative_context)
        VALUES($1,$2,1,$3,$4,$5,$6,$7,$8)`,[t.revision_id,t.id,t.title,t.scope,JSON.stringify(t.objectives),JSON.stringify(t.exclusions),t.depth,JSON.stringify(t.normative_context)]);
      await c.query('SELECT study.publish_topic_revision($1)',[t.revision_id]);
      await c.query('SELECT study.classify_topic($1,$2,$3,$4)',[t.taxonomy_release_id,t.category_id,t.revision_id,m.rationale]);
    }
    const prior=(await c.query('SELECT * FROM study.curriculum_releases WHERE id=$1',[m.expected_release_id])).rows[0];
    await c.query(`INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title,source_revision_id)
      VALUES($1,$2,$3,$4,$5)`,[m.release_id,m.subject_id,prior.revision_no+1,m.title,prior.source_revision_id]);
    for(const n of orderedNodes(m.nodes)) await c.query(`INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id)
      VALUES($1,$2,$3,$4,$5,$6)`,[m.release_id,n.id,n.parent_id,n.title,n.position,n.topic_revision_id]);
    // Prerequisites remain guidance and are preserved where node identities survive.
    await c.query(`INSERT INTO study.curriculum_prerequisites(release_id,node_id,required_node_id,rationale)
      SELECT $2,p.node_id,p.required_node_id,p.rationale FROM study.curriculum_prerequisites p
      WHERE p.release_id=$1 AND p.node_id=ANY($3::uuid[]) AND p.required_node_id=ANY($3::uuid[])`,
      [m.expected_release_id,m.release_id,m.nodes.map(n=>n.id)]);
    await c.query('SELECT study.publish_curriculum_release($1)',[m.release_id]);
    await c.query('SELECT study.initialize_adoption_release($1,$2)',[m.release_id,m.expected_release_id]);
    for(const x of m.contents) {
      const existing=(await c.query('SELECT id FROM study.content_items WHERE id=$1',[x.id])).rowCount;
      if(!existing) {
        await c.query('INSERT INTO study.content_items(id,kind,origin,source_identity) VALUES($1,$2,$3,$4)',[x.id,x.kind,x.origin,x.source_identity??null]);
        await c.query('INSERT INTO study.editorial_item_owners(item_id,subject_id) VALUES($1,$2)',[x.id,m.subject_id]);
      }
      if(x.family_id) {
        const family=(await c.query('SELECT 1 FROM study.question_families WHERE id=$1',[x.family_id])).rowCount;
        if(!family) {
          requireCondition(x.family_label,'NEW_FAMILY_LABEL_REQUIRED');
          await c.query('INSERT INTO study.question_families(id,label,rationale) VALUES($1,$2,$3)',[x.family_id,x.family_label,m.rationale]);
        }
      }
      const next=(await c.query('SELECT coalesce(max(revision_no),0)+1 AS n FROM study.content_revisions WHERE item_id=$1',[x.id])).rows[0].n;
      await c.query(`INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[x.revision_id,x.id,x.kind,next,x.payload,x.family_id,x.author_label,x.generation_metadata]);
      for(const a of x.alignments) await c.query(`INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys)
        VALUES($1,$2,$3,$4)`,[x.revision_id,a.topic_revision_id,a.role,a.objective_keys]);
      for(const s of x.sources) await c.query('INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator) VALUES($1,$2,$3)',
        [x.revision_id,s.source_revision_id,s.locator]);
      const receipt=(await c.query('SELECT study.record_local_validation($1) AS id',[x.revision_id])).rows[0].id;
      await c.query('SELECT study.publish_content_revision($1,$2,$3,$4)',[x.revision_id,receipt,x.expected_library_revision_id,
        'editorial:'+b.id+':'+x.revision_id]);
    }
    const explicit=new Map(m.adoptions.map(a=>[a.item_id,a]));
    const changed=new Set(m.contents.map(x=>x.id));
    const old=(await c.query(`SELECT item_id,revision_id,rationale,placements FROM study.resolve_adoptions($1)`,[m.expected_release_id])).rows;
    const oldByItem=new Map(old.map(a=>[a.item_id,a]));
    for(const x of m.contents) explicit.set(x.id,{item_id:x.id,revision_id:x.revision_id,
      expected_revision_id:oldByItem.get(x.id)?.revision_id??null,placements:x.placements,rationale:m.rationale});
    // Only changed memberships write state; unchanged material shares its immutable version.
    for(const a of explicit.values()) await c.query('SELECT study.adopt_content($1,$2,$3,$4,$5)',
      [m.release_id,a.revision_id,JSON.stringify(a.placements),a.rationale,oldByItem.get(a.item_id)?.revision_id??null]);
    await c.query('SELECT study.finalize_adoption_release($1)',[m.release_id]);
    // Validation packet keeps its complete-candidate contract even though storage is sparse.
    for(const a of old) if(!changed.has(a.item_id) && !explicit.has(a.item_id)) explicit.set(a.item_id,a);
    // Include unchanged material whose placement/path changed; do not send the entire bank on each addition.
    const oldNodes=(await c.query('SELECT id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1',[m.expected_release_id])).rows;
    const oldById=new Map(oldNodes.map(n=>[n.id,n]));
    const affectedNodes=new Set(m.nodes.filter(n=>digest(curriculumLearningShape(oldById.get(n.id)))!==digest(curriculumLearningShape(n))).map(n=>n.id));
    for(const n of orderedNodes(m.nodes)) if(n.parent_id && affectedNodes.has(n.parent_id)) affectedNodes.add(n.id);
    const relevant=new Set([...m.contents.map(x=>x.revision_id),...m.adoptions.map(a=>a.revision_id),
      ...old.filter(a=>!changed.has(a.item_id) && a.placements.some((p:any)=>affectedNodes.has(p.node_id))).map(a=>a.revision_id)]);
    const revisions=Array.from(relevant).sort();
    const alignmentTopics=(await c.query('SELECT DISTINCT topic_revision_id FROM study.content_alignments WHERE content_revision_id=ANY($1::uuid[])',[revisions])).rows;
    const topics=(await c.query(`SELECT t.id,t.topic_id,t.title,t.language,t.scope,t.objectives,t.exclusions,t.depth,t.normative_context,t.contract_hash,
      coalesce((SELECT jsonb_agg(jsonb_build_object('taxonomy_release_id',cl.taxonomy_release_id,'category_id',cl.category_id,'rationale',cl.rationale)
        ORDER BY cl.taxonomy_release_id,cl.category_id) FROM study.topic_classifications cl WHERE cl.topic_revision_id=t.id AND cl.valid_to_seq IS NULL),'[]') AS classifications
      FROM study.topic_revisions t WHERE t.id=ANY($1::uuid[]) ORDER BY t.id`,
      [Array.from(new Set([...m.nodes.flatMap(n=>n.topic_revision_id?[n.topic_revision_id]:[]),
        ...alignmentTopics.map(a=>a.topic_revision_id),...m.topics.map(t=>t.revision_id)]))] )).rows;
    const content=(await c.query(`SELECT r.id AS revision_id,r.item_id,r.kind,r.family_id,r.payload,r.author_label,r.generation_metadata,i.origin,i.source_identity,
      CASE WHEN r.id=ANY($2::uuid[]) THEN 'pending_batch' ELSE coalesce(pm.mode,'legacy_structural') END AS validation_mode,
      (SELECT jsonb_agg(jsonb_build_object('topic_revision_id',a.topic_revision_id,'role',a.role,'objective_keys',a.objective_keys,
        'contract_hash',t.contract_hash) ORDER BY a.topic_revision_id,a.role) FROM study.content_alignments a
          JOIN study.topic_revisions t ON t.id=a.topic_revision_id WHERE a.content_revision_id=r.id) AS alignments,
      (SELECT jsonb_agg(jsonb_build_object('revision_id',s.id,'title',src.title,'url',src.url,'kind',src.kind,'checksum_kind',s.checksum_kind,
        'checksum',s.checksum,'excerpt',s.excerpt,'content_locator',x.locator,'source_locator',s.locator,
        'reference_date',to_char(s.reference_date,'YYYY-MM-DD'),'rights_notes',s.rights_notes,'capture_method','author_supplied_excerpt') ORDER BY s.id,x.locator)
        FROM study.content_sources x JOIN study.source_revisions s ON s.id=x.source_revision_id JOIN study.sources src ON src.id=s.source_id
        WHERE x.content_revision_id=r.id) AS sources
      FROM study.content_revisions r JOIN study.content_items i ON i.id=r.item_id
      LEFT JOIN study.editorial_publication_modes pm ON pm.revision_id=r.id
      WHERE r.id=ANY($1::uuid[]) ORDER BY r.id`,[revisions,m.contents.map(x=>x.revision_id)])).rows;
    const carried=(await c.query(`SELECT a.item_id,a.revision_id,coalesce(pm.mode,'legacy_structural') AS validation_mode
      FROM study.resolve_adoptions($1) a LEFT JOIN study.editorial_publication_modes pm ON pm.revision_id=a.revision_id
      WHERE NOT(a.item_id=ANY($2::uuid[])) ORDER BY a.item_id`,
      [m.release_id,m.contents.map(x=>x.id)])).rows;
    const coverage=(await c.query(`SELECT n.id AS node_id,n.title,n.topic_revision_id,
      count(DISTINCT r.item_id) FILTER(WHERE r.kind='question')::int AS questions,
      count(DISTINCT r.item_id) FILTER(WHERE r.kind='theory')::int AS theories,
      count(DISTINCT r.family_id)::int AS question_families
      FROM study.curriculum_nodes n LEFT JOIN study.content_alignments al ON al.topic_revision_id=n.topic_revision_id AND al.role IN ('assesses','teaches')
      LEFT JOIN study.resolve_adoptions($1) a ON a.revision_id=al.content_revision_id
      LEFT JOIN study.content_revisions r ON r.id=a.revision_id WHERE n.release_id=$1
      GROUP BY n.id,n.title,n.topic_revision_id ORDER BY n.id`,[m.release_id])).rows;
    return {policy:POLICY,batch_id:b.id,batch_version:b.version,manifest_hash:b.manifest_hash,
      subject_id:m.subject_id,expected_release_id:m.expected_release_id,release_id:m.release_id,
      topics,content,nodes:m.nodes,adoptions:Array.from(explicit.values()).map(a=>({item_id:a.item_id,revision_id:a.revision_id,placements:a.placements})).sort((a,b)=>a.item_id.localeCompare(b.item_id)),
      changed_revision_ids:m.contents.map(x=>x.revision_id).sort(),validation_revision_ids:revisions,carried_validation:carried,
      new_topic_revision_ids:m.topics.map(t=>t.revision_id).sort(),
      coverage:coverage.map(x=>({...x,needs_more_questions:x.topic_revision_id!==null && x.questions<20})),
      grounding:content.every(x=>x.sources?.every((s:any)=>s.checksum_kind==='excerpt_utf8_sha256' && typeof s.excerpt==='string' && sha(s.excerpt)===s.checksum))};
  }
  async preview(token: string, id: string): Promise<ValidationPacket> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read'); const b=await this.batch(c,key,id);
      requireCondition(b.status!=='published','BATCH_ALREADY_PUBLISHED');
      await c.query('SAVEPOINT candidate');
      const packet=await this.materialize(c,key,b);
      await c.query('ROLLBACK TO SAVEPOINT candidate');
      return packet;
    });
  }
  async prepare(token: string, subject: string, title: string, rationale: string): Promise<unknown> {
    return transaction(this.pool,async c=>{
      await this.auth(c,token,'stage',subject);
      const head=(await c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[subject])).rows[0];
      requireCondition(head,'NOT_FOUND');
      const nodes=(await c.query(`SELECT id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1 ORDER BY position,id`,[head.release_id])).rows;
      return {subject_id:subject,expected_release_id:head.release_id,release_id:randomUUID(),title,rationale,
        topics:[],nodes,sources:[],contents:[],adoptions:[]};
    });
  }
  async prepareRevision(token: string, revision: string): Promise<unknown> {
    const inspected=await this.content(token,revision) as any;
    const x=inspected.content;
    return transaction(this.pool,async c=>{
      await this.auth(c,token,'read');
      const head=(await c.query('SELECT revision_id FROM study.library_bindings WHERE item_id=$1 AND valid_to_seq IS NULL',[x.item_id])).rows[0];
      requireCondition(head?.revision_id===revision,'LIBRARY_HEAD_CONFLICT');
      return {id:x.item_id,revision_id:randomUUID(),kind:x.kind,origin:x.origin,
        ...(x.source_identity?{source_identity:x.source_identity}:{}),expected_library_revision_id:revision,
        payload:x.payload,family_id:x.family_id,author_label:x.author_label,generation_metadata:x.generation_metadata,
        alignments:inspected.alignments.map((a:any)=>({topic_revision_id:a.topic_revision_id,role:a.role,objective_keys:a.objective_keys})),
        sources:inspected.sources.map((s:any)=>({source_revision_id:s.id,locator:s.content_locator})),placements:[]};
    });
  }
  async taxonomy(token: string, release?: string, parent?: string, cursor?: string, limit=500): Promise<unknown> {
    requireCondition(Number.isInteger(limit)&&limit>=1&&limit<=500,'INVALID_QUERY');
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'read');
      const page=cursor?this.decodeCursor(cursor):null;
      if(page) requireCondition(page.kind==='taxonomy'&&page.key_id===key.id&&page.parent_id===(parent??null)
        &&(!release||release===page.release_id)&&page.expires>Date.now()
        &&uuid.safeParse(page.release_id).success&&uuid.safeParse(page.last_id).success&&Number.isInteger(page.last_position),'CURSOR_SCOPE_MISMATCH');
      const r=(await c.query(`SELECT id,title,revision_no FROM study.taxonomy_releases WHERE status='published'
        AND ($1::uuid IS NULL OR id=$1) ORDER BY revision_no DESC LIMIT 1`,[page?.release_id??release??null])).rows[0];
      requireCondition(r,'NOT_FOUND');
      if(parent)requireCondition((await c.query('SELECT 1 FROM study.taxonomy_nodes WHERE release_id=$1 AND id=$2',[r.id,parent])).rowCount,'NOT_FOUND');
      const rows=(await c.query(`SELECT id,parent_id,slug,title,position FROM study.taxonomy_nodes
        WHERE release_id=$1 AND parent_id IS NOT DISTINCT FROM $2::uuid
        AND ($3::uuid IS NULL OR (position,id)>($4::integer,$3::uuid)) ORDER BY position,id LIMIT $5`,
        [r.id,parent??null,page?.last_id??null,page?.last_position??null,limit+1])).rows;
      const nodes=rows.slice(0,limit),last=nodes[nodes.length-1];
      const next=rows.length>limit?this.cursor({kind:'taxonomy',key_id:key.id,parent_id:parent??null,release_id:r.id,
        expires:Date.now()+900000,last_id:last.id,last_position:last.position}):null;
      return {release:r,nodes,next_cursor:next};
    });
  }
  async validate(token: string, id: string): Promise<unknown> {
    const packet=await this.preview(token,id); const packetHash=digest(packet);
    requireCondition(packet.validation_revision_ids.length<=100,'VALIDATION_TOO_LARGE_SPLIT_BATCH');
    requireCondition(this.validator.mode==='local_test' || packet.grounding,'SOURCE_EXCERPTS_REQUIRED');
    requireCondition(this.validator.mode==='local_test' || packet.carried_validation.every(x=>x.validation_mode==='semantic' || (this.validator.mode==='local_review' && x.validation_mode==='local_review')), 'UNVALIDATED_CARRIED_CONTENT');
    const job=await transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'validate',packet.subject_id); await this.developmentAuthority(c,token,packet.subject_id); const b=await this.batch(c,key,id,true);
      requireCondition(b.version===packet.batch_version && b.status!=='published','BATCH_CONFLICT');
      requireCondition(!(await c.query("SELECT 1 FROM study.validation_jobs WHERE batch_id=$1 AND status='inflight'",[id])).rowCount,'VALIDATION_IN_PROGRESS');
      requireCondition(!(await c.query("SELECT 1 FROM study.validation_jobs WHERE batch_id=$1 AND status='unknown'",[id])).rowCount,'VALIDATION_OUTCOME_UNKNOWN');
      // Update the common budget row: concurrent repeatable-read snapshots conflict safely.
      const cap=(await c.query(`UPDATE study.validation_budget SET monthly_limit_microusd=monthly_limit_microusd WHERE singleton
        RETURNING monthly_limit_microusd`)).rows[0].monthly_limit_microusd;
      const month=(await c.query("SELECT date_trunc('month',now() AT TIME ZONE 'UTC')::date AS month")).rows[0].month;
      const used=Number((await c.query(`SELECT coalesce(sum(CASE WHEN status='settled' THEN actual_microusd ELSE reserved_microusd END),0) AS used
        FROM study.validation_jobs WHERE month_utc=$1 OR status IN ('inflight','unknown')`,[month])).rows[0].used);
      const reserved=this.validator.reserveMicrousd(packet);
      requireCondition(Number.isSafeInteger(reserved) && reserved>=0 && used+reserved<=Number(cap),'VALIDATION_BUDGET_EXHAUSTED');
      return (await c.query(`INSERT INTO study.validation_jobs(batch_id,batch_version,packet_hash,provider,model,month_utc,reserved_microusd,status)
        VALUES($1,$2,$3,$4,$5,$6,$7,'inflight') RETURNING id`,[id,b.version,packetHash,this.validator.provider,this.validator.model,month,reserved])).rows[0].id as string;
    });
    // No transaction/locks remain open while a provider runs. No automatic API retry.
    let outcome;
    try { outcome=await this.validator.validate(packet); }
    catch {
      await transaction(this.pool,async c=>{await c.query("UPDATE study.validation_jobs SET status='unknown',finished_at=now() WHERE id=$1 AND status='inflight'",[job]);});
      throw new EditorialError('VALIDATOR_UNAVAILABLE_RESERVATION_HELD');
    }
    return transaction(this.pool,async c=>{
      const parsed=validationResultSchema.safeParse(outcome.result);
      const usage=outcome.costMicrousd;
      const held=(await c.query('SELECT reserved_microusd,status FROM study.validation_jobs WHERE id=$1 FOR UPDATE',[job])).rows[0];
      if(held.status!=='inflight') return {status:'already_reconciled',job_id:job};
      const reserved=Number(held.reserved_microusd);
      const knownCost=Number.isSafeInteger(usage) && usage>=0 && usage<=reserved;
      await c.query(`UPDATE study.validation_jobs SET status=$2,actual_microusd=$3,finished_at=now() WHERE id=$1`,
        [job,knownCost?'settled':'unknown',knownCost?usage:null]);
      // Budget reconciliation commits even if the key was revoked or batch changed during validation.
      const keyRow=(await c.query(`SELECT id,subject_ids,capabilities FROM study.editorial_keys WHERE secret_hash=$1
        AND revoked_at IS NULL AND expires_at>now() FOR SHARE`,[sha(token)])).rows[0] as Key|undefined;
      if(!keyRow || !keyRow.capabilities.includes('validate') || !keyRow.subject_ids.includes(packet.subject_id))
        return {status:'authorization_changed',job_id:job};
      await this.developmentAuthority(c,token,packet.subject_id);
      const b=await this.batch(c,keyRow,id,true);
      if(b.version!==packet.batch_version || b.status==='published') return {status:'stale',job_id:job};
      const result=parsed.success?parsed.data:{decision:'uncertain' as const,items:[],topics:[],reason:'Malformed provider response'};
      const itemIds=result.items.map(i=>i.revision_id).sort();
      const topicIds=result.topics.map(i=>i.revision_id).sort();
      let pass=result.decision==='pass' && knownCost && digest(itemIds)===digest(packet.validation_revision_ids)
        && digest(topicIds)===digest(packet.new_topic_revision_ids) && result.items.every(i=>i.decision==='pass') && result.topics.every(i=>i.decision==='pass');
      for(const item of result.items) {
        const source=packet.content.find(x=>x.revision_id===item.revision_id);
        if(source?.kind==='question') pass=pass && digest(item.answer)===digest(source.payload.format==='CE'
          ? {correct_boolean:source.payload.correct_boolean}:{correct_option_id:source.payload.correct_option_id});
      }
      const decision=pass?'pass':result.decision==='fail'?'fail':'uncertain';
      const receipt=(await c.query(`INSERT INTO study.editorial_receipts(batch_id,batch_version,packet_hash,provider,model,policy_version,mode,decision,results,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+interval '24 hours') RETURNING id`,
        [id,b.version,packetHash,this.validator.provider,this.validator.model,POLICY,this.validator.mode,decision,result])).rows[0].id;
      await c.query(`UPDATE study.editorial_batches SET receipt_id=$2,status=$3,updated_at=now() WHERE id=$1`,[id,receipt,pass?'validated':'staged']);
      return {receipt_id:receipt,decision,mode:this.validator.mode,provider:this.validator.provider,model:this.validator.model,job_id:job};
    });
  }
  async publish(token: string, id: string, version: number): Promise<unknown> {
    return transaction(this.pool,async c=>{
      const key=await this.auth(c,token,'publish'); const b=await this.batch(c,key,id,true);
      await this.developmentAuthority(c,token,b.subject_id);
      requireCondition(b.version===version,'BATCH_CONFLICT');
      if(b.status==='published') return b.result; // Recover exact committed result.
      requireCondition(b.status==='validated' && b.receipt_id,'VALIDATION_REQUIRED');
      const receipt=(await c.query(`SELECT * FROM study.editorial_receipts WHERE id=$1 AND expires_at>now()`,[b.receipt_id])).rows[0];
      requireCondition(receipt && receipt.batch_id===id && receipt.batch_version===version && receipt.decision==='pass'
        && receipt.policy_version===POLICY && receipt.provider===this.validator.provider && receipt.model===this.validator.model,'VALIDATION_RECEIPT_STALE');
      requireCondition(receipt.mode==='semantic' || (receipt.mode==='local_test' && this.allowLocalTest && this.validator.mode==='local_test') || (receipt.mode==='local_review' && this.allowLocalReview && this.validator.mode==='local_review'), 'TEST_RECEIPT_NOT_SEMANTIC');
      const packet=await this.materialize(c,key,b,true);
      requireCondition(digest(packet)===receipt.packet_hash,'VALIDATION_RECEIPT_STALE');
      for(const x of b.manifest.contents) await c.query(`INSERT INTO study.editorial_publication_modes(revision_id,batch_id,mode,receipt_id) VALUES($1,$2,$3,$4)`,
        [x.revision_id,id,receipt.mode,receipt.id]);
      await c.query('UPDATE study.subject_heads SET release_id=$2 WHERE subject_id=$1',[b.subject_id,b.manifest.release_id]);
      const seq=(await c.query("SELECT study._advance_clock('editorial.batch',$1) AS seq",[id])).rows[0].seq;
      const result={batch_id:id,release_id:b.manifest.release_id,subject_id:b.subject_id,catalog_seq:seq,
        revision_ids:b.manifest.contents.map(x=>x.revision_id),mode:receipt.mode,coverage:packet.coverage};
      await c.query(`UPDATE study.editorial_batches SET status='published',result=$2,updated_at=now() WHERE id=$1`,[id,result]);
      await c.query(`INSERT INTO study.editorial_outbox(catalog_seq,event_kind,entity_id,payload) VALUES($1,'coverage.changed',$2,$3)`,
        [seq,id,{subject_id:b.subject_id,release_id:b.manifest.release_id,needs_more_questions:packet.coverage.filter(x=>x.needs_more_questions)}]);
      return result;
    });
  }
}
