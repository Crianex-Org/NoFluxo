import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/materia_model.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/utils/json_utils.dart';
import '../../importar_historico/data/importar_historico_repository.dart';
import '../../importar_historico/domain/casamento.dart'
    show ImportarHistoricoException;
import '../../importar_historico/domain/montagem_fluxograma.dart'
    show dadosFluxogramaUserParaJson;
import '../data/fluxograma_repository.dart';
import '../domain/edicao_status_materia.dart';

/// Edição manual de status de matéria no fluxograma do aluno (o caminho de
/// preenchimento do modo "Preencha manualmente" da importação).
///
/// Persiste em `dados_users` pelo MESMO upsert do upload
/// ([ImportarHistoricoRepository.salvarFluxograma]) e recarrega o perfil ao
/// final — o [authProvider] emite os dados novos e a tela do fluxograma
/// recalcula os status sozinha.
///
/// Estado exposto: `true` enquanto uma edição está sendo salva.
class EdicaoStatusController extends Notifier<bool> {
  @override
  bool build() => false;

  /// Aplica a [edicao] na [materia] e salva. Retorna null em sucesso ou a
  /// mensagem de erro para exibição.
  Future<String?> aplicar({
    required MateriaModel materia,
    required EdicaoStatusMateria edicao,
  }) async {
    final user = ref.read(authProvider).valueOrNull?.user;
    if (user == null) return 'Você precisa estar logado para editar.';
    if (state) return null; // Já há um salvamento em andamento.

    state = true;
    try {
      // Base da edição: o JSON cru do banco (preserva chaves fora do model).
      // Fallback para reserializar o model em memória só se a linha sumiu
      // entre o load e o toque (estado dessincronizado raro).
      final dadosAtuais = ref.read(authProvider).valueOrNull?.dados;
      final cru =
          await ref
              .read(fluxogramaSalvoRepositoryProvider)
              .buscarFluxogramaSalvoJson(user.idUser) ??
          (dadosAtuais != null
              ? dadosFluxogramaUserParaJson(dadosAtuais)
              : null);
      if (cru == null) {
        return 'Nenhum fluxograma salvo — importe o histórico ou inicie o '
            'preenchimento manual antes de editar.';
      }

      final editado = aplicarEdicaoStatus(
        cru,
        codigoMateria: materia.codigoMateria,
        edicao: edicao,
        nomeMateria: materia.nomeMateria,
        creditos: materia.creditos,
        nivel: materia.nivel,
      );

      // Sem metadados: edição pontual não gera linha em historicos_usuarios.
      await ref
          .read(importarHistoricoRepositoryProvider)
          .salvarFluxograma(
            idUser: user.idUser,
            fluxogramaJson: editado,
            semestreAtual: parseIntOrNull(editado['semestre_atual']),
          );

      // A edição JÁ está salva no banco; se a recarga do perfil falhar
      // (rede oscilou), avisa em vez de fingir sucesso — senão o fluxograma
      // e o Perfil seguem exibindo o status antigo sem nenhum indício.
      final recarregou = await ref
          .read(authProvider.notifier)
          .recarregarPerfil();
      if (!recarregou) {
        return 'Edição salva, mas não foi possível atualizar os dados na '
            'tela. Verifique sua conexão e reabra o app para ver o status '
            'novo.';
      }
      return null;
    } on ImportarHistoricoException catch (e) {
      return e.message;
    } catch (_) {
      return 'Erro ao salvar a edição. Tente novamente.';
    } finally {
      state = false;
    }
  }
}

/// Controller da edição manual de status (estado = salvando?).
final edicaoStatusControllerProvider =
    NotifierProvider<EdicaoStatusController, bool>(EdicaoStatusController.new);
