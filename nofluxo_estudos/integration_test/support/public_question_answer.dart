/// Choose an arbitrary public answer for a transport/persistence fixture.
/// The input is the public question itself: practice callers unwrap `question`,
/// while exam slots already flatten these public fields. No grading key is used.
Object firstPublicAnswer(Map<String, dynamic> question) {
  const privateFields = {
    'correct',
    'correct_answer',
    'correct_option_id',
    'correct_boolean',
    'explanation',
    'distractor_explanations',
    'solution',
  };
  const invalid = FormatException('INVALID_PUBLIC_QUESTION');
  if (question.keys.any(privateFields.contains) ||
      question['stem'] is! String ||
      (question['stem'] as String).trim().isEmpty) {
    throw invalid;
  }
  final format = question['format'];
  if (format == 'CE') return true;
  if (format != 'ABCD' && format != 'ABCDE') throw invalid;
  final options = question['options'];
  if (options is! List || options.length != (format as String).length) {
    throw invalid;
  }
  final ids = <String>{};
  for (final option in options) {
    if (option is! Map<String, dynamic> ||
        option['id'] is! String ||
        (option['id'] as String).length != 1 ||
        !format.contains(option['id'] as String) ||
        !ids.add(option['id'] as String) ||
        option['text'] is! String ||
        (option['text'] as String).trim().isEmpty) {
      throw invalid;
    }
  }
  return (options.first as Map<String, dynamic>)['id'] as String;
}
