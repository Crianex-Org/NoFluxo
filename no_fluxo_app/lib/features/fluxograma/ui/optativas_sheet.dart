import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/curso_model.dart';
import '../../../core/models/materia_model.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../../turmas/data/turmas_repository.dart';
import '../domain/optativas_planejadas.dart';
import '../providers/optativas_planejadas_controller.dart';

/// Abre o sheet "Adicionar optativas": busca + seleção múltipla + escolha do
/// semestre onde encaixar (porte do `OptativasModal.svelte` do site, com a
/// busca geral de disciplinas no Supabase como extra do app).
Future<void> mostrarAdicionarOptativas(
  BuildContext context, {
  required CursoModel curso,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => AdicionarOptativasSheet(curso: curso),
  );
}

class AdicionarOptativasSheet extends ConsumerStatefulWidget {
  final CursoModel curso;

  const AdicionarOptativasSheet({super.key, required this.curso});

  @override
  ConsumerState<AdicionarOptativasSheet> createState() =>
      _AdicionarOptativasSheetState();
}

class _AdicionarOptativasSheetState
    extends ConsumerState<AdicionarOptativasSheet> {
  final _buscaController = TextEditingController();
  Timer? _debounce;

  /// Termo efetivo da busca (atualizado após o debounce).
  String _termo = '';

  int _semestre = 1;

  /// Selecionadas para adicionar, por código normalizado.
  final _selecionadas = <String, MateriaModel>{};

  /// Resultados da busca geral no Supabase (disciplinas fora da matriz).
  List<MateriaModel> _resultadosGerais = const [];
  bool _buscando = false;

  String _norm(String codigo) => codigo.trim().toUpperCase();

  /// Códigos de todas as matérias da matriz exibida — a busca geral só lista
  /// o que está FORA dela (o que está dentro já aparece na lista local).
  late final Set<String> _codigosDaMatriz = {
    for (final materia in widget.curso.materias) _norm(materia.codigoMateria),
  };

  late final List<MateriaModel> _optativasDaMatriz =
      widget.curso.materias.where((materia) => materia.isOptativa).toList()
        ..sort((a, b) => a.codigoMateria.compareTo(b.codigoMateria));

  @override
  void dispose() {
    _debounce?.cancel();
    _buscaController.dispose();
    super.dispose();
  }

  void _onBuscaChanged(String texto) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (!mounted) return;
      setState(() => _termo = texto.trim());
      _buscarNoSupabase(texto.trim());
    });
    // Rebuild imediato só para o botão de limpar aparecer/sumir.
    setState(() {});
  }

  Future<void> _buscarNoSupabase(String termo) async {
    if (termo.length < 2) {
      setState(() {
        _resultadosGerais = const [];
        _buscando = false;
      });
      return;
    }
    setState(() => _buscando = true);
    try {
      final resultados = await ref
          .read(turmasRepositoryProvider)
          .buscarMaterias(termo);
      if (!mounted || _termo != termo) return; // Resposta velha: descarta.
      setState(() {
        _resultadosGerais = resultados
            .where(
              (materia) =>
                  !_codigosDaMatriz.contains(_norm(materia.codigoMateria)),
            )
            .toList();
        _buscando = false;
      });
    } catch (_) {
      // Busca geral é um extra: sem rede a lista local continua funcionando.
      if (!mounted || _termo != termo) return;
      setState(() {
        _resultadosGerais = const [];
        _buscando = false;
      });
    }
  }

  void _limparBusca() {
    _debounce?.cancel();
    _buscaController.clear();
    setState(() {
      _termo = '';
      _resultadosGerais = const [];
      _buscando = false;
    });
  }

  void _alternarSelecao(MateriaModel materia) {
    final codigo = _norm(materia.codigoMateria);
    setState(() {
      if (_selecionadas.containsKey(codigo)) {
        _selecionadas.remove(codigo);
      } else {
        _selecionadas[codigo] = materia;
      }
    });
  }

  Future<void> _confirmar() async {
    final navigator = Navigator.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final notifier = ref.read(
      optativasPlanejadasProvider(widget.curso.idCurso).notifier,
    );
    final quantidade = _selecionadas.length;
    final semestre = _semestre;
    for (final materia in _selecionadas.values) {
      await notifier.adicionar(materia, semestre);
    }
    navigator.pop();
    messenger.showSnackBar(
      SnackBar(
        content: Text(
          quantidade == 1
              ? '1 optativa adicionada ao $semestreº semestre.'
              : '$quantidade optativas adicionadas ao $semestreº semestre.',
        ),
      ),
    );
  }

  List<MateriaModel> _filtrarLocais() {
    if (_termo.isEmpty) return _optativasDaMatriz;
    final query = _termo.toLowerCase();
    return _optativasDaMatriz
        .where(
          (materia) =>
              materia.nomeMateria.toLowerCase().contains(query) ||
              materia.codigoMateria.toLowerCase().contains(query),
        )
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final planejadas =
        ref
            .watch(optativasPlanejadasProvider(widget.curso.idCurso))
            .valueOrNull ??
        const <OptativaPlanejada>[];
    final codigosPlanejados = {
      for (final planejada in planejadas) _norm(planejada.codigoMateria),
    };

    final locais = _filtrarLocais();
    final semestres = widget.curso.semestres > 0 ? widget.curso.semestres : 10;

    return Padding(
      // Abre espaço para o teclado da busca por cima do sheet.
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        minChildSize: 0.5,
        maxChildSize: 0.95,
        builder: (context, scrollController) {
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 8, 0),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Adicionar optativas',
                        style: tema.titleMedium,
                      ),
                    ),
                    IconButton(
                      tooltip: 'Fechar',
                      icon: const Icon(Icons.close),
                      onPressed: () => Navigator.of(context).pop(),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                child: TextField(
                  controller: _buscaController,
                  onChanged: _onBuscaChanged,
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(
                    hintText: 'Buscar optativa por código ou nome',
                    prefixIcon: const Icon(Icons.search),
                    suffixIcon: _buscaController.text.isEmpty
                        ? null
                        : IconButton(
                            tooltip: 'Limpar busca',
                            icon: const Icon(Icons.close),
                            onPressed: _limparBusca,
                          ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                child: Row(
                  children: [
                    Text(
                      'Encaixar no semestre:',
                      style: tema.bodySmall?.copyWith(
                        color: context.plannerColors.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(width: 12),
                    DropdownButton<int>(
                      value: _semestre,
                      isDense: true,
                      underline: const SizedBox.shrink(),
                      borderRadius: BorderRadius.circular(AppTheme.radius),
                      items: [
                        for (
                          var semestre = 1;
                          semestre <= semestres;
                          semestre++
                        )
                          DropdownMenuItem(
                            value: semestre,
                            child: Text(
                              '$semestreº semestre',
                              style: tema.labelMedium,
                            ),
                          ),
                      ],
                      onChanged: (semestre) =>
                          setState(() => _semestre = semestre ?? _semestre),
                    ),
                  ],
                ),
              ),
              const Divider(height: 1),
              Expanded(
                child: ListView(
                  controller: scrollController,
                  padding: const EdgeInsets.only(bottom: 12),
                  children: [
                    if (locais.isEmpty &&
                        _resultadosGerais.isEmpty &&
                        !_buscando)
                      Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(
                          _termo.isEmpty
                              ? 'Nenhuma matéria optativa na matriz deste '
                                    'curso — use a busca para encontrar '
                                    'disciplinas.'
                              : 'Nenhuma optativa encontrada.',
                          textAlign: TextAlign.center,
                          style: tema.bodySmall?.copyWith(
                            color: context.plannerColors.onSurfaceVariant,
                          ),
                        ),
                      ),
                    if (locais.isNotEmpty) ...[
                      _CabecalhoSecao(titulo: 'Optativas da matriz'),
                      for (final materia in locais)
                        _LinhaOptativa(
                          materia: materia,
                          jaAdicionada: codigosPlanejados.contains(
                            _norm(materia.codigoMateria),
                          ),
                          selecionada: _selecionadas.containsKey(
                            _norm(materia.codigoMateria),
                          ),
                          onTap: () => _alternarSelecao(materia),
                        ),
                    ],
                    if (_buscando)
                      const Padding(
                        padding: EdgeInsets.all(16),
                        child: Center(
                          child: SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                        ),
                      ),
                    if (_resultadosGerais.isNotEmpty) ...[
                      _CabecalhoSecao(
                        titulo: 'Fora da matriz (busca geral)',
                        subtitulo:
                            'Disciplinas de outros cursos — contam como '
                            'módulo livre.',
                      ),
                      for (final materia in _resultadosGerais)
                        _LinhaOptativa(
                          materia: materia,
                          jaAdicionada: codigosPlanejados.contains(
                            _norm(materia.codigoMateria),
                          ),
                          selecionada: _selecionadas.containsKey(
                            _norm(materia.codigoMateria),
                          ),
                          onTap: () => _alternarSelecao(materia),
                        ),
                    ],
                  ],
                ),
              ),
              const Divider(height: 1),
              SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          _selecionadas.isEmpty
                              ? '${locais.length + _resultadosGerais.length} '
                                    'matérias'
                              : '${_selecionadas.length} selecionada'
                                    '${_selecionadas.length == 1 ? '' : 's'}',
                          style: tema.labelSmall?.copyWith(
                            color: context.plannerColors.onSurfaceVariant,
                          ),
                        ),
                      ),
                      FilledButton.icon(
                        onPressed: _selecionadas.isEmpty ? null : _confirmar,
                        icon: const Icon(Icons.add, size: 18),
                        label: Text('Adicionar (${_selecionadas.length})'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _CabecalhoSecao extends StatelessWidget {
  final String titulo;
  final String? subtitulo;

  const _CabecalhoSecao({required this.titulo, this.subtitulo});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            titulo.toUpperCase(),
            style: tema.labelSmall?.copyWith(
              color: context.plannerColors.onSurfaceVariant,
              fontWeight: FontWeight.w600,
              letterSpacing: 0.6,
            ),
          ),
          if (subtitulo != null)
            Text(
              subtitulo!,
              style: tema.labelSmall?.copyWith(
                color: context.plannerColors.onSurfaceVariant,
              ),
            ),
        ],
      ),
    );
  }
}

