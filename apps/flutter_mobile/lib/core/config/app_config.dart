class AppConfig {
  /// Backend API base URL. Defaults to the deployed production API so a build
  /// works on any device without extra setup. Override with
  /// `--dart-define=API_BASE_URL=...` (e.g. `http://10.0.2.2:4000/api/v1` for a
  /// backend on this computer seen from the Android emulator).
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://api.lumigap.io.vn/api/v1',
  );

  /// Origin of the web app, used to open links that have no mobile screen yet.
  /// Override with `--dart-define=WEB_ORIGIN=...` (no trailing slash).
  static const String webOrigin = String.fromEnvironment(
    'WEB_ORIGIN',
    defaultValue: 'https://lumigap.io.vn',
  );
}
