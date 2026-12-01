import 'package:flutter/material.dart';
import 'package:flutter_mobile/app.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  // Only the Lucide weight the app draws is bundled (package README).
  LucideIcons.forceCompileTimeTreeShaking();
  runApp(
    const ProviderScope(
      child: App(),
    ),
  );
}
