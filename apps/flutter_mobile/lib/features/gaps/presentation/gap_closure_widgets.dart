import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/app_colors.dart';
import 'package:flutter_mobile/core/theme/app_typography.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/features/gaps/data/gaps_api.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Rounds [bound] x 100 UP to one decimal, e.g. 0.1533 -> 15.4 and 0.15 -> 15.0.
/// The small epsilon keeps binary noise (0.15 * 1000 = 150.00000000000003) from rounding up a whole step.
double closureRiskPercent(double bound) {
  final clamped = bound.clamp(0.0, 1.0);
  final tenths = (clamped * 1000 - 1e-9).ceil();
  return (tenths < 0 ? 0 : tenths) / 10;
}

/// "15.4" for a bound of 0.1533.
String formatClosureRiskPercent(double bound) =>
    closureRiskPercent(bound).toStringAsFixed(1);

/// "0.1534" for a bound of 0.15331: rounded UP at four decimals so the shown
/// bound is never below the real one.
String formatClosureBound(double bound) {
  final clamped = bound.clamp(0.0, 1.0);
  final units = (clamped * 10000 - 1e-9).ceil();
  return ((units < 0 ? 0 : units) / 10000).toStringAsFixed(4);
}

/// "2026-10-15" in the device time zone.
String formatClosureDate(DateTime value) {
  final local = value.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${local.year}-${two(local.month)}-${two(local.day)}';
}

/// "AI" or "Human-confirmed"; null when the check does not name a judge.
String? closureJudgeLabel(String? judgeKind) {
  switch (judgeKind?.toUpperCase()) {
    case 'AI':
      return 'AI';
    case 'HUMAN':
      return tk('Human-confirmed');
    default:
      return null;
  }
}

/// Text, icon and colours of the closure badge for one gap.
@immutable
class ClosureBadgeSpec {
  const ClosureBadgeSpec({
    required this.label,
    required this.semanticsLabel,
    required this.icon,
    required this.lightColor,
    required this.darkColor,
  });

  /// Maps a gap to its badge. "Open" shows the false-novelty risk only when
  /// the bound is known.
  factory ClosureBadgeSpec.forGap(
    ResearchGapItem gap, [
    AppLocale locale = AppLocale.en,
  ]) {
    switch (gap.closureStatus) {
      case GapClosureStatus.closed:
        return ClosureBadgeSpec(
          label: translate('Already answered', locale),
          semanticsLabel:
              translate('Closure check: already answered by an existing paper', locale),
          icon: LucideIcons.circleMinus,
          lightColor: LumiLight.error,
          darkColor: LumiDark.error,
        );
      case GapClosureStatus.openCertified:
        final bound = gap.latestClosureCheck?.bound;
        if (bound == null) {
          return ClosureBadgeSpec(
            label: translate('Open', locale),
            semanticsLabel: translate('Closure check: open, certified', locale),
            icon: LucideIcons.badgeCheck,
            lightColor: LumiLight.success,
            darkColor: LumiDark.success,
          );
        }
        final percent = formatClosureRiskPercent(bound);
        return ClosureBadgeSpec(
          label: translate('Open · risk ≤ {{percent}}%', locale, {'percent': percent}),
          semanticsLabel:
              translate('Closure check: open, false-novelty risk at most {{percent}} percent', locale, {'percent': percent}),
          icon: LucideIcons.badgeCheck,
          lightColor: LumiLight.success,
          darkColor: LumiDark.success,
        );
      case GapClosureStatus.abstain:
        return ClosureBadgeSpec(
          label: translate('Needs review', locale),
          semanticsLabel:
              translate('Closure check: needs review, no decision could be made', locale),
          icon: LucideIcons.clipboardPen,
          lightColor: LumiLight.warning,
          darkColor: LumiDark.warning,
        );
      case GapClosureStatus.notChecked:
        return ClosureBadgeSpec(
          label: translate('Not checked', locale),
          semanticsLabel: translate('Closure check: not checked yet', locale),
          icon: LucideIcons.circleHelp,
          lightColor: LumiLight.foregroundSecondary,
          darkColor: LumiDark.foregroundSecondary,
        );
    }
  }

