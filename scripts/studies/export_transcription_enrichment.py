#!/usr/bin/env python3
"""Render a local, explicitly incomplete enrichment archive for human review."""
from __future__ import annotations

import argparse
import csv
import html
import json
from pathlib import Path
import re
import shutil

import transcription_enrichment as flow


def markdown(value):
    """Small safe archival view; original Markdown and JSON remain downloadable."""
    # MathJax rejects textcomp's math-only command nested in \text{...}.
    # Display the equivalent Unicode unit without changing archived model JSON.
    value = re.sub(r"\\textperthousand(?![A-Za-z])", "‰", value)
    # A closing delimiter in $R$ or $C_p=5R$ is not a currency marker.
    tokens = re.split(r"(?<!\\)(\$\$|\$)", value)
    escaped_currency, mode = [], None
    for token in tokens:
        if token not in {"$", "$$"}:
            escaped_currency.append(token)
        elif (
            token == "$"
            and mode is None
            and escaped_currency
            and escaped_currency[-1].endswith(("R", "US"))
        ):
            escaped_currency.append(r"\$")
        else:
            escaped_currency.append(token)
            mode = None if mode == token else token
    value = "".join(escaped_currency)
    parts = re.split(r"(</?(?:u|sub|sup)>)", value)
    fragments, stack = [], []
    for part in parts:
        if re.fullmatch(r"<(?:u|sub|sup)>", part):
            stack.append(part[1:-1])
            fragments.append(part)
        elif re.fullmatch(r"</(?:u|sub|sup)>", part):
            tag = part[2:-1]
            if tag in stack:
                while stack:
                    current = stack.pop()
                    fragments.append("</" + current + ">")
                    if current == tag:
                        break
        else:
            fragments.append(html.escape(part))
    fragments.extend("</" + tag + ">" for tag in reversed(stack))
    escaped = "".join(fragments)
    escaped = re.sub(r"\*\*([^*\n]+)\*\*", r"<strong>\1</strong>", escaped)
    return escaped


CSS = """body{font:17px/1.6 system-ui,sans-serif;background:#f5f5f8;color:#252531;margin:0}
main{max-width:950px;margin:auto;padding:24px}header,article,section{background:white;padding:24px;margin:20px 0;border:1px solid #ddd;border-radius:8px}
h1{font-size:29px}h2{font-size:22px}h3{font-size:18px}.text{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#55339a}
table{border-collapse:collapse;width:100%}td,th{padding:10px;text-align:left;border-bottom:1px solid #ddd}.notice{padding:12px;background:#fff3d3}
img{max-width:100%;height:auto;max-height:650px;object-fit:contain}figure{text-align:center;margin:16px 0}.caption,.meta{font-size:13px;color:#666}
.step{border-left:4px solid #9b76cc;padding:12px 18px;margin:18px 0}.concept{background:#f1eafb;padding:14px;margin-top:12px}
.answer{background:#eaf4ee;padding:12px}.annulled{background:#fff3d3}
mjx-container[jax="SVG"]{display:inline-block;box-sizing:border-box;max-width:100%;overflow-x:auto;overflow-y:hidden}
mjx-container[jax="SVG"][display="true"]{display:block}
@media(max-width:600px){main{padding:12px}header,article,section{padding:16px}}"""


def head(title, script="mathjax/tex-svg-full.js"):
    # Standard closed multiple-integral glyphs are absent from this MathJax
    # bundle. Define exact Unicode operators in the review only; source JSON
    # and database TeX remain byte-for-byte unchanged.
    config = {
        "tex": {
            "inlineMath": [["$", "$"], [r"\(", r"\)"]],
            "displayMath": [["$$", "$$"], [r"\[", r"\]"]],
            "processEscapes": True,
            "macros": {
                "oiint": r"\mathop{\unicode{x222F}}",
                "oiiint": r"\mathop{\unicode{x2230}}",
                "sen": r"\operatorname{sen}",
            },
        },
        "svg": {"fontCache": "local"},
        "options": {"enableMenu": False},
    }
    return (
        "<!doctype html><html lang='pt-BR'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>"
        + html.escape(title)
        + "</title><style>"
        + CSS
        + "</style><script>window.MathJax="
        + json.dumps(config)
        + ";</script><script defer src='"
        + script
        + "'></script><main>"
    )


