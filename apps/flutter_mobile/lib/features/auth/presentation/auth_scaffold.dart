import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/app_alert.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_brand_logo.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/features/auth/data/auth_failure.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// Layout shared by the sign-in and register screens, the same order as the
/// web pages: logo, heading, one card with the form, a link to the other
/// screen. Centred when it fits, scrollable when it does not (small phone,
/// large text, keyboard open).
class AuthScaffold extends StatelessWidget {
  const AuthScaffold({
    required this.title,
    required this.form,
    required this.footer,
    this.alternative,
    super.key,
  });

  final String title;
  final Widget form;
  final Widget footer;

  /// Another way in, shown above the form card (Google sign-in), as on the web.
  final Widget? alternative;

  static const double _verticalPadding = 24;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return LumiPageScaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => SingleChildScrollView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: _verticalPadding,
            ),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                minHeight: math.max(
                  0,
                  constraints.maxHeight - _verticalPadding * 2,
                ),
              ),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const LumiBrandLogo(),
                      const SizedBox(height: 24),
                      Semantics(
                        header: true,
                        child: Text(
                          title,
                          style: theme.textTheme.headlineSmall,
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: 24),
                      if (alternative != null) ...[
                        alternative!,
                        const SizedBox(height: 16),
                      ],
                      LumiCard(child: form),
                      const SizedBox(height: 16),
                      footer,
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Don't have an account? Create account": a sentence and a 48dp link.
class AuthFooterLink extends StatelessWidget {
  const AuthFooterLink({
    required this.prompt,
    required this.actionLabel,
    required this.onPressed,
    super.key,
  });

  final String prompt;
  final String actionLabel;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        Text(
          prompt,
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            color: context.lumi.foregroundSecondary,
          ),
        ),
        TextButton(onPressed: onPressed, child: Text(actionLabel)),
      ],
    );
  }
}

/// Why the last attempt failed, inside the form card, with the one action
/// that helps (reset the password, go to sign in) when there is one.
class AuthFailureNotice extends StatelessWidget {
  const AuthFailureNotice({
    required this.failure,
    this.actionLabel,
    this.onAction,
    super.key,
  });

  final AuthFailure failure;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final isWarning =
        failure == AuthFailure.invalidCredentials ||
        failure == AuthFailure.rateLimited ||
        failure == AuthFailure.emailTaken;
    return AppAlert(
      tone: isWarning ? AppAlertTone.warning : AppAlertTone.error,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(context.t(failure.message)),
          if (actionLabel != null && onAction != null)
            TextButton(onPressed: onAction, child: Text(actionLabel!)),
        ],
      ),
    );
  }
}

/// Primary button of an auth form: its label, or a spinner and the "working"
/// label while the request is in flight (and then it cannot be pressed).
class AuthSubmitButton extends StatelessWidget {
  const AuthSubmitButton({
    required this.label,
    required this.busyLabel,
    required this.busy,
    required this.onPressed,
    super.key,
  });

  final String label;
  final String busyLabel;
  final bool busy;

  /// Null while another sign-in (Google) is running.
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      child: FilledButton(
        onPressed: busy ? null : onPressed,
        child: busy
            ? Row(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: context.lumi.foregroundSecondary,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Flexible(child: Text(busyLabel)),
                ],
              )
            : Text(label),
      ),
    );
  }
}

/// "Continue with Google" and the "Or continue with email" divider, as on the
/// web login/register pages. Outlined so the filled email button stays the
/// primary action of the card; the official multicolour Google mark.
class GoogleSignInSection extends StatelessWidget {
  const GoogleSignInSection({
    required this.busy,
    required this.onPressed,
    super.key,
  });

  /// The Google tab is open or its code is being exchanged.
  final bool busy;

  /// Null while another sign-in (email) is running.
  final VoidCallback? onPressed;

  static const String logoAsset = 'assets/branding/google-g.svg';

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    final theme = Theme.of(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          width: double.infinity,
          height: 48,
          child: OutlinedButton(
            onPressed: busy ? null : onPressed,
            style: OutlinedButton.styleFrom(
              backgroundColor: lumi.surface,
              foregroundColor: lumi.foreground,
              side: BorderSide(color: lumi.line),
              textStyle: theme.textTheme.labelLarge?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (busy)
                  SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: lumi.foregroundSecondary,
                    ),
                  )
                else
                  // Decorative: the label already says Google.
                  ExcludeSemantics(
                    child: SvgPicture.asset(logoAsset, width: 18, height: 18),
                  ),
                const SizedBox(width: 12),
                Flexible(
                  child: Text(
                    busy
                        ? context.t('Signing in with Google…')
                        : context.t('Continue with Google'),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        // Equal lines on both sides; on a narrow phone with large text the
        // label wraps (leaving at least 24dp of line each side) instead of
        // overflowing.
        LayoutBuilder(
          builder: (context, constraints) => Row(
            children: [
              Expanded(child: Divider(color: lumi.line)),
              ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: (constraints.maxWidth - 48).clamp(0, double.infinity),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Text(
                    context.t('Or continue with email'),
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: lumi.foregroundSecondary,
                    ),
                  ),
                ),
              ),
              Expanded(child: Divider(color: lumi.line)),
            ],
          ),
        ),
      ],
    );
  }
}

/// Route to an auth screen that carries the email already typed, so moving
/// between sign in, register and forgot password never loses it, nor the
/// page the person was going to ([from]).
String authLocation(String path, String email, {String? from}) {
  final trimmed = email.trim();
  final safeFrom = safeReturnPath(from);
  final query = <String, String>{
    if (trimmed.isNotEmpty) 'email': trimmed,
    'from': ?safeFrom,
  };
  return Uri(
    path: path,
    queryParameters: query.isEmpty ? null : query,
  ).toString();
}

const _authEntryPaths = {
  '/login',
  '/register',
  '/forgot-password',
  '/splash',
  '/onboarding',
};

/// [from] if it is a page of this app the person may return to after signing
/// in: an absolute in-app path, never an auth screen or another host. Same
/// idea as the web `isSafeInternalPath`.
String? safeReturnPath(String? from) {
  if (from == null || from.isEmpty) return null;
  if (!from.startsWith('/') || from.startsWith('//') || from.contains(r'\')) {
    return null;
  }
  final uri = Uri.tryParse(from);
  if (uri == null || uri.hasScheme || uri.hasAuthority) return null;
  if (_authEntryPaths.contains(uri.path) || uri.path == '/') return null;
  return from;
}

final _invitationPath = RegExp(r'^/invitations/([A-Za-z0-9_-]{32,256})$');

/// The invitation token when [from] is an invitation link, so a new account
/// (email or Google) is admitted through it. Same pattern as the web
/// register page (`pages/register.tsx`) and the backend admission policy.
String? invitationTokenFrom(String? from) {
  final path = safeReturnPath(from);
  return path == null ? null : _invitationPath.firstMatch(path)?.group(1);
}
