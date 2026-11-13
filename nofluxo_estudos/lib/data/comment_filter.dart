import 'comment_filter.g.dart';

/// Pre-check of a comment before sending (plan 2026-10-18, section 3). The server
/// always decides; this twin of `backend/src/services/studies/comment-filter.ts`
/// only saves a round trip. Parity is proven by `comment_filter_vectors.g.json`.
/// Unicode normalization uses the generated tables (no package, decision D14);
/// outside the covered ranges the app may let through what the server refuses.
enum CommentVerdict { ok, terms, contact }

class CommentCheck {
  const CommentCheck(this.verdict, this.tokens);
  final CommentVerdict verdict;
  final List<String> tokens;
}

const _leet = <String, String>{
  '4': 'a',
  '@': 'a',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '0': 'o',
  '5': 's',
  '\$': 's',
  '7': 't',
};
const _maxPhrase = 4;

final _cf = RegExp(r'\p{Cf}', unicode: true);
final _mn = RegExp(r'\p{Mn}', unicode: true);
final _tokenRe = RegExp(r'[a-z0-9@!|$]+');
final _wordSplit = RegExp(r'[^a-z0-9]+');
final _hasLetter = RegExp(r'[a-z]');
final _repeat = RegExp(r'([a-z])\1+');
final _leadBang = RegExp(r'^[!|$]+');
final _trailBang = RegExp(r'[!|$]+$');
final _leadBangAt = RegExp(r'^[!|$@]+');
final _trailBangAt = RegExp(r'[!|$@]+$');
final _tldAlt = kLinkTlds.map(_escapeRe).join('|');
final _secondLevelBr = kLinkTlds.where(
  (t) => t.contains('.') && t.endsWith('.br'),
);
final _email = RegExp(
  r'(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:' +
      _tldAlt +
      r')(?![a-z0-9-])',
);
const _at = r'(?:\s+arroba\s+|\s*\(at\)\s*|\s*\[at\]\s*)';
const _dot = r'(?:\s+ponto\s+|\s+dot\s+|\s*\(dot\)\s*|\s*\[dot\]\s*)';
final _obfuscated = RegExp(
  r'(?<![a-z0-9_.-])[a-z0-9_.-]+' +
      _at +
      r'[a-z0-9_.-]+' +
      _dot +
      r'(?:com|br|net|org)(?![a-z0-9])',
);
final _handle = RegExp(r'(?<![a-z0-9._%+-])@[a-z0-9._]{3,30}');
final _digits = RegExp(
  r'(?<![\p{L}\p{N}])\+?\d(?:[\s.()-]{0,2}\d)*(?![\p{L}\p{N}])',
  unicode: true,
);
final _scheme = RegExp(
  r'''(?<![a-z0-9])https?://([^\s/?#<>"']*)''',
  caseSensitive: false,
);
final _www = RegExp(
  r'''(?<![a-z0-9@/.-])www\.([^\s/?#<>"']+)''',
  caseSensitive: false,
);
final _bare = RegExp(
  r'(?<![a-zA-Z0-9@/.-])((?:[a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+)(?![a-zA-Z0-9@-])',
);
final _currency = RegExp(
  r'(?:r\$|us\$|\u20AC|\u00A3)\s*$',
  caseSensitive: false,
);
final _thousands = RegExp(r'^\d{1,3}(\.\d{3})+(,\d+)?$');
final _ipv4 = RegExp(r'^\d{1,3}(\.\d{1,3}){3}$');
final _cpfShape = RegExp(r'^\d{3}\.\d{3}\.\d{3}-\d{2}$');
final _elevenDigits = RegExp(r'^\d{11}$');
final _parenDdd = RegExp(r'^\+?\d{2}\)');
final _hyphenFour = RegExp(r'-\d{4}$');
final _allSeparated = RegExp(r'^\+?\d(?:[\s.()-]{1,2}\d)+$');
final _localShape = RegExp(r'^(?:\d{4,5}-\d{4}|\d+)$');
final _nonAscii = RegExp(r'[^\x00-\x7f]');
final _spaceLetter = RegExp(r'^[ \t]+\p{L}', unicode: true);
final _portSuffix = RegExp(r':\d*$');
final _trailPunct = RegExp(r'[.,;:!?)\]}]+$');
final _nonDigit = RegExp(r'\D');
final _whitespace = RegExp(r'\s');

String _escapeRe(String s) =>
    s.replaceAllMapped(RegExp(r'[.*+?^${}()|[\]\\]'), (m) => '\\${m[0]}');

String _asciiLower(String s) => String.fromCharCodes(
  s.codeUnits.map((u) => u >= 0x41 && u <= 0x5A ? u + 32 : u),
);

String _collapse(String s) => s.replaceAllMapped(_repeat, (m) => m[1]!);

String _leetOf(String s) {
  if (!_hasLetter.hasMatch(s)) return s;
  final b = StringBuffer();
  for (final ch in s.split('')) {
    b.write(_leet[ch] ?? ch);
  }
  return b.toString();
}

