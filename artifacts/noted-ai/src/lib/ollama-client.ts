import {
  isVisionCapableOllamaModel,
  type OllamaProbeSummary,
} from '@/lib/ocr-capability';
import { DEFAULT_OLLAMA_BASE_URL } from '@/lib/preferences';
import { apiUrl } from '@/lib/api-url';

export interface OllamaBrowserProbeResult extends OllamaProbeSummary {
  baseUrl: string;
  source: 'browser' | 'server';
  corsBlocked?: boolean;
  error?: string;
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

const DEFAULT_OLLAMA_MODEL = 'llama3.2';

export function isLoopbackHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
}

export function normalizeClientOllamaBaseUrl(raw?: string | null): string {
  const candidate = raw?.trim() || DEFAULT_OLLAMA_BASE_URL;
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Ollama URL must use http:// or https://');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function isLoopbackOllamaUrl(raw?: string | null): boolean {
  try {
    const parsed = new URL(normalizeClientOllamaBaseUrl(raw));
    return isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function isRemoteWebsiteOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return !isLoopbackHost(window.location.hostname);
}

/**
 * When the website is hosted on a public/remote origin and the user points Ollama
 * at localhost/127.0.0.1, the cloud backend cannot reach the user's machine—only
 * the user's browser can call local Ollama directly.
 */
export function shouldUseBrowserDirectOllama(rawUrl?: string | null): boolean {
  return isRemoteWebsiteOrigin() && isLoopbackOllamaUrl(rawUrl);
}

function isEmbeddingOnlyModel(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes('embed') || lower.includes('minilm') || lower.includes('bge-');
}

function hasVisionFamily(families: unknown): boolean {
  if (!Array.isArray(families)) return false;
  return families.some((f) => {
    if (typeof f !== 'string') return false;
    const lower = f.toLowerCase();
    return (
      lower === 'clip' ||
      lower === 'mllama' ||
      lower.includes('vision') ||
      lower.includes('vl')
    );
  });
}

async function checkModelVisionBrowser(
  baseUrl: string,
  modelName: string,
  tagFamilies?: unknown,
): Promise<boolean> {
  if (hasVisionFamily(tagFamilies)) return true;

  try {
    const res = await fetch(`${baseUrl}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelName }),
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as {
        capabilities?: unknown;
        details?: { families?: unknown };
      } | null;
      if (Array.isArray(data?.capabilities)) {
        return data.capabilities.includes('vision') || isVisionCapableOllamaModel(modelName);
      }
      if (hasVisionFamily(data?.details?.families)) {
        return true;
      }
    }
  } catch {
    // Fall back to model name heuristic if /api/show is unavailable
  }

  return isVisionCapableOllamaModel(modelName);
}

function formatBrowserOllamaConnectionError(baseUrl: string, err: unknown): {
  message: string;
  corsBlocked: boolean;
} {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const rawMsg = err instanceof Error ? err.message : String(err);
  const looksLikeFetchBlock =
    err instanceof TypeError ||
    rawMsg.toLowerCase().includes('failed to fetch') ||
    rawMsg.toLowerCase().includes('networkerror') ||
    rawMsg.toLowerCase().includes('load failed');

  if (looksLikeFetchBlock && isRemoteWebsiteOrigin() && isLoopbackOllamaUrl(baseUrl)) {
    return {
      corsBlocked: true,
      message:
        `Could not reach local Ollama at ${baseUrl} from this browser. ` +
        `Make sure Ollama is running and allows this website origin (OLLAMA_ORIGINS="${origin}" or "*").`,
    };
  }

  return {
    corsBlocked: false,
    message: `Cannot reach Ollama at ${baseUrl} (${rawMsg}). Make sure Ollama is running (ollama serve).`,
  };
}

/** Probe Ollama directly from the browser (works for local Ollama even when Noesis is cloud-hosted). */
export async function probeOllamaBrowser(
  rawUrl?: string | null,
): Promise<OllamaBrowserProbeResult> {
  let baseUrl: string;
  try {
    baseUrl = normalizeClientOllamaBaseUrl(rawUrl);
  } catch (err) {
    return {
      available: false,
      baseUrl: rawUrl?.trim() || DEFAULT_OLLAMA_BASE_URL,
      models: [],
      visionModels: [],
      source: 'browser',
      error: err instanceof Error ? err.message : 'Invalid Ollama URL',
    };
  }

  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      const corsBlocked = res.status === 403 && isRemoteWebsiteOrigin();
      return {
        available: false,
        baseUrl,
        models: [],
        visionModels: [],
        source: 'browser',
        corsBlocked,
        error: corsBlocked
          ? `Ollama blocked this browser origin (HTTP 403). Restart Ollama with OLLAMA_ORIGINS="*" (or "${window.location.origin}").`
          : `Ollama responded with HTTP ${res.status}`,
      };
    }

    const payload = (await res.json().catch(() => null)) as {
      models?: Array<{ name?: string; details?: { families?: unknown } }>;
    } | null;
    const rawModels = Array.isArray(payload?.models) ? payload.models : [];
    const models = rawModels
      .map((m) => (typeof m?.name === 'string' ? m.name : ''))
      .filter(Boolean);

    const visionChecks = await Promise.all(
      rawModels.slice(0, 12).map(async (entry) => {
        const name = typeof entry?.name === 'string' ? entry.name : '';
        if (!name) return null;
        const supportsVision = await checkModelVisionBrowser(
          baseUrl,
          name,
          entry?.details?.families,
        );
        return supportsVision ? name : null;
      }),
    );

    return {
      available: true,
      baseUrl,
      models,
      visionModels: visionChecks.filter((name): name is string => !!name),
      source: 'browser',
    };
  } catch (err) {
    const formatted = formatBrowserOllamaConnectionError(baseUrl, err);
    return {
      available: false,
      baseUrl,
      models: [],
      visionModels: [],
      source: 'browser',
      corsBlocked: formatted.corsBlocked,
      error: formatted.message,
    };
  }
}

/**
 * Probe Ollama using the best transport for the current environment:
 * - Remote site + localhost/127.0.0.1 URL -> browser-direct first
 * - Local site or remote tunnel URL -> server probe first, with browser-direct fallback
 */
export async function probeOllamaHybrid(params: {
  baseUrl?: string | null;
  accessToken?: string | null;
}): Promise<OllamaBrowserProbeResult> {
  const targetUrl = params.baseUrl?.trim() || DEFAULT_OLLAMA_BASE_URL;

  if (shouldUseBrowserDirectOllama(targetUrl)) {
    return probeOllamaBrowser(targetUrl);
  }

  try {
    const resp = await fetch(
      apiUrl(`/api/me/ollama/status?baseUrl=${encodeURIComponent(targetUrl)}`),
      {
        headers: params.accessToken ? { Authorization: `Bearer ${params.accessToken}` } : {},
      },
    );
    const data = (await resp.json().catch(() => null)) as {
      available?: boolean;
      baseUrl?: string;
      models?: string[];
      visionModels?: string[];
      error?: string;
    } | null;

    if (resp.ok && data?.available) {
      return {
        available: true,
        baseUrl: data.baseUrl || targetUrl,
        models: Array.isArray(data.models) ? data.models : [],
        visionModels: Array.isArray(data.visionModels) ? data.visionModels : [],
        source: 'server',
      };
    }

    if (isLoopbackOllamaUrl(targetUrl)) {
      const browserProbe = await probeOllamaBrowser(targetUrl);
      if (browserProbe.available) return browserProbe;
    }

    return {
      available: false,
      baseUrl: data?.baseUrl || targetUrl,
      models: Array.isArray(data?.models) ? data.models : [],
      visionModels: Array.isArray(data?.visionModels) ? data.visionModels : [],
      source: 'server',
      error: data?.error || 'Could not reach Ollama',
    };
  } catch (err) {
    if (isLoopbackOllamaUrl(targetUrl)) {
      const browserProbe = await probeOllamaBrowser(targetUrl);
      if (browserProbe.available) return browserProbe;
    }
    return {
      available: false,
      baseUrl: targetUrl,
      models: [],
      visionModels: [],
      source: 'server',
      error: err instanceof Error ? err.message : 'Failed to check Ollama status',
    };
  }
}

export async function resolveOllamaModelBrowser(
  baseUrl: string,
  requestedModel?: string | null,
): Promise<string> {
  if (requestedModel?.trim()) return requestedModel.trim();
  const probe = await probeOllamaBrowser(baseUrl);
  if (probe.available && probe.models.length > 0) {
    const chatModel = probe.models.find((name) => !isEmbeddingOnlyModel(name));
    return chatModel ?? probe.models[0]!;
  }
  return DEFAULT_OLLAMA_MODEL;
}

export async function callOllamaChatBrowser(params: {
  baseUrl?: string | null;
  model?: string | null;
  messages: OllamaChatMessage[];
  signal?: AbortSignal;
}): Promise<{ text: string; model: string }> {
  const baseUrl = normalizeClientOllamaBaseUrl(params.baseUrl);
  const model = await resolveOllamaModelBrowser(baseUrl, params.model);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: params.messages,
        stream: false,
        options: { temperature: 0.2 },
      }),
      signal: params.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new Error(formatBrowserOllamaConnectionError(baseUrl, err).message);
  }

  const payload = (await response.json().catch(() => null)) as {
    error?: string;
    message?: { content?: string };
  } | null;
  if (!response.ok || payload?.error) {
    const errMsg = payload?.error ?? `Ollama request failed (${response.status})`;
    throw new Error(
      errMsg.includes('not found')
        ? `Ollama model "${model}" is not installed. Run: ollama pull ${model}`
        : errMsg,
    );
  }

  return {
    text: String(payload?.message?.content ?? '').trim(),
    model,
  };
}

export async function streamOllamaChatBrowser(params: {
  baseUrl?: string | null;
  model?: string | null;
  messages: OllamaChatMessage[];
  signal?: AbortSignal;
  onModelResolved?: (model: string) => void;
  onToken: (text: string) => void;
}): Promise<string> {
  const baseUrl = normalizeClientOllamaBaseUrl(params.baseUrl);
  const model = await resolveOllamaModelBrowser(baseUrl, params.model);
  params.onModelResolved?.(model);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: params.messages,
        stream: true,
        options: { temperature: 0.2 },
      }),
      signal: params.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new Error(formatBrowserOllamaConnectionError(baseUrl, err).message);
  }

  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    const errMsg = payload?.error ?? `Ollama streaming failed (${response.status})`;
    throw new Error(
      errMsg.includes('not found')
        ? `Ollama model "${model}" is not installed. Run: ollama pull ${model}`
        : errMsg,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      newlineIdx = buffer.indexOf('\n');

      if (!line) continue;
      try {
        const parsed = JSON.parse(line) as {
          error?: string;
          message?: { content?: string };
        };
        if (parsed?.error) {
          throw new Error(String(parsed.error));
        }
        const token = parsed?.message?.content;
        if (typeof token === 'string' && token.length > 0) {
          params.onToken(token);
        }
      } catch (err) {
        if (err instanceof SyntaxError) continue;
        throw err;
      }
    }
  }

  return model;
}
