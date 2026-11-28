import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/notificacao_model.dart';
import '../../../core/models/turma_model.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/services/periodo_letivo.dart';
import '../../../core/utils/horario_slots.dart';
import '../../grade/data/grade_repository.dart';
import '../../grade/domain/grade_builder.dart';
import '../../integracoes/data/academic_record.dart';
import '../../integracoes/data/academic_sync.dart';
import '../../integracoes/portal_config.dart';
import '../../notificacoes/data/notificacoes_repository.dart';
import '../../notificacoes/providers/notificacoes_provider.dart';
import '../../perfil/data/perfil_repository.dart';
import '../domain/home_state.dart';
import 'home_controller.dart';
import 'home_storage.dart';

final homeGradeChangedProvider = StateProvider<int>((_) => 0);

final homeSourcesProvider = ChangeNotifierProvider.autoDispose
    .family<HomeSources, HomeScope>((ref, scope) {
      final storage = ref.watch(homeStorageProvider);
      final sources = HomeSources(
        scope: scope,
        storage: storage,
        auth: () => ref.read(authProvider).valueOrNull,
        active: () =>
            ref.read(homeScopeProvider) == scope &&
            (scope.subject == null ||
                ref.read(homeTransportProvider).isActive(scope.subject!)),
        gradeRepository: ref.watch(gradeRepositoryProvider),
        noticesRepository: ref.watch(notificacoesRepositoryProvider),
        portalClasses: () => portalIntegrationsEnabled
            ? ref
                  .read(academicSyncProvider(scope))
                  .records(AcademicKind.enrolledClass)
            : const [],
        portalClassesUpdated: () => portalIntegrationsEnabled
            ? ref
                  .read(academicSyncProvider(scope))
                  .updated(AcademicKind.enrolledClass)
            : null,
      );
      if (portalIntegrationsEnabled) {
        ref.listen(
          academicSyncProvider(
            scope,
          ).select((value) => value.updated(AcademicKind.enrolledClass)),
          (_, _) => sources.portalEnrollmentChanged(),
        );
      }
      ref.listen(authProvider, (_, _) => unawaited(sources.refresh()));
      ref.listen(
        homeGradeChangedProvider,
        (_, _) => unawaited(sources.refresh()),
      );
      ref.listen(
        unreadCountProvider,
        (_, _) => unawaited(sources.refreshNotices()),
      );
      unawaited(sources.start());
      return sources;
    });

final homeProgressProvider = Provider.autoDispose.family<void, HomeScope>((
  ref,
  scope,
) {
  final sources = ref.watch(homeSourcesProvider(scope).notifier);
  ref.listen(progressoPerfilProvider, (_, next) {
    final hours = next.valueOrNull?.total;
    if (hours != null && hours.temExigencia) {
      unawaited(sources.saveProgress(hours.realizado, hours.exigido!));
    }
  }, fireImmediately: true);
});

class HomeSources extends ChangeNotifier {
  HomeSources({
    required this.scope,
    required this.storage,
    required this.auth,
    required this.active,
    required this.gradeRepository,
    required this.noticesRepository,
    this.portalClasses,
    this.portalClassesUpdated,
  });

  final HomeScope scope;
  final HomeStorage storage;
  final AuthState? Function() auth;
  final bool Function() active;
  final GradeRepository gradeRepository;
  final NotificacoesRepository noticesRepository;
  final List<AcademicRecord> Function()? portalClasses;
  final DateTime? Function()? portalClassesUpdated;

  Json? _grade;
  List<TurmaModel> _portalGrade = const [];

  Json? _notices;
  Json? progress;
  bool gradeFailed = false;
  Future<void>? _initializing;
  bool _disposed = false;
  bool _refreshingGrade = false;
  bool _refreshGradeAgain = false;
  bool _refreshingNotices = false;
  bool _refreshNoticesAgain = false;
  bool loaded = false;
  bool gradeStale = true;
  bool noticesStale = true;

  bool get _active => !_disposed && active();
  DateTime? get gradeUpdated {
    final catalog = DateTime.tryParse(_grade?['at'] as String? ?? '');
    final portal = _visiblePortalGrade.isEmpty
        ? null
        : portalClassesUpdated?.call();
    return portal != null && (catalog == null || portal.isAfter(catalog))
        ? portal
        : catalog;
  }

