import {randomUUID} from 'node:crypto';
import {ACCEPTANCE_INDEX_CAMPAIGN,CGU_INDEX_ARTIFACTS,parseCguIndexArguments,assertCguIndexOutputVacant,assertCguIndexTarget,assertCguIndexCandidateRelease,assertCguIndexContentUnchanged} from '../src/services/studies/index-campaign-contracts';

describe('CGU incremental index campaign guards (offline)',()=>{
  const release=randomUUID();
  const options=()=>parseCguIndexArguments(['--execute-local-index','--campaign='+ACCEPTANCE_INDEX_CAMPAIGN,'--expected-release='+release]);
  test('historical invocation keeps its original default directory',()=>{
    expect(parseCguIndexArguments(['--execute-local-index'])).toEqual({relativeDirectory:'supabase/study-content/cgu-design-index-20261014'});
  });
  test('explicit paired flags select a separate acceptance index directory in either order',()=>{
    expect(options()).toEqual({campaign:ACCEPTANCE_INDEX_CAMPAIGN,expectedRelease:release,relativeDirectory:'supabase/study-content/cgu-acceptance-20261015/index'});
    expect(parseCguIndexArguments(['--execute-local-index','--expected-release='+release,'--campaign='+ACCEPTANCE_INDEX_CAMPAIGN])).toEqual(options());
  });
  test.each([[],['--campaign='+ACCEPTANCE_INDEX_CAMPAIGN],['--execute-local-index','--campaign='+ACCEPTANCE_INDEX_CAMPAIGN],['--execute-local-index','--expected-release='+release],['--execute-local-index','--campaign='+ACCEPTANCE_INDEX_CAMPAIGN,'--campaign='+ACCEPTANCE_INDEX_CAMPAIGN],['--execute-local-index','--expected-release='+release,'--expected-release='+release]].map(args=>({args})))('missing authorization, unpaired or duplicate flags are refused: $args',({args})=>{
    expect(()=>parseCguIndexArguments(args)).toThrow();
  });
  test.each(['another-campaign','../cgu-design-index-20261014','cgu-acceptance-20261015/../../cgu-design-index-20261014','/private/tmp/other','cgu-acceptance-20261015%2F..'])('unknown/traversal campaign refused: %s',(campaign)=>{
    expect(()=>parseCguIndexArguments(['--execute-local-index','--campaign='+campaign,'--expected-release='+release])).toThrow('INVALID_INDEX_CAMPAIGN');
  });
  test('malformed expected release never becomes a target pin',()=>{
    expect(()=>parseCguIndexArguments(['--execute-local-index','--campaign='+ACCEPTANCE_INDEX_CAMPAIGN,'--expected-release=not-a-uuid'])).toThrow('INVALID_EXPECTED_INDEX_RELEASE');
  });
  test('stale head blocks before dispatch and candidate final release must match',()=>{
    expect(()=>assertCguIndexTarget(release,options())).not.toThrow();
    expect(()=>assertCguIndexTarget(randomUUID(),options())).toThrow('EXPECTED_INDEX_HEAD_CHANGED');
    expect(()=>assertCguIndexCandidateRelease(release,randomUUID())).toThrow('CANDIDATE_FINAL_INDEX_RELEASE_CHANGED');
  });
  test.each([...CGU_INDEX_ARTIFACTS])('existing %s evidence cannot be overwritten',(name)=>{
    expect(()=>assertCguIndexOutputVacant(new Set([name]))).toThrow('INDEX_EVIDENCE_ALREADY_EXISTS');
  });
  test('empty output is admitted and unrelated files do not authorize evidence replacement',()=>{
    expect(()=>assertCguIndexOutputVacant(new Set())).not.toThrow();
    expect(()=>assertCguIndexOutputVacant(new Set(['README.md']))).not.toThrow();
  });
  test('provider guard also rejects content drift at same head',()=>{
    const before={release_id:release,adoptions_hash:'adoptions-before',original_head_hash:'original'};
    expect(()=>assertCguIndexContentUnchanged(before,{...before,adoptions_hash:'changed'})).toThrow('CONTENT_CHANGED_DURING_INDEX');
    expect(()=>assertCguIndexContentUnchanged(before,{...before,original_head_hash:'changed'})).toThrow('CONTENT_CHANGED_DURING_INDEX');
  });
});
