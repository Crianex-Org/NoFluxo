import { digest, Manifest, parseManifest, POLICY, requireCondition } from './contracts';
import { ValidationPacket } from './validator';

export type AcceptanceAdoption = {item_id:string; revision_id:string; placements:unknown[]};
const sorted = <T extends {item_id:string}>(rows:T[]):T[] => [...rows].sort((a,b)=>a.item_id.localeCompare(b.item_id));
export const adoptionDigest = (rows:AcceptanceAdoption[]):string => digest(sorted(rows.map(({item_id,revision_id,placements})=>({item_id,revision_id,placements}))));

export function acceptanceContentDigest(content:any):string {
  const ordered=(rows:unknown[])=>rows.map(digest).sort();
  return digest({id:content.item_id??content.id,revision_id:content.revision_id,kind:content.kind,
    origin:content.origin,source_identity:content.source_identity??null,payload:content.payload,
    family_id:content.family_id,author_label:content.author_label,generation_metadata:content.generation_metadata,
    alignments:ordered(content.alignments.map((a:any)=>({topic_revision_id:a.topic_revision_id,role:a.role,objective_keys:a.objective_keys}))),
    sources:ordered(content.sources.map((s:any)=>({source_revision_id:s.source_revision_id??s.revision_id,locator:s.content_locator??s.locator})))});
}

/** A contextual rebase changes only the expected subject head. Authored bytes stay frozen. */
export function assertFrozenAcceptanceManifest(frozen:Manifest, rebased:Manifest):void {
  parseManifest(rebased); // Keep the existing schema, 100-target and 2MB boundaries.
  requireCondition(digest({...rebased,expected_release_id:frozen.expected_release_id})===digest(frozen),'FROZEN_CANDIDATE_CHANGED');
  requireCondition(!rebased.taxonomy_extension && rebased.topics.length===0 && rebased.adoptions.length===0,'REPLACEMENT_ONLY_CANDIDATE_REQUIRED');
  requireCondition(rebased.contents.length>0,'EMPTY_ACCEPTANCE_BATCH');
}

export function assertAcceptanceChainHead(actual:string, expected:string):void {
  requireCondition(actual===expected,'ACCEPTANCE_HEAD_CHANGED');
}

export function acceptanceAdoptions(before:AcceptanceAdoption[], manifest:Manifest):AcceptanceAdoption[] {
  const byItem=new Map(before.map(a=>[a.item_id,a]));
  requireCondition(byItem.size===before.length,'DUPLICATE_BASELINE_ITEM');
  for(const content of manifest.contents){
    const previous=byItem.get(content.id);
    requireCondition(previous && previous.revision_id===content.expected_library_revision_id,'REPLACEMENT_BASELINE_CHANGED');
    requireCondition(content.revision_id!==previous.revision_id,'NEW_REVISION_REQUIRED');
    requireCondition(digest(previous.placements)===digest(content.placements),'FROZEN_PLACEMENTS_CHANGED');
    byItem.set(content.id,{item_id:content.id,revision_id:content.revision_id,placements:content.placements});
  }
  return sorted([...byItem.values()]);
}

export function assertAcceptancePreview(before:AcceptanceAdoption[],manifest:Manifest,packet:ValidationPacket):void {
  const targets=manifest.contents.map(x=>x.revision_id).sort();
  requireCondition(targets.length<=100 && new Set(targets).size===targets.length
    && digest(packet.changed_revision_ids)===digest(targets)
    && digest(packet.validation_revision_ids)===digest(targets),'ACCEPTANCE_TARGET_SET_CHANGED');
  requireCondition(packet.subject_id===manifest.subject_id && packet.expected_release_id===manifest.expected_release_id
    && packet.release_id===manifest.release_id && packet.manifest_hash===digest(manifest),'ACCEPTANCE_PACKET_IDENTITY_CHANGED');
  requireCondition(digest(packet.nodes)===digest(manifest.nodes) && packet.new_topic_revision_ids.length===0,'ACCEPTANCE_TREE_CHANGED');
  requireCondition(packet.grounding && packet.content.length===targets.length,'ACCEPTANCE_GROUNDING_REQUIRED');
  requireCondition(packet.content.every(x=>{
    const frozen=manifest.contents.find(c=>c.revision_id===x.revision_id);
    return frozen && acceptanceContentDigest(x)===acceptanceContentDigest(frozen);
  }),'ACCEPTANCE_CONTENT_CHANGED');
  const expected=acceptanceAdoptions(before,manifest);
  requireCondition(packet.adoptions.length===before.length && adoptionDigest(packet.adoptions)===adoptionDigest(expected),'ACCEPTANCE_ADOPTIONS_CHANGED');
  const replaced=new Set(manifest.contents.map(x=>x.id));
  const carry=before.filter(x=>!replaced.has(x.item_id));
  requireCondition(adoptionDigest(packet.adoptions.filter(x=>!replaced.has(x.item_id)))===adoptionDigest(carry),'ACCEPTANCE_CARRY_CHANGED');
  const pairs=(rows:{item_id:string;revision_id:string}[])=>digest(sorted(rows.map(({item_id,revision_id})=>({item_id,revision_id}))));
  requireCondition(packet.carried_validation.length===carry.length && pairs(packet.carried_validation)===pairs(carry)
    && packet.carried_validation.every(x=>x.validation_mode==='local_review'||x.validation_mode==='semantic'),'ACCEPTANCE_CARRIED_RECEIPT_REQUIRED');
}

