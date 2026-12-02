import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:go_router/go_router.dart';

/// What to tell the user about a failed request: "not enough credits" with
/// the numbers when a paid action was refused for that, otherwise the usual
/// message for the failure.
String failureText(BuildContext context, Object error) {
  final shortfall = creditShortfall(error);
  if (shortfall != null) {
    return context.t(
      'Not enough credits: this needs {{required}}, you have {{available}}.',
      {'required': shortfall.required, 'available': shortfall.available},
    );
  }
  return context.t(failureMessageKey(error));
}

/// The error snackbar for [error]; for a credit shortfall it offers the way
/// to top up.
SnackBar failureSnackBar(BuildContext context, Object error) {
  final router = GoRouter.maybeOf(context);
  final shortfall = creditShortfall(error) != null;
  return SnackBar(
    content: Text(failureText(context, error)),
    backgroundColor: context.lumi.error,
    action: shortfall && router != null
        ? SnackBarAction(
            label: context.t('Top up'),
            textColor: context.lumi.onError,
            onPressed: () => router.push('/credits'),
          )
        : null,
  );
}
