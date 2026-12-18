import 'package:flutter_mobile/features/community/data/forum_api.dart';
import 'package:markdown/markdown.dart' as md;

/// Reads the inline citation the web editor writes,
/// `:cite[]{paperId="<id>"}` (shared-types forum-citations.ts). It is part of
/// the Markdown parser, so code and escaped text are left as they are.
///
/// Papers are numbered in the order they are first cited. `[n]` is a link
/// when the paper is one of the post's sources, otherwise plain text (the
/// source is no longer available), as on the web.
class ForumCitationSyntax extends md.InlineSyntax {
  ForumCitationSyntax([List<ForumReference> references = const []])
    : _available = {
        for (final r in references)
          if (r.paperId != null) r.paperId!.toLowerCase(),
      },
      super(r'(?<!:):cite(?:\[[^\]\n]*\])?\{([^}\n]*)\}', startCharacter: 0x3A);

  static final RegExp _paperId = RegExp(
    r'''(?:^|\s)paperId\s*=\s*["']?([^"'\s}]+)''',
    caseSensitive: false,
  );

  final Set<String> _available;

  /// Number of each cited paper, by lower-case id.
  final Map<String, int> numbers = {};

  @override
  bool onMatch(md.InlineParser parser, Match match) {
    final id = _paperId.firstMatch(match[1]!)?[1]?.toLowerCase() ?? '';
    final label = md.Text('[${numbers.putIfAbsent(id, () => numbers.length + 1)}]');
    parser.addNode(
      _available.contains(id)
          ? (md.Element('a', [label])
              ..attributes['href'] = '/papers/${Uri.encodeComponent(id)}')
          : label,
    );
    return true;
  }
}

/// The sources to list under a body, each with its number. When the body
/// cites papers inline, those sources only, with the numbers shown in the
/// text; otherwise every attached source in its own order.
List<(int, ForumReference)> numberedReferences(
  String content,
  List<ForumReference> references,
) {
  if (references.isEmpty) return const [];
  final syntax = ForumCitationSyntax();
  if (content.contains(':cite')) {
    md.Document(
      inlineSyntaxes: [syntax],
      extensionSet: md.ExtensionSet.gitHubFlavored,
      encodeHtml: false,
    ).parse(content);
  }
  if (syntax.numbers.isEmpty) {
    return [for (final (i, r) in references.indexed) (i + 1, r)];
  }
  return [
    for (final MapEntry(key: id, value: number) in syntax.numbers.entries)
      for (final r in references.where((r) => r.paperId?.toLowerCase() == id).take(1))
        (number, r),
  ];
}
