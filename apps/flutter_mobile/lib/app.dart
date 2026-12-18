import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/i18n/locale_provider.dart';
import 'package:flutter_mobile/core/router/app_router.dart';
import 'package:flutter_mobile/core/theme/app_theme.dart';
import 'package:flutter_mobile/core/theme/theme_provider.dart';
import 'package:flutter_mobile/features/notifications/providers/live_notifications.dart';
import 'package:flutter_mobile/features/notifications/providers/push_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class App extends ConsumerWidget {
  const App({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    final themeMode = ref.watch(themeModeProvider);
    final locale = ref.watch(appLocaleProvider);
    // Registers this device for push while signed in; opens tapped pushes.
    ref
      ..watch(pushControllerProvider)
      // Live connection while signed in and in front: new notifications at once.
      ..watch(liveNotificationsProvider);
    // For the few strings made outside the widget tree (see `trNow`).
    currentAppLocale = locale;

    return MaterialApp.router(
      title: 'LumiGap', // i18n-ignore: product name
      // No "DEBUG" ribbon in debug builds: it covers the corner in demo
      // screenshots. Release builds never show it.
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: themeMode,
      // Always explicit, so `context.t` and providers agree on the language.
      locale: locale.locale,
      supportedLocales: AppLocale.supportedLocales,
      localizationsDelegates: appLocalizationsDelegates,
      routerConfig: router,
      scaffoldMessengerKey: appScaffoldMessengerKey,
    );
  }
}
