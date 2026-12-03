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
  python scraping_ppc.py --lista --somente-lista  # só valida a descoberta, sem baixar PDFs

Otimizações (para os ~158 cursos do --lista):
  - download em streaming (chunks de 1 MB, SHA-256 incremental): um PDF de
    38 MB nunca é carregado inteiro na memória;
  - cache: na 2ª execução, um HEAD no verProducao confere a URL final e o
    Content-Length; se o arquivo local já tem o mesmo tamanho e o href do
    verProducao não mudou, o download é pulado (status "ok_cached").
    Use --force para baixar tudo de novo;
  - paralelismo limitado (--workers, padrão 3, uma sessão por worker):
    o gargalo é rede/SIGAA, não CPU — 3 workers já cortam o tempo
    sequencial sem sobrecarregar o servidor. O --delay continua valendo
    entre inícios de tarefas no mesmo worker.
  - o manifest anterior (out/manifest.json) é lido como cache; PDFs
    baixados fora do manifest (só o arquivo no disco) não contam como cache.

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
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests

BASE = "https://sigaa.unb.br/sigaa/public/curso"
LISTA_URL = f"{BASE}/lista.jsf?nivel=G&aba=p-graduacao"

MAX_RETRIES = 4
RETRY_DELAY_SEC = 12


def request_with_retry(
    session, url, max_retries=MAX_RETRIES, delay=RETRY_DELAY_SEC, **kwargs
):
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
            print(
                f"  Erro de conexão/SSL (tentativa {attempt + 1}/{max_retries}): {type(e).__name__}. Aguardando {delay}s..."
            )
            time.sleep(delay)
    raise RuntimeError("max_retries deve ser maior que zero")


def slugify(texto):
    import unicodedata

    t = (
        unicodedata.normalize("NFKD", texto or "")
        .encode("ASCII", "ignore")
        .decode("ASCII")
    )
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


def _carregar_cache(out_dir):
    """Manifest anterior -> {id_sigaa: registro} (só entradas com PDF baixado)."""
    path = os.path.join(out_dir, "manifest.json")
    cache = {}
    try:
        with open(path, encoding="utf-8") as f:
            for reg in json.load(f):
                if (
                    isinstance(reg, dict)
                    and reg.get("status") in ("ok", "ok_cached")
                    and reg.get("pdf_local")
                ):
                    cache[reg.get("id_sigaa")] = reg
    except (OSError, ValueError):
        pass
    return cache


def _tentar_head(session, url):
    """HEAD no verProducao: segue o redirect até arquivos.unb.br e devolve
    (url_final, content_length, content_type). Falha -> None (fallback: GET)."""
    for attempt in range(3):
        try:
            r = session.head(url, timeout=30, allow_redirects=True)
            if r.status_code == 200:
                length = r.headers.get("Content-Length")
                return (
                    r.url,
                    int(length) if length and length.isdigit() else None,
                    r.headers.get("Content-Type", ""),
                )
            return None
        except Exception:
            if attempt == 2:
                return None
            time.sleep(2)
    return None


def _baixar_pdf_stream(session, url, destino_tmp):
    """GET em streaming (chunks de 1 MB, SHA-256 incremental).
    Retorna (bytes, sha256, url_final, content_type). Nunca carrega o PDF
    inteiro na memória — um PPC de 38 MB é escrito direto em disco."""
    rpdf = request_with_retry(session, url, stream=True)
    ctype = rpdf.headers.get("Content-Type", "")
    sha, total = hashlib.sha256(), 0
    with open(destino_tmp, "wb") as f:
        for chunk in rpdf.iter_content(chunk_size=1024 * 1024):
            if not chunk:
                continue
            f.write(chunk)
            sha.update(chunk)
            total += len(chunk)
    return total, sha.hexdigest(), rpdf.url, ctype


