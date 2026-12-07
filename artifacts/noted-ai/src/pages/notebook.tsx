import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import type { ImperativePanelHandle } from 'react-resizable-panels';
import {
  getGetNotebookQueryKey,
  getGetNotebookStatsQueryKey,
  getListNotesQueryKey,
  getListOcrFilesQueryKey,
  useCreateNote,
  useCreateOcrFile,
  useDeleteNote,
  useDeleteOcrFile,
  useEmbedNote,
  useGetNotebook,
  useGetNotebookStats,
  useGetProfile,
  useListNotes,
  useListOcrFiles,
  useOcrImage,
  useUpdateNote,
} from '@workspace/api-client-react';
import { supabase } from '@/lib/supabase';
import { useDebounce } from '@/hooks/use-debounce';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  getAutoRoutingMode,
  getAutoSaveDelayMs,
  getEditorFontPreference,
  getLocalAiEnginePreference,
  getOllamaBaseUrl,
  getOllamaModel,
  getOllamaOcrModel,
  getWebLlmModel,
  setLocalAiEnginePreference,
  type AiEnginePreference,
} from '@/lib/preferences';
import {
  assessChatIntensity,
  shouldUseCachedWebLlmInAutoMode,
} from '@/lib/ai-routing';
import {
  cancelWebLlmDownload,
  getWebLlmState,
  isWebLlmModelCachedOrLoaded,
  streamWebLlmChat,
  subscribeWebLlmState,
  type WebLlmState,
} from '@/lib/webllm';
import { WebLlmDownloadDialog } from '@/components/webllm-download-dialog';
import { resolveWebChatCapability } from '@/lib/ai-capabilities';
import { apiUrl } from '@/lib/api-url';
import { escapeHtml, markdownToHtml } from '@/lib/markdown';
import {
  isVisionCapableOllamaModel,
  resolveOcrCapability,
  resolveOcrOllamaModel,
  type OllamaProbeSummary,
} from '@/lib/ocr-capability';
import {
  callOllamaChatBrowser,
  probeOllamaBrowser,
  probeOllamaHybrid,
  shouldUseBrowserDirectOllama,
  streamOllamaChatBrowser,
} from '@/lib/ollama-client';
import { formatCount, getErrorMessage } from '@/lib/resilience';
import { FontFamilyMark } from '@/components/notebook/font-family-mark';
import { HighlightMark } from '@/components/notebook/highlight-mark';
import { NotesSidebar, type UploadedOcrFile } from '@/components/notebook/notes-sidebar';
import { NotebookEditor } from '@/components/notebook/notebook-editor';
import {
  AiCopilotPanel,
  type ChatErrorKind,
  type ChatMessage,
  type ChatMode,
} from '@/components/notebook/ai-copilot';
import type { SaveStatus } from '@/components/save-indicator';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Loader2,
  MessageSquare,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Settings,
  Trash2,
  WifiOff,
} from 'lucide-react';

const MAX_OCR_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_OCR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const OCR_PROMPT =
  'Transcribe ALL text visible in this image or document verbatim from start to finish. ' +
  'Do not summarize, skip lines, or truncate. Preserve logical paragraphs separated by blank lines. ' +
  'Return only the extracted text without extra commentary.';

async function sha256Text(value: string): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const DEFAULT_COPILOT_GREETING: ChatMessage = {
  id: 'greeting-0',
  role: 'assistant',
  content:
    'Ask anything grounded in the notes of this notebook, or switch to Web & General for broader context.',
};

function createMsgId() {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getNotebookIdFromPath(pathname: string) {
  const match = pathname.match(/^\/notebook\/([^/]+)/);
  return match?.[1] ?? null;
}

/** Convert extracted OCR text into proper <p> blocks so headings only affect individual lines/paragraphs */
function ocrTextToHtml(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1]!.length > 0));

  if (lines.length === 0) return '<p></p>';
  return lines.map((line) => (line ? `<p>${escapeHtml(line)}</p>` : '<p></p>')).join('');
}

function getOcrStorageKey(notebookId: string) {
  return `noesis_ocr_files_${notebookId}`;
}

function getCopilotStorageKey(notebookId: string) {
  return `noesis_copilot_${notebookId}`;
}

function loadCachedOcrFiles(notebookId: string): UploadedOcrFile[] {
  try {
    const raw = localStorage.getItem(getOcrStorageKey(notebookId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((item) => ({ ...item, canRetry: false }))
      : [];
  } catch {
    return [];
  }
}

function saveCachedOcrFiles(notebookId: string, files: UploadedOcrFile[]) {
  try {
    const serializable = files
      .filter((f) => f.status !== 'extracting')
      .map(({ previewUrl: _previewUrl, canRetry: _canRetry, ...rest }) => rest);
    localStorage.setItem(getOcrStorageKey(notebookId), JSON.stringify(serializable));
  } catch {
    // Ignore storage quota issues
  }
}

function loadCopilotSession(notebookId: string): { mode: ChatMode; messages: ChatMessage[] } {
  try {
    const raw = sessionStorage.getItem(getCopilotStorageKey(notebookId));
    if (!raw) return { mode: 'notebook', messages: [DEFAULT_COPILOT_GREETING] };
    const parsed = JSON.parse(raw) as { mode?: ChatMode; messages?: ChatMessage[] };
    const mode: ChatMode = parsed.mode === 'web' ? 'web' : 'notebook';
    const messages =
      Array.isArray(parsed.messages) && parsed.messages.length > 0
        ? parsed.messages.slice(-50)
        : [DEFAULT_COPILOT_GREETING];
    return { mode, messages };
  } catch {
    return { mode: 'notebook', messages: [DEFAULT_COPILOT_GREETING] };
  }
}

function saveCopilotSession(notebookId: string, mode: ChatMode, messages: ChatMessage[]) {
  try {
    sessionStorage.setItem(
      getCopilotStorageKey(notebookId),
      JSON.stringify({ mode, messages: messages.slice(-50) }),
    );
  } catch {
    // Ignore sessionStorage quota issues
  }
}

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result ?? '');
      resolve(value.includes(',') ? value.split(',')[1] ?? '' : value);
    };
    reader.onerror = () => reject(new Error('Could not read file from disk'));
    reader.readAsDataURL(file);
  });
}

/** Downscale & JPEG-compress oversized OCR images cleanly to reduce vision API token cost. */
async function prepareOcrUploadPayload(
  file: File,
  mimeType: string,
): Promise<{ base64: string; mimeType: string }> {
  const MAX_EDGE_PX = 1600;
  const COMPRESS_THRESHOLD_BYTES = 350 * 1024;

  if (mimeType === 'application/pdf' || file.size <= COMPRESS_THRESHOLD_BYTES) {
    return { base64: await readFileAsBase64(file), mimeType };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to decode image'));
        image.src = objectUrl;
      });

      const longest = Math.max(img.naturalWidth, img.naturalHeight);
      const scale = longest > MAX_EDGE_PX ? MAX_EDGE_PX / longest : 1;
      const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { base64: await readFileAsBase64(file), mimeType };
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.85),
      );
      if (blob && blob.size < file.size) {
        return { base64: await readFileAsBase64(blob), mimeType: 'image/jpeg' };
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Fall back to original file encoding if canvas resize is unavailable
  }

  return { base64: await readFileAsBase64(file), mimeType };
}

function resolveOcrMimeType(file: File): string | null {
  const type = (file.type || '').toLowerCase();
  if (ALLOWED_OCR_MIME_TYPES.has(type)) {
    return type === 'image/jpg' ? 'image/jpeg' : type;
  }
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  return null;
}

const CHAT_THINKING_TIMEOUT_MS = 48_000;
const CHAT_STREAM_IDLE_TIMEOUT_MS = 32_000;
const CHAT_TIMEOUT_MESSAGE =
  'AI response timed out. No response was received — please retry or switch AI engines.';

function classifyChatError(
  status: number | undefined,
  message: string,
  hasSession: boolean,
): ChatErrorKind {
  const lower = message.toLowerCase();
  if (
    status === 408 ||
    status === 504 ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('took too long') ||
    lower.includes('stalled')
  ) {
    return 'timeout';
  }
  if (status === 401 && !hasSession) {
    return 'auth';
  }
  if (
    lower.includes('cannot reach ollama') ||
    lower.includes('econnrefused') ||
    (lower.includes('ollama') && lower.includes('not installed'))
  ) {
    return 'server';
  }
  if (
    status === 429 ||
    status === 503 ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('tokens per minute') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('high demand') ||
    lower.includes('unavailable')
  ) {
    return 'rate_limit';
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
    return 'byok';
  }
  if (status === undefined || lower.includes('failed to fetch') || lower.includes('network') || lower.includes('offline')) {
    return 'network';
  }
  return 'server';
}

