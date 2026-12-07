export type ThemePreference = 'light' | 'dark' | 'system';
export type EditorFontPreference = 'serif' | 'sans' | 'mono';
export type AiEnginePreference = 'auto' | 'gemini' | 'openai' | 'claude' | 'ollama' | 'webllm';
export type AutoRoutingMode = 'smart_hybrid' | 'cloud_first';

const THEME_KEY = 'noesis_theme';
const FONT_KEY = 'noesis_editor_font';
const AUTOSAVE_KEY = 'noesis_autosave_ms';
const AI_ENGINE_KEY = 'noesis_ai_engine';
const AUTO_ROUTING_MODE_KEY = 'noesis_auto_routing_mode';
const OLLAMA_URL_KEY = 'noesis_ollama_url';
const OLLAMA_MODEL_KEY = 'noesis_ollama_model';
const OLLAMA_OCR_MODEL_KEY = 'noesis_ollama_ocr_model';
const WEBLLM_MODEL_KEY = 'noesis_webllm_model';

export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
export const DEFAULT_WEBLLM_MODEL = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';

export interface WebLlmModelOption {
  id: string;
  label: string;
  vramMb: number;
  vramLabel: string;
  downloadSizeLabel: string;
  recommendedRamLabel: string;
  resourceNote: string;
}

export const WEBLLM_MODEL_OPTIONS: WebLlmModelOption[] = [
  {
    id: 'gemma3-1b-it-q4f16_1-MLC',
    label: 'Gemma 3 1B Instruct (Fastest / Ultra-light)',
    vramMb: 711,
    vramLabel: '~0.7 GB VRAM',
    downloadSizeLabel: '~600 MB',
    recommendedRamLabel: '4+ GB RAM',
    resourceNote: 'WebGPU browser (Chrome/Edge desktop) · Lightest GPU & memory load',
  },
  {
    id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    label: 'Llama 3.2 1B Instruct (Very light)',
    vramMb: 879,
    vramLabel: '~0.9 GB VRAM',
    downloadSizeLabel: '~700 MB',
    recommendedRamLabel: '4+ GB RAM',
    resourceNote: 'WebGPU browser (Chrome/Edge desktop) · Suitable for integrated GPUs',
  },
  {
    id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 1.5B Instruct (Recommended)',
    vramMb: 1630,
    vramLabel: '~1.6 GB VRAM',
    downloadSizeLabel: '~1.0 GB',
    recommendedRamLabel: '6+ GB RAM',
    resourceNote: 'WebGPU browser with 2+ GB GPU memory · Balanced speed & quality',
  },
  {
    id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC',
    label: 'Llama 3.2 3B Instruct (Balanced)',
    vramMb: 2264,
    vramLabel: '~2.3 GB VRAM',
    downloadSizeLabel: '~1.9 GB',
    recommendedRamLabel: '8+ GB RAM',
    resourceNote: 'WebGPU browser with 3+ GB GPU memory · Moderate GPU load',
  },
  {
    id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 3B Instruct (Stronger RAG)',
    vramMb: 2505,
    vramLabel: '~2.5 GB VRAM',
    downloadSizeLabel: '~2.0 GB',
    recommendedRamLabel: '8+ GB RAM',
    resourceNote: 'WebGPU browser with 3+ GB GPU memory · Moderate GPU load',
  },
  {
    id: 'Phi-4-mini-instruct-q4f16_1-MLC',
    label: 'Phi-4 Mini Instruct (Reasoning)',
    vramMb: 3438,
    vramLabel: '~3.4 GB VRAM',
    downloadSizeLabel: '~2.3 GB',
    recommendedRamLabel: '12+ GB RAM',
    resourceNote: 'WebGPU GPU with 4+ GB dedicated/unified VRAM recommended',
  },
  {
    id: 'Qwen2.5-7B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 7B Instruct (High quality)',
    vramMb: 5107,
    vramLabel: '~5.1 GB VRAM',
    downloadSizeLabel: '~4.3 GB',
    recommendedRamLabel: '16+ GB RAM',
    resourceNote: 'High-end GPU with 6+ GB VRAM required · Heavy memory & battery use',
  },
];

