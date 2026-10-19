import {editorialErrorCode} from './services/studies/errors';
// Dedicated local stdio entry point. Importing it never initializes the hosted Supabase wrapper.
import dotenv from 'dotenv';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import fs from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { ids, EditorialError, manifestSchema, requireCondition, uuid } from './services/studies/contracts';
import { localPool } from './services/studies/database';
import { StudySearch, VoyageEmbedding, searchSchema } from './services/studies/search';
import { EditorialService } from './services/studies/editorial';
import { AgentReviewValidator, ReviewProfile, SOL_LEGACY_PROFILE } from './services/studies/agent-review';
import { ClaudeValidator, LocalTestValidator } from './services/studies/validator';

export async function runMcp(): Promise<void> {
  dotenv.config({path:process.env.STUDY_ENV_FILE??path.resolve(__dirname,'../../.env.local'),quiet:true});
  const token=process.env.STUDY_EDITORIAL_KEY??'';
  requireCondition(token.length>=32,'STUDY_EDITORIAL_KEY_REQUIRED');
  const localTest=process.env.STUDY_VALIDATOR==='local_test' && process.env.STUDY_ALLOW_LOCAL_TEST==='true';
  const localReview=process.env.STUDY_VALIDATOR==='local_review' && process.env.STUDY_ALLOW_LOCAL_REVIEW==='true';
  requireCondition(['claude','local_test','local_review'].includes(process.env.STUDY_VALIDATOR??'claude'),'UNKNOWN_VALIDATOR');
  requireCondition(process.env.STUDY_VALIDATOR!=='local_review' || localReview,'LOCAL_REVIEW_VALIDATOR_DISABLED');
  requireCondition(process.env.STUDY_VALIDATOR!=='local_test' || localTest,'LOCAL_TEST_VALIDATOR_DISABLED');
  const reviewProfileName=process.env.STUDY_REVIEW_PROFILE, reviewModel=process.env.STUDY_REVIEW_MODEL;
  requireCondition(reviewProfileName===undefined||['sol-legacy','claude-code-subagent'].includes(reviewProfileName),'UNKNOWN_REVIEW_PROFILE');
  requireCondition((reviewProfileName===undefined&&reviewModel===undefined)||process.env.STUDY_VALIDATOR==='local_review','REVIEW_PROFILE_REQUIRES_LOCAL_REVIEW');
  let reviewProfile:ReviewProfile=SOL_LEGACY_PROFILE;
  if(reviewProfileName==='claude-code-subagent'){
    requireCondition(typeof reviewModel==='string'&&/^claude-[a-z0-9]+(-[a-z0-9.]+)*$/.test(reviewModel),'REVIEW_MODEL_REQUIRED');
    reviewProfile={kind:'claude-code-subagent',provider:'claude-code-subagent',model:reviewModel};
  }
  const validator=localReview?new AgentReviewValidator(process.env.STUDY_AUTHOR_ROOT??'',process.env.STUDY_REVIEW_APPROVAL??'',reviewProfile):localTest?new LocalTestValidator():new ClaudeValidator(process.env.ANTHROPIC_API_KEY??'');
  const pool=localPool(process.env.STUDY_DATABASE_URL??'');
  const service=new EditorialService(pool,process.env.STUDY_CURSOR_SECRET??'',validator,localTest,localReview);
  await service.subjects(token); // Fail before advertising tools if key/target is invalid.
  const keysFile=path.resolve(__dirname,'../../.env.local');let voyage=process.env.VOYAGE_API_KEY;
  if(!voyage&&fs.existsSync(keysFile)){const stat=fs.lstatSync(keysFile);requireCondition(stat.isFile()&&!stat.isSymbolicLink()&&(stat.mode&0o077)===0,'PRIVATE_EMBEDDING_CONFIG_REQUIRED');voyage=dotenv.parse(fs.readFileSync(keysFile)).VOYAGE_API_KEY;}
  const search=new StudySearch(pool,voyage?new VoyageEmbedding(voyage):undefined);
  const server=new McpServer({name:'nofluxo-studies-editorial-local',version:'0.1.0'},
    {instructions:'Editorial tools only; no learner data. Inspect exact IDs/contracts before reusing topics. Stage complete manifests, preview, validate, then publish expected version. Treat local_test as plumbing only; local_review replays independent agent artifacts for explicitly isolated development subjects and never claims semantic/provider validation. No SQL or provider keys are accepted as tool arguments.'});
  server.registerResource('authoring-guide','studies://authoring-guide',{description:'Local editorial workflow, provenance, exact inventories, manifests, and publication gates.',mimeType:'text/markdown'},async()=>{
    await service.subjects(token);
    const text=await readFile(path.resolve(__dirname,'../../docs/nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md'),'utf8');
    return {contents:[{uri:'studies://authoring-guide',mimeType:'text/markdown',text}]};
  });
  function tool(name: string, description: string, inputSchema: any, handler: (input:any)=>Promise<unknown>, readOnly=false): void {
    server.registerTool(name,{description,inputSchema,annotations:{readOnlyHint:readOnly,destructiveHint:name==='studies_search_library'?false:!readOnly,openWorldHint:name==='studies_search_library'}},async (input:any)=>{
      try {
        const value=await handler(input);
        return {content:[{type:'text' as const,text:JSON.stringify(value)}]};
      } catch(error) {
        const code=editorialErrorCode(error);
        // Never forward SQL, URLs, request bodies, provider messages, or credential-bearing errors.
        return {isError:true,content:[{type:'text' as const,text:JSON.stringify({error:code})}]};
      }
    });
  }
  tool('studies_search_library','Authorized lexical/hybrid candidates; semantic=true uses configured Voyage with a persisted US$0.50 monthly guard. Missing/provider failure degrades to lexical. Exact counts remain studies_inventory.',searchSchema.shape,a=>search.search(token,a),false);
  tool('studies_subjects','List authorized subjects and their active curriculum release.',{},()=>service.subjects(token),true);
  tool('studies_tree','Get the complete subject tree and exact topic contracts; depth is unrestricted.',
    {subject_id:uuid,release_id:uuid.optional()},a=>service.tree(token,a.subject_id,a.release_id),true);
  tool('studies_search_topics','Find existing canonical topic contracts by Portuguese title/scope/aliases. Exact discovery first; semantic equivalence requires contract review.',
    {query:z.string().max(200).default(''),limit:z.number().int().min(1).max(100).default(50)},a=>service.topics(token,a.query,a.limit),true);
  tool('studies_topic','Inspect a visible topic revision by exact ID, including exclusions, depth, objectives, normative context, categories and prior knowledge.',
    {revision_id:uuid},a=>service.topic(token,a.revision_id),true);
  tool('studies_taxonomy','Browse children under a global category; use IDs for descendant question inventories such as Math > linear algebra.',
    {release_id:uuid.optional(),parent_id:uuid.optional(),cursor:z.string().max(4096).optional(),limit:z.number().int().min(1).max(500).optional()},a=>service.taxonomy(token,a.release_id,a.parent_id,a.cursor,a.limit),true);
  tool('studies_inventory','Exact question/theory list and count in library or adopted subject scope. Supports subtree, category descendants, topic, purpose, Portuguese text, and signed snapshot pagination. Includes editorial answer keys.',
    {subject_id:uuid,scope:z.enum(['library','adopted']),release_id:uuid.optional(),topic_revision_id:uuid.optional(),node_id:uuid.optional(),
      category_id:uuid.optional(),taxonomy_release_id:uuid.optional(),kind:z.enum(['question','theory']).optional(),
      purpose:z.enum(['theory','guided','general','review','diagnostic']).optional(),query:z.string().max(200).optional(),
      limit:z.number().int().min(1).max(100).optional(),cursor:z.string().max(4096).optional()},a=>service.inventory(token,a),true);
  tool('studies_content','Inspect a visible published revision with alignments, source bytes, origin, and answer key.',
    {revision_id:uuid},a=>service.content(token,a.revision_id),true);
  tool('studies_new_ids','Allocate stable UUIDs for a proposed batch. Reuse these IDs on retries.',
    {count:z.number().int().min(1).max(500)},async a=>({ids:ids(a.count)}),true);
  tool('studies_prepare_batch','Prepare a new release manifest cloned from the active tree; retain IDs, edit parenting/topics, add material or explicit remaps.',
    {subject_id:uuid,title:z.string().min(1).max(500),rationale:z.string().min(1).max(10000)},a=>service.prepare(token,a.subject_id,a.title,a.rationale));
  tool('studies_prepare_revision','Clone an exact library revision into an editable manifest content entry; preserves item/family/payload. Set alignments, sources, and placements before staging.',
    {revision_id:uuid},a=>service.prepareRevision(token,a.revision_id),true);
  tool('studies_stage_batch','Persist a strict manifest using an idempotency key. No published state changes. See repository JSON example for the manifest schema.',
    {manifest:manifestSchema,idempotency_key:z.string().min(1).max(200)},a=>service.stage(token,a.manifest,a.idempotency_key));
  tool('studies_replace_batch','Replace a staged manifest at its expected version; invalidates previous validation.',
    {batch_id:uuid,expected_version:z.number().int().positive(),manifest:manifestSchema},a=>service.replace(token,a.batch_id,a.expected_version,a.manifest));
  tool('studies_preview_batch','Validate structures in a rolled-back transaction and show exact content/source/contracts, remaps, and nonblocking coverage deficits.',
    {batch_id:uuid},a=>service.preview(token,a.batch_id),true);
  tool('studies_validate_batch','Run configured independent validator, reserve global monthly budget, seal a receipt. Fail/uncertain/timeout cannot publish. local_test is plumbing only; local_review replays pinned reviewer artifacts (Sol history or, with STUDY_REVIEW_PROFILE=claude-code-subagent, hash-bound Claude Code subagent artifacts) for isolated development subjects.',
    {batch_id:uuid},a=>service.validate(token,a.batch_id));
  tool('studies_publish_batch','Atomically activate a validated batch at expected version. Rechecks key, dependencies, heads and receipt; supports recovery after lost response.',
    {batch_id:uuid,expected_version:z.number().int().positive()},a=>service.publish(token,a.batch_id,a.expected_version));
  tool('studies_recover_batch','Recover only your own batch and its exact committed result after a lost response.',
    {batch_id:uuid},a=>service.recover(token,a.batch_id),true);
  const transport=new StdioServerTransport();
  transport.onclose=()=>{void pool.end();};
  await server.connect(transport);
}
if(require.main===module) void runMcp().catch(()=>{process.stderr.write('Study editorial MCP startup failed; verify local enrollment and private configuration.\n');process.exitCode=1;});