export default function NotebookWorkspace() {
  const [location, setLocation] = useLocation();
  const notebookId = getNotebookIdFromPath(location);
  const isMobile = useIsMobile(1024);
  const queryClient = useQueryClient();

  const isHydratingRef = useRef(false);
  const lastSavedRef = useRef<{ noteId: string; title: string; content: string; plainText: string } | null>(null);
  const activeNoteIdRef = useRef<string | null>(null);
  const activeNotebookIdRef = useRef<string | null>(notebookId);
  const previewUrlsRef = useRef<Map<string, string>>(new Map());
  const ocrFileCacheRef = useRef<Map<string, File>>(new Map());
  const chatAbortRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const copilotInputRef = useRef<HTMLTextAreaElement | null>(null);
  const emptyUploadInputRef = useRef<HTMLInputElement | null>(null);
  const leftPanelRef = useRef<ImperativePanelHandle | null>(null);
  const rightPanelRef = useRef<ImperativePanelHandle | null>(null);
  const pendingFocusTargetRef = useRef<'search' | 'copilot' | null>(null);

  const autoSaveDelayMs = useMemo(() => getAutoSaveDelayMs(), []);
  const defaultFont = useMemo(() => getEditorFontPreference(), []);

  const notebookQuery = useGetNotebook(notebookId ?? '', {
    query: { enabled: !!notebookId, queryKey: getGetNotebookQueryKey(notebookId ?? '') },
  });
  const statsQuery = useGetNotebookStats(notebookId ?? '', {
    query: { enabled: !!notebookId, queryKey: getGetNotebookStatsQueryKey(notebookId ?? '') },
  });
  const notesQuery = useListNotes(notebookId ?? '', {
    query: { enabled: !!notebookId, queryKey: getListNotesQueryKey(notebookId ?? '') },
  });
  const profileQuery = useGetProfile();
  const ocrFilesQuery = useListOcrFiles(notebookId ?? '', {
    query: { enabled: !!notebookId, queryKey: getListOcrFilesQueryKey(notebookId ?? '') },
  });

  const createNote = useCreateNote();
  const deleteNote = useDeleteNote();
  const embedNote = useEmbedNote();
  const ocrImage = useOcrImage();
  const updateNote = useUpdateNote();
  const createOcrFile = useCreateOcrFile();
  const deleteOcrFile = useDeleteOcrFile();

  const notes = notesQuery.data ?? [];
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const selectedNote = useMemo(
    () => notes.find((note) => note.id === selectedNoteId) ?? notes[0] ?? null,
    [notes, selectedNoteId],
  );
  activeNoteIdRef.current = selectedNote?.id ?? null;
  activeNotebookIdRef.current = notebookId;

  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [plainTextDraft, setPlainTextDraft] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [noteToDelete, setNoteToDelete] = useState<string | null>(null);
  const [pendingSwitchAction, setPendingSwitchAction] = useState<(() => void) | null>(null);
  const [isSavingBeforeSwitch, setIsSavingBeforeSwitch] = useState(false);
  const [citationReturnNote, setCitationReturnNote] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false);
  const [isRightCollapsed, setIsRightCollapsed] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const [chatMode, setChatMode] = useState<ChatMode>(() =>
    notebookId ? loadCopilotSession(notebookId).mode : 'notebook',
  );
  const [aiEngine, setAiEngine] = useState<AiEnginePreference>(
    () => getLocalAiEnginePreference() ?? 'auto',
  );
  const ollamaBaseUrl = getOllamaBaseUrl();
  const ollamaModel = getOllamaModel();
  const ollamaOcrModel = getOllamaOcrModel();
  const autoRoutingMode = getAutoRoutingMode();
  const ollamaStatusQuery = useQuery<OllamaProbeSummary>({
    queryKey: ['ollama-status', ollamaBaseUrl],
    enabled: aiEngine === 'ollama' || (aiEngine === 'auto' && autoRoutingMode === 'smart_hybrid'),
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const result = await probeOllamaHybrid({
        baseUrl: ollamaBaseUrl,
        accessToken: session?.access_token,
      });
      return {
        available: result.available,
        models: result.models,
        visionModels: result.visionModels ?? [],
      };
    },
  });
  const ocrCapability = useMemo(
    () =>
      resolveOcrCapability({
        aiEngine,
        ollamaModel,
        ollamaOcrModel,
        webLlmModel: getWebLlmModel(),
        ollamaStatus: ollamaStatusQuery.data,
        isCheckingOllama: ollamaStatusQuery.isFetching,
      }),
    [aiEngine, ollamaModel, ollamaOcrModel, ollamaStatusQuery.data, ollamaStatusQuery.isFetching],
  );
  const webChatCapability = useMemo(() => resolveWebChatCapability(aiEngine), [aiEngine]);
  const effectiveChatMode: ChatMode = webChatCapability.supported ? chatMode : 'notebook';
  const chatModeRef = useRef(chatMode);
  chatModeRef.current = chatMode;
  const [webLlmState, setWebLlmState] = useState<WebLlmState>(() => getWebLlmState());
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    notebookId ? loadCopilotSession(notebookId).messages : [DEFAULT_COPILOT_GREETING],
  );
  const [chatInput, setChatInput] = useState('');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [isChatSending, setIsChatSending] = useState(false);
  const [chatCooldowns, setChatCooldowns] = useState<Partial<Record<AiEnginePreference, number>>>({});
  const [cooldownNowMs, setCooldownNowMs] = useState(() => Date.now());
  const [pendingWebLlmChat, setPendingWebLlmChat] = useState<{
    prompt: string;
    modelId: string;
  } | null>(null);
  const checkingWebLlmChatRef = useRef(false);
  const [isProcessingUpload, setIsProcessingUpload] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [uploadedOcrFiles, setUploadedOcrFiles] = useState<UploadedOcrFile[]>([]);
  const isSwitchingSaveRef = useRef(false);

  useEffect(() => {
    return subscribeWebLlmState(setWebLlmState);
  }, []);

  useEffect(() => {
    const now = Date.now();
    const hasActiveCooldown = Object.values(chatCooldowns).some((until) => (until ?? 0) > now);
    if (!hasActiveCooldown) return;

    setCooldownNowMs(now);
    const intervalId = window.setInterval(() => {
      const current = Date.now();
      setCooldownNowMs(current);
      setChatCooldowns((prev) => {
        const next: Partial<Record<AiEnginePreference, number>> = {};
        let changed = false;
        for (const [key, until] of Object.entries(prev) as Array<[AiEnginePreference, number | undefined]>) {
          if (until && until > current) {
            next[key] = until;
          } else if (until !== undefined) {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 250);

    return () => window.clearInterval(intervalId);
  }, [chatCooldowns]);

  const activeCooldownUntil = chatCooldowns[aiEngine] ?? 0;
  const activeChatCooldownSeconds =
    activeCooldownUntil > cooldownNowMs
      ? Math.max(1, Math.ceil((activeCooldownUntil - cooldownNowMs) / 1000))
      : 0;

  useEffect(() => {
    if (!profileQuery.data?.preferred_ai_provider) return;
    if (!getLocalAiEnginePreference()) {
      setAiEngine(profileQuery.data.preferred_ai_provider);
    }
  }, [profileQuery.data?.preferred_ai_provider]);

  useEffect(() => {
    if (!webChatCapability.supported && chatMode === 'web') {
      setChatMode('notebook');
    }
  }, [webChatCapability.supported, chatMode]);

  const handleAiEngineChange = useCallback((nextEngine: AiEnginePreference) => {
    const nextWebCap = resolveWebChatCapability(nextEngine);
    setAiEngine(nextEngine);
    setLocalAiEnginePreference(nextEngine);
    const labelMap: Record<AiEnginePreference, string> = {
      auto: 'Auto (Cloud / Local)',
      ollama: 'Ollama (Free Local)',
      webllm: 'WebLLM (In-Browser)',
      gemini: 'Google Gemini',
      openai: 'OpenAI',
      claude: 'Claude',
    };
    if (!nextWebCap.supported && chatModeRef.current === 'web') {
      setChatMode('notebook');
      toast.success(
        `Switched to ${labelMap[nextEngine]} — using Notebook mode (internet chat disabled for local models)`,
      );
      return;
    }
    toast.success(`Switched AI engine to ${labelMap[nextEngine]}`);
  }, []);

  // Reset per-notebook UI state and hydrate Copilot session when notebookId changes
  useEffect(() => {
    lastSavedRef.current = null;
    setIsNotesOpen(false);
    setIsChatOpen(false);
    setCitationReturnNote(null);
    setPendingSwitchAction(null);
    setNoteToDelete(null);

    if (!notebookId) return;
    const restored = loadCopilotSession(notebookId);
    setChatMode(restored.mode);
    setMessages(restored.messages);
  }, [notebookId]);

  // Persist Copilot session across Settings round-trips
  useEffect(() => {
    if (!notebookId) return;
    saveCopilotSession(notebookId, effectiveChatMode, messages);
  }, [notebookId, effectiveChatMode, messages]);

  // Abort active stream and revoke object URLs on unmount or notebook change
  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
      for (const url of previewUrlsRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      previewUrlsRef.current.clear();
    };
  }, [notebookId]);

  // Hydrate persisted OCR upload history (DB is canonical; localStorage only used if DB fetch errors)
  useEffect(() => {
    if (!notebookId) return;
    if (ocrFilesQuery.isSuccess) {
      const dbMapped: UploadedOcrFile[] = (ocrFilesQuery.data ?? []).map((row) => ({
        id: row.id,
        name: row.file_name,
        mimeType: row.mime_type,
        size: row.file_size,
        status: row.status,
        noteId: row.note_id,
        errorMessage: row.error_message ?? undefined,
        canRetry: false,
      }));
      setUploadedOcrFiles(dbMapped);
      saveCachedOcrFiles(notebookId, dbMapped);
    } else if (ocrFilesQuery.isError) {
      const cached = loadCachedOcrFiles(notebookId);
      setUploadedOcrFiles(cached);
    }
  }, [notebookId, ocrFilesQuery.isSuccess, ocrFilesQuery.isError, ocrFilesQuery.data]);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          HTMLAttributes: {
            target: '_blank',
            rel: 'noopener noreferrer',
            class: 'text-primary underline underline-offset-2 cursor-pointer',
          },
        },
      }),
      FontFamilyMark,
      HighlightMark,
      Placeholder.configure({
        placeholder: 'Start writing your note...',
      }),
    ],
    content: selectedNote?.content ?? '',
    editorProps: {
      attributes: {
        'aria-label': 'Note content editor',
        dir: 'auto',
        class: 'w-full rounded-lg bg-transparent p-2 sm:p-3',
      },
      // Open links only with Cmd/Ctrl+click so plain clicks place the cursor cleanly for editing
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement | null)?.closest('a');
        if (anchor && anchor.href && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          window.open(anchor.href, '_blank', 'noopener,noreferrer');
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      if (isHydratingRef.current) return;
      setContentDraft(activeEditor.getHTML());
      setPlainTextDraft(activeEditor.getText({ blockSeparator: '\n' }));
      setSaveStatus('unsaved');
    },
  });

  const debouncedDraft = useDebounce(
    { noteId: selectedNote?.id ?? null, title: titleDraft, content: contentDraft, plainText: plainTextDraft },
    autoSaveDelayMs > 0 ? autoSaveDelayMs : 1000,
  );

  useEffect(() => {
    if (!notes.length) {
      setSelectedNoteId(null);
      return;
    }

    if (!selectedNoteId || !notes.some((note) => note.id === selectedNoteId)) {
      setSelectedNoteId(notes[0]!.id);
    }
  }, [notes, selectedNoteId]);

  useEffect(() => {
    if (!selectedNote) {
      setTitleDraft('');
      setContentDraft('');
      setPlainTextDraft('');
      setSaveStatus('idle');
      if (editor && !editor.isDestroyed) {
        isHydratingRef.current = true;
        editor.commands.setContent('');
        window.setTimeout(() => {
          isHydratingRef.current = false;
        }, 0);
      }
      return;
    }

    const isUntitledEmpty =
      selectedNote.title === 'Untitled Note' && !(selectedNote.plain_text ?? '').trim();
    setTitleDraft(isUntitledEmpty ? '' : selectedNote.title);
    setContentDraft(selectedNote.content ?? '');
    setPlainTextDraft(selectedNote.plain_text ?? '');
    setSaveStatus('saved');

    if (editor && !editor.isDestroyed) {
      isHydratingRef.current = true;
      editor.commands.setContent(selectedNote.content ?? '');
      window.setTimeout(() => {
        isHydratingRef.current = false;
      }, 0);
    }
  }, [editor, selectedNote?.id]);

  const isDraftDirty = useCallback(() => {
    if (!selectedNote) return false;
    const nextTitle = titleDraft.trim() || 'Untitled Note';
    const nextContent = (contentDraft || '').trim();
    const nextPlainText = (plainTextDraft || '').trim();

    const savedTitle = (selectedNote.title || '').trim();
    const savedContent = (selectedNote.content || '').trim();
    const savedPlainText = (selectedNote.plain_text || '').trim();

    const matchesDb =
      nextTitle === savedTitle &&
      (nextContent === savedContent ||
        (nextContent === '<p></p>' && !savedContent) ||
        (!nextContent && savedContent === '<p></p>')) &&
      nextPlainText === savedPlainText;

    const matchesLastSaved =
      lastSavedRef.current?.noteId === selectedNote.id &&
      lastSavedRef.current?.title === nextTitle &&
      lastSavedRef.current?.content === nextContent &&
      lastSavedRef.current?.plainText === nextPlainText;

    return !matchesDb && !matchesLastSaved;
  }, [selectedNote, titleDraft, contentDraft, plainTextDraft]);

  // Warn before closing/refreshing tab when unsaved changes or active save exist
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveStatus === 'saving' || isDraftDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [saveStatus, isDraftDirty]);

  const persistCurrentNoteDraft = useCallback(
    async (showSuccessToast = false): Promise<boolean> => {
      if (!notebookId || !selectedNote) return true;
      const targetNoteId = selectedNote.id;
      const targetNotebookId = notebookId;
      const nextTitle = titleDraft.trim() || 'Untitled Note';
      const nextContent = (contentDraft || '').trim();
      const nextPlainText = (plainTextDraft || '').trim();

      lastSavedRef.current = {
        noteId: targetNoteId,
        title: nextTitle,
        content: nextContent,
        plainText: nextPlainText,
      };
      setSaveStatus('saving');

      try {
        await updateNote.mutateAsync({
          noteId: targetNoteId,
          data: {
            title: nextTitle,
            content: contentDraft,
            plain_text: plainTextDraft,
          },
        });
        if (activeNoteIdRef.current === targetNoteId) {
          setSaveStatus('saved');
        }
        queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(targetNotebookId) });
        queryClient.invalidateQueries({ queryKey: getGetNotebookQueryKey(targetNotebookId) });
        queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(targetNotebookId) });
        if (showSuccessToast) toast.success('Note saved');
        return true;
      } catch {
        if (lastSavedRef.current?.noteId === targetNoteId) {
          lastSavedRef.current = null;
        }
        if (activeNoteIdRef.current === targetNoteId) {
          setSaveStatus('error');
        }
        toast.error('Could not save note changes');
        return false;
      }
    },
    [notebookId, selectedNote, titleDraft, contentDraft, plainTextDraft, updateNote, queryClient],
  );

  // Track browser connectivity and auto-retry unsaved edits upon reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (autoSaveDelayMs > 0 && isDraftDirty()) {
        void persistCurrentNoteDraft(false);
      }
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [autoSaveDelayMs, isDraftDirty, persistCurrentNoteDraft]);

  // Auto-save effect (disabled when user sets Auto-Save to Manual Only = 0)
  useEffect(() => {
    if (!notebookId || autoSaveDelayMs === 0) return;
    if (!selectedNote || debouncedDraft.noteId !== selectedNote.id) return;

    const targetNoteId = selectedNote.id;
    const targetNotebookId = notebookId;
    const nextTitle = debouncedDraft.title.trim() || 'Untitled Note';
    const nextContent = (debouncedDraft.content || '').trim();
    const nextPlainText = (debouncedDraft.plainText || '').trim();

    const savedTitle = (selectedNote.title || '').trim();
    const savedContent = (selectedNote.content || '').trim();
    const savedPlainText = (selectedNote.plain_text || '').trim();

    const isSameAsDB =
      nextTitle === savedTitle &&
      (nextContent === savedContent ||
        (nextContent === '<p></p>' && !savedContent) ||
        (!nextContent && savedContent === '<p></p>')) &&
      nextPlainText === savedPlainText;

    const isSameAsLastSaved =
      lastSavedRef.current?.noteId === targetNoteId &&
      lastSavedRef.current?.title === nextTitle &&
      lastSavedRef.current?.content === nextContent &&
      lastSavedRef.current?.plainText === nextPlainText;

    if (isSameAsDB || isSameAsLastSaved) return;

    lastSavedRef.current = {
      noteId: targetNoteId,
      title: nextTitle,
      content: nextContent,
      plainText: nextPlainText,
    };
    setSaveStatus('saving');

    updateNote.mutate(
      {
        noteId: targetNoteId,
        data: {
          title: nextTitle,
          content: debouncedDraft.content,
          plain_text: debouncedDraft.plainText,
        },
      },
      {
        onSuccess: () => {
          if (activeNoteIdRef.current === targetNoteId) {
            setSaveStatus('saved');
          }
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(targetNotebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookQueryKey(targetNotebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(targetNotebookId) });
        },
        onError: () => {
          if (lastSavedRef.current?.noteId === targetNoteId) {
            lastSavedRef.current = null;
          }
          if (activeNoteIdRef.current === targetNoteId) {
            setSaveStatus('error');
          }
          toast.error('Could not save note changes');
        },
      },
    );
  }, [debouncedDraft, notebookId, autoSaveDelayMs, queryClient, selectedNote, updateNote]);

  const handleManualSave = useCallback(() => {
    if (!notebookId) return;

    if (!selectedNote) {
      setSaveStatus('saving');
      createNote.mutate(
        {
          notebookId,
          data: {
            title: titleDraft.trim() || 'Untitled Note',
            content: contentDraft || '<p></p>',
            plain_text: plainTextDraft || '',
          },
        },
        {
          onSuccess: (note) => {
            setSelectedNoteId(note.id);
            setSaveStatus('saved');
            queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
            queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
            toast.success('Note created and saved');
          },
          onError: (error) => {
            setSaveStatus('error');
            toast.error(error.message || 'Failed to create note');
          },
        },
      );
      return;
    }

    void persistCurrentNoteDraft(true);
  }, [notebookId, selectedNote, titleDraft, contentDraft, plainTextDraft, createNote, persistCurrentNoteDraft, queryClient]);

  // Global keyboard shortcuts: Cmd/Ctrl+S (Save), Cmd/Ctrl+K (Search notes), Cmd/Ctrl+J (Focus Copilot)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        handleManualSave();
      } else if (key === 'k') {
        e.preventDefault();
        if (isMobile) {
          pendingFocusTargetRef.current = 'search';
          setIsNotesOpen(true);
        } else {
          if (isLeftCollapsed) leftPanelRef.current?.expand();
          window.setTimeout(() => searchInputRef.current?.focus(), 20);
        }
      } else if (key === 'j') {
        e.preventDefault();
        if (isMobile) {
          pendingFocusTargetRef.current = 'copilot';
          setIsChatOpen(true);
        } else {
          if (isRightCollapsed) rightPanelRef.current?.expand();
          window.setTimeout(() => copilotInputRef.current?.focus(), 20);
        }
      } else if (!isMobile && key === '[') {
        e.preventDefault();
        const panel = leftPanelRef.current;
        if (panel) {
          if (isLeftCollapsed) panel.expand();
          else panel.collapse();
        }
      } else if (!isMobile && key === ']') {
        e.preventDefault();
        const panel = rightPanelRef.current;
        if (panel) {
          if (isRightCollapsed) panel.expand();
          else panel.collapse();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleManualSave, isMobile, isLeftCollapsed, isRightCollapsed]);

  const runWithDirtyGuard = useCallback(
    (action: () => void) => {
      if (isSwitchingSaveRef.current) return;
      if (isDraftDirty()) {
        if (autoSaveDelayMs > 0) {
          isSwitchingSaveRef.current = true;
          void persistCurrentNoteDraft(false).then((savedOk) => {
            isSwitchingSaveRef.current = false;
            if (savedOk) {
              action();
            }
          });
        } else {
          setPendingSwitchAction(() => action);
        }
        return;
      }
      action();
    },
    [isDraftDirty, autoSaveDelayMs, persistCurrentNoteDraft],
  );

  const selectNote = useCallback(
    (noteId: string, fromCitation = false) => {
      if (!notes.some((n) => n.id === noteId)) {
        toast.error('This note was deleted.');
        return;
      }
      if (noteId === selectedNote?.id) {
        setIsNotesOpen(false);
        setIsChatOpen(false);
        return;
      }
      const prevNoteSnapshot =
        fromCitation && selectedNote
          ? { id: selectedNote.id, title: selectedNote.title || 'Previous note' }
          : null;

      runWithDirtyGuard(() => {
        setCitationReturnNote(prevNoteSnapshot);
        setSelectedNoteId(noteId);
        setIsNotesOpen(false);
        setIsChatOpen(false);
      });
    },
    [notes, selectedNote, runWithDirtyGuard],
  );

  const handleReturnToPreviousNote = useCallback(() => {
    if (!citationReturnNote) return;
    const targetId = citationReturnNote.id;
    setCitationReturnNote(null);
    selectNote(targetId, false);
  }, [citationReturnNote, selectNote]);

  const handleCreateNote = useCallback(() => {
    if (!notebookId || createNote.isPending) return;
    runWithDirtyGuard(() => {
      createNote.mutate(
        {
          notebookId,
          data: { title: 'Untitled Note', content: '<p></p>', plain_text: '' },
        },
        {
          onSuccess: (note) => {
            setCitationReturnNote(null);
            setSelectedNoteId(note.id);
            setIsNotesOpen(false);
            queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
            queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
            toast.success('Note created');
          },
          onError: (error) => toast.error(error.message || 'Failed to create note'),
        },
      );
    });
  }, [notebookId, runWithDirtyGuard, createNote, queryClient]);

  const confirmDeleteNote = () => {
    const activeNotebookId = notebookId;
    if (!activeNotebookId || !noteToDelete || deleteNote.isPending) return;

    const deletedId = noteToDelete;
    deleteNote.mutate(
      { noteId: deletedId },
      {
        onSuccess: () => {
          toast.success('Note deleted');
          if (citationReturnNote?.id === deletedId) {
            setCitationReturnNote(null);
          }
          if (selectedNoteId === deletedId) {
            setSelectedNoteId(notes.find((note) => note.id !== deletedId)?.id ?? null);
          }
          setUploadedOcrFiles((prev) => {
            const next = prev.map((item) =>
              item.noteId === deletedId ? { ...item, noteId: null } : item,
            );
            saveCachedOcrFiles(activeNotebookId, next);
            return next;
          });
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(activeNotebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(activeNotebookId) });
          queryClient.invalidateQueries({ queryKey: getListOcrFilesQueryKey(activeNotebookId) });
          setNoteToDelete(null);
        },
        onError: (error) => {
          toast.error(error.message || 'Failed to delete note');
          setNoteToDelete(null);
        },
      },
    );
  };

  const handleReindexNote = (noteId: string) => {
    const activeNotebookId = notebookId;
    if (!activeNotebookId) return;

    embedNote.mutate(
      { noteId },
      {
        onSuccess: (res) => {
          if (res.skipped) {
            toast.info(res.reason || 'Note too short to index');
          } else {
            toast.success('Note indexed for Copilot');
          }
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(activeNotebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(activeNotebookId) });
        },
        onError: (error) => toast.error(error.message || 'Failed to index note'),
      },
    );
  };

  const processSingleOcrFile = async (file: File, existingTempId?: string) => {
    const targetNotebookId = notebookId;
    if (!targetNotebookId) return;

    const resolvedMime = resolveOcrMimeType(file);
    const tempId =
      existingTempId ||
      `temp-${file.name}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    if (!resolvedMime) {
      const msg = 'Unsupported file type. Use PDF, PNG, JPG, or WEBP.';
      toast.error(`${file.name}: ${msg}`);
      setUploadedOcrFiles((prev) => [
        {
          id: tempId,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          status: 'error',
          errorMessage: msg,
          canRetry: false,
        },
        ...prev.filter((item) => item.id !== tempId),
      ]);
      return;
    }

    if (resolvedMime === 'application/pdf' && !ocrCapability.supportsPdf) {
      const msg =
        'PDF OCR is not supported by the active model. Upload a PNG, JPG, or WEBP image, or switch to Auto / Gemini / Claude.';
      toast.error(`${file.name}: ${msg}`);
      setUploadedOcrFiles((prev) => [
        {
          id: tempId,
          name: file.name,
          mimeType: resolvedMime,
          size: file.size,
          status: 'error',
          errorMessage: msg,
          canRetry: false,
        },
        ...prev.filter((item) => item.id !== tempId),
      ]);
      return;
    }

    if (file.size > MAX_OCR_FILE_BYTES) {
      const msg = 'File exceeds the 10 MB size limit.';
      toast.error(`${file.name}: ${msg}`);
      setUploadedOcrFiles((prev) => [
        {
          id: tempId,
          name: file.name,
          mimeType: resolvedMime,
          size: file.size,
          status: 'error',
          errorMessage: msg,
          canRetry: false,
        },
        ...prev.filter((item) => item.id !== tempId),
      ]);
      return;
    }

    ocrFileCacheRef.current.set(tempId, file);
    let previewUrl = previewUrlsRef.current.get(tempId);
    if (!previewUrl && resolvedMime !== 'application/pdf') {
      previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.set(tempId, previewUrl);
    }

    setUploadedOcrFiles((prev) => {
      const nextItem: UploadedOcrFile = {
        id: tempId,
        name: file.name,
        mimeType: resolvedMime,
        size: file.size,
        previewUrl,
        status: 'extracting',
        canRetry: true,
      };
      if (prev.some((item) => item.id === tempId)) {
        return prev.map((item) => (item.id === tempId ? nextItem : item));
      }
      return [nextItem, ...prev];
    });

    try {
      const prepared = await prepareOcrUploadPayload(file, resolvedMime);

      const activeOllamaBaseUrl = getOllamaBaseUrl();
      const activeOllamaModel = getOllamaModel();
      const activeOllamaOcrModel = getOllamaOcrModel();

      const runBrowserOllamaOcr = async () => {
        if (prepared.mimeType === 'application/pdf') {
          throw new Error(
            'Local Ollama does not support PDF OCR. Upload an image (PNG, JPG, WebP) with a vision model, or switch to Gemini or Claude.',
          );
        }
        const probe = ollamaStatusQuery.data?.available
          ? ollamaStatusQuery.data
          : await probeOllamaBrowser(activeOllamaBaseUrl);
        if (!probe.available) {
          throw new Error(
            ('error' in probe && typeof probe.error === 'string' && probe.error) ||
              'Cannot reach local Ollama. Start Ollama with a vision model or switch AI engines in Settings.',
          );
        }
        const resolvedModel =
          resolveOcrOllamaModel(activeOllamaOcrModel, activeOllamaModel, probe) ||
          probe.models[0] ||
          '';
        const hasVision =
          (probe.visionModels ?? []).includes(resolvedModel) ||
          isVisionCapableOllamaModel(resolvedModel);
        if (!hasVision) {
          throw new Error(
            `Ollama model "${resolvedModel || 'default'}" does not support image parsing. Pull an OCR/vision model (such as lightonocr, llama3.2-vision, or llava) or switch AI engine in Settings.`,
          );
        }
        const [ocrReply, fileHash] = await Promise.all([
          callOllamaChatBrowser({
            baseUrl: activeOllamaBaseUrl,
            model: resolvedModel,
            messages: [
              {
                role: 'user',
                content: OCR_PROMPT,
                images: [prepared.base64],
              },
            ],
          }),
          sha256Text(prepared.base64),
        ]);
        return { text: ocrReply.text, file_hash: fileHash, cached: false };
      };

      const useBrowserDirectOcr =
        shouldUseBrowserDirectOllama(activeOllamaBaseUrl) &&
        (aiEngine === 'ollama' ||
          (aiEngine === 'auto' && prepared.mimeType !== 'application/pdf' && !!activeOllamaOcrModel));

      let result: { text: string; file_hash?: string | null; cached?: boolean };
      if (useBrowserDirectOcr) {
        try {
          result = await runBrowserOllamaOcr();
        } catch (localOcrErr) {
          if (aiEngine !== 'auto') {
            throw localOcrErr;
          }
          result = await ocrImage.mutateAsync({
            data: {
              image_base64: prepared.base64,
              mime_type: prepared.mimeType,
              ollama_base_url: activeOllamaBaseUrl,
              ...(activeOllamaModel ? { ollama_model: activeOllamaModel } : {}),
              ...(activeOllamaOcrModel ? { ollama_ocr_model: activeOllamaOcrModel } : {}),
            } as Parameters<typeof ocrImage.mutateAsync>[0]['data'],
          });
        }
      } else {
        try {
          result = await ocrImage.mutateAsync({
            data: {
              image_base64: prepared.base64,
              mime_type: prepared.mimeType,
              ...(aiEngine !== 'auto' ? { provider: aiEngine } : {}),
              ollama_base_url: activeOllamaBaseUrl,
              ...(activeOllamaModel ? { ollama_model: activeOllamaModel } : {}),
              ...(activeOllamaOcrModel ? { ollama_ocr_model: activeOllamaOcrModel } : {}),
            } as Parameters<typeof ocrImage.mutateAsync>[0]['data'],
          });
        } catch (serverOcrErr) {
          const canFallbackToBrowserOllama =
            aiEngine === 'auto' &&
            prepared.mimeType !== 'application/pdf' &&
            shouldUseBrowserDirectOllama(activeOllamaBaseUrl) &&
            ((ollamaStatusQuery.data?.visionModels?.length ?? 0) > 0 || !!activeOllamaOcrModel);
          if (!canFallbackToBrowserOllama) {
            throw serverOcrErr;
          }
          result = await runBrowserOllamaOcr();
        }
      }

      if (activeNotebookIdRef.current !== targetNotebookId) return;

      if (!result.text.trim()) {
        throw new Error('No readable text found. Try a sharper scan or PDF.');
      }

      const noteTitle = file.name.replace(/\.[^.]+$/, '') || 'OCR Note';
      const newNote = await createNote.mutateAsync({
        notebookId: targetNotebookId,
        data: {
          title: noteTitle,
          content: ocrTextToHtml(result.text),
          plain_text: result.text,
        },
      });

      if (activeNotebookIdRef.current !== targetNotebookId) return;

      let persistedId = tempId;
      try {
        const savedRecord = await createOcrFile.mutateAsync({
          notebookId: targetNotebookId,
          data: {
            note_id: newNote.id,
            file_name: file.name,
            mime_type: resolvedMime,
            file_size: file.size,
            file_hash: result.file_hash ?? null,
            status: 'success',
            extracted_text: result.text,
          },
        });
        persistedId = savedRecord.id;
      } catch {
        // Local cache fallback still preserves record
      }

      ocrFileCacheRef.current.delete(tempId);
      if (previewUrl) {
        previewUrlsRef.current.set(persistedId, previewUrl);
        if (persistedId !== tempId) previewUrlsRef.current.delete(tempId);
      }

      setSelectedNoteId(newNote.id);
      setIsNotesOpen(false);
      queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(targetNotebookId) });
      queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(targetNotebookId) });
      queryClient.invalidateQueries({ queryKey: getListOcrFilesQueryKey(targetNotebookId) });
      toast.success(`Extracted "${file.name}" into "${noteTitle}"`);

      setUploadedOcrFiles((prev) => {
        const next = prev.map((item) =>
          item.id === tempId
            ? {
                ...item,
                id: persistedId,
                status: 'success' as const,
                noteId: newNote.id,
                canRetry: false,
                errorMessage: undefined,
              }
            : item,
        );
        saveCachedOcrFiles(targetNotebookId, next);
        return next;
      });
    } catch (error) {
      if (activeNotebookIdRef.current !== targetNotebookId) return;
      const message = error instanceof Error ? error.message : 'OCR extraction failed';
      toast.error(message);

      setUploadedOcrFiles((prev) => {
        const next = prev.map((item) =>
          item.id === tempId
            ? { ...item, status: 'error' as const, errorMessage: message, canRetry: true }
            : item,
        );
        saveCachedOcrFiles(targetNotebookId, next);
        return next;
      });
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files?.length || !notebookId) return;
    if (!ocrCapability.supported) {
      toast.error(
        ocrCapability.disabledReason ??
          'Document/image upload not supported by the model.',
      );
      return;
    }
    const targetNotebookId = notebookId;
    const fileList = Array.from(files);
    setIsProcessingUpload(true);
    setUploadProgress({ current: 1, total: fileList.length });
    for (let i = 0; i < fileList.length; i += 1) {
      if (activeNotebookIdRef.current !== targetNotebookId) break;
      setUploadProgress({ current: i + 1, total: fileList.length });
      await processSingleOcrFile(fileList[i]!);
    }
    if (activeNotebookIdRef.current === targetNotebookId) {
      setIsProcessingUpload(false);
      setUploadProgress(null);
    }
  };

  const handleRetryOcrFile = async (fileId: string) => {
    if (!ocrCapability.supported) {
      toast.error(
        ocrCapability.disabledReason ??
          'Document/image upload not supported by the model.',
      );
      return;
    }
    const file = ocrFileCacheRef.current.get(fileId);
    if (!file || isProcessingUpload) return;
    setIsProcessingUpload(true);
    await processSingleOcrFile(file, fileId);
    setIsProcessingUpload(false);
  };

  const handleRemoveOcrFile = (fileId: string) => {
    if (!notebookId) return;
    const preview = previewUrlsRef.current.get(fileId);
    if (preview) {
      URL.revokeObjectURL(preview);
      previewUrlsRef.current.delete(fileId);
    }
    ocrFileCacheRef.current.delete(fileId);

    setUploadedOcrFiles((prev) => {
      const next = prev.filter((f) => f.id !== fileId);
      saveCachedOcrFiles(notebookId, next);
      return next;
    });

    if (!fileId.startsWith('temp-') && !fileId.startsWith('local-')) {
      deleteOcrFile.mutate(
        { ocrFileId: fileId },
        {
          onError: () => toast.error('Could not remove import record from server'),
        },
      );
    }
  };

  const handleClearOcrFiles = () => {
    if (!notebookId) return;
    for (const item of uploadedOcrFiles) {
      const preview = previewUrlsRef.current.get(item.id);
      if (preview) {
        URL.revokeObjectURL(preview);
        previewUrlsRef.current.delete(item.id);
      }
      ocrFileCacheRef.current.delete(item.id);
      if (!item.id.startsWith('temp-') && !item.id.startsWith('local-')) {
        deleteOcrFile.mutate(
          { ocrFileId: item.id },
          {
            onError: () => toast.error(`Could not delete ${item.name} from server`),
          },
        );
      }
    }
    setUploadedOcrFiles([]);
    saveCachedOcrFiles(notebookId, []);
  };

  const handleCancelWebLlmDownload = useCallback(() => {
    chatAbortRef.current?.abort();
    void cancelWebLlmDownload().then((cancelled) => {
      if (cancelled) {
        toast.info('Model download stopped and partial files removed');
      }
    });
  }, []);

  const handleStopGeneration = () => {
    chatAbortRef.current?.abort();
    if (webLlmState.status === 'loading') {
      void cancelWebLlmDownload().then((cancelled) => {
        if (cancelled) {
          toast.info('Model download stopped and partial files removed');
        }
      });
    }
  };

  const handleClearChat = () => {
    if (isChatSending) return;
    const snapshot = messages;
    setMessages([DEFAULT_COPILOT_GREETING]);
    toast.info('Conversation cleared', {
      action: {
        label: 'Undo',
        onClick: () => setMessages(snapshot),
      },
    });
  };

  const handleInsertCopilotIntoNote = (content: string) => {
    if (!editor || editor.isDestroyed || !selectedNote) {
      toast.error('Select a note first to insert content');
      return;
    }
    const html = markdownToHtml(content);
    const { from, to } = editor.state.selection;
    if (editor.isEmpty) {
      editor.chain().focus().setContent(html).run();
    } else if (from !== to || from > 1) {
      editor.chain().focus().insertContent(html).run();
    } else {
      const endPos = editor.state.doc.content.size;
      editor.chain().focus().insertContentAt(endPos, html).run();
    }
    setIsChatOpen(false);
    toast.success('Inserted Copilot reply into note', {
      action: {
        label: 'Undo',
        onClick: () => editor.commands.undo(),
      },
    });
  };

  const sendChatMessage = async (
    prompt: string,
    options?: { skipDownloadConfirm?: boolean; engineOverride?: AiEnginePreference },
  ) => {
    if (!notebookId || !prompt.trim() || isChatSending || checkingWebLlmChatRef.current) return;

    const userMessage = prompt.trim();
    const targetEngine = options?.engineOverride ?? aiEngine;
    if ((chatCooldowns[targetEngine] ?? 0) > Date.now()) return;

    const triggerChatCooldown = (seconds: number, streamProvider?: string) => {
      const clamped = Math.max(1, Math.min(Math.ceil(seconds), 300));
      const until = Date.now() + clamped * 1000;
      setCooldownNowMs(Date.now());
      setChatCooldowns((prev) => {
        const next: Partial<Record<AiEnginePreference, number>> = {
          ...prev,
          [targetEngine]: Math.max(prev[targetEngine] ?? 0, until),
        };
        if (
          streamProvider === 'gemini' ||
          streamProvider === 'openai' ||
          streamProvider === 'claude' ||
          streamProvider === 'ollama' ||
          streamProvider === 'webllm'
        ) {
          next[streamProvider] = Math.max(prev[streamProvider] ?? 0, until);
        }
        return next;
      });
    };

    const parseRetrySecondsFromText = (text: string): number | undefined => {
      const match = text.match(/(?:wait(?:\s+about)?|retry\s+in)\s+(\d+)\s*s/i);
      if (!match?.[1]) return undefined;
      const secs = Number.parseInt(match[1], 10);
      return Number.isFinite(secs) && secs > 0 ? secs : undefined;
    };

    if (targetEngine === 'webllm' && !options?.skipDownloadConfirm) {
      const modelId = getWebLlmModel();
      checkingWebLlmChatRef.current = true;
      try {
        const alreadyAvailable = await isWebLlmModelCachedOrLoaded(modelId);
        if (!alreadyAvailable) {
          setPendingWebLlmChat({ prompt: userMessage, modelId });
          return;
        }
      } finally {
        checkingWebLlmChatRef.current = false;
      }
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine && targetEngine !== 'webllm' && targetEngine !== 'ollama') {
      const offlineMsg = 'You appear to be offline. Reconnect to ask Copilot.';
      toast.error(offlineMsg);
      setMessages((current) => [
        ...current,
        { id: createMsgId(), role: 'user', content: userMessage, mode: effectiveChatMode },
        {
          id: createMsgId(),
          role: 'assistant',
          content: offlineMsg,
          mode: effectiveChatMode,
          isError: true,
          errorKind: 'network',
          retryPrompt: userMessage,
        },
      ]);
      setChatInput('');
      return;
    }

    const activeMode = resolveWebChatCapability(targetEngine).supported ? chatMode : 'notebook';
    const historySnapshot = messages
      .filter((m) => !m.isError && m.content.trim().length > 0)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    const controller = new AbortController();
    chatAbortRef.current = controller;
    let httpStatus: number | undefined;
    let httpRetryAfterSeconds: number | undefined;
    let activeStreamProvider: string | undefined;
    let hadSession = true;
    let timeoutTriggered = false;
    let receivedToken = false;
    let receivedErrorEvent = false;
    let responseTimer: number | null = null;

    const clearResponseTimer = () => {
      if (responseTimer !== null) {
        window.clearTimeout(responseTimer);
        responseTimer = null;
      }
    };

    const armResponseTimer = (timeoutMs: number) => {
      clearResponseTimer();
      responseTimer = window.setTimeout(() => {
        timeoutTriggered = true;
        controller.abort();
      }, timeoutMs);
    };

    setIsChatSending(true);
    setMessages((current) => [
      ...current,
      { id: createMsgId(), role: 'user', content: userMessage, mode: activeMode },
      { id: createMsgId(), role: 'assistant', content: '', mode: activeMode },
    ]);
    setChatInput('');

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      hadSession = !!session?.access_token;

      const routingMode = getAutoRoutingMode();
      const chatIntensity = assessChatIntensity({
        message: userMessage,
        mode: activeMode,
        historyCount: historySnapshot.length,
      });
      const useCachedWebLlm = await shouldUseCachedWebLlmInAutoMode({
        activeEngine: targetEngine,
        routingMode,
        intensity: chatIntensity,
        ollamaAvailable: ollamaStatusQuery.data?.available,
        webLlmModelId: getWebLlmModel(),
      });

      const fetchGroundedContext = async (target: 'webllm' | 'ollama') => {
        armResponseTimer(CHAT_THINKING_TIMEOUT_MS);
        const ctxResponse = await fetch(apiUrl('/api/chat/context'), {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
          },
          body: JSON.stringify({
            notebook_id: notebookId,
            message: userMessage,
            mode: activeMode,
            history: historySnapshot,
            target,
          }),
        });

        httpStatus = ctxResponse.status;
        if (!ctxResponse.ok) {
          const rawText = await ctxResponse.text();
          let parsedMessage = rawText;
          try {
            const parsed = JSON.parse(rawText) as { error?: string };
            if (parsed?.error) parsedMessage = parsed.error;
          } catch {
            // Keep raw text
          }
          throw new Error(parsedMessage || `Failed to load notebook context for ${target}`);
        }

        const ctx = (await ctxResponse.json()) as {
          systemPrompt: string;
          recentHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
          citations: NonNullable<ChatMessage['citations']>;
        };
        clearResponseTimer();
        return ctx;
      };

      const appendAssistantToken = (token: string) => {
        setMessages((current) => {
          const lastIdx = current.length - 1;
          const last = current[lastIdx];
          if (!last || last.role !== 'assistant') return current;
          return [
            ...current.slice(0, lastIdx),
            { ...last, content: last.content + token },
          ];
        });
      };

      const setAssistantMeta = (
        provider: string,
        model: string | undefined,
        citations: NonNullable<ChatMessage['citations']>,
      ) => {
        setMessages((current) => {
          const lastIdx = current.length - 1;
          const last = current[lastIdx];
          if (!last || last.role !== 'assistant') return current;
          return [
            ...current.slice(0, lastIdx),
            {
              ...last,
              provider,
              ...(model ? { model } : {}),
              ...(citations.length ? { citations } : {}),
            },
          ];
        });
      };

      if (targetEngine === 'webllm' || useCachedWebLlm) {
        let webLlmEmittedToken = false;
        try {
          const ctx = await fetchGroundedContext('webllm');
          setAssistantMeta('webllm', getWebLlmModel(), ctx.citations ?? []);

          await streamWebLlmChat({
            modelId: getWebLlmModel(),
            messages: [
              { role: 'system', content: ctx.systemPrompt },
              ...ctx.recentHistory,
              { role: 'user', content: userMessage },
            ],
            signal: controller.signal,
            onToken: (token) => {
              if (token) webLlmEmittedToken = true;
              appendAssistantToken(token);
            },
          });
          return;
        } catch (webLlmErr) {
          if (
            !useCachedWebLlm ||
            webLlmEmittedToken ||
            timeoutTriggered ||
            controller.signal.aborted
          ) {
            throw webLlmErr;
          }
          clearResponseTimer();
        }
      }

      const activeOllamaBaseUrl = getOllamaBaseUrl();
      const ollamaModel = getOllamaModel();
      const useBrowserOllama =
        shouldUseBrowserDirectOllama(activeOllamaBaseUrl) &&
        (targetEngine === 'ollama' ||
          (targetEngine === 'auto' &&
            routingMode === 'smart_hybrid' &&
            chatIntensity === 'low' &&
            ollamaStatusQuery.data?.available === true));

      if (useBrowserOllama) {
        let ollamaEmittedToken = false;
        const isExplicitOllama = targetEngine === 'ollama';
        try {
          const ctx = await fetchGroundedContext('ollama');
          setAssistantMeta('ollama', ollamaModel || undefined, ctx.citations ?? []);
          armResponseTimer(CHAT_THINKING_TIMEOUT_MS);

          await streamOllamaChatBrowser({
            baseUrl: activeOllamaBaseUrl,
            model: ollamaModel,
            messages: [
              { role: 'system', content: ctx.systemPrompt },
              ...ctx.recentHistory,
              { role: 'user', content: userMessage },
            ],
            signal: controller.signal,
            onModelResolved: (resolvedModel) => {
              setAssistantMeta('ollama', resolvedModel, ctx.citations ?? []);
            },
            onToken: (token) => {
              if (token) {
                ollamaEmittedToken = true;
                receivedToken = true;
                armResponseTimer(CHAT_STREAM_IDLE_TIMEOUT_MS);
              }
              appendAssistantToken(token);
            },
          });
          clearResponseTimer();
          return;
        } catch (ollamaErr) {
          if (
            isExplicitOllama ||
            ollamaEmittedToken ||
            timeoutTriggered ||
            controller.signal.aborted
          ) {
            throw ollamaErr;
          }
          clearResponseTimer();
        }
      }

      armResponseTimer(CHAT_THINKING_TIMEOUT_MS);
      const response = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          notebook_id: notebookId,
          message: userMessage,
          mode: activeMode,
          history: historySnapshot,
          ...(targetEngine !== 'auto'
            ? { provider: targetEngine }
            : { routing_mode: routingMode }),
          ollama_base_url: activeOllamaBaseUrl,
          ...(ollamaModel ? { ollama_model: ollamaModel } : {}),
        }),
      });

      httpStatus = response.status;

      if (!response.ok || !response.body) {
        const rawText = await response.text();
        let parsedMessage = rawText;
        const headerRetry = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
        if (Number.isFinite(headerRetry) && headerRetry > 0) {
          httpRetryAfterSeconds = headerRetry;
        }
        try {
          const parsed = JSON.parse(rawText) as { error?: string; retryAfterSeconds?: number };
          if (parsed?.error) parsedMessage = parsed.error;
          if (typeof parsed?.retryAfterSeconds === 'number' && parsed.retryAfterSeconds > 0) {
            httpRetryAfterSeconds = parsed.retryAfterSeconds;
          }
        } catch {
          // Keep raw text
        }
        throw new Error(parsedMessage || 'Chat request failed');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const handleSseBlock = (block: string) => {
        const dataLines = block
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .filter((line) => line.length > 0 && line !== '[DONE]');

        if (dataLines.length === 0) return;

        let payload:
          | { type: 'meta'; provider?: string; model?: string; autoSwitchedToLocal?: boolean }
          | { type: 'citations'; citations: NonNullable<ChatMessage['citations']> }
          | { type: 'web_citations'; citations: NonNullable<ChatMessage['webCitations']> }
          | { type: 'token'; content: string }
          | { type: 'error'; error: string; status?: number; code?: string; retryAfterSeconds?: number }
          | { type: 'done' };

        try {
          payload = JSON.parse(dataLines.join('\n'));
        } catch {
          return;
        }

        if (payload.type === 'meta') {
          if (payload.provider) {
            activeStreamProvider = payload.provider;
            setMessages((current) => {
              const lastIdx = current.length - 1;
              const last = current[lastIdx];
              if (!last || last.role !== 'assistant') return current;
              return [
                ...current.slice(0, lastIdx),
                {
                  ...last,
                  provider: payload.provider,
                  model:
                    payload.model ??
                    (last.provider === payload.provider ? last.model : undefined),
                },
              ];
            });
          }
        } else if (payload.type === 'token') {
          if (payload.content.length > 0) {
            receivedToken = true;
            armResponseTimer(CHAT_STREAM_IDLE_TIMEOUT_MS);
          }
          setMessages((current) => {
            const lastIdx = current.length - 1;
            const last = current[lastIdx];
            if (!last || last.role !== 'assistant') return current;
            return [
              ...current.slice(0, lastIdx),
              { ...last, content: last.content + payload.content },
            ];
          });
        } else if (payload.type === 'citations') {
          setMessages((current) => {
            const lastIdx = current.length - 1;
            const last = current[lastIdx];
            if (!last || last.role !== 'assistant') return current;
            return [
              ...current.slice(0, lastIdx),
              { ...last, citations: payload.citations },
            ];
          });
        } else if (payload.type === 'web_citations') {
          setMessages((current) => {
            const lastIdx = current.length - 1;
            const last = current[lastIdx];
            if (!last || last.role !== 'assistant') return current;
            const merged = [...(last.webCitations ?? []), ...payload.citations];
            return [
              ...current.slice(0, lastIdx),
              { ...last, webCitations: merged },
            ];
          });
        } else if (payload.type === 'error') {
          receivedErrorEvent = true;
          clearResponseTimer();
          const errorStatus = typeof payload.status === 'number' ? payload.status : httpStatus;
          const errorKind = classifyChatError(errorStatus, payload.error, hadSession);
          const cooldownSecs =
            typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0
              ? payload.retryAfterSeconds
              : errorKind === 'rate_limit'
                ? (parseRetrySecondsFromText(payload.error) ?? 15)
                : 0;
          if (cooldownSecs > 0) {
            triggerChatCooldown(cooldownSecs, activeStreamProvider);
          }
          setMessages((current) => {
            const lastIdx = current.length - 1;
            const last = current[lastIdx];
            if (!last || last.role !== 'assistant') return current;
            if (last.content.trim()) {
              return [
                ...current,
                {
                  id: createMsgId(),
                  role: 'assistant',
                  content: payload.error,
                  mode: activeMode,
                  isError: true,
                  errorKind,
                  retryPrompt: userMessage,
                },
              ];
            }
            return [
              ...current.slice(0, lastIdx),
              {
                ...last,
                content: payload.error,
                isError: true,
                errorKind,
                retryPrompt: userMessage,
              },
            ];
          });
        } else if (payload.type === 'done') {
          clearResponseTimer();
        }
      };

      const flushSseEvents = (flushRemaining: boolean) => {
        let eventSeparatorIndex = buffer.indexOf('\n\n');
        while (eventSeparatorIndex !== -1) {
          const block = buffer.slice(0, eventSeparatorIndex);
          buffer = buffer.slice(eventSeparatorIndex + 2);
          eventSeparatorIndex = buffer.indexOf('\n\n');
          handleSseBlock(block);
        }
        if (flushRemaining && buffer.trim()) {
          const trailing = buffer;
          buffer = '';
          handleSseBlock(trailing);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer = (buffer + decoder.decode()).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
          flushSseEvents(true);
          break;
        }
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
        flushSseEvents(false);
      }

      clearResponseTimer();
      if (!receivedToken && !receivedErrorEvent && !timeoutTriggered && !controller.signal.aborted) {
        toast.error('AI response timed out');
        setMessages((current) => {
          const lastIdx = current.length - 1;
          const last = current[lastIdx];
          if (!last || last.role !== 'assistant' || last.content.trim()) return current;
          return [
            ...current.slice(0, lastIdx),
            {
              ...last,
              content: CHAT_TIMEOUT_MESSAGE,
              isError: true,
              errorKind: 'timeout',
              retryPrompt: userMessage,
            },
          ];
        });
      }
    } catch (error) {
      clearResponseTimer();
      if (!timeoutTriggered && error instanceof DOMException && error.name === 'AbortError') {
        setMessages((current) => {
          const lastIdx = current.length - 1;
          const last = current[lastIdx];
          if (last && last.role === 'assistant' && !last.content.trim()) {
            return [
              ...current.slice(0, lastIdx),
              { ...last, content: 'Generation stopped.' },
            ];
          }
          return current;
        });
        return;
      }

      const rawMessage = timeoutTriggered
        ? CHAT_TIMEOUT_MESSAGE
        : getErrorMessage(error, 'Chat request failed');
      const errorKind = timeoutTriggered
        ? 'timeout'
        : classifyChatError(httpStatus, rawMessage, hadSession);
      const catchCooldownSecs =
        httpRetryAfterSeconds ??
        (errorKind === 'rate_limit' ? (parseRetrySecondsFromText(rawMessage) ?? 15) : 0);
      if (catchCooldownSecs > 0) {
        triggerChatCooldown(catchCooldownSecs, activeStreamProvider);
      }
      const message =
        errorKind === 'timeout' && !rawMessage.toLowerCase().includes('ai response timed out')
          ? `AI response timed out. ${rawMessage}`
          : rawMessage;
      toast.error(errorKind === 'timeout' ? 'AI response timed out' : message);

      setMessages((current) => {
        const lastIdx = current.length - 1;
        const last = current[lastIdx];
        if (!last || last.role !== 'assistant') return current;
        if (last.content.trim()) {
          return [
            ...current,
            {
              id: createMsgId(),
              role: 'assistant',
              content: message,
              mode: activeMode,
              isError: true,
              errorKind,
              retryPrompt: userMessage,
            },
          ];
        }
        return [
          ...current.slice(0, lastIdx),
          {
            ...last,
            content: message,
            isError: true,
            errorKind,
            retryPrompt: userMessage,
          },
        ];
      });
    } finally {
      clearResponseTimer();
      chatAbortRef.current = null;
      setIsChatSending(false);
    }
  };

  const openSettingsGuarded = useCallback(() => {
    setIsNotesOpen(false);
    setIsChatOpen(false);
    const settingsTarget = notebookId
      ? `/settings?from=${encodeURIComponent(`/notebook/${notebookId}`)}`
      : '/settings';
    runWithDirtyGuard(() => setLocation(settingsTarget));
  }, [notebookId, runWithDirtyGuard, setLocation]);

  const latestHandlersRef = useRef({
    selectNote,
    handleCreateNote,
    handleReindexNote,
    handleUploadFiles,
    handleRetryOcrFile,
    handleRemoveOcrFile,
    handleClearOcrFiles,
    sendChatMessage,
    handleStopGeneration,
    handleClearChat,
    openSettingsGuarded,
    handleInsertCopilotIntoNote,
    handleManualSave,
    handleReturnToPreviousNote,
  });
  latestHandlersRef.current = {
    selectNote,
    handleCreateNote,
    handleReindexNote,
    handleUploadFiles,
    handleRetryOcrFile,
    handleRemoveOcrFile,
    handleClearOcrFiles,
    sendChatMessage,
    handleStopGeneration,
    handleClearChat,
    openSettingsGuarded,
    handleInsertCopilotIntoNote,
    handleManualSave,
    handleReturnToPreviousNote,
  };

  const onSelectSidebarNoteStable = useCallback(
    (id: string) => latestHandlersRef.current.selectNote(id, false),
    [],
  );
  const onSelectCitationNoteStable = useCallback(
    (id: string) => latestHandlersRef.current.selectNote(id, true),
    [],
  );
  const onCreateNoteStable = useCallback(() => latestHandlersRef.current.handleCreateNote(), []);
  const onReindexNoteStable = useCallback(
    (id: string) => latestHandlersRef.current.handleReindexNote(id),
    [],
  );
  const onUploadFilesStable = useCallback((files: FileList | null) => {
    void latestHandlersRef.current.handleUploadFiles(files);
  }, []);
  const onRetryOcrFileStable = useCallback((id: string) => {
    void latestHandlersRef.current.handleRetryOcrFile(id);
  }, []);
  const onRemoveOcrFileStable = useCallback(
    (id: string) => latestHandlersRef.current.handleRemoveOcrFile(id),
    [],
  );
  const onClearOcrFilesStable = useCallback(() => latestHandlersRef.current.handleClearOcrFiles(), []);
  const onSendMessageStable = useCallback((prompt: string) => {
    void latestHandlersRef.current.sendChatMessage(prompt);
  }, []);
  const onStopGenerationStable = useCallback(
    () => latestHandlersRef.current.handleStopGeneration(),
    [],
  );
  const onClearChatStable = useCallback(() => latestHandlersRef.current.handleClearChat(), []);
  const onOpenSettingsStable = useCallback(() => latestHandlersRef.current.openSettingsGuarded(), []);
  const onInsertIntoNoteStable = useCallback(
    (content: string) => latestHandlersRef.current.handleInsertCopilotIntoNote(content),
    [],
  );
  const onManualSaveStable = useCallback(() => latestHandlersRef.current.handleManualSave(), []);
  const onReturnToPreviousNoteStable = useCallback(
    () => latestHandlersRef.current.handleReturnToPreviousNote(),
    [],
  );
  const onTitleChangeStable = useCallback((next: string) => {
    setTitleDraft(next);
    setSaveStatus('unsaved');
  }, []);
  const onSwitchToAutoEngineStable = useCallback(
    () => handleAiEngineChange('auto'),
    [handleAiEngineChange],
  );
  const onTriggerUploadStable = useCallback(() => {
    if (!ocrCapability.supported) {
      toast.error(
        ocrCapability.disabledReason ??
          'Document/image upload not supported by the model.',
      );
      return;
    }
    emptyUploadInputRef.current?.click();
  }, [ocrCapability.supported, ocrCapability.disabledReason]);

  if (!notebookId) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-background px-6">
        <Card className="w-full max-w-md border-border shadow-sm">
          <CardHeader>
            <h1 className="font-serif text-2xl font-semibold leading-none tracking-tight">Notebook not found</h1>
            <CardDescription>The route is missing a notebook identifier.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/dashboard">Back to dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (notebookQuery.isLoading || notesQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading notebook"
        className="flex h-[100dvh] flex-col bg-background"
      >
        <div className="flex items-center justify-between border-b bg-card/80 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-md" />
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          </div>
          <Skeleton className="h-9 w-9 rounded-md" />
        </div>
        <div className="flex flex-1 min-h-0">
          <div className="hidden md:block w-64 border-r bg-sidebar p-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
          <main className="flex-1 p-6 sm:p-10">
            <div className="mx-auto max-w-3xl space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-2/3" />
              <Skeleton className="h-80 w-full rounded-xl" />
            </div>
          </main>
          <div className="hidden lg:block w-80 border-l bg-sidebar p-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        </div>
        <span className="sr-only">Loading notebook...</span>
      </div>
    );
  }

  if (notebookQuery.isError || notesQuery.isError) {
    const errMsg =
      (notebookQuery.error instanceof Error && notebookQuery.error.message) ||
      (notesQuery.error instanceof Error && notesQuery.error.message) ||
      'Unable to reach this notebook right now. Check your connection and try again.';

    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-background px-6">
        <Card className="w-full max-w-md border-border shadow-sm">
          <CardHeader>
            <h1 className="font-serif text-2xl font-semibold leading-none tracking-tight">Could not load notebook</h1>
            <CardDescription>{errMsg}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                void notebookQuery.refetch();
                void notesQuery.refetch();
              }}
              className="gap-1.5"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Retry
            </Button>
            <Button variant="outline" asChild>
              <Link href="/dashboard">Back to dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  const notebookTitle = notebookQuery.data?.title ?? 'Notebook';
  const notePendingDeletion = noteToDelete
    ? notes.find((n) => n.id === noteToDelete) ?? null
    : null;

  const toggleLeftSidebar = () => {
    const panel = leftPanelRef.current;
    if (!panel) return;
    if (isLeftCollapsed) panel.expand();
    else panel.collapse();
  };

  const toggleRightCopilot = () => {
    const panel = rightPanelRef.current;
    if (!panel) return;
    if (isRightCollapsed) panel.expand();
    else panel.collapse();
  };

  const sidebarElement = (mobileSheet: boolean) => (
    <NotesSidebar
      notes={notes}
      selectedNoteId={selectedNote?.id ?? null}
      isCreatingNote={createNote.isPending}
      isDeletingNote={deleteNote.isPending}
      isProcessingUpload={isProcessingUpload}
      uploadProgress={uploadProgress}
      isMobileSheet={mobileSheet}
      ocrCapability={ocrCapability}
      uploadedOcrFiles={uploadedOcrFiles}
      searchInputRef={searchInputRef}
      onCreateNote={onCreateNoteStable}
      onSelectNote={onSelectSidebarNoteStable}
      onDeleteNote={setNoteToDelete}
      onUploadFiles={onUploadFilesStable}
      onRetryOcrFile={onRetryOcrFileStable}
      onRemoveOcrFile={onRemoveOcrFileStable}
      onClearOcrFiles={onClearOcrFilesStable}
      onSwitchToAutoEngine={onSwitchToAutoEngineStable}
      onOpenSettings={onOpenSettingsStable}
    />
  );

  const editorElement = (
    <NotebookEditor
      editor={editor}
      notebookId={notebookId}
      selectedNote={selectedNote}
      titleDraft={titleDraft}
      plainTextDraft={plainTextDraft}
      saveStatus={saveStatus}
      isManualSaveMode={autoSaveDelayMs === 0}
      isCompactViewport={isMobile}
      defaultFont={defaultFont}
      aiEngine={aiEngine}
      ollamaAvailable={ollamaStatusQuery.data?.available}
      ocrCapability={ocrCapability}
      isReindexing={embedNote.isPending}
      isDeleting={deleteNote.isPending}
      isCreatingNote={createNote.isPending}
      isProcessingUpload={isProcessingUpload}
      previousNote={citationReturnNote}
      onTitleChange={onTitleChangeStable}
      onManualSave={onManualSaveStable}
      onReindexNote={onReindexNoteStable}
      onDeleteNote={setNoteToDelete}
      onCreateNote={onCreateNoteStable}
      onTriggerUpload={onTriggerUploadStable}
      onReturnToPreviousNote={onReturnToPreviousNoteStable}
      onAiEngineChange={handleAiEngineChange}
      onOpenSettings={onOpenSettingsStable}
    />
  );

  const copilotElement = (mobileSheet: boolean) => (
    <AiCopilotPanel
      mode={effectiveChatMode}
      aiEngine={aiEngine}
      webChatCapability={webChatCapability}
      webLlmState={webLlmState}
      messages={messages}
      chatInput={chatInput}
      isSending={isChatSending}
      cooldownSeconds={activeChatCooldownSeconds}
      hasSelectedNote={!!selectedNote}
      isMobileSheet={mobileSheet}
      inputRef={copilotInputRef}
      onModeChange={setChatMode}
      onAiEngineChange={handleAiEngineChange}
      onInputChange={setChatInput}
      onSendMessage={onSendMessageStable}
      onStopGeneration={onStopGenerationStable}
      onClearChat={onClearChatStable}
      onOpenSettings={onOpenSettingsStable}
      onInsertIntoNote={onInsertIntoNoteStable}
      onSelectCitationNote={onSelectCitationNoteStable}
      onCancelWebLlmDownload={handleCancelWebLlmDownload}
    />
  );

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] overflow-hidden flex-col bg-background">
      {/* Hidden input used by empty-state "Import PDF or Image" button */}
      <input
        ref={emptyUploadInputRef}
        type="file"
        multiple
        disabled={!ocrCapability.supported}
        accept={
          ocrCapability.supportsPdf
            ? 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,.pdf,application/pdf'
            : 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'
        }
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          void handleUploadFiles(event.target.files);
          event.currentTarget.value = '';
        }}
      />

      <header className="border-b border-border bg-card/85 backdrop-blur shrink-0">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Back to dashboard"
              title="Back to dashboard"
              onClick={() => runWithDirtyGuard(() => setLocation('/dashboard'))}
              className="h-11 w-11 shrink-0 lg:h-9 lg:w-9"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 dir="auto" className="truncate font-serif text-lg sm:text-xl font-semibold">{notebookTitle}</h1>
              </div>
              <p className="text-xs tabular-nums text-muted-foreground truncate">
                {formatCount(statsQuery.data?.note_count ?? notes.length)}{' '}
                {(statsQuery.data?.note_count ?? notes.length) === 1 ? 'note' : 'notes'}
                {statsQuery.data ? ` · ${formatCount(statsQuery.data.word_count)} words` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isOnline && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive"
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}
            {!isMobile && (
              <>
                <Button
                  type="button"
                  variant={isLeftCollapsed ? 'secondary' : 'ghost'}
                  size="icon"
                  onClick={toggleLeftSidebar}
                  aria-label={isLeftCollapsed ? 'Show notes sidebar' : 'Hide notes sidebar'}
                  aria-pressed={!isLeftCollapsed}
                  title={isLeftCollapsed ? 'Show Notes & Sources' : 'Hide Notes & Sources (Focus)'}
                  className="h-9 w-9"
                >
                  <PanelLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant={isRightCollapsed ? 'secondary' : 'ghost'}
                  size="icon"
                  onClick={toggleRightCopilot}
                  aria-label={isRightCollapsed ? 'Show AI Copilot' : 'Hide AI Copilot'}
                  aria-pressed={!isRightCollapsed}
                  title={isRightCollapsed ? 'Show AI Copilot' : 'Hide AI Copilot (Focus)'}
                  className="h-9 w-9"
                >
                  <PanelRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={openSettingsGuarded}
              aria-label="Workspace settings"
              title="Settings"
              className="h-11 w-11 lg:h-9 lg:w-9"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!isMobile ? (
          <ResizablePanelGroup direction="horizontal" className="h-full w-full">
            <ResizablePanel
              ref={leftPanelRef}
              defaultSize={20}
              minSize={15}
              maxSize={35}
              collapsible
              collapsedSize={0}
              onCollapse={() => setIsLeftCollapsed(true)}
              onExpand={() => setIsLeftCollapsed(false)}
            >
              {sidebarElement(false)}
            </ResizablePanel>
            <ResizableHandle withHandle aria-label="Resize notes panel" />
            <ResizablePanel defaultSize={55} minSize={30}>
              {editorElement}
            </ResizablePanel>
            <ResizableHandle withHandle aria-label="Resize AI Copilot panel" />
            <ResizablePanel
              ref={rightPanelRef}
              defaultSize={25}
              minSize={18}
              maxSize={45}
              collapsible
              collapsedSize={0}
              onCollapse={() => setIsRightCollapsed(true)}
              onExpand={() => setIsRightCollapsed(false)}
            >
              {copilotElement(false)}
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <div className="h-full w-full min-h-0">{editorElement}</div>
        )}
      </div>

      {/* Mobile bottom thumb-bar for >=44px one-handed navigation */}
      {isMobile && (
        <nav
          aria-label="Workspace panels"
          className="flex items-center justify-around gap-2 border-t border-border bg-card/95 px-3 py-1.5 backdrop-blur shrink-0"
        >
          <Sheet open={isNotesOpen} onOpenChange={setIsNotesOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" className="min-h-11 flex-1 gap-2 tabular-nums">
                <PanelLeft className="h-4 w-4" aria-hidden="true" />
                Notes ({formatCount(notes.length)})
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="p-0"
              onOpenAutoFocus={(event) => {
                if (pendingFocusTargetRef.current === 'search') {
                  event.preventDefault();
                  pendingFocusTargetRef.current = null;
                  searchInputRef.current?.focus();
                }
              }}
            >
              <SheetHeader className="sr-only">
                <SheetTitle>Notes and sources</SheetTitle>
                <SheetDescription>
                  Browse notes, search your notebook, and import PDFs or images.
                </SheetDescription>
              </SheetHeader>
              {sidebarElement(true)}
            </SheetContent>
          </Sheet>

          <Sheet open={isChatOpen} onOpenChange={setIsChatOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" className="min-h-11 flex-1 gap-2">
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                AI Copilot
              </Button>
            </SheetTrigger>
            <SheetContent
              className="p-0"
              onOpenAutoFocus={(event) => {
                if (pendingFocusTargetRef.current === 'copilot') {
                  event.preventDefault();
                  pendingFocusTargetRef.current = null;
                  copilotInputRef.current?.focus();
                }
              }}
            >
              <SheetHeader className="sr-only">
                <SheetTitle>AI Copilot</SheetTitle>
                <SheetDescription>
                  Ask grounded questions about this notebook or search the web.
                </SheetDescription>
              </SheetHeader>
              {copilotElement(true)}
            </SheetContent>
          </Sheet>
        </nav>
      )}

      {/* Confirm Delete Note (with note title) */}
      <AlertDialog
        open={!!noteToDelete}
        onOpenChange={(open) => !open && !deleteNote.isPending && setNoteToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete note</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete{' '}
              <span className="break-words font-medium text-foreground">
                &ldquo;{notePendingDeletion?.title.trim() || 'Untitled Note'}&rdquo;
              </span>
              ? This removes the note and its Copilot search index and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleteNote.isPending}
              className="min-h-10 sm:min-h-9"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={(e) => {
                e.preventDefault();
                confirmDeleteNote();
              }}
              disabled={deleteNote.isPending}
              aria-busy={deleteNote.isPending}
              className="min-h-10 gap-1.5 sm:min-h-9"
            >
              {deleteNote.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {deleteNote.isPending ? 'Deleting...' : 'Delete note'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Guard unsaved changes in Manual-Only mode (awaits async save before continuing) */}
      <AlertDialog
        open={!!pendingSwitchAction}
        onOpenChange={(open) => !open && !isSavingBeforeSwitch && setPendingSwitchAction(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved changes</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved edits in{' '}
              <span className="font-medium text-foreground">
                &ldquo;{selectedNote?.title || 'this note'}&rdquo;
              </span>
              . Would you like to save before leaving?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSavingBeforeSwitch}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              disabled={isSavingBeforeSwitch}
              onClick={() => {
                const action = pendingSwitchAction;
                setPendingSwitchAction(null);
                action?.();
              }}
            >
              Discard changes
            </Button>
            <AlertDialogAction
              disabled={isSavingBeforeSwitch}
              onClick={(e) => {
                e.preventDefault();
                const action = pendingSwitchAction;
                if (!action) return;
                setIsSavingBeforeSwitch(true);
                void persistCurrentNoteDraft(false).then((savedOk) => {
                  setIsSavingBeforeSwitch(false);
                  if (savedOk) {
                    setPendingSwitchAction(null);
                    action();
                  }
                });
              }}
            >
              {isSavingBeforeSwitch ? 'Saving...' : 'Save & continue'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <WebLlmDownloadDialog
        open={!!pendingWebLlmChat}
        modelId={pendingWebLlmChat?.modelId ?? getWebLlmModel()}
        confirmLabel="Download & run"
        onCancel={() => setPendingWebLlmChat(null)}
        onSwitchToAuto={() => {
          const pending = pendingWebLlmChat;
          setPendingWebLlmChat(null);
          handleAiEngineChange('auto');
          if (pending) {
            void sendChatMessage(pending.prompt, {
              skipDownloadConfirm: true,
              engineOverride: 'auto',
            });
          }
        }}
        onConfirm={() => {
          const pending = pendingWebLlmChat;
          setPendingWebLlmChat(null);
          if (pending) {
            void sendChatMessage(pending.prompt, { skipDownloadConfirm: true });
          }
        }}
      />
    </div>
  );
}
