import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// The dev server forwards /api and /media to Django, so the browser only ever talks to
// one address. That means no CORS setup, and the app works from a phone on the same
// Wi-Fi (run `npm run dev:lan`) without changing any URLs.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_BACKEND_URL || "http://127.0.0.1:8000";
  const proxy = {
    "/api": { target, changeOrigin: true },
    "/media": { target, changeOrigin: true },
  };
  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
  };
});
