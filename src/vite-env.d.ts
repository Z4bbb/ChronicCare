/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
}

/** From package.json, injected at build time by vite.config.ts. */
declare const __APP_VERSION__: string
/** ISO timestamp of when the build (or dev server) started. */
declare const __BUILD_TIME__: string

interface ImportMeta {
  readonly env: ImportMetaEnv
}
