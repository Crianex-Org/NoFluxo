import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Unidade de exibição das cargas no fluxograma (totais das colunas, chip
/// dos cards e detalhes da matéria) — alternada no sheet "Exibição".
enum UnidadeCarga { creditos, horas }

/// Unidade escolhida; padrão créditos, como o site (`FluxogramViewMenu`).
final unidadeCargaProvider = StateProvider<UnidadeCarga>(
  (ref) => UnidadeCarga.creditos,
);
