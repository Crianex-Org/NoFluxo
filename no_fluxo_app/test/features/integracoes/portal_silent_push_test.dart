import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_silent_push.dart';
import 'package:no_fluxo_app/features/integracoes/portal_config.dart';

void main() {
  final now = DateTime.utc(2026, 11, 27, 10);
  final valid = <String, dynamic>{
    'type': portalRefreshType,
    'v': '1',
    'requested_at': '2026-11-27T10:00:00Z',
  };

  test('only versioned and current silent refresh messages are accepted', () {
    expect(PortalRefreshSignal.parse(valid, now)?.requestedAt, now);
    expect(PortalRefreshSignal.parse({...valid, 'v': '2'}, now), isNull);
    expect(
      PortalRefreshSignal.parse({...valid, 'type': 'vacancy'}, now),
      isNull,
    );
    expect(PortalRefreshSignal.parse(valid, now, hasAlert: true), isNull);
    for (final invalid in [
      null,
      'bad time',
      '2026-11-27T10:00:00',
      '2026-11-27T05:59:59Z',
      '2026-11-27T10:05:01Z',
    ]) {
      expect(
        PortalRefreshSignal.parse({...valid, 'requested_at': invalid}, now),
        isNull,
      );
    }
  });
}
