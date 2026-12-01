import 'package:flutter/material.dart';

/// The few glyphs Lucide (the app's icon set, as on the web) has no form for.
/// Every other icon is `LucideIcons.*`; the design guard keeps it that way.
abstract final class LumiIcons {
  /// A rating's filled star: Lucide stars are outlines only, and a rating
  /// must tell filled from empty at a glance. The empty star is
  /// `LucideIcons.star`.
  static const IconData starFilled = Icons.star_rounded;
}
