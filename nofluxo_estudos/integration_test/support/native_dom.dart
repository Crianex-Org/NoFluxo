import 'dart:convert';

/// WebKit can return JavaScript integers as a double; Android may return int.
/// Reject malformed counts rather than converting unexpected values to zero.
int nativeDomCount(Object? value) {
  final number = value is num
      ? value
      : value is String
      ? num.tryParse(value)
      : null;
  if (number == null ||
      !number.isFinite ||
      number < 0 ||
      number != number.truncateToDouble()) {
    throw const FormatException('NATIVE_DOM_COUNT_INVALID');
  }
  return number.toInt();
}

/// Android may JSON-quote a JavaScript JSON string one extra time.
Map<String, dynamic> nativeDomObject(Object? value) {
  Object? decoded = value;
  for (var level = 0; level < 2 && decoded is String; level++) {
    if (decoded.length > 50000) throw const FormatException('NATIVE_DOM_JSON_INVALID');
    decoded = jsonDecode(decoded);
  }
  if (decoded is! Map || decoded.keys.any((key) => key is! String)) {
    throw const FormatException('NATIVE_DOM_JSON_INVALID');
  }
  return decoded.cast<String, dynamic>();
}
