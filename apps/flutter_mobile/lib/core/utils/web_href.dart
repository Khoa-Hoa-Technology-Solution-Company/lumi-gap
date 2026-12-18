import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/config/app_config.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

/// Root tabs live in the shell: reach them with `go`, never `push`.
const shellTabRoutes = {'/', '/explore', '/projects', '/community', '/profile'};

/// Maps a **web** path from the API (for example `/projects/42?tab=papers`)
/// to the matching **mobile** route, or null when mobile has no such screen
/// (then the link should open in the browser, see [webUrlFor]).
///
/// Only same-site paths are mapped: absolute URLs, protocol-relative
/// (`//host`) and anything that is not a plain `/path` return null.
String? mapWebHref(String href) {
  final uri = _parseSitePath(href);
  if (uri == null) return null;
  final segments = uri.pathSegments.where((s) => s.isNotEmpty).toList();

  if (segments.isEmpty) return '/';
  String id(String raw) => Uri.encodeComponent(raw);

  switch (segments[0]) {
    case 'projects':
      if (segments.length == 1) return '/projects';
      if (segments.length == 2) return '/project/${id(segments[1])}';
    case 'papers':
      if (segments.length == 2) return '/paper/${id(segments[1])}';
    case 'reports':
      if (segments.length == 1) return '/reports';
      if (segments.length == 2) return '/report/${id(segments[1])}';
    case 'trends' || 'gaps' || 'rankings' || 'notifications' || 'bookmarks':
      if (segments.length == 1) return '/${segments[0]}';
      // One gap opens the gaps screen, as notifications always did.
      if (segments[0] == 'gaps' && segments.length == 2) return '/gaps';
    case 'search':
      if (segments.length == 1) {
        return uri.hasQuery ? '/search?${uri.query}' : '/search';
      }
    case 'forum':
      if (segments.length == 1) return '/community';
      // A post is `/forum/:idOrSlug/:postNumber?` (app-routes.tsx);
      // `/forum/new`, `/forum/categories`, … are web tools.
      if (segments[1] == 'category') return '/community';
      if ((segments.length == 2 || segments.length == 3) &&
          !_forumWebOnly.contains(segments[1])) {
        return '/forum/post/${id(segments[1])}';
      }
    case 'communities':
      if (segments.length == 1) return '/community?view=communities';
      if (segments.length == 2 && segments[1] != 'new') {
        return '/communities/${id(segments[1])}';
      }
    case 'reviews':
      // `/reviews/:assignmentId` is the review editor: web only.
      if (segments.length == 1) return '/reviews';
    case 'review-requests':
      if (segments.length == 2) return '/review-requests/${id(segments[1])}';
    case 'submissions':
      // A manuscript and its reviews are web pages; the list is in the app.
      if (segments.length == 1) return '/submissions';
    case 'conferences':
      if (segments.length == 1) return '/conferences';
    case 'invitations':
      if (segments.length == 2) return '/invitations/${id(segments[1])}';
    case 'mentor-workspace':
      // The work queue, guided teams and invitations have a screen; the
      // other views (documents, reviews, templates) are web pages.
      if (segments.length == 1) {
        final q = uri.queryParameters;
        final view = q['view'] ?? 'overview';
        // One guided team, and its chat with the lecturer, have a screen.
        final project = q['projectId'];
        if (project != null && project.isNotEmpty) {
          if (view == 'messages') {
            return '/mentor-workspace/projects/${id(project)}/chat';
          }
          if (view == 'project') {
            return '/mentor-workspace/projects/${id(project)}';
          }
        }
        if (!_mentorAppViews.contains(view)) return null;
        final args = {
          'view': view,
          if (q['status'] != null) 'status': q['status']!,
          if (q['projectId'] != null) 'projectId': q['projectId']!,
        };
        return Uri(path: '/mentor-workspace', queryParameters: args).toString();
      }
    case 'academics':
      // `/academics/:userId/summary` and `/activity` stay web pages.
      if (segments.length == 2) return '/academics/${id(segments[1])}';
    case 'u':
      if (segments.length == 2) return '/u/${id(segments[1])}';
    case 'settings':
      // Other settings pages (interests, AI connections, …) are web only.
      if (segments.length == 2 && segments[1] == 'credits') return '/credits';
      if (segments.length == 2 && segments[1] == 'my-papers') {
        return '/my-papers';
      }
      // A rejected submission opens its edit form (web `?edit=`).
      if (segments.length == 2 && segments[1] == 'submit-paper') {
        final edit = uri.queryParameters['edit'];
        return edit == null || edit.isEmpty
            ? '/submit-paper'
            : '/submit-paper?editId=${id(edit)}';
      }
  }
  return null;
}

/// Full web URL for [href], or null if it is not a plain same-site path
/// (we never open arbitrary hosts supplied by the API).
Uri? webUrlFor(String href, {String origin = AppConfig.webOrigin}) {
  if (_parseSitePath(href) == null) return null;
  final base = origin.endsWith('/')
      ? origin.substring(0, origin.length - 1)
      : origin;
  return Uri.tryParse('$base$href');
}

