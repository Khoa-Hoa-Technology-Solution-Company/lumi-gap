# Google OAuth host mismatch

Production starts Google OAuth via the web host's `/api/v1` proxy but uses the API host for `GOOGLE_CALLBACK_URL`. The browser-binding cookie introduced in commit `7b0309b3` is intentionally host-only, so a cookie set on the web host cannot accompany the API-host callback.

The fix keeps the current Google callback registration and cookie protections. Only Google login and account linking use an optional public `VITE_GOOGLE_OAUTH_BASE`; ordinary API requests retain their existing base URL. VPS Compose supplies this build argument from the same `API_DOMAIN` used for the backend callback. The authenticated linking request uses the existing API client and `withCredentials: true` so the API host's Set-Cookie is accepted.

Local builds without this override continue to use the current API proxy. Return-origin validation, invitation tokens, PKCE, ID-token verification, password authorization for linking and mobile flows are unchanged.

Verification:

- Frontend: 25 focused tests across Google API URLs, login, registration and callback handling passed. The new regression uses jsdom's real cookie engine to verify callback cookie delivery and reproduce the former host mismatch as a negative control.
- Backend: 52 OAuth tests passed, including browser-binding, ID-token validation and mobile behavior.
- Scoped ESLint passed. Production Vite build passed and the API OAuth base was verified in the generated bundle.
- Rendered Docker Compose with synthetic public domains: Google start/link and callback origins match; general API base remains `/api/v1`.
- Production CORS preflight allows `https://lumigap.io.vn`, credentials, authorization and content-type for Google linking.

Deployment requires rebuilding the web image with the updated Compose/Dockerfile. No change to the existing Google Cloud redirect URI or VM secrets is required for the current VPS setup. A real Google account sign-in after deployment remains to be verified. No deployment was performed during verification.