  DateTime? get noticesUpdated =>
      DateTime.tryParse(_notices?['at'] as String? ?? '');
  int? get unread => _notices?['unread'] as int?;

  List<NotificacaoModel> get notices =>
      (_notices?['items'] as List? ?? const [])
          .map((item) => NotificacaoModel.fromJson(item as Json))
          .toList();

  List<TurmaModel> get _visiblePortalGrade {
    final enrollments = portalClasses?.call() ?? const [];
    final term =
        _grade?['term'] as String? ?? periodoLetivoPorData(DateTime.now());
    return projectPortalSchedule(enrollments, _portalGrade, term);
  }

  void portalEnrollmentChanged() {
    _notify();
    unawaited(refresh());
  }

  List<TurmaGrade>? get turmas {
    final portal = _visiblePortalGrade;
    if (_grade == null && portal.isEmpty) return null;
    final portalCodes = portal
        .map((item) => item.codigoMateria?.trim().toUpperCase())
        .toSet();
    return combinarTurmasGrade([
      ...portal,
      for (final item in _decodeTurmas(_grade?['automatic']))
        if (!portalCodes.contains(item.codigoMateria?.trim().toUpperCase()))
          item,
    ], _decodeTurmas(_grade?['manual']));
  }

  GradeSemanal? get grade =>
      turmas == null ? null : montarGradeSemanal(turmas!);

  List<TurmaModel> _decodeTurmas(Object? data) => (data as List? ?? const [])
      .map((item) => TurmaModel.fromJson(item as Json))
      .toList();

  Future<void> start() => _initializing ??= _load();

  Future<void> _load() async {
    try {
      final cached = await Future.wait([
        storage.read(scope.key, 'grade-v1'),
        storage.read(scope.key, 'notices-v1'),
        storage.read(scope.key, 'progress-v1'),
      ]);
      if (!_active) return;
      _grade = cached[0];
      _notices = cached[1];
      progress ??= cached[2];
    } catch (_) {
      // A cache read failure still allows a fresh source response.
    }
    loaded = true;
    _notify();
    unawaited(refresh());
  }

  Future<void> refresh() async {
    await start();
    if (!_active) return;
    await Future.wait([_refreshGrade(), refreshNotices()]);
  }

  Future<void> _refreshGrade() async {
    if (_refreshingGrade) {
      _refreshGradeAgain = true;
      return;
    }
    final identity = auth();
    if (identity == null || (scope.subject != null && identity.user == null)) {
      return;
    }
    final profileSubject = identity.user?.authId;
    if (profileSubject != null && profileSubject != scope.subject) return;
    final userId = identity.user?.idUser ?? 0;
    _refreshingGrade = true;
    try {
      final repo = gradeRepository;
      final FontesGrade grades;
      if (repo is SupabaseGradeRepository) {
        grades = await repo.carregarFontes(
          idUser: userId,
          dados: identity.dados,
        );
      } else {
        final items = await repo.carregarGrade(
          idUser: userId,
          dados: identity.dados,
        );
        grades = (
          periodo: periodoLetivoPorData(DateTime.now()),
          automaticas: items
              .where((item) => !item.manual)
              .map((item) => item.turma)
              .toList(),
          manuais: items
              .where((item) => item.manual)
              .map((item) => item.turma)
              .toList(),
        );
      }
      if (!_active) return;
      final previous = _grade?['term'] == grades.periodo ? _grade : null;
      final automatic = grades.automaticas;
      final enrollment = portalClasses?.call() ?? const [];
      final enrolled = [
        for (final row in enrollment)
          if (row.term == grades.periodo &&
              row.code != null &&
              row.section != null)
            (codigo: row.code!, turma: row.section!),
      ];
      final portal = repo is SupabaseGradeRepository && enrolled.isNotEmpty
          ? await repo
                .turmasMatriculadas(enrolled, grades.periodo)
                .catchError((Object _) => <TurmaModel>[])
          : const <TurmaModel>[];
      if (!_active) return;
      if (portal.isNotEmpty || enrolled.isEmpty) {
        _portalGrade = portal;
      }
      gradeStale = automatic == null && _visiblePortalGrade.isEmpty;
      gradeFailed = gradeStale;
      if (automatic == null && previous == null && grades.manuais.isEmpty) {
        return;
      }
      final next = <String, dynamic>{
        'term': grades.periodo,
        'at': automatic == null
            ? (previous?['at'])
            : DateTime.now().toUtc().toIso8601String(),
        'automatic':
            automatic?.map((turma) => turma.toJson()).toList() ??
            previous?['automatic'],
        'manual': grades.manuais.map((turma) => turma.toJson()).toList(),
      };
      await storage.write(scope.key, 'grade-v1', next);
      if (_active) _grade = next;
    } catch (_) {
      gradeStale = true;
      gradeFailed = true;
    } finally {
      _refreshingGrade = false;
      _notify();
      if (_refreshGradeAgain && _active) {
        _refreshGradeAgain = false;
        unawaited(_refreshGrade());
      }
    }
  }

