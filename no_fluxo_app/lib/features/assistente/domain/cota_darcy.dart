/// Cota diária de perguntas ao Darcy — porte de `darcy-cota.ts` do site.
///
/// O backend conta as perguntas por aluno por dia (dia de Brasília, renova
/// à meia-noite) e devolve `{cota}` em toda resposta de IA e em
/// `GET /assistente/cota`. Ao esgotar, responde 429 `COTA_DIARIA`.
library;

import '../../../core/utils/json_utils.dart';

class CotaDarcy {
  final int usadas;
  final int limite;

  const CotaDarcy({required this.usadas, required this.limite});

  static CotaDarcy? fromJson(Object? raw) {
    final json = asMapOrNull(raw);
    if (json == null || json['limite'] == null) return null;
    return CotaDarcy(
      usadas: parseIntOr(json['usadas']),
      limite: parseIntOr(json['limite']),
    );
  }

  int get restantes => (limite - usadas).clamp(0, limite);
  bool get esgotada => usadas >= limite;

  /// 0..1 do anel preenchido.
  double get fracao => limite <= 0 ? 1 : (usadas / limite).clamp(0, 1);

  /// Âmbar quando restam 20% ou menos (mesmo limiar do site).
  bool get perto => !esgotada && limite > 0 && restantes / limite <= 0.2;

  String get rotulo =>
      '$usadas de $limite ${limite == 1 ? 'pergunta' : 'perguntas'} hoje. '
      'Renova à meia-noite.';
}

/// Opções do pedido de mais perguntas (as mesmas do site).
enum OpcaoPedidoDarcy {
  hoje('Só hoje (+30)'),
  semana('Esta semana'),
  limite('Aumentar meu limite');

  final String rotulo;
  const OpcaoPedidoDarcy(this.rotulo);
}

const kTituloPedidoDarcy = 'Mais perguntas no Darcy';
const kTipoTicketPedidoDarcy = 'darcy_mais_perguntas';

/// Título, descrição e metadata do chamado "Mais perguntas no Darcy" — mesmo
/// formato de `montarPedidoMaisPerguntas` do site, para o painel do admin
/// reconhecer o pedido.
({String titulo, String descricao, Map<String, dynamic> metadata})
montarPedidoMaisPerguntas(
  String motivo,
  OpcaoPedidoDarcy opcao,
  CotaDarcy? cota,
) {
  final limpo = motivo.trim();
  final uso = cota == null
      ? 'uso de hoje indisponível'
      : '${cota.usadas} de ${cota.limite} perguntas usadas hoje';
  return (
    titulo: kTituloPedidoDarcy,
    descricao: [
      'Pedido: ${opcao.rotulo}',
      'Uso: $uso',
      '',
      'Motivo:',
      limpo,
    ].join('\n'),
    metadata: {
      'tipo': kTipoTicketPedidoDarcy,
      'opcao': opcao.name,
      'motivo': limpo,
      'usadas': cota?.usadas,
      'limite': cota?.limite,
    },
  );
}
