import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/config/app_config.dart';
import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/errors/api_exception.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_envelope.dart';
import 'package:flutter_mobile/core/storage/secure_token_store.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(const SecureTokenStore());
});

class ApiClient {
  ApiClient(this._tokenStore) {
    const baseUrl = AppConfig.apiBaseUrl;

    _dio = Dio(
      BaseOptions(
        baseUrl: baseUrl,
        // Reaching the server is quick or it is not going to happen: offline
        // must say so in seconds, not after a two-minute spinner.
        connectTimeout: const Duration(seconds: 20),
        // Answers can be slow (AI analysis, reports): those keep two minutes.
        receiveTimeout: const Duration(seconds: 120),
      ),
    );

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final version =
              options.extra['_authSession'] as int? ??
              _tokenStore.sessionVersion;
          final tokens = await _tokenStore.read();
          if (version != _tokenStore.sessionVersion) {
            return handler.reject(
              DioException(
                requestOptions: options,
                type: DioExceptionType.cancel,
                error: trNow('The original sign-in session has ended.'),
              ),
            );
          }
          options.extra['_authSession'] = version;
          options.extra['_accessToken'] = tokens?.accessToken;
          if (tokens != null && tokens.accessToken.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer ${tokens.accessToken}';
          }
          return handler.next(options);
        },
        onError: (e, handler) async {
          // Handle 401 Unauthorized
          final version = e.requestOptions.extra['_authSession'] as int?;
          final ownsSession =
              version != null && version == _tokenStore.sessionVersion;
          if (e.response?.statusCode == 401 &&
              ownsSession &&
              _isProtected(e.requestOptions)) {
            final tokens = await _tokenStore.read();
            if (version != _tokenStore.sessionVersion) return handler.next(e);
            if (tokens != null &&
                tokens.refreshToken.isNotEmpty &&
                e.requestOptions.extra['_authRetry'] != true) {
              e.requestOptions.extra['_authRetry'] = true;
              try {
                final newAccessToken =
                    tokens.accessToken != e.requestOptions.extra['_accessToken']
                    ? tokens.accessToken
                    : await _refreshAccessToken(tokens.refreshToken, version);
                if (version != _tokenStore.sessionVersion) {
                  return handler.next(e);
                }
                if (newAccessToken != null) {
                  e.requestOptions.headers['Authorization'] =
                      'Bearer $newAccessToken';
                  final data = e.requestOptions.data;
                  if (data is FormData) e.requestOptions.data = data.clone();
                  final cloneReq = await _dio.fetch<dynamic>(e.requestOptions);
                  return handler.resolve(cloneReq);
                }
              } on DioException catch (retryError) {
                // The retry interceptor handles its own 401. A transient failure
                // after refreshing must not delete a valid session.
                return handler.next(retryError);
              } on RefreshUnavailable catch (unavailable) {
                // Offline, a timeout or a server error while refreshing says
                // nothing about the session: keep it and report the failure.
                return handler.next(unavailable.error);
              }
            }
            await _tokenStore.deleteForSession(version);
          }

          // Parse backend errors into ApiException
          ApiErrorDetail? apiError;
          if (e.response?.data != null &&
              e.response?.data is Map<String, dynamic>) {
            try {
              final data = e.response!.data as Map<String, dynamic>;
              if (data.containsKey('error')) {
                apiError = ApiErrorDetail.fromJson(
                  data['error'] as Map<String, dynamic>,
                );
              }
            } on Object catch (_) {
              // Ignore parse errors
            }
          }

          return handler.next(
            DioException(
              requestOptions: e.requestOptions,
              response: e.response,
              type: e.type,
              error: ApiException(
                message:
                    apiError?.message ?? e.message ?? trNow('Unknown error'),
                errorDetail: apiError,
                statusCode: e.response?.statusCode,
              ),
            ),
          );
        },
      ),
    );
  }
  late final Dio _dio;
  final SecureTokenStore _tokenStore;
  Future<String?>? _refreshFuture;
  int? _refreshVersion;

  Dio get dio => _dio;

  bool _isProtected(RequestOptions options) {
    return ![
      '/auth/login',
      '/auth/register',
      '/auth/refresh',
      '/auth/oauth/exchange',
      '/auth/password/',
      '/auth/email/',
    ].any(options.path.contains);
  }

  Future<String?> _refreshAccessToken(String refreshToken, int version) async {
    if (_refreshFuture != null && _refreshVersion == version) {
      return _refreshFuture;
    }

    _refreshVersion = version;
    return _refreshFuture = () async {
      try {
        final response = await _dio.post<Map<String, dynamic>>(
          ApiRoutes.authRefresh,
          data: {
            'refreshToken': refreshToken,
          },
        );

        final dataMap = (response.data ?? {})['data'] as Map<String, dynamic>;
        final tokens = AuthTokens.fromJson(dataMap);

        return await _tokenStore.saveForSession(tokens, version)
            ? tokens.accessToken
            : null;
      } on DioException catch (e) {
        // Only the server turning the refresh token down ends the session.
        if (refreshRejected(e)) return null;
        throw RefreshUnavailable(e);
      } on Object {
        // An unreadable answer to a successful refresh: treat as rejected.
        return null;
      } finally {
        if (_refreshVersion == version) _refreshFuture = null;
      }
    }();
  }
}

/// The server turned the refresh token down (expired, revoked, reused): the
/// session is over. Anything else (offline, timeout, 5xx, 429) is not.
bool refreshRejected(DioException e) =>
    const {400, 401, 403}.contains(e.response?.statusCode);

/// A refresh that could not reach a verdict; [error] is what to report.
class RefreshUnavailable implements Exception {
  const RefreshUnavailable(this.error);
  final DioException error;
}
