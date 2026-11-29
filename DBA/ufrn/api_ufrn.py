"""Cliente M2M da API da UFRN (api.ufrn.br), só leitura.

O catálogo (cursos, currículos e componentes) é público para o token de cliente
(`client_credentials`); o histórico do aluno não é, e fica no backend, com o token
do próprio aluno. Credenciais vêm do ambiente: UFRN_M2M_CLIENT_ID,
UFRN_M2M_CLIENT_SECRET e UFRN_API_KEY. Nenhum valor é impresso.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Iterator, Optional

URL_TOKEN = "https://autenticacao.ufrn.br/authz-server/oauth/token"
URL_API = "https://api.ufrn.br"
TAMANHO_PAGINA = 100

# (url, headers, method) -> (status, corpo)
Transporte = Callable[[str, dict, str], "tuple[int, bytes]"]


def _transporte_urllib(url: str, headers: dict, method: str) -> "tuple[int, bytes]":
    req = urllib.request.Request(url, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


class ErroApiUfrn(RuntimeError):
    pass


class ApiUfrn:
    def __init__(
        self,
        client_id: str,
        client_secret: str,
        api_key: str,
        transporte: Transporte = _transporte_urllib,
        pausa_s: float = 0.1,
        tentativas: int = 3,
        dormir: Callable[[float], None] = time.sleep,
    ):
        if not (client_id and client_secret and api_key):
            raise ErroApiUfrn(
                "Credenciais M2M da UFRN ausentes (UFRN_M2M_CLIENT_ID, "
                "UFRN_M2M_CLIENT_SECRET, UFRN_API_KEY)."
            )
        self._cid, self._secret, self._key = client_id, client_secret, api_key
        self._transporte = transporte
        self._pausa = pausa_s
        self._tentativas = tentativas
        self._dormir = dormir
        self._token: Optional[str] = None
        self.chamadas = 0

    @classmethod
    def do_ambiente(cls, **kw: Any) -> "ApiUfrn":
        return cls(
            os.getenv("UFRN_M2M_CLIENT_ID", ""),
            os.getenv("UFRN_M2M_CLIENT_SECRET", ""),
            os.getenv("UFRN_API_KEY", ""),
            **kw,
        )

    def _obter_token(self) -> str:
        q = urllib.parse.urlencode(
            {
                "client_id": self._cid,
                "client_secret": self._secret,
                "grant_type": "client_credentials",
            }
        )
        status, corpo = self._transporte(f"{URL_TOKEN}?{q}", {}, "POST")
        if status != 200:
            raise ErroApiUfrn(f"token M2M recusado (HTTP {status})")
        token = json.loads(corpo).get("access_token")
        if not token:
            raise ErroApiUfrn("token M2M sem access_token")
        return token

    def get(self, caminho: str, **params: Any) -> Any:
        """GET com novo token em 401 e espera crescente em 429/5xx. Corpo vazio -> None."""
        url = URL_API + caminho
        if params:
            url += "?" + urllib.parse.urlencode(params)
        for tentativa in range(self._tentativas):
            if self._token is None:
                self._token = self._obter_token()
            headers = {
                "Authorization": f"Bearer {self._token}",
                "x-api-key": self._key,
                "Accept": "application/json",
            }
            status, corpo = self._transporte(url, headers, "GET")
            self.chamadas += 1
            if self._pausa:
                self._dormir(self._pausa)
            if status == 200:
                return json.loads(corpo) if corpo.strip() else None
            if status == 401:
                self._token = None
            elif status == 429 or status >= 500:
                self._dormir(2**tentativa)
            else:
                raise ErroApiUfrn(f"GET {caminho} -> HTTP {status}")
        raise ErroApiUfrn(f"GET {caminho} falhou após {self._tentativas} tentativas")

    def paginar(self, caminho: str, **params: Any) -> Iterator[dict]:
        offset = 0
        while True:
            pagina = (
                self.get(caminho, limit=TAMANHO_PAGINA, offset=offset, **params) or []
            )
            yield from pagina
            if len(pagina) < TAMANHO_PAGINA:
                return
            offset += TAMANHO_PAGINA

    # --- catálogo ---------------------------------------------------------

    def curriculo(self, id_curriculo: int) -> Optional[dict]:
        """O que a API chama de matriz curricular é o currículo (`id-curriculo` do discente)."""
        return self.get(f"/curso/v1/matrizes-curriculares/{int(id_curriculo)}")

    def curriculos_do_curso(self, id_curso: int) -> list:
        return list(
            self.paginar(
                "/curso/v1/matrizes-curriculares", **{"id-curso": int(id_curso)}
            )
        )

    def curriculos_ativos(self) -> list:
        return list(self.paginar("/curso/v1/matrizes-curriculares", ativo="true"))

    def curso(self, id_curso: int) -> Optional[dict]:
        return self.get(f"/curso/v1/cursos/{int(id_curso)}")

    def cursos_graduacao(self) -> list:
        return list(self.paginar("/curso/v1/cursos", nivel="G"))

    def componentes_do_curriculo(self, id_curriculo: int) -> list:
        return list(
            self.paginar(
                "/curso/v1/componentes-curriculares",
                **{"id-matriz-curricular": int(id_curriculo)},
            )
        )
