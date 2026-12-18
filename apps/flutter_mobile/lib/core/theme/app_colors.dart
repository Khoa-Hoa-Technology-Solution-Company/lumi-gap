import 'package:flutter/material.dart';

/// Raw palette, mirrors the web tokens (spec mobile-foundation §2.1).
/// Screens must not use these directly: read `Theme.of(context).colorScheme`
/// or `context.lumi` instead.
abstract final class LumiLight {
  // B+ (2026-12-01): a cooler page so white cards and glass read as layers.
  static const Color background = Color(0xFFF5F7FB);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color surfaceMuted = Color(0xFFF1F5F9);
  static const Color line = Color(0xFFE2E8F0);
  static const Color foreground = Color(0xFF0F172A);
  static const Color foregroundSecondary = Color(0xFF475569);
  // Slate-500 was 4.44:1 on the B+ page; one step darker passes 4.5:1 on
  // the page, white, primarySoft and surfaceMuted.
  static const Color muted = Color(0xFF5F6F85);
  static const Color primary = Color(0xFF2563EB);
  static const Color primaryPressed = Color(0xFF1D4ED8);
  static const Color onPrimary = Color(0xFFFFFFFF);
  static const Color primarySoft = Color(0xFFEFF4FF);
  static const Color error = Color(0xFFDC2626);
  static const Color onError = Color(0xFFFFFFFF);
  static const Color success = Color(0xFF15803D);
  static const Color warning = Color(0xFFB45309);
  static const Color focus = Color(0xFF2563EB);
  static const Color scrim = Color(0x660F172A);
}

abstract final class LumiDark {
  // One step lighter than the web's near-black (slate-950): on a phone the
  // pure-black page read as "too dark" (2026-11-23). Slate-900 page,
  // slate-800 cards, slate-700 lines.
  static const Color background = Color(0xFF0F172A);
  static const Color surface = Color(0xFF1E293B);
  static const Color surfaceMuted = Color(0xFF334155);
  static const Color line = Color(0xFF334155);
  static const Color foreground = Color(0xFFF1F5F9);
  static const Color foregroundSecondary = Color(0xFFCBD5E1);
  static const Color muted = Color(0xFF94A3B8);
  static const Color primary = Color(0xFF60A5FA);
  static const Color primaryPressed = Color(0xFF93C5FD);
  static const Color onPrimary = Color(0xFF020817);
  static const Color primarySoft = Color(0xFF172554);
  static const Color error = Color(0xFFF87171);
  static const Color onError = Color(0xFF020817);
  static const Color success = Color(0xFF4ADE80);
  static const Color warning = Color(0xFFFBBF24);
  static const Color focus = Color(0xFF60A5FA);
  static const Color scrim = Color(0x99000000);
}

/// B+ decoration: the production web's ambient glows and the glass edge.
/// Used only by `lumi_bplus.dart`; never under text.
abstract final class LumiGlow {
  static const Color blue = Color(0xFF93C5FD);
  static const Color violet = Color(0xFFC4B5FD);
  static const Color mint = Color(0xFF99F6E4);
  static const Color glassEdge = Color(0xE6FFFFFF);
  static const Color shadow = Color(0xFF000000);
}
