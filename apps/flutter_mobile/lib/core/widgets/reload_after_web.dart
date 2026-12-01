import 'package:flutter/widgets.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';

/// Calls [onReturn] when the app comes back after a web page was opened
/// from it (a submission sent, a review written, a setting changed on the
/// web), so the screen shows what the web just changed. Nothing happens on
/// an ordinary return to the app.
class ReloadAfterWeb extends StatefulWidget {
  const ReloadAfterWeb({required this.onReturn, required this.child, super.key});

  final VoidCallback onReturn;
  final Widget child;

  @override
  State<ReloadAfterWeb> createState() => _ReloadAfterWebState();
}

class _ReloadAfterWebState extends State<ReloadAfterWeb> {
  late final AppLifecycleListener _listener;
  int _seen = webHandOffs.value;

  @override
  void initState() {
    super.initState();
    _listener = AppLifecycleListener(onResume: _resumed);
  }

  void _resumed() {
    if (!mounted || webHandOffs.value == _seen) return;
    _seen = webHandOffs.value;
    widget.onReturn();
  }

  @override
  void dispose() {
    _listener.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
