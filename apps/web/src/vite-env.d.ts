/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string;
  readonly VITE_GOOGLE_OAUTH_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
