import { memo, useEffect, useRef, useState } from 'react';
import { EditorContent, type Editor } from '@tiptap/react';
import { useRunAiAction, type AiActionType, type Note } from '@workspace/api-client-react';
import {
  getAutoRoutingMode,
  getLocalAiEnginePreference,
  getOllamaBaseUrl,
  getOllamaModel,
  getWebLlmModel,
  type AiEnginePreference,
  type EditorFontPreference,
} from '@/lib/preferences';
import {
  assessAiActionIntensity,
  formatAiProviderLabel,
  shouldUseCachedWebLlmInAutoMode,
} from '@/lib/ai-routing';
import { classifyAiActionError } from '@/lib/ai-errors';
import type { OcrCapability } from '@/lib/ocr-capability';
import {
  cancelWebLlmDownload,
  getWebLlmState,
  isWebLlmModelCachedOrLoaded,
  runWebLlmAiAction,
  subscribeWebLlmState,
  type WebLlmState,
} from '@/lib/webllm';
import {
  callOllamaChatBrowser,
  probeOllamaBrowser,
  shouldUseBrowserDirectOllama,
} from '@/lib/ollama-client';
import { WebLlmDownloadDialog } from '@/components/webllm-download-dialog';
import { formatCount, formatRelativeTimeSafe } from '@/lib/resilience';
import { EmptyState } from '@/components/empty-state';
import { SaveIndicator, type SaveStatus } from '@/components/save-indicator';
import {
  AiActionErrorPopup,
  type AiActionFailureState,
} from '@/components/notebook/ai-action-error-popup';
import { MarkdownMessage, markdownToHtml } from '@/lib/markdown';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import {
  DEFAULT_HIGHLIGHT_COLOR,
  HIGHLIGHT_COLORS,
  normalizeHighlightColor,
  type HighlightColorId,
} from '@/components/notebook/highlight-mark';
import {
  ArrowLeft,
  Bold,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Eraser,
  ExternalLink,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Loader2,
  Maximize2,
  Minus,
  MoreHorizontal,
  PenLine,
  Quote,
  Redo2,
  RefreshCw,
  Save,
  Sparkles,
  SpellCheck2,
  Square,
  Trash2,
  Underline,
  Undo2,
  Unlink,
  Upload,
  Wand2,
  X,
} from 'lucide-react';

interface NotebookEditorProps {
  editor: Editor | null;
  notebookId: string;
  selectedNote: Note | null;
  titleDraft: string;
  plainTextDraft: string;
  saveStatus: SaveStatus;
  isManualSaveMode?: boolean;
  isCompactViewport?: boolean;
  defaultFont: EditorFontPreference;
  aiEngine?: AiEnginePreference;
  ollamaAvailable?: boolean;
  ocrCapability?: OcrCapability;
  isReindexing: boolean;
  isDeleting: boolean;
  isCreatingNote: boolean;
  isProcessingUpload: boolean;
  previousNote: { id: string; title: string } | null;
  onTitleChange: (nextTitle: string) => void;
  onManualSave: () => void;
  onReindexNote: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onCreateNote: () => void;
  onTriggerUpload: () => void;
  onReturnToPreviousNote: () => void;
  onAiEngineChange?: (engine: AiEnginePreference) => void;
  onOpenSettings?: () => void;
}

const FONT_OPTIONS = [
  { label: 'EB Garamond (Editorial Serif)', value: "'EB Garamond', Georgia, serif" },
  { label: 'Inter (Clean Sans-serif)', value: "'Inter', system-ui, sans-serif" },
  { label: 'Monospace (Technical)', value: "'SF Mono', 'Monaco', 'Consolas', monospace" },
];

const DEFAULT_FONT_CLASS: Record<EditorFontPreference, string> = {
  serif: 'font-serif',
  sans: 'font-sans',
  mono: 'font-mono',
};