/// Lecturer Workspace views with a mobile screen.
const _mentorAppViews = {'overview', 'work', 'projects', 'incoming'};

/// Forum paths that are web pages, not posts.
const _forumWebOnly = {'new', 'categories', 'moderation', 'copyright'};

Uri? _parseSitePath(String href) {
  final value = href.trim();
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (value.contains(r'\') || value.contains(RegExp(r'[\s\u0000-\u001f]'))) {
    return null;
  }
  final uri = Uri.tryParse(value);
  if (uri == null || uri.hasScheme || uri.hasAuthority) return null;
  return uri;
}

typedef UrlOpener = Future<bool> Function(Uri uri);

/// Counts web pages opened from the app ("continue on the web"), so screens
/// can reload when the user comes back from one (`ReloadAfterWeb`).
final ValueNotifier<int> webHandOffs = ValueNotifier<int>(0);

/// Opens a web page in a Custom Tab over the app, so Back or ✕ returns to
/// the screen the user was on; the external browser only when no browser
/// supports tabs. Anything but http(s) is refused (links come from data).
final urlOpenerProvider = Provider<UrlOpener>((ref) => openWebUrl);

Future<bool> openWebUrl(Uri uri) async {
  if (uri.scheme != 'https' && uri.scheme != 'http') return false;
  try {
    if (await launchUrl(uri, mode: LaunchMode.inAppBrowserView)) return true;
  } on Object catch (_) {
    // No Custom Tabs support: fall through to the browser.
  }
  return launchUrl(uri, mode: LaunchMode.externalApplication);
}

/// Opens [href] in the browser even when the app has a screen for it: for
/// "Continue on the web", where the work itself is web only.
Future<void> openWebPage(BuildContext context, WidgetRef ref, String href) =>
    _openInBrowser(context, ref, href);

/// Opens a web [href]: the mobile screen when one exists, otherwise the web
/// page in the browser. Shows a snackbar when neither is possible.
Future<void> openWebHref(
  BuildContext context,
  WidgetRef ref,
  String href,
) async {
  final route = mapWebHref(href);
  if (route != null) {
    final path = Uri.parse(route).path;
    if (shellTabRoutes.contains(path)) {
      context.go(route);
    } else {
      await context.push<void>(route);
    }
    return;
  }
  await _openInBrowser(context, ref, href);
}

/// Opens a link written by a user (a forum post or a source). A LumiGap
/// address opens like the same path ([openWebHref]); any other http(s)
/// address opens in the browser. Other schemes are refused.
///
/// Paths sent by the API (notifications, Home) keep using [openWebHref],
/// which never opens another host.
Future<void> openContentLink(
  BuildContext context,
  WidgetRef ref,
  String href,
) async {
  final uri = Uri.tryParse(href.trim());
  final isWeb =
      uri != null &&
      (uri.isScheme('https') || uri.isScheme('http')) &&
      uri.host.isNotEmpty;
  if (!isWeb) return openWebHref(context, ref, href);
  final own = Uri.parse(AppConfig.webOrigin);
  if (uri.port == own.port &&
      uri.scheme == own.scheme &&
      (uri.host == own.host || uri.host == 'www.${own.host}')) {
    final path = Uri(
      path: uri.path.isEmpty ? '/' : uri.path,
      query: uri.hasQuery ? uri.query : null,
      fragment: uri.hasFragment ? uri.fragment : null,
    );
    return openWebHref(context, ref, path.toString());
  }
  var opened = false;
  try {
    opened = await ref.read(urlOpenerProvider)(uri);
  } on Object catch (_) {
    opened = false;
  }
  if (!opened && context.mounted) _sayNotOpened(context);
}

void _sayNotOpened(BuildContext context) =>
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(context.t('Could not open the link.'))),
    );

Future<void> _openInBrowser(
  BuildContext context,
  WidgetRef ref,
  String href,
) async {
  final url = webUrlFor(href);
  var opened = false;
  if (url != null) {
    try {
      opened = await ref.read(urlOpenerProvider)(url);
    } on Object catch (_) {
      opened = false;
    }
  }
  if (opened) webHandOffs.value++;
  if (!opened && context.mounted) _sayNotOpened(context);
}

/// Route for a link that opened the app (`https://lumigap.io.vn/...`): web
/// paths whose mobile route has another shape are rewritten (`/papers/:id` →
/// `/paper/:id`, forum posts); anything else is left to the router. Null when
/// [uri] is already an app route or not a web link.
String? incomingWebLinkRoute(Uri uri) {
  final segments = uri.pathSegments.where((s) => s.isNotEmpty).toList();
  if (segments.isEmpty) return null;
  final first = segments.first;
  // Same shape on web and mobile, or an app-only route.
  final isAppForumRoute =
      first == 'forum' &&
      segments.length >= 2 &&
      const {'post', 'new', 'edit'}.contains(segments[1]);
  if (first != 'papers' && (first != 'forum' || isAppForumRoute)) return null;
  // Only the path and query count: the link may arrive as a full https URL.
  return mapWebHref(
    Uri(path: uri.path, query: uri.hasQuery ? uri.query : null).toString(),
  );
}