def review_details(artifact, diagnostic=False):
    """A diagnostic is evidence for a hold, never an accepted solution review."""
    if not artifact:
        return ""
    result = artifact["output"]["result"]
    label = "Auditoria diagnóstica" if diagnostic else "Revisão independente de aceite"
    disclaimer = " — não constitui revisão de aceite" if diagnostic else ""
    content = (
        "<details class='notice review'><summary>"
        + label
        + " · "
        + html.escape(result["verdict"])
        + disclaimer
        + "</summary><h3>Verificações</h3><ul>"
    )
    for name, check in result["checks"].items():
        content += (
            "<li><b>"
            + html.escape(name)
            + " · "
            + html.escape(check["verdict"])
            + "</b><div class='text'>"
            + markdown(check["evidence"])
            + "</div></li>"
        )
    content += "</ul><h3>Achados</h3><ul>"
    content += "".join(
        "<li class='text'>" + markdown(x) + "</li>" for x in result["findings"]
    )
    if not result["findings"]:
        content += "<li>Nenhum achado registrado nesta auditoria.</li>"
    return content + "</ul></details>"


def solution_summary(item, result):
    if item.get("editorial_accepted"):
        return (
            "<p class='meta'>Conclusão editorial revisada: "
            + html.escape(result["answer"])
            + ". Revisão editorial independente: "
            + html.escape(item["editorial_review"]["result"]["verdict"])
            + ". Revisão local ciente do gabarito.</p>"
        )
    verdict = (
        item["solution_review"]["output"]["result"]["verdict"]
        if item.get("solution_review")
        else "pendente"
    )
    return (
        "<p class='meta'>Conclusão do solver original: "
        + html.escape(result["answer"])
        + ". Revisão independente de aceite da solução original: "
        + html.escape(verdict)
        + ".</p>"
    )


def topic_curation_details(item):
    proposal = item.get("topic_curation_proposal")
    if not proposal:
        return ""
    accepted = item.get("topic_curation_accepted", False)
    content = (
        "<section class='notice topic-curation'><h3>Curadoria direta de conteúdo · "
    )
    content += "aceita" if accepted else "pendente / retida"
    content += "</h3><p>Enquadramento autoral com revisão independente. A execução Jev original permanece no histórico. Publicação da árvore permanece pendente.</p>"
    selected = (item.get("effective_classification") or {}).get("selected_topics", [])
    for selection in selected:
        topic = selection["topic"]
        content += "<h4>" + html.escape(topic["path"]) + "</h4><div class='text'>"
        content += markdown(selection["rationale"]) + "</div><ul>"
        scope = topic["scope"]
        for text in scope if isinstance(scope, list) else [scope]:
            content += "<li class='text'>" + markdown(text) + "</li>"
        content += "</ul>"
        content += "<details><summary>Evidências da fonte para o conteúdo</summary><ul>"
        content += "".join(
            "<li class='text'>" + markdown(text) + "</li>"
            for text in selection["source_evidence"]
        )
        content += "</ul></details>"
    content += "<details><summary>Proposta, evidências e revisão de conteúdo</summary>"
    content += "<p class='meta'>Autor: " + html.escape(
        proposal["execution"]["actor_claim"]
    )
    review = item.get("topic_curation_review")
    if review:
        content += " · Revisor: " + html.escape(review["execution"]["actor_claim"])
    content += ". Identidades diretas atestadas pelo coordenador; custo de plataforma desconhecido.</p>"
    content += (
        "<div class='text'>" + markdown(proposal["result"]["rationale"]) + "</div><ul>"
    )
    content += "".join(
        "<li class='text'>" + markdown(note) + "</li>"
        for note in proposal["result"]["notes"]
    )
    content += "</ul>"
    if review:
        content += (
            "<h4>Verificações da curadoria · "
            + html.escape(review["result"]["verdict"])
            + "</h4><ul>"
        )
        for name, check in review["result"]["checks"].items():
            content += (
                "<li class='text'><b>"
                + html.escape(name + " · " + check["verdict"])
                + "</b>: "
                + markdown(check["evidence"])
                + "</li>"
            )
        content += "</ul><h4>Referências adjudicadas</h4><ul>"
        content += "".join(
            "<li class='text'>"
            + html.escape(row["ref_sha256"] + " · " + row["verdict"])
            + ": "
            + markdown(row["evidence"])
            + "</li>"
            for row in review["result"]["topic_reviews"]
        )
        content += "</ul><h4>Achados</h4><ul>"
        content += "".join(
            "<li class='text'>" + markdown(text) + "</li>"
            for text in review["result"]["findings"]
        )
        content += "</ul>"
    return content + "</details></section>"


