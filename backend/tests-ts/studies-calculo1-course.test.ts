import fs from 'node:fs';
import path from 'node:path';
import {parseManifest} from '../src/services/studies/contracts';
import {gradeAnswer, publicQuestion, LearnerService} from '../src/services/studies/learner';

const packet = path.resolve(__dirname, '../../supabase/study-content/calculo1-curso-20261019');
const old = path.resolve(__dirname, '../../supabase/study-content/calculo1-unidade1-20261017');
// O conteúdo de estudos (supabase/study-content) fica fora do repositório público; sem ele a suíte é pulada.
if(!fs.existsSync(packet)||!fs.existsSync(old))describe.skip('Cálculo 1 — offline course expansion (conteúdo de estudos ausente)',()=>{test('pulado',()=>{});});else{
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
const index = read(path.join(packet, 'question-banks.index.json'));
const batches = index.manifests.map((row: {file: string}) => parseManifest(read(path.join(packet, row.file))));
const contents = batches.flatMap((batch: ReturnType<typeof parseManifest>) => batch.contents);
const composition = read(path.join(packet, 'course-composition.json'));
const previous = ['manifest.draft.json', 'manifest.part-02.draft.json'].flatMap(file => read(path.join(old, file)).contents);

describe('Cálculo 1 — offline course expansion', () => {
  test('uses the existing parser limits and an uninterrupted chain from the published unit', () => {
    expect(batches).toHaveLength(9);
    expect(batches[0].expected_release_id).toBe('9870b071-bec0-5841-bfab-74d73d23988b');
    for (let i = 0; i < batches.length; i++) {
      expect(batches[i].contents.length).toBeLessThanOrEqual(100);
      if (i) expect(batches[i].expected_release_id).toBe(batches[i - 1].release_id);
      expect(batches[i].nodes).toEqual(composition.nodes);
    }
    expect(contents.filter((c: any) => c.kind === 'question')).toHaveLength(840);
    expect(contents.filter((c: any) => c.kind === 'theory')).toHaveLength(28);
    expect(batches[0].topics).toHaveLength(28);
    expect(composition.topic_contracts).toHaveLength(34);
  });

  test('inherits all existing published content without replacing IDs or payloads', () => {
    expect(previous.filter(c => c.kind === 'question')).toHaveLength(180);
    expect(previous.filter(c => c.kind === 'theory')).toHaveLength(6);
    expect(composition.inherited_content_ids).toEqual(previous.map(c => c.id));
    const ids = new Set(contents.map((c: any) => c.id));
    for (const c of previous) expect(ids.has(c.id)).toBe(false);
    for (const batch of batches) expect(batch.adoptions).toEqual([]);
  });

  test('orders optional preparation before functions and removes the two unrelated demo leaves', () => {
    const nodes = composition.nodes;
    expect(nodes).toHaveLength(41);
    const units = nodes.filter((n: any) => n.parent_id === 'b5716fe5-66cc-5afb-9355-b7eef6e119cb');
    expect(units.map((n: any) => n.position).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    const preparation = composition.subject_context.optional_preparation;
    expect(nodes.find((n: any) => n.id === preparation.unit_node_id).position).toBe(0);
    expect(preparation.topic_revision_ids).toHaveLength(4);
    expect(nodes.filter((n: any) => n.topic_revision_id)).toHaveLength(34);
    for (const id of ['0d5cf314-2188-5450-b6c1-770cf57778dc', '13637d49-93c2-583a-9a1b-e53d32865105']) {
      expect(nodes.some((n: any) => n.id === id)).toBe(false);
    }
  });

  test('all authored alternatives grade correctly and feedback preserves the worked explanation', () => {
    const service = Object.create(LearnerService.prototype) as any;
    for (const c of contents.filter((c: any) => c.kind === 'question')) {
      const p = c.payload;
      expect(p.options).toHaveLength(5);
      for (const option of p.options as {id: string}[]) expect(gradeAnswer(p, option.id)).toBe(option.id === p.correct_option_id);
      expect(service.publicAck({accepted: true, correct: true}, p.explanation).explanation).toBe(p.explanation);
      expect(Object.keys(p.distractor_explanations as object)).toHaveLength(4);
      const projected = JSON.stringify(publicQuestion(c as any));
      for (const key of ['correct_option_id', 'explanation', 'distractor_explanations']) expect(projected).not.toContain(`"${key}"`);
    }
  });

  test('every new item has a topic alignment, known source and placement and no unsupported approval claim', () => {
    const sources = new Set([...batches[0].sources, ...read(path.join(old, 'manifest.draft.json')).sources].map(s => s.revision_id));
    const nodes = new Set(composition.nodes.map((n: any) => n.id));
    for (const c of contents) {
      expect(c.alignments.filter((a: any) => a.role === 'primary')).toHaveLength(c.kind === 'question' ? 1 : 0);
      if (c.kind === 'theory') expect(c.alignments.every((a: any) => a.role === 'teaches')).toBe(true);
      expect(c.sources.every((s: any) => sources.has(s.source_revision_id))).toBe(true);
      expect(c.placements.every((p: any) => nodes.has(p.node_id))).toBe(true);
      expect(c.generation_metadata).not.toHaveProperty('validated');
      expect(c.generation_metadata).not.toHaveProperty('approved');
    }
  });
});
}
