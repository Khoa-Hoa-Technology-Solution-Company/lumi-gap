import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// "A notification for you was just saved": ids and type only. The text is
/// read from the notifications list, which applies the visibility rules.
class NotificationStreamEvent {
  const NotificationStreamEvent({required this.id, required this.type, this.targetKind, this.targetId});

  factory NotificationStreamEvent.fromJson(Map<String, dynamic> json) => NotificationStreamEvent(
        id: (json['id'] ?? '').toString(),
        type: (json['type'] ?? '').toString(),
        targetKind: json['targetKind']?.toString(),
        targetId: json['targetId']?.toString(),
      );

  final String id;
  final String type;
  final String? targetKind;
  final String? targetId;

  /// A message, reply, progress report or invitation between a lecturer and
  /// a team: the screens of that conversation reload on it.
  bool get isMentoring => type.startsWith('MENTOR');
}

/// One Server-Sent Event: its name and data.
typedef SseFrame = ({String event, String data});

/// Splits a text/event-stream body into events. Comments (`: heartbeat`)
/// are skipped; an event without a name is a `message`.
Stream<SseFrame> parseSse(Stream<List<int>> bytes) async* {
  var event = '';
  final data = <String>[];
  await for (final line in bytes.cast<List<int>>().transform(utf8.decoder).transform(const LineSplitter())) {
    if (line.isEmpty) {
      if (data.isNotEmpty) yield (event: event.isEmpty ? 'message' : event, data: data.join('\n'));
      event = '';
      data.clear();
    } else if (line.startsWith(':')) {
      continue;
    } else if (line.startsWith('event:')) {
      event = line.substring(6).trim();
    } else if (line.startsWith('data:')) {
      data.add(line.substring(5).trimLeft());
    }
  }
}

/// Thrown when the server has no live stream (an older deployment): the
/// app stops trying until the next sign-in or return to the foreground.
class NotificationStreamUnsupported implements Exception {
  const NotificationStreamUnsupported();
}

// One method on purpose: tests replace the connection with a fake.
// ignore: one_member_abstracts
abstract class NotificationStreamSource {
  /// Opens the stream. Emits `null` once connected, then each event. Ends
  /// when the server closes it; errors when the connection fails.
  Stream<NotificationStreamEvent?> connect(CancelToken cancel);
}

final notificationStreamSourceProvider = Provider<NotificationStreamSource>(
  (ref) => DioNotificationStreamSource(ref.watch(apiClientProvider).dio),
);

class DioNotificationStreamSource implements NotificationStreamSource {
  DioNotificationStreamSource(this._dio);
  final Dio _dio;

  /// The server sends a heartbeat every 25 seconds: silence for longer than
  /// this means the connection is dead (a network switch), so reconnect.
  static const silence = Duration(seconds: 70);

  @override
  Stream<NotificationStreamEvent?> connect(CancelToken cancel) async* {
    final Response<ResponseBody> res;
    try {
      res = await _dio.get<ResponseBody>(
        ApiRoutes.notificationsEvents,
        cancelToken: cancel,
        options: Options(
          responseType: ResponseType.stream,
          receiveTimeout: silence,
          // Uncompressed: a compressing proxy may hold small events back.
          headers: {'Accept': 'text/event-stream', 'Accept-Encoding': 'identity'},
        ),
      );
    } on DioException catch (e) {
      // Closed on purpose (background, sign-out): nothing to report.
      if (CancelToken.isCancel(e)) return;
      if (e.response?.statusCode == 404) throw const NotificationStreamUnsupported();
      rethrow;
    }
    final body = res.data;
    if (body == null) return;
    await for (final frame in parseSse(body.stream)) {
      if (frame.event == 'ready') {
        yield null;
      } else if (frame.event == 'notification') {
        try {
          final json = jsonDecode(frame.data);
          if (json is Map<String, dynamic>) {
            final event = NotificationStreamEvent.fromJson(json);
            if (event.id.isNotEmpty) yield event;
          }
        } on FormatException {
          // A malformed frame is skipped; the list reload still catches up.
        }
      }
    }
  }
}
