import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:no_fluxo_app/features/home/data/home_controller.dart';
import 'package:no_fluxo_app/features/home/routes.dart';
import 'package:no_fluxo_app/features/home/ui/academic_records_screen.dart';
import 'package:no_fluxo_app/features/integracoes/data/academic_record.dart';
import 'package:timezone/data/latest_all.dart' as tz_data;

void main() {
  testWidgets('the integrations shortcut opens details above the home shell', (
    tester,
  ) async {
    tz_data.initializeTimeZones();
    final root = GlobalKey<NavigatorState>();
    final router = GoRouter(
      initialLocation: '/integracoes',
      navigatorKey: root,
      routes: [
        GoRoute(
          path: '/integracoes',
          builder: (context, _) => Scaffold(
            body: TextButton(
              onPressed: () =>
                  context.push(academicPath(AcademicKind.announcement)),
              child: const Text('Abrir avisos acadêmicos'),
            ),
          ),
        ),
        StatefulShellRoute.indexedStack(
          builder: (_, _, shell) => Scaffold(body: shell),
          branches: [StatefulShellBranch(routes: homeRoutes(root))],
        ),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [homeScopeProvider.overrideWithValue(null)],
        child: MaterialApp.router(routerConfig: router),
      ),
    );
    await tester.tap(find.text('Abrir avisos acadêmicos'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byType(AcademicRecordsScreen), findsOneWidget);
    expect(find.text('Avisos da turma'), findsOneWidget);
    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('Abrir avisos acadêmicos'), findsOneWidget);
  });
}
