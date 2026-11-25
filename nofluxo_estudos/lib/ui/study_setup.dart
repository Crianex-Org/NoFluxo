import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../data/api.dart';
import '../data/controller.dart';
import '../data/course_groups.dart';
import '../data/study_setup.dart';
import 'common.dart';
import 'theme.dart';

/// One question per step; leaving an edit never commits its draft.
class StudySetupScreen extends StatefulWidget {
  const StudySetupScreen({super.key, required this.c, this.editing = false});
  final StudyController c;
  final bool editing;
  @override
  State<StudySetupScreen> createState() => _StudySetupScreenState();
}

class _StudySetupScreenState extends State<StudySetupScreen> {
  CourseGroup? group;
  final selected = <String>{};
  int step = 0;
  bool saving = false;
  String? error;
  late Future<Json> catalog;

  @override
  void initState() {
    super.initState();
    final previous = widget.c.auth.studySetup;
    if (widget.editing && previous != null) {
      if (previous.group != CourseGroup.all) group = previous.group;
      selected.addAll(previous.subjectIds);
    }
    catalog = widget.c.get('subjects');
    // Attach a listener immediately even while the goal step hides the catalog.
    catalog.ignore();
  }

  void choose(CourseGroup value) => setState(() {
    if (group != value) selected.clear();
    group = value;
    error = null;
  });

  Future<void> finish({
    bool later = false,
    List<Json> available = const [],
  }) async {
    if (saving) return;
    final ids = available.map((s) => s['id']).toSet();
    setState(() {
      saving = true;
      error = null;
    });
    try {
      await widget.c.completeStudySetup(
        StudySetup(
          group: group ?? CourseGroup.all,
          subjectIds: later ? const [] : selected.where(ids.contains),
        ),
      );
      if (mounted) context.go('/study');
    } catch (_) {
      if (mounted) {
        setState(() {
          saving = false;
          error =
              'Não foi possível salvar suas escolhas. Confira a conexão e tente novamente.';
        });
      }
    }
  }

  void back() {
    if (saving) return;
    if (step == 1) {
      setState(() {
        step = 0;
        error = null;
      });
    } else if (widget.editing) {
      context.pop();
    }
  }

