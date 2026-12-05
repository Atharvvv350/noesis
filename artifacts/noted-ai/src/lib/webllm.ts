import type { InitProgressReport, MLCEngineInterface } from '@mlc-ai/web-llm';
import { DEFAULT_WEBLLM_MODEL, WEBLLM_MODEL_OPTIONS } from './preferences';

export type WebLlmStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface WebLlmState {
  status: WebLlmStatus;
  modelId: string | null;
  progress: number;
  progressText: string;
  error: string | null;
}

type WebLlmMessage = { role: 'system' | 'user' | 'assistant'; content: string };

const WEBLLM_CONTEXT_WINDOW_TOKENS = 2048;
const WEBLLM_MAX_OUTPUT_TOKENS = 768;
const WEBLLM_MAX_PROMPT_CHARS = 4800;
const WEBLLM_FIRST_TOKEN_TIMEOUT_MS = 90_000;
const WEBLLM_CHUNK_TIMEOUT_MS = 45_000;

let state: WebLlmState = {
  status: 'idle',
  modelId: null,
  progress: 0,
  progressText: '',
  error: null,
};

let engineInstance: MLCEngineInterface | null = null;
let workerInstance: Worker | null = null;
let loadingPromise: Promise<MLCEngineInterface> | null = null;
let activeDownloadController: AbortController | null = null;
let activeDownloadModelId: string | null = null;
let activeCrashRejector: ((err: Error) => void) | null = null;
const listeners = new Set<(next: WebLlmState) => void>();

function setState(patch: Partial<WebLlmState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener(state);
  }
}

export function getWebLlmState(): WebLlmState {
  return state;
}

