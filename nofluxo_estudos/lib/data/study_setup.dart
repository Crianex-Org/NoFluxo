import 'course_groups.dart';

/// Personalization only. Never an enrollment, entitlement or proficiency claim.
/// Account metadata makes completion portable across devices and login methods.
class StudySetup {
  StudySetup({required this.group, Iterable<String> subjectIds = const []})
    : subjectIds = Set.unmodifiable(subjectIds) {
    if (!{
          CourseGroup.all,
          CourseGroup.concursos,
          CourseGroup.university,
        }.contains(group) ||
        this.subjectIds.length > 100 ||
        this.subjectIds.any((id) => id.isEmpty || id.length > 128) ||
        (group == CourseGroup.all && this.subjectIds.isNotEmpty)) {
      throw const FormatException('Invalid study setup');
    }
  }
  static const metadataKey = 'study_setup_v1';
  final CourseGroup group;
  final Set<String> subjectIds;

  static StudySetup? tryParse(Object? value) {
    if (value is! Map ||
        value['version'] != 1 ||
        !{'all', 'concursos', 'university'}.contains(value['group']) ||
        value['subjects'] is! List ||
        (value['subjects'] as List).length > 100 ||
        (value['subjects'] as List).any((id) => id is! String)) {
      return null;
    }
    try {
      return StudySetup(
        group: CourseGroup.fromId(value['group']),
        subjectIds: (value['subjects'] as List).cast<String>(),
      );
    } on FormatException {
      return null;
    }
  }

  Map<String, dynamic> toJson() => {
    'version': 1,
    'group': group.id,
    'subjects': subjectIds.toList()..sort(),
  };
}
