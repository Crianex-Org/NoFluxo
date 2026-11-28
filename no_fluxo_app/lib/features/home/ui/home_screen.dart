import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../../core/theme/app_theme.dart';
import '../../grade/domain/grade_builder.dart';
import '../../integracoes/data/academic_record.dart';
import '../../integracoes/data/academic_sync.dart';
import '../../integracoes/portal_config.dart';
import '../data/home_controller.dart';
import '../data/home_notification_scheduler.dart';
import '../data/home_sources.dart';
import '../domain/home_state.dart';
import 'academic_records_screen.dart';
import 'home_editor.dart';

enum HomeCardKind {
  classes(
    portalIntegrationsEnabled ? 'Hoje' : 'Aulas de hoje',
    Icons.schedule_outlined,
  ),
  deadlines(
    portalIntegrationsEnabled ? 'Próximos prazos' : 'Prazos',
    Icons.event_available_outlined,
  ),
  calendar('Calendário UnB', Icons.calendar_month_outlined, portal: true),
  academicGrades('Notas e faltas', Icons.fact_check_outlined, portal: true),
  courseNotices('Avisos da turma', Icons.campaign_outlined, portal: true),
  notices('Avisos', Icons.notifications_outlined),
  week('Minha semana', Icons.view_week_outlined),
  progress('Progresso no curso', Icons.school_outlined);

  const HomeCardKind(this.label, this.icon, {this.portal = false});
  final String label;
  final IconData icon;
  final bool portal;
  bool get available => !portal || portalIntegrationsEnabled;

  static HomeCardKind? of(HomeCard card) {
    if (card.version != 1) return null;
    for (final kind in values) {
      if (card.kind == kind.name && kind.available) return kind;
    }
    return null;
  }
}

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(homeReminderClockProvider);
    final scope = ref.watch(homeScopeProvider);
    final controller = scope == null
        ? null
        : ref.watch(homeControllerProvider(scope));
    final sources = scope == null
        ? null
        : ref.watch(homeSourcesProvider(scope));
    final academic = portalIntegrationsEnabled && scope != null
        ? ref.watch(academicSyncProvider(scope))
        : null;
    final data = controller?.record?.visible;
    final unread = sources?.unread ?? 0;
    final pairSmall =
        MediaQuery.sizeOf(context).width >= 350 &&
        MediaQuery.textScalerOf(context).scale(14) <= 17.5;
    final rows = _widgetRows(data?.cards ?? const [], pairSmall);
    final now = tz.TZDateTime.now(tz.getLocation('America/Sao_Paulo'));

    return Scaffold(
      appBar: AppBar(
        title: const Text('Início'),
        actions: [
          IconButton(
            tooltip: 'Notificações',
            onPressed: () => context.push('/notificacoes'),
            icon: Badge(
              isLabelVisible: unread > 0,
              label: Text(unread > 99 ? '99+' : '$unread'),
              child: const Icon(Icons.notifications_outlined),
            ),
          ),
          IconButton(
            tooltip: 'Editar início',
            onPressed: data == null
                ? null
                : () => context.push('/inicio/editar'),
            icon: const Icon(Icons.tune),
          ),
        ],
      ),
      body: data == null || controller == null || sources == null
          ? Center(
              child: controller?.localError == true
                  ? TextButton(
                      onPressed: controller!.retry,
                      child: const Text('Reabrir dados salvos'),
                    )
                  : const CircularProgressIndicator(),
            )
          : RefreshIndicator(
              onRefresh: () => Future.wait([
                controller.refresh(),
                sources.refresh(),
                if (academic != null) academic.refresh(force: true),
              ]),
              child: CustomScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                slivers: [
                  SliverPadding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                    sliver: SliverToBoxAdapter(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _dateLabel(now),
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          if (controller.conflict != null)
                            _ConflictNotice(controller: controller)
                          else if (controller.syncError &&
                              controller.record!.pending.isNotEmpty)
                            TextButton.icon(
                              onPressed: controller.retry,
                              icon: const Icon(Icons.cloud_off_outlined),
                              label: const Text(
                                'Alterações salvas neste aparelho',
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                  if (data.cards.isEmpty)
                    SliverToBoxAdapter(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: _HomeCardSurface(
                          icon: Icons.dashboard_customize_outlined,
                          title: 'Seu Início está vazio',
                          child: _CardAction(
                            label: 'Adicionar widgets',
                            onTap: () => context.push('/inicio/editar'),
                          ),
                        ),
                      ),
                    )
                  else
                    SliverPadding(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                      sliver: SliverList.builder(
                        itemCount: rows.length,
                        itemBuilder: (context, index) {
                          final row = rows[index];
                          return Padding(
                            key: ValueKey(row.first.id),
                            padding: const EdgeInsets.only(bottom: 12),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              spacing: 12,
                              children: [
                                for (final card in row)
                                  Expanded(
                                    child: _HomeCardContent(
                                      key: ValueKey(card.id),
                                      card: card,
                                      data: data,
                                      sources: sources,
                                      now: now,
                                      academic: academic,
                                      guest: scope?.subject == null,
                                      controller: controller,
                                    ),
                                  ),
                                if (pairSmall &&
                                    row.length == 1 &&
                                    row.first.size == HomeCardSize.small)
                                  const Spacer(),
                              ],
                            ),
                          );
                        },
                      ),
                    ),
                ],
              ),
            ),
    );
  }
}

