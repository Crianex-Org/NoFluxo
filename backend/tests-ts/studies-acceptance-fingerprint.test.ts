import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {acceptanceTableFingerprintSql} from '../src/services/studies/acceptance-contracts';

// Ephemeral in-process PostgreSQL only. No enrolled stack, account, key or provider.
describe('acceptance full-row compact fingerprints',()=>{
  const subject='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
  const session='33333333-3333-4333-8333-333333333333',otherSession='44444444-4444-4444-8444-444444444444';
  const rows=[
    {id:'55555555-5555-4555-8555-555555555555',session_id:session,subject_id:subject,payload:{answer:true,ack:{nested:['á',null,3]}}},
    {id:'66666666-6666-4666-8666-666666666666',session_id:otherSession,subject_id:other,payload:{answer:false},auxiliary:'unrelated-user'},
  ];
  async function fingerprint(input:any[],scope?:string,table='learner_attempts'){
    const rowParameter=scope?'$2':'$1',ownerParameter=scope?'$3':'$2';
    const fixtures=`fixture AS(SELECT (r->>'id')::uuid id,(r->>'session_id')::uuid session_id,(r->>'subject_id')::uuid subject_id,
      r->'payload' payload,r->'auxiliary' auxiliary FROM jsonb_array_elements(${rowParameter}::jsonb) r),
      owners AS(SELECT (r->>'id')::uuid id,(r->>'subject_id')::uuid subject_id FROM jsonb_array_elements(${ownerParameter}::jsonb) r),`;
    let sql=acceptanceTableFingerprintSql(table,scope?'subject':'global');
    sql=sql.replace('WITH fingerprint_rows',`WITH ${fixtures} fingerprint_rows`).replace(`FROM study.${table} t`,'FROM fixture t')
      .replace('study.learner_sessions owner','owners owner').replace('study.exam_sessions owner','owners owner');
    const owners=[{id:session,subject_id:subject},{id:otherSession,subject_id:other}];
    const params=scope?[scope,JSON.stringify(input),JSON.stringify(owners)]:[JSON.stringify(input),JSON.stringify(owners)];
    const result=spawnSync(process.execPath,[path.join(__dirname,'db/acceptance_fingerprint_runner.mjs')],{
      input:JSON.stringify({sql,params}),encoding:'utf8',maxBuffer:1024*1024,
    });
    if(result.status!==0)throw new Error('Ephemeral fingerprint runner failed: '+result.stderr);
    return JSON.parse(result.stdout)[0] as {n:number;hash:string};
  }
  test('raw row order does not change a deterministic full-row fingerprint',async()=>{
    expect(await fingerprint(rows)).toEqual(await fingerprint([...rows].reverse()));
  });
  test('all nested values and non-learning columns are covered before aggregation',async()=>{
    const original=await fingerprint(rows),nested=structuredClone(rows);nested[0].payload={answer:true,ack:{nested:['á',null,4]}};
    expect((await fingerprint(nested)).hash).not.toBe(original.hash);
    const auxiliary=structuredClone(rows);auxiliary[1].auxiliary='changed-unrelated-column';
    expect((await fingerprint(auxiliary)).hash).not.toBe(original.hash);
  });
  test('row removal, addition and multiplicity remain observable',async()=>{
    const original=await fingerprint(rows),duplicate=await fingerprint([...rows,rows[0]]);
    expect(duplicate.n).toBe(3);expect(duplicate.hash).not.toBe(original.hash);
    expect((await fingerprint(rows.slice(1))).hash).not.toBe(original.hash);
  });
  test('empty tables have stable count and non-null SHA256',async()=>{
    const value=await fingerprint([]);expect(value.n).toBe(0);expect(value.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(await fingerprint([])).toEqual(value);
  });
  test('subject batches preserve complete owned history while global boundaries cover other subjects',async()=>{
    const subjectBefore=await fingerprint(rows,subject),globalBefore=await fingerprint(rows);
    expect(subjectBefore.n).toBe(1);expect(globalBefore.n).toBe(2);
    const otherChanged=structuredClone(rows);otherChanged[1].auxiliary='other-subject-change';
    expect(await fingerprint(otherChanged,subject)).toEqual(subjectBefore);
    expect((await fingerprint(otherChanged)).hash).not.toBe(globalBefore.hash);
    const ownedChanged=structuredClone(rows);ownedChanged[0].payload.answer=false;
    expect((await fingerprint(ownedChanged,subject)).hash).not.toBe(subjectBefore.hash);
  });
  test('direct subject and session-owned tables apply the same scope boundary',async()=>{
    expect((await fingerprint(rows,subject,'learner_sessions')).n).toBe(1);
    expect((await fingerprint(rows,subject,'exam_slots')).n).toBe(1);
  });
  test('result size stays fixed as raw row bodies grow',async()=>{
    const larger=rows.map(row=>({...row,auxiliary:'x'.repeat(100000)}));
    const result=await fingerprint(larger);expect(result.n).toBe(2);expect(result.hash).toHaveLength(64);
    expect(JSON.stringify(result).length).toBeLessThan(100);
  });
  test('unknown/injected table names and unsupported subject scopes are rejected',()=>{
    expect(()=>acceptanceTableFingerprintSql('learner_attempts; DROP SCHEMA study CASCADE')).toThrow('INVALID_FINGERPRINT_TABLE');
    expect(()=>acceptanceTableFingerprintSql('constructor')).toThrow('INVALID_FINGERPRINT_TABLE');
    expect(()=>acceptanceTableFingerprintSql('taxonomy_nodes','subject')).toThrow('SUBJECT_FINGERPRINT_TABLE_REQUIRED');
  });
});
