export function previewDocument(text: string): string {
	const escaped = text.replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
	);
	const currencySafe = escaped.replace(/R\$(?=\s*[-+]?\d)/g, 'R<span class="tex2jax_ignore">$</span>');
	return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-study-math-bundle'; style-src 'unsafe-inline'; font-src 'none'; img-src 'none'; connect-src 'none'"><style>body{font:16px system-ui;line-height:1.6;padding:20px;color:#18181b}main{white-space:pre-wrap;overflow-wrap:anywhere}mjx-container{max-width:100%;overflow-x:auto}</style><script nonce="study-math-bundle" src="/studies/math-config.js"></script><script nonce="study-math-bundle" defer src="/studies/tex-svg-full.js"></script></head><body><main>${currencySafe}</main></body></html>`;
}
export function appendAuthoredContent(
	manifest: any,
	form: {
		kind: string;
		node_id: string;
		topic_revision_id: string;
		objective: string;
		stem: string;
		options: string[];
		distractors?: string[];
		correct: string;
		explanation: string;
		difficulty: number;
		rationale: string;
		source: any;
	},
	ids: string[]
): any {
	const result = structuredClone(manifest);
	const [item, revision, family] = ids;
	if (!item || !revision || !family) throw new Error('IDS_REQUIRED');
	if (
		!result.nodes.some(
			(n: any) => n.id === form.node_id && n.topic_revision_id === form.topic_revision_id
		)
	)
		throw new Error('TOPIC_PLACEMENT_MISMATCH');
	if (!form.source?.revision_id || !form.objective.trim())
		throw new Error('SOURCE_AND_OBJECTIVE_REQUIRED');
	const payload =
		form.kind === 'theory'
			? { summary: form.explanation, body_markdown: form.stem }
			: {
					format: form.kind,
					stem: form.stem,
					explanation: form.explanation,
					difficulty: form.difficulty,
					difficulty_rationale: form.rationale,
					...(form.kind === 'CE'
						? { correct_boolean: form.correct === 'true' }
						: {
								options: form.options.map((text, i) => ({ id: 'ABCDE'[i], text })),
								correct_option_id: form.correct,
								distractor_explanations: Object.fromEntries(
									form.options.map((_, i) => ['ABCDE'[i], form.distractors?.[i] ?? ''])
								)
							})
				};
	result.contents.push({
		id: item,
		revision_id: revision,
		kind: form.kind === 'theory' ? 'theory' : 'question',
		origin: 'human_authored',
		expected_library_revision_id: null,
		payload,
		family_id: form.kind === 'theory' ? null : family,
		...(form.kind === 'theory' ? {} : { family_label: 'Autoria web: ' + form.stem.trim().slice(0,120) }),
		author_label: 'Autoria superadmin',
		generation_metadata: { authoring_surface: 'web' },
		alignments:
			form.kind === 'theory'
				? [
						{
							topic_revision_id: form.topic_revision_id,
							role: 'teaches',
							objective_keys: [form.objective]
						}
					]
				: [
						{ topic_revision_id: form.topic_revision_id, role: 'primary', objective_keys: [] },
						{
							topic_revision_id: form.topic_revision_id,
							role: 'assesses',
							objective_keys: [form.objective]
						}
					],
		sources: [{ source_revision_id: form.source.revision_id, locator: form.source.locator }],
		placements: [{ node_id: form.node_id, purpose: form.kind === 'theory' ? 'theory' : 'guided' }]
	});
	return result;
}

/** Keep a lost-response retry bound to exactly the same serialized payload. */
export class DraftStageIntent {
 private payload = ''; private key = '';
 forManifest(manifest: unknown, newKey: () => string): string {
  const payload = JSON.stringify(manifest);
  if (payload !== this.payload || !this.key) { this.payload = payload; this.key = newKey(); }
  return this.key;
 }
}
