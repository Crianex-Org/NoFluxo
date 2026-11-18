import {randomUUID} from 'node:crypto';
import {digest,Manifest,parseManifest} from '../src/services/studies/contracts';
import {ValidationPacket} from '../src/services/studies/validator';
import {acceptanceAdoptions,acceptanceLearningProjection,adoptionDigest,assertAcceptanceChainHead,assertAcceptancePreview,assertFrozenAcceptanceManifest} from '../src/services/studies/acceptance-contracts';

function fixture(){
  const subject=randomUUID(),head=randomUUID(),node=randomUUID(),topic=randomUUID(),source=randomUUID();
  const item=randomUUID(),revision=randomUUID(),carriedItem=randomUUID(),carriedRevision=randomUUID();
  const placements=[{node_id:node,purpose:'general' as const}];
  const manifest=parseManifest({subject_id:subject,expected_release_id:head,release_id:randomUUID(),title:'Frozen replacement',rationale:'Accepted correction',
    nodes:[{id:node,parent_id:null,title:'Topic',position:0,topic_revision_id:topic}],topics:[],sources:[],adoptions:[],
    contents:[{id:item,revision_id:randomUUID(),kind:'question',origin:'ai_generated',expected_library_revision_id:revision,
      payload:{format:'CE',stem:'A bounded claim.',correct_boolean:true,explanation:'A precise reason.',difficulty:1},family_id:randomUUID(),author_label:'Author',
      generation_metadata:{publication:'staged_for_review_only',provenance:'frozen'},
      alignments:[{topic_revision_id:topic,role:'primary',objective_keys:['one']},{topic_revision_id:topic,role:'assesses',objective_keys:['one']}],
      sources:[{source_revision_id:source,locator:'Section1'}],placements}]});
  const before=[{item_id:item,revision_id:revision,placements},{item_id:carriedItem,revision_id:carriedRevision,placements}];
  const c=manifest.contents[0];
  const packet:ValidationPacket={policy:'study-editorial-v1',batch_id:randomUUID(),batch_version:1,manifest_hash:digest(manifest),
    subject_id:subject,expected_release_id:head,release_id:manifest.release_id,topics:[],nodes:manifest.nodes,
    content:[{...c,item_id:c.id,sources:[{revision_id:source,content_locator:'Section1'}]}],
    adoptions:[{item_id:item,revision_id:c.revision_id,placements},before[1]],
    changed_revision_ids:[c.revision_id],validation_revision_ids:[c.revision_id],new_topic_revision_ids:[],coverage:[],grounding:true,
    carried_validation:[{item_id:carriedItem,revision_id:carriedRevision,validation_mode:'local_review'}]};
  return {manifest,before,packet};
}

