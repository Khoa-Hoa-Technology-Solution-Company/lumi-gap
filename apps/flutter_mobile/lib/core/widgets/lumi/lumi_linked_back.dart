import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

/// `AppBar.leading` for a page a web link or an email can open: with nothing
/// under it there is no back arrow, so this one goes to Home. Null (the
/// normal arrow, or none on a root tab) everywhere else.
Widget? linkedPageBack(BuildContext context) {
  if (ModalRoute.of(context)?.canPop ?? true) return null;
  final router = GoRouter.maybeOf(context);
  if (router == null || StatefulNavigationShell.maybeOf(context) != null) {
    return null;
  }
  return BackButton(onPressed: () => router.go('/'));
}