export function subscribeWebLlmState(listener: (next: WebLlmState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

export function isWebGpuSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

/**
 * Returns true if the requested WebLLM model is already loaded in memory,
 * currently downloading, or already stored in the browser's WebLLM cache.
 */
export async function isWebLlmModelCachedOrLoaded(requestedModelId?: string): Promise<boolean> {
  const modelId = requestedModelId?.trim() || DEFAULT_WEBLLM_MODEL;
  if (
    (engineInstance && state.status === 'ready' && state.modelId === modelId) ||
    (loadingPromise && state.modelId === modelId)
  ) {
    return true;
  }

  try {
    const { hasModelInCache } = await import('@mlc-ai/web-llm');
    return await hasModelInCache(modelId);
  } catch {
    return false;
  }
}

async function hasAnyWebLlmBrowserCache(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const keys = await caches.keys();
    return keys.some((key) => key.startsWith('webllm/'));
  } catch {
    return false;
  }
}

/**
 * List all known WebLLM model IDs currently stored in the browser cache.
 * Avoids importing the @mlc-ai/web-llm bundle if no webllm cache entries exist.
 */
export async function listCachedWebLlmModels(): Promise<string[]> {
  const hasCache = await hasAnyWebLlmBrowserCache();
  if (!hasCache && !(engineInstance && state.status === 'ready')) {
    return [];
  }

  try {
    const { hasModelInCache } = await import('@mlc-ai/web-llm');
    const results = await Promise.all(
      WEBLLM_MODEL_OPTIONS.map(async (opt) => {
        try {
          const cached = await hasModelInCache(opt.id);
          return cached ? opt.id : null;
        } catch {
          return null;
        }
      }),
    );
    return results.filter((id): id is string => !!id);
  } catch {
    return [];
  }
}

async function purgeModelCacheEntries(modelId: string): Promise<void> {
  try {
    const { prebuiltAppConfig, deleteModelAllInfoInCache } = await import('@mlc-ai/web-llm');
    const record = prebuiltAppConfig.model_list.find((m) => m.model_id === modelId);

    if (typeof caches !== 'undefined' && record) {
      const normalizedModelPrefix = record.model.replace(/\/+$/, '');
      const cacheNames = ['webllm/model', 'webllm/config', 'webllm/wasm'];

      await Promise.all(
        cacheNames.map(async (cacheName) => {
          const exists = await caches.has(cacheName).catch(() => false);
          if (!exists) return;
          const cache = await caches.open(cacheName);
          const keys = await cache.keys();
          await Promise.all(
            keys.map(async (req) => {
              const url = req.url;
              const matchesModel =
                url.startsWith(normalizedModelPrefix) ||
                (record.model_lib ? url === record.model_lib : false);
              if (matchesModel) {
                await cache.delete(req);
              }
            }),
          );
        }),
      );
    }

    // Only call library delete when tensor-cache metadata exists locally so it never fetches
    const hasMeta =
      typeof caches !== 'undefined' &&
      record &&
      (await caches
        .open('webllm/model')
        .then((c) => c.keys())
        .then((keys) => keys.some((k) => k.url.startsWith(record.model.replace(/\/+$/, ''))))
        .catch(() => false));
    if (hasMeta) {
      await deleteModelAllInfoInCache(modelId).catch(() => undefined);
    }
  } catch {
    // Best-effort cleanup
  }
}

/**
 * Delete a single downloaded WebLLM model (weights, tokenizer, config, WASM) from browser storage.
 * Unloads the active engine first if that model is currently loaded in GPU memory.
 */
export async function deleteCachedWebLlmModel(modelId: string): Promise<void> {
  if (state.modelId === modelId) {
    await unloadWebLlmEngine();
  }

  await purgeModelCacheEntries(modelId);
}

/**
 * Abort an active WebLLM model download, terminate the worker, and remove all
 * partially downloaded files for that model from browser storage.
 */
export async function cancelWebLlmDownload(): Promise<boolean> {
  const targetModelId = activeDownloadModelId ?? (state.status === 'loading' ? state.modelId : null);
  const controller = activeDownloadController;
  if (!controller && state.status !== 'loading' && !loadingPromise) {
    return false;
  }

  activeDownloadController = null;
  activeDownloadModelId = null;
  controller?.abort();
  terminateWorkerImmediate();

  if (targetModelId) {
    await purgeModelCacheEntries(targetModelId);
  }

  setState({
    status: 'idle',
    modelId: null,
    progress: 0,
    progressText: '',
    error: null,
  });
  return true;
}

/**
 * Delete all downloaded WebLLM models and clear WebLLM CacheStorage buckets.
 */
export async function clearAllCachedWebLlmModels(): Promise<void> {
  await unloadWebLlmEngine();

  const cachedIds = await listCachedWebLlmModels();
  if (cachedIds.length > 0) {
    const { deleteModelAllInfoInCache } = await import('@mlc-ai/web-llm');
    await Promise.all(cachedIds.map((id) => deleteModelAllInfoInCache(id).catch(() => undefined)));
  }

  if (typeof caches !== 'undefined') {
    const keys = await caches.keys().catch(() => [] as string[]);
    await Promise.all(
      keys
        .filter((key) => key.startsWith('webllm/'))
        .map((key) => caches.delete(key).catch(() => false)),
    );
  }
}

function toErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (typeof err === 'string' && err.trim()) return err.trim();
  return fallback;
}

function normalizeWebLlmError(err: unknown, fallback: string): Error {
  if (err instanceof DOMException && err.name === 'AbortError') return err;
  const raw = toErrorMessage(err, fallback);
  const lower = raw.toLowerCase();

  if (lower.includes('devicelost') || lower.includes('device was lost')) {
    return new Error(
      'Your browser GPU ran out of memory or reset while running the model. Try a smaller WebLLM model (like Gemma 3 1B or Llama 3.2 1B) or switch to Auto / Ollama.',
    );
  }
  if (lower.includes('contextwindowsizeexceeded')) {
    return new Error(
      'The note context was too large for the browser model window. Try asking about a specific note or switching to Auto / Ollama.',
    );
  }
  if (lower.includes('shaderf16') || lower.includes('shader-f16')) {
    return new Error(
      'This GPU does not support WebGPU float16 shaders required by WebLLM. Switch to Ollama (Local) or Auto.',
    );
  }
  if (lower.includes('webgpu')) {
    return new Error(raw);
  }
  return err instanceof Error ? err : new Error(raw);
}

function shouldResetEngineAfterError(err: Error): boolean {
  const lower = err.message.toLowerCase();
  return (
    lower.includes('gpu') ||
    lower.includes('device') ||
    lower.includes('worker') ||
    lower.includes('not loaded') ||
    lower.includes('timed out') ||
    lower.includes('internalerror')
  );
}

