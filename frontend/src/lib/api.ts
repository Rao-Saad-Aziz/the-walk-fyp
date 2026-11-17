// By default requests go to "/api" on the same address as the page, and the Vite dev
// server forwards them to Django (see vite.config.ts). Set VITE_API_URL to bypass that.
const API_BASE = import.meta.env.VITE_API_URL?.replace(/\/$/, "") || "/api";
const MEDIA_ORIGIN = API_BASE.startsWith("http") ? new URL(API_BASE).origin : "";

/** An error from the API, keeping the HTTP status (e.g. 401 = signed out, 429 = too many requests). */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

/** Call the Django API. Sends JSON (or FormData for uploads) and throws ApiError on failure. */
export async function api<T = any>(path: string, token?: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Token ${token}`;

  const res = await fetch(API_BASE + path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fieldErrors = data && typeof data === "object" && Object.keys(data).length
      ? Object.entries(data).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(" ") : v}`).join(" · ")
      : "";
    throw new ApiError(data.error || data.detail || fieldErrors || `Request failed (${res.status})`, res.status);
  }
  return data;
}

/**
 * Django returns absolute image URLs for whatever host it saw (e.g. 127.0.0.1:8000), which a
 * phone on the network can't open. Keep just the /media/... path so it goes through the proxy.
 */
export function mediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  let path = url;
  try {
    path = new URL(url, window.location.origin).pathname;
  } catch {
    /* keep as-is */
  }
  return MEDIA_ORIGIN + path;
}
