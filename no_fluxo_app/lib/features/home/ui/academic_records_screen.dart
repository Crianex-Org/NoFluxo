import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../integracoes/data/academic_record.dart';
import '../../integracoes/data/portal_credentials.dart';
import '../../integracoes/data/academic_sync.dart';
import '../../integracoes/portal_config.dart';
import '../data/home_controller.dart';

String academicTitle(AcademicKind kind) => switch (kind) {
  AcademicKind.calendar => 'Calendário UnB',
  AcademicKind.grade || AcademicKind.attendance => 'Notas e faltas',
  AcademicKind.announcement => 'Avisos da turma',
  AcademicKind.deadline => 'Próximos prazos',
  AcademicKind.enrolledClass => 'Turmas matriculadas',
  AcademicKind.course => 'Cursos no Aprender3',
  AcademicKind.activity => 'Atividades do curso',
};

String academicPath(AcademicKind kind) => '/inicio/academico/${kind.name}';

String academicDate(DateTime date, {bool time = false}) {
  final local = date.toLocal();
  final day = local.day.toString().padLeft(2, '0');
  final month = local.month.toString().padLeft(2, '0');
  final basic = '$day/$month/${local.year}';
  if (!time) return basic;
  return '$basic · ${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
}

String academicDetail(AcademicRecord row) => [
  ?row.course,
  ?row.term,
  if ((row.kind == AcademicKind.enrolledClass ||
          row.kind == AcademicKind.attendance ||
          (row.kind == AcademicKind.grade && row.source == 'SIGAA')) &&
      row.section?.isNotEmpty == true)
    'Turma ${row.section}',
  if (row.grade case final grade?) 'Nota: $grade',
  if (row.absences case final absences?) 'Faltas: $absences',
  if (row.registeredClasses case final registered?
      when row.presentClasses != null)
    '${row.presentClasses} de $registered aulas com presença',

  if (row.detail == AcademicRecord.attendancePending)
    AcademicRecord.attendancePending
  else if (row.kind == AcademicKind.grade &&
      row.grade == null &&
      row.absences == null)
    'Aguardando publicação',
  if (row.date case final date?)
    academicDate(date, time: row.kind == AcademicKind.deadline),
  ?row.schedule,
  ?row.room,
  if (row.kind == AcademicKind.course && row.detail?.isNotEmpty == true)
    row.detail!,
  if (row.kind == AcademicKind.activity)
    switch (row.detail) {
      'assign' => 'Tarefa',
      'quiz' => 'Questionário',
      'forum' => 'Fórum',
      'resource' => 'Arquivo',
      'folder' => 'Pasta',
      'page' => 'Página',
      'url' => 'Link',
      'book' => 'Livro',
      'lesson' => 'Lição',
      _ => 'Atividade',
    },
  if (row.kind == AcademicKind.deadline && row.complete == true) 'Enviado',
  if (row.kind == AcademicKind.deadline && row.complete == false) 'Pendente',
  if (row.kind == AcademicKind.announcement &&
      row.date == null &&
      row.detail != null &&
      row.detail!.isNotEmpty)
    row.detail!,
  row.source,
].join(' · ');

List<AcademicRecord> sortedAcademic(AcademicSync sync, AcademicKind kind) {
  final list = sync.records(kind);
  if (kind == AcademicKind.grade) {
    return list..sort((a, b) {
      final term = (b.term ?? '').compareTo(a.term ?? '');
      return term == 0 ? a.title.compareTo(b.title) : term;
    });
  }
  final priority = kind == AcademicKind.announcement ? -1 : 1;
  return list..sort((a, b) {
    if (a.date == null || b.date == null) {
      return a.date == b.date
          ? a.title.compareTo(b.title)
          : (a.date == null ? 1 : -1);
    }
    return priority * a.date!.compareTo(b.date!);
  });
}

String academicEmpty(AcademicSync sync, AcademicKind kind) {
  if (!sync.loaded || sync.busy && sync.updated(kind) == null) {
    return 'Buscando dados…';
  }
  if (_needsAprender(kind) && !sync.connected(AcademicPortal.aprender3)) {
    return 'Conecte o Aprender3 para sincronizar.';
  }
  if (kind != AcademicKind.calendar && !sync.anyConnected) {
    return 'Conecte sua conta da UnB para atualizar.';
  }
  if (sync.incomplete(kind) || sync.updated(kind) == null) {
    return 'A fonte ainda não confirmou esses dados.';
  }
  return switch (kind) {
    AcademicKind.grade ||
    AcademicKind.attendance => 'Nenhum registro publicado encontrado.',
    AcademicKind.announcement =>
      'Nenhum aviso encontrado nas turmas consultadas.',
    AcademicKind.deadline =>
      'Nenhum prazo encontrado nas atividades consultadas.',
    AcademicKind.calendar => 'Nenhuma data encontrada.',
    _ => 'Nenhum registro encontrado.',
  };
}

bool _needsAprender(AcademicKind kind) => const {
  AcademicKind.deadline,
  AcademicKind.course,
  AcademicKind.activity,
}.contains(kind);

class AcademicRecordsScreen extends ConsumerStatefulWidget {
  const AcademicRecordsScreen(this.kind, {super.key});

  final AcademicKind kind;

  @override
  ConsumerState<AcademicRecordsScreen> createState() =>
      _AcademicRecordsScreenState();
}

