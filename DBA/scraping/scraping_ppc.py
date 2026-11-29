"""
Coletor de PPC (Projeto Pedagógico do Curso) da UnB para o NoFluxo.

Complementa DBA/scraping/scraping_ementa.py, que já faz:
  lista.jsf -> portal.jsf?id=<id_curso> -> curriculo.jsf (estrutura curricular)

Este script aproveita a MESMA página do curso (portal.jsf) e o MESMO id:
  portal.jsf?id=<id_curso> -> ppp.jsf?id=<id_curso> -> verProducao -> PDF

Cadeia confirmada ao vivo em 29/11/2026 (Eng. Software, Eng. Produção,
Pedagogia, Direito, Ciências Naturais):
  1. GET https://sigaa.unb.br/sigaa/public/curso/lista.jsf?nivel=G&aba=p-graduacao
     - cada linha tem <a href="portal.jsf?id=414924..." title="Visualizar Página do Curso">
  2. GET .../public/curso/portal.jsf?id=414924&lc=pt_BR&nivel=G
     - links irmãos na mesma página:
         curriculo.jsf?lc=pt_BR&id=414924  (estrutura curricular - já coletada)
         ppp.jsf?lc=pt_BR&id=414924       (Projeto Pedagógico do Curso)
  3. GET .../public/curso/ppp.jsf?lc=pt_BR&id=414924&nivel=G
     - texto do PPC (Perfil, Competências, Metodologia, Avaliação) em HTML
     - no fim: <a href="/sigaa/verProducao?idProducao=3796078&&key=..."> Baixar Arquivo </a>
  4. GET https://sigaa.unb.br/sigaa/verProducao?idProducao=...&key=...
     - redirect 302 para https://arquivos.unb.br/arquivos/.../PPC_....pdf
     - Content-Type: application/pdf (ex.: Eng. Software, 4,6 MB, PPC_Software_2025_12_12.pdf)

Quando NÃO há PDF no SIGAA (link "Baixar Arquivo" ausente):
  - status = "sem_pdf_no_sigaa"
  - salva o texto HTML do ppp.jsf como fallback (ele JÁ é o PPC resumido no SIGAA)
  - registra no manifest para busca manual nas fontes de fallback (ver README.md):
      1. site do curso / da unidade (ex.: software.unb.br/matriz-curricular/)
      2. arquivos.unb.br (onde o verProducao hospeda os PDFs)
      3. SEI / Boletim de Atos Oficiais (resolução que aprova o PPC)
    Não inventar URL de PDF: se não há link no ppp.jsf, não há PDF oficial
    descobrível por esse caminho.

Uso:
  python scraping_ppc.py --ids 414924 414326 414230
  python scraping_ppc.py --ids 414924 --out ./ppc
  python scraping_ppc.py --lista   # descobre todos os cursos em lista.jsf (lento)

Requisitos: requests (já em DBA/scraping/requirements.txt).
Extração de texto do PDF é opcional: se `pypdf` estiver instalado, gera
um .txt lado a lado; sem ele, só baixa o PDF e o manifest.
"""

import argparse
import hashlib
import json
import os
import re
import sys
import time

import requests

BASE = "https://sigaa.unb.br/sigaa/public/curso"
LISTA_URL = f"{BASE}/lista.jsf?nivel=G&aba=p-graduacao"

MAX_RETRIES = 4
RETRY_DELAY_SEC = 12


def request_with_retry(session, url, max_retries=MAX_RETRIES, delay=RETRY_DELAY_SEC, **kwargs):
    """Mesmo padrão de scraping_ementa.py: retentativas em SSL/conexão."""
    for attempt in range(max_retries):
        try:
            return session.get(url, timeout=60, **kwargs)
        except (
            requests.exceptions.SSLError,
            requests.exceptions.ConnectionError,
            requests.exceptions.ReadTimeout,
        ) as e:
            if attempt == max_retries - 1:
                raise
            print(f"  Erro de conexão/SSL (tentativa {attempt + 1}/{max_retries}): {type(e).__name__}. Aguardando {delay}s...")
            time.sleep(delay)
    raise RuntimeError("max_retries deve ser maior que zero")


def slugify(texto):
    import unicodedata

    t = unicodedata.normalize("NFKD", texto or "").encode("ASCII", "ignore").decode("ASCII")
    t = re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")
    return t or "curso"


def extrair_links_portal(html):
    """Da página portal.jsf: retorna dict com ppp_url e curriculo_url (relativas)."""
    out = {}
    for href in re.findall(r'href="([^"]+)"', html):
        if "ppp.jsf" in href:
            out["ppp"] = href
        elif "curriculo.jsf" in href:
            out["curriculo"] = href
    return out


def extrair_verproducao(html_ppp):
    """Do HTML do ppp.jsf: href do 'Baixar Arquivo' (/sigaa/verProducao?...)."""
    m = re.search(r'href="([^"]*verProducao[^"]*)"', html_ppp)
    return m.group(1) if m else None


def texto_limpo(html):
    """Texto visível do ppp.jsf, sem tags/scripts — fallback quando não há PDF."""
    html = re.sub(r"(?is)<(script|style).*?</\1>", " ", html)
    html = re.sub(r"(?is)<[^>]+>", " ", html)
    html = re.sub(r"\s+", " ", html)
    return html.strip()


