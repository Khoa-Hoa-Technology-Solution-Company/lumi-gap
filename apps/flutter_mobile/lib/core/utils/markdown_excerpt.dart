/// The plain text of a Markdown document, on one line, for a short preview
/// (a report's first lines, a list row). Keeps the words of headings,
/// links, emphasis, list items and table cells; drops the syntax, code
/// blocks, table rules and images' addresses. Only the first [sourceLimit]
/// characters are read: a preview shows a few lines of a long report.
String markdownExcerpt(String markdown, {int sourceLimit = 4000}) {
  if (markdown.trim().isEmpty) return '';
  var text = markdown.length > sourceLimit
      ? markdown.substring(0, sourceLimit)
      : markdown;
  text = text.replaceAll('\r\n', '\n');
  text = text
      // Fenced code blocks.
      .replaceAll(RegExp(r'^\s*(```|~~~)[^\n]*\n[\s\S]*?^\s*\1[^\n]*$', multiLine: true), ' ')
      // Table rules: | --- | :---: |
      .replaceAll(RegExp(r'^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$', multiLine: true), ' ')
      // Thematic breaks.
      .replaceAll(RegExp(r'^\s*([-*_])(\s*\1){2,}\s*$', multiLine: true), ' ')
      // Images keep their description, links their text.
      .replaceAllMapped(RegExp(r'!\[([^\]]*)\]\([^)]*\)'), (m) => m[1]!)
      .replaceAllMapped(RegExp(r'\[([^\]]+)\]\([^)]*\)'), (m) => m[1]!)
      // Line starts: headings, quotes, list markers.
      .replaceAll(RegExp(r'^\s{0,3}#{1,6}\s+', multiLine: true), '')
      .replaceAll(RegExp(r'^\s*>\s?', multiLine: true), '')
      .replaceAll(RegExp(r'^\s*([-*+]|\d+[.)])\s+', multiLine: true), '')
      // Emphasis and inline code; an underscore inside a word stays.
      .replaceAllMapped(RegExp(r'(\*\*|__)(.+?)\1'), (m) => m[2]!)
      .replaceAllMapped(RegExp(r'\*([^*\n]+)\*'), (m) => m[1]!)
      .replaceAllMapped(RegExp(r'(?<![\w\\])_([^_\n]+)_(?!\w)'), (m) => m[1]!)
      .replaceAllMapped(RegExp('~~(.+?)~~'), (m) => m[1]!)
      .replaceAllMapped(RegExp(r'`([^`\n]+)`'), (m) => m[1]!)
      // Table cell borders.
      .replaceAll(RegExp(r'\s*\|\s*'), ' ')
      // Escapes such as \[ or \*.
      .replaceAllMapped(RegExp(r'\\([\\`*_{}\[\]()#+\-.!|>~])'), (m) => m[1]!);
  return text.replaceAll(RegExp(r'\s+'), ' ').trim();
}
