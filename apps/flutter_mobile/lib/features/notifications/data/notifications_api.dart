import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

final notificationsApiProvider = Provider<NotificationsApi>((ref) {
  return NotificationsApi(ref.watch(apiClientProvider).dio);
});

final FutureProvider<List<AppNotification>> notificationsProvider = FutureProvider.autoDispose<List<AppNotification>>((ref) {
  return ref.watch(notificationsApiProvider).list();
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

  Future<List<AppNotification>> list() async {
    final res = await _dio.get<Map<String, dynamic>>(ApiRoutes.notificationsList);
    return (res.data?['data'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(AppNotification.fromJson)
        .toList();
  }

  Future<void> markRead(String id) => _dio.patch<void>(ApiRoutes.notificationsMarkRead(id));

  Future<void> markAllRead() => _dio.post<void>(ApiRoutes.notificationsMarkAllRead);

  Future<void> registerDeviceToken({
    required String token,
    required String platform,
    String? deviceName,
  }) {
    return _dio.post<void>(
      ApiRoutes.notificationsRegisterDeviceToken,
      data: {
        'token': token,
        'platform': platform,
        'deviceName': ?deviceName,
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