def _extrair_texto_pdf(pdf_path):
    """Extração opcional de texto (só se pypdf estiver instalado)."""
    try:
        from pypdf import PdfReader

        reader = PdfReader(pdf_path)
        txt = "\n".join((p.extract_text() or "") for p in reader.pages)
        txt_path = pdf_path.replace(".pdf", ".txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            f.write(txt)
        return txt_path, len(reader.pages)
    except ImportError:
        return None, None


def coletar_curso(
    session, alvo, out_dir, cache=None, cache_vivo=None, lock=None, force=False
):
    """Coleta o PPC de UMA LINHA do site (um curso/turno).

    Cada linha de lista.jsf é um alvo separado — mesmo nome, outro turno
    ou outro id pode ter outro PPC, por isso não há dedup por nome.
    O cache só pula o download quando o href do verProducao é o mesmo
    e o arquivo local já tem o tamanho esperado (ou o SHA do manifest).
    """
    cache = cache or {}
    cache_vivo = cache_vivo if cache_vivo is not None else {}
    id_curso = alvo["id_sigaa"]
    nome_curso = alvo.get("nome") or ""
    turno = alvo.get("turno") or ""
    rotulo = f"{nome_curso} ({turno})" if turno else nome_curso
    ppp_url = f"{BASE}/ppp.jsf?lc=pt_BR&id={id_curso}&nivel=G"
    print(f"[{id_curso}] {rotulo} -> {ppp_url}")
    resp = request_with_retry(session, ppp_url)
    if resp.status_code != 200:
        return {
            "id_sigaa": id_curso,
            "nome": nome_curso,
            "turno": turno,
            "ppp_url": ppp_url,
            "status": f"http_{resp.status_code}_ppp",
        }

    verprod = extrair_verproducao(resp.text)
    import html as _html

    _ppp_txt = _html.unescape(resp.text)
    registro = {
        "id_sigaa": id_curso,
        "nome": nome_curso,
        "turno": turno,
        "ppp_url": ppp_url,
        "ppp_tem_texto": "Projeto Pedag" in _ppp_txt,
        "verproducao_href": verprod,
    }

    slug = slugify(nome_curso or f"curso-{id_curso}")
    if turno:
        slug = f"{slug}-{slugify(turno)}"

    if not verprod:
        # Fallback 1: o próprio HTML do ppp.jsf já é o PPC resumido.
        txt_path = os.path.join(out_dir, f"{slug}-{id_curso}-ppp.txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            f.write(texto_limpo(resp.text))
        registro.update(
            {
                "status": "sem_pdf_no_sigaa",
                "ppp_txt": txt_path,
                "fallback": "buscar PDF no site do curso/unidade, em arquivos.unb.br ou no SEI/Boletim (ver README.md)",
            }
        )
        print(
            f"  sem link 'Baixar Arquivo' no SIGAA — texto do ppp.jsf salvo em {txt_path}"
        )
        return registro

    pdf_url = requests.compat.urljoin(
        "https://sigaa.unb.br/", verprod.replace("&&", "&")
    )
    registro["verproducao_url"] = pdf_url

    # Cache em memória (mesma execução): outra linha com o mesmo verProducao
    # já baixou este PDF — reaproveita sem nem pedir o HEAD.
    if not force and verprod in cache_vivo:
        anterior = cache_vivo[verprod]
        registro.update(
            {
                "status": "ok_cached",
                "pdf_local": anterior["pdf_local"],
                "pdf_bytes": anterior["pdf_bytes"],
                "pdf_sha256": anterior["pdf_sha256"],
                "pdf_url_final": anterior.get("pdf_url_final"),
            }
        )
        print(
            f"  cache (mesma execução): {os.path.basename(anterior['pdf_local'])} ({anterior['pdf_bytes']/1e6:.1f} MB)"
        )
        return registro

    # Cache em disco (execuções anteriores): HEAD confere URL final e tamanho.
    anterior = None if force else cache.get(id_curso)
    if (
        anterior
        and anterior.get("verproducao_href") == verprod
        and anterior.get("pdf_local")
    ):
        local = anterior["pdf_local"]
        if os.path.exists(local) and os.path.getsize(local) == anterior.get(
            "pdf_bytes"
        ):
            head = _tentar_head(session, pdf_url)
            if head is None or (head[1] is None or head[1] == anterior["pdf_bytes"]):
                registro.update(
                    {
                        "status": "ok_cached",
                        "pdf_local": local,
                        "pdf_bytes": anterior["pdf_bytes"],
                        "pdf_sha256": anterior.get("pdf_sha256"),
                        "pdf_url_final": anterior.get("pdf_url_final"),
                    }
                )
                if lock:
                    with lock:
                        cache_vivo[verprod] = registro
                else:
                    cache_vivo[verprod] = registro
                print(
                    f"  cache: {os.path.basename(local)} ({anterior['pdf_bytes']/1e6:.1f} MB) — sem baixar de novo"
                )
                return registro

    # Download em streaming para arquivo temporário, só depois renomeia.
    nome_pdf = None
    head = _tentar_head(session, pdf_url)
    if head and head[0]:
        nome_pdf = os.path.basename(head[0].split("?")[0])
    if not nome_pdf or not nome_pdf.lower().endswith(".pdf"):
        nome_pdf = f"{slug}-{id_curso}.pdf"
    pdf_path = os.path.join(out_dir, nome_pdf)
    tmp_path = pdf_path + ".part"
    total, sha, final_url, ctype = _baixar_pdf_stream(session, pdf_url, tmp_path)
    if "pdf" not in ctype.lower():
        os.path.exists(tmp_path) and os.remove(tmp_path)
        registro.update({"status": f"pdf_http_200_{ctype}", "pdf_url_final": final_url})
        print(f"  verProducao não devolveu PDF: {ctype} -> {final_url}")
        return registro
    os.replace(tmp_path, pdf_path)
    registro.update(
        {
            "status": "ok",
            "pdf_local": pdf_path,
            "pdf_bytes": total,
            "pdf_sha256": sha,
            "pdf_url_final": final_url,
        }
    )
    print(f"  OK: {nome_pdf} ({total/1e6:.1f} MB) <- {final_url}")
    if lock:
        with lock:
            cache_vivo[verprod] = registro
    else:
        cache_vivo[verprod] = registro

    txt_path, paginas = _extrair_texto_pdf(pdf_path)
    if txt_path:
        registro["pdf_txt"] = txt_path
        registro["pdf_paginas"] = paginas
    return registro


def _reparar_nome(nome):
    """Decodifica entidades HTML e desfaz mojibake UTF-8 lido como Latin-1.

    O SIGAA devolve nomes como ``ADMINISTRA&#199;&#195;O`` — entidades
    numéricas que são exatamente Ç (&#199;) e Ã (&#195;), ou seja, o nome
    correto é ``ADMINISTRAÇÃO`` depois de ``html.unescape``. Se além
    disso o texto vier com mojibake (ex.: ``ADMINISTRAÃ‡ÃƒO``), a
    tentativa latin-1 -> utf-8 o restaura; quando o nome já está certo
    a tentativa falha (Ã isolado não é UTF-8 válido) e o nome é mantido.
    """
    import html as _html

    nome = _html.unescape(nome or "")
    nome = _html.unescape(nome)
    # Mojibake: bytes UTF-8 lidos como Windows-1252 (ex.: Ç vira Ã‡, com
    # ‡ = byte 0x87 e ƒ = byte 0x83, que nem existem em Latin-1).
    for codec in ("cp1252", "latin-1"):
        try:
            reparado = nome.encode(codec).decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            continue
        if reparado != nome:
            return reparado
    return nome


def descobrir_cursos(session):
    """lista.jsf -> [ {id_sigaa, nome, turno, grau} ] — UM POR LINHA do site.

    Cada linha de lista.jsf é um alvo separado, mesmo que o nome se repita:
    Direito diurno (414220) e Direito noturno (414221) são linhas diferentes
    e podem ter PPCs diferentes — por isso NÃO há dedup por nome, só por
    (id, nome, turno) exatos (a mesma linha repetida no HTML).
    Colunas da linha (ordem do SIGAA): nome, grau/tipo, turno, sede, ...
    """
    resp = request_with_retry(session, LISTA_URL)
    cursos = []
    linhas = re.findall(r"(?is)<tr[^>]*>(.*?)</tr>", resp.text)
    blocos = linhas if linhas else [resp.text]
    for bloco in blocos:
        m_link = re.search(r"portal\.jsf\?id=(\d+)", bloco)
        if not m_link:
            continue
        tds = [
            re.sub(r"\s+", " ", re.sub(r"(?is)<[^>]+>", " ", td)).strip()
            for td in re.findall(r"(?is)<td[^>]*>(.*?)</td>", bloco)
        ]
        if not tds:
            continue
        nome = _reparar_nome(tds[0])
        if nome.lower() in {"curso", "cursos", "nome", "visualizar página do curso"}:
            continue
        cursos.append(
            {
                "id_sigaa": int(m_link.group(1)),
                "nome": nome,
                "grau": _reparar_nome(tds[1]) if len(tds) > 1 else "",
                "turno": _reparar_nome(tds[2]) if len(tds) > 2 else "",
            }
        )
    # dedup só da linha exata repetida
    vistos, out = set(), []
    for c in cursos:
        chave = (c["id_sigaa"], c["nome"], c["turno"])
        if chave not in vistos:
            vistos.add(chave)
            out.append(c)
    return out


def main():
    ap = argparse.ArgumentParser(
        description="Coletor de PPC da UnB (SIGAA -> verProducao -> PDF)"
    )
    ap.add_argument(
        "--ids",
        nargs="+",
        type=int,
        default=[],
        help="IDs SIGAA dos cursos (ex.: 414924)",
    )
    ap.add_argument(
        "--nomes",
        nargs="+",
        default=[],
        help="Nomes (na mesma ordem dos --ids), opcional",
    )
    ap.add_argument(
        "--lista", action="store_true", help="Descobrir todos os cursos em lista.jsf"
    )
    ap.add_argument(
        "--somente-lista",
        action="store_true",
        help="Com --lista, só valida a descoberta (nomes/ids) e grava o manifest, sem baixar PDFs",
    )
    ap.add_argument(
        "--out", default="ppc", help="Diretório de saída (PDFs + manifest.json)"
    )
    ap.add_argument("--delay", type=float, default=2.0, help="Pausa entre cursos (s)")
    ap.add_argument(
        "--workers",
        type=int,
        default=3,
        help="Downloads em paralelo (padrão 3; 1 = sequencial)",
    )
    ap.add_argument(
        "--force",
        action="store_true",
        help="Ignora o cache e baixa todos os PDFs de novo",
    )
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    session = requests.Session()
    session.headers.update({"User-Agent": "Mozilla/5.0"})

    alvos = []
    if args.lista:
        alvos = descobrir_cursos(session)
        print(f"{len(alvos)} linhas (curso/turno) encontradas em lista.jsf")
        for c in alvos[:5]:
            print(f"  {c['id_sigaa']} {c['nome']} ({c['turno']})")
        if args.somente_lista:
            manifest_path = os.path.join(args.out, "manifest.json")
            with open(manifest_path, "w", encoding="utf-8") as f:
                json.dump(
                    [{**c, "status": "descoberto"} for c in alvos],
                    f,
                    ensure_ascii=False,
                    indent=2,
                )
            print(f"Descoberta validada, sem baixar PDFs. Manifest: {manifest_path}")
            return 0
    for i, cid in enumerate(args.ids):
        nome = args.nomes[i] if i < len(args.nomes) else ""
        alvos.append({"id_sigaa": cid, "nome": nome, "turno": "", "grau": ""})
    if not alvos:
        ap.error("informe --ids e/ou --lista")

    cache = _carregar_cache(args.out)
    if cache and not args.force:
        print(
            f"Cache: {len(cache)} PDFs já baixados antes (serão pulados se não mudaram)"
        )
    cache_vivo, lock = {}, threading.Lock()

    def _rodar(alvo):
        # Uma sessão por worker: requests.Session não é feita para
        # compartilhar entre threads.
        sess = requests.Session()
        sess.headers.update({"User-Agent": "Mozilla/5.0"})
        try:
            reg = coletar_curso(
                sess,
                alvo,
                args.out,
                cache=cache,
                cache_vivo=cache_vivo,
                lock=lock,
                force=args.force,
            )
        except Exception as e:
            print(f"  ERRO [{alvo['id_sigaa']}]: {e}")
            reg = {
                "id_sigaa": alvo["id_sigaa"],
                "nome": alvo.get("nome"),
                "turno": alvo.get("turno"),
                "status": f"erro: {e}",
            }
        time.sleep(args.delay)
        return reg

    if args.workers and args.workers > 1:
        with ThreadPoolExecutor(max_workers=args.workers) as ex:
            manifest = list(ex.map(_rodar, alvos))
    else:
        manifest = [_rodar(a) for a in alvos]

    manifest_path = os.path.join(args.out, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    ok = sum(1 for m in manifest if m.get("status") == "ok")
    cached = sum(1 for m in manifest if m.get("status") == "ok_cached")
    sem = sum(1 for m in manifest if m.get("status") == "sem_pdf_no_sigaa")
    print(
        f"\n{ok} PDFs baixados, {cached} reaproveitados do cache, {sem} linhas sem PDF no SIGAA, {len(manifest)-ok-cached-sem} com erro. Manifest: {manifest_path}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
