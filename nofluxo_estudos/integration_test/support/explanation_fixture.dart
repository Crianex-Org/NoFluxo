import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

// Local-only formatting sample based on the reviewed first precalculus bank.
// No production content is changed or fetched. The mock transport never sends.
const explanationQuestion = <String, dynamic>{
  'item_id': 'preview-question',
  'revision_id': 'preview-revision',
  'format': 'ABCDE',
  'stem': r'Desenvolva $(2x-3)^2$ e assinale a expressão equivalente.',
  'options': [
    {'id': 'A', 'text': r'$2x^2-12x+9$'},
    {'id': 'B', 'text': r'$4x^2-12x+9$'},
    {'id': 'C', 'text': r'$4x^2-6x+9$'},
    {'id': 'D', 'text': r'$4x^2+12x+9$'},
    {'id': 'E', 'text': r'$4x^2-9$'},
  ],
};
const explanationSolution = r'''## Identifique os termos
Na expressão $(2x-3)^2$, o primeiro termo é $2x$ e o segundo é $3$.

:::concept Quadrado de uma diferença
$(a-b)^2=a^2-2ab+b^2$.

O termo do meio é duas vezes o produto dos termos, com sinal negativo. Essa identidade vale para todos os números reais $a$ e $b$.
:::
---
## Desenvolva cada parcela
Substitua $a=2x$ e $b=3$ na identidade:

$$(2x)^2-2\cdot(2x)\cdot3+3^2.$$

Assim, $(2x)^2=4x^2$, o termo misto é $-12x$ e $3^2=9$.
---
## Reúna e confira
Portanto,

$$(2x-3)^2=4x^2-12x+9.$$

A alternativa correta é **B**. Para conferir, tome $x=1$: a expressão original vale $(2-3)^2=1$, e o resultado desenvolvido também vale $4-12+9=1$. A conferência ajuda a detectar um erro; a identidade algébrica é a justificativa.''';
const explanationDistractors = <String, String>{
  'A': r'''## O coeficiente também é elevado ao quadrado
Esta alternativa usa $2x^2$ no primeiro termo, mas $(2x)^2=4x^2$.

:::concept Potência de um produto
$(ab)^2=a^2b^2$. O quadrado se aplica aos dois fatores.
:::
---
## Confira em um valor simples
Em $x=1$, a alternativa A dá $2-12+9=-1$. A expressão original dá $(2-3)^2=1$. Portanto, não são equivalentes.''',
  'C': r'''## Falta um fator no termo misto
A alternativa C usa $-6x$, mas o termo misto é

$$-2\cdot(2x)\cdot3=-12x.$$

:::concept Dois produtos iguais
Em $(a-b)(a-b)$, os produtos $a(-b)$ e $(-b)a$ somam $-2ab$.
:::
---
## Compare com a expressão original
Tome $x=1$. A alternativa C dá $4-6+9=7$, enquanto $(2-3)^2=1$.

A diferença confirma o erro no termo misto. O desenvolvimento correto é $4x^2-12x+9$.''',
  'D': r'''## Observe o sinal da diferença
A alternativa D troca o sinal do termo misto. Como o binômio é uma diferença, o termo $2ab$ entra com sinal negativo.
---
## Confira o resultado
Em $x=1$, a alternativa D vale $4+12+9=25$, mas a expressão original vale $1$. O termo correto é $-12x$.''',
  'E': r'''## O termo misto não desaparece
A alternativa E usa $4x^2-9=(2x-3)(2x+3)$. Esse é o produto da soma pela diferença, e não o quadrado de uma diferença.

:::concept Duas identidades diferentes
$(a-b)(a+b)=a^2-b^2$, enquanto $(a-b)^2=a^2-2ab+b^2$.
:::
---
## Compare em $x=1$
A alternativa E vale $4-9=-5$, mas $(2-3)^2=1$. O termo $-12x$ e o sinal positivo de $9$ são necessários no quadrado.''',
};

class ExplanationPreviewAuth extends AuthGateway {
  @override
  String? get account => 'explanation-preview';
  @override
  String? get token => 'local-fixture-never-sent';
  @override
  String? get email => 'preview@example.invalid';
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

class ExplanationFixture {
  ExplanationFixture._(this.store, this.controller, this.router);
  final StudyStore store;
  final StudyController controller;
  final GoRouter router;
  final brightness = ValueNotifier(Brightness.light);
  final scale = ValueNotifier(1.0);
  final reduceMotion = ValueNotifier(false);
  bool offline = false;
  Future<void>? answerGate;
  int answers = 0;
  Json? lastAck;
  Object? lastAnswer;

