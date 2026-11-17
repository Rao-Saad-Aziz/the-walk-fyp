/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional: call Django directly at this URL (e.g. http://192.168.1.5:8000/api) instead of via the Vite proxy. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
