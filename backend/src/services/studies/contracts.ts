import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

export const POLICY = 'study-editorial-v1';
export const uuid = z.string().uuid();
const text = z.string().trim().min(1).max(200000);
const role = z.enum(['primary', 'assesses', 'requires', 'teaches', 'supports']);
export const placementSchema = z.object({
  node_id: uuid, purpose: z.enum(['theory', 'guided', 'general', 'review', 'diagnostic']),
}).strict();
export const nodeSchema = z.object({
  id: uuid, parent_id: uuid.nullable(), title: text,
  position: z.number().int().min(0).default(0), topic_revision_id: uuid.nullable(),
}).strict();
export const manifestSchema = z.object({
  subject_id: uuid, expected_release_id: uuid, release_id: uuid,
  taxonomy_extension: z.object({expected_release_id:uuid,release_id:uuid,title:text,
    nodes:z.array(z.object({id:uuid,parent_id:uuid.nullable(),slug:z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),title:text,position:z.number().int().min(0).default(0)}).strict()).min(1).max(1000)
  }).strict().optional(),
  title: text, rationale: text,
  topics: z.array(z.object({
    id: uuid, revision_id: uuid, slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(180),
    title: text, scope: text, depth: text, aliases: z.array(text).max(30).default([]),
    objectives: z.array(z.object({key: text, description: text}).strict()).min(1).max(50),
    exclusions: z.array(text).max(50).default([]),
    normative_context: z.array(z.record(z.string(), z.unknown())).max(30).default([]),
    taxonomy_release_id: uuid, category_id: uuid,
  }).strict()).max(30).default([]),
  nodes: z.array(nodeSchema).min(1).max(10000),
  sources: z.array(z.object({
    id: uuid, revision_id: uuid, key: text, title: text,
    url: z.string().url().regex(/^https:\/\//).optional(),
    kind: z.enum(['official_exam', 'law', 'textbook', 'syllabus', 'author_reference']),
    excerpt: text, locator: text, rights_notes: text,
    reference_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }).strict()).max(30).default([]),
  contents: z.array(z.object({
    id: uuid, revision_id: uuid, kind: z.enum(['question', 'theory']),
    origin: z.enum(['ai_generated', 'official', 'human_authored', 'adapted']),
    source_identity: text.optional(), expected_library_revision_id: uuid.nullable(),
    payload: z.record(z.string(), z.unknown()),
    family_id: uuid.nullable(), family_label: text.optional(),
    author_label: text, generation_metadata: z.record(z.string(), z.unknown()).default({}),
    alignments: z.array(z.object({
      topic_revision_id: uuid, role, objective_keys: z.array(text).max(50),
    }).strict()).min(1).max(30),
    sources: z.array(z.object({source_revision_id: uuid, locator: text}).strict()).min(1).max(30),
    placements: z.array(placementSchema).min(1).max(100),
  }).strict()).max(100).default([]),
  adoptions: z.array(z.object({
    item_id: uuid, revision_id: uuid, expected_revision_id: uuid.nullable(),
    placements: z.array(placementSchema).min(1).max(100), rationale: text,
  }).strict()).max(100).default([]),
}).strict();
export type Manifest = z.infer<typeof manifestSchema>;

export class EditorialError extends Error {
  constructor(public code: string) { super(code); }
}
export function requireCondition(condition: unknown, code: string): asserts condition {
  if (!condition) throw new EditorialError(code);
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([k,v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
  }
  return JSON.stringify(value);
}
export const sha = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');
export const digest = (value: unknown): string => sha(canonical(value));
// Check each authored string separately: serializing the entire payload can join
// unrelated inequalities across fields into a fictitious HTML tag. A tag name
// needs an HTML boundary; `<x<5` and `<f(2)` are mathematical comparisons.
// Do not exempt TeX blocks: real tags and executable URL schemes remain denied
// even when an author puts them between math delimiters.
function hasUnsafeMarkup(value: unknown): boolean {
  if (typeof value === 'string') {
    return /<\/?[a-z!][a-z0-9:_-]*(?=[\s/>])[^>]*>|<!--|<!\[CDATA\[|<\?/i.test(value)
      || /javascript\s*:|data\s*:\s*text\/html/i.test(value);
  }
  if (Array.isArray(value)) return value.some(hasUnsafeMarkup);
  if (value !== null && typeof value === 'object') return Object.entries(value).some(([key, entry]) => hasUnsafeMarkup(key) || hasUnsafeMarkup(entry));
  return false;
}

export function parseManifest(input: unknown): Manifest {
  requireCondition(Buffer.byteLength(JSON.stringify(input)) <= 2000000, 'BATCH_TOO_LARGE');
  const parsed = manifestSchema.safeParse(input);
  requireCondition(parsed.success, 'INVALID_MANIFEST');
  const m = parsed.data;
  for (const collection of [m.topics.map(t=>t.id), m.topics.map(t=>t.revision_id),
    (m.taxonomy_extension?.nodes??[]).map(n=>n.id), m.nodes.map(n=>n.id), m.sources.map(s=>s.id), m.sources.map(s=>s.revision_id),
    m.contents.map(c=>c.id), m.contents.map(c=>c.revision_id), m.adoptions.map(a=>a.item_id)]) {
    requireCondition(new Set(collection).size === collection.length, 'DUPLICATE_ID');
  }
  requireCondition(!m.contents.some(c=>m.adoptions.some(a=>a.item_id===c.id)), 'DUPLICATE_ADOPTION');
  for (const c of m.contents) {
    requireCondition(!hasUnsafeMarkup(c.payload), 'UNSAFE_MARKUP');
    requireCondition(c.kind!=='question' || c.family_id!==null, 'QUESTION_FAMILY_REQUIRED');
    requireCondition(c.kind!=='theory' || c.family_id===null, 'THEORY_FAMILY_FORBIDDEN');
  }
  orderedNodes(m.nodes); // Validate cycles/orphans before entering a DB transaction.
  return m;
}
export function orderedNodes(nodes: Manifest['nodes']): Manifest['nodes'] {
  const byId = new Map(nodes.map(n=>[n.id,n]));
  const state = new Map<string, number>();
  const ordered: Manifest['nodes'] = [];
  // Iterative ancestor walk supports arbitrary depth without JS stack overflow.
  for (const node of nodes) {
    if (state.get(node.id)===2) continue;
    const chain: Manifest['nodes'] = [];
    let current: typeof node | undefined = node;
    while (current && state.get(current.id)!==2) {
      requireCondition(state.get(current.id)!==1, 'TREE_CYCLE');
      state.set(current.id,1); chain.push(current);
      if (current.parent_id!==null) requireCondition(byId.has(current.parent_id), 'TREE_ORPHAN');
      current = current.parent_id===null ? undefined : byId.get(current.parent_id);
    }
    for (const n of chain.reverse()) { state.set(n.id,2); ordered.push(n); }
  }
  requireCondition(nodes.some(n=>n.parent_id===null), 'TREE_ROOT_REQUIRED');
  return ordered;
}
export const ids = (count: number): string[] => Array.from({length: count}, ()=>randomUUID());