/** Metadata and revision identity are deliberately excluded, matching learner.ts SQL inputs.
 * This is a comparison projection, NOT a replacement implementation of study.hash_json.
 */
export function acceptanceLearningProjection(value:{payload:unknown;placements:unknown;alignments:unknown}):unknown {
  return {payload:value.payload,placements:value.placements,alignments:value.alignments};
}

/** Reuse only the exact current, unexpired offline receipt. Expired receipts need a
 * new service.validate after the same fresh packet review and unresolved-job guard.
 */
export function isReusableAcceptanceReceipt(receipt:any,expected:{receipt_id:string|null;batch_id:string;batch_version:number;packet_hash:string},nowMs=Date.now()):boolean {
  if(!receipt||!expected.receipt_id||!Number.isFinite(nowMs))return false;
  if(typeof receipt.expires_at!=='string'&&!(receipt.expires_at instanceof Date))return false;
  const expiry=new Date(receipt.expires_at).getTime();
  return Number.isFinite(expiry)&&expiry>nowMs&&receipt.id===expected.receipt_id&&receipt.batch_id===expected.batch_id
    &&receipt.batch_version===expected.batch_version&&receipt.packet_hash===expected.packet_hash&&receipt.policy_version===POLICY
    &&receipt.provider==='offline-agent-artifact'&&receipt.model==='gpt-6.1-sol'&&receipt.mode==='local_review'&&receipt.decision==='pass';
}

/** Global fingerprints retain every column/row, including account/session identity.
 * Hash raw rows BEFORE aggregation: million-row QA histories cannot be combined
 * into one raw jsonb value (PostgreSQL's aggregate buffer limit is1GiB).
 * Fixed UUID primary/composite keys and fixed64-hex hashes make lines unambiguous;
 * count and a version prefix are part of the SHA256 input, including empty tables.
 */
export const ACCEPTANCE_LEARNING_TABLES=['learner_attempts','learner_slots','learner_sessions','learner_cards','learner_theory_reads','exam_answers','exam_slots','exam_sessions'] as const;
export function acceptanceTableFingerprintSql(table:string,scope:'global'|'subject'='global'):string {
  const keys:Record<string,string>={
    taxonomy_releases:'t.id::text',taxonomy_nodes:'jsonb_build_array(t.release_id,t.id)::text',
    topic_classifications:'t.id::text',question_families:'t.id::text',
    learner_attempts:'t.id::text',learner_slots:'t.id::text',learner_sessions:'t.id::text',
    learner_cards:'jsonb_build_array(t.user_id,t.subject_id,t.item_id)::text',
    learner_theory_reads:'t.event_id::text',exam_answers:'t.event_id::text',
    exam_slots:'t.id::text',exam_sessions:'t.id::text',
  };
  requireCondition(Object.prototype.hasOwnProperty.call(keys,table),'INVALID_FINGERPRINT_TABLE');
  requireCondition(scope==='global'||scope==='subject','INVALID_FINGERPRINT_SCOPE');
  let filter='';
  if(scope==='subject'){
    const direct=['learner_sessions','learner_cards','learner_theory_reads','exam_sessions'];
    if(direct.includes(table))filter=' WHERE t.subject_id=$1';
    else if(['learner_attempts','learner_slots'].includes(table))filter=' WHERE EXISTS(SELECT 1 FROM study.learner_sessions owner WHERE owner.id=t.session_id AND owner.subject_id=$1)';
    else if(['exam_answers','exam_slots'].includes(table))filter=' WHERE EXISTS(SELECT 1 FROM study.exam_sessions owner WHERE owner.id=t.session_id AND owner.subject_id=$1)';
    else requireCondition(false,'SUBJECT_FINGERPRINT_TABLE_REQUIRED');
  }
  return `WITH fingerprint_rows AS MATERIALIZED (
    SELECT ${keys[table]} row_id,study.hash_json(to_jsonb(t)) row_hash FROM study.${table} t${filter}
  ) SELECT count(*)::int n,pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    'study-full-row-hash-v1:'||count(*)::text||E'\\n'||
    coalesce(string_agg(row_id||':'||row_hash,E'\\n' ORDER BY row_id,row_hash),''),'UTF8')),'hex') hash
    FROM fingerprint_rows`;
}
