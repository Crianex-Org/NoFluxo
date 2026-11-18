import 'api.dart';

/// Presentation groups use the published kind, never guesses from a title.
/// Unknown kinds stay discoverable while the catalog evolves.
enum CourseGroup {
  all('all', 'Todos', 'Todos os seus percursos'),
  university('university', 'Universidade', 'Disciplinas para a sua graduação'),
  concursos('concursos', 'Concursos', 'Preparação para a sua aprovação'),
  other('other', 'Outros percursos', 'Mais caminhos para aprender');

  const CourseGroup(this.id, this.label, this.description);
  final String id, label, description;

  static CourseGroup fromId(Object? id) =>
      values.where((g) => g.id == id).firstOrNull ?? all;

  static CourseGroup forKind(Object? kind) => switch (kind) {
    'university' || 'university_course' => university,
    'concurso' || 'exam' => concursos,
    _ => other,
  };

  bool includes(Json course) => this == all || forKind(course['kind']) == this;
  List<Json> courses(List<Json> allCourses) =>
      allCourses.where(includes).toList();

  /// Always expose the two main areas, even when one has no published courses.
  static List<CourseGroup> available(
    List<Json> courses,
    CourseGroup selected,
  ) => [
    all,
    university,
    concursos,
    if (courses.any(other.includes) || selected == other) other,
  ];
}
