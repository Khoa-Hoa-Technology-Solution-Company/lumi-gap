import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_mobile/features/notifications/data/notification_stream.dart';

/// A live notification connection the test drives: [ready] opens it,
/// [emit] sends an event, [drop] closes it from the server side.
class FakeNotificationStream implements NotificationStreamSource {
  final List<StreamController<NotificationStreamEvent?>> _open = [];
  int connections = 0;

  @override
  Stream<NotificationStreamEvent?> connect(CancelToken cancel) {
    connections++;
    final c = StreamController<NotificationStreamEvent?>();
    c.onCancel = () => _open.remove(c);
    _open.add(c);
    return c.stream;
  }

  bool get isOpen => _open.isNotEmpty;

  void ready() {
    for (final c in [..._open]) {
      c.add(null);
    }
  }

  void emit(NotificationStreamEvent event) {
    for (final c in [..._open]) {
      c.add(event);
    }
  }

  void drop() {
    for (final c in [..._open]) {
      unawaited(c.close());
    }
    _open.clear();
  }
}
