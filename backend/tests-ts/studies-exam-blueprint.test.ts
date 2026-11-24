import {CGU_BLUEPRINT,selectCguPaper,scoreCguPaper,ExamCandidate} from '../src/services/studies/exam-blueprint';
function candidates():ExamCandidate[]{return CGU_BLUEPRINT.groups.flatMap(g=>g.node_ids.flatMap((node,n)=>Array.from({length:20},(_,i)=>({item_id:`${g.id}-${n}-${i}`,revision_id:`r-${g.id}-${n}-${i}`,family_id:`f-${g.id}-${n}-${i}`,evidence_hash:'proof',node_ids:[node],format:'CE'}))));}
describe('source-grounded full CGU objective rules',()=>{
 test('matches the owner-linked edital:170 CE,40/40/90,5hours,260 points and exact minima',()=>{
  expect(CGU_BLUEPRINT.total_items).toBe(170);expect(CGU_BLUEPRINT.duration_seconds).toBe(18000);
  expect(CGU_BLUEPRINT.groups.map(g=>[g.count,g.weight,g.minimum])).toEqual([[40,1,8],[40,1,12],[90,2,54]]);
  expect(CGU_BLUEPRINT.total_minimum).toBe(78);expect(CGU_BLUEPRINT.max_score).toBe(260);
  expect(CGU_BLUEPRINT.discursiva).toBe('deferred_by_owner');
 });
 test('selects only CE at exact group counts and never repeats correlated families across groups',()=>{
  const data=candidates();data.unshift({...data[0],item_id:'ineligible-MC',format:'ABCD'});
  const paper=selectCguPaper(data);expect(paper).toHaveLength(170);expect(paper.every(q=>q.format==='CE')).toBe(true);
  expect(new Set(paper.map(q=>q.family_id)).size).toBe(170);
  expect(CGU_BLUEPRINT.groups.map(g=>paper.filter(q=>q.section===g.id).length)).toEqual([40,40,90]);
  expect(paper.filter(q=>q.section==='basic').slice(0,34).map(q=>q.node_ids[0])).toEqual(CGU_BLUEPRINT.groups[0].node_ids);
 });
 test('refuses partial banks instead of silently filling basic/complementary from Infra',()=>{
  expect(()=>selectCguPaper(candidates().filter(q=>q.node_ids.some(n=>CGU_BLUEPRINT.groups[2].node_ids.includes(n))))).toThrow('INSUFFICIENT_FULL_EXAM_QUESTIONS');
 });
 test('negative weighted scoring, blanks and each independent cutoff are preserved',()=>{
  const paper=selectCguPaper(candidates());const rows=paper.map((q,i)=>({section:q.section!,weight:q.weight!,answer:i===0?null:true,correct:i===1?false:true}));
  const score=scoreCguPaper(rows,CGU_BLUEPRINT);expect(score.weighted_score).toBe(257);expect(score.unanswered).toBe(1);expect(score.objective_minima_met).toBe(true);
  const basicFail=paper.map(q=>({section:q.section!,weight:q.weight!,answer:true,correct:q.section!=='basic'}));
  const fail=scoreCguPaper(basicFail,CGU_BLUEPRINT);expect(fail.weighted_score).toBe(180);expect(fail.objective_minima_met).toBe(false);
  expect(fail.sections[0].score).toBe(-40);
 });
});
