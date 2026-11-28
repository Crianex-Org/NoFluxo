import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:html/parser.dart' as html;
import 'package:syncfusion_flutter_pdf/pdf.dart';

import '../../../core/services/periodo_letivo.dart';
import '../../../core/services/supabase_service.dart';
import 'academic_record.dart';

class UnbCalendar {
  const UnbCalendar();

  static final page = Uri.https(
    'saa.unb.br',
    '/calendario-academico-graduacao/',
  );

  Future<List<AcademicRecord>> read() async {
    final period = await PeriodoLetivo.atual();
    final catalog = await _catalog(period);
    try {
      final client = HttpClient()
        ..connectionTimeout = const Duration(seconds: 6);
      try {
        final bytes = await _fetch(client, page, 1 * 1024 * 1024);
        final doc = html.parse(utf8.decode(bytes, allowMalformed: true));
        final link = doc
            .querySelectorAll('main a, article a, a')
            .firstWhere(
              (a) => a.text
                  .replaceAll(RegExp(r'\s+'), ' ')
                  .trim()
                  .startsWith('Calendário por Atividades $period'),
            );
        final pdf = page.resolve(link.attributes['href'] ?? '');
        if (pdf.origin != page.origin ||
            !pdf.path.endsWith('.pdf') ||
            !pdf.path.startsWith('/wp-content/uploads/')) {
          return catalog;
        }
        final result = await compute(
          _extractCalendar,
          await _fetch(client, pdf, 4 * 1024 * 1024),
        );
        return [...catalog, ...parseUnbCalendar(result, period, pdf)];
      } finally {
        client.close(force: true);
      }
    } on Exception {
      if (catalog.isEmpty) rethrow;
      return catalog;
    }
  }

  Future<List<AcademicRecord>> _catalog(String period) async {
    try {
      final rows = await SupabaseService.client
          .from('calendario_academico')
          .select('periodo,data_inicio,data_fim')
          .eq('periodo', period)
          .timeout(const Duration(seconds: 6));
      return [
        for (final row in rows)
          for (final event in const [
            ('data_inicio', 'Início das aulas'),
            ('data_fim', 'Término das aulas'),
          ])
            if (DateTime.tryParse(row[event.$1] as String? ?? '')
                case final date?)
              AcademicRecord(
                id: '$period:${event.$1}',
                kind: AcademicKind.calendar,
                source: 'SAA UnB',
                title: event.$2,
                term: period,
                date: date,
                url: page,
              ),
      ];
    } on Exception {
      return [];
    }
  }

  Future<List<int>> _fetch(HttpClient client, Uri uri, int maxBytes) async {
    final request = await client.getUrl(uri);
    request.followRedirects = false;
    final response = await request.close().timeout(const Duration(seconds: 8));
    if (response.statusCode != 200) {
      throw const HttpException('Calendário indisponível');
    }
    final parts = <int>[];
    await for (final chunk in response.timeout(const Duration(seconds: 8))) {
      if (parts.length + chunk.length > maxBytes) {
        throw const HttpException('Calendário acima do limite');
      }
      parts.addAll(chunk);
    }
    return parts;
  }
}

String _extractCalendar(List<int> bytes) {
  final doc = PdfDocument(inputBytes: bytes);
  try {
    return PdfTextExtractor(doc).extractText(layoutText: true);
  } finally {
    doc.dispose();
  }
}

List<AcademicRecord> parseUnbCalendar(String text, String term, Uri url) {
  final records = <AcademicRecord>[];
  final flattened = text.replaceAll(RegExp(r'\s+'), ' ');
  final year = term.split('.').first;
  const events = [
    (
      'matricula',
      'Solicitação de matrícula',
      r'Solicita[cç][aã]o de Matr[ií]cula de \d+h',
    ),
    (
      'rematricula',
      'Solicitação de rematrícula',
      r'Solicita[cç][aã]o de Rematr[ií]cula de \d+h',
    ),
    (
      'extraordinaria',
      'Matrícula extraordinária',
      r'Solicita[cç][aã]o de Matr[ií]cula Extraordin[aá]ria de \d+h',
    ),
    ('parcial', 'Trancamento parcial', r'TRANCAMENTO PARCIAL DE'),
    ('geral', 'Trancamento geral', r'TRANCAMENTO GERAL DE'),
  ];
  for (final event in events) {
    final match = RegExp(event.$3, caseSensitive: false).firstMatch(flattened);
    if (match == null) continue;
    // The student-facing rows put the deadline next to the action text.
    final snippet = flattened.substring(
      match.start,
      (match.end + 235).clamp(match.end, flattened.length),
    );
    final dates = RegExp(
      r'(?:at[ée](?:\s+[àa]s)?[^\d]{0,10}(?:\d+h\d{0,2}\s+do dia\s+)?)([0-3]\d)/([01]\d)/(20\d{2})',
      caseSensitive: false,
    );
    final date = dates.allMatches(snippet).firstOrNull;
    if (date == null || date[3] != year) continue;
    final day = int.parse(date[1]!);
    final month = int.parse(date[2]!);
    final due = DateTime(int.parse(year), month, day);
    if (due.month != month || due.day != day) continue;
    records.add(
      AcademicRecord(
        id: '$term:${event.$1}',
        kind: AcademicKind.calendar,
        source: 'SAA UnB',
        title: event.$2,
        term: term,
        date: due,
        url: url,
      ),
    );
  }
  return records;
}