def enrichment_details(item):
    """Expose actual decisions and limitations without promoting workflow state."""
    content = ""
    solver = item.get("blind_solver")
    current = item.get("effective_solution") if item.get("editorial_accepted") else None
    uncertainties = (
        current["uncertainties"]
        if current is not None
        else (solver["output"]["result"]["uncertainties"] if solver else [])
    )
    revision = item.get("editorial_revision")
    if revision:
        accepted = item.get("editorial_accepted") is True
        content += "<div class='notice editorial'><h3>Revisão editorial local · "
        content += "aceita" if accepted else "retida"
        content += "</h3><p>Revisão ciente do gabarito; a solução cega original permanece no histórico.</p>"
        content += (
            "<p class='text'>" + markdown(revision["result"]["rationale"]) + "</p>"
        )
        if accepted and item.get("editorial_notes"):
            content += "<details class='editorial-notes'><summary>Notas de escopo preservadas</summary><ul>"
            content += "".join(
                "<li class='text'>" + markdown(note["text"]) + "</li>"
                for note in item["editorial_notes"]
            )
            content += "</ul></details>"
        review = item.get("editorial_review")
        if review:
            content += "<details class='review editorial-review'><summary>Revisão editorial independente · "
            content += html.escape(review["result"]["verdict"]) + "</summary><ul>"
            for name, check in review["result"]["checks"].items():
                content += (
                    "<li class='text'><b>"
                    + html.escape(name + " · " + check["verdict"])
                    + "</b>: "
                )
                content += markdown(check["evidence"]) + "</li>"
            content += "</ul><h4>Adjudicação das ressalvas originais</h4><ul>"
            for decision in review["result"]["uncertainty_adjudications"]:
                content += (
                    "<li class='text'>"
                    + html.escape(str(decision["index"]) + " · " + decision["verdict"])
                    + ": "
                )
                content += markdown(decision["evidence"]) + "</li>"
            content += "</ul><h4>Achados da revisão editorial</h4><ul>"
            content += "".join(
                "<li class='text'>" + markdown(finding) + "</li>"
                for finding in review["result"]["findings"]
            )
            if not review["result"]["findings"]:
                content += "<li>Nenhum achado registrado nesta revisão.</li>"
            content += "</ul></details>"
        content += "</div>"
    if uncertainties:
        content += "<div class='notice'><h3>Incertezas da resolução</h3><ul>"
        content += "".join(
            "<li class='text'>" + markdown(x) + "</li>" for x in uncertainties
        )
        content += "</ul></div>"
    if item.get("holds"):
        content += "<div class='notice'><h3>Impedimentos do item</h3><ul>"
        content += "".join("<li>" + html.escape(x) + "</li>" for x in item["holds"])
        content += "</ul></div>"
    content += topic_curation_details(item)
    if item.get("topic_curation_proposal"):
        content += "<details class='native-classification-history'><summary>Histórico da classificação nativa Jev</summary>"
    classification = item.get("classification")
    decision = classification.get("decision") if classification else None
    if decision:
        abstained = decision["status"] == "abstained"
        label = (
            "Abstenção explícita de classificação"
            if abstained
            else "Tópicos sugeridos pela classificação"
        )
        content += "<div class='notice'><h3>" + label + "</h3>"
        content += "<p>Estado: " + html.escape(decision["status"])
        if decision.get("provisional"):
            content += " · taxonomia proposta / classificação provisória"
        content += ". A classificação não aprova a resolução nem publica o item.</p>"
        if decision.get("reason"):
            content += "<p>Motivo: " + html.escape(decision["reason"]) + "</p>"
        content += (
            "<ul>"
            + "".join(
                "<li>" + html.escape(suggestion["path"]) + "</li>"
                for suggestion in decision["suggestions"]
            )
            + "</ul>"
        )
        content += "<details><summary>Decisões por candidato</summary><ul>"
        content += (
            "".join(
                "<li>"
                + html.escape(row["path"])
                + " · "
                + html.escape(row["chosen"])
                + "</li>"
                for row in decision["decisions"]
            )
            + "</ul></details></div>"
        )
    elif classification:
        content += "<p class='notice'>Artefato de classificação presente, sem decisão materializada neste arquivo.</p>"
    else:
        content += "<p class='notice'>Classificação pendente de embeddings/Jev.</p>"
    if item.get("topic_curation_proposal"):
        content += "</details>"
    history = review_details(item.get("solution_review"))
    history += review_details(item.get("diagnostic_review"), diagnostic=True)
    if revision:
        original = solver["output"]["result"] if solver else None
        original_details = ""
        if original:
            original_details = (
                "<p>Conclusão original: " + html.escape(original["answer"]) + "</p>"
            )
            original_details += (
                "<ul>"
                + "".join(
                    "<li class='text'>" + markdown(note) + "</li>"
                    for note in original["uncertainties"]
                )
                + "</ul>"
            )
        content += (
            "<details class='original-history'><summary>Histórico da solução original</summary>"
            + original_details
            + history
            + "</details>"
        )
    else:
        content += history
    return content


