import {PoolClient} from 'pg';

export type ExamRelation='same_concurso'|'related_concurso';
type Node={id:string;parent_id:string|null;topic_revision_id:string|null};
export type HistoricalRow={paper_id:string;title:string;organization:string;year:number;board:string;
 relation:ExamRelation;coverage:'partial'|'complete';expected_questions:number|null;coverage_note:string;
 question_id:string|null;annulled:boolean|null;topic_revision_id:string|null};

/** Only source-backed immutable mappings; no content payload, learner data or
 * draft classification leaves the database. Missing migration is rolling-safe. */
export async function pastExamOccurrence(c:PoolClient,release:string,nodes:Node[]){
 const present=(await c.query("SELECT to_regclass('study.concurso_exam_corpora') IS NOT NULL AS present")).rows[0]?.present===true;
 if(!present)return undefined;
 const rows=(await c.query<HistoricalRow>(`WITH current AS MATERIALIZED(SELECT revision_id FROM study.resolve_adoptions($1::uuid))
  SELECT p.id paper_id,p.title,p.organization,p.year,p.board,
  co.relation,co.coverage,co.expected_questions,co.coverage_note,q.id question_id,q.annulled,m.topic_revision_id
  FROM study.concurso_exam_corpora co JOIN study.past_exam_papers p ON p.id=co.paper_id
  LEFT JOIN study.past_exam_questions q ON q.paper_id=p.id
  LEFT JOIN study.past_exam_topic_mappings m ON m.question_id=q.id
   AND EXISTS(SELECT 1 FROM study.curriculum_nodes n WHERE n.release_id=co.release_id AND n.topic_revision_id=m.topic_revision_id)
   AND EXISTS(SELECT 1 FROM current a WHERE a.revision_id=m.content_revision_id)
  WHERE co.release_id=$1 ORDER BY p.year,p.id,q.id,m.topic_revision_id`,[release])).rows;
 return projectOccurrence(nodes,rows);
}

/** Sets prevent double counting shared topics, aliases and parent rollups.
 * Percentages describe mapped questions in this corpus, never future odds. */
export function projectOccurrence(nodes:Node[],rows:HistoricalRow[]){
 const groups=Object.fromEntries((['same_concurso','related_concurso'] as const).map(relation=>{
  const selected=rows.filter(r=>r.relation===relation);
  const paperIds=[...new Set(selected.map(r=>r.paper_id))];
  const mapped=new Set(selected.filter(r=>r.question_id&&!r.annulled&&r.topic_revision_id).map(r=>r.question_id!));
  const available=mapped.size>0;
  const papers=paperIds.map(id=>{
   const rs=selected.filter(r=>r.paper_id===id),p=rs[0];
   const catalogued=new Set(rs.filter(r=>r.question_id).map(r=>r.question_id!));
   const included=new Set(rs.filter(r=>r.question_id&&!r.annulled&&r.topic_revision_id).map(r=>r.question_id!));
   return {id,title:p.title,organization:p.organization,year:p.year,board:p.board,coverage:p.coverage,
    expected_questions:p.expected_questions,catalogued_questions:catalogued.size,mapped_questions:included.size,coverage_note:p.coverage_note};
  });
  const stats=Object.fromEntries(nodes.map(node=>{
   const topics=new Set<string>(),seen=new Set<string>(),stack=[node.id];
   while(stack.length){const id=stack.pop()!;if(seen.has(id))continue;seen.add(id);
    const current=nodes.find(n=>n.id===id);if(current?.topic_revision_id)topics.add(current.topic_revision_id);
    stack.push(...nodes.filter(n=>n.parent_id===id).map(n=>n.id));}
   const hits=selected.filter(r=>r.question_id&&!r.annulled&&r.topic_revision_id&&topics.has(r.topic_revision_id));
   const count=new Set(hits.map(r=>r.question_id!)).size;
   return [node.id,{question_count:count,mapped_question_count:mapped.size,exam_count:new Set(hits.map(r=>r.paper_id)).size,
    total_exam_count:papers.length,percent:available?Math.round(count/mapped.size*1000)/10:null,
    by_exam:papers.map(p=>({paper_id:p.id,question_count:new Set(hits.filter(r=>r.paper_id===p.id).map(r=>r.question_id!)).size}))}];
  }));
  return [relation,{status:available?'available':'no_data',mapped_question_count:mapped.size,
   total_exam_count:papers.length,partial:papers.some(p=>p.coverage!=='complete'||p.mapped_questions!==p.expected_questions),
   papers,nodes:stats}];
 }));
 return {metric:'share_of_mapped_questions_v1',default_relation:groups.same_concurso.status==='available'?'same_concurso':'related_concurso',groups};
}