List<String> _words(String plain) =>
    plain.split(_wordSplit).where((w) => w.isNotEmpty).toList();

/// NFKC from the generated tables: compatibility map, then canonical composition.
String _nfkc(String text) {
  final out = <int>[];
  void add(int r) {
    if (out.isNotEmpty) {
      final composed = kCompose[(out.last << 21) | r];
      if (composed != null) {
        out[out.length - 1] = composed;
        return;
      }
    }
    out.add(r);
  }

  for (final r in text.runes) {
    final mapped = kNfkc[r];
    if (mapped == null) {
      add(r);
    } else {
      mapped.runes.forEach(add);
    }
  }
  return String.fromCharCodes(out);
}

/// Stage A: NFKC, then drop every Cf character and the invisible fillers.
String stageA(String text) {
  final s = _nfkc(text).replaceAll(_cf, '');
  return String.fromCharCodes(
    s.runes.where((r) => !kInvisibleFillers.contains(r)),
  );
}

/// Steps 2-4: confusables, NFKD without Mn, ASCII lowercase.
String plainText(String s1) {
  final b = StringBuffer();
  for (final r in s1.runes) {
    final conf = kConfusables[r];
    if (conf != null) {
      b.write(conf);
      continue;
    }
    final d = kNfkd[r];
    if (d != null) {
      b.write(d);
    } else {
      b.writeCharCode(r);
    }
  }
  return _asciiLower(b.toString().replaceAll(_mn, ''));
}

/// Steps 5-6: explicit-class tokenization and single-letter joining.
List<String> tokenize(String plain) {
  final tokens = <String>[];
  final seps = <String>[];
  var last = -1;
  for (final m in _tokenRe.allMatches(plain)) {
    if (last >= 0) seps.add(plain.substring(last, m.start));
    tokens.add(m[0]!);
    last = m.end;
  }
  final out = <String>[];
  var i = 0;
  while (i < tokens.length) {
    var j = i;
    while (j + 1 < tokens.length &&
        tokens[j].length == 1 &&
        tokens[j + 1].length == 1 &&
        seps[j].length == 1 &&
        ' .-*_'.contains(seps[j])) {
      j++;
    }
    if (j - i + 1 >= 3) {
      out.add(tokens.sublist(i, j + 1).join());
      i = j + 1;
    } else {
      out.add(tokens[i]);
      i++;
    }
  }
  return out;
}

/// Steps 7-8: whole token, border-stripped [!|$], border-stripped [!|$@].
List<String> tokenForms(String token) => [
  _collapse(_leetOf(token)),
  _collapse(
    _leetOf(token.replaceFirst(_leadBang, '').replaceFirst(_trailBang, '')),
  ),
  _collapse(
    _leetOf(token.replaceFirst(_leadBangAt, '').replaceFirst(_trailBangAt, '')),
  ),
];

bool _cpfValid(String digits) {
  if (!_elevenDigits.hasMatch(digits) ||
      RegExp(r'^(\d)\1{10}$').hasMatch(digits)) {
    return false;
  }
  for (final len in [9, 10]) {
    var sum = 0;
    for (var k = 0; k < len; k++) {
      sum += int.parse(digits[k]) * (len + 1 - k);
    }
    if (((sum * 10) % 11) % 10 != int.parse(digits[len])) return false;
  }
  return true;
}

bool _contextNear(String s, int start, int end, Set<String> ctx) {
  final before = _words(plainText(s.substring(0, start)));
  final after = _words(plainText(s.substring(end)));
  return before
          .sublist(before.length > 3 ? before.length - 3 : 0)
          .any(ctx.contains) ||
      after.take(3).any(ctx.contains);
}

bool _allowedHost(String host) =>
    kAllowedLinkDomains.any((d) => host == d || host.endsWith('.$d'));

bool _phoneOrCpf(String s1, int start, String raw) {
  final from = start - 8 < 0 ? 0 : start - 8;
  if (_currency.hasMatch(s1.substring(from, start))) return false;
  if (_thousands.hasMatch(raw) || _ipv4.hasMatch(raw)) return false;
  final digits = raw.replaceAll(_nonDigit, '');
  final n = digits.length;
  if (n > 13) return false;
  if ((_cpfShape.hasMatch(raw) || _elevenDigits.hasMatch(raw)) &&
      _cpfValid(digits)) {
    return true;
  }
  final plus = raw.startsWith('+');
  var nat = digits;
  if (plus) {
    if (!nat.startsWith('55')) return false;
    nat = nat.substring(2);
  } else if (nat.startsWith('0') && (n - 3 == 10 || n - 3 == 11)) {
    nat = nat.substring(3);
  } else if (nat.startsWith('55') && (n == 12 || n == 13)) {
    nat = nat.substring(2);
  }
  final end = start + raw.length;
  final len = nat.length;
  if (len == 10 || len == 11) {
    if (!kDdd.contains(nat.substring(0, 2))) return false;
    final third = nat[2];
    if (len == 11 ? third != '9' : !'2345'.contains(third)) return false;
    final lead = start > 0 && s1[start - 1] == '(' && _parenDdd.hasMatch(raw);
    if (plus ||
        lead ||
        _hyphenFour.hasMatch(raw) ||
        _allSeparated.hasMatch(raw)) {
      return true;
    }
    return _contextNear(s1, start, end, kPhoneContext);
  }
  if ((len == 9 && nat[0] == '9') || (len == 8 && '2345'.contains(nat[0]))) {
    return _localShape.hasMatch(raw) &&
        _contextNear(s1, start, end, kPhoneContext);
  }
  return false;
}

