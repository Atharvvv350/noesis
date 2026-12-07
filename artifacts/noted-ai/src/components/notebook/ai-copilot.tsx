import { memo, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Link } from 'wouter';
import type { WebChatCapability } from '@/lib/ai-capabilities';
import { formatAiProviderLabel } from '@/lib/ai-routing';
import { MarkdownMessage } from '@/lib/markdown';
import type { AiEnginePreference } from '@/lib/preferences';
import type { WebLlmState } from '@/lib/webllm';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { toast } from 'sonner';
import {
  AlertCircle,
  BookOpen,
  BookOpenText,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  FilePlus2,
  Globe,
  HardDrive,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';

export type ChatRole = 'user' | 'assistant';
export type ChatMode = 'notebook' | 'web';
export type ChatErrorKind = 'byok' | 'rate_limit' | 'network' | 'auth' | 'timeout' | 'server';

export interface NoteCitation {
  note_id: string;
  title: string;
  similarity: number;
}

export interface WebCitation {
  title: string;
  url: string;
}

export interface ChatMessage {
  id?: string;
  role: ChatRole;
  content: string;
  mode?: ChatMode;
  provider?: string;
  model?: string;
  citations?: NoteCitation[];
  webCitations?: WebCitation[];
  isError?: boolean;
  errorKind?: ChatErrorKind;
  retryPrompt?: string;
}

interface AiCopilotPanelProps {
  mode: ChatMode;
  aiEngine: AiEnginePreference;
  webChatCapability?: WebChatCapability;
  webLlmState?: WebLlmState;
  messages: ChatMessage[];
  chatInput: string;
  isSending: boolean;
  cooldownSeconds?: number;
  hasSelectedNote: boolean;
  isMobileSheet?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  onModeChange: (mode: ChatMode) => void;
  onAiEngineChange: (engine: AiEnginePreference) => void;
  onInputChange: (value: string) => void;
  onSendMessage: (prompt: string) => void;
  onStopGeneration: () => void;
  onClearChat: () => void;
  onOpenSettings: () => void;
  onInsertIntoNote: (content: string) => void;
  onSelectCitationNote: (noteId: string) => void;
  onCancelWebLlmDownload?: () => void;
}

const CHAT_ERROR_TITLES: Record<ChatErrorKind, string> = {
  rate_limit: 'AI quota or rate limit reached',
  byok: 'AI provider key needed',
  network: 'Connection interrupted',
  auth: 'Session expired',
  timeout: 'AI response timed out',
  server: 'AI service unavailable',
};

const NOTEBOOK_PROMPTS = [
  'Summarize the key ideas in this notebook.',
  'Extract doubts and questions I should review.',
  'List concrete action items from the notes.',
];

const WEB_PROMPTS = [
  'Explain this topic in simple terms with examples.',
  'Find recent context and background on my question.',
  'Compare pros, cons, and best practices.',
];

export const AiCopilotPanel = memo(function AiCopilotPanel({
  mode,
  aiEngine,
  webChatCapability,
  webLlmState,
  messages,
  chatInput,
  isSending,
  cooldownSeconds = 0,
  hasSelectedNote,
  isMobileSheet = false,
  inputRef,
  onModeChange,
  onAiEngineChange,
  onInputChange,
  onSendMessage,
  onStopGeneration,
  onClearChat,
  onOpenSettings,
  onInsertIntoNote,
  onSelectCitationNote,
  onCancelWebLlmDownload,
}: AiCopilotPanelProps) {
  const webChatSupported = webChatCapability?.supported ?? true;
  const effectiveMode: ChatMode = webChatSupported ? mode : 'notebook';
  const isCoolingDown = cooldownSeconds > 0;
  const webDisabledHintId = useId();
  const quickPrompts = effectiveMode === 'notebook' ? NOTEBOOK_PROMPTS : WEB_PROMPTS;
  const isFreshThread = messages.length <= 1;
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [liveStatusAnnouncement, setLiveStatusAnnouncement] = useState('');
  const [copiedMessageKey, setCopiedMessageKey] = useState<string | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevSendingRef = useRef(isSending);

  // Track whether user has scrolled up so streaming never hijacks reading position
  useEffect(() => {
    const root = scrollContainerRef.current;
    const viewport = root?.querySelector<HTMLElement>('[data-radix-scroll-area-viewport]');
    if (!viewport) return;

    const onScroll = () => {
      const distanceFromBottom =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      isNearBottomRef.current = distanceFromBottom < 80;
    };
    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => viewport.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!isNearBottomRef.current) return;
    const root = scrollContainerRef.current;
    const viewport = root?.querySelector<HTMLElement>('[data-radix-scroll-area-viewport]');
    if (viewport) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [messages, isSending]);

  // Announce completion/error once to screen readers rather than per-token
  useEffect(() => {
    if (prevSendingRef.current && !isSending) {
      const last = messages[messages.length - 1];
      if (last?.isError) {
        setLiveStatusAnnouncement(`Copilot error: ${last.content}`);
      } else if (last?.role === 'assistant' && last.content.trim()) {
        setLiveStatusAnnouncement('Copilot finished responding.');
      }
    }
    prevSendingRef.current = isSending;
  }, [isSending, messages]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const handleCopyMessage = async (messageKey: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMessageKey(messageKey);
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        setCopiedMessageKey(null);
      }, 1600);
      toast.success('Copied reply to clipboard');
    } catch {
      toast.error('Could not copy reply');
    }
  };

  const handleModeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!webChatSupported) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      onModeChange(effectiveMode === 'notebook' ? 'web' : 'notebook');
    }
  };

  return (
    <aside
      aria-label="AI Copilot"
      className="flex h-full min-h-0 flex-col border-l border-sidebar-border bg-sidebar text-sidebar-foreground"
    >
      <div className="border-b border-sidebar-border p-3.5 space-y-2.5">
        <div className={`flex items-center justify-between gap-2 ${isMobileSheet ? 'pr-12' : ''}`}>
          <div className="flex items-center gap-2 min-w-0">
            <BookOpenText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold tracking-tight truncate">AI Copilot</h2>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 1 &&
              (confirmClearChat ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearChat(false);
                      onClearChat();
                    }}
                    className="min-h-8 rounded px-2 text-xs font-medium text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="min-h-8 rounded px-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClearChat(true)}
                  disabled={isSending}
                  aria-label="Clear conversation"
                  title="Start new chat"
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  New chat
                </Button>
              ))}
          </div>
        </div>

        {/* Mode Toggle: Grounded Notes vs Web & General */}
        <div
          role="radiogroup"
          aria-label="Copilot knowledge source"
          onKeyDown={handleModeKeyDown}
          className="relative grid grid-cols-2 rounded-lg bg-muted p-1"
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-1 start-1 w-[calc(50%-0.25rem)] rounded-md bg-background shadow-2xs transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:duration-100 ${
              effectiveMode === 'web' ? 'translate-x-full rtl:-translate-x-full' : 'translate-x-0'
            }`}
          />
          <button
            type="button"
            role="radio"
            aria-checked={effectiveMode === 'notebook'}
            onClick={() => onModeChange('notebook')}
            className={`relative z-10 flex min-h-9 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              effectiveMode === 'notebook'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Notebook
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={effectiveMode === 'web'}
            aria-disabled={!webChatSupported}
            aria-describedby={!webChatSupported ? webDisabledHintId : undefined}
            disabled={!webChatSupported}
            title={!webChatSupported ? (webChatCapability?.disabledReason ?? undefined) : undefined}
            onClick={() => {
              if (webChatSupported) onModeChange('web');
            }}
            className={`relative z-10 flex min-h-9 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 ${
              effectiveMode === 'web'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground'
            }`}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Web &amp; General
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-muted-foreground shrink-0">Engine</span>
          <Select
            value={aiEngine}
            onValueChange={(val) => onAiEngineChange(val as AiEnginePreference)}
            disabled={isSending}
          >
            <SelectTrigger
              aria-label="Select AI Engine"
              className="h-8 text-xs bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto (Smart Switching)</SelectItem>
              <SelectItem value="ollama">Ollama (Free Local)</SelectItem>
              <SelectItem value="webllm">WebLLM (In-Browser)</SelectItem>
              <SelectItem value="gemini">Google Gemini</SelectItem>
              <SelectItem value="openai">OpenAI</SelectItem>
              <SelectItem value="claude">Claude</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {aiEngine === 'webllm' && webLlmState?.status === 'loading' && (
          <div className="rounded-lg border border-border/70 bg-background/80 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1 font-medium text-foreground truncate">
                <Cpu className="h-3 w-3 text-primary shrink-0" aria-hidden="true" />
                Loading browser model...
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="tabular-nums">
                  {Math.round((webLlmState.progress || 0) * 100)}%
                </span>
                {onCancelWebLlmDownload && (
                  <button
                    type="button"
                    onClick={onCancelWebLlmDownload}
                    aria-label="Stop model download and remove partial files"
                    title="Stop download and remove partial files"
                    className="inline-flex min-h-7 items-center gap-1 rounded border border-destructive/35 px-1.5 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                    Stop
                  </button>
                )}
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all duration-200"
                style={{ width: `${Math.round((webLlmState.progress || 0) * 100)}%` }}
              />
            </div>
            {webLlmState.progressText && (
              <p className="text-[11px] text-muted-foreground truncate" title={webLlmState.progressText}>
                {webLlmState.progressText}
              </p>
            )}
          </div>
        )}

        {webChatSupported ? (
          <p className="text-xs text-muted-foreground">
            {effectiveMode === 'notebook'
              ? 'Grounded strictly in notes from this notebook with citations.'
              : 'General AI & live Google Search grounding outside your notes.'}
          </p>
        ) : (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              Grounded strictly in notes from this notebook with citations.
            </p>
            <p
              id={webDisabledHintId}
              className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-snug text-muted-foreground"
            >
              <span>
                {webChatCapability?.shortReason ?? 'Internet chat is disabled for local models.'}
              </span>
              <button
                type="button"
                disabled={isSending}
                onClick={() => onAiEngineChange('auto')}
                className="inline-flex items-center rounded font-medium text-primary underline hover:opacity-80 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Switch to Auto
              </button>
            </p>
          </div>
        )}
      </div>

      {/* Dedicated polite live region for completion/errors (avoids per-token screen-reader flood) */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveStatusAnnouncement}
      </div>

      <ScrollArea ref={scrollContainerRef} className="flex-1 min-h-0">
        <div aria-busy={isSending} className="space-y-4 p-4">
          {isFreshThread && (
            <div className="flex flex-col gap-1.5">
              {quickPrompts.map((prompt) => (
                <Button
                  key={prompt}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto justify-start py-2 px-3 text-xs text-left whitespace-normal bg-background/80"
                  disabled={isSending || isCoolingDown}
                  onClick={() => onSendMessage(prompt)}
                >
                  <Sparkles className="mr-2 h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
                  {prompt}
                </Button>
              ))}
            </div>
          )}
          {messages.map((message, index) => {
            const isStreamingThis =
              isSending && index === messages.length - 1 && message.role === 'assistant';
            const canCopyOrInsert =
              message.role === 'assistant' &&
              !message.isError &&
              !isStreamingThis &&
              index > 0 &&
              message.content.trim().length > 0;

            const displayContent =
              index === 0 && message.role === 'assistant' && isFreshThread
                ? effectiveMode === 'notebook'
                  ? webChatSupported
                    ? 'Ask anything grounded in the notes of this notebook, or switch to Web & General for broader context.'
                    : 'Ask anything grounded in the notes of this notebook.'
                  : 'Web & General mode is active — ask any broader question with live search grounding, or switch back to Notebook for your notes.'
                : message.content;

            const messageKey = message.id ?? `${message.role}-${index}`;
            const isCopied = copiedMessageKey === messageKey;
            const providerLabel = formatAiProviderLabel(message.provider, message.model);

            return (
              <div
                key={messageKey}
                className={`space-y-2 ${index > 0 ? 'message-enter ' : ''}${
                  message.role === 'user' ? 'ms-6 sm:ms-8' : 'me-2'
                }`}
              >
                <div
                  dir="auto"
                  className={`rounded-xl border px-3.5 py-2.5 text-sm leading-6 break-words ${
                    message.role === 'user'
                      ? 'border-primary/20 bg-primary text-primary-foreground whitespace-pre-wrap'
                      : message.isError
                        ? 'border-destructive/35 bg-destructive/[0.07] text-foreground'
                        : 'border-border bg-background'
                  }`}
                >
                  {message.isError && (
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs font-semibold text-destructive">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {message.errorKind
                            ? CHAT_ERROR_TITLES[message.errorKind]
                            : 'Request could not be completed'}
                        </span>
                      </span>
                      {providerLabel && (
                        <span
                          className="ml-auto min-w-0 max-w-full truncate text-[11px] font-normal text-muted-foreground tabular-nums"
                          title={`Attempted via ${providerLabel}`}
                        >
                          via {providerLabel}
                        </span>
                      )}
                    </div>
                  )}

                  {message.role === 'assistant' && message.mode && !message.isError && index > 0 && (
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        {message.mode === 'notebook' ? (
                          <>
                            <BookOpen className="h-3 w-3 text-primary" aria-hidden="true" />
                            <span>From your notebook</span>
                          </>
                        ) : (
                          <>
                            <Globe className="h-3 w-3 text-primary" aria-hidden="true" />
                            <span>Web &amp; General</span>
                          </>
                        )}
                      </span>
                      {providerLabel && (
                        <span
                          className="ml-auto min-w-0 max-w-full truncate text-[11px] font-normal text-muted-foreground tabular-nums"
                          title={`Generated via ${providerLabel}`}
                        >
                          via {providerLabel}
                        </span>
                      )}
                    </div>
                  )}

                  {message.role === 'user' ? (
                    displayContent
                  ) : displayContent ? (
                    <MarkdownMessage
                      content={displayContent}
                      citations={message.citations}
                      onSelectCitationNote={onSelectCitationNote}
                    />
                  ) : isStreamingThis ? (
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <span className="inline-flex items-center gap-1" aria-hidden="true">
                        <span className="h-1.5 w-1.5 rounded-full bg-primary/70 thinking-dot" />
                        <span className="h-1.5 w-1.5 rounded-full bg-primary/70 thinking-dot" />
                        <span className="h-1.5 w-1.5 rounded-full bg-primary/70 thinking-dot" />
                      </span>
                      {aiEngine === 'webllm' && webLlmState?.status === 'loading'
                        ? `Loading browser model (${Math.round((webLlmState.progress || 0) * 100)}%)...`
                        : 'Thinking...'}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">No response was generated.</span>
                  )}

                  {message.isError && (
                    <div className="mt-2.5 pt-2 border-t border-destructive/25 flex flex-wrap items-center gap-2.5 text-xs">
                      {message.retryPrompt && (
                        <button
                          type="button"
                          disabled={isSending || isCoolingDown}
                          onClick={() => onSendMessage(message.retryPrompt!)}
                          className="inline-flex min-h-7 items-center gap-1 rounded px-1.5 font-medium underline hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          {isCoolingDown ? `Retry (${cooldownSeconds}s)` : 'Retry'}
                        </button>
                      )}
                      {(message.errorKind === 'byok' ||
                        message.errorKind === 'rate_limit' ||
                        message.errorKind === 'timeout') && (
                        <>
                          {aiEngine !== 'ollama' && (
                            <button
                              type="button"
                              onClick={() => onAiEngineChange('ollama')}
                              className="inline-flex min-h-7 items-center gap-1 rounded px-1.5 font-medium underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <HardDrive className="h-3 w-3" aria-hidden="true" />
                              Use Ollama (Free)
                            </button>
                          )}
                          {aiEngine !== 'webllm' && (
                            <button
                              type="button"
                              onClick={() => onAiEngineChange('webllm')}
                              className="inline-flex min-h-7 items-center gap-1 rounded px-1.5 font-medium underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <Cpu className="h-3 w-3" aria-hidden="true" />
                              Use WebLLM (Browser)
                            </button>
                          )}
                          {message.errorKind === 'timeout' && aiEngine !== 'auto' && (
                            <button
                              type="button"
                              onClick={() => onAiEngineChange('auto')}
                              className="inline-flex min-h-7 items-center rounded px-1.5 font-medium underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              Switch to Auto
                            </button>
                          )}
                          {message.errorKind !== 'timeout' && (
                            <button
                              type="button"
                              onClick={onOpenSettings}
                              className="inline-flex min-h-7 items-center rounded px-1.5 font-medium underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {message.errorKind === 'rate_limit'
                                ? 'Settings →'
                                : 'Configure key in Settings →'}
                            </button>
                          )}
                        </>
                      )}
                      {message.errorKind === 'auth' && (
                        <Link
                          href="/login"
                          className="inline-flex min-h-7 items-center rounded px-1.5 font-medium underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Sign in again →
                        </Link>
                      )}
                    </div>
                  )}
                </div>

                {canCopyOrInsert && (
                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-10 px-2.5 lg:h-7 lg:px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                      onClick={() => void handleCopyMessage(messageKey, message.content)}
                    >
                      {isCopied ? (
                        <Check className="h-3 w-3 text-primary" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {isCopied ? 'Copied' : 'Copy'}
                    </Button>
                    {hasSelectedNote && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-10 px-2.5 lg:h-7 lg:px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                        onClick={() => onInsertIntoNote(message.content)}
                      >
                        <FilePlus2 className="h-3 w-3" aria-hidden="true" />
                        Insert into note
                      </Button>
                    )}
                  </div>
                )}

                {message.citations?.length ? (
                  <div className="space-y-1">
                    <span className="block px-1 text-[11px] font-medium text-muted-foreground">
                      Sources cited
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {message.citations.map((citation, cIdx) => (
                        <button
                          key={`${citation.note_id}-${cIdx}`}
                          type="button"
                          onClick={() => onSelectCitationNote(citation.note_id)}
                          className="inline-flex min-h-10 lg:min-h-8 items-center gap-1.5 rounded-full border border-primary/25 bg-primary/[0.07] px-3 py-1 text-xs font-medium text-primary transition-colors hover:border-primary hover:bg-primary/[0.13] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <CheckCircle2 className="h-3 w-3 text-primary shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[180px]">{citation.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {message.webCitations?.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {message.webCitations.map((webCit, wIdx) => (
                      <a
                        key={`${webCit.url}-${wIdx}`}
                        href={webCit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 lg:min-h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="max-w-[180px] truncate">{webCit.title}</span>
                      </a>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </ScrollArea>

      <form
        className="border-t border-sidebar-border p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isCoolingDown) {
            onSendMessage(chatInput);
          }
        }}
      >
        {isCoolingDown && !isSending && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/70 px-3 py-1.5 text-xs text-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>
                Cooldown active — wait{' '}
                <span className="font-semibold tabular-nums">{cooldownSeconds}s</span> to send
              </span>
            </span>
            {aiEngine !== 'ollama' && (
              <button
                type="button"
                onClick={() => onAiEngineChange('ollama')}
                className="font-medium text-primary underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                Use Ollama now
              </button>
            )}
          </div>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            ref={inputRef}
            rows={1}
            value={chatInput}
            onChange={(event) => onInputChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                if (!isSending && !isCoolingDown && chatInput.trim()) {
                  onSendMessage(chatInput);
                }
              }
            }}
            aria-label="Ask AI"
            placeholder={
              isCoolingDown
                ? `Cooldown active — wait ${cooldownSeconds}s or switch engine`
                : 'Ask AI'
            }
            disabled={isSending}
            className="min-h-[42px] max-h-32 [field-sizing:content] resize-none overflow-y-auto bg-background text-base md:text-sm py-2.5 leading-5"
          />
          {isSending ? (
            <Button
              type="button"
              variant="destructive"
              onClick={onStopGeneration}
              aria-label="Stop response"
              title="Stop generating"
              className="h-[42px] w-[42px] shrink-0 p-0"
            >
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={isCoolingDown || !chatInput.trim()}
              aria-label={
                isCoolingDown
                  ? `Cooldown active: wait ${cooldownSeconds} seconds before sending`
                  : 'Send message'
              }
              title={isCoolingDown ? `Wait ${cooldownSeconds}s before sending` : 'Send message'}
              className="h-[42px] w-[42px] shrink-0 p-0"
            >
              {isCoolingDown ? (
                <span className="text-xs font-semibold tabular-nums">{cooldownSeconds}s</span>
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          )}
        </div>
      </form>
    </aside>
  );
});
