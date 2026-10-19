import {requireCondition,uuid} from './contracts';

export const ACCEPTANCE_INDEX_CAMPAIGN='cgu-acceptance-20261015';
export const CGU_INDEX_ARTIFACTS=['index-before.json','index-progress.json','index-after.json','index-result.json'] as const;
export type CguIndexOptions={campaign?:typeof ACCEPTANCE_INDEX_CAMPAIGN;expectedRelease?:string;relativeDirectory:string};

/** Whitelisted campaign identifiers are never interpreted as arbitrary output paths. */
export function parseCguIndexArguments(args:string[]):CguIndexOptions {
  requireCondition(args[0]==='--execute-local-index','EXPLICIT_LOCAL_INDEX_REQUIRED');
  if(args.length===1)return {relativeDirectory:'supabase/study-content/cgu-design-index-20261014'};
  requireCondition(args.length===3,'PAIRED_CAMPAIGN_AND_RELEASE_REQUIRED');
  const campaigns=args.slice(1).filter(x=>x.startsWith('--campaign='));
  const releases=args.slice(1).filter(x=>x.startsWith('--expected-release='));
  requireCondition(campaigns.length===1&&releases.length===1,'PAIRED_CAMPAIGN_AND_RELEASE_REQUIRED');
  const campaign=campaigns[0].slice('--campaign='.length),expectedRelease=releases[0].slice('--expected-release='.length).toLowerCase();
  requireCondition(campaign===ACCEPTANCE_INDEX_CAMPAIGN,'INVALID_INDEX_CAMPAIGN');
  requireCondition(uuid.safeParse(expectedRelease).success,'INVALID_EXPECTED_INDEX_RELEASE');
  return {campaign,expectedRelease,relativeDirectory:'supabase/study-content/'+campaign+'/index'};
}

export function assertCguIndexOutputVacant(existing:ReadonlySet<string>):void {
  requireCondition(!CGU_INDEX_ARTIFACTS.some(name=>existing.has(name)),'INDEX_EVIDENCE_ALREADY_EXISTS');
}

export function assertCguIndexTarget(actualRelease:string,options:CguIndexOptions):void {
  requireCondition(!options.expectedRelease||actualRelease===options.expectedRelease,'EXPECTED_INDEX_HEAD_CHANGED');
}

export function assertCguIndexCandidateRelease(expectedRelease:string,candidateFinalRelease:string):void {
  requireCondition(uuid.safeParse(candidateFinalRelease).success&&candidateFinalRelease===expectedRelease,'CANDIDATE_FINAL_INDEX_RELEASE_CHANGED');
}

export function assertCguIndexContentUnchanged(before:{release_id:string;adoptions_hash:string;original_head_hash:string},after:{release_id:string;adoptions_hash:string;original_head_hash:string}):void {
  requireCondition(after.release_id===before.release_id&&after.adoptions_hash===before.adoptions_hash
    &&after.original_head_hash===before.original_head_hash,'CONTENT_CHANGED_DURING_INDEX');
}
