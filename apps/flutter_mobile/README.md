# LumiGap mobile (Flutter)

The only mobile client. It is not part of the pnpm workspace, so `pnpm typecheck` and Turborepo do not cover it.

## Run

From the repository root:

```bash
pnpm dev:flutter_mobile
```

By default the app talks to the deployed backend `https://api.lumigap.io.vn/api/v1`. To use a backend on this computer, set `API_BASE_URL` in the root `.env` (Android emulator: `http://10.0.2.2:4000/api/v1`, physical device: your LAN IP). Plain HTTP is allowed only in debug and profile builds (`android/app/src/{debug,profile}/res/xml/network_security_config.xml`); release builds are HTTPS only.

Checks, from `apps/flutter_mobile`:

```bash
flutter analyze
flutter test
```

## Release signing (Android)

Release builds are signed with the key described in `android/key.properties` (gitignored, like `*.jks` and `*.keystore`). Without that file a release build is signed with the debug key and Gradle prints a warning: such an APK must not be distributed.

1. Create the keystore once and keep it (and its passwords) outside the repository:

   ```bash
   keytool -genkeypair -v -keystore lumigap-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias lumigap
   ```

2. Create `android/key.properties`:

   ```properties
   storeFile=../../lumigap-release.jks
   storePassword=...
   keyAlias=lumigap
   keyPassword=...
   ```

   `storeFile` is resolved from the `android/` folder.

3. Print the SHA-256 fingerprint (needed for Android App Links):

   ```bash
   keytool -list -v -keystore lumigap-release.jks -alias lumigap
   ```

4. Build: `flutter build apk --release` (or `appbundle`).

Losing the keystore means existing installs cannot be updated: back it up.

## Push notifications (Firebase)

Push uses Firebase Cloud Messaging (project `lumigap-6c64e`, Android app `com.lumigap.flutter_mobile`).

- Mobile: download `google-services.json` from the Firebase console (Project settings → Your apps → LumiGap Android) into `android/app/`. It is gitignored. Without it the app builds and runs normally; push is just off.
- Backend: Firebase console → Project settings → Service accounts → Generate new private key, then set `FCM_SERVICE_ACCOUNT_JSON_BASE64` to the base64 of that JSON file (never commit it). The notification worker sends with it.
- The app asks for the notification permission on the Notifications screen, never at start-up. Signing out removes this phone from the account's push targets.