function terminateWorkerImmediate() {
  const prevEngine = engineInstance;
  const prevWorker = workerInstance;
  engineInstance = null;
  workerInstance = null;
  loadingPromise = null;

  if (prevEngine) {
    void Promise.race([
      prevEngine.unload().catch(() => undefined),
      new Promise((resolve) => window.setTimeout(resolve, 350)),
    ]).finally(() => {
      prevWorker?.terminate();
    });
  } else {
    prevWorker?.terminate();
  }
}

function attachWorkerCrashListeners(worker: Worker) {
  worker.onerror = (event) => {
    if (workerInstance !== worker) return;
    const msg = event.message?.trim() || 'WebLLM background worker crashed.';
    const crashErr = new Error(msg);
    terminateWorkerImmediate();
    setState({ status: 'error', error: msg, progressText: '' });
    activeCrashRejector?.(crashErr);
  };
  worker.onmessageerror = () => {
    if (workerInstance !== worker) return;
    const crashErr = new Error('WebLLM background worker failed to exchange messages.');
    terminateWorkerImmediate();
    setState({ status: 'error', error: crashErr.message, progressText: '' });
    activeCrashRejector?.(crashErr);
  };
}

function raceWithAbortAndTimeout<T>(
  promise: Promise<T>,
  options: {
    signal?: AbortSignal;
    timeoutMs: number;
    timeoutMessage: string;
    onAbort?: () => void;
    onTimeout?: () => void;
  },
): Promise<T> {
  if (options.signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const prevCrashRejector = activeCrashRejector;

    const cleanup = () => {
      window.clearTimeout(timer);
      options.signal?.removeEventListener('abort', handleAbort);
      if (activeCrashRejector === handleCrash) {
        activeCrashRejector = prevCrashRejector;
      }
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const handleAbort = () => {
      options.onAbort?.();
      finishReject(new DOMException('Aborted', 'AbortError'));
    };

    const handleCrash = (err: Error) => {
      finishReject(err);
    };

    const timer = window.setTimeout(() => {
      options.onTimeout?.();
      finishReject(new Error(options.timeoutMessage));
    }, options.timeoutMs);

    activeCrashRejector = handleCrash;
    options.signal?.addEventListener('abort', handleAbort, { once: true });

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (err) => {
        finishReject(err);
      },
    );
  });
}

function compactMessagesForWebLlm(messages: WebLlmMessage[]): WebLlmMessage[] {
  if (messages.length === 0) return [];

  const systemMsg = messages.find((m) => m.role === 'system');
  const lastMsg = messages[messages.length - 1]!;
  const historyMsgs = messages.slice(systemMsg ? 1 : 0, messages.length - 1);

  const userBudget = Math.min(lastMsg.content.length, 1600);
  const trimmedUser: WebLlmMessage = {
    ...lastMsg,
    content: lastMsg.content.slice(0, userBudget),
  };

  let remainingBudget = Math.max(800, WEBLLM_MAX_PROMPT_CHARS - trimmedUser.content.length);

  // Keep up to the 2 most recent history turns within a tight budget
  const keptHistory: WebLlmMessage[] = [];
  for (let i = historyMsgs.length - 1; i >= 0 && keptHistory.length < 2; i -= 1) {
    const turn = historyMsgs[i]!;
    const slice = turn.content.slice(0, 500);
    if (remainingBudget - slice.length < 1800) break;
    keptHistory.unshift({ ...turn, content: slice });
    remainingBudget -= slice.length;
  }

  const result: WebLlmMessage[] = [];
  if (systemMsg) {
    result.push({
      ...systemMsg,
      content: systemMsg.content.slice(0, Math.max(800, remainingBudget)),
    });
  }
  result.push(...keptHistory, trimmedUser);
  return result;
}

/**
 * Initialize or reuse the singleton WebLLM worker engine for the chosen model.
 * Dynamically imports @mlc-ai/web-llm so non-WebLLM users pay zero bundle overhead.
 */
