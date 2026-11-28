part of 'portal_login.dart';

class _SigaaAttendance {
  const _SigaaAttendance(this.absences, this.present, this.registered);

  final int? absences;
  final int? present;
  final int? registered;

  static _SigaaAttendance? read(Document document) {
    final text = _PortalReader._text(document.body?.text);
    if (!RegExp(
      r'Mapa\s+de\s+Frequ[êe]ncias',
      caseSensitive: false,
    ).hasMatch(text)) {
      return null;
    }

    if (RegExp(
      r'frequ[êe]ncia\s+ainda\s+n[ãa]o\s+foi\s+lan[çc]ada',
      caseSensitive: false,
    ).hasMatch(text)) {
      return const _SigaaAttendance(null, null, null);
    }

    int? total(String label) => int.tryParse(
      RegExp(
            '$label\\s*:\\s*(\\d+)',
            caseSensitive: false,
          ).firstMatch(text)?[1] ??
          '',
    );
    final present = total(r'Presen[cç]as\s+Registradas');
    final registered = total(
      r'N[úu]mero\s+de\s+Aulas\s+com\s+Registro\s+de\s+Frequ[êe]ncia',
    );
    if (present != null && registered != null) {
      if (registered == 0 || present > registered) return null;
      return _SigaaAttendance(registered - present, present, registered);
    }

    // Older maps can publish date rows without the totals. Empty or unknown
    // rows do not establish a zero-absence result.
    for (final table in document.querySelectorAll('table')) {
      final header = table
          .querySelectorAll('th')
          .map((cell) => _PortalReader._text(cell.text).toLowerCase())
          .toList();
      final dateColumn = header.indexOf('data');
      final statusColumn = header.indexWhere(
        (cell) => cell == 'situação' || cell == 'situacao',
      );
      if (dateColumn < 0 || statusColumn < 0) continue;
      var count = 0;
      var absent = 0;
      for (final row in table.querySelectorAll('tbody tr')) {
        final cells = row.children;
        if (cells.length <= dateColumn ||
            cells.length <= statusColumn ||
            _PortalReader._parseDate(cells[dateColumn].text) == null) {
          continue;
        }
        final status = _PortalReader._text(cells[statusColumn].text);
        final units = RegExp(
          r'^(\d+)\s+falta(?:\(s\)|s)?$',
          caseSensitive: false,
        ).firstMatch(status);
        if (units == null && status.toLowerCase() != 'presente') return null;
        absent += int.tryParse(units?[1] ?? '') ?? 0;
        count++;
      }
      if (count > 0) return _SigaaAttendance(absent, null, null);
    }
    return null;
  }
}
