import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

import '../integracoes/data/academic_record.dart';
import '../integracoes/portal_config.dart';
import 'ui/academic_records_screen.dart';
import 'ui/deadlines_screen.dart';
import 'ui/home_editor.dart';
import 'ui/home_screen.dart';

List<RouteBase> homeRoutes(GlobalKey<NavigatorState> rootNavigatorKey) => [
  GoRoute(
    path: '/inicio',
    builder: (_, _) => const HomeScreen(),
    routes: [
      GoRoute(path: 'editar', builder: (_, _) => const HomeEditor()),
      if (portalIntegrationsEnabled)
        for (final kind in AcademicKind.values)
          if (kind != AcademicKind.attendance)
            GoRoute(
              path: 'academico/${kind.name}',
              parentNavigatorKey: rootNavigatorKey,
              builder: (_, _) =>
                  AcademicRecordsScreen(kind, key: ValueKey(kind)),
            ),
      GoRoute(
        path: 'prazos',
        builder: (_, state) => DeadlinesScreen(
          addOnOpen: state.uri.queryParameters['novo'] == '1',
        ),
      ),
    ],
  ),
];
