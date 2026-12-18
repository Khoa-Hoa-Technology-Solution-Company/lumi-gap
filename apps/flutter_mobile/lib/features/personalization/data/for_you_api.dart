import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/json_read.dart';
import 'package:flutter_mobile/features/community/data/forum_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The forum "For you" feed (`GET /personalization/for-you`, web
/// `ForYouFeed`): unread discussions picked from the member's interests and
/// communities, each with the reason it was picked, plus related papers.

/// Same size as the web feed (`FOR_YOU_FEED_LIMIT`).
const forYouFeedLimit = 20;

class ForYouPost {
  const ForYouPost({
    required this.post,
    required this.reasonKind,
    required this.reasonTopic,
    this.reasonSource,
    this.reasonCommunity,
    this.readers = 0,
    this.replies = 0,
  });

  factory ForYouPost.fromJson(Json j) {
    final stats = jMap(j['reasonStats']);
    return ForYouPost(
      post: ForumPost.fromJson(j),
      reasonKind: jStr(j['reasonKind']) ?? 'lowConfidence',
      reasonTopic: jStr(jMap(j['reasonTopic'])['label']) ?? '',
      reasonSource: jStr(j['reasonSource']),
      reasonCommunity: jStr(jMap(j['reasonCommunity'])['name']),
      readers: jInt(stats['readers']),
      replies: jInt(stats['replies']),
    );
  }

  final ForumPost post;

  /// followed, joined, inferred, lowConfidence, trending or new.
  final String reasonKind;

  /// The matched topic, or the community / category name.
  final String reasonTopic;

  /// For `followed`: `profile` when the topic comes from the academic profile.
  final String? reasonSource;
  final String? reasonCommunity;

  /// Trending stats over the last two weeks.
  final int readers;
  final int replies;
}

class ForYouPaper {
  const ForYouPaper({
    required this.id,
    required this.title,
    this.year,
    this.citations = 0,
  });

  final String id;
  final String title;
  final int? year;
  final int citations;
}

class ForYouFeedData {
  const ForYouFeedData({
    this.postsBasis = 'none',
    this.papersBasis = 'none',
    this.posts = const [],
    this.papers = const [],
  });

  factory ForYouFeedData.fromJson(Json j) => ForYouFeedData(
    postsBasis: jStr(j['postsBasis']) ?? 'none',
    papersBasis: jStr(j['papersBasis']) ?? 'none',
    posts: [
      for (final row in jMaps(j['posts']))
        if (jStr(row['title']) != null) ForYouPost.fromJson(row),
    ],
    papers: [
      for (final row in jMaps(j['papers']))
        if (jStr(row['id']) != null && jStr(row['title']) != null)
          ForYouPaper(
            id: jStr(row['id'])!,
            title: jStr(row['title'])!,
            year: row['publicationYear'] is num
                ? (row['publicationYear'] as num).toInt()
                : null,
            citations: jInt(row['citationCount']),
          ),
    ],
  );

  /// personal, explore (trending or new) or none.
  final String postsBasis;

  /// personal, trending or none.
  final String papersBasis;
  final List<ForYouPost> posts;
  final List<ForYouPaper> papers;

  /// As the web: a basis of "none" hides the section even with rows.
  bool get hasPosts => postsBasis != 'none' && posts.isNotEmpty;
  bool get hasPapers => papersBasis != 'none' && papers.isNotEmpty;
}

final forYouApiProvider = Provider<ForYouApi>(
  (ref) => ForYouApi(ref.watch(apiClientProvider).dio),
);

final FutureProvider<ForYouFeedData> forYouFeedProvider =
    FutureProvider.autoDispose<ForYouFeedData>(
      (ref) => ref.watch(forYouApiProvider).feed(),
    );

class ForYouApi {
  const ForYouApi(this._dio);
  final Dio _dio;

  Future<ForYouFeedData> feed() async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/personalization/for-you',
      queryParameters: const {'limit': '$forYouFeedLimit'},
    );
    return ForYouFeedData.fromJson(jMap(res.data?['data']));
  }
}
