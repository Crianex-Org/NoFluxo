import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/materia_model.dart';
import '../../../core/services/auth_service.dart';
import '../data/optativas_planejadas_repository.dart';
import '../domain/optativas_planejadas.dart';

/// Optativas planejadas do curso exibido (family por `id_curso`).
///
/// Observa o id do usuário logado: login/logout troca a chave de persistência
/// e recarrega a lista — o planejamento do visitante não vaza para a conta.
class OptativasPlanejadasController
    extends FamilyAsyncNotifier<List<OptativaPlanejada>, int> {
  int? get _idUser => ref.read(authProvider).valueOrNull?.user?.idUser;

  @override
  Future<List<OptativaPlanejada>> build(int arg) {
    final idUser = ref.watch(
      authProvider.select((auth) => auth.valueOrNull?.user?.idUser),
    );
    return ref
        .watch(optativasPlanejadasRepositoryProvider)
        .carregar(idUser: idUser, idCurso: arg);
  }

  /// Planeja a [materia] no [semestre]; código já planejado é ignorado.
  Future<void> adicionar(MateriaModel materia, int semestre) {
    final nova = OptativaPlanejada(
      codigoMateria: materia.codigoMateria.trim().toUpperCase(),
      nomeMateria: materia.nomeMateria,
      creditos: materia.creditos,
      semestre: semestre,
    );
    return _persistir(
      comOptativaAdicionada(
        state.valueOrNull ?? const <OptativaPlanejada>[],
        nova,
      ),
    );
  }

  /// Remove a optativa planejada do fluxograma.
  Future<void> remover(String codigoMateria) => _persistir(
    semOptativa(
      state.valueOrNull ?? const <OptativaPlanejada>[],
      codigoMateria,
    ),
  );

  Future<void> _persistir(List<OptativaPlanejada> planejadas) async {
    // Estado primeiro: a UI reflete o toque na hora; a gravação local em
    // seguida (SharedPreferences não falha em condições normais).
    state = AsyncData(planejadas);
    await ref
        .read(optativasPlanejadasRepositoryProvider)
        .salvar(idUser: _idUser, idCurso: arg, planejadas: planejadas);
  }
}

/// Optativas planejadas por curso (estado = lista carregada do storage).
final optativasPlanejadasProvider =
    AsyncNotifierProvider.family<
      OptativasPlanejadasController,
      List<OptativaPlanejada>,
      int
    >(OptativasPlanejadasController.new);
