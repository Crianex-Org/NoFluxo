import 'package:nofluxo_estudos/data/api.dart';

final statisticsFixture = <String, dynamic>{
  'subject': {
    'id': 'perito',
    'title': 'Perito Criminal · Física e Química',
    'kind': 'concurso',
  },
  'release_id': 'release',
  'selection_node_id': 'selection',
  'topics': [
    {
      'id': 'ta',
      'title': 'Grandezas, medidas e propagação de incertezas',
      'node_id': 'a',
    },
    {'id': 'tb', 'title': 'Equilíbrio químico e soluções', 'node_id': 'b'},
  ],
  'app_usage': {
    'overall': {'status': 'available', 'answers': 50, 'correct_percent': 76.0},
    'topics': [
      {
        'topic': 'ta',
        'status': 'available',
        'answers': 30,
        'correct_percent': 80.0,
      },
      {
        'topic': 'tb',
        'status': 'insufficient_sample',
        'answers': null,
        'correct_percent': null,
      },
    ],
  },
  'past_exams': {
    'default_relation': 'related_concurso',
    'groups': {
      'same_concurso': {'status': 'no_data', 'papers': [], 'nodes': {}},
      'related_concurso': {
        'status': 'available',
        'mapped_question_count': 20,
        'total_exam_count': 2,
        'partial': true,
        'papers': [
          {
            'id': 'p1',
            'title': 'PCPE 2016 · Física',
            'board': 'Cebraspe',
            'mapped_questions': 12,
            'coverage_note': 'Amostra parcial de questões específicas.',
          },
          {
            'id': 'p2',
            'title': 'PF 2025 · Física Forense',
            'board': 'Cebraspe',
            'mapped_questions': 8,
            'coverage_note': 'Amostra parcial de questões específicas.',
          },
        ],
        'nodes': {
          for (final entry in {
            'root': 14,
            'selection': 14,
            'physics': 4,
            'a': 4,
            'chemistry': 10,
            'b': 10,
          }.entries)
            entry.key: {
              'question_count': entry.value,
              'mapped_question_count': 20,
              'percent': entry.value * 5,
              'by_exam': [
                {
                  'paper_id': 'p1',
                  'question_count': entry.value == 14
                      ? 6
                      : entry.value == 10
                      ? 4
                      : 2,
                },
                {
                  'paper_id': 'p2',
                  'question_count': entry.value == 14
                      ? 8
                      : entry.value == 10
                      ? 6
                      : 2,
                },
              ],
            },
        },
      },
    },
  },
};

final Json statisticsTree = {
  'subject': statisticsFixture['subject'],
  'release_id': 'release',
  'past_exams': statisticsFixture['past_exams'],
  'prerequisites': <Json>[],
  'nodes': [
    {
      'id': 'root',
      'title': 'Perito Criminal · Física e Química',
      'parent_id': null,
      'position': 0,
      'topic_revision_id': null,
    },
    {
      'id': 'physics',
      'title': 'Física',
      'parent_id': 'root',
      'position': 0,
      'topic_revision_id': null,
    },
    {
      'id': 'a',
      'title': 'Grandezas e medidas',
      'parent_id': 'physics',
      'position': 0,
      'topic_revision_id': 'ta',
      'questions': 20,
      'theories': 1,
    },
    {
      'id': 'chemistry',
      'title': 'Química',
      'parent_id': 'root',
      'position': 1,
      'topic_revision_id': null,
    },
    {
      'id': 'b',
      'title': 'Equilíbrio químico e soluções',
      'parent_id': 'chemistry',
      'position': 0,
      'topic_revision_id': 'tb',
      'questions': 20,
      'theories': 1,
    },
  ],
};