class _LinhaOptativa extends StatelessWidget {
  final MateriaModel materia;
  final bool jaAdicionada;
  final bool selecionada;
  final VoidCallback onTap;

  const _LinhaOptativa({
    required this.materia,
    required this.jaAdicionada,
    required this.selecionada,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return ListTile(
      dense: true,
      enabled: !jaAdicionada,
      onTap: jaAdicionada ? null : onTap,
      leading: Icon(
        jaAdicionada || selecionada
            ? Icons.check_box
            : Icons.check_box_outline_blank,
        size: 20,
        color: selecionada
            ? context.plannerColors.tertiary
            : context.plannerColors.onSurfaceVariant.withValues(
                alpha: jaAdicionada ? 0.5 : 1,
              ),
      ),
      title: Text(
        materia.nomeMateria,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: tema.bodyMedium,
      ),
      subtitle: Text(
        materia.codigoMateria,
        style: AppTheme.codigoMateriaStyle(
          fontSize: 11,
          color: context.plannerColors.onSurfaceVariant,
        ),
      ),
      trailing: jaAdicionada
          ? Text(
              'Adicionada',
              style: tema.labelSmall?.copyWith(
                color: AppColors.destaqueModuloLivre,
              ),
            )
          : Text(
              '${materia.creditos} cr',
              style: tema.labelSmall?.copyWith(
                color: context.plannerColors.onSurfaceVariant,
              ),
            ),
    );
  }
}
