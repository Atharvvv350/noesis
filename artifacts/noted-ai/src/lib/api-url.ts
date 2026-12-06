const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';

export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

/** Resolve an API path against optional VITE_API_BASE_URL (defaults to same-origin relative path). */
export function apiUrl(path: string): string {
  if (!API_BASE_URL) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}
