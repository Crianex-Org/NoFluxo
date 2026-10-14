import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Grade sugerida pelo Darcy (`[MONTAR_GRADE|...]`), à espera de a aba
/// Planejar montar. A aba consome e volta o estado para null.
class PedidoMontagem {
  final List<String> codigos;

  /// Turnos permitidos (M/T/N). Vazio = qualquer turno.
  final Set<String> turnos;

  const PedidoMontagem({required this.codigos, this.turnos = const {}});
}

final pedidoMontagemProvider = StateProvider<PedidoMontagem?>((ref) => null);
