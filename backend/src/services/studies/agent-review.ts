import fs from 'node:fs';
import path from 'node:path';
import { EditorialError, digest, parseManifest, requireCondition, sha } from './contracts';
import { ValidationPacket, Validator } from './validator';

export type ReviewProfile =
  | {kind: 'sol-legacy'; provider: 'offline-agent-artifact'; model: 'gpt-6.1-sol'}
  | {kind: 'claude-code-subagent'; provider: 'claude-code-subagent'; model: string};
export const SOL_LEGACY_PROFILE: ReviewProfile = {kind: 'sol-legacy', provider: 'offline-agent-artifact', model: 'gpt-6.1-sol'};
const SOL_MODEL = 'gpt-6.1-sol';
const SOL_METADATA_KEYS = ['agent_review', 'author_file_sha256', 'independent_review_sha256', 'historical_agent_review',
  'historical_author_file_sha256', 'acceptance_campaign'];
/** Strings equal to the Sol model id anywhere in a value (exact match, never substring). */
function hasSolString(value: unknown): boolean {
  if (typeof value === 'string') return value === SOL_MODEL;
  if (Array.isArray(value)) return value.some(hasSolString);
  if (value && typeof value === 'object') return Object.values(value).some(hasSolString);
  return false;
}
function claudeFailureCode(error: unknown): string {
  if (error instanceof EditorialError) return error.code;
  if (error instanceof SyntaxError) return 'REVIEW_JSON_INVALID';
  if ((error as any)?.code === 'ENOENT' || (error as any)?.code === 'EISDIR' || (error as any)?.code === 'EACCES') return 'REVIEW_FILE_UNREADABLE';
  return 'REVIEW_UNEXPECTED_ERROR';
}

