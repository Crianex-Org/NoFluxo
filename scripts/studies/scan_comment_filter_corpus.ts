/** Comment filter corpus scan (plan 2026-10-18, section 3.5). Not a CI test.
 * Reads the study content in the repo (supabase/study-content/**) and, optionally, the published revisions of the LOCAL study DB
 * (inside BEGIN READ ONLY, never a remote host). Prints counts per term, phrase, substring and PII detector; exits 1 on any hit.
 * Run from backend/: npx tsx ../scripts/studies/scan_comment_filter_corpus.ts [--no-repo] [--no-db] [--comments] [--examples N]
 * `--comments` (read-only): lists the ids of `visible` comments that the current lexicon would refuse, for the moderator to decide.
 * Link detectors on repo files are informational only (editorial review packets and ops notes cite source URLs by design);
 * every other detector, and any hit in the published revisions, fails the run.
 * Default DB: postgresql://postgres:postgres@127.0.0.1:58422/postgres (override with STUDY_SCAN_DATABASE_URL; localPool refuses anything else). */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {explainComment,COMMENT_FILTER_VERSION} from '../../backend/src/services/studies/comment-filter';
import {localPool} from '../../backend/src/services/studies/database';

const root=path.resolve(__dirname,'../..'),content=path.join(root,'supabase/study-content');
const args=process.argv.slice(2),flag=(f:string)=>args.includes(f);
const exIndex=args.indexOf('--examples'),maxExamples=exIndex>=0?Number(args[exIndex+1]):2;
const unknown=args.filter((a,i)=>!['--no-repo','--no-db','--comments','--examples'].includes(a)&&!(i>0&&args[i-1]==='--examples'));
if(unknown.length){console.error('Unknown argument(s): '+unknown.join(' '));process.exit(2);}

type Tally={count:number;strings:Set<string>;examples:string[]};
const tallies=new Map<string,Tally>(),info=new Map<string,Tally>();let scanned=0,unique=0,hitStrings=0;const seen=new Map<string,string[]>();
function snippet(text:string):string{const one=text.replace(/\s+/g,' ');return one.length>110?one.slice(0,110)+'...':one;}
function scan(text:string,source:string){
 if(text.length<3)return;scanned++;
 const key=crypto.createHash('md5').update(text).digest('hex');let labels=seen.get(key);
 if(!labels){unique++;const r=explainComment(text);labels=r.verdict==='contact'?['pii:'+r.detector]:[...new Set(r.hits.map(h=>h.kind+':'+h.term))];seen.set(key,labels);}
 if(labels.length===0)return;hitStrings++;
 for(const label of labels){const bucket=label.startsWith('pii:link_')&&source.startsWith('supabase/')?info:tallies;
  const t=bucket.get(label)??{count:0,strings:new Set<string>(),examples:[]};t.count++;t.strings.add(key);
  if(t.examples.length<maxExamples&&!t.examples.some(e=>e.endsWith(snippet(text))))t.examples.push(source+': '+snippet(text));bucket.set(label,t);}
}
/** Editorial provenance carries source links by design (not learner-facing prose): values under these keys are not scanned. */
const PROVENANCE_KEY=/(^|_)(url|urls|uri|href|hostname|source|sources|link|links)$/i;
function walkJson(value:unknown,source:string,key=''){
 if(typeof value==='string'){if(!PROVENANCE_KEY.test(key))scan(value,source);}
 else if(Array.isArray(value))for(const v of value)walkJson(v,source,key);
 else if(value&&typeof value==='object')for(const [k,v] of Object.entries(value))walkJson(v,source,k);
}
function* files(dir:string):Generator<string>{
 for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())yield* files(p);else if(e.isFile())yield p;}
}
function scanRepo(){
 let nFiles=0;
 for(const f of files(content)){
  const ext=path.extname(f).toLowerCase(),rel=path.relative(root,f);
  if(!['.json','.jsonl','.md','.txt'].includes(ext))continue;nFiles++;
  const raw=fs.readFileSync(f,'utf8');
  if(ext==='.json'){try{walkJson(JSON.parse(raw),rel);}catch{scan(raw.slice(0,200000),rel);}}
  else if(ext==='.jsonl'){raw.split('\n').forEach((line,i)=>{if(!line.trim())return;try{walkJson(JSON.parse(line),rel+':'+(i+1));}catch{scan(line,rel+':'+(i+1));}});}
  else raw.split(/\n{2,}/).forEach(par=>scan(par,rel));
 }
 console.log('repo: scanned '+nFiles+' files under supabase/study-content');
}
async function scanDb(){
 const pool=localPool(process.env.STUDY_SCAN_DATABASE_URL??'postgresql://postgres:postgres@127.0.0.1:58422/postgres'),c=await pool.connect();
 try{
  await c.query('BEGIN READ ONLY');
  const ro=(await c.query('SHOW transaction_read_only')).rows[0].transaction_read_only;if(ro!=='on')throw new Error('TRANSACTION_NOT_READ_ONLY');
  const counts=(await c.query("SELECT kind,count(*)::int n FROM study.content_revisions WHERE status='published' GROUP BY 1 ORDER BY 1")).rows;
  const rows=(await c.query("SELECT id,kind,payload FROM study.content_revisions WHERE status='published' ORDER BY id")).rows;
  for(const r of rows)walkJson(r.payload,'db:'+r.kind+':'+r.id);
  console.log('db: published revisions '+counts.map((x:any)=>x.kind+'='+x.n).join(' ')+' (total '+rows.length+')');
  if(flag('--comments')){
   const comments=(await c.query("SELECT id,body FROM study.comments WHERE status='visible' ORDER BY created_at,id")).rows;const flagged:string[]=[];
   for(const cm of comments){const r=explainComment(cm.body);if(r.verdict!=='ok')flagged.push(cm.id+' '+(r.verdict==='contact'?'pii:'+r.detector:r.hits.map(h=>h.kind+':'+h.term).join(',')));}
   console.log('comments: visible '+comments.length+', would now be refused '+flagged.length);for(const l of flagged)console.log('  '+l);
  }
  await c.query('ROLLBACK');
 }finally{c.release();await pool.end();}
}
async function main(){
 console.log('comment filter version '+COMMENT_FILTER_VERSION);
 if(!flag('--no-repo'))scanRepo();
 if(!flag('--no-db'))await scanDb();
 console.log('strings scanned '+scanned+' (unique '+unique+'), strings with a hit '+hitStrings);
 const report=(title:string,m:Map<string,Tally>)=>{console.log(title);for(const l of [...m.keys()].sort()){const t=m.get(l)!;console.log('  '+l+'  '+t.count+' / '+t.strings.size);for(const e of t.examples)console.log('      '+e);}};
 if(info.size)report('informational, not failures (repo link detectors; occurrences / unique strings):',info);
 if(tallies.size===0){console.log('hits: 0');return;}
 report('HITS by detector/term (occurrences / unique strings):',tallies);
 process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exit(2);});