  Future<void> refreshNotices() async {
    await start();
    if (!_active || scope.subject == null) return;
    if (_refreshingNotices) {
      _refreshNoticesAgain = true;
      return;
    }
    _refreshingNotices = true;
    try {
      final response = await noticesRepository.listarNotificacoes(
        limit: 3,
        somenteNaoLidas: true,
      );
      if (!_active) return;
      final next = <String, dynamic>{
        'at': DateTime.now().toUtc().toIso8601String(),
        'unread': response.totalNaoLidas,
        'items': response.items.map((item) => item.toJson()).toList(),
      };
      await storage.write(scope.key, 'notices-v1', next);
      if (_active) {
        _notices = next;
        noticesStale = false;
      }
    } catch (_) {
      noticesStale = true;
    } finally {
      _refreshingNotices = false;
      _notify();
      if (_refreshNoticesAgain && _active) {
        _refreshNoticesAgain = false;
        unawaited(refreshNotices());
      }
    }
  }

  Future<void> saveProgress(num done, num required) async {
    if (!_active ||
        (progress?['done'] == done && progress?['required'] == required)) {
      return;
    }
    final next = {'done': done, 'required': required};
    try {
      await storage.write(scope.key, 'progress-v1', next);
      if (!_active) return;
      progress = next;
      _notify();
    } catch (_) {
      // Retain the previous projection when a write fails.
    }
  }

  void _notify() {
    if (_active) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

// Raw SIGAA schedules stay in the protected connector cache. A matching
// catalogue row adds metadata, but is optional for showing a class time.
List<TurmaModel> projectPortalSchedule(
  List<AcademicRecord> enrollments,
  List<TurmaModel> catalogue,
  String term,
) {
  final known = {
    for (final row in catalogue)
      (
        row.anoPeriodo,
        row.codigoMateria?.trim().toUpperCase(),
        _section(row.turma),
      ): row,
  };
  final projection = <(String, String, String), TurmaModel>{};
  for (final record in enrollments) {
    final code = record.code?.trim().toUpperCase();
    final section = record.section?.trim();
    if (record.term != term ||
        code == null ||
        code.isEmpty ||
        section == null ||
        section.isEmpty) {
      continue;
    }
    final key = (term, code, _section(section));
    final row = known[key];
    final portalSchedule = record.schedule;
    final schedule = parseHorarioToMask(portalSchedule) == BigInt.zero
        ? row?.horario
        : portalSchedule;
    if (parseHorarioToMask(schedule) == BigInt.zero) continue;
    projection[key] = TurmaModel(
      idTurmas: row?.idTurmas ?? _localPortalId(record.key),
      idMateria: row?.idMateria ?? 0,
      turma: row?.turma ?? section,
      docente: row?.docente,
      horario: schedule,
      local: record.room?.trim().isNotEmpty == true ? record.room : row?.local,
      anoPeriodo: term,
      codigoMateria: code,
      nomeMateria: record.title,
    );
  }
  return projection.values.toList();
}

String _section(String value) {
  final normalized = value.trim().toUpperCase();
  return int.tryParse(normalized)?.toString() ?? normalized;
}

int _localPortalId(String identity) {
  var hash = 17;
  for (final unit in identity.codeUnits) {
    hash = (hash * 31 + unit) & 0x3fffffff;
  }
  return -hash - 1;
}
