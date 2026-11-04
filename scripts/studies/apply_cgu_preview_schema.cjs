/** Apply only an additive, source-verified CGU schema chain to the enrolled project.
 * Credentials remain in a private env file and process environment, never argv.
 */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const dotenv=require('../../backend/node_modules/dotenv'),{Client}=require('../../backend/node_modules/pg');
const root=path.resolve(__dirname,'../..'),version='202610120032';
const arg=n=>{const i=process.argv.indexOf(n);if(i<0||!process.argv[i+1])throw Error('ARGUMENT_REQUIRED:'+n);return process.argv[i+1];};
async function main(){
 if(!process.argv.includes('--production')||!process.argv.includes('--confirm-cgu-preview'))throw Error('EXPLICIT_PRODUCTION_CONFIRMATION_REQUIRED');
 const env=dotenv.parse(fs.readFileSync(arg('--env-file'))),u=new URL(env.PROD_DIRECT_URL);
 if(u.pathname!=='/postgres'||!(u.hostname==='db.lijmhbstgdinsukovyfl.supabase.co'||u.username==='postgres.lijmhbstgdinsukovyfl'))throw Error('PRODUCTION_PROJECT_MISMATCH');
 const cert=root+'/backend/certs/supabase-prod-ca-2021.crt';
 const c=new Client({connectionString:u.toString(),connectionTimeoutMillis:10000,statement_timeout:30000,ssl:{ca:fs.readFileSync(cert,'utf8'),rejectUnauthorized:true}});
 const sources=fs.readdirSync(root+'/supabase/migrations').filter(f=>/^20261012\d+_study.*\.sql$/.test(f));
 const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(root+'/supabase/migrations/'+f)).digest('hex');
 try{
  await c.connect();await c.query('BEGIN READ ONLY');
  const target=(await c.query('SELECT current_user role,(SELECT project_ref FROM study.production_runtime WHERE singleton AND enabled) project')).rows[0];
  if(target.role!=='postgres'||target.project!=='lijmhbstgdinsukovyfl')throw Error('PRODUCTION_ENROLLMENT_REQUIRED');
  const ledger=(await c.query('SELECT version,source_sha256 FROM study_ops.migration_ledger ORDER BY version')).rows;
  for(const r of ledger){const f=sources.find(f=>f.startsWith(r.version+'_'));if(!f||hash(f)!==r.source_sha256)throw Error('EXISTING_MIGRATION_SOURCE_DIFFERS:'+r.version);}
  const pending=sources.filter(f=>!ledger.some(r=>f.startsWith(r.version+'_')));
  if(pending.length===0){await c.query('ROLLBACK');console.log('Schema already matches all sources');return;}
  if(pending.length!==1||!pending[0].startsWith(version+'_'))throw Error('ONLY_ADDITIVE_0032_ALLOWED');
  await c.query('ROLLBACK');
  const check=cp.spawnSync('python3',[root+'/scripts/studies/build_prod_apply.py','--check'],{cwd:root,encoding:'utf8'});
  if(check.status!==0)throw Error('GENERATED_CHAIN_CHECK_FAILED');
  const bundles=fs.readdirSync(root+'/supabase/prod-apply').filter(f=>/^study_chain_[a-f0-9]+\.psql$/.test(f));if(bundles.length!==1)throw Error('BUNDLE_COUNT');
  const log=path.resolve(arg('--log'));fs.mkdirSync(path.dirname(log),{recursive:true});const fd=fs.openSync(log,'w',0o600);
  let result;try{result=cp.spawnSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-f',root+'/supabase/prod-apply/'+bundles[0]],{
   cwd:root,stdio:['ignore',fd,fd],env:{...process.env,PGHOST:u.hostname,PGPORT:u.port||'5432',PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGDATABASE:'postgres',PGSSLMODE:'verify-full',PGSSLROOTCERT:cert},timeout:180000});
  }finally{fs.closeSync(fd);}
  if(result.status!==0)throw Error('SCHEMA_APPLY_FAILED_SEE_PRIVATE_LOG');
  const after=(await c.query('SELECT source_sha256 FROM study_ops.migration_ledger WHERE version=$1',[version])).rows[0];
  if(after?.source_sha256!==hash(pending[0]))throw Error('POSTFLIGHT_MIGRATION_HASH_MISMATCH');
  console.log(JSON.stringify({status:'applied',project:target.project,version,source_sha256:after.source_sha256}));
 }finally{await c.end();}
}
main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;});