bool _badAuthority(String authority, bool requireTld) {
  if (authority.contains('@')) return true;
  final host = _asciiLower(
    authority.replaceFirst(_portSuffix, '').replaceFirst(_trailPunct, ''),
  );
  if (_nonAscii.hasMatch(host) ||
      host.split('.').any((l) => l.startsWith('xn--'))) {
    return true;
  }
  if (requireTld && !kLinkTlds.any((t) => host.endsWith('.$t'))) return false;
  return !_allowedHost(host);
}

bool _badBare(String s1, RegExpMatch m) {
  final raw = m[1]!;
  final host = _asciiLower(raw);
  if (_allowedHost(host)) return false;
  if (kBareHosts.contains(host)) return true;
  if (_secondLevelBr.any((t) => host.endsWith('.$t'))) return true;
  return (raw.endsWith('.com') || raw.endsWith('.br')) &&
      !_spaceLetter.hasMatch(s1.substring(m.end));
}

bool _pii(String s1) {
  final low = _asciiLower(s1);
  for (final m in _email.allMatches(low)) {
    final e = m.end;
    if (m.start > 0 &&
        low[m.start - 1] == '<' &&
        e < low.length &&
        low[e] == '>') {
      continue;
    }
    if (e < low.length &&
        low[e] == ':' &&
        e + 1 < low.length &&
        !_whitespace.hasMatch(low[e + 1])) {
      continue;
    }
    return true;
  }
  final plain = plainText(s1);
  if (_obfuscated.hasMatch(plain)) return true;
  for (final m in _handle.allMatches(plain)) {
    if (_contextNear(plain, m.start, m.end, kSocialContext)) return true;
  }
  for (final m in _digits.allMatches(s1)) {
    if (_phoneOrCpf(s1, m.start, m[0]!)) return true;
  }
  for (final m in _scheme.allMatches(s1)) {
    if (_badAuthority(m[1]!, true)) return true;
  }
  for (final m in _www.allMatches(s1)) {
    if (_badAuthority(m[1]!, true)) return true;
  }
  for (final m in _bare.allMatches(s1)) {
    if (_badBare(s1, m)) return true;
  }
  return false;
}

bool _termsHit(List<List<String>> forms) {
  final n = forms.length;
  final hits = <List<int>>[];
  final allowed = <List<int>>[];
  List<String> seqs(int i, int len) {
    var acc = <String>[''];
    for (var k = i; k < i + len; k++) {
      acc = [
        for (final p in acc)
          for (final f in forms[k].toSet()) p.isEmpty ? f : '$p $f',
      ];
    }
    return acc;
  }

  for (var i = 0; i < n; i++) {
    if (forms[i].any(kBlock.contains)) hits.add([i, i]);
    if (forms[i].any(kAllow.contains)) allowed.add([i, i]);
    for (var len = 2; len <= _maxPhrase && i + len <= n; len++) {
      final cand = seqs(i, len);
      if (cand.any(kBlockPhrases.contains)) hits.add([i, i + len - 1]);
      if (cand.any(kAllow.contains)) allowed.add([i, i + len - 1]);
    }
  }
  for (var form = 0; form < 3; form++) {
    final starts = <int>[];
    final concat = StringBuffer();
    var length = 0;
    for (final f in forms) {
      starts.add(length);
      concat.write(f[form]);
      length += f[form].length;
    }
    final text = concat.toString();
    for (final term in kBlockSubstring) {
      for (
        var at = text.indexOf(term);
        at >= 0;
        at = text.indexOf(term, at + 1)
      ) {
        final stop = at + term.length - 1;
        var a = 0;
        var z = 0;
        for (var k = 0; k < n; k++) {
          if (starts[k] <= at) a = k;
          if (starts[k] <= stop) z = k;
        }
        hits.add([a, z]);
      }
    }
  }
  return hits.any((h) => !allowed.any((w) => w[0] <= h[0] && h[1] <= w[1]));
}

/// Same verdict and tokens as the server for the same text.
CommentCheck checkComment(String text) {
  final s1 = stageA(text);
  if (_pii(s1)) return const CommentCheck(CommentVerdict.contact, []);
  final forms = tokenize(plainText(s1)).map(tokenForms).toList();
  return CommentCheck(
    _termsHit(forms) ? CommentVerdict.terms : CommentVerdict.ok,
    [for (final f in forms) f.toSet().join('/')],
  );
}
