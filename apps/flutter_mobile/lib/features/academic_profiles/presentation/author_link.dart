import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:go_router/go_router.dart';

/// Opens a member's public academic profile, as the web author popover does.
/// Nothing happens without an id (a deleted account).
void openAcademicProfile(BuildContext context, String userId) {
  if (userId.isEmpty) return;
  unawaited(context.push('/academics/${Uri.encodeComponent(userId)}'));
}

/// "Name · rest": the name opens the author's academic profile.
class AuthorLine extends StatelessWidget {
  const AuthorLine({
    required this.userId,
    required this.name,
    this.rest,
    this.style,
    super.key,
  });

  final String userId;
  final String name;
  final String? rest;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    return Wrap(
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        Semantics(
          button: userId.isNotEmpty,
          hint: userId.isEmpty ? null : context.t('Open academic profile'),
          child: InkWell(
            onTap: userId.isEmpty
                ? null
                : () => openAcademicProfile(context, userId),
            borderRadius: BorderRadius.circular(6),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text(
                name,
                style: style?.copyWith(
                  color: lumi.primary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
        ),
        if (rest != null && rest!.isNotEmpty)
          Text(
            ' · $rest',
            style: style,
          ), // i18n-ignore: separator before the date
      ],
    );
  }
}
