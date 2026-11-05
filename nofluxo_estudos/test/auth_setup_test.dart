import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/course_groups.dart';
import 'package:nofluxo_estudos/data/study_setup.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final result in ['saved', 'unavailable', 'different']) {
    test('Supabase setup metadata acknowledgement: $result', () async {
      const id = 'f1123c8b-dd88-4b7c-9672-aa0ac1291a11';
      var user = <String, dynamic>{
        'id': id,
        'aud': 'authenticated',
        'email': 'fixture@example.test',
        'created_at': '2026-11-01T00:00:00Z',
        'app_metadata': {'provider': 'email'},
        'user_metadata': {'full_name': 'Existing Name', 'consent': true},
      };
      final token =
          'e30.${base64Url.encode(utf8.encode(jsonEncode({'sub': id, 'role': 'authenticated', 'exp': 4102444800}))).replaceAll('=', '')}.signature';
      Map? submitted;
      final client = SupabaseClient(
        'https://fixture.supabase.co',
        'public-key',
        authOptions: const AuthClientOptions(autoRefreshToken: false),
        httpClient: MockClient((request) async {
          if (request.url.path == '/auth/v1/token') {
            return http.Response(
              jsonEncode({
                'access_token': token,
                'refresh_token': 'fixture-refresh',
                'token_type': 'bearer',
                'expires_in': 3600,
                'user': user,
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          if (request.method == 'PUT' && request.url.path == '/auth/v1/user') {
            submitted = jsonDecode(request.body) as Map;
            expect(request.headers['Authorization'], 'Bearer $token');
            if (result == 'unavailable') {
              return http.Response('{"msg":"offline"}', 503);
            }
            final patch = (submitted!['data'] as Map).cast<String, dynamic>();
            if (result == 'different') {
              patch[StudySetup.metadataKey] = StudySetup(
                group: CourseGroup.all,
              ).toJson();
            }
            user = {
              ...user,
              'user_metadata': {...user['user_metadata'] as Map, ...patch},
            };
            return http.Response(
              jsonEncode(user),
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response('{}', 200);
        }),
      );
      await client.auth.signInWithPassword(
        email: 'fixture@example.test',
        password: 'synthetic',
      );
      final auth = SupabaseAuthGateway(client);
      expect(auth.studySetup, isNull);
      final choice = StudySetup(
        group: CourseGroup.concursos,
        subjectIds: ['cgu'],
      );
      if (result == 'saved') {
        await auth.saveStudySetup(choice);
        expect(auth.studySetup!.subjectIds, {'cgu'});
        expect(
          client.auth.currentUser!.userMetadata!['full_name'],
          'Existing Name',
        );
        expect(client.auth.currentUser!.userMetadata!['consent'], true);
        // A new gateway reads completion from the account, not device flags.
        final restored = SupabaseAuthGateway(client);
        expect(restored.studySetup!.group, CourseGroup.concursos);
        restored.dispose();
      } else {
        await expectLater(
          auth.saveStudySetup(choice),
          throwsA(isA<AuthException>()),
        );
      }
      expect((submitted!['data'] as Map).keys, [StudySetup.metadataKey]);
      auth.dispose();
      await client.dispose();
    });
  }
}
