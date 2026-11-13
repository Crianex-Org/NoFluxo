/** Read-only local export for the maintainer's explicit unvalidated-preview waiver.
 * Does not produce agent review receipts or a production semantic bundle.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool} from '../../backend/src/services/studies/database';
import {readOnly,readSnapshot} from './export_content_bundle';

export const CGU_PREVIEW_SUBJECT='0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
export const PREVIEW_NOTICE='Prévia de CGU: conteúdo disponibilizado antes da conclusão da validação. Confira as informações e os gabaritos nas fontes oficiais.';

async function main(){
 const arg=(name:string)=>{const i=process.argv.indexOf(name);if(i<0||!process.argv[i+1])throw Error('ARGUMENT_REQUIRED:'+name);return process.argv[i+1];};
 const env=dotenv.parse(fs.readFileSync(arg('--env-file')));
 const out=path.resolve(arg('--out'));if(fs.existsSync(out))throw Error('OUTPUT_ALREADY_EXISTS');
 const pool=localPool(env.STUDY_DATABASE_URL);
 try{
  const snapshot=await readOnly(pool,c=>readSnapshot(c,CGU_PREVIEW_SUBJECT));
  if(snapshot.subject.context.local_development_dataset!==true||snapshot.adoptions.length!==4096||snapshot.prior_knowledge_count!==0)throw Error('CGU_PREVIEW_SOURCE_CHANGED');
  const counts={questions:snapshot.revisions.filter(r=>r.kind==='question').length,theories:snapshot.revisions.filter(r=>r.kind==='theory').length};
  if(counts.questions!==3900||counts.theories!==196)throw Error('CGU_PREVIEW_COUNTS_CHANGED');
  const {vectors:_vectors,search_documents:_search,...content}=snapshot;
  const document={format:'nofluxo-maintainer-preview-v1',subject_id:CGU_PREVIEW_SUBJECT,
   validation_status:'pending',approval:'No need for the validation for now, publish it as is',
   disclosure:PREVIEW_NOTICE,counts,snapshot:content};
  const body=JSON.stringify(document);
  // Public local Auth data is never exported. Fail on private key material.
  if(/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|sb_secret_[A-Za-z0-9]{16,}/.test(body))throw Error('PRIVATE_MATERIAL_IN_SOURCE');
  fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,body+'\n',{mode:0o600});
  const sha=crypto.createHash('sha256').update(body+'\n').digest('hex');
  fs.writeFileSync(out+'.sha256',sha+'\n',{mode:0o600});
  console.log(JSON.stringify({format:document.format,subject_id:CGU_PREVIEW_SUBJECT,release_id:snapshot.release.id,counts,adoptions:snapshot.adoptions.length,snapshot_sha256:sha,validation_status:'pending'}));
 }finally{await pool.end();}
}
if(require.main===module)main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;});
