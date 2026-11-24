import 'dart:convert';
import 'dart:io';
import 'package:crypto/crypto.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:http/http.dart' as http;
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'support/public_question_answer.dart';
import 'support/reveal_account_sync.dart';

String _canonical(Object? value) {
  if (value is List) return '[${value.map(_canonical).join(',')}]';
  if (value is Map) {
    final keys = value.keys.cast<String>().toList()..sort();
    return '{${keys.map((k) => '${jsonEncode(k)}:${_canonical(value[k])}').join(',')}}';
  }
  return jsonEncode(value);
}

String _hash(Object? value) =>
    sha256.convert(utf8.encode(_canonical(value))).toString();

class _Transport extends http.BaseClient {
  final http.Client inner = http.Client();
  bool offline = false;
  final Map<String, int> attemptSends = {};
  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) {
    if (offline) throw http.ClientException('cold-proof offline');
    if (request.method == 'POST' && request.url.path.endsWith('/attempts')) {
      final event =
          jsonDecode((request as http.Request).body)['event_id'] as String;
      attemptSends.update(event, (n) => n + 1, ifAbsent: () => 1);
    }
    return inner.send(request);
  }

  @override
  void close() => inner.close();
}

void _noSpoilers(Object? value) {
  if (value is Map) {
    for (final key in value.keys) {
      expect(
        {
          'correct',
          'correct_answer',
          'correct_option_id',
          'correct_boolean',
          'explanation',
          'distractor_explanations',
          'solution',
        }.contains(key),
        false,
        reason: 'Public pending question must not contain answer fields',
      );
      _noSpoilers(value[key]);
    }
  } else if (value is List) {
    value.forEach(_noSpoilers);
  }
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const phase = String.fromEnvironment('STUDY_COLD_PHASE');
  const run = String.fromEnvironment('STUDY_COLD_RUN');
  const subject = String.fromEnvironment('STUDY_TEST_SUBJECT');
  const release = String.fromEnvironment('STUDY_EXPECTED_RELEASE');
  const examEnabled = bool.fromEnvironment(
    'STUDY_COLD_EXAM',
    defaultValue: true,
  );
  testWidgets(
    'cold process $phase restores exact pending event before network',
    (tester) async {
      await tester.runAsync(() async {
        expect(['prepare', 'resume'], contains(phase));
        expect(RegExp(r'^[a-zA-Z0-9_-]{8,64}$').hasMatch(run), true);
        expect(subject, isNotEmpty);
        expect(release, isNotEmpty);
        expect(const bool.fromEnvironment('STUDY_EXAM_FIXTURE'), false);
        final transport = _Transport()..offline = phase == 'resume';
        // No logout/session removal/cache clearing in EITHER phase. Resume is offline
        // before Supabase.restoreSession, SQLite.open and StudyController construction.
        final c = await bootstrap(client: transport);
        Future<void> settled() async {
          for (var i = 0; i < 200 && c.syncing; i++) {
            await Future<void>.delayed(const Duration(milliseconds: 25));
          }
          expect(c.syncing, false);
        }

        Future<void> wait(Finder finder) async {
          for (var i = 0; i < 120 && finder.evaluate().isEmpty; i++) {
            await tester.pump(const Duration(milliseconds: 100));
          }
          expect(finder, findsWidgets);
        }

        Future<Json> coordinate(String endpoint, [Json? value]) async {
          final uri = Uri.parse(
            'http://127.0.0.1:58432/$endpoint/$run/${Platform.isIOS ? 'ios' : 'android'}',
          );
          final response = value == null
              ? await http.get(uri).timeout(const Duration(seconds: 20))
              : await http
                    .post(
                      uri,
                      headers: {'Content-Type': 'application/json'},
                      body: jsonEncode(value),
                    )
                    .timeout(const Duration(seconds: 20));
          expect(
            response.statusCode,
            200,
            reason: 'Strict cold-proof coordinator must acknowledge',
          );
          return jsonDecode(response.body) as Json;
        }

        try {
          Json marker;
          if (phase == 'prepare') {
            const email = String.fromEnvironment('STUDY_TEST_A_EMAIL');
            const password = String.fromEnvironment('STUDY_TEST_A_PASSWORD');
            expect(email, isNotEmpty);
            expect(password, isNotEmpty);
            if (c.owner == null) await c.auth.login(email, password);
            expect(c.auth.email, email);
            await settled();
            await c.sync();
            expect(
              await c.store.pending(c.owner!),
              isEmpty,
              reason:
                  'Use clean synthetic QA state; harness never clears existing activities',
            );
            final tree = await c.get('subjects/$subject/tree', refresh: true);
            expect(tree['release_id'], release);
            final leaf = (tree['nodes'] as List).cast<Json>().firstWhere(
              (n) =>
                  n['topic_revision_id'] != null &&
                  (n['questions'] as int) >= 20,
            );
            final session = await c.prepare(
              subject,
              leaf['topic_revision_id'] as String,
              'practice',
            );
            expect(session['release_id'], release);
            final slots = (session['slots'] as List).cast<Json>();
            Json? chosen;
            for (final candidate in slots) {
              if (candidate['ack'] == null &&
                  await c.store.forSlot(c.owner!, candidate['id']) == null) {
                chosen = candidate;
                break;
              }
            }
            expect(chosen, isNotNull);
            final slot = chosen!;
            _noSpoilers(slot['question']);
            Json? exam;
            Json? examChoice;
            if (examEnabled) {
              exam = await c.prepareExam(subject);
              expect(exam['release_id'], release);
              expect((exam['slots'] as List).length, 170);
              expect(
                DateTime.parse(
                  exam['deadline'],
                ).isAfter(DateTime.now().toUtc()),
                true,
              );
              final examSlot = (exam['slots'] as List).first as Json;
              examChoice = await c.answerExam(
                exam,
                examSlot,
                firstPublicAnswer(examSlot),
              );
              expect(examChoice['state'], 'acked');
            }
            await settled();
            transport.offline = true;
            // Mount the actual pending practice UI before creating the pending answer.
            await tester.pumpWidget(
              MaterialApp(
                home: SessionScreen(c: c, id: session['id']),
              ),
            );
            await wait(find.byType(AnswerChoice));
            final op = await c.answer(
              session,
              slot,
              firstPublicAnswer(slot['question'] as Json),
            );
            await wait(
              find.text(
                'Resposta salva. A correção ficará disponível ao sincronizar.',
              ),
            );
            expect(find.byKey(const Key('correct-answer-label')), findsNothing);
            expect(op['state'], 'queued');
            expect(op['ack'], isNull);
            marker = {
              'schema': 1,
              'run': run,
              'platform': Platform.isIOS ? 'ios' : 'android',
              'owner': c.owner,
              'subject': subject,
              'release': release,
              'session': session['id'],
              'slot': slot['id'],
              'event': op['event_id'],
              'body_sha256': _hash(op['body']),
              'question_sha256': _hash(slot['question']),
              'device_sha256': _hash(await c.store.device()),
              'prepare_pid': pid,
              'prepare_nonce': DateTime.now().microsecondsSinceEpoch.toString(),
              'exam': exam?['id'],
              'deadline': exam?['deadline'],
              'exam_slot': examChoice?['slot_id'],
              'exam_fingerprint': exam == null
                  ? null
                  : _hash({'exam': exam, 'choice': examChoice}),
            };
            await c.store.db.insert('meta', {
              'key': 'cold-proof/$run',
              'value': jsonEncode(marker),
            });
            expect(
              (await c.store.pending(
                c.owner!,
              )).where((op) => op['kind'] == 'attempt').length,
              1,
            );
            expect((await coordinate('prepare', marker))['accepted'], true);
            binding.reportData = {
              'cold_phase': phase,
              'checkpoint': marker,
              'ready_for_host_termination': true,
            };
          } else {
            final host = await coordinate('checkpoint');
            marker = host['checkpoint'] as Json;
            expect(marker['run'], run);
            expect(marker['subject'], subject);
            expect(marker['release'], release);
            expect(
              c.owner,
              marker['owner'],
              reason: 'Owner must restore without login',
            );
            expect(
              pid,
              isNot(marker['prepare_pid']),
              reason: 'Host must terminate the original OS process',
            );
            final saved = await c.store.db.query(
              'meta',
              where: 'key=?',
              whereArgs: ['cold-proof/$run'],
            );
            expect(saved, hasLength(1));
            expect(
              _hash(jsonDecode(saved.single['value'] as String)),
              _hash(marker),
            );
            expect(_hash(await c.store.device()), marker['device_sha256']);
            final op = await c.store.forEvent(c.owner!, marker['event']);
            expect(op, isNotNull);
            expect(op!['owner'], marker['owner']);
            expect(op['state'], 'queued');
            expect(op['ack'], isNull);
            expect(op['slot_id'], marker['slot']);
            expect(_hash(op['body']), marker['body_sha256']);
            final session = await c.store.cached(
              c.owner!,
              'session/${marker['session']}',
            );
            expect(session!['release_id'], release);
            final slot = (session['slots'] as List).cast<Json>().singleWhere(
              (s) => s['id'] == marker['slot'],
            );
            expect(_hash(slot['question']), marker['question_sha256']);
            _noSpoilers(slot['question']);
            expect(transport.attemptSends, isEmpty);
            // Restore visible pending count without advancing/reanswering the queued slot.
            final restoredPending = await c.store.pending(c.owner!);
            expect(restoredPending, isNotEmpty);
            await tester.pumpWidget(MaterialApp(home: AccountScreen(c: c)));
            await revealAccountSync(tester);
            final pendingCount = find.text(
              '${restoredPending.length} atividades aguardando envio.',
            );
            await wait(pendingCount);
            expect(pendingCount.hitTestable(), findsOneWidget);
            expect(find.byKey(const Key('correct-answer-label')), findsNothing);
            expect(transport.attemptSends, isEmpty);
            if (examEnabled) {
              expect(marker['exam'], isNotNull);
              final exam = await c.store.cached(
                c.owner!,
                'exams/${marker['exam']}',
              );
              final choice = await c.store.forSlot(
                c.owner!,
                marker['exam_slot'],
              );
              expect(
                _hash({'exam': exam, 'choice': choice}),
                marker['exam_fingerprint'],
              );
              expect(exam!['deadline'], marker['deadline']);
              expect(
                DateTime.parse(
                  exam['deadline'],
                ).isAfter(DateTime.now().toUtc()),
                true,
              );
            }
            await settled();
            transport.offline = false;
            await c.sync();
            await c.sync();
            final acked = await c.store.forEvent(c.owner!, marker['event']);
            expect(acked!['state'], 'acked');
            expect(acked['ack']['event_id'], marker['event']);
            expect(_hash(acked['body']), marker['body_sha256']);
            expect(transport.attemptSends[marker['event']], 1);
            expect(
              (await c.store.pending(
                c.owner!,
              )).where((o) => o['event_id'] == marker['event']),
              isEmpty,
            );
            final history = await c.get(
              'subjects/$subject/history',
              refresh: true,
            );
            expect(
              (history['items'] as List)
                  .where((o) => o['event_id'] == marker['event'])
                  .length,
              1,
            );
            if (examEnabled) {
              final liveExam = await c.get(
                'exams/${marker['exam']}',
                refresh: true,
              );
              expect(liveExam['id'], marker['exam']);
              expect(liveExam['deadline'], marker['deadline']);
            }
            final proof = {
              'checkpoint': marker,
              'resume_pid': pid,
              'resume_nonce': DateTime.now().microsecondsSinceEpoch.toString(),
              'offline_restored': true,
              'no_spoiler': true,
              'sent_once': true,
              'acked_once': true,
              'history_once': true,
              'exam_restored': examEnabled,
            };
            expect((await coordinate('resume', proof))['accepted'], true);
            binding.reportData = {'cold_phase': phase, ...proof};
          }
        } finally {
          await tester.pumpWidget(const SizedBox.shrink());
          c.dispose();
          await c.store.close();
          transport.close();
        }
      });
    },
    timeout: const Timeout(Duration(minutes: 4)),
  );
}