  Future<void> logout() async {
    setState(() {
      saving = true;
      error = null;
    });
    try {
      await widget.c.auth.logout();
    } catch (_) {
      if (mounted) {
        setState(() {
          saving = false;
          error = 'Não foi possível sair. Tente novamente.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: widget.editing && step == 0 && !saving,
    onPopInvokedWithResult: (didPop, _) {
      if (!didPop) back();
    },
    child: Scaffold(
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: FutureBuilder<Json>(
              future: catalog,
              builder: (context, snapshot) {
                final courses = (snapshot.data?['subjects'] as List? ?? [])
                    .whereType<Json>()
                    .where((s) => s['id'] is String && s['title'] is String)
                    .toList();
                final available = group?.courses(courses) ?? <Json>[];
                final count = available
                    .where((s) => selected.contains(s['id']))
                    .length;
                final compact = MediaQuery.sizeOf(context).height < 500;
                final content = SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(24, 24, 24, 16),
                  child: AnimatedSwitcher(
                    duration: MediaQuery.disableAnimationsOf(context)
                        ? Duration.zero
                        : const Duration(milliseconds: 180),
                    child: Column(
                      key: ValueKey(step),
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _heading(context),
                        const SizedBox(height: 28),
                        if (step == 0) ...[
                          _goal(
                            context,
                            CourseGroup.concursos,
                            'Concursos',
                            'Prepare-se para o concurso que está no seu foco.',
                            CupertinoIcons.briefcase,
                            Icons.work_outline,
                          ),
                          const SizedBox(height: 14),
                          _goal(
                            context,
                            CourseGroup.university,
                            'Faculdade',
                            'Aprenda e revise as matérias da sua graduação.',
                            CupertinoIcons.book,
                            Icons.school_outlined,
                          ),
                          const SizedBox(height: 24),
                          Text(
                            'Seu ritmo, seu caminho. Você pode mudar essas escolhas depois em Conta.',
                            style: Theme.of(context).textTheme.bodyMedium
                                ?.copyWith(
                                  color: Theme.of(
                                    context,
                                  ).colorScheme.onSurfaceVariant,
                                ),
                          ),
                        ] else ...[
                          if (widget.c.cachedOffline)
                            const Notice(
                              'Mostrando o catálogo salvo neste aparelho.',
                            ),
                          if (snapshot.connectionState != ConnectionState.done)
                            const Padding(
                              padding: EdgeInsets.all(32),
                              child: Center(
                                child: CircularProgressIndicator.adaptive(),
                              ),
                            )
                          else if (snapshot.hasError)
                            _catalogMessage(
                              'Não foi possível carregar o catálogo.',
                              retry: true,
                            )
                          else if (available.isEmpty)
                            _catalogMessage(
                              group == CourseGroup.university
                                  ? 'Ainda não há matérias publicadas nesta área.'
                                  : 'Ainda não há concursos publicados nesta área.',
                              retry: true,
                            )
                          else ...[
                            for (final subject in available)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 12),
                                child: _Choice(
                                  key: ValueKey('subject-${subject['id']}'),
                                  title: subject['title'] as String,
                                  selected: selected.contains(subject['id']),
                                  multiple: true,
                                  onTap: saving
                                      ? null
                                      : () => setState(() {
                                          if (!selected.add(
                                            subject['id'] as String,
                                          )) {
                                            selected.remove(subject['id']);
                                          }
                                        }),
                                ),
                              ),
                            if (group == CourseGroup.concursos)
                              Text(
                                'Os percursos publicados estão abertos a todas as contas. Não é preciso já ter estudado no Project Agave.',
                                style: Theme.of(context).textTheme.bodyMedium
                                    ?.copyWith(
                                      color: Theme.of(
                                        context,
                                      ).colorScheme.onSurfaceVariant,
                                    ),
                              ),
                          ],
                        ],
                      ],
                    ),
                  ),
                );
                final layout = Column(
                  mainAxisSize: compact ? MainAxisSize.min : MainAxisSize.max,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _header(context),
                    if (compact) content else Expanded(child: content),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(24, 12, 24, 12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (error != null)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 12),
                              child: Semantics(
                                liveRegion: true,
                                child: Notice(error!),
                              ),
                            ),
                          if (step == 1 && count > 0)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 10),
                              child: Semantics(
                                liveRegion: true,
                                child: Text(
                                  '$count ${count == 1 ? 'percurso selecionado' : 'percursos selecionados'}',
                                  textAlign: TextAlign.center,
                                  style: Theme.of(context).textTheme.labelLarge,
                                ),
                              ),
                            ),
                          FilledButton(
                            key: const Key('setup-continue'),
                            onPressed:
                                saving ||
                                    (step == 0 ? group == null : count == 0)
                                ? null
                                : () {
                                    if (step == 0) {
                                      setState(() => step = 1);
                                    } else {
                                      finish(available: available);
                                    }
                                  },
                            child: saving
                                ? const Text('Salvando…')
                                : Text(
                                    step == 0
                                        ? 'Continuar'
                                        : 'Começar a estudar',
                                  ),
                          ),
                          TextButton(
                            key: const Key('setup-later'),
                            onPressed: saving
                                ? null
                                : () => finish(later: true),
                            child: const Text('Escolher depois'),
                          ),
                        ],
                      ),
                    ),
                  ],
                );
                return compact ? SingleChildScrollView(child: layout) : layout;
              },
            ),
          ),
        ),
      ),
    ),
  );

  Widget _header(BuildContext context) {
    final p = StudyPalette.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
      child: Row(
        children: [
          SizedBox(
            width: 48,
            child: step > 0 || widget.editing
                ? IconButton(
                    tooltip: 'Voltar',
                    onPressed: saving ? null : back,
                    icon: Icon(
                      symbol(
                        context,
                        CupertinoIcons.chevron_back,
                        Icons.arrow_back,
                      ),
                    ),
                  )
                : const SizedBox(height: 48),
          ),
          Expanded(
            child: Semantics(
              label: 'Etapa ${step + 1} de 2',
              child: Row(
                children: [
                  for (var i = 0; i < 2; i++)
                    Expanded(
                      child: Container(
                        height: 4,
                        margin: const EdgeInsets.symmetric(horizontal: 4),
                        decoration: BoxDecoration(
                          color: i <= step
                              ? p.brand
                              : Theme.of(context).colorScheme.outlineVariant,
                          borderRadius: BorderRadius.circular(4),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (!widget.editing && step == 0)
            TextButton(
              onPressed: saving ? null : logout,
              child: const Text('Sair'),
            )
          else
            SizedBox(
              width: 48,
              child: Center(
                child: Text(
                  '${step + 1}/2',
                  style: Theme.of(context).textTheme.labelMedium,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _heading(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        widget.editing ? 'SEU CAMINHO' : 'VAMOS COMEÇAR',
        style: Theme.of(context).textTheme.labelLarge?.copyWith(
          color: StudyPalette.of(context).brandInk,
        ),
      ),
      const SizedBox(height: 14),
      Text(
        step == 0
            ? 'O que você quer estudar?'
            : group == CourseGroup.concursos
            ? 'Quais concursos estão no seu foco?'
            : 'Quais matérias você quer estudar?',
        style: Theme.of(context).textTheme.headlineLarge?.copyWith(
          fontWeight: FontWeight.w800,
          letterSpacing: -.7,
        ),
      ),
      const SizedBox(height: 12),
      Text(
        step == 0
            ? 'Vamos organizar seus percursos para você começar pelo que importa agora.'
            : 'Selecione um ou mais percursos do catálogo disponível.',
        style: Theme.of(context).textTheme.bodyLarge?.copyWith(
          color: Theme.of(context).colorScheme.onSurfaceVariant,
        ),
      ),
    ],
  );

  Widget _goal(
    BuildContext context,
    CourseGroup value,
    String title,
    String subtitle,
    IconData apple,
    IconData material,
  ) => _Choice(
    key: ValueKey('goal-${value.id}'),
    title: title,
    subtitle: subtitle,
    selected: group == value,
    icon: symbol(context, apple, material),
    onTap: saving ? null : () => choose(value),
  );

  Widget _catalogMessage(String text, {bool retry = false}) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Notice(text),
      if (retry)
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: saving
                ? null
                : () => setState(() {
                    catalog = widget.c.get('subjects', refresh: true);
                    catalog.ignore();
                  }),
            child: const Text('Tentar novamente'),
          ),
        ),
      const Text(
        'Você pode escolher depois e explorar os percursos disponíveis.',
      ),
    ],
  );
}

class _Choice extends StatelessWidget {
  const _Choice({
    super.key,
    required this.title,
    required this.selected,
    required this.onTap,
    this.subtitle,
    this.icon,
    this.multiple = false,
  });
  final String title;
  final String? subtitle;
  final IconData? icon;
  final bool selected, multiple;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context), colors = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected ? p.brandSoft : colors.surfaceContainerLow,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(
            color: selected ? p.brand : colors.outlineVariant,
            width: selected ? 2 : 1,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Row(
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 30, color: p.brandInk),
                  const SizedBox(width: 18),
                ],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: Theme.of(context).textTheme.titleMedium
                            ?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      if (subtitle != null) ...[
                        const SizedBox(height: 6),
                        Text(
                          subtitle!,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(color: colors.onSurfaceVariant),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 14),
                ExcludeSemantics(
                  child: Icon(
                    selected
                        ? (multiple
                              ? Icons.check_box_rounded
                              : Icons.radio_button_checked)
                        : (multiple
                              ? Icons.check_box_outline_blank_rounded
                              : Icons.radio_button_off),
                    color: selected ? p.brand : colors.outline,
                    size: 24,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