  final String label;
  final String semanticsLabel;
  final IconData icon;
  final Color lightColor;
  final Color darkColor;

  Color color({required bool isDark}) => isDark ? darkColor : lightColor;
}

/// Small pill with an icon and text (never colour alone) for the closure
/// result of a gap.
class GapClosureBadge extends StatelessWidget {
  const GapClosureBadge({required this.gap, super.key});

  final ResearchGapItem gap;

  @override
  Widget build(BuildContext context) {
    final spec = ClosureBadgeSpec.forGap(gap, context.appLocale);
    final color = spec.color(
      isDark: Theme.of(context).brightness == Brightness.dark,
    );

    return Semantics(
      label: spec.semanticsLabel,
      child: ExcludeSemantics(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          decoration: BoxDecoration(
            // Plain surface, not a tint of the status colour: the theme's
            // status colours are picked for 4.5:1 on the surface, and a
            // tint under them would take that away.
            color: context.lumi.surface,
            border: Border.all(color: color.withValues(alpha: 0.4)),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(spec.icon, size: 14, color: color),
              const SizedBox(width: 4),
              Flexible(
                child: Text(
                  spec.label,
                  style: context.type.bodySmall!.copyWith(
                    fontWeight: FontWeight.w600,
                    color: color,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// "Closure check" block of the gap detail sheet. Read-only: screening and
/// decisions happen on the web app.
class GapClosureSection extends StatelessWidget {
  const GapClosureSection({required this.gap, super.key});

  final ResearchGapItem gap;

  static final String webNote = tk('Screening and decisions are done on the web app.');

  @override
  Widget build(BuildContext context) {
    final check = gap.latestClosureCheck;
    final mutedColor = context.lumi.foregroundSecondary;
    final judge = closureJudgeLabel(check?.judgeKind);
    final bound = check?.bound;
    final decidedAt = check?.decidedAt;
    final progress = _progressNote(check);

    final rows = <Widget>[
      if (bound != null)
        _row(
          context.t('Bound'),
          context.t('B ≤ {{bound}} (false-novelty risk)', {'bound': formatClosureBound(bound)}),
          mutedColor,
        ),
      if (judge != null) _row(context.t('Judge'), context.t(judge), mutedColor),
      if (decidedAt != null)
        _row(context.t('Decided'), formatClosureDate(decidedAt), mutedColor),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          context.t('Closure check'),
          style: context.type.bodyMedium!.copyWith(
            fontWeight: FontWeight.w600,
            color: mutedColor,
          ),
        ),
        const SizedBox(height: 8),
        GapClosureBadge(gap: gap),
        if (progress != null) ...[
          const SizedBox(height: 8),
          Text(context.t(progress), style: context.type.bodySmall!.copyWith(height: 1.4)),
        ],
        if (rows.isNotEmpty) ...[const SizedBox(height: 8), ...rows],
        const SizedBox(height: 8),
        Text(
          context.t(webNote),
          style: context.type.bodySmall!.copyWith(
            fontStyle: FontStyle.italic,
            height: 1.4,
            color: mutedColor,
          ),
        ),
      ],
    );
  }

  /// A check can be running or failed without a decision yet; say so instead
  /// of showing only "Not checked".
  static String? _progressNote(GapClosureSummary? check) {
    switch (check?.status.toUpperCase()) {
      case 'QUEUED':
      case 'SEARCHING':
      case 'SCREENING':
        return tk('A closure check is in progress.');
      case 'FAILED':
        return tk('The last closure check failed.');
      default:
        return null;
    }
  }

  Widget _row(String label, String value, Color labelColor) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 72,
            child: Text(
              label,
              style: AppTypography.metrics.bodySmall!.copyWith(color: labelColor),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: AppTypography.metrics.bodySmall!.copyWith(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
