import type { AiEnginePreference } from '@/lib/preferences';

export interface OllamaProbeSummary {
  available: boolean;
  models: string[];
  visionModels?: string[];
}

export interface OcrCapability {
  supported: boolean;
  supportsPdf: boolean;
  shortReason: string | null;
  disabledReason: string | null;
  activeModelLabel: string | null;
}

function isEmbeddingOnlyOllamaModel(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes('embed') || lower.includes('minilm') || lower.includes('bge-');
}

export function isDedicatedOcrOllamaModel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  if (!lower || isEmbeddingOnlyOllamaModel(lower)) return false;
  return (
    lower.includes('lightonocr') ||
    lower.includes('olmocr') ||
    lower.includes('deepseek-ocr') ||
    lower.includes('paddleocr') ||
    lower.includes('got-ocr') ||
    /(?:^|[-_:/])ocr(?:$|[-_:/0-9])/i.test(lower)
  );
}

export function isVisionCapableOllamaModel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  if (!lower || isEmbeddingOnlyOllamaModel(lower)) return false;

  if (
    isDedicatedOcrOllamaModel(lower) ||
    lower.includes('vision') ||
    lower.includes('llava') ||
    lower.includes('moondream') ||
    lower.includes('minicpm-v') ||
    lower.includes('pixtral') ||
    lower.includes('internvl') ||
    lower.includes('granite-vision') ||
    /(?:^|[-_:/])vl(?:$|[-_:/0-9])/i.test(lower) ||
    /\d+vl(?:$|[:_-])/.test(lower) ||
    lower.startsWith('llama4')
  ) {
    return true;
  }
  if (lower.startsWith('gemma3') && !lower.includes(':1b')) {
    return true;
  }
  if (lower.startsWith('mistral-small3.1') || lower.startsWith('mistral-small3.2')) {
    return true;
  }
  return false;
}

export function resolveActiveOllamaModel(
  configuredModel: string,
  probe?: OllamaProbeSummary | null,
): string | null {
  const explicit = configuredModel.trim();
  if (explicit) return explicit;
  if (probe?.available && probe.models.length > 0) {
    const generalChatModel = probe.models.find(
      (name) => !isEmbeddingOnlyOllamaModel(name) && !isDedicatedOcrOllamaModel(name),
    );
    if (generalChatModel) return generalChatModel;
    const nonEmbed = probe.models.find((name) => !isEmbeddingOnlyOllamaModel(name));
    return nonEmbed ?? probe.models[0] ?? null;
  }
  return null;
}

export function resolveOcrOllamaModel(
  configuredOcrModel: string | undefined,
  configuredChatModel: string,
  probe?: OllamaProbeSummary | null,
): string | null {
  const explicitOcr = configuredOcrModel?.trim();
  if (explicitOcr) return explicitOcr;

  const isVision = (name: string) =>
    probe?.visionModels?.includes(name) || isVisionCapableOllamaModel(name);

  if (probe?.available) {
    const dedicatedOcr =
      probe.visionModels?.find(isDedicatedOcrOllamaModel) ??
      probe.models.find(isDedicatedOcrOllamaModel);
    if (dedicatedOcr) return dedicatedOcr;
  }

  const chatModel = configuredChatModel.trim();
  if (chatModel && isVision(chatModel)) {
    return chatModel;
  }

  if (probe?.available) {
    const anyVision =
      probe.visionModels?.[0] ?? probe.models.find((name) => isVisionCapableOllamaModel(name));
    if (anyVision) return anyVision;
  }

  return resolveActiveOllamaModel(configuredChatModel, probe);
}

export function resolveOcrCapability(params: {
  aiEngine: AiEnginePreference;
  ollamaModel: string;
  ollamaOcrModel?: string;
  webLlmModel: string;
  ollamaStatus?: OllamaProbeSummary | null;
  isCheckingOllama?: boolean;
}): OcrCapability {
  const { aiEngine, ollamaModel, ollamaOcrModel, webLlmModel, ollamaStatus, isCheckingOllama } = params;

  if (aiEngine === 'webllm') {
    const shortModel = webLlmModel.replace(/-q4f16_1-MLC$/i, '');
    return {
      supported: false,
      supportsPdf: false,
      activeModelLabel: shortModel,
      shortReason: `WebLLM (${shortModel}) supports text only.`,
      disabledReason: `Document/image upload not supported by the model (${shortModel}). Switch to Auto, a cloud provider, or an image-capable Ollama model.`,
    };
  }

  if (aiEngine === 'ollama') {
    const activeModel = resolveOcrOllamaModel(ollamaOcrModel, ollamaModel, ollamaStatus);

    if (isCheckingOllama && !ollamaStatus && !activeModel) {
      return {
        supported: false,
        supportsPdf: false,
        activeModelLabel: null,
        shortReason: 'Checking whether your local model supports images...',
        disabledReason: 'Checking whether your active Ollama model supports document or image uploads.',
      };
    }

    const supportsVision = (() => {
      if (!activeModel) return false;
      if (isVisionCapableOllamaModel(activeModel)) return true;
      if (
        ollamaStatus?.available &&
        Array.isArray(ollamaStatus.visionModels) &&
        ollamaStatus.models.includes(activeModel)
      ) {
        return ollamaStatus.visionModels.includes(activeModel);
      }
      return false;
    })();

    if (!supportsVision) {
      const shortReason = activeModel
        ? `Ollama (${activeModel}) supports text only.`
        : 'No image-capable Ollama model detected.';
      const disabledReason = activeModel
        ? `Document/image upload not supported by the model (${activeModel}). Select an OCR/vision model (such as lightonocr, llama3.2-vision, or llava) in Settings or switch AI engine.`
        : 'Document/image upload not supported by the model. Pull an OCR/vision Ollama model (such as lightonocr, llama3.2-vision, or llava) or switch AI engine.';
      return {
        supported: false,
        supportsPdf: false,
        activeModelLabel: activeModel,
        shortReason,
        disabledReason,
      };
    }

    return {
      supported: true,
      supportsPdf: false,
      activeModelLabel: activeModel,
      shortReason: null,
      disabledReason: null,
    };
  }

  if (aiEngine === 'openai') {
    return {
      supported: true,
      supportsPdf: false,
      activeModelLabel: null,
      shortReason: null,
      disabledReason: null,
    };
  }

  return {
    supported: true,
    supportsPdf: true,
    activeModelLabel: null,
    shortReason: null,
    disabledReason: null,
  };
}