describe('guarded CGU acceptance replacement contracts (offline; no database or provider)',()=>{
  test('replacement keeps total, replaces exact item, and carries the untouched revision',()=>{
    const {manifest,before,packet}=fixture();
    expect(()=>assertAcceptancePreview(before,manifest,packet)).not.toThrow();
    const expected=acceptanceAdoptions(before,manifest);
    expect(expected).toHaveLength(before.length);
    expect(expected.find(x=>x.item_id===manifest.contents[0].id)?.revision_id).toBe(manifest.contents[0].revision_id);
    expect(expected.find(x=>x.item_id===before[1].item_id)).toEqual(before[1]);
    expect(adoptionDigest(packet.adoptions)).toBe(adoptionDigest(expected));
  });
  test('changed carry fails even when total count remains correct',()=>{
    const {manifest,before,packet}=fixture();packet.adoptions[1]={...packet.adoptions[1],revision_id:randomUUID()};
    expect(()=>assertAcceptancePreview(before,manifest,packet)).toThrow('ACCEPTANCE_ADOPTIONS_CHANGED');
  });
  test('previous addition-style expectation cannot smuggle a new item into a replacement batch',()=>{
    const {manifest,before}=fixture();manifest.contents[0].id=randomUUID();
    expect(()=>acceptanceAdoptions(before,manifest)).toThrow('REPLACEMENT_BASELINE_CHANGED');
  });
  test('both subject-head drift and per-item library expectation drift fail closed',()=>{
    const {manifest,before}=fixture();
    expect(()=>assertAcceptanceChainHead(randomUUID(),manifest.expected_release_id)).toThrow('ACCEPTANCE_HEAD_CHANGED');
    manifest.contents[0].expected_library_revision_id=randomUUID();
    expect(()=>acceptanceAdoptions(before,manifest)).toThrow('REPLACEMENT_BASELINE_CHANGED');
  });
  test.each(['changed_revision_ids','validation_revision_ids'] as const)('wrong exact %s set fails, even at same count',(field)=>{
    const {manifest,before,packet}=fixture();packet[field]=[randomUUID()];
    expect(()=>assertAcceptancePreview(before,manifest,packet)).toThrow('ACCEPTANCE_TARGET_SET_CHANGED');
  });
  test('unchanged content unexpectedly revalidated is refused instead of weakening the100-target guard',()=>{
    const {manifest,before,packet}=fixture();packet.validation_revision_ids.push(before[1].revision_id);
    expect(()=>assertAcceptancePreview(before,manifest,packet)).toThrow('ACCEPTANCE_TARGET_SET_CHANGED');
  });
  test('structural/test receipt cannot serve as validated carry',()=>{
    const {manifest,before,packet}=fixture();packet.carried_validation[0].validation_mode='local_test';
    expect(()=>assertAcceptancePreview(before,manifest,packet)).toThrow('ACCEPTANCE_CARRIED_RECEIPT_REQUIRED');
  });
  test('contextual rebase allows only expected_release_id, preserving frozen source and metadata',()=>{
    const {manifest}=fixture(),rebased=structuredClone(manifest);rebased.expected_release_id=randomUUID();
    expect(()=>assertFrozenAcceptanceManifest(manifest,rebased)).not.toThrow();
    rebased.contents[0].sources[0].locator='Another section';
    expect(()=>assertFrozenAcceptanceManifest(manifest,rebased)).toThrow('FROZEN_CANDIDATE_CHANGED');
  });
  test('changed frozen captured source bytes fail before staging',()=>{
    const {manifest}=fixture();manifest.sources=[{id:randomUUID(),revision_id:randomUUID(),key:'new-source',title:'Captured reference',kind:'author_reference',excerpt:'Original bytes',locator:'Section1',rights_notes:'Authored synopsis'}];
    const changed=structuredClone(manifest);changed.sources[0].excerpt='Changed bytes';
    expect(()=>assertFrozenAcceptanceManifest(manifest,changed)).toThrow('FROZEN_CANDIDATE_CHANGED');
  });
  test('metadata-only revisions preserve learning inputs; changed explanation changes them',()=>{
    const {manifest}=fixture(),original=manifest.contents[0];
    const metadataOnly={...original,revision_id:randomUUID(),generation_metadata:{new_provenance:'separately reviewed'}};
    expect(digest(acceptanceLearningProjection(metadataOnly))).toBe(digest(acceptanceLearningProjection(original)));
    const payloadChanged={...metadataOnly,payload:{...original.payload,explanation:'Corrected reasoning'}};
    expect(digest(acceptanceLearningProjection(payloadChanged))).not.toBe(digest(acceptanceLearningProjection(original)));
  });
  test('materialized payload and metadata must still equal the frozen revision',()=>{
    const {manifest,before,packet}=fixture();packet.content[0].generation_metadata={provenance:'different'};
    expect(()=>assertAcceptancePreview(before,manifest,packet)).toThrow('ACCEPTANCE_CONTENT_CHANGED');
  });
  test('existing parser rejects101 contents and oversized payload without relaxing limits',()=>{
    const {manifest}=fixture();
    const tooMany={...manifest,contents:Array.from({length:101},()=>({...manifest.contents[0],id:randomUUID(),revision_id:randomUUID()}))};
    expect(()=>assertFrozenAcceptanceManifest(manifest,tooMany)).toThrow('INVALID_MANIFEST');
    const tooLarge:Manifest=structuredClone(manifest);tooLarge.contents[0].payload={text:'x'.repeat(2000001)};
    expect(()=>assertFrozenAcceptanceManifest(manifest,tooLarge)).toThrow('BATCH_TOO_LARGE');
  });
});