class _AcademicRecordsScreenState extends ConsumerState<AcademicRecordsScreen> {
  String? _course;

  @override
  Widget build(BuildContext context) {
    final scope = ref.watch(homeScopeProvider);
    final sync = scope == null ? null : ref.watch(academicSyncProvider(scope));
    final kind = widget.kind;
    final records = sync == null
        ? <AcademicRecord>[]
        : sortedAcademic(sync, kind);
    final courses =
        records.map((row) => row.course).whereType<String>().toSet().toList()
          ..sort();
    final filter = courses.contains(_course) ? _course : null;
    final visible = filter == null
        ? records
        : records.where((row) => row.course == filter).toList();
    final stamp = sync?.updated(kind);
    return Scaffold(
      appBar: AppBar(
        title: Text(academicTitle(kind)),
        actions: [
          IconButton(
            tooltip: 'Atualizar dados',
            onPressed: sync == null || sync.busy
                ? null
                : () => sync.refresh(force: true),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: sync == null
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: () => sync.refresh(force: true),
              child: CustomScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                slivers: [
                  if (sync.busy)
                    const SliverToBoxAdapter(child: LinearProgressIndicator()),
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 8,
                        children: [
                          if (stamp != null)
                            Text(
                              'Atualizado em ${academicDate(stamp, time: true)}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          if (visible.isNotEmpty && sync.incomplete(kind))
                            const Text(
                              'Algumas fontes ainda não confirmaram os dados.',
                            ),
                          if (courses.length > 1)
                            DropdownButton<String>(
                              isExpanded: true,
                              value: filter,
                              hint: const Text('Todas as disciplinas'),
                              items: [
                                const DropdownMenuItem(
                                  child: Text('Todas as disciplinas'),
                                ),
                                for (final course in courses)
                                  DropdownMenuItem(
                                    value: course,
                                    child: Text(
                                      course,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                              ],
                              onChanged: (value) =>
                                  setState(() => _course = value),
                            ),
                          if (kind == AcademicKind.deadline)
                            Wrap(
                              spacing: 8,
                              children: [
                                TextButton.icon(
                                  icon: const Icon(
                                    Icons.edit_calendar_outlined,
                                  ),
                                  label: const Text('Meus prazos'),
                                  onPressed: () =>
                                      context.push('/inicio/prazos'),
                                ),
                                TextButton.icon(
                                  icon: const Icon(Icons.school_outlined),
                                  label: const Text('Cursos no Aprender3'),
                                  onPressed: () => context.push(
                                    academicPath(AcademicKind.course),
                                  ),
                                ),
                              ],
                            ),
                          if (kind == AcademicKind.course &&
                              sync.records(AcademicKind.activity).isNotEmpty)
                            TextButton.icon(
                              icon: const Icon(Icons.list_alt_outlined),
                              label: const Text('Ver atividades e materiais'),
                              onPressed: () => context.push(
                                academicPath(AcademicKind.activity),
                              ),
                            ),
                          if (visible.isEmpty) Text(academicEmpty(sync, kind)),
                          if (kind != AcademicKind.calendar &&
                              sync.loaded &&
                              (!sync.anyConnected ||
                                  (_needsAprender(kind) &&
                                      !sync.connected(
                                        AcademicPortal.aprender3,
                                      ))))
                            TextButton(
                              onPressed: () =>
                                  context.push(portalIntegrationsPath),
                              child: const Text('Abrir integrações'),
                            ),
                        ],
                      ),
                    ),
                  ),
                  SliverList.builder(
                    itemCount: visible.length,
                    itemBuilder: (context, index) {
                      final row = visible[index];
                      final unread =
                          kind == AcademicKind.announcement &&
                          sync.isUnread(row);
                      return ListTile(
                        key: ValueKey(row.key),
                        title: Text(row.title),
                        subtitle: Text(academicDetail(row)),
                        leading: unread
                            ? Icon(
                                Icons.circle,
                                size: 8,
                                color: Theme.of(context).colorScheme.primary,
                              )
                            : null,
                        trailing: unread
                            ? IconButton(
                                tooltip: 'Marcar como lido',
                                onPressed: () => _markRead(context, sync, row),
                                icon: const Icon(Icons.done),
                              )
                            : row.url == null
                            ? null
                            : const Icon(Icons.open_in_new, size: 18),
                        onTap: row.url == null
                            ? null
                            : () => _open(context, sync, row),
                      );
                    },
                  ),
                ],
              ),
            ),
    );
  }

  Future<void> _markRead(
    BuildContext context,
    AcademicSync sync,
    AcademicRecord row,
  ) async {
    try {
      await sync.markRead(row);
    } on Exception {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Não foi possível salvar a leitura.')),
        );
      }
    }
  }

  Future<void> _open(
    BuildContext context,
    AcademicSync sync,
    AcademicRecord row,
  ) async {
    final uri = row.url!;
    if (uri.scheme != 'https' ||
        uri.userInfo.isNotEmpty ||
        !const {
          'aprender3.unb.br',
          'sigaa.unb.br',
          'sig.unb.br',
          'saa.unb.br',
        }.contains(uri.host)) {
      return;
    }
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) {
        if (row.kind == AcademicKind.announcement) await sync.markRead(row);
        return;
      }
    } on Exception {
      // Preserve unread state when the link cannot be opened.
    }
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Não foi possível abrir o link.')),
      );
    }
  }
}
