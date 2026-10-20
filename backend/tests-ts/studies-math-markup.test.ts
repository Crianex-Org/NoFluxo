import {randomUUID} from 'node:crypto';
import {parseManifest} from '../src/services/studies/contracts';

function manifest(payload: Record<string, unknown>) {
  const node = randomUUID();
  return {
    subject_id: randomUUID(), expected_release_id: randomUUID(), release_id: randomUUID(),
    title: 'Offline markup regression', rationale: 'Mathematics and HTML are distinct syntax.',
    topics: [], sources: [], adoptions: [],
    nodes: [{id: node, parent_id: null, title: 'Fixture', position: 0, topic_revision_id: null}],
    contents: [{
      id: randomUUID(), revision_id: randomUUID(), kind: 'theory', origin: 'human_authored',
      expected_library_revision_id: null, payload, family_id: null, author_label: 'Test fixture',
      generation_metadata: {}, alignments: [{topic_revision_id: randomUUID(), role: 'teaches', objective_keys: []}],
      sources: [{source_revision_id: randomUUID(), locator: 'Synthetic test fixture'}],
      placements: [{node_id: node, purpose: 'theory'}],
    }],
  };
}

describe('mathematical inequalities and the manifest markup boundary', () => {
  test.each([
    '$-2<x-3<2$. Somando 3, $1<x<5$.',
    '$-1<x<1$ e $f(x)>0$.',
    '$0<f(2)$ e $f\\prime>0$.',
    '$a<b$, $p<1$ e $r>3$.',
    '$\\sqrt{1+[f\\prime(x)]^2}$; $-\\pi/2<x<\\pi/2$.',
    'A comparação 0<x<5 preserva o domínio; x>0.',
  ])('preserves the exact authored mathematical text: %s', text => {
    const parsed = parseManifest(manifest({summary: 'Matemática', body_markdown: text}));
    expect(parsed.contents[0].payload.body_markdown).toBe(text);
  });

  test('does not join comparisons across distinct payload strings', () => {
    const payload = {summary: 'Para x<y', body_markdown: 'Temos z>0', nested: [{text: 'a<b'}, 'c>d']};
    expect(parseManifest(manifest(payload)).contents[0].payload).toEqual(payload);
  });

  test.each([
    '<script>alert(1)</script>', '<ScRiPt src="https://evil.invalid/a.js"></ScRiPt>',
    '<img src=x onerror=alert(1)>', '<img\nsrc=x onerror=alert(1)>',
    '<img/src=x onerror=alert(1)>', '<svg/onload=alert(1)>',
    '<iframe src="https://evil.invalid"></iframe>', '<custom-element data-x="1">x</custom-element>',
    '<b>bold</b>', '</script>', '<!DOCTYPE html>', '<!-- comment -->',
    '<?xml version="1.0"?>', '<![CDATA[hidden]]>',
    '$x+<img src=x onerror=alert(1)>$', '\\(x+<script>alert(1)</script>\\)',
    '[unsafe](JaVaScRiPt :alert(1))', '[unsafe](data : text/html,<b>x</b>)',
    'data:text/html;base64,PHNjcmlwdD4=',
  ])('rejects actual markup or executable schemes: %s', text => {
    expect(() => parseManifest(manifest({summary: 'Fixture', body_markdown: text}))).toThrow('UNSAFE_MARKUP');
  });

  test('examines nested arrays, objects and object keys', () => {
    for (const nested of [{a: [{b: '<img src=x>'}]}, {'<script>': 'value'}]) {
      expect(() => parseManifest(manifest({summary: 'Fixture', nested}))).toThrow('UNSAFE_MARKUP');
    }
  });
});
