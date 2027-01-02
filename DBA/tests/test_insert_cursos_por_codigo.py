"""Loader de cursos: o curso e identificado pelo codigo do curriculo, nunca pelo nome."""

import importlib.util
import sys
import types
from pathlib import Path

DBA_DIR = Path(__file__).resolve().parents[1]


def _carregar_loader():
    fake_sb = types.ModuleType("supabase")
    fake_sb.create_client = lambda *a, **k: None
    fake_cfg = types.ModuleType("config")
    fake_cfg.PASTA_ESTRUTURAS = DBA_DIR
    fake_cfg.PASTA_MATERIAS = DBA_DIR
    fake_cfg.SUPABASE_URL = "x"
    fake_cfg.SUPABASE_KEY = "x"
    fake_cfg.UNIVERSIDADE = "unb"
    antigos = {k: sys.modules.get(k) for k in ("supabase", "config")}
    path_antigo = list(sys.path)
    sys.modules["supabase"] = fake_sb
    sys.modules["config"] = fake_cfg
    sys.path.insert(0, str(DBA_DIR / "database"))
    try:
        modulo = "database/01_insert_cursos_matrizes_materias"
        caminho = DBA_DIR / (modulo + ".py")
        spec = importlib.util.spec_from_file_location("ins_cursos", caminho)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        sys.path[:] = path_antigo
        for k, v in antigos.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


def test_codigo_novo_nao_reaproveita_curso_homonimo():
    loader = _carregar_loader()
    loader.DRY_RUN = True
    turismo = {
        "id_curso": 6271,
        "nome_curso": "TURISMO",
        "tipo_curso": "Bacharelado",
        "turno": "DIURNO",
    }
    loader.CACHE_CURSOS_BY_ID[6271] = turismo
    if hasattr(loader, "CACHE_CURSOS_BY_NOME"):
        loader.CACHE_CURSOS_BY_NOME[("TURISMO", "DIURNO", "Bacharelado")] = 6271

    resultado = loader.get_or_create_curso("2684", "TURISMO", "Bacharelado", "Diurno")

    assert resultado != 6271
    assert loader.get_or_create_curso("6271", "TURISMO", "Bacharelado") == 6271
