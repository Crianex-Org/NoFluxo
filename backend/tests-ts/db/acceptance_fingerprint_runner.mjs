// PGlite's dynamic WASM import runs outside Jest's VM, following pglite_runner.mjs.
// This database exists only in this child process; no network or local stack access.
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const input=JSON.parse(readFileSync(0,'utf8')),db=new PGlite();
try{
  await db.exec(`CREATE SCHEMA study;CREATE FUNCTION study.hash_json(value jsonb) RETURNS text LANGUAGE sql IMMUTABLE STRICT
    AS $$ SELECT encode(sha256(convert_to(value::text,'UTF8')),'hex') $$;`);
  await db.exec('BEGIN READ ONLY');
  const result=await db.query(input.sql,input.params);await db.exec('ROLLBACK');
  process.stdout.write(JSON.stringify(result.rows));
}finally{await db.close();}
