import 'package:flutter_mobile/core/i18n/i18n.dart';

/// Label keys of the paper kinds a member can choose when submitting.
final Map<String, String> _paperKindLabels = {
  'article': tk('Article'),
  'proceedings': tk('Proceedings'),
  'preprint': tk('Preprint'),
  'review': tk('Review paper'),
  'book-chapter': tk('Book chapter'),
  'other': tk('Other'),
};

/// How a paper's kind reads, for a code as stored ("book-chapter"). A kind
/// this app names gets its label key, to translate; any other code from the
/// catalogue ("peer-review", "dissertation") is put in words, untranslated.
/// Blank gives ''.
String paperKindText(String code) {
  final c = code.trim().toLowerCase();
  if (c.isEmpty) return '';
  final known = _paperKindLabels[c];
  if (known != null) return known;
  final words = c.replaceAll(RegExp(r'[-_\s]+'), ' ').trim();
  return '${words[0].toUpperCase()}${words.substring(1)}';
}
