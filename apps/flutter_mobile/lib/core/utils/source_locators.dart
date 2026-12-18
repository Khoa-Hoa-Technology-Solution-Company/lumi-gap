const _uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

final _chunkIds = RegExp(
  r'(?:[,;:]\s*)?(?:(?:\bsource\s+)?\bchunks?|đoạn(?:\s+nguồn)?)(?:\s+ids?)?[\s:`#]*'
  '$_uuid`?'
  r'(?:\s*(?:,|;|&|\band\b|\bvà(?=\s))\s*(?:(?:chunks?|đoạn(?:\s+nguồn)?)\s+)?`?'
  '$_uuid`?)*',
  caseSensitive: false,
);
final _unknownPage = RegExp(
  r'(?:[,;]\s*)?\b(?:PDF page (?:unavailable|not available|unknown|n/a)'
  r'|trang PDF (?:không có|không khả dụng|không xác định))(?![\p{L}\p{N}])',
  caseSensitive: false,
  unicode: true,
);

/// AI reports and gaps cite the passage they rest on by its database id:
/// "(abstract, PDF page unavailable, chunk 3f2a…)". The server checks those
/// ids; a reader cannot use them. Keeps what means something ("abstract",
/// "PDF page 5"). Same rule as the web `withoutSourceLocators`.
String withoutSourceLocators(String text) {
  if (!text.contains(_chunkIds) && !text.contains(_unknownPage)) return text;
  return text
      .replaceAll(_chunkIds, '')
      .replaceAll(_unknownPage, '')
      .replaceAll(RegExp(r'\([ \t]*[,;][ \t]*'), '(')
      .replaceAll(RegExp(r'[ \t]*[,;]?[ \t]*\)'), ')')
      .replaceAll(RegExp(r'[ \t]*\([ \t]*\)'), '');
}
