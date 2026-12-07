import type { AiActionType } from '@workspace/api-client-react';
import type { AiEnginePreference, AutoRoutingMode } from '@/lib/preferences';
import { isWebGpuSupported, isWebLlmModelCachedOrLoaded } from '@/lib/webllm';

export type TaskIntensity = 'low' | 'high';

const HEAVY_PROMPT_PATTERN =
  /\b(compare|contrast|across all|all notes|analyze|analyse|synthesize|synthesise|comprehensive|in depth|step[- ]by[- ]step|explain thoroughly|architecture|prove|derive|critique|evaluate|research|multi[- ]note)\b/i;

/**
 * Classify editor AI actions as low- or high-intensity so Auto Smart Hybrid
 * can route lightweight edits locally while reserving cloud APIs for heavy tasks.
 */
export function assessAiActionIntensity(params: {
  action: AiActionType;
  textLength: number;
  customPrompt?: string;
}): TaskIntensity {
  const { action, textLength, customPrompt } = params;

  if (action === 'expand') return 'high';
  if (customPrompt && HEAVY_PROMPT_PATTERN.test(customPrompt)) return 'high';

  switch (action) {
    case 'fix_grammar':
      return textLength <= 3_500 ? 'low' : 'high';
    case 'extract_tasks':
      return textLength <= 3_000 ? 'low' : 'high';
    case 'summarize':
      return textLength <= 2_500 ? 'low' : 'high';
    case 'improve':
      return textLength <= 2_200 ? 'low' : 'high';
    case 'custom':
      return textLength <= 2_000 ? 'low' : 'high';
    default:
      return 'high';
  }
}

/**
 * Classify notebook chat prompts as low- or high-intensity.
 * Web & General chat is always high-intensity (requires cloud search grounding).
 */
export function assessChatIntensity(params: {
  message: string;
  mode: 'notebook' | 'web';
  historyCount: number;
}): TaskIntensity {
  if (params.mode === 'web') return 'high';

  const trimmed = params.message.trim();
  if (trimmed.length > 280) return 'high';
  if (params.historyCount > 4) return 'high';
  if (HEAVY_PROMPT_PATTERN.test(trimmed)) return 'high';

  return 'low';
}

/**
 * Under Auto Smart Hybrid, prefer running low-intensity tasks via an already-cached
 * in-browser WebLLM model only when local Ollama is known to be unavailable, so we never
 * trigger an unexpected multi-GB model download in Auto mode.
 */
export async function shouldUseCachedWebLlmInAutoMode(params: {
  activeEngine: AiEnginePreference;
  routingMode: AutoRoutingMode;
  intensity: TaskIntensity;
  ollamaAvailable: boolean | undefined;
  webLlmModelId: string;
}): Promise<boolean> {
  if (params.activeEngine !== 'auto') return false;
  if (params.routingMode !== 'smart_hybrid') return false;
  if (params.intensity !== 'low') return false;
  if (params.ollamaAvailable !== false) return false;
  if (!isWebGpuSupported()) return false;

  return isWebLlmModelCachedOrLoaded(params.webLlmModelId);
}

const AI_PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  ollama: 'Ollama',
  webllm: 'WebLLM',
  gemini: 'Gemini',
  claude: 'Claude',
  openai: 'OpenAI',
};

/** Format an AI engine and specific model name as a concise attribution label. */
export function formatAiProviderLabel(
  provider?: string | null,
  model?: string | null,
): string | null {
  const cleanProvider = provider?.trim().toLowerCase();
  if (!cleanProvider) return null;

  const engineLabel = AI_PROVIDER_DISPLAY_NAMES[cleanProvider];
  if (!engineLabel) return null;

  const cleanModel = model?.trim();
  if (!cleanModel) return engineLabel;

  const displayModel =
    cleanProvider === 'webllm'
      ? cleanModel.replace(/-q\d+f\d+_\d+-MLC$/i, '')
      : cleanModel;

  return displayModel ? `${engineLabel} · ${displayModel}` : engineLabel;
}
