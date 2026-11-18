import fs from 'node:fs';
import path from 'node:path';
import { parseManifest } from '../src/services/studies/contracts';
import { gradeAnswer, publicQuestion, LearnerService } from '../src/services/studies/learner';

const pilot = path.resolve(__dirname, '../../supabase/study-content/calculo1-unidade1-20261017');
// O conteúdo de estudos (supabase/study-content) fica fora do repositório público; sem ele a suíte é pulada.
if(!fs.existsSync(pilot))describe.skip('Cálculo 1 — first-unit offline draft (conteúdo de estudos ausente)',()=>{test('pulado',()=>{});});else{
const batches = ['manifest.draft.json', 'manifest.part-02.draft.json'].map(file => parseManifest(JSON.parse(fs.readFileSync(path.join(pilot, file), 'utf8'))));
const raw = {...batches[0], contents: batches.flatMap(batch => batch.contents)};
const assembled = () => raw;

describe('Cálculo 1 — first-unit offline draft', () => {
  test('passes the existing editorial parser with exactly 180 questions and six theories', () => {
    for (const batch of batches) expect(batch.contents.length).toBeLessThanOrEqual(100);
    expect(batches[1].expected_release_id).toBe(batches[0].release_id);
    const m = assembled();
    expect(m.contents.filter(c => c.kind === 'question')).toHaveLength(180);
    expect(m.contents.filter(c => c.kind === 'theory')).toHaveLength(6);
    expect(m.topics).toHaveLength(6);
    expect(m.nodes).toHaveLength(10);
  });

  test('the revised bank and manifest agree on all 180 five-option questions', () => {
    const bank = {questions: Array.from({length: 6}, (_, i) => JSON.parse(fs.readFileSync(path.join(pilot, `topic-0${i + 1}.questions.json`), 'utf8')).questions).flat()};
    const questions = assembled().contents.filter(c => c.kind === 'question');
    for (const authored of bank.questions) {
      const content = questions.find(c => c.id === authored.id)!;
      expect(content.revision_id).toBe(authored.revision_id);
      expect(content.payload).toEqual(authored.payload);
      expect(content.payload.format).toBe('ABCDE');
      expect(content.payload.options).toHaveLength(5);
      expect(content.generation_metadata?.authoring_profile).toBe('universidade-matematica-v1');
    }
  });

  test('all questions assess their own topic and have one primary alignment', () => {
    const m = assembled();
    for (const topic of m.topics) {
      const validObjectives = new Set(topic.objectives.map(o => o.key));
      const questions = m.contents.filter(c => c.kind === 'question' && c.alignments.some(a => a.role === 'primary' && a.topic_revision_id === topic.revision_id));
      expect(questions).toHaveLength(30);
      for (const q of questions) {
        expect(q.alignments.filter(a => a.role === 'primary')).toEqual([
          {topic_revision_id: topic.revision_id, role: 'primary', objective_keys: []},
        ]);
        const assessed = q.alignments.filter(a => a.role === 'assesses');
        expect(assessed).toHaveLength(1);
        expect(assessed[0].topic_revision_id).toBe(topic.revision_id);
        expect(assessed[0].objective_keys.length).toBeGreaterThan(0);
        expect(assessed[0].objective_keys.every(k => validObjectives.has(k))).toBe(true);
      }
    }
  });

  test('accepted-answer feedback carries every worked explanation without changing an existing acknowledgement', () => {
    const service = Object.create(LearnerService.prototype) as any;
    for (const q of assembled().contents.filter(c => c.kind === 'question')) {
      expect((q.payload.explanation as string).length).toBeGreaterThan(40);
      const ack = {accepted: true, correct: true};
      const feedback = service.publicAck(ack, q.payload.explanation);
      expect(feedback).toEqual({...ack, explanation: q.payload.explanation});
      expect(service.publicAck(feedback, 'later revision')).toEqual(feedback);
    }
  });

  test('every distractor is graded false by the existing learner contract', () => {
    for (const q of assembled().contents.filter(c => c.kind === 'question')) {
      const p = q.payload;
      if (p.format === 'CE') {
        expect(gradeAnswer(p, p.correct_boolean)).toBe(true);
        expect(gradeAnswer(p, !p.correct_boolean)).toBe(false);
      } else {
        for (const option of p.options as {id: string}[]) {
          expect(gradeAnswer(p, option.id)).toBe(option.id === p.correct_option_id);
        }
      }
    }
  });

  test('the existing student projection never sends the authored keys or explanations', () => {
    for (const q of assembled().contents.filter(c => c.kind === 'question')) {
      const projected = publicQuestion(q as any);
      const body = JSON.stringify(projected);
      for (const name of ['correct_boolean', 'correct_option_id', 'distractor_explanations', 'explanation', 'author_self_check']) {
        expect(body).not.toContain(`"${name}"`);
      }
    }
  });

  test('a complete source and placement reference exists for every content item', () => {
    const m = assembled();
    const sources = new Set(m.sources.map(s => s.revision_id));
    const nodes = new Set(m.nodes.map(n => n.id));
    for (const c of m.contents) {
      expect(c.sources.length).toBeGreaterThan(0);
      expect(c.sources.every(s => sources.has(s.source_revision_id))).toBe(true);
      expect(c.placements.every(p => nodes.has(p.node_id))).toBe(true);
      expect(c.origin).toBe('ai_generated');
      expect(c.generation_metadata).not.toHaveProperty('validated');
    }
  });
});
}
