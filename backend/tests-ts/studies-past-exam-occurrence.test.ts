import {HistoricalRow,projectOccurrence,pastExamOccurrence} from '../src/services/studies/past-exam-occurrence';
const nodes=[{id:'root',parent_id:null,topic_revision_id:null},
 {id:'unit',parent_id:'root',topic_revision_id:null},
 {id:'a',parent_id:'unit',topic_revision_id:'topic-a'},
 {id:'alias',parent_id:'unit',topic_revision_id:'topic-a'},
 {id:'b',parent_id:'unit',topic_revision_id:'topic-b'},
 {id:'empty',parent_id:'root',topic_revision_id:'topic-empty'}];
const row=(patch:Partial<HistoricalRow>={}):HistoricalRow=>({paper_id:'paper-one',title:'PCPE 2016',organization:'PCPE',year:2016,board:'Cebraspe',
 relation:'related_concurso',coverage:'partial',expected_questions:70,coverage_note:'Selected reviewed sample',question_id:'q1',annulled:false,topic_revision_id:'topic-a',...patch});
describe('historical exam occurrence',()=>{
 test('question and paper sets deduplicate aliases, overlapping topics and repeated rows in parent rollups',()=>{
  const result=projectOccurrence(nodes,[row(),row(),row({topic_revision_id:'topic-b'}),row({question_id:'q2',topic_revision_id:'topic-b'}),row({paper_id:'paper-two',question_id:'q3',topic_revision_id:'topic-b'})]);
  const g=result.groups.related_concurso;
  expect(g.mapped_question_count).toBe(3);expect(g.nodes.root.question_count).toBe(3);
  expect(g.nodes.unit.question_count).toBe(3);expect(g.nodes.a.question_count).toBe(1);
  expect(g.nodes.a.percent).toBe(33.3);expect(g.nodes.b.exam_count).toBe(2);
  expect(g.nodes.a.by_exam).toEqual([{paper_id:'paper-one',question_count:1},{paper_id:'paper-two',question_count:0}]);
  expect(g.partial).toBe(true);expect(result.default_relation).toBe('related_concurso');
 });
 test('same-concurso statistics never include a related concurso; annulled questions never inflate the denominator',()=>{
  const r=projectOccurrence(nodes,[row(),row({relation:'same_concurso',question_id:'same'}),row({question_id:'annulled',annulled:true})]);
  expect(r.groups.same_concurso.mapped_question_count).toBe(1);expect(r.groups.related_concurso.mapped_question_count).toBe(1);
  expect(r.default_relation).toBe('same_concurso');
 });
 test('no evidence is distinct from zero in an existing sample; unmapped questions are not silently called mapped',()=>{
  const empty=projectOccurrence(nodes,[]).groups.same_concurso;
  expect(empty.status).toBe('no_data');expect(empty.nodes.a.percent).toBeNull();
  const sampled=projectOccurrence(nodes,[row(),row({question_id:'unmapped',topic_revision_id:null})]).groups.related_concurso;
  expect(sampled.nodes.empty.percent).toBe(0);expect(sampled.papers[0].catalogued_questions).toBe(2);
  expect(sampled.papers[0].mapped_questions).toBe(1);
 });
 test('cycle terminates and old database without the migration keeps the tree available',async()=>{
  expect(projectOccurrence([{id:'cycle',parent_id:'cycle',topic_revision_id:'topic-a'}],[row()]).groups.related_concurso.nodes.cycle.question_count).toBe(1);
  const query=jest.fn().mockResolvedValue({rows:[{present:false}]});expect(await pastExamOccurrence({query} as any,'release',nodes)).toBeUndefined();expect(query).toHaveBeenCalledTimes(1);
 });
});
