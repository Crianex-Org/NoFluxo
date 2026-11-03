# Local transcription pilot contracts

Read [the design and evidence boundaries](../../../docs/nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md)
before reusing this experiment. Python 3 standard library only; offline tests do not
need credentials or the original PCDF files.

The adopted LLM provider remains **Claude** under
[DEC-STUDY-027](../../../PROJECT_WIDE_DECISIONS.md). The pilot model and the default
enrichment request route remain Claude. OpenAI/Gemini adapters require an explicit
experimental provider policy; they are never selected as an automatic fallback.
Voyage embeddings and top-60/Jev classification retain their existing roles.
This choice does not renew a paid campaign or approve held questions.

`transcribe.prompt.txt` and `fidelity.prompt.txt` preserve the prompt bytes used in
the pilot. The adapter now supplies explicit image→physical-page metadata and
separate author/review bindings; those fixes are not hidden prompt edits.

Author packet example (replace paths/identity, then seal; do not invent hashes):

```json
{
  "schema_version": "transcription-pilot-packet-v1",
  "id": "pcdf:2016:physics:A:specific:44",
  "source_pdf": "/tmp/source.pdf",
  "source_sha256": "COMPUTE",
  "section": "specific-objective",
  "exam_identity": {"institution":"PCDF","year":2016,"area":"physics","booklet":"A","section":"specific-objective"},
  "owned_numbers": [44],
  "pages": [{"page":11,"printed_page_label":"11/23","image_path":"/tmp/page-11.png","image_sha256":"COMPUTE","coordinate_frame":"full-raster-origin-top-left-normalized-xyxy","render_tool":"pdftoppm","render_scale_to":1800}],
  "prompt_path": "/absolute/path/to/transcribe.prompt.txt",
  "prompt_sha256": "COMPUTE",
  "blind_context": {"official_keys_in_packet":false,"peer_output_in_packet":false},
  "packet_sha256": "COMPUTE_LAST"
}
```

Render only the explicit physical pages after confirming PDF identity, e.g.
`pdftoppm -f 11 -l 11 -scale-to 1800 -png -singlefile /tmp/source.pdf /tmp/page-11`.
Visually verify the render against the source; this command alone is not acceptance.
The current pilot sends page images, not the PDF bytes, to Claude.

Seal locally from repository root:

```python
import json, sys
from pathlib import Path
sys.path.insert(0, "scripts/studies")
import transcription_pilot as p
path = Path("/tmp/packet.json")
packet = json.loads(path.read_text())
packet["source_sha256"] = p.file_hash(packet["source_pdf"])
packet["prompt_sha256"] = p.file_hash(packet["prompt_path"])
for page in packet["pages"]:
    page["image_sha256"] = p.file_hash(page["image_path"])
packet["packet_sha256"] = p.digest({k:v for k,v in packet.items() if k != "packet_sha256"})
path.write_text(json.dumps(packet, ensure_ascii=False, indent=2))
```

Claude commands contact the provider; `run` is paid and requires a separately
authorized campaign. A new ledger defaults to a US$20 cap; creating a new file
does not grant a new budget. The coordinator must retain one ledger for the whole
authorized campaign. Rates/model are pinned in the script and must be reviewed
before future use.

```sh
python3 scripts/studies/transcription_pilot.py quote --ledger /tmp/campaign.sqlite \
  --packet /tmp/packet.json --credentials-env /path/to/local/.env
python3 scripts/studies/transcription_pilot.py run --ledger /tmp/campaign.sqlite \
  --packet /tmp/packet.json --credentials-env /path/to/local/.env \
  --attempt api-001 --output /tmp/candidate.json
```

Direct executor: give a fresh host task the sealed JSON, prompt and allowed images,
with no keys, answer keys or peer outputs. Require exactly the author result shape
in the prompt. Use `collect-direct` as shown in the design. It does not call an API,
spawn an agent, prove model identity, certify fidelity or measure platform billing.

For a review, copy the author packet, change `prompt_path`/`prompt_sha256` to the
fidelity prompt and add `author_packet_sha256` equal to the author's original packet
hash and `target_output_sha256 = p.digest(candidate)`. Recompute the **review**
`packet_sha256` last. Keep both packet versions. Then pass `--candidate` to `run`.
The result's `packet_sha256` identifies the review packet; its target hash binds
the candidate. Missing/mismatched author/target bindings block paid dispatch.

Never silently alter a candidate after review. Correct a source crop as a new
revision, retain the old candidate, and request a fresh bound review. An API review
with `fidelity=fail` is a structurally valid review record, not an accepted transcript.
Only the local journal is authoritative for the pilot; JSON files are downstream
artifacts. No command imports into NoFluxo or grants publication capability.

Após assembly/export, `../transcription_provenance.py` prepara fontes, ocorrências
e rascunhos com proveniência no schema `study` existente. Aceita múltiplos
`--archive`, `--assembly`, `--key-bundles` e um `--catalog`; gera JSON/SQL/hashes
sem rede ou conexão. Aplicação exige alvo explícito, rehearsal/preflight e
postflight independente; não publica nem adota conteúdo. Veja o guia do fluxo
completo para semântica de identidade/revisão e limites de evidência.

Para Sonnet, `transcription_stage_transport.bounded_claude_policy(descriptor)`
permite uma reserva conservadora por request suportado. A política padrão e os
receipts antigos não mudam; não se cria saldo novo nem se elimina reserva incerta.
