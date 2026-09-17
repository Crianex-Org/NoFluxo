/// Extração de códigos de `expressao_logica` (JSONB das RPCs
/// `get_pre_requisitos_materia` / `get_equivalencias_materia`).
///
/// Espelha `getCodigosFromExpressaoLogica` do site
/// (src/lib/utils/expressao-logica.ts), que aceita dois formatos:
/// - Recursivo: `"COD"` ou `{ "operador": "OU"|"E", "condicoes": [...] }`
/// - Legado: `{ "materias": ["COD1", ...], "operador": "OU"|"E"|null }`
library;

/// Todos os códigos de matéria citados na expressão, normalizados
/// (trim + maiúsculas), sem repetição e na ordem em que aparecem.
List<String> codigosDaExpressaoLogica(dynamic expressao) {
  final vistos = <String>{};
  final saida = <String>[];

  void coletar(dynamic no) {
    if (no == null) return;
    if (no is String) {
      final codigo = no.trim().toUpperCase();
      if (codigo.isNotEmpty && vistos.add(codigo)) saida.add(codigo);
      return;
    }
    if (no is Map) {
      final condicoes = no['condicoes'];
      if (condicoes is List) {
        condicoes.forEach(coletar);
        return;
      }
      final materias = no['materias'];
      if (materias is List) {
        for (final m in materias) {
          coletar(m?.toString());
        }
      }
    }
  }

  coletar(expressao);
  return saida;
}
