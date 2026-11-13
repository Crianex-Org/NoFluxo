import raw from './cgu-exam-blueprint.json';
import {digest,requireCondition} from './contracts';
export const CGU_BLUEPRINT = raw;
export const CGU_BLUEPRINT_HASH = digest(raw);
export type ExamCandidate={item_id:string;revision_id:string;family_id:string;evidence_hash:string;node_ids:string[];format:string;section?:string;weight?:number};
/** Candidate order is already seeded by the server; rotate topics, avoid family leakage across groups. */
export function selectCguPaper(candidates:ExamCandidate[]):ExamCandidate[]{
 const used=new Set<string>(),chosen:ExamCandidate[]=[];
 for(const group of CGU_BLUEPRINT.groups){
  const allowed=new Set(group.node_ids);const buckets=new Map<string,ExamCandidate[]>();
  for(const q of candidates){if(q.format!=='CE')continue;const node=q.node_ids.find(n=>allowed.has(n));if(node){const bucket=buckets.get(node)??[];bucket.push(q);buckets.set(node,bucket);}}
  let count=0,advanced=true;
  while(count<group.count&&advanced){advanced=false;for(const bucket of buckets.values()){
   let q:ExamCandidate|undefined;while(bucket.length){const next=bucket.shift()!;if(!used.has(next.family_id)){q=next;break;}}
   if(q){used.add(q.family_id);chosen.push({...q,section:group.id,weight:group.weight});count++;advanced=true;}
   if(count===group.count)break;
  }}
  requireCondition(count===group.count,'INSUFFICIENT_FULL_EXAM_QUESTIONS');
 }
 requireCondition(chosen.length===170,'INVALID_EXAM_BLUEPRINT');return chosen;
}
export function scoreCguPaper(slots:{section:string;weight:number;answer:unknown;correct:boolean|null}[],blueprint:typeof raw){
 const sections=blueprint.groups.map(g=>{const rows=slots.filter(q=>q.section===g.id);const correct=rows.filter(q=>q.answer!==null&&q.correct===true).length;const wrong=rows.filter(q=>q.answer!==null&&q.correct===false).length;
 return {id:g.id,correct,wrong,unanswered:rows.filter(q=>q.answer===null).length,score:(correct-wrong)*g.weight,max_score:g.count*g.weight,minimum:g.minimum,minimum_met:(correct-wrong)*g.weight>=g.minimum};});
 const weighted_score=sections.reduce((s,g)=>s+g.score,0);return {correct:sections.reduce((s,g)=>s+g.correct,0),total:blueprint.total_items,unanswered:sections.reduce((s,g)=>s+g.unanswered,0),weighted_score,max_score:blueprint.max_score,sections,total_minimum:blueprint.total_minimum,objective_minima_met:weighted_score>=blueprint.total_minimum&&sections.every(g=>g.minimum_met),classification:'practice_objective_minima_only_not_official_approval'};
}