export async function ensureWebLlmEngine(
  requestedModelId?: string,
  signal?: AbortSignal,
): Promise<MLCEngineInterface> {
  const modelId = requestedModelId?.trim() || DEFAULT_WEBLLM_MODEL;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (!isWebGpuSupported()) {
    const msg =
      'WebGPU is not supported in this browser. Try Chrome/Edge on desktop, or switch to Ollama (Local).';
    setState({ status: 'error', error: msg });
    throw new Error(msg);
  }

  if (engineInstance && state.status === 'ready' && state.modelId === modelId) {
    return engineInstance;
  }

  if (loadingPromise) {
    const existing = await raceWithAbortAndTimeout(loadingPromise, {
      signal,
      timeoutMs: 180_000,
      timeoutMessage: 'Timed out waiting for the browser model to finish loading.',
    });
    if (state.modelId === modelId && engineInstance) {
      return existing;
    }
  }

  const runInit = async (initSignal: AbortSignal): Promise<MLCEngineInterface> => {
    setState({
      status: 'loading',
      modelId,
      progress: 0,
      progressText: `Preparing ${modelId}...`,
      error: null,
    });

    try {
      const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
      if (initSignal.aborted) {
        throw new DOMException('Model download cancelled', 'AbortError');
      }

      const onProgress = (report: InitProgressReport) => {
        if (initSignal.aborted) return;
        setState({
          status: 'loading',
          modelId,
          progress: typeof report.progress === 'number' ? report.progress : 0,
          progressText: report.text || `Loading ${modelId}...`,
          error: null,
        });
      };

      terminateWorkerImmediate();

      const worker = new Worker(new URL('./webllm.worker.ts', import.meta.url), {
        type: 'module',
      });
      attachWorkerCrashListeners(worker);
      workerInstance = worker;

      const engine = await CreateWebWorkerMLCEngine(
        worker,
        modelId,
        { initProgressCallback: onProgress },
        { context_window_size: WEBLLM_CONTEXT_WINDOW_TOKENS, sliding_window_size: -1 },
      );

      if (initSignal.aborted) {
        terminateWorkerImmediate();
        throw new DOMException('Model download cancelled', 'AbortError');
      }

      engineInstance = engine;
      setState({
        status: 'ready',
        modelId,
        progress: 1,
        progressText: `${modelId} ready`,
        error: null,
      });

      // Yield briefly so the browser paints the ready state before heavy GPU prefill runs
      await new Promise((resolve) => window.setTimeout(resolve, 60));
      return engine;
    } catch (err) {
      if (initSignal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        terminateWorkerImmediate();
        setState({
          status: 'idle',
          modelId: null,
          progress: 0,
          progressText: '',
          error: null,
        });
        throw new DOMException('Model download cancelled', 'AbortError');
      }
      const normalized = normalizeWebLlmError(err, 'Failed to initialize WebLLM engine');
      terminateWorkerImmediate();
      setState({
        status: 'error',
        error: normalized.message,
      });
      throw normalized;
    } finally {
      if (activeDownloadController?.signal === initSignal) {
        activeDownloadController = null;
        activeDownloadModelId = null;
      }
      loadingPromise = null;
    }
  };

  const downloadController = new AbortController();
  activeDownloadController = downloadController;
  activeDownloadModelId = modelId;

  const combinedController = new AbortController();
  const forwardAbort = () => combinedController.abort();
  downloadController.signal.addEventListener('abort', forwardAbort, { once: true });
  signal?.addEventListener('abort', forwardAbort, { once: true });

  loadingPromise = runInit(downloadController.signal);
  try {
    return await raceWithAbortAndTimeout(loadingPromise, {
      signal: combinedController.signal,
      timeoutMs: 180_000,
      timeoutMessage: 'Timed out loading the browser model.',
    });
  } finally {
    downloadController.signal.removeEventListener('abort', forwardAbort);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

export async function unloadWebLlmEngine(): Promise<void> {
  terminateWorkerImmediate();
  setState({
    status: 'idle',
    modelId: null,
    progress: 0,
    progressText: '',
    error: null,
  });
}

export async function streamWebLlmChat(params: {
  modelId?: string;
  messages: WebLlmMessage[];
  signal?: AbortSignal;
  onToken: (text: string) => void;
}): Promise<void> {
  if (params.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const engine = await ensureWebLlmEngine(params.modelId, params.signal);

  if (params.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const compactedMessages = compactMessagesForWebLlm(params.messages);
  let aborted = false;
  let emittedAnyText = false;

  const abortGeneration = () => {
    aborted = true;
    try {
      engine.interruptGenerate();
    } catch {
      // Ignore interrupt errors
    }
  };

  try {
    const stream = await raceWithAbortAndTimeout(
      engine.chat.completions.create({
        messages: compactedMessages,
        stream: true,
        temperature: 0.3,
        max_tokens: WEBLLM_MAX_OUTPUT_TOKENS,
      }),
      {
        signal: params.signal,
        timeoutMs: WEBLLM_FIRST_TOKEN_TIMEOUT_MS,
        timeoutMessage:
          'The browser model took too long to start responding. Try a smaller WebLLM model or switch to Auto / Ollama.',
        onAbort: abortGeneration,
        onTimeout: () => {
          terminateWorkerImmediate();
          setState({ status: 'error', error: 'Model timed out while preparing response.' });
        },
      },
    );

    const iterator = stream[Symbol.asyncIterator]();
    let isFirstChunk = true;

    while (true) {
      if (aborted || params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const step = await raceWithAbortAndTimeout(iterator.next(), {
        signal: params.signal,
        timeoutMs: isFirstChunk ? WEBLLM_FIRST_TOKEN_TIMEOUT_MS : WEBLLM_CHUNK_TIMEOUT_MS,
        timeoutMessage: isFirstChunk
          ? 'The browser model stalled before producing a response. Try a lighter model or switch to Auto / Ollama.'
          : 'The browser model stalled mid-response. Please retry or switch engines.',
        onAbort: () => {
          abortGeneration();
          const returnPromise = iterator.return?.().catch(() => undefined);
          if (isFirstChunk) {
            // Prefill in WebLLM cannot be interrupted mid-batch; reset if worker stays wedged
            window.setTimeout(() => {
              if (!emittedAnyText && workerInstance) {
                terminateWorkerImmediate();
                setState({ status: 'idle', modelId: null, progress: 0, progressText: '', error: null });
              }
            }, 1500);
          }
          void returnPromise;
        },
        onTimeout: () => {
          terminateWorkerImmediate();
          setState({ status: 'error', error: 'Browser model stalled during generation.' });
        },
      });

      isFirstChunk = false;
      if (step.done) break;

      const delta = step.value?.choices?.[0]?.delta?.content;
      if (delta) {
        emittedAnyText = true;
        params.onToken(delta);
      }
    }

    if (!emittedAnyText && !aborted) {
      throw new Error(
        'The browser model finished without generating a reply. Try rephrasing or selecting a different model.',
      );
    }
  } catch (err) {
    const normalized = normalizeWebLlmError(err, 'WebLLM chat generation failed');
    if (normalized instanceof DOMException && normalized.name === 'AbortError') {
      throw normalized;
    }
    if (shouldResetEngineAfterError(normalized)) {
      terminateWorkerImmediate();
      setState({ status: 'error', error: normalized.message });
    }
    throw normalized;
  }
}

export async function runWebLlmAiAction(params: {
  modelId?: string;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
}): Promise<string> {
  if (params.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const engine = await ensureWebLlmEngine(params.modelId, params.signal);
  const messages = compactMessagesForWebLlm([
    { role: 'system', content: params.systemPrompt },
    { role: 'user', content: params.userPrompt },
  ]);

  try {
    const response = await raceWithAbortAndTimeout(
      engine.chat.completions.create({
        messages,
        stream: false,
        temperature: 0.2,
        max_tokens: WEBLLM_MAX_OUTPUT_TOKENS,
      }),
      {
        signal: params.signal,
        timeoutMs: WEBLLM_FIRST_TOKEN_TIMEOUT_MS,
        timeoutMessage:
          'The browser model timed out while running this AI action. Try shorter text or switch engines.',
        onAbort: () => {
          try {
            engine.interruptGenerate();
          } catch {
            // Ignore interrupt errors
          }
        },
        onTimeout: () => {
          terminateWorkerImmediate();
          setState({ status: 'error', error: 'Browser model timed out.' });
        },
      },
    );
    const result = (response.choices[0]?.message?.content ?? '').trim();
    if (!result) {
      throw new Error('The browser model returned an empty response. Try again or switch engines.');
    }
    return result;
  } catch (err) {
    const normalized = normalizeWebLlmError(err, 'WebLLM AI action failed');
    if (normalized instanceof DOMException && normalized.name === 'AbortError') {
      throw normalized;
    }
    if (shouldResetEngineAfterError(normalized)) {
      terminateWorkerImmediate();
      setState({ status: 'error', error: normalized.message });
    }
    throw normalized;
  }
}
