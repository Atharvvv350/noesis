import type { AiEnginePreference } from '@/lib/preferences';
import { getErrorMessage } from '@/lib/resilience';

export type AiActionErrorKind =
  | 'empty_note'
  | 'network'
  | 'auth'
  | 'byok'
  | 'rate_limit'
  | 'ollama'
  | 'webllm'
  | 'server';

export interface ParsedAiActionError {
  kind: AiActionErrorKind;
  title: string;
  message: string;
  retryable: boolean;
}

interface ApiErrorLike {
  status: number;
  data: unknown;
  message: string;
}

function isApiErrorLike(error: unknown): error is ApiErrorLike {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as Record<string, unknown>;
  return (
    typeof candidate.status === 'number' &&
    'data' in candidate &&
    typeof candidate.message === 'string'
  );
}

function stripHttpPrefix(raw: string): string {
  return raw.replace(/^HTTP\s+\d{3}(?:\s+[^:]+)?:\s*/i, '').trim();
}

function extractCleanErrorText(error: unknown, fallback: string): { status?: number; message: string } {
  if (isApiErrorLike(error)) {
    const data = error.data;
    if (typeof data === 'string' && data.trim()) {
      return { status: error.status, message: stripHttpPrefix(data) };
    }
    if (data && typeof data === 'object') {
      const record = data as Record<string, unknown>;
      const candidate = [record.error, record.detail, record.message].find(
        (v): v is string => typeof v === 'string' && v.trim().length > 0,
      );
      if (candidate) {
        return { status: error.status, message: stripHttpPrefix(candidate) };
      }
    }
    return { status: error.status, message: stripHttpPrefix(error.message) || fallback };
  }

  const raw = getErrorMessage(error, fallback);
  const cleaned = stripHttpPrefix(raw) || fallback;
  return { message: cleaned };
}

export function classifyAiActionError(
  error: unknown,
  options: {
    actionLabel: string;
    activeEngine: AiEnginePreference;
    hasSession?: boolean;
    isOnline?: boolean;
  },
): ParsedAiActionError {
  const { actionLabel, activeEngine, hasSession = true, isOnline = true } = options;
  const { status, message: extracted } = extractCleanErrorText(
    error,
    `Unable to complete "${actionLabel}" right now.`,
  );
  const lower = extracted.toLowerCase();

  if (!isOnline || lower.includes('offline')) {
    return {
      kind: 'network',
      title: 'You appear to be offline',
      message: 'Reconnect to the internet to run cloud AI actions, or switch to a local model.',
      retryable: true,
    };
  }

  if (
    lower.includes('cannot reach ollama') ||
    lower.includes('could not reach local ollama') ||
    lower.includes('ollama_origins') ||
    lower.includes('econnrefused') ||
    (lower.includes('ollama') && lower.includes('not installed'))
  ) {
    return {
      kind: 'ollama',
      title: 'Local Ollama unavailable',
      message: extracted,
      retryable: true,
    };
  }

  if (activeEngine === 'webllm' || lower.includes('webgpu') || lower.includes('webllm')) {
    return {
      kind: 'webllm',
      title: 'In-browser model failed',
      message: extracted,
      retryable: true,
    };
  }

  if (
    status === 429 ||
    lower.includes('rate limit') ||
    lower.includes('tokens per minute') ||
    lower.includes('too many requests') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted')
  ) {
    return {
      kind: 'rate_limit',
      title: 'AI quota or rate limit reached',
      message: extracted,
      retryable: true,
    };
  }

  if (
    (status === 401 && !hasSession) ||
    lower.includes('expired token') ||
    lower.includes('authorization header') ||
    lower.includes('token validation failed')
  ) {
    return {
      kind: 'auth',
      title: 'Session expired',
      message: 'Sign in again to continue using AI actions in your notebook.',
      retryable: false,
    };
  }

  if (
    status === 401 ||
    status === 402 ||
    status === 403 ||
    lower.includes('api key') ||
    lower.includes('byok') ||
    lower.includes('no ai provider configured') ||
    lower.includes('decrypted') ||
    lower.includes('unauthorized') ||
    lower.includes('missing key')
  ) {
    return {
      kind: 'byok',
      title: 'AI provider key needed',
      message: extracted,
      retryable: true,
    };
  }

  if (
    status === 408 ||
    status === 504 ||
    lower === 'failed to fetch' ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return {
      kind: 'network',
      title: 'Connection interrupted',
      message: 'Could not reach the AI service. Check your connection and try again.',
      retryable: true,
    };
  }

  if (status === 503 || lower.includes('high demand') || lower.includes('unavailable') || lower.includes('overloaded')) {
    return {
      kind: 'server',
      title: 'AI provider temporarily unavailable',
      message: extracted,
      retryable: true,
    };
  }

  if (status === 404) {
    return {
      kind: 'server',
      title: 'Selected AI model unavailable',
      message: extracted,
      retryable: true,
    };
  }

  if (activeEngine === 'ollama') {
    return {
      kind: 'ollama',
      title: 'Local Ollama request failed',
      message: extracted,
      retryable: true,
    };
  }

  return {
    kind: 'server',
    title: 'AI action failed',
    message: extracted,
    retryable: true,
  };
}