function normalizeFontFamily(raw: string | undefined | null): string {
  if (!raw) return '';
  const cleaned = raw.replace(/['"]+/g, '').replace(/\s*,\s*/g, ', ').trim().toLowerCase();
  if (cleaned.startsWith('eb garamond') || cleaned === 'georgia, serif') {
    return 'eb garamond, georgia, serif';
  }
  if (cleaned.startsWith('inter')) {
    return 'inter, system-ui, sans-serif';
  }
  if (cleaned.startsWith('sf mono') || cleaned.includes('consolas') || cleaned.includes('inconsolata')) {
    return 'sf mono, monaco, consolas, monospace';
  }
  return cleaned;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function isValidLinkUrl(raw: string): boolean {
  if (!raw || /\s/.test(raw)) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export const NotebookEditor = memo(function NotebookEditor({
  editor,
  notebookId,
  selectedNote,
  titleDraft,
  plainTextDraft,
  saveStatus,
  isManualSaveMode = false,
  isCompactViewport = false,
  defaultFont,
  aiEngine,
  ollamaAvailable,
  ocrCapability,
  isReindexing,
  isDeleting,
  isCreatingNote,
  isProcessingUpload,
  previousNote,
  onTitleChange,
  onManualSave,
  onReindexNote,
  onDeleteNote,
  onCreateNote,
  onTriggerUpload,
  onReturnToPreviousNote,
  onAiEngineChange,
  onOpenSettings,
}: NotebookEditorProps) {
  const runAiAction = useRunAiAction();
  const [isLocalAiActionPending, setIsLocalAiActionPending] = useState(false);
  const isAiActionPending = runAiAction.isPending || isLocalAiActionPending;
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const prevNoteIdRef = useRef<string | undefined>(selectedNote?.id);
  const activeNoteIdRef = useRef<string | undefined>(selectedNote?.id);
  activeNoteIdRef.current = selectedNote?.id;
  const sheetAnimRef = useRef<Animation | null>(null);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [activeToolbarIdx, setActiveToolbarIdx] = useState(0);
  const [aiError, setAiError] = useState<AiActionFailureState | null>(null);
  const [aiUndoBanner, setAiUndoBanner] = useState<string | null>(null);
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);
  const [liveAiAnnouncement, setLiveAiAnnouncement] = useState('');
  const [webLlmState, setWebLlmState] = useState<WebLlmState>(() => getWebLlmState());
  const localAiAbortRef = useRef<AbortController | null>(null);
  const [pendingWebLlmAction, setPendingWebLlmAction] = useState<{
    action: AiActionType;
    actionLabel: string;
    modelId: string;
  } | null>(null);
  const checkingWebLlmRef = useRef(false);

  useEffect(() => {
    return subscribeWebLlmState(setWebLlmState);
  }, []);

  useEffect(() => {
    const nextId = selectedNote?.id;
    const prevId = prevNoteIdRef.current;
    prevNoteIdRef.current = nextId;

    if (!nextId || !prevId || nextId === prevId) return;
    const el = sheetRef.current;
    if (!el || typeof el.animate !== 'function') return;

    sheetAnimRef.current?.cancel();
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    sheetAnimRef.current = el.animate(
      reduceMotion
        ? [{ opacity: 0.85 }, { opacity: 1 }]
        : [
            { opacity: 0.76, transform: 'translateY(3px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
      {
        duration: reduceMotion ? 130 : 180,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    );
  }, [selectedNote?.id]);

  useEffect(() => {
    return () => {
      sheetAnimRef.current?.cancel();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const prevHeight = el.style.height;
    el.style.height = 'auto';
    const nextHeight = `${el.scrollHeight}px`;
    el.style.height = nextHeight !== prevHeight ? nextHeight : prevHeight;
  }, [titleDraft, selectedNote?.id]);

  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [highlightPopoverOpen, setHighlightPopoverOpen] = useState(false);
  const [selectedHighlightColor, setSelectedHighlightColor] =
    useState<HighlightColorId>(DEFAULT_HIGHLIGHT_COLOR);

  const [aiPreview, setAiPreview] = useState<{
    noteId: string;
    action: AiActionType;
    actionLabel: string;
    result: string;
    provider?: string;
    model?: string;
    originalText: string;
    docTextSnapshot: string;
    hadSelection: boolean;
    selectionFrom: number;
    selectionTo: number;
  } | null>(null);

  // Clear stale AI preview/errors whenever the active note changes
  useEffect(() => {
    setAiPreview((prev) => (prev && prev.noteId !== selectedNote?.id ? null : prev));
    setAiError(null);
    setAiUndoBanner(null);
    setShowOriginalCompare(false);
  }, [selectedNote?.id]);

  // Match active font mark tolerating quote stripping in parseHTML
  const rawFontMark = editor?.getAttributes('fontFamily')?.fontFamily as string | undefined;
  const matchedFontOption = rawFontMark
    ? FONT_OPTIONS.find((opt) => normalizeFontFamily(opt.value) === normalizeFontFamily(rawFontMark))
    : undefined;
  const currentFontMark = matchedFontOption?.value ?? 'default';

  // Selection vs full-note scope cue for AI Actions
  const selectionInfo = (() => {
    if (!editor) return { hasSelection: false, wordCount: 0 };
    const { from, to } = editor.state.selection;
    if (from === to) return { hasSelection: false, wordCount: 0 };
    const selected = editor.state.doc.textBetween(from, to, ' ').trim();
    if (!selected) return { hasSelection: false, wordCount: 0 };
    return { hasSelection: true, wordCount: selected.split(/\s+/).length };
  })();

  const noteWordCount = plainTextDraft.trim() ? plainTextDraft.trim().split(/\s+/).length : 0;

  const openLinkPopover = (open: boolean) => {
    if (open && editor) {
      const existingHref = editor.getAttributes('link')?.href as string | undefined;
      setLinkUrl(existingHref ?? '');
      setLinkError(null);
    }
    setLinkPopoverOpen(open);
  };

  const isHighlightActive = !!editor?.isActive('highlight');
  const activeHighlightColor: HighlightColorId = isHighlightActive
    ? normalizeHighlightColor(editor?.getAttributes('highlight')?.color)
    : selectedHighlightColor;
  const activeHighlightSwatch =
    HIGHLIGHT_COLORS.find((c) => c.id === activeHighlightColor)?.swatchHex ??
    HIGHLIGHT_COLORS[0]!.swatchHex;

  const toggleHighlightMark = () => {
    if (!editor) return;
    if (editor.isActive('highlight')) {
      editor.chain().focus().unsetMark('highlight').run();
    } else {
      editor.chain().focus().setMark('highlight', { color: selectedHighlightColor }).run();
    }
  };

  const applyHighlightColor = (color: HighlightColorId) => {
    setSelectedHighlightColor(color);
    if (editor) {
      editor.chain().focus().setMark('highlight', { color }).run();
    }
    setHighlightPopoverOpen(false);
  };

  const applyLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;

    if (!linkUrl.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkPopoverOpen(false);
      return;
    }

    const normalized = normalizeUrl(linkUrl);
    if (!isValidLinkUrl(normalized)) {
      setLinkError('Enter a valid http(s):// or mailto: URL without spaces.');
      return;
    }
    setLinkError(null);

    const { from, to } = editor.state.selection;
    if (from === to && !editor.isActive('link')) {
      editor
        .chain()
        .focus()
        .insertContent([
          {
            type: 'text',
            text: normalized,
            marks: [{ type: 'link', attrs: { href: normalized, target: '_blank' } }],
          },
          { type: 'text', text: ' ' },
        ])
        .run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({ href: normalized, target: '_blank' })
        .run();
    }
    setLinkPopoverOpen(false);
  };

  const handleFontSelect = (value: string) => {
    if (!editor) return;
    if (value === 'default') {
      editor.chain().focus().unsetMark('fontFamily').run();
      return;
    }
    editor.chain().focus().setMark('fontFamily', { fontFamily: value }).run();
  };

  const handleToolbarKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return;
    }
    const container = toolbarRef.current;
    if (!container) return;
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[data-toolbar-item="true"]'),
    );
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (currentIndex === -1) return;

    e.preventDefault();
    let nextIndex = currentIndex;
    if (e.key === 'ArrowRight') nextIndex = (currentIndex + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = buttons.length - 1;
    setActiveToolbarIdx(nextIndex);
    buttons[nextIndex]?.focus();
  };

  const resolvedAiEngine = aiEngine ?? getLocalAiEnginePreference() ?? 'auto';

  const triggerAiAction = async (
    action: AiActionType,
    actionLabel: string,
    options?: {
      keepErrorWhileRetrying?: boolean;
      engineOverride?: AiEnginePreference;
      skipDownloadConfirm?: boolean;
    },
  ) => {
    if (
      !editor ||
      editor.isDestroyed ||
      !selectedNote ||
      isAiActionPending ||
      checkingWebLlmRef.current
    ) {
      return;
    }
    const { from, to } = editor.state.selection;
    const selectedText = from !== to ? editor.state.doc.textBetween(from, to, '\n') : '';
    const fullDocText = editor.getText({ blockSeparator: '\n' });
    const sourceText = selectedText.trim() || fullDocText.trim();

    if (!sourceText) {
      setAiError({
        action,
        actionLabel,
        kind: 'empty_note',
        title: 'Select or write text first',
        message: 'Write some text in your note or select a passage before running an AI action.',
        retryable: false,
      });
      return;
    }

    const activeEngine = options?.engineOverride ?? resolvedAiEngine;
    const routingMode = getAutoRoutingMode();
    const intensity = assessAiActionIntensity({
      action,
      textLength: sourceText.length,
    });
    const useCachedWebLlm = await shouldUseCachedWebLlmInAutoMode({
      activeEngine,
      routingMode,
      intensity,
      ollamaAvailable,
      webLlmModelId: getWebLlmModel(),
    });

    if (activeEngine === 'webllm' && !options?.skipDownloadConfirm) {
      const modelId = getWebLlmModel();
      checkingWebLlmRef.current = true;
      try {
        const alreadyAvailable = await isWebLlmModelCachedOrLoaded(modelId);
        if (!alreadyAvailable) {
          setPendingWebLlmAction({ action, actionLabel, modelId });
          return;
        }
      } finally {
        checkingWebLlmRef.current = false;
      }
    }
    if (
      activeEngine !== 'webllm' &&
      activeEngine !== 'ollama' &&
      !useCachedWebLlm &&
      typeof navigator !== 'undefined' &&
      !navigator.onLine
    ) {
      setAiError({
        action,
        actionLabel,
        kind: 'network',
        title: 'You appear to be offline',
        message: 'Reconnect to the internet to run cloud AI actions, or switch to a local model.',
        retryable: true,
      });
      return;
    }

    const targetNoteId = selectedNote.id;
    if (!options?.keepErrorWhileRetrying) {
      setAiError(null);
    }
    setAiUndoBanner(null);
    setShowOriginalCompare(false);

    try {
      let resultText = '';
      let usedProvider: string | undefined;
      let usedModel: string | undefined;

      const ACTION_INSTRUCTIONS: Record<AiActionType, string> = {
        summarize:
          'Summarize the following note text concisely with clear key takeaways and bullet points.',
        improve:
          'Rewrite and polish the following text for clarity, flow, and precision while preserving the original meaning.',
        fix_grammar:
          'Fix grammar, spelling, and punctuation in the following text without changing its tone or structure.',
        extract_tasks:
          'Extract all concrete action items, follow-ups, and open questions from the following text as a clean checklist.',
        expand:
          'Expand on the key ideas in the following text with helpful structure, examples, and supporting detail.',
        custom: actionLabel,
      };
      const inlineSystemPrompt =
        'You are an intelligent writing assistant inside a notebook editor. Return clean, directly usable text without conversational filler.';

      if (activeEngine === 'webllm' || useCachedWebLlm) {
        const controller = new AbortController();
        localAiAbortRef.current = controller;
        setIsLocalAiActionPending(true);
        try {
          resultText = await runWebLlmAiAction({
            modelId: getWebLlmModel(),
            systemPrompt: inlineSystemPrompt,
            userPrompt: `${ACTION_INSTRUCTIONS[action]}\n\n---\n\n${sourceText.slice(0, 4_500)}`,
            signal: controller.signal,
          });
          usedProvider = 'webllm';
          usedModel = getWebLlmModel();
        } catch (webLlmErr) {
          if (!useCachedWebLlm || (webLlmErr instanceof DOMException && webLlmErr.name === 'AbortError')) {
            throw webLlmErr;
          }
          // Fall back to backend Cloud/Ollama if cached WebLLM fails during Auto Smart Hybrid
          resultText = '';
        } finally {
          localAiAbortRef.current = null;
          setIsLocalAiActionPending(false);
        }
      }

      const ollamaBaseUrl = getOllamaBaseUrl();
      const canTryBrowserOllama =
        !resultText &&
        shouldUseBrowserDirectOllama(ollamaBaseUrl) &&
        (activeEngine === 'ollama' ||
          (activeEngine === 'auto' &&
            routingMode === 'smart_hybrid' &&
            intensity === 'low' &&
            ollamaAvailable !== false));

      if (canTryBrowserOllama) {
        const isExplicitOllama = activeEngine === 'ollama';
        const controller = new AbortController();
        localAiAbortRef.current = controller;
        setIsLocalAiActionPending(true);
        try {
          const browserReady = isExplicitOllama
            ? true
            : ollamaAvailable === true || (await probeOllamaBrowser(ollamaBaseUrl)).available;

          if (browserReady) {
            const ollamaReply = await callOllamaChatBrowser({
              baseUrl: ollamaBaseUrl,
              model: getOllamaModel(),
              messages: [
                { role: 'system', content: inlineSystemPrompt },
                {
                  role: 'user',
                  content: `${ACTION_INSTRUCTIONS[action]}\n\n---\n\n${sourceText.slice(0, 16_000)}`,
                },
              ],
              signal: controller.signal,
            });
            resultText = ollamaReply.text;
            usedProvider = 'ollama';
            usedModel = ollamaReply.model;
          }
        } catch (ollamaErr) {
          if (
            isExplicitOllama ||
            (ollamaErr instanceof DOMException && ollamaErr.name === 'AbortError')
          ) {
            throw ollamaErr;
          }
          // In Auto Smart Hybrid mode, fall back cleanly to cloud AI if browser-direct Ollama fails
          resultText = '';
        } finally {
          localAiAbortRef.current = null;
          setIsLocalAiActionPending(false);
        }
      }

      if (!resultText) {
        const ollamaModel = getOllamaModel();
        const payload: Parameters<typeof runAiAction.mutateAsync>[0]['data'] & {
          provider?: AiEnginePreference;
          routing_mode?: ReturnType<typeof getAutoRoutingMode>;
          ollama_base_url?: string;
          ollama_model?: string;
        } = {
          action,
          text: sourceText,
          notebook_id: notebookId,
          ...(activeEngine !== 'auto'
            ? { provider: activeEngine }
            : { routing_mode: routingMode }),
          ollama_base_url: ollamaBaseUrl,
          ...(ollamaModel ? { ollama_model: ollamaModel } : {}),
        };
        const response = await runAiAction.mutateAsync({
          data: payload,
        });
        resultText = response.result;
        usedProvider = response.provider;
        usedModel = response.model;
      }

      if (activeNoteIdRef.current !== targetNoteId) return;

      if (!resultText.trim()) {
        throw new Error('The AI model returned an empty response. Try again or switch engines.');
      }

      setAiError(null);
      setAiPreview({
        noteId: targetNoteId,
        action,
        actionLabel,
        result: resultText,
        provider: usedProvider,
        model: usedModel,
        originalText: sourceText,
        docTextSnapshot: fullDocText,
        hadSelection: selectedText.trim().length > 0,
        selectionFrom: from,
        selectionTo: to,
      });
      setLiveAiAnnouncement(`AI suggestion ready: ${actionLabel}`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (activeNoteIdRef.current !== targetNoteId) return;
      const parsed = classifyAiActionError(err, {
        actionLabel,
        activeEngine,
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      });
      setAiError({
        action,
        actionLabel,
        ...parsed,
      });
    }
  };

  const applyAiPreviewReplace = () => {
    if (!editor || editor.isDestroyed || !aiPreview || aiPreview.noteId !== selectedNote?.id) return;
    const html = markdownToHtml(aiPreview.result);
    const currentDocText = editor.getText({ blockSeparator: '\n' });

    if (aiPreview.hadSelection && currentDocText !== aiPreview.docTextSnapshot) {
      // Document changed while AI was generating; insert safely at bottom instead of overwriting stale offsets
      const endPos = editor.state.doc.content.size;
      editor.chain().focus().insertContentAt(endPos, html).run();
      setAiPreview(null);
      setAiUndoBanner('Note changed while generating — inserted below instead.');
      toast.info('Note changed while generating — inserted below instead', {
        action: {
          label: 'Undo',
          onClick: () => editor.commands.undo(),
        },
      });
      return;
    }

    if (aiPreview.hadSelection) {
      const docSize = editor.state.doc.content.size;
      const safeFrom = Math.min(aiPreview.selectionFrom, docSize);
      const safeTo = Math.min(aiPreview.selectionTo, docSize);
      editor.chain().focus().insertContentAt({ from: safeFrom, to: safeTo }, html).run();
    } else {
      editor.commands.setContent(html);
    }

    setAiPreview(null);
    setAiUndoBanner('Applied AI suggestion.');
    setLiveAiAnnouncement('Applied AI suggestion to note.');
    toast.success('Applied AI suggestion', {
      action: {
        label: 'Undo',
        onClick: () => editor.commands.undo(),
      },
    });
  };

  const applyAiPreviewAppend = () => {
    if (!editor || editor.isDestroyed || !aiPreview || aiPreview.noteId !== selectedNote?.id) return;
    const html = markdownToHtml(aiPreview.result);
    if (editor.isEmpty) {
      editor.chain().focus().setContent(html).run();
    } else {
      const endPos = editor.state.doc.content.size;
      editor.chain().focus().insertContentAt(endPos, html).run();
    }
    setAiPreview(null);
    setAiUndoBanner('Inserted AI output below note.');
    setLiveAiAnnouncement('Inserted AI output below note.');
    toast.success('Inserted AI output below note', {
      action: {
        label: 'Undo',
        onClick: () => editor.commands.undo(),
      },
    });
  };

  const handleCopyPreview = async () => {
    if (!aiPreview) return;
    try {
      await navigator.clipboard.writeText(aiPreview.result);
      setCopiedPreview(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPreview(false);
      }, 1600);
      toast.success('Copied to clipboard');
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  if (!selectedNote) {
    const ocrSupported = ocrCapability?.supported ?? true;
    const ocrSupportsPdf = ocrCapability?.supportsPdf ?? true;
    return (
      <main aria-label="Note editor" className="min-h-0 h-full overflow-y-auto px-6 py-10">
        <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center">
          <EmptyState
            icon={BookOpen}
            title="No notes in this notebook yet"
            description="Create a blank note to start writing, or import a PDF or image to extract text into your notebook."
            actionLabel={isCreatingNote ? 'Creating note...' : 'Create first note'}
            onAction={onCreateNote}
            actionDisabled={isCreatingNote}
            secondaryActionLabel={
              isProcessingUpload
                ? 'Extracting...'
                : ocrSupportsPdf
                  ? 'Import PDF or Image'
                  : 'Import Image'
            }
            onSecondaryAction={onTriggerUpload}
            secondaryActionDisabled={!ocrSupported}
            secondaryActionLoading={isProcessingUpload}
            secondaryActionIcon={Upload}
            secondaryActionNote={!ocrSupported ? (ocrCapability?.disabledReason ?? undefined) : undefined}
          />
        </div>
      </main>
    );
  }

  const preferReplace =
    aiPreview?.action === 'improve' || aiPreview?.action === 'fix_grammar';
  const previewProviderLabel = aiPreview
    ? formatAiProviderLabel(aiPreview.provider, aiPreview.model)
    : null;
  const lastUpdatedLabel = formatRelativeTimeSafe(selectedNote.updated_at);

  return (
    <main
      aria-label="Note editor"
      className={`min-h-0 h-full overflow-y-auto px-4 py-4 sm:px-8 sm:py-6 ${isCompactViewport ? 'pb-20' : ''}`}
    >
      <div role="status" aria-live="polite" className="sr-only">
        {liveAiAnnouncement}
      </div>
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        {/* Streamlined formatting & note utility bar */}
        <div className="sticky top-0 z-10 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card/95 px-2.5 py-1.5 backdrop-blur supports-[backdrop-filter]:bg-card/85">
          <div
            ref={toolbarRef}
            onKeyDown={handleToolbarKeyDown}
            className="flex flex-nowrap items-center gap-0.5 overflow-x-auto max-w-full sm:flex-wrap"
            role="toolbar"
            aria-label="Text formatting"
          >
            <Button
              type="button"
              data-toolbar-item="true"
              tabIndex={activeToolbarIdx === 0 ? 0 : -1}
              onFocus={() => setActiveToolbarIdx(0)}
              variant={editor?.isActive('bold') ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => editor?.chain().focus().toggleBold().run()}
              aria-label="Bold"
              aria-pressed={!!editor?.isActive('bold')}
              title="Bold"
              className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
            >
              <Bold className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              data-toolbar-item="true"
              tabIndex={activeToolbarIdx === 1 ? 0 : -1}
              onFocus={() => setActiveToolbarIdx(1)}
              variant={editor?.isActive('italic') ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => editor?.chain().focus().toggleItalic().run()}
              aria-label="Italic"
              aria-pressed={!!editor?.isActive('italic')}
              title="Italic"
              className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
            >
              <Italic className="h-4 w-4" aria-hidden="true" />
            </Button>

            {/* Highlighter toggle + color palette */}
            <div className="flex items-center shrink-0">
              <Button
                type="button"
                data-toolbar-item="true"
                tabIndex={activeToolbarIdx === 2 ? 0 : -1}
                onFocus={() => setActiveToolbarIdx(2)}
                variant={isHighlightActive ? 'secondary' : 'ghost'}
                size="sm"
                onClick={toggleHighlightMark}
                aria-label="Highlight text"
                aria-pressed={isHighlightActive}
                title="Highlight text"
                className="relative h-11 w-10 shrink-0 rounded-r-none p-0 lg:h-8 lg:w-8"
              >
                <span className="flex flex-col items-center justify-center gap-0.5">
                  <Highlighter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span
                    aria-hidden="true"
                    className="h-[3px] w-4 rounded-full border border-foreground/15"
                    style={{ backgroundColor: activeHighlightSwatch }}
                  />
                </span>
              </Button>
              <Popover open={highlightPopoverOpen} onOpenChange={setHighlightPopoverOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    data-toolbar-item="true"
                    tabIndex={activeToolbarIdx === 3 ? 0 : -1}
                    onFocus={() => setActiveToolbarIdx(3)}
                    variant={isHighlightActive || highlightPopoverOpen ? 'secondary' : 'ghost'}
                    size="sm"
                    aria-label="Choose highlight color"
                    title="Choose highlight color"
                    className="h-11 w-6 shrink-0 rounded-l-none px-0 text-muted-foreground hover:text-foreground lg:h-8 lg:w-5"
                  >
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-2.5" align="start">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-muted-foreground">
                        Highlight color
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5" role="group" aria-label="Highlight colors">
                      {HIGHLIGHT_COLORS.map((swatch) => {
                        const isSelected = activeHighlightColor === swatch.id;
                        return (
                          <button
                            key={swatch.id}
                            type="button"
                            onClick={() => applyHighlightColor(swatch.id)}
                            aria-label={`Highlight ${swatch.label}`}
                            aria-pressed={isSelected}
                            title={swatch.label}
                            className={`flex h-7 w-7 items-center justify-center rounded-full border transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              isSelected
                                ? 'border-foreground ring-1 ring-foreground/40'
                                : 'border-foreground/20'
                            }`}
                            style={{ backgroundColor: swatch.swatchHex }}
                          >
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 text-neutral-900" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {isHighlightActive && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          editor?.chain().focus().unsetMark('highlight').run();
                          setHighlightPopoverOpen(false);
                        }}
                        className="h-7 w-full justify-start gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove highlight
                      </Button>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            <Separator orientation="vertical" className="mx-1 h-5 shrink-0" />

            <Button
              type="button"
              data-toolbar-item="true"
              tabIndex={activeToolbarIdx === 4 ? 0 : -1}
              onFocus={() => setActiveToolbarIdx(4)}
              variant={editor?.isActive('heading', { level: 1 }) ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
              aria-label="Heading 1"
              aria-pressed={!!editor?.isActive('heading', { level: 1 })}
              title="Heading 1"
              className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
            >
              <Heading1 className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              data-toolbar-item="true"
              tabIndex={activeToolbarIdx === 5 ? 0 : -1}
              onFocus={() => setActiveToolbarIdx(5)}
              variant={editor?.isActive('heading', { level: 2 }) ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
              aria-label="Heading 2"
              aria-pressed={!!editor?.isActive('heading', { level: 2 })}
              title="Heading 2"
              className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
            >
              <Heading2 className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              data-toolbar-item="true"
              tabIndex={activeToolbarIdx === 6 ? 0 : -1}
              onFocus={() => setActiveToolbarIdx(6)}
              variant={editor?.isActive('bulletList') ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
              aria-label="Bullet list"
              aria-pressed={!!editor?.isActive('bulletList')}
              title="Bullet list"
              className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
            >
              <List className="h-4 w-4" aria-hidden="true" />
            </Button>

            {/* Hyperlink popover */}
            <Popover open={linkPopoverOpen} onOpenChange={openLinkPopover}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  data-toolbar-item="true"
                  tabIndex={activeToolbarIdx === 7 ? 0 : -1}
                  onFocus={() => setActiveToolbarIdx(7)}
                  variant={editor?.isActive('link') ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-label="Insert or edit link"
                  aria-pressed={!!editor?.isActive('link')}
                  title="Insert or edit hyperlink"
                  className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
                >
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-3" align="start">
                <form onSubmit={applyLink} className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="editor-link-url" className="text-xs">
                      Link URL
                    </Label>
                    <Input
                      id="editor-link-url"
                      placeholder="https://example.com"
                      value={linkUrl}
                      onChange={(e) => {
                        setLinkUrl(e.target.value);
                        if (linkError) setLinkError(null);
                      }}
                      aria-invalid={!!linkError}
                      autoFocus
                    />
                    {linkError && (
                      <p className="text-xs text-destructive">{linkError}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex gap-1">
                      {editor?.isActive('link') && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label="Remove link"
                            onClick={() => {
                              editor.chain().focus().extendMarkRange('link').unsetLink().run();
                              setLinkPopoverOpen(false);
                            }}
                            title="Remove link"
                          >
                            <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          {linkUrl && isValidLinkUrl(normalizeUrl(linkUrl)) && (
                            <a
                              href={normalizeUrl(linkUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="Open link in new tab"
                              title="Open link in new tab"
                              className="inline-flex h-8 items-center rounded-md px-2 text-xs text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setLinkPopoverOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm">
                        Apply
                      </Button>
                    </div>
                  </div>
                </form>
              </PopoverContent>
            </Popover>

            <Separator orientation="vertical" className="mx-1 h-5 shrink-0" />

            <Button
              type="button"
              data-toolbar-item="true"
              tabIndex={activeToolbarIdx === 8 ? 0 : -1}
              onFocus={() => setActiveToolbarIdx(8)}
              variant="ghost"
              size="sm"
              disabled={!editor?.can().undo()}
              onClick={() => editor?.chain().focus().undo().run()}
              aria-label="Undo"
              title="Undo"
              className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              data-toolbar-item="true"
              tabIndex={activeToolbarIdx === 9 ? 0 : -1}
              onFocus={() => setActiveToolbarIdx(9)}
              variant="ghost"
              size="sm"
              disabled={!editor?.can().redo()}
              onClick={() => editor?.chain().focus().redo().run()}
              aria-label="Redo"
              title="Redo"
              className="h-11 w-11 shrink-0 p-0 lg:h-8 lg:w-8"
            >
              <Redo2 className="h-4 w-4" aria-hidden="true" />
            </Button>

            {/* Secondary formatting + font selection overflow */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  data-toolbar-item="true"
                  tabIndex={activeToolbarIdx === 10 ? 0 : -1}
                  onFocus={() => setActiveToolbarIdx(10)}
                  variant="ghost"
                  size="sm"
                  aria-label="More formatting and font options"
                  title="Blocks & selection font"
                  className="h-11 shrink-0 px-2.5 text-xs lg:h-8"
                >
                  More
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-3 space-y-3" align="start">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Block &amp; inline styles</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      type="button"
                      variant={editor?.isActive('underline') ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => editor?.chain().focus().toggleUnderline().run()}
                      aria-pressed={!!editor?.isActive('underline')}
                      className="gap-1.5 justify-start"
                    >
                      <Underline className="h-3.5 w-3.5" aria-hidden="true" />
                      Underline
                    </Button>
                    <Button
                      type="button"
                      variant={editor?.isActive('orderedList') ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                      aria-pressed={!!editor?.isActive('orderedList')}
                      className="gap-1.5 justify-start"
                    >
                      <ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
                      Numbered
                    </Button>
                    <Button
                      type="button"
                      variant={editor?.isActive('blockquote') ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                      aria-pressed={!!editor?.isActive('blockquote')}
                      className="gap-1.5 justify-start"
                    >
                      <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                      Quote
                    </Button>
                    <Button
                      type="button"
                      variant={editor?.isActive('codeBlock') ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
                      aria-pressed={!!editor?.isActive('codeBlock')}
                      className="gap-1.5 justify-start"
                    >
                      <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Code
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => editor?.chain().focus().setHorizontalRule().run()}
                      className="gap-1.5 justify-start col-span-2"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      Horizontal divider
                    </Button>
                  </div>
                </div>
                <Separator />
                <div className="space-y-1.5">
                  <Label htmlFor="editor-font-select" className="text-xs text-muted-foreground">
                    Font for selected text
                  </Label>
                  <Select value={currentFontMark} onValueChange={handleFontSelect}>
                    <SelectTrigger
                      id="editor-font-select"
                      aria-label="Font for selected text"
                      className="h-8 w-full text-xs"
                    >
                      <SelectValue placeholder="Default font" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">Notebook default (Settings)</SelectItem>
                      {FONT_OPTIONS.map((font) => (
                        <SelectItem key={font.label} value={font.value}>
                          {font.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </PopoverContent>
            </Popover>
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            {/* Grouped AI Actions menu with live scope cue */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isAiActionPending}
                  className="gap-1.5 h-11 lg:h-8"
                >
                  {isAiActionPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  )}
                  AI Actions
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-xs tabular-nums text-muted-foreground">
                  {selectionInfo.hasSelection
                    ? `Applies to ${selectionInfo.wordCount} selected word${selectionInfo.wordCount === 1 ? '' : 's'}`
                    : 'Applies to entire note'}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground py-1">
                  Edit
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={() => triggerAiAction('improve', 'Improved writing')}>
                  <PenLine className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  Improve writing
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => triggerAiAction('fix_grammar', 'Grammar fix')}>
                  <SpellCheck2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  Fix spelling &amp; grammar
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground py-1">
                  Synthesize
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={() => triggerAiAction('summarize', 'Summary')}>
                  <Sparkles className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  Summarize
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => triggerAiAction('extract_tasks', 'Action items')}>
                  <ListChecks className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  Extract action items
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => triggerAiAction('expand', 'Expanded draft')}>
                  <Maximize2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  Expand ideas
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <SaveIndicator status={saveStatus} onRetry={onManualSave} />

            {(isManualSaveMode || saveStatus === 'unsaved' || saveStatus === 'error') && (
              <Button
                type="button"
                size="sm"
                variant={saveStatus === 'unsaved' || saveStatus === 'error' ? 'default' : 'outline'}
                onClick={onManualSave}
                disabled={saveStatus === 'saving'}
                title="Save note"
                className="gap-1.5 h-11 lg:h-8"
              >
                {saveStatus === 'saving' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Save
              </Button>
            )}

            {/* Note overflow menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Note actions"
                  title="Note actions"
                  className="h-11 w-11 lg:h-8 lg:w-8"
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  onClick={() => onReindexNote(selectedNote.id)}
                  disabled={isReindexing}
                >
                  <RefreshCw className={`mr-2 h-3.5 w-3.5 ${isReindexing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {isReindexing ? 'Syncing with Copilot...' : 'Sync with Copilot'}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => onDeleteNote(selectedNote.id)}
                  disabled={isDeleting}
                  className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                >
                  <Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  Delete note
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Inline AI undo feedback */}
        {isLocalAiActionPending && webLlmState.status === 'loading' && (
          <div
            role="status"
            className="preview-enter rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Cpu className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                Downloading browser model ({Math.round((webLlmState.progress || 0) * 100)}%)...
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  localAiAbortRef.current?.abort();
                  void cancelWebLlmDownload().then((cancelled) => {
                    if (cancelled) {
                      toast.info('Model download stopped and partial files removed');
                    }
                  });
                }}
                className="h-8 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                Stop download
              </Button>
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

        {aiUndoBanner && !aiPreview && (
          <div
            role="status"
            className="preview-enter flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-xs text-muted-foreground"
          >
            <span>{aiUndoBanner}</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  editor?.commands.undo();
                  setAiUndoBanner(null);
                }}
                className="inline-flex min-h-8 items-center gap-1 rounded px-2 font-medium text-primary underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
                Undo
              </button>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setAiUndoBanner(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* AI Action Preview (bound to source noteId with collapsible original context) */}
        {aiPreview && aiPreview.noteId === selectedNote.id && (
          <div className="preview-enter rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-primary flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                AI Action: {aiPreview.actionLabel}
              </span>
              <div className="ml-auto flex items-center gap-2 min-w-0">
                {previewProviderLabel && (
                  <span
                    className="truncate text-[11px] font-normal text-muted-foreground tabular-nums"
                    title={`Generated via ${previewProviderLabel}`}
                  >
                    via {previewProviderLabel}
                  </span>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Dismiss AI preview"
                  title="Dismiss preview"
                  className="h-9 w-9 lg:h-8 lg:w-8"
                  onClick={() => setAiPreview(null)}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className="rounded-md border border-border/70 bg-background/70 px-3 py-2 text-xs">
              <button
                type="button"
                aria-expanded={showOriginalCompare}
                onClick={() => setShowOriginalCompare((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                <span>Compare against original {aiPreview.hadSelection ? 'selection' : 'note'}</span>
                {showOriginalCompare ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
              </button>
              {showOriginalCompare && (
                <p className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap border-t border-border/60 pt-2 text-muted-foreground">
                  {aiPreview.originalText}
                </p>
              )}
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg bg-background p-3.5 text-sm leading-6 border">
              <MarkdownMessage content={aiPreview.result} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={preferReplace ? 'outline' : 'default'}
                onClick={applyAiPreviewAppend}
                className="gap-1.5"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Insert below
              </Button>
              <Button
                type="button"
                size="sm"
                variant={preferReplace ? 'default' : 'outline'}
                onClick={applyAiPreviewReplace}
                className="gap-1.5"
              >
                {aiPreview.hadSelection ? 'Replace selection' : 'Replace note'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => void handleCopyPreview()}>
                {copiedPreview ? (
                  <Check className="mr-1.5 h-3.5 w-3.5 text-primary" aria-hidden="true" />
                ) : (
                  <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedPreview ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        )}

        {/* Unified paper-first note sheet (title + prose without nested boxes) */}
        <div className="pt-2 space-y-3">
          {previousNote && (
            <div className="preview-enter">
              <button
                type="button"
                onClick={onReturnToPreviousNote}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to {previousNote.title}
              </button>
            </div>
          )}

          <div
            ref={sheetRef}
            className="rounded-xl bg-card/90 border border-border/70 px-5 py-6 sm:px-10 sm:py-8 shadow-2xs space-y-5"
          >
            <textarea
              ref={titleRef}
              id="note-title"
              rows={1}
              dir="auto"
              maxLength={200}
              aria-label="Note title"
              value={titleDraft}
              onChange={(event) => onTitleChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  editor?.commands.focus('start');
                }
              }}
              placeholder="Untitled Note"
              className="w-full resize-none overflow-hidden break-words bg-transparent font-serif text-[1.875rem] sm:text-[2.25rem] font-semibold leading-[1.15] tracking-tight text-foreground placeholder:text-muted-foreground border-b border-border/70 pb-3 focus:border-primary focus:outline-none transition-colors text-balance"
            />

            <div className={`${DEFAULT_FONT_CLASS[defaultFont]}`}>
              <EditorContent editor={editor} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-6 text-xs tabular-nums text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <span>{formatCount(noteWordCount)} {noteWordCount === 1 ? 'word' : 'words'}</span>
              {lastUpdatedLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Updated {lastUpdatedLabel}</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span title="Controls whether Copilot Notebook mode can quote and cite this note">
                {selectedNote.is_embedded ? 'Searchable by Copilot' : 'Not synced with Copilot'}
              </span>
              {!selectedNote.is_embedded && (
                <button
                  type="button"
                  onClick={() => onReindexNote(selectedNote.id)}
                  disabled={isReindexing}
                  title="Sync this note so Copilot can quote and cite it"
                  className="inline-flex min-h-9 lg:min-h-7 items-center rounded px-2 font-medium text-primary underline hover:opacity-80 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {isReindexing ? 'Syncing...' : 'Sync now'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <AiActionErrorPopup
        error={aiError}
        activeEngine={resolvedAiEngine}
        isRetrying={isAiActionPending}
        onRetry={() => {
          if (!aiError) return;
          void triggerAiAction(aiError.action, aiError.actionLabel, {
            keepErrorWhileRetrying: true,
          });
        }}
        onDismiss={() => setAiError(null)}
        onFocusEditor={() => {
          setAiError(null);
          editor?.commands.focus('end');
        }}
        onSwitchEngineAndRetry={
          onAiEngineChange
            ? (nextEngine) => {
                if (!aiError) return;
                onAiEngineChange(nextEngine);
                void triggerAiAction(aiError.action, aiError.actionLabel, {
                  keepErrorWhileRetrying: true,
                  engineOverride: nextEngine,
                });
              }
            : undefined
        }
        onOpenSettings={
          onOpenSettings
            ? () => {
                setAiError(null);
                onOpenSettings();
              }
            : undefined
        }
      />
      <WebLlmDownloadDialog
        open={!!pendingWebLlmAction}
        modelId={pendingWebLlmAction?.modelId ?? getWebLlmModel()}
        confirmLabel="Download & run"
        onCancel={() => setPendingWebLlmAction(null)}
        onSwitchToAuto={
          onAiEngineChange
            ? () => {
                const pending = pendingWebLlmAction;
                setPendingWebLlmAction(null);
                onAiEngineChange('auto');
                if (pending) {
                  void triggerAiAction(pending.action, pending.actionLabel, {
                    skipDownloadConfirm: true,
                    engineOverride: 'auto',
                  });
                }
              }
            : undefined
        }
        onConfirm={() => {
          const pending = pendingWebLlmAction;
          setPendingWebLlmAction(null);
          if (pending) {
            void triggerAiAction(pending.action, pending.actionLabel, {
              skipDownloadConfirm: true,
            });
          }
        }}
      />
    </main>
  );
});