def coletar_curso(session, id_curso, nome_curso, out_dir):
    ppp_url = f"{BASE}/ppp.jsf?lc=pt_BR&id={id_curso}&nivel=G"
    print(f"[{id_curso}] {nome_curso or ''} -> {ppp_url}")
    resp = request_with_retry(session, ppp_url)
    if resp.status_code != 200:
        return {"id_sigaa": id_curso, "nome": nome_curso, "ppp_url": ppp_url,
                "status": f"http_{resp.status_code}_ppp"}

    verprod = extrair_verproducao(resp.text)
    import html as _html
    _ppp_txt = _html.unescape(resp.text)
    registro = {
        "id_sigaa": id_curso,
        "nome": nome_curso,
        "ppp_url": ppp_url,
        "ppp_tem_texto": "Projeto Pedag" in _ppp_txt,
        "verproducao_href": verprod,
    }

    slug = slugify(nome_curso or f"curso-{id_curso}")

    if not verprod:
        # Fallback 1: o próprio HTML do ppp.jsf já é o PPC resumido.
        txt_path = os.path.join(out_dir, f"{slug}-{id_curso}-ppp.txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            f.write(texto_limpo(resp.text))
        registro.update({"status": "sem_pdf_no_sigaa", "ppp_txt": txt_path,
                         "fallback": "buscar PDF no site do curso/unidade, em arquivos.unb.br ou no SEI/Boletim (ver README.md)"})
        print(f"  sem link 'Baixar Arquivo' no SIGAA — texto do ppp.jsf salvo em {txt_path}")
        return registro

    pdf_url = requests.compat.urljoin("https://sigaa.unb.br/", verprod.replace("&&", "&"))
    registro["verproducao_url"] = pdf_url
    rpdf = request_with_retry(session, pdf_url)
    ctype = rpdf.headers.get("Content-Type", "")
    final_url = rpdf.url
    registro["pdf_url_final"] = final_url

    if rpdf.status_code != 200 or "pdf" not in ctype.lower():
        registro.update({"status": f"pdf_http_{rpdf.status_code}_{ctype}", "pdf_url_final": final_url})
        print(f"  verProducao não devolveu PDF: HTTP {rpdf.status_code} {ctype} -> {final_url}")
        return registro

    # Nome do arquivo final (arquivos.unb.br/.../PPC_....pdf) quando houver.
    nome_pdf = os.path.basename(final_url.split("?")[0]) or f"ppc-{id_curso}.pdf"
    if not nome_pdf.lower().endswith(".pdf"):
        nome_pdf = f"{slug}-{id_curso}.pdf"
    pdf_path = os.path.join(out_dir, nome_pdf)
    with open(pdf_path, "wb") as f:
        f.write(rpdf.content)
    registro.update({
        "status": "ok",
        "pdf_local": pdf_path,
        "pdf_bytes": len(rpdf.content),
        "pdf_sha256": hashlib.sha256(rpdf.content).hexdigest(),
    })
    print(f"  OK: {nome_pdf} ({len(rpdf.content)/1e6:.1f} MB) <- {final_url}")

    # Extração de texto opcional (só se pypdf estiver instalado).
    try:
        from pypdf import PdfReader

        reader = PdfReader(pdf_path)
        txt = "\n".join((p.extract_text() or "") for p in reader.pages)
        txt_path = pdf_path.replace(".pdf", ".txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            f.write(txt)
        registro["pdf_txt"] = txt_path
        registro["pdf_paginas"] = len(reader.pages)
    except ImportError:
        pass
    return registro


def descobrir_cursos(session):
    """lista.jsf -> [(id_curso, nome)] — mesmo ponto de partida de scraping_ementa.py."""
    resp = request_with_retry(session, LISTA_URL)
    # Cada linha: <td>NOME DO CURSO</td> ... portal.jsf?id=NNNN
    cursos = []
    for m in re.finditer(
        r"<td>\s*([^<]{3,80}?)\s*</td>.*?(?:portal\.jsf\?id=(\d+))",
        resp.text, re.DOTALL,
    ):
        nome = re.sub(r"\s+", " ", m.group(1)).strip()
        cursos.append((int(m.group(2)), nome))
    # dedup por id, mantendo ordem
    vistos, out = set(), []
    for cid, nome in cursos:
        if cid not in vistos:
            vistos.add(cid)
            out.append((cid, nome))
    return out


def main():
    ap = argparse.ArgumentParser(description="Coletor de PPC da UnB (SIGAA -> verProducao -> PDF)")
    ap.add_argument("--ids", nargs="+", type=int, default=[], help="IDs SIGAA dos cursos (ex.: 414924)")
    ap.add_argument("--nomes", nargs="+", default=[], help="Nomes (na mesma ordem dos --ids), opcional")
    ap.add_argument("--lista", action="store_true", help="Descobrir todos os cursos em lista.jsf")
    ap.add_argument("--out", default="ppc", help="Diretório de saída (PDFs + manifest.json)")
    ap.add_argument("--delay", type=float, default=2.0, help="Pausa entre cursos (s)")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    session = requests.Session()
    session.headers.update({"User-Agent": "Mozilla/5.0"})

    alvos = []
    if args.lista:
        alvos = descobrir_cursos(session)
        print(f"{len(alvos)} cursos encontrados em lista.jsf")
    for i, cid in enumerate(args.ids):
        nome = args.nomes[i] if i < len(args.nomes) else ""
        alvos.append((cid, nome))
    if not alvos:
        ap.error("informe --ids e/ou --lista")

    manifest = []
    for cid, nome in alvos:
        try:
            manifest.append(coletar_curso(session, cid, nome, args.out))
        except Exception as e:
            print(f"  ERRO [{cid}]: {e}")
            manifest.append({"id_sigaa": cid, "nome": nome, "status": f"erro: {e}"})
        time.sleep(args.delay)

    manifest_path = os.path.join(args.out, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    ok = sum(1 for m in manifest if m.get("status") == "ok")
    sem = sum(1 for m in manifest if m.get("status") == "sem_pdf_no_sigaa")
    print(f"\n{ok} PDFs baixados, {sem} cursos sem PDF no SIGAA, {len(manifest)-ok-sem} com erro. Manifest: {manifest_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