export function getWebLlmModelOption(modelId: string): WebLlmModelOption {
  return (
    WEBLLM_MODEL_OPTIONS.find((opt) => opt.id === modelId) ?? {
      id: modelId,
      label: modelId,
      vramMb: 1630,
      vramLabel: '~1.6+ GB VRAM',
      downloadSizeLabel: '~1+ GB',
      recommendedRamLabel: '8+ GB RAM',
      resourceNote: 'Requires a WebGPU-capable browser and free disk cache space',
    }
  );
}

export function getThemePreference(): ThemePreference {
  const val = localStorage.getItem(THEME_KEY);
  return val === 'dark' || val === 'light' || val === 'system' ? val : 'light';
}

export function applyThemePreference(theme: ThemePreference): void {
  localStorage.setItem(THEME_KEY, theme);
  const root = document.documentElement;
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const shouldDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', shouldDark);
}

export function initTheme(): void {
  applyThemePreference(getThemePreference());
}

export function getEditorFontPreference(): EditorFontPreference {
  const val = localStorage.getItem(FONT_KEY);
  return val === 'serif' || val === 'sans' || val === 'mono' ? val : 'serif';
}

export function setEditorFontPreference(font: EditorFontPreference): void {
  localStorage.setItem(FONT_KEY, font);
}

export function getAutoSaveDelayMs(): number {
  const raw = localStorage.getItem(AUTOSAVE_KEY);
  if (raw === '0') return 0;
  if (raw === '2000') return 2000;
  return 1000;
}

export function setAutoSaveDelayMs(ms: number): void {
  localStorage.setItem(AUTOSAVE_KEY, String(ms));
}

export function getLocalAiEnginePreference(): AiEnginePreference | null {
  const val = localStorage.getItem(AI_ENGINE_KEY);
  if (
    val === 'auto' ||
    val === 'gemini' ||
    val === 'openai' ||
    val === 'claude' ||
    val === 'ollama' ||
    val === 'webllm'
  ) {
    return val;
  }
  return null;
}

export function setLocalAiEnginePreference(engine: AiEnginePreference): void {
  localStorage.setItem(AI_ENGINE_KEY, engine);
}

export function getAutoRoutingMode(): AutoRoutingMode {
  return localStorage.getItem(AUTO_ROUTING_MODE_KEY) === 'cloud_first'
    ? 'cloud_first'
    : 'smart_hybrid';
}

export function setAutoRoutingMode(mode: AutoRoutingMode): void {
  localStorage.setItem(AUTO_ROUTING_MODE_KEY, mode);
}

export function getOllamaBaseUrl(): string {
  return localStorage.getItem(OLLAMA_URL_KEY)?.trim() || DEFAULT_OLLAMA_BASE_URL;
}

export function setOllamaBaseUrl(url: string): void {
  const trimmed = url.trim();
  if (trimmed) {
    localStorage.setItem(OLLAMA_URL_KEY, trimmed);
  } else {
    localStorage.removeItem(OLLAMA_URL_KEY);
  }
}

export function getOllamaModel(): string {
  return localStorage.getItem(OLLAMA_MODEL_KEY)?.trim() || '';
}

export function setOllamaModel(model: string): void {
  const trimmed = model.trim();
  if (trimmed) {
    localStorage.setItem(OLLAMA_MODEL_KEY, trimmed);
  } else {
    localStorage.removeItem(OLLAMA_MODEL_KEY);
  }
}

export function getOllamaOcrModel(): string {
  return localStorage.getItem(OLLAMA_OCR_MODEL_KEY)?.trim() || '';
}

export function setOllamaOcrModel(model: string): void {
  const trimmed = model.trim();
  if (trimmed) {
    localStorage.setItem(OLLAMA_OCR_MODEL_KEY, trimmed);
  } else {
    localStorage.removeItem(OLLAMA_OCR_MODEL_KEY);
  }
}

export function getWebLlmModel(): string {
  return localStorage.getItem(WEBLLM_MODEL_KEY)?.trim() || DEFAULT_WEBLLM_MODEL;
}

export function setWebLlmModel(modelId: string): void {
  const trimmed = modelId.trim();
  localStorage.setItem(WEBLLM_MODEL_KEY, trimmed || DEFAULT_WEBLLM_MODEL);
}
