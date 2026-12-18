import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/i18n/locale_provider.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

final notificationsApiProvider = Provider<NotificationsApi>((ref) {
  return NotificationsApi(ref.watch(apiClientProvider).dio);
});

/// How often the list reloads while something shows it (the bell, the
/// Profile row, the screen): the web's `refetchInterval`. Without it, the
/// bell keeps the list alive and a new notification (a report ready) never
/// appears until the user pulls to refresh.
const Duration notificationsRefreshInterval = Duration(seconds: 45);

final FutureProvider<List<AppNotification>> notificationsProvider = FutureProvider.autoDispose<List<AppNotification>>((ref) {
  // One shot per load: each reload starts the next timer, and a disposed or
  // invalidated provider cancels the pending one.
  final timer = Timer(notificationsRefreshInterval, ref.invalidateSelf);
  ref.onDispose(timer.cancel);
  // The server writes the text in the app language; switching it reloads.
  return ref.watch(notificationsApiProvider).list(locale: ref.watch(appLocaleProvider));
});

class AppNotification {
  const AppNotification({
    required this.id,
    required this.title,
    required this.message,
    required this.isRead,
    required this.createdAt,
    this.type,
    this.targetKind,
    this.targetId,
    this.paperId,
    this.verificationRequestId,
    this.orcidRecoveryRequestId,
    this.mentorshipRequestId,
    this.mentorAccessId,
    this.mentorFeedbackId,
    this.mentorChatRecipient,
    this.screeningRoundId,
    this.allocationRevisionId,
    this.workContributionId,
    this.contributionEvaluationId,
    this.manuscriptId,
    this.manuscriptSnapshotId,
    this.integrityRecordId,
    this.trendTopic,
    this.trendTopicId,
  });

  factory AppNotification.fromJson(Map<String, dynamic> json) {
    return AppNotification(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      title: (json['title'] ?? trNow('Notification')).toString(),
      message: (json['message'] ?? '').toString(),
      type: json['type']?.toString(),
      targetKind: json['targetKind']?.toString(),
      targetId: _text(json['targetId']),
      isRead: json['isRead'] == true,
      createdAt: (json['createdAt'] ?? '').toString(),
      paperId: _text(json['paperId']),
      verificationRequestId: _text(json['verificationRequestId']),
      orcidRecoveryRequestId: _text(json['orcidRecoveryRequestId']),
      mentorshipRequestId: _text(json['mentorshipRequestId']),
      mentorAccessId: _text(json['mentorAccessId']),
      mentorFeedbackId: _text(json['mentorFeedbackId']),
      mentorChatRecipient: switch (json['mentorChatRecipient']) {
        'mentor' => 'mentor',
        'team' => 'team',
        _ => null,
      },
      screeningRoundId: _text(json['screeningRoundId']),
      allocationRevisionId: _text(json['allocationRevisionId']),
      workContributionId: _text(json['workContributionId']),
      contributionEvaluationId: _text(json['contributionEvaluationId']),
      manuscriptId: _text(json['manuscriptId']),
      manuscriptSnapshotId: _text(json['manuscriptSnapshotId']),
      integrityRecordId: _text(json['integrityRecordId']),
      trendTopic: _text(json['trendTopic']),
      trendTopicId: _text(json['trendTopicId']),
    );
  }

  final String id;
  final String title;
  final String message;
  final String? type;
  final String? targetKind;
  final String? targetId;
  final bool isRead;
  final String createdAt;

  /// The ids the web destination rules use (notification-destination.ts).
  final String? paperId;
  final String? verificationRequestId;
  final String? orcidRecoveryRequestId;
  final String? mentorshipRequestId;
  final String? mentorAccessId;
  final String? mentorFeedbackId;

  /// Who a `MENTOR_CHAT_MESSAGE` was sent to: `mentor` (the lecturer) or
  /// `team`; null for other types.
  final String? mentorChatRecipient;
  final String? screeningRoundId;
  final String? allocationRevisionId;
  final String? workContributionId;
  final String? contributionEvaluationId;
  final String? manuscriptId;
  final String? manuscriptSnapshotId;
  final String? integrityRecordId;
  final String? trendTopic;
  final String? trendTopicId;
}

String? _text(Object? value) {
  if (value == null) return null;
  final text = value.toString().trim();
  return text.isEmpty ? null : text;
}

class NotificationsApi {
  const NotificationsApi(this._dio);

  final Dio _dio;

  /// The notifications with their text in [locale] (English when omitted).
  Future<List<AppNotification>> list({AppLocale locale = AppLocale.en}) async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.notificationsList,
      queryParameters: {'locale': locale.code},
    );
    return (res.data?['data'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(AppNotification.fromJson)
        .toList();
  }

  Future<void> markRead(String id) => _dio.patch<void>(ApiRoutes.notificationsMarkRead(id));

  Future<void> markAllRead() => _dio.post<void>(ApiRoutes.notificationsMarkAllRead);

  /// [locale] is the app language: pushes to this device are written in it.
  Future<void> registerDeviceToken({
    required String token,
    required String platform,
    String? deviceName,
    AppLocale? locale,
  }) {
    return _dio.post<void>(
      ApiRoutes.notificationsRegisterDeviceToken,
      data: {
        'token': token,
        'platform': platform,
        'deviceName': ?deviceName,
        'locale': ?locale?.code,
      },
    );
  }

  /// Stops pushes to this device for the signed-in user (before signing out).
  Future<void> unregisterDeviceToken(String token) {
    return _dio.delete<void>(
      ApiRoutes.notificationsRegisterDeviceToken,
      data: {'token': token},
    );
  }
}
