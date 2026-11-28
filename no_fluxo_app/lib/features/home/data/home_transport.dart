import '../../../core/services/supabase_service.dart';
import '../domain/home_state.dart';

abstract interface class HomeTransport {
  bool isActive(String subject);
  Future<({HomeSnapshot snapshot, Set<String> acknowledged})> fetch(
    String subject,
    List<String> pending,
  );
  Future<void> save(String subject, int revision, HomeEdit edit, Json change);
}

class SupabaseHomeTransport implements HomeTransport {
  @override
  bool isActive(String subject) =>
      SupabaseService.currentAuthUser?.id == subject;

  @override
  Future<({HomeSnapshot snapshot, Set<String> acknowledged})> fetch(
    String subject,
    List<String> pending,
  ) async {
    final data =
        await SupabaseService.client.rpc<dynamic>(
              'get_mobile_home',
              params: {'p_subject': subject, 'p_pending': pending},
            )
            as Json;
    return (
      snapshot: HomeSnapshot.fromJson(data),
      acknowledged: (data['acknowledged'] as List).cast<String>().toSet(),
    );
  }

  @override
  Future<void> save(
    String subject,
    int revision,
    HomeEdit edit,
    Json change,
  ) async {
    final response =
        await SupabaseService.client.rpc<dynamic>(
              'save_mobile_home',
              params: {
                'p_subject': subject,
                'p_expected_revision': revision,
                'p_operation_id': edit.id,
                'p_intent': edit.toJson(),
                'p_change': change,
              },
            )
            as Json;
    if (response['status'] != 'accepted' && response['status'] != 'conflict') {
      throw const FormatException('Invalid Home write receipt');
    }
  }
}
