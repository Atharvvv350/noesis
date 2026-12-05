import type { AiEnginePreference } from '@/lib/preferences';

export interface WebChatCapability {
  supported: boolean;
  shortReason: string | null;
  disabledReason: string | null;
}

/**
 * Determine whether the active AI engine supports internet / Web & General chat.
 * Local engines (Ollama and in-browser WebLLM) have no web-browsing capability in Noesis.
 */
export function resolveWebChatCapability(aiEngine: AiEnginePreference): WebChatCapability {
  if (aiEngine === 'webllm') {
    return {
      supported: false,
      shortReason: 'WebLLM runs locally in your browser without internet browsing.',
      disabledReason:
        'Internet chat (Web & General) is disabled because local WebLLM models cannot browse the web. Switch to Auto or a cloud engine to use Web & General.',
    };
  }

  if (aiEngine === 'ollama') {
    return {
      supported: false,
      shortReason: 'Local Ollama models do not support internet browsing.',
      disabledReason:
        'Internet chat (Web & General) is disabled because local Ollama models cannot browse the web. Switch to Auto or a cloud engine to use Web & General.',
    };
  }

  return {
    supported: true,
    shortReason: null,
    disabledReason: null,
  };
}