/** Replays offline reviewer evidence (Sol history or Claude Code subagent). Never makes a provider request or claims semantic validation. */
export class AgentReviewValidator implements Validator {
  readonly provider: string;
  readonly model: string;
  readonly mode = 'local_review' as const;
  private readonly profile: ReviewProfile;
  constructor(private readonly authorRoot: string, private readonly approvalPath: string, profile: ReviewProfile = SOL_LEGACY_PROFILE) {
    this.profile = profile;
    this.provider = profile.provider;
    this.model = profile.model;
  }
  reserveMicrousd(): number { return 0; }
  private artifact(): any {
    const value = JSON.parse(fs.readFileSync(this.approvalPath, 'utf8'));
    if (this.profile.kind === 'claude-code-subagent') {
      requireCondition(value && typeof value === 'object' && value.schema_version === 3 && !('model' in value), 'REVIEW_PROFILE_MISMATCH');
      requireCondition(value.overall === 'pass'
        && value.evidence_class === 'independent_agent_review_not_API_semantic_receipt'
        && Array.isArray(value.manifests), 'REVIEW_PLAN_NOT_APPROVED');
      return value;
    }
    requireCondition(value.model === this.model && value.overall === 'pass'
      && value.evidence_class === 'independent_agent_review_not_API_semantic_receipt'
      && Array.isArray(value.manifests), 'REVIEW_PLAN_NOT_APPROVED');
    return value;
  }
  async validate(packet: ValidationPacket): Promise<{result: unknown; costMicrousd: number}> {
    if (this.profile.kind === 'claude-code-subagent') {
      // The Claude profile never throws: any failure is a `fail` receipt so the batch stays staged and revalidable.
      try { return this.claude(packet); } catch (error) {
        return {costMicrousd: 0, result: {decision: 'fail', reason: 'ARTIFACT_MISMATCH:' + claudeFailureCode(error), items: [], topics: []}};
      }
    }
    const artifact = this.artifact();
    if(artifact.manifests.some((m:any)=>m.manifest_hash===packet.manifest_hash&&m.packet_hash))return this.detailed(packet,artifact);
    const approval = artifact.manifests.find((m: any) => m.manifest_hash === packet.manifest_hash);
    requireCondition(approval && approval.subject_id === packet.subject_id
      && approval.expected_release_id === packet.expected_release_id
      && approval.release_id === packet.release_id, 'REVIEW_MANIFEST_NOT_APPROVED');
    const manifestRaw = fs.readFileSync(path.resolve(path.dirname(this.approvalPath), approval.file), 'utf8');
    const manifest = parseManifest(JSON.parse(manifestRaw));
    requireCondition(digest(manifest) === packet.manifest_hash, 'REVIEW_MANIFEST_CHANGED');
    requireCondition(!manifest.taxonomy_extension, 'REVIEW_TAXONOMY_NOT_APPROVED');
    requireCondition(packet.validation_revision_ids.length === new Set(packet.validation_revision_ids).size,
      'REVIEW_DUPLICATE_TARGET');
    const sorted = (rows: unknown[]) => rows.map(digest).sort();
    requireCondition(digest(packet.nodes) === digest(manifest.nodes)
      && digest(packet.changed_revision_ids) === digest(manifest.contents.map(c => c.revision_id).sort())
      && digest(packet.validation_revision_ids) === digest(packet.changed_revision_ids), 'REVIEW_MAPPING_CHANGED');
    const items = [];
    for (const revision of packet.validation_revision_ids) {
      const content = packet.content.find(c => c.revision_id === revision);
      const entry = manifest.contents.find(c => c.revision_id === revision);
      requireCondition(content && entry && digest(entry.payload) === digest(content.payload)
        && digest(entry.generation_metadata) === digest(content.generation_metadata), 'REVIEW_UNAPPROVED_TARGET');
      requireCondition(content.kind === entry.kind && content.item_id === entry.id
        && content.family_id === entry.family_id && content.origin === entry.origin
        && digest(sorted(content.alignments.map((a: any) => ({topic_revision_id:a.topic_revision_id,role:a.role,objective_keys:a.objective_keys})))) === digest(sorted(entry.alignments))
        && digest(sorted(content.sources.map((s: any) => ({source_revision_id:s.revision_id,locator:s.content_locator})))) === digest(sorted(entry.sources)), 'REVIEW_MAPPING_CHANGED');
      requireCondition(content.sources.length > 0 && content.sources.every((s: any) => {
        const approvedSource = manifest.sources.find(a => a.revision_id === s.revision_id);
        return s.checksum_kind === 'excerpt_utf8_sha256' && typeof s.excerpt === 'string'
          && sha(s.excerpt) === s.checksum && (!approvedSource || approvedSource.excerpt === s.excerpt);
      }), 'REVIEW_SOURCE_BYTES_CHANGED');
      const adoption = packet.adoptions.find(a => a.item_id === entry.id);
      requireCondition(adoption && adoption.revision_id === entry.revision_id
        && digest(sorted(adoption.placements)) === digest(sorted(entry.placements)), 'REVIEW_PLACEMENT_CHANGED');
      const key = content.generation_metadata.syllabus_key;
      requireCondition(typeof key === 'string' && /^[a-z]+-\d+-\d+$/.test(key), 'REVIEW_INVALID_TOPIC_KEY');
      const pinned = artifact.authors.find((a: any) => a.key === key);
      requireCondition(pinned, 'REVIEW_AUTHOR_NOT_PINNED');
      const raw = fs.readFileSync(path.resolve(this.authorRoot, pinned.author_file), 'utf8');
      const reviewRaw = fs.readFileSync(path.resolve(this.authorRoot, 'sol-reviews', key + '.json'), 'utf8');
      requireCondition(sha(raw) === pinned.author_sha256 && sha(reviewRaw) === pinned.review_sha256
        && sha(raw) === content.generation_metadata.author_file_sha256, 'REVIEW_ARTIFACT_CHANGED');
      const author = JSON.parse(raw), review = JSON.parse(reviewRaw);
      requireCondition(review.model === this.model && review.overall === 'pass'
        && review.reviewed_file_sha256 === sha(raw) && (review.theory_decision?.decision === 'pass' || (typeof review.theory_decision === 'string' && /^pass(?:$|:)/.test(review.theory_decision)))
        && review.question_records.length === author.questions.length
        && review.question_records.every((q: any, i: number) => q.index === i + 1 && q.decision === 'pass'
          && q.independent_answer === author.questions[i].payload.correct_option_id
          && (!q.reviewed_stem || q.reviewed_stem === author.questions[i].payload.stem)
          && (!q.family_label || q.family_label === author.questions[i].family_label)), 'REVIEW_NOT_CURRENT');
      let answer = null;
      if (content.kind === 'question') {
        const ordinal = content.generation_metadata.source_question_ordinal;
        requireCondition(Number.isInteger(ordinal) && ordinal >= 1 && ordinal <= author.questions.length, 'REVIEW_ORDINAL_REQUIRED');
        const expected = {...author.questions[ordinal - 1].payload};
        if (expected.format === 'CE') { expected.correct_boolean = expected.correct_option_id === 'C'; delete expected.correct_option_id; delete expected.distractor_explanations; }
        requireCondition(digest(expected) === digest(content.payload), 'REVIEW_PAYLOAD_CHANGED');
        const independent = review.question_records[ordinal - 1].independent_answer;
        answer = expected.format === 'CE' ? {correct_boolean: independent === 'C'} : {correct_option_id: independent};
      } else requireCondition(digest(author.theory) === digest(content.payload), 'REVIEW_THEORY_CHANGED');
      items.push({revision_id: revision, decision: 'pass', answer,
        reason: 'Hash-pinned independent Sol review and separately reviewed manifest mapping replayed for local development only.'});
    }
    requireCondition(digest(packet.new_topic_revision_ids) === digest(manifest.topics.map(t => t.revision_id).sort()), 'REVIEW_TOPIC_SET_CHANGED');
    for(const topic of manifest.topics) {
      const observed = packet.topics.find(t => t.id === topic.revision_id);
      requireCondition(observed && observed.topic_id === topic.id
        && ['title','scope','objectives','exclusions','depth','normative_context'].every(field => digest(observed[field]) === digest((topic as any)[field]))
        && observed.classifications.some((c: any) => c.taxonomy_release_id === topic.taxonomy_release_id && c.category_id === topic.category_id), 'REVIEW_TOPIC_CONTRACT_CHANGED');
    }
    return {costMicrousd: 0, result: {decision: 'pass', reason: 'Offline agent review artifact replay; Claude semantic API validation remains pending.', items,
      topics: packet.new_topic_revision_ids.map(revision_id => ({revision_id, decision: 'pass', reason: 'Exact topic contract included in separate Sol-approved manifest.'}))}};
  }
  private claude(packet: ValidationPacket): {result: unknown; costMicrousd: number} {
    const profile = this.profile;
    const artifact = this.artifact();
    const entries = artifact.manifests.filter((m: any) => m.manifest_hash === packet.manifest_hash);
    requireCondition(entries.length > 0, 'REVIEW_MANIFEST_NOT_APPROVED');
    requireCondition(entries.length === 1, 'REVIEW_MANIFEST_AMBIGUOUS');
    const entry = entries[0];
    requireCondition(typeof entry.packet_hash === 'string' && entry.packet_hash.length > 0, 'REVIEW_PACKET_HASH_REQUIRED');
    const base = path.dirname(this.approvalPath);
    const reviewer = entry.reviewer;
    requireCondition(reviewer && typeof reviewer === 'object' && !Array.isArray(reviewer)
      && reviewer.validator === 'claude-code-subagent'
      && typeof reviewer.model_self_reported === 'string' && reviewer.model_self_reported === profile.model
      && reviewer.model_self_reported !== 'unknown'
      && [reviewer.validator, reviewer.model_self_reported, reviewer.model_requested].every((v: unknown) => v !== SOL_MODEL),
      'REVIEW_PROFILE_MISMATCH');
    const rubricRaw = fs.readFileSync(path.resolve(base, String(reviewer.rubric_file)), 'utf8');
    requireCondition(sha(rubricRaw) === reviewer.rubric_sha256, 'REVIEW_RUBRIC_MISMATCH');
    requireCondition(typeof entry.raw_output_file === 'string' && typeof entry.review_file === 'string', 'REVIEW_ARTIFACT_CHANGED');
    const rawText = fs.readFileSync(path.resolve(base, entry.raw_output_file), 'utf8');
    requireCondition(sha(rawText) === entry.raw_output_sha256, 'REVIEW_RAW_MISMATCH');
    const raw = JSON.parse(rawText);
    requireCondition(raw && typeof raw === 'object' && raw.self_reported_model === reviewer.model_self_reported
      && (!('model' in raw) || raw.model !== SOL_MODEL), 'REVIEW_PROFILE_MISMATCH');
    const project = (rows: any[]) => digest(rows.map(r => ({revision_id: r.revision_id, decision: r.decision, reviewed_packet_content_hash: r.reviewed_packet_content_hash}))
      .sort((a, b) => String(a.revision_id).localeCompare(String(b.revision_id))));
    requireCondition(raw.packet_hash === entry.packet_hash && raw.manifest_hash === entry.manifest_hash
      && Array.isArray(raw.revision_outcomes) && Array.isArray(entry.revision_outcomes)
      && project(raw.revision_outcomes) === project(entry.revision_outcomes), 'REVIEW_RAW_MISMATCH');
    return this.detailed(packet, artifact, true);
  }
  private detailed(packet:ValidationPacket,artifact:any,claude=false):{result:unknown;costMicrousd:number}{
    const approved=artifact.manifests.find((m:any)=>m.manifest_hash===packet.manifest_hash);
    requireCondition(approved&&approved.packet_hash===digest(packet)&&approved.subject_id===packet.subject_id&&approved.expected_release_id===packet.expected_release_id&&approved.release_id===packet.release_id,'REVIEW_PACKET_NOT_APPROVED');
    const file=path.resolve(path.dirname(this.approvalPath),approved.file);
    const manifest=parseManifest(JSON.parse(fs.readFileSync(file,'utf8')));
    requireCondition(digest(manifest)===packet.manifest_hash,'REVIEW_MANIFEST_CHANGED');
    requireCondition(new Set(packet.validation_revision_ids).size===packet.validation_revision_ids.length&&digest([...packet.validation_revision_ids].sort())===digest(manifest.contents.map(c=>c.revision_id).sort()),'REVIEW_UNAPPROVED_TARGET');
    if(claude){
      // Sol provenance must have been rewritten in the active part of every target (top-level keys / exact strings only).
      for(const revision of packet.validation_revision_ids){
        const content=packet.content.find(c=>c.revision_id===revision),entry=manifest.contents.find(c=>c.revision_id===revision);
        for(const target of [content,entry]){
          const meta=target?.generation_metadata;
          requireCondition(target&&meta&&typeof meta==='object'&&!Array.isArray(meta),'REVIEW_UNAPPROVED_TARGET');
          const {prior_revision:_prior,...active}=meta as Record<string,unknown>;
          const label=String(target.author_label??'');
          requireCondition(!SOL_METADATA_KEYS.some(k=>Object.prototype.hasOwnProperty.call(meta,k))&&!hasSolString(active)
            &&!label.startsWith('Sol ')&&!label.includes(SOL_MODEL),'REVIEW_PROFILE_MISMATCH');
        }
        requireCondition(content?.kind!=='theory'||approved.revision_outcomes.find((r:any)=>r.revision_id===revision)?.answer===null,'REVIEW_ANSWER_CHANGED');
      }
    }
    const reportRaw=fs.readFileSync(path.resolve(path.dirname(this.approvalPath),claude?approved.review_file:(approved.review_file??artifact.review_file)),'utf8');
    requireCondition(sha(reportRaw)===(claude?approved.review_sha256:(approved.review_sha256??artifact.review_sha256)),'REVIEW_ARTIFACT_CHANGED');const report=JSON.parse(reportRaw);
    if(claude)requireCondition(report&&report.packet_hash===approved.packet_hash&&report.manifest_hash===approved.manifest_hash,'REVIEW_REPORT_REUSED');
    if(claude)requireCondition(digest(report.reviewer)===digest(approved.reviewer)&&(!('model' in report)||report.model!==SOL_MODEL),'REVIEW_PROFILE_MISMATCH');
    requireCondition((claude||report.model===this.model)&&report.blocking_issues_remaining===0&&report.totals.read_and_reviewed===packet.validation_revision_ids.length&&['pass','pass_with_documented_limits'].includes(report.outcome)&&Array.isArray(report.revision_outcomes)&&report.revision_outcomes.length===packet.validation_revision_ids.length&&new Set(report.revision_outcomes.map((r:any)=>r.revision_id)).size===packet.validation_revision_ids.length&&packet.validation_revision_ids.every(id=>report.revision_outcomes.some((r:any)=>r.revision_id===id&&r.outcome==='pass')),'REVIEW_NOT_CURRENT');
    const items=packet.validation_revision_ids.map(revision=>{
      const content=packet.content.find(c=>c.revision_id===revision);const result=approved.revision_outcomes.find((r:any)=>r.revision_id===revision);
      requireCondition(content&&result&&result.decision==='pass'&&result.reviewed_packet_content_hash===digest(content),'REVIEW_UNAPPROVED_TARGET');
      requireCondition(content.sources.length>0&&content.sources.every((s:any)=>s.checksum_kind==='excerpt_utf8_sha256'&&sha(s.excerpt)===s.checksum),'REVIEW_SOURCE_BYTES_CHANGED');
      const expected=content.kind==='theory'?null:content.payload.format==='CE'?{correct_boolean:content.payload.correct_boolean}:{correct_option_id:content.payload.correct_option_id};
      requireCondition(digest(result.answer)===digest(expected),'REVIEW_ANSWER_CHANGED');
      return {revision_id:revision,decision:'pass',answer:result.answer,reason:result.reason};
    });
    requireCondition(digest([...packet.new_topic_revision_ids].sort())===digest(manifest.topics.map(t=>t.revision_id).sort()),'REVIEW_TOPIC_SET_CHANGED');
    const topicReviews=approved.topic_outcomes??[];const reportTopics=report.topic_outcomes??[];
    requireCondition(reportTopics.length===packet.new_topic_revision_ids.length&&packet.new_topic_revision_ids.every(id=>reportTopics.some((r:any)=>r.revision_id===id&&r.outcome==='pass')),'REVIEW_TOPIC_SET_CHANGED');
    requireCondition(topicReviews.length===packet.new_topic_revision_ids.length&&new Set(topicReviews.map((r:any)=>r.revision_id)).size===packet.new_topic_revision_ids.length,'REVIEW_TOPIC_SET_CHANGED');
    const topics=packet.new_topic_revision_ids.map(revision=>{
      const observed=packet.topics.find(t=>t.id===revision),authored=manifest.topics.find(t=>t.revision_id===revision),review=topicReviews.find((r:any)=>r.revision_id===revision);
      requireCondition(observed&&authored&&review&&review.decision==='pass'&&review.reviewed_packet_topic_hash===digest(observed),'REVIEW_TOPIC_CONTRACT_CHANGED');
      requireCondition(observed.topic_id===authored.id&&['title','scope','objectives','exclusions','depth','normative_context'].every(f=>digest(observed[f])===digest((authored as any)[f]))&&observed.classifications.some((cl:any)=>cl.taxonomy_release_id===authored.taxonomy_release_id&&cl.category_id===authored.category_id),'REVIEW_TOPIC_CONTRACT_CHANGED');
      return {revision_id:revision,decision:'pass',reason:review.reason};
    });
    if(manifest.taxonomy_extension)requireCondition(approved.taxonomy_extension_hash===digest(manifest.taxonomy_extension)&&approved.taxonomy_decision==='pass'&&report.taxonomy_extension_hash===digest(manifest.taxonomy_extension)&&report.taxonomy_decision==='pass','REVIEW_TAXONOMY_NOT_APPROVED');
    const reason=claude?'Exact independently reviewed local packet and topic contracts; Claude Code subagent artifact replay (model '+this.model+'); not Claude API semantic validation.'
      :'Exact independently reviewed local packet and topic contracts; Claude API remains pending.';
    return {costMicrousd:0,result:{decision:'pass',reason,items,topics}};
  }

}