List<List<HomeCard>> _widgetRows(List<HomeCard> cards, bool pairSmall) {
  final rows = <List<HomeCard>>[];
  for (final card in cards) {
    final pairsWithPrevious =
        pairSmall &&
        card.size == HomeCardSize.small &&
        rows.isNotEmpty &&
        rows.last.length == 1 &&
        rows.last.first.size == HomeCardSize.small;
    if (pairsWithPrevious) {
      rows.last.add(card);
    } else {
      rows.add([card]);
    }
  }
  return rows;
}

String _dateLabel(DateTime now) {
  final weekdays = const [
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado',
    'Domingo',
  ];
  final months = const [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];
  return '${weekdays[now.weekday - 1]}, ${now.day} de ${months[now.month - 1]}';
}

String homeShortDate(DateTime date) =>
    '${date.day.toString().padLeft(2, '0')}/'
    '${date.month.toString().padLeft(2, '0')}';

class _ConflictNotice extends StatelessWidget {
  const _ConflictNotice({required this.controller});
  final HomeController controller;

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Este item mudou em outro aparelho.'),
          Wrap(
            spacing: 8,
            children: [
              if (controller.canKeepConflict)
                TextButton(
                  onPressed: () => controller.resolveConflict(keepMine: true),
                  child: const Text('Manter minha edição'),
                ),
              TextButton(
                onPressed: () => controller.resolveConflict(keepMine: false),
                child: const Text('Usar versão da conta'),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}

typedef _WidgetEntry = ({String title, String detail});

class _HomeCardContent extends ConsumerWidget {
  const _HomeCardContent({
    super.key,
    required this.card,
    required this.data,
    required this.sources,
    required this.now,
    required this.guest,
    required this.academic,
    required this.controller,
  });

  final HomeCard card;
  final HomeSnapshot data;
  final HomeSources sources;
  final DateTime now;
  final bool guest;
  final AcademicSync? academic;
  final HomeController controller;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final kind = HomeCardKind.of(card);
    if (kind == HomeCardKind.progress) {
      ref.watch(homeProgressProvider(sources.scope));
    }
    final (entries, hint, path) = _preview(kind);
    final limit = switch (card.size) {
      HomeCardSize.small => 1,
      HomeCardSize.medium => 2,
      HomeCardSize.large => 4,
    };
    final theme = Theme.of(context);
    final colors = context.plannerColors;
    final icon = kind?.icon ?? Icons.widgets_outlined;
    final label = kind?.label ?? 'Widget indisponível';
    final height = card.size == HomeCardSize.large ? 344.0 : 166.0;

    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      color: colors.surfaceContainerLow,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(22),
        side: BorderSide(color: colors.outlineVariant),
      ),
      child: InkWell(
        onTap: path == null
            ? null
            : () {
                if (path == '/grade' || path == '/fluxograma') {
                  context.go(path);
                } else {
                  context.push(path);
                }
              },
        onLongPress: kind == null
            ? null
            : () => resizeHomeWidget(context, controller, card, kind),
        child: AnimatedContainer(
          duration: MediaQuery.disableAnimationsOf(context)
              ? Duration.zero
              : const Duration(milliseconds: 200),
          curve: Curves.easeOutCubic,
          constraints: BoxConstraints(minHeight: height),
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 13),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            spacing: 9,
            children: [
              Row(
                children: [
                  DecoratedBox(
                    decoration: BoxDecoration(
                      color: colors.primaryContainer,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(7),
                      child: Icon(icon, size: 19, color: colors.primary),
                    ),
                  ),
                  if (path != null) ...[
                    const Spacer(),
                    Icon(
                      Icons.arrow_outward_rounded,
                      size: 16,
                      color: colors.onSurfaceVariant,
                    ),
                  ],
                ],
              ),
              Text(
                label,
                style: theme.textTheme.labelLarge?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                ),
              ),
              for (final entry in entries.take(limit))
                _WidgetEntryText(
                  entry: entry,
                  small: card.size == HomeCardSize.small,
                ),
              if ((entries.isEmpty || card.size == HomeCardSize.large) &&
                  hint != null)
                Text(hint, style: theme.textTheme.bodySmall),
            ],
          ),
        ),
      ),
    );
  }

  (List<_WidgetEntry>, String?, String?) _preview(HomeCardKind? kind) {
    final agenda = sources.grade;
    final sync = academic;
    final pending = data.deadlines.where((item) => !item.completed);
    switch (kind) {
      case HomeCardKind.classes:
        final clock =
            '${now.hour.toString().padLeft(2, '0')}:'
            '${now.minute.toString().padLeft(2, '0')}';
        final today = agenda?.blocosPorDia[now.weekday] ?? const <BlocoAula>[];
        final entries = [
          for (final block in today)
            if (block.fim.compareTo(clock) > 0) _classEntry(block, now),
        ];
        if (entries.isEmpty && agenda != null) {
          for (var offset = 1; offset <= 7; offset++) {
            final day = DateTime(now.year, now.month, now.day + offset);
            final blocks = agenda.blocosPorDia[day.weekday];
            if (blocks == null || blocks.isEmpty) continue;
            entries.addAll(blocks.map((block) => _classEntry(block, day)));
            break;
          }
        }
        return (
          entries,
          entries.isNotEmpty
              ? sources.gradeStale
                    ? 'Última grade salva'
                    : null
              : agenda == null
              ? 'Grade ainda não carregada.'
              : 'Nenhuma aula na grade.',
          '/grade',
        );
      case HomeCardKind.deadlines:
        final upcoming = [
          for (final item in pending)
            (
              due: item.time ?? item.date,
              entry: (
                title: item.title,
                detail: [homeShortDate(item.date), ?item.course].join(' · '),
              ),
            ),
          if (sync != null)
            for (final item in sync.records(AcademicKind.deadline))
              if (item.complete != true && item.date != null)
                (
                  due: item.date!,
                  entry: (title: item.title, detail: academicDetail(item)),
                ),
        ]..sort((a, b) => a.due.compareTo(b.due));
        return (
          upcoming.map((item) => item.entry).toList(),
          upcoming.isNotEmpty
              ? null
              : sync == null
              ? 'Nenhum prazo pendente.'
              : academicEmpty(sync, AcademicKind.deadline),
          sync == null ? '/inicio/prazos' : academicPath(AcademicKind.deadline),
        );
      case HomeCardKind.calendar:
      case HomeCardKind.academicGrades:
      case HomeCardKind.courseNotices:
        final type = switch (kind) {
          HomeCardKind.calendar => AcademicKind.calendar,
          HomeCardKind.academicGrades => AcademicKind.grade,
          _ => AcademicKind.announcement,
        };
        final records = sortedAcademic(sync!, type);
        if (type == AcademicKind.calendar) {
          final today = DateTime(now.year, now.month, now.day);
          records.removeWhere((row) => row.date?.isBefore(today) == true);
        }
        final stamp = sync.updated(type);
        return (
          [
            for (final row in records)
              (
                title: row.title,
                detail: type == AcademicKind.grade
                    ? [
                        if (row.grade case final grade?) 'Nota: $grade',
                        if (row.absences case final absences?)
                          'Faltas: $absences',
                        if (row.detail == AcademicRecord.attendancePending)
                          AcademicRecord.attendancePending,
                        if (row.grade == null &&
                            row.absences == null &&
                            row.detail != AcademicRecord.attendancePending)
                          'Aguardando publicação',
                      ].join(' · ')
                    : academicDetail(row),
              ),
          ],
          records.isEmpty
              ? type == AcademicKind.calendar && stamp != null
                    ? 'Nenhuma data próxima no calendário consultado.'
                    : academicEmpty(sync, type)
              : stamp != null &&
                    (sync.incomplete(type) ||
                        now.difference(stamp) > const Duration(hours: 24))
              ? 'Última leitura em ${academicDate(stamp, time: true)}'
              : null,
          academicPath(type),
        );
      case HomeCardKind.notices:
        return (
          [
            for (final notice in sources.notices)
              (
                title: notice.titulo,
                detail: notice.createdAt == null
                    ? ''
                    : homeShortDate(notice.createdAt!.toLocal()),
              ),
          ],
          guest
              ? 'Entre na sua conta para ver avisos.'
              : sources.unread == null
              ? 'Avisos ainda não carregados.'
              : sources.noticesStale
              ? 'Últimos avisos salvos'
              : sources.unread == 0
              ? 'Nenhum aviso por ler.'
              : '${sources.unread} avisos por ler.',
          '/notificacoes',
        );
      case HomeCardKind.week:
        final entries = <_WidgetEntry>[];
        for (var offset = 0; offset < 7; offset++) {
          final day = DateTime(now.year, now.month, now.day + offset);
          final classes = agenda?.blocosPorDia[day.weekday]?.length ?? 0;
          final due = pending
              .where((item) => DateUtils.isSameDay(item.date, day))
              .length;
          if (classes == 0 && due == 0) continue;
          entries.add((
            title: homeShortDate(day),
            detail: [
              if (classes > 0) '$classes ${classes == 1 ? 'aula' : 'aulas'}',
              if (due > 0) '$due ${due == 1 ? 'prazo' : 'prazos'}',
            ].join(' · '),
          ));
        }
        return (
          entries,
          entries.isEmpty
              ? 'Adicione turmas ou prazos para montar sua semana.'
              : null,
          '/grade',
        );
      case HomeCardKind.progress:
        final progress = sources.progress;
        final hours = progress?['required'] as num? ?? 0;
        return (
          [
            if (hours > 0)
              (
                title:
                    '${(progress!['done'] as num).toStringAsFixed(0)}h de ${hours.toStringAsFixed(0)}h',
                detail: 'Horas concluídas',
              ),
          ],
          hours > 0
              ? null
              : 'Importe seu histórico para acompanhar suas horas.',
          '/fluxograma',
        );
      case null:
        return ([], 'Disponível em outra versão do app.', null);
    }
  }

  _WidgetEntry _classEntry(BlocoAula block, DateTime day) => (
    title: block.nome,
    detail: [
      if (!DateUtils.isSameDay(day, now)) homeShortDate(day),
      '${block.inicio}–${block.fim}',
      ?block.local,
    ].join(' · '),
  );
}

class _WidgetEntryText extends StatelessWidget {
  const _WidgetEntryText({required this.entry, required this.small});

  final _WidgetEntry entry;
  final bool small;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 2,
      children: [
        Text(
          entry.title,
          style: theme.textTheme.titleSmall,
          maxLines: small ? 2 : 1,
          overflow: TextOverflow.ellipsis,
        ),
        if (entry.detail.isNotEmpty)
          Text(
            entry.detail,
            style: theme.textTheme.bodySmall,
            maxLines: small ? 2 : 1,
            overflow: TextOverflow.ellipsis,
          ),
      ],
    );
  }
}

class _HomeCardSurface extends StatelessWidget {
  const _HomeCardSurface({
    required this.icon,
    required this.title,
    required this.child,
  });
  final IconData icon;
  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) => Card(
    margin: EdgeInsets.zero,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 8,
        children: [
          Row(
            spacing: 10,
            children: [
              Icon(icon, color: context.plannerColors.primary),
              Expanded(
                child: Text(
                  title,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
            ],
          ),
          child,
        ],
      ),
    ),
  );
}

class _CardAction extends StatelessWidget {
  const _CardAction({required this.label, required this.onTap});
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) =>
      TextButton(onPressed: onTap, child: Text(label));
}