  static Future<ExplanationFixture> create(
    StudyStore store, {
    Json question = explanationQuestion,
    String solution = explanationSolution,
    Map<String, String> distractors = explanationDistractors,
    String correctAnswer = 'B',
  }) async {
    final auth = ExplanationPreviewAuth();
    late ExplanationFixture fixture;
    final client = MockClient((request) async {
      if (fixture.offline) throw http.ClientException('Local offline fixture');
      final path = request.url.path;
      Object value = {};
      if (path.endsWith('/attempts')) {
        final body = jsonDecode(request.body) as Json;
        fixture.answers++;
        await fixture.answerGate;
        fixture.lastAnswer = body['answer'];
        fixture.lastAck = {
          'event_id': body['event_id'],
          'accepted': true,
          'accepted_at': '2026-10-19T08:00:00.000Z',
          'correct': body['answer'] == correctAnswer,
          'correct_answer': correctAnswer,
          'explanation': solution,
          'distractor_explanations': distractors,
        };
        value = fixture.lastAck!;
      } else if (path.endsWith('/sessions/explanation-preview')) {
        value = (await store.cached(
          auth.account!,
          'session/explanation-preview',
        ))!;
      } else if (path.endsWith('/history')) {
        value = {
          'items': [
            if (fixture.lastAck != null)
              {
                ...fixture.lastAck!,
                'question': question,
                'answer': fixture.lastAnswer,
                'slot_id': 'preview-slot-1',
              },
          ],
        };
      } else if (path.endsWith('/activity')) {
        value = {'unavailable': true};
      } else if (path.endsWith('/subjects')) {
        value = {'subjects': []};
      } else if (path.endsWith('/batches')) {
        final body = jsonDecode(request.body) as Json;
        value = {
          'accepted': true,
          'sequence': body['sequence'],
          'device_id': body['device_id'],
        };
      } else if (path.endsWith('/progress')) {
        value = {'topics': []};
      }
      return http.Response(
        jsonEncode(value),
        200,
        headers: {'content-type': 'application/json'},
      );
    });
    final c = StudyController(
      auth,
      StudyApi(Uri.parse('http://127.0.0.1:58430'), auth, client: client),
      store,
    );
    await store.cache(auth.account!, 'session/explanation-preview', {
      'id': 'explanation-preview',
      'subject_id': 'preview-subject',
      'mode': 'practice',
      'slots': [
        for (var i = 1; i <= 2; i++)
          {
            'id': 'preview-slot-$i',
            'item_id': 'preview-question',
            'question': question,
          },
      ],
    });
    late final GoRouter router;
    router = GoRouter(
      routes: [
        GoRoute(
          path: '/',
          builder: (_, _) => Scaffold(
            appBar: AppBar(title: const Text('Cálculo 1 · prévia local')),
            body: Center(
              child: FilledButton(
                key: const Key('preview-start'),
                onPressed: () => router.push('/session'),
                child: const Text('Testar questão e explicação'),
              ),
            ),
          ),
        ),
        GoRoute(
          path: '/session',
          builder: (_, _) => SessionScreen(c: c, id: 'explanation-preview'),
        ),
        GoRoute(
          path: '/history',
          builder: (_, _) => HistoryScreen(c: c, subject: 'preview-subject'),
        ),
      ],
    );
    fixture = ExplanationFixture._(store, c, router);
    return fixture;
  }

  Widget app() {
    return ListenableBuilder(
      listenable: Listenable.merge([brightness, scale, reduceMotion]),
      builder: (_, _) => MaterialApp.router(
        debugShowCheckedModeBanner: false,
        theme: studyTheme(brightness.value),
        routerConfig: router,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(
            textScaler: TextScaler.linear(scale.value),
            disableAnimations: reduceMotion.value,
          ),
          child: child!,
        ),
      ),
    );
  }

  Future<void> dispose() async {
    router.dispose();
    controller.dispose();
    controller.api.close();
    controller.auth.dispose();
    brightness.dispose();
    scale.dispose();
    reduceMotion.dispose();
    await store.close();
  }
}
