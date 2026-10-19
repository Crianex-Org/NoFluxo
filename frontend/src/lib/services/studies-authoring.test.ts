import { describe, it, expect } from 'vitest';
import { previewDocument, appendAuthoredContent, DraftStageIntent } from './studies-authoring';
describe('study authoring trust boundaries', () => {
	it('escapes script and HTML rather than executing author text', () => {
		const html = previewDocument('<script>alert(1)</script><img src=x>');
		expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
		expect(html).not.toContain('<img src=x>');
		expect(html).toContain("connect-src 'none'");
	});
	it('rejects a topic placed on another node', () => {
		expect(() =>
			appendAuthoredContent(
				{ nodes: [], contents: [] },
				{
					kind: 'CE',
					node_id: 'wrong',
					topic_revision_id: 't',
					objective: 'o',
					stem: 's',
					options: [],
					correct: 'true',
					explanation: 'e',
					difficulty: 1,
					rationale: 'r',
					source: { revision_id: 's' }
				},
				['i', 'r', 'f']
			)
		).toThrow('TOPIC_PLACEMENT_MISMATCH');
	});
	it('preserves the source manifest when authoring theory', () => {
		const manifest = { nodes: [{ id: 'n', topic_revision_id: 't' }], contents: [] };
		const copy = appendAuthoredContent(
			manifest,
			{
				kind: 'theory',
				node_id: 'n',
				topic_revision_id: 't',
				objective: 'o',
				stem: 's',
				options: [],
				correct: 'true',
				explanation: 'e',
				difficulty: 1,
				rationale: 'r',
				source: { revision_id: 's', locator: 'p1' }
			},
			['i', 'r', 'f']
		);
		expect(manifest.contents).toHaveLength(0);
		expect(copy.contents[0]).toMatchObject({
			family_id: null,
			alignments: [{ role: 'teaches', objective_keys: ['o'] }]
		});
	});
});

describe('stage retry identity', () => {
 it('reuses the request UUID after a lost response and changes it only with a changed payload', () => {
  const intent = new DraftStageIntent(); let sequence = 0;
  const next = () => String(++sequence);
  expect(intent.forManifest({contents:[{id:'a'}]},next)).toBe('1');
  expect(intent.forManifest({contents:[{id:'a'}]},next)).toBe('1');
  expect(intent.forManifest({contents:[{id:'b'}]},next)).toBe('2');
 });
 it('authors CE and MC questions with family identities required by the real preview',()=>{
  for (const kind of ['CE','ABCD','ABCDE']) {
   const result=appendAuthoredContent({nodes:[{id:'n',topic_revision_id:'t'}],contents:[]},
    {kind,node_id:'n',topic_revision_id:'t',objective:'o',stem:'A bounded authored question',options:['a','b','c','d','e'].slice(0,kind==='ABCD'?4:5),correct:kind==='CE'?'true':'A',explanation:'Reasoning',difficulty:2,rationale:'Application',source:{revision_id:'s',locator:'Section'}},['i','r','f']);
   expect(result.contents[0].family_label).toContain('bounded authored question');
   expect(result.contents[0].family_id).toBe('f');
  }
 });
});
