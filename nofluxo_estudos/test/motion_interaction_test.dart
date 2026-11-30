import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

void main() {
  testWidgets(
    'a departing question cannot accept a stale tap during crossfade',
    (tester) async {
      var outgoingTaps = 0;
      var next = false;
      late StateSetter update;
      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setState) {
              update = setState;
              return Scaffold(
                body: StudyFadeSwitch(
                  child: next
                      ? const Align(
                          key: ValueKey('new'),
                          alignment: Alignment.bottomRight,
                          child: Text('Next question'),
                        )
                      : Align(
                          key: const ValueKey('old'),
                          alignment: Alignment.topLeft,
                          child: TextButton(
                            onPressed: () => outgoingTaps++,
                            child: const Text('Old answer'),
                          ),
                        ),
                ),
              );
            },
          ),
        ),
      );
      final oldPosition = tester.getCenter(find.text('Old answer'));
      update(() => next = true);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      await tester.tapAt(oldPosition);
      expect(
        outgoingTaps,
        0,
        reason: 'A faded question must never answer the currently active slot',
      );
      await tester.pumpAndSettle();
      expect(find.text('Next question'), findsOneWidget);
      expect(find.text('Old answer'), findsNothing);
    },
  );

  testWidgets(
    'reduce motion switches questions immediately and keeps the new action usable',
    (tester) async {
      var next = false;
      var taps = 0;
      late StateSetter update;
      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: const MediaQueryData(disableAnimations: true),
            child: StatefulBuilder(
              builder: (context, setState) {
                update = setState;
                return Scaffold(
                  body: StudyFadeSwitch(
                    child: next
                        ? TextButton(
                            key: const ValueKey('new'),
                            onPressed: () => taps++,
                            child: const Text('New answer'),
                          )
                        : const Text('Old question', key: ValueKey('old')),
                  ),
                );
              },
            ),
          ),
        ),
      );
      update(() => next = true);
      await tester.pump();
      await tester.pump();
      expect(find.text('Old question'), findsNothing);
      await tester.tap(find.text('New answer'));
      expect(taps, 1);
    },
  );

  testWidgets(
    'course opening is single-flight, and works again after returning',
    (tester) async {
      var calls = 0;
      var route = Completer<void>();
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: Scaffold(
            body: CourseCard(
              title: 'CGU — Infraestrutura de TI',
              onTap: () {
                calls++;
                return route.future;
              },
            ),
          ),
        ),
      );
      await tester.tap(find.text('Abrir percurso'));
      await tester.tap(find.text('Abrir percurso'));
      expect(calls, 1);
      route.complete();
      await tester.pumpAndSettle();
      route = Completer<void>();
      await tester.tap(find.text('Abrir percurso'));
      expect(calls, 2);
      route.complete();
      await tester.pumpAndSettle();
    },
  );

  for (final brightness in Brightness.values) {
    testWidgets(
      'website wordmark is named once and fits narrow layout in $brightness',
      (tester) async {
        final semantics = tester.ensureSemantics();
        try {
          tester.view.physicalSize = const Size(240, 600);
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.resetPhysicalSize);
          addTearDown(tester.view.resetDevicePixelRatio);
          await tester.pumpWidget(
            MaterialApp(
              theme: studyTheme(brightness),
              home: const MediaQuery(
                data: MediaQueryData(textScaler: TextScaler.linear(2)),
                child: Scaffold(
                  body: Padding(
                    padding: EdgeInsets.all(24),
                    child: Align(
                      alignment: Alignment.topLeft,
                      child: ProjectAgaveWordmark(),
                    ),
                  ),
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(find.bySemanticsLabel('Project Agave'), findsOneWidget);
          expect(tester.takeException(), isNull);
        } finally {
          semantics.dispose();
        }
      },
    );
  }

  for (final brightness in Brightness.values) {
    testWidgets(
      'course and mastery cards remain readable at 320px, 200% and $brightness',
      (tester) async {
        tester.view.physicalSize = const Size(320, 960);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        var opened = false;
        await tester.pumpWidget(
          MaterialApp(
            theme: studyTheme(brightness),
            home: MediaQuery(
              data: const MediaQueryData(
                size: Size(320, 960),
                textScaler: TextScaler.linear(2),
                disableAnimations: true,
              ),
              child: StudyPage(
                title: 'Estudar',
                children: [
                  CourseCard(
                    title:
                        'Gerenciamento de infraestrutura de redes, sistemas e serviços de TI',
                    onTap: () async {
                      opened = true;
                    },
                  ),
                  const MasteryOverview(
                    topics: [
                      {'mastered': false, 'learned': true, 'theory_read': true},
                    ],
                  ),
                ],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await tester.scrollUntilVisible(find.text('Abrir percurso'), 150);
        await Scrollable.ensureVisible(
          tester.element(find.text('Abrir percurso')),
          alignment: 0.5,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Abrir percurso'));
        expect(opened, true);
        await tester.scrollUntilVisible(
          find.byTooltip('Como é calculado o domínio?'),
          150,
        );
        await Scrollable.ensureVisible(
          tester.element(find.byTooltip('Como é calculado o domínio?')),
          alignment: 0.5,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Como é calculado o domínio?'));
        await tester.pumpAndSettle();
        expect(
          find.textContaining('8 acertos nas últimas 10 tentativas válidas'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
      },
    );
  }
}
