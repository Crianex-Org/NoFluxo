import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import { requireCondition } from './contracts';
import { EditorialService } from './editorial';
import { AgentReviewValidator } from './agent-review';

export function localAdminEditorial(pool:Pool):{service:EditorialService;key:string} {
 const file=path.resolve(__dirname,'../../../../.env.study-development');
 const stat=fs.lstatSync(file);
 requireCondition(stat.isFile()&&!stat.isSymbolicLink()&&(stat.mode&0o077)===0
  &&(process.getuid===undefined||stat.uid===process.getuid()),'PRIVATE_ADMIN_CONFIG_REQUIRED');
 const values=dotenv.parse(fs.readFileSync(file));
 requireCondition(values.STUDY_VALIDATOR==='local_review'&&values.STUDY_ALLOW_LOCAL_REVIEW==='true','CLAUDE_VALIDATION_PENDING');
 const validator=new AgentReviewValidator(values.STUDY_AUTHOR_ROOT,values.STUDY_REVIEW_APPROVAL);
 return {service:new EditorialService(pool,values.STUDY_CURSOR_SECRET,validator,false,true),key:values.STUDY_EDITORIAL_KEY};
}