def export(archive, assembly, output):
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    library = Path(__file__).resolve().parents[2] / "nofluxo_estudos/assets/mathjax"
    (output / "mathjax").mkdir(exist_ok=True)
    for name in ("tex-svg-full.js", "LICENSE"):
        shutil.copy2(library / name, output / "mathjax" / name)
    (output / "enriched-archive.json").write_text(
        json.dumps(assembly, ensure_ascii=False, indent=2) + "\n"
    )
    keys = output / "gabaritos"
    keys.mkdir(exist_ok=True)
    copied = set()
    entries = []
    csv_rows = []
    for exam_id, exam in archive["exams"].items():
        folder = output / exam_id
        (folder / "figures").mkdir(parents=True, exist_ok=True)
        shutil.copy2(exam["source"]["path"], folder / "prova-original.pdf")
        items = [q for q in assembly["questions"] if q["transcript"]["exam"] == exam_id]
        body = []
        shared_done = set()
        for item in items:
            q = item["transcript"]
            if item["question_sha256"] != flow.question_fingerprint(q, archive):
                raise ValueError("STALE_EXPORT")
            key = item["official_key"]
            original_key = None
            for candidate in key.get("candidates", []):
                source = candidate["key_source"]
                target = keys / (source["sha256"] + ".pdf")
                if source["sha256"] not in copied:
                    if flow.p.file_hash(source["path"]) != source["sha256"]:
                        raise ValueError("KEY_SOURCE_CHANGED")
                    shutil.copy2(source["path"], target)
                    copied.add(source["sha256"])
                original_key = "../gabaritos/" + target.name

            def figures(owner):
                fragments = []
                for asset in owner.get("assets", []):
                    if flow.p.file_hash(asset["path"]) != asset["sha256"]:
                        raise ValueError("ASSET_CHANGED")
                    destination = folder / "figures" / (asset["sha256"] + ".png")
                    if not destination.exists():
                        shutil.copy2(asset["path"], destination)
                    fragments.append(
                        "<figure><img src='figures/"
                        + destination.name
                        + "' alt='"
                        + html.escape(
                            asset.get("description", "Figura original"), quote=True
                        )
                        + "'><figcaption class='caption'>Original · página "
                        + str(asset["page"])
                        + "</figcaption></figure>"
                    )
                return "".join(fragments)

            for pid in q["passage_ids"]:
                if pid in shared_done:
                    continue
                shared_done.add(pid)
                passage = archive["passages"][pid]
                body.append(
                    "<section><h3>Texto-base / figura compartilhada</h3><div class='text'>"
                    + markdown(passage["body_markdown"])
                    + "</div>"
                    + figures(passage)
                    + "</section>"
                )
                if passage.get("uncertainties"):
                    body.append(
                        "<div class='notice text'>Notas da fonte: "
                        + markdown("\n".join(passage["uncertainties"]))
                        + "</div>"
                    )
            label = ("Discursiva " if q["kind"] == "essay" else "Questão ") + str(
                q["printed_number"]
            )
            answer = (
                "Anulada"
                if key["status"] == "annulled"
                else (key["answer"] or key["status"])
            )
            if q["kind"] == "true_false" and key["status"] == "reconciled":
                answer = "Certo (C)" if key["answer"] == "C" else "Errado (E)"
            content = (
                "<article id='"
                + html.escape(q["id"], quote=True)
                + "'><h2>"
                + label
                + "</h2><div class='text'>"
                + markdown(q["stem_markdown"])
                + "</div>"
                + figures(q)
            )
            for option in q["options"]:
                content += (
                    "<p class='text'><b>"
                    + option["label"]
                    + ")</b> "
                    + (
                        markdown(option["body_markdown"])
                        if option["body_markdown"]
                        else "<span class='meta'>Alternativa apresentada como figura no original.</span>"
                    )
                    + "</p>"
                )
            if q.get("uncertainties"):
                content += (
                    "<div class='notice text'>Notas da fonte: "
                    + markdown("\n".join(q["uncertainties"]))
                    + "</div>"
                )
            if key["status"] != "not_applicable":
                content += (
                    "<details class='answer "
                    + ("annulled" if key["status"] == "annulled" else "")
                    + "'><summary>Gabarito oficial / situação</summary><p>"
                    + html.escape(answer)
                    + " · "
                    + key["status"]
                    + "</p>"
                )
                if original_key:
                    content += (
                        "<a href='" + original_key + "'>Documento do gabarito</a>"
                    )
                content += "</details>"
            if item["blind_solver"]:
                result = (
                    item["effective_solution"]
                    if item.get("editorial_accepted")
                    else item["blind_solver"]["output"]["result"]
                )
                content += "<h3>Resolução gerada · " + item["solution_status"] + "</h3>"
                for n, step in enumerate(result["steps"], 1):
                    content += (
                        "<div class='step'><h3>Passo "
                        + str(n)
                        + " — "
                        + html.escape(step["title"])
                        + "</h3><div class='text'>"
                        + markdown(step["body_markdown"])
                        + "</div>"
                    )
                    for concept in step["concepts"]:
                        content += (
                            "<div class='concept'><b>"
                            + html.escape(concept["title"])
                            + "</b><div class='text'>"
                            + markdown(concept["body_markdown"])
                            + "</div></div>"
                        )
                    content += "</div>"
                content += solution_summary(item, result)
            else:
                content += (
                    "<p class='meta'>Resolução passo a passo ainda não gerada.</p>"
                )
            content += enrichment_details(item)
            content += (
                "<p class='meta'>Classificação: "
                + (
                    "mapped · curadoria direta revisada"
                    if item.get("topic_curation_accepted")
                    else (
                        html.escape(item["classification"]["decision"]["status"])
                        if item["classification"]
                        and item["classification"].get("decision")
                        else "pendente de embeddings/Jev"
                    )
                )
                + ". Estado do fluxo: "
                + item["status"]
                + ".</p></article>"
            )
            body.append(content)
            csv_rows.append(
                {
                    "exam": exam_id,
                    "question_id": q["id"],
                    "printed_number": q["printed_number"],
                    "kind": q["kind"],
                    "key_status": key["status"],
                    "official_answer": key["answer"],
                    "solution_status": item["solution_status"],
                    "workflow_status": item["status"],
                }
            )
        title = exam["title"]
        for resource in exam.get("source_resources", []):
            source = Path(resource["path"])
            if flow.p.file_hash(source) != resource["source_render_sha256"]:
                raise ValueError("SOURCE_RESOURCE_CHANGED")
            target = folder / source.name
            shutil.copy2(source, target)
            body.append(
                "<section><h2>"
                + html.escape(resource["title"])
                + "</h2><a href='"
                + target.name
                + "'><img src='"
                + target.name
                + "' alt='Página de apoio original'></a><p class='meta'>Toque para abrir a página em resolução completa.</p></section>"
            )
        heading = (
            "<header><h1>"
            + html.escape(title)
            + "</h1><p>Arquivo local para revisão. Gabaritos oficiais separados de resoluções geradas; classificação e publicação têm gates próprios.</p><p class='notice'>A transcrição histórica pode conter anomalias do original. Anuladas não são respostas normalmente pontuáveis. Este arquivo não é uma publicação no aplicativo.</p><a href='prova-original.pdf'>Prova original</a> · <a href='../index.html'>Índice</a></header>"
        )
        if exam.get("source_provenance", {}).get("description"):
            heading += (
                "<p class='notice text'>Origem da transcrição: "
                + html.escape(exam["source_provenance"]["description"])
                + "</p>"
            )
        if exam.get("source_contains_visible_answer_marks") is True:
            heading += "<p class='notice'>O PDF original contém marcações visíveis de respostas. A fonte e a resolução não podem ser tratadas como cegas ao gabarito.</p>"
        (folder / "revisao.html").write_text(
            head(title, "../mathjax/tex-svg-full.js")
            + heading
            + "".join(body)
            + "</main></html>"
        )
        entries.append(
            {
                "exam": exam_id,
                "title": title,
                "objective": sum(x["transcript"]["kind"] != "essay" for x in items),
                "annulled": sum(
                    x["official_key"]["status"] == "annulled" for x in items
                ),
            }
        )
    with (output / "gabaritos.csv").open("w", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(csv_rows[0]))
        writer.writeheader()
        writer.writerows(csv_rows)
    table = "".join(
        "<tr><td><a href='"
        + row["exam"]
        + "/revisao.html'>"
        + html.escape(row["title"])
        + "</a></td><td>"
        + str(row["objective"])
        + "</td><td>"
        + str(row["annulled"])
        + "</td></tr>"
        for row in entries
    )
    counts = {
        status: sum(
            q["official_key"]["status"] == status for q in assembly["questions"]
        )
        for status in {q["official_key"]["status"] for q in assembly["questions"]}
    }
    reviewed = sum(q["solution_status"] == "reviewed" for q in assembly["questions"])
    notice = (
        str(counts.get("reconciled", 0))
        + " respostas reconciliadas, "
        + str(counts.get("annulled", 0))
        + " anulações e "
        + str(counts.get("not_applicable", 0))
        + " discursivas sem gabarito objetivo."
    )
    (output / "index.html").write_text(
        head("Provas de Perito — gabaritos e fluxo completo")
        + "<header><h1>Provas de Perito — revisão do acervo</h1><p>"
        + notice
        + "</p><p>Resoluções revisadas: "
        + str(reviewed)
        + ". Itens prontos para revisão editorial: "
        + str(assembly["summary"]["ready_for_editorial_review"])
        + ". Os estados individuais registram classificação e resoluções ainda pendentes.</p><a href='gabaritos.csv'>CSV dos gabaritos</a> · <a href='enriched-archive.json'>JSON completo e estados</a></header><section><table><tr><th>Caderno</th><th>Objetivas</th><th>Anuladas</th></tr>"
        + table
        + "</table></section></main></html>"
    )
    return {
        "output": str(output),
        "exams": len(entries),
        "questions": len(csv_rows),
        "key_documents": len(copied),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True)
    parser.add_argument("--assembly", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    print(
        json.dumps(
            export(flow.read(args.archive), flow.read(args.assembly), args.output)
        )
    )
