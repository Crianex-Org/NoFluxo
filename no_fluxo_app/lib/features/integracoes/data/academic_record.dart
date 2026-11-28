enum AcademicKind {
  course,
  activity,
  enrolledClass,
  deadline,
  grade,
  attendance,
  announcement,
  calendar,
}

class AcademicRecord {
  const AcademicRecord({
    required this.id,
    required this.kind,
    required this.source,
    required this.title,
    this.course,
    this.code,
    this.term,
    this.section,
    this.schedule,
    this.room,
    this.date,
    this.detail,
    this.grade,
    this.absences,
    this.presentClasses,
    this.registeredClasses,
    this.complete,
    this.url,
  });

  final String id;
  final AcademicKind kind;
  final String source;
  final String title;
  final String? course;
  final String? code;
  final String? term;
  final String? section;
  final String? schedule;
  final String? room;
  final DateTime? date;
  final String? detail;
  final String? grade;
  final int? absences;
  final int? presentClasses;
  final int? registeredClasses;
  final bool? complete;
  final Uri? url;

  static const attendancePending = 'Frequência ainda não lançada';

  String get key => '$source:${kind.name}:$id';

  AcademicRecord withClassAttendance(
    AcademicRecord attendance,
  ) => AcademicRecord(
    id: id,
    kind: kind,
    source: source,
    title: title,
    course: course,
    code: code,
    term: term,
    section: section == null || section!.isEmpty ? attendance.section : section,
    schedule: schedule,
    room: room,
    date: date,
    detail: attendance.detail == attendancePending ? attendancePending : detail,
    grade: grade,
    absences: attendance.absences,
    presentClasses: attendance.presentClasses,
    registeredClasses: attendance.registeredClasses,
    complete: complete,
    url: url,
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'kind': kind.name,
    'source': source,
    'title': title,
    'course': ?course,
    'code': ?code,
    'term': ?term,
    'section': ?section,
    'schedule': ?schedule,
    'room': ?room,
    'date': ?date?.toIso8601String(),
    'detail': ?detail,
    'grade': ?grade,
    'absences': ?absences,
    'presentClasses': ?presentClasses,
    'registeredClasses': ?registeredClasses,
    'complete': ?complete,
    'url': ?url?.toString(),
  };

  factory AcademicRecord.fromJson(Map<String, dynamic> json) => AcademicRecord(
    id: json['id'] as String,
    kind: AcademicKind.values.byName(json['kind'] as String),
    source: json['source'] as String,
    title: json['title'] as String,
    course: json['course'] as String?,
    code: json['code'] as String?,
    term: json['term'] as String?,
    section: json['section'] as String?,
    schedule: json['schedule'] as String?,
    room: json['room'] as String?,
    date: DateTime.tryParse(json['date'] as String? ?? ''),
    detail: json['detail'] as String?,
    grade: json['grade'] as String?,
    absences: json['absences'] as int?,
    presentClasses: json['presentClasses'] as int?,
    registeredClasses: json['registeredClasses'] as int?,
    complete: json['complete'] as bool?,
    url: Uri.tryParse(json['url'] as String? ?? '')?.hasAuthority == true
        ? Uri.parse(json['url'] as String)
        : null,
  );
}
