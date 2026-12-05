import { formatDistanceToNow } from 'date-fns';

/**
 * Normalize text for inclusive search (case-insensitive, unifying Persian/Arabic
 * Yeh & Kaf variants while preserving stored characters and ZWNJ).
 */
export function normalizeSearchText(value: string): string {
  return value
    .replace(/\u06CC/g, '\u064A')
    .replace(/\u06A9/g, '\u0643')
    .toLowerCase()
    .trim();
}

/** Format counts and numeric stats with locale-aware grouping. */
export function formatCount(value: number): string {
  return new Intl.NumberFormat().format(value);
}

/** Safely format an ISO timestamp into relative time, returning null on invalid dates. */
export function formatRelativeTimeSafe(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return formatDistanceToNow(parsed, { addSuffix: true });
}

/** Extract a readable error message from Error instances, plain objects, or strings. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string'
  ) {
    const msg = (error as { message: string }).message.trim();
    if (msg) return msg;
  }
  return fallback;
}
