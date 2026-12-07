import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetProfileQueryKey,
  useGetProfile,
  useUpdateProfile,
  useVerifyApiKey,
  type AiProviderPreference,
} from '@workspace/api-client-react';
import { supabase } from '@/lib/supabase';
import {
  isDedicatedOcrOllamaModel,
  isVisionCapableOllamaModel,
  resolveOcrOllamaModel,
} from '@/lib/ocr-capability';
import {
  isLoopbackOllamaUrl,
  isRemoteWebsiteOrigin,
  probeOllamaHybrid,
} from '@/lib/ollama-client';
import {
  applyThemePreference,
  DEFAULT_OLLAMA_BASE_URL,
  getAutoRoutingMode,
  getAutoSaveDelayMs,
  getEditorFontPreference,
  getLocalAiEnginePreference,
  getOllamaBaseUrl,
  getOllamaModel,
  getOllamaOcrModel,
  getThemePreference,
  getWebLlmModel,
  getWebLlmModelOption,
  setAutoRoutingMode,
  setAutoSaveDelayMs,
  setEditorFontPreference,
  setLocalAiEnginePreference,
  setOllamaBaseUrl,
  setOllamaModel,
  setOllamaOcrModel,
  setWebLlmModel,
  WEBLLM_MODEL_OPTIONS,
  type AiEnginePreference,
  type AutoRoutingMode,
  type EditorFontPreference,
  type ThemePreference,
} from '@/lib/preferences';
import {
  cancelWebLlmDownload,
  clearAllCachedWebLlmModels,
  deleteCachedWebLlmModel,
  ensureWebLlmEngine,
  getWebLlmState,
  isWebGpuSupported,
  isWebLlmModelCachedOrLoaded,
  listCachedWebLlmModels,
  subscribeWebLlmState,
  unloadWebLlmEngine,
  type WebLlmState,
} from '@/lib/webllm';
import { WebLlmDownloadDialog } from '@/components/webllm-download-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
  AlertCircle,
  ArrowLeft,
  Check,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Settings2,
  Shield,
  ShieldCheck,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';

interface KeyFieldConfig {
  id: 'gemini' | 'openai' | 'claude';
  label: string;
  placeholder: string;
  helpText: string;
  linkUrl: string;
  linkLabel: string;
  isSaved: boolean;
  needsResave: boolean;
  value: string;
  setValue: (v: string) => void;
}

export default function SettingsPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { data: profile, isLoading, isError, error, refetch } = useGetProfile();
  const updateProfile = useUpdateProfile();
  const verifyApiKey = useVerifyApiKey();

  const returnTarget = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('from');
    if (raw && raw.startsWith('/') && !raw.startsWith('//')) {
      return raw;
    }
    return '/dashboard';
  }, []);
  const isReturningToNotebook = returnTarget.startsWith('/notebook/');

  const [activeTab, setActiveTab] = useState<'ai' | 'appearance' | 'account'>('ai');
  const [mode, setMode] = useState<'standard' | 'power'>('standard');
  const [preferredProvider, setPreferredProvider] = useState<AiProviderPreference>(
    () => getLocalAiEnginePreference() ?? 'auto',
  );
  const [autoRoutingMode, setAutoRoutingModeState] = useState<AutoRoutingMode>(
    () => getAutoRoutingMode(),
  );
  const [ollamaUrlInput, setOllamaUrlInput] = useState(() => getOllamaBaseUrl());
  const [ollamaModelInput, setOllamaModelInput] = useState(() => getOllamaModel());
  const [ollamaOcrModelInput, setOllamaOcrModelInput] = useState(() => getOllamaOcrModel());
  const [ollamaProbe, setOllamaProbe] = useState<{
    checking: boolean;
    checked: boolean;
    available: boolean;
    models: string[];
    visionModels: string[];
    corsBlocked?: boolean;
    error?: string;
  }>({ checking: false, checked: false, available: false, models: [], visionModels: [] });
  const [webLlmModelInput, setWebLlmModelInput] = useState(() => getWebLlmModel());
  const [webLlmState, setWebLlmState] = useState<WebLlmState>(() => getWebLlmState());
  const [pendingWebLlmPreloadModel, setPendingWebLlmPreloadModel] = useState<string | null>(null);
  const [isCheckingWebLlmCache, setIsCheckingWebLlmCache] = useState(false);
  const [cachedWebLlmModels, setCachedWebLlmModels] = useState<string[]>([]);
  const [isRefreshingWebLlmCache, setIsRefreshingWebLlmCache] = useState(false);
  const [webLlmDeleteTarget, setWebLlmDeleteTarget] = useState<string | '__all__' | null>(null);
  const [deletingWebLlmTarget, setDeletingWebLlmTarget] = useState<string | null>(null);
  const [isCancellingWebLlmDownload, setIsCancellingWebLlmDownload] = useState(false);
  const webGpuSupported = useMemo(() => isWebGpuSupported(), []);
  const selectedWebLlmOption = useMemo(
    () => getWebLlmModelOption(webLlmModelInput),
    [webLlmModelInput],
  );
  const [geminiKey, setGeminiKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');
  const [claudeKey, setClaudeKey] = useState('');
  const [revealedKey, setRevealedKey] = useState<Record<string, boolean>>({});
  const [verifyingProvider, setVerifyingProvider] = useState<string | null>(null);
  const [verifyFeedback, setVerifyFeedback] = useState<
    Partial<Record<'gemini' | 'openai' | 'claude', { valid: boolean; message: string }>>
  >({});
  const [confirmClearKeysOpen, setConfirmClearKeysOpen] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<(() => void) | null>(null);
  const [pendingPostClearAction, setPendingPostClearAction] = useState<(() => void) | null>(null);

  // Editor & appearance preferences
  const [theme, setTheme] = useState<ThemePreference>(() => getThemePreference());
  const [editorFont, setEditorFont] = useState<EditorFontPreference>(() => getEditorFontPreference());
  const [autoSaveMs, setAutoSaveMs] = useState<number>(() => getAutoSaveDelayMs());
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    return subscribeWebLlmState(setWebLlmState);
  }, []);

  const refreshCachedWebLlmModels = async () => {
    setIsRefreshingWebLlmCache(true);
    try {
      const models = await listCachedWebLlmModels();
      setCachedWebLlmModels(models);
    } finally {
      setIsRefreshingWebLlmCache(false);
    }
  };

  useEffect(() => {
    void refreshCachedWebLlmModels();
  }, []);

  useEffect(() => {
    if (webLlmState.status === 'ready') {
      void refreshCachedWebLlmModels();
    }
  }, [webLlmState.status, webLlmState.modelId]);

  const checkOllamaStatus = async (urlOverride?: string) => {
    const targetUrl = (urlOverride ?? ollamaUrlInput).trim() || DEFAULT_OLLAMA_BASE_URL;
    setOllamaProbe((prev) => ({ ...prev, checking: true }));
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const result = await probeOllamaHybrid({
        baseUrl: targetUrl,
        accessToken: session?.access_token,
      });
      setOllamaProbe({
        checking: false,
        checked: true,
        available: result.available,
        models: result.models,
        visionModels: result.visionModels ?? [],
        corsBlocked: result.corsBlocked,
        error: result.error,
      });
    } catch (err) {
      setOllamaProbe({
        checking: false,
        checked: true,
        available: false,
        models: [],
        visionModels: [],
        error: err instanceof Error ? err.message : 'Failed to check Ollama status',
      });
    }
  };

  useEffect(() => {
    void checkOllamaStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!profile) return;
    const hasAnyByok = profile.has_byok_gemini || profile.has_byok_openai || profile.has_byok_claude;
    setMode(hasAnyByok ? 'power' : 'standard');
    const localOverride = getLocalAiEnginePreference();
    setPreferredProvider(localOverride ?? profile.preferred_ai_provider ?? 'auto');
  }, [profile]);

  const hasUnsavedApiKeys =
    !!geminiKey.trim() || !!openaiKey.trim() || !!claudeKey.trim();

  const hasSavedByok =
    !!profile?.has_byok_gemini || !!profile?.has_byok_openai || !!profile?.has_byok_claude;
  const initialMode = hasSavedByok ? 'power' : 'standard';
  const initialProvider = getLocalAiEnginePreference() ?? profile?.preferred_ai_provider ?? 'auto';
  const isAiFormDirty =
    hasUnsavedApiKeys ||
    preferredProvider !== initialProvider ||
    autoRoutingMode !== getAutoRoutingMode() ||
    ollamaUrlInput.trim() !== getOllamaBaseUrl() ||
    ollamaModelInput.trim() !== getOllamaModel() ||
    ollamaOcrModelInput.trim() !== getOllamaOcrModel() ||
    webLlmModelInput !== getWebLlmModel() ||
    mode !== initialMode;

  useEffect(() => {
    if (!isAiFormDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isAiFormDirty]);

  const resetAiForm = () => {
    setGeminiKey('');
    setOpenaiKey('');
    setClaudeKey('');
    setMode(initialMode);
    setPreferredProvider(initialProvider);
    setAutoRoutingModeState(getAutoRoutingMode());
    setOllamaUrlInput(getOllamaBaseUrl());
    setOllamaModelInput(getOllamaModel());
    setOllamaOcrModelInput(getOllamaOcrModel());
    setWebLlmModelInput(getWebLlmModel());
  };

  const commitAiSettings = (onSaved?: () => void) => {
    if (updateProfile.isPending) return;

    setLocalAiEnginePreference(preferredProvider as AiEnginePreference);
    setAutoRoutingMode(autoRoutingMode);
    setOllamaBaseUrl(ollamaUrlInput);
    setOllamaModel(ollamaModelInput);
    setOllamaOcrModel(ollamaOcrModelInput);
    setWebLlmModel(webLlmModelInput);

    const payload: Record<string, string | null | undefined> = {
      preferred_ai_provider: preferredProvider,
    };

    if (mode === 'standard') {
      payload.byok_gemini_key = null;
      payload.byok_openai_key = null;
      payload.byok_claude_key = null;
    } else {
      // Only overwrite keys that the user explicitly typed in; leave blank fields untouched
      if (geminiKey.trim()) payload.byok_gemini_key = geminiKey.trim();
      if (openaiKey.trim()) payload.byok_openai_key = openaiKey.trim();
      if (claudeKey.trim()) payload.byok_claude_key = claudeKey.trim();
    }

    updateProfile.mutate(
      { data: payload },
      {
        onSuccess: () => {
          toast.success('AI settings saved');
          setGeminiKey('');
          setOpenaiKey('');
          setClaudeKey('');
          setVerifyFeedback({});
          setConfirmClearKeysOpen(false);
          queryClient.invalidateQueries({ queryKey: getGetProfileQueryKey() });
          onSaved?.();
        },
        onError: (err) => {
          // Local Ollama/WebLLM preferences are already saved in localStorage even if DB migration hasn't added preferred_ai_provider
          if (
            (preferredProvider === 'ollama' || preferredProvider === 'webllm') &&
            mode === initialMode &&
            !geminiKey.trim() &&
            !openaiKey.trim() &&
            !claudeKey.trim()
          ) {
            toast.success('Local AI settings saved on this browser');
            setConfirmClearKeysOpen(false);
            onSaved?.();
            return;
          }
          toast.error(err.message || 'Failed to save AI settings');
        },
      },
    );
  };

  const saveAiSettings = () => {
    if (updateProfile.isPending) return;

    if (mode === 'standard' && hasSavedByok) {
      setPendingPostClearAction(null);
      setConfirmClearKeysOpen(true);
      return;
    }
    commitAiSettings();
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    saveAiSettings();
  };

  const runWithSettingsDirtyGuard = (action: () => void) => {
    if (isAiFormDirty) {
      setPendingLeaveAction(() => action);
      return;
    }
    action();
  };

  const handleClearKey = (provider: 'gemini' | 'openai' | 'claude') => {
    const fieldMap = {
      gemini: { byok_gemini_key: null },
      openai: { byok_openai_key: null },
      claude: { byok_claude_key: null },
    };

    updateProfile.mutate(
      { data: fieldMap[provider] },
      {
        onSuccess: () => {
          toast.success(`${provider.toUpperCase()} key removed`);
          setVerifyFeedback((prev) => ({ ...prev, [provider]: undefined }));
          queryClient.invalidateQueries({ queryKey: getGetProfileQueryKey() });
        },
        onError: (err) => {
          toast.error(err.message || 'Failed to remove key');
        },
      },
    );
  };

  const handleVerifySingleKey = async (
    provider: 'gemini' | 'openai' | 'claude',
    keyValue: string,
    hasSavedKey: boolean,
  ) => {
    const trimmed = keyValue.trim();
    if (!trimmed && !hasSavedKey) {
      toast.error(`Enter a ${provider} API key first to verify.`);
      return;
    }

    setVerifyingProvider(provider);
    try {
      const result = await verifyApiKey.mutateAsync({
        data: { provider, apiKey: trimmed || '__SAVED__' },
      });
      if (result.valid) {
        setVerifyFeedback((prev) => ({
          ...prev,
          [provider]: { valid: true, message: trimmed ? 'Key verified' : 'Saved key verified' },
        }));
        toast.success(`${provider.toUpperCase()} key verified successfully`);
      } else {
        const msg = result.error || `${provider.toUpperCase()} key verification failed`;
        setVerifyFeedback((prev) => ({ ...prev, [provider]: { valid: false, message: msg } }));
        toast.error(msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Key verification failed';
      setVerifyFeedback((prev) => ({ ...prev, [provider]: { valid: false, message: msg } }));
      toast.error(msg);
    } finally {
      setVerifyingProvider(null);
    }
  };

  const startWebLlmPreload = (modelId: string) => {
    setWebLlmModel(modelId);
    void ensureWebLlmEngine(modelId)
      .then(() => toast.success('WebLLM model loaded in browser'))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        toast.error(err instanceof Error ? err.message : 'Failed to load WebLLM');
      });
  };

  const handleStopWebLlmDownload = async () => {
    if (isCancellingWebLlmDownload) return;
    setIsCancellingWebLlmDownload(true);
    try {
      const cancelled = await cancelWebLlmDownload();
      await refreshCachedWebLlmModels();
      if (cancelled) {
        toast.info('Model download stopped and partial files removed');
      }
    } finally {
      setIsCancellingWebLlmDownload(false);
    }
  };

  const handleRequestWebLlmPreload = async () => {
    if (!webGpuSupported || webLlmState.status === 'loading' || isCheckingWebLlmCache) return;
    setIsCheckingWebLlmCache(true);
    try {
      const alreadyAvailable = await isWebLlmModelCachedOrLoaded(webLlmModelInput);
      if (alreadyAvailable) {
        startWebLlmPreload(webLlmModelInput);
        return;
      }
      setPendingWebLlmPreloadModel(webLlmModelInput);
    } finally {
      setIsCheckingWebLlmCache(false);
    }
  };

  const handleConfirmDeleteWebLlmCache = async () => {
    if (!webLlmDeleteTarget || deletingWebLlmTarget) return;
    const target = webLlmDeleteTarget;
    setDeletingWebLlmTarget(target);
    try {
      if (target === '__all__') {
        await clearAllCachedWebLlmModels();
        toast.success('Cleared all downloaded browser models');
      } else {
        await deleteCachedWebLlmModel(target);
        const label = getWebLlmModelOption(target).label;
        toast.success(`Deleted "${label}" from browser storage`);
      }
      setWebLlmDeleteTarget(null);
      await refreshCachedWebLlmModels();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete cached model');
    } finally {
      setDeletingWebLlmTarget(null);
    }
  };

  const handleThemeChange = (next: ThemePreference) => {
    setTheme(next);
    applyThemePreference(next);
    toast.success(`Theme switched to ${next}`);
  };

  const handleFontChange = (next: EditorFontPreference) => {
    setEditorFont(next);
    setEditorFontPreference(next);
    toast.success('Default editor font updated');
  };

  const handleAutoSaveChange = (value: string) => {
    const ms = Number(value);
    setAutoSaveMs(ms);
    setAutoSaveDelayMs(ms);
    toast.success('Auto-save preference updated');
  };

  const handleSendPasswordReset = async () => {
    if (!profile?.email || resetEmailSent || sendingReset) return;
    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(profile.email, {
        redirectTo: `${window.location.origin}/login?mode=recovery`,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      setResetEmailSent(true);
      toast.success('Password reset link sent to your email.');
    } catch {
      toast.error('Could not send password reset email. Check your connection.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
    } catch {
      // Proceed to login even if remote revoke fails
    } finally {
      window.location.href = '/login';
    }
  };

  if (isLoading) {
    return (
      <main
        role="status"
        aria-label="Loading settings"
        className="min-h-[100dvh] flex items-center justify-center bg-background"
      >
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <span className="sr-only">Loading settings...</span>
      </main>
    );
  }

  if (isError) {
    const errMsg = error instanceof Error ? error.message : 'Unable to load settings.';
    return (
      <main className="min-h-[100dvh] flex items-center justify-center bg-background px-6">
        <Card className="w-full max-w-md border-border shadow-sm">
          <CardHeader>
            <h1 className="font-serif text-2xl font-semibold leading-none tracking-tight">
              Could not load settings
            </h1>
            <CardDescription>{errMsg}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void refetch()} className="gap-1.5 min-h-11 sm:min-h-9">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Retry
            </Button>
            <Button variant="outline" asChild className="min-h-11 sm:min-h-9">
              <Link href={returnTarget}>
                {isReturningToNotebook ? 'Back to notebook' : 'Back to dashboard'}
              </Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  const profileFlags = profile as
    | (typeof profile & {
        byok_gemini_decrypt_error?: boolean;
        byok_openai_decrypt_error?: boolean;
        byok_claude_decrypt_error?: boolean;
      })
    | undefined;

  const keyFields: KeyFieldConfig[] = [
    {
      id: 'gemini',
      label: 'Google Gemini API Key',
      placeholder: profileFlags?.byok_gemini_decrypt_error
        ? 'Paste your Gemini key and click Save to refresh'
        : profile?.has_byok_gemini
          ? '••••••••••••••••••••••••'
          : 'AIza...',
      helpText: 'Powers fast notebook RAG chat, web-grounded search, and image/PDF OCR.',
      linkUrl: 'https://aistudio.google.com/app/apikey',
      linkLabel: 'Get a free Gemini key',
      isSaved: !!profile?.has_byok_gemini,
      needsResave: !!profileFlags?.byok_gemini_decrypt_error,
      value: geminiKey,
      setValue: setGeminiKey,
    },
    {
      id: 'openai',
      label: 'OpenAI (ChatGPT) API Key',
      placeholder: profileFlags?.byok_openai_decrypt_error
        ? 'Paste your OpenAI key and click Save to refresh'
        : profile?.has_byok_openai
          ? '••••••••••••••••••••••••'
          : 'sk-...',
      helpText: 'Powers GPT-4o-mini chat, AI actions, image OCR, and text embeddings.',
      linkUrl: 'https://platform.openai.com/api-keys',
      linkLabel: 'Get an OpenAI key',
      isSaved: !!profile?.has_byok_openai,
      needsResave: !!profileFlags?.byok_openai_decrypt_error,
      value: openaiKey,
      setValue: setOpenaiKey,
    },
    {
      id: 'claude',
      label: 'Claude (Anthropic) API Key',
      placeholder: profileFlags?.byok_claude_decrypt_error
        ? 'Paste your Claude key and click Save to refresh'
        : profile?.has_byok_claude
          ? '••••••••••••••••••••••••'
          : 'sk-ant-...',
      helpText: 'Powers Claude Sonnet for grounded note Q&A, writing actions, and document OCR.',
      linkUrl: 'https://console.anthropic.com/settings/keys',
      linkLabel: 'Get a Claude key',
      isSaved: !!profile?.has_byok_claude,
      needsResave: !!profileFlags?.byok_claude_decrypt_error,
      value: claudeKey,
      setValue: setClaudeKey,
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="border-b border-border/80 bg-card/90 backdrop-blur-sm sticky top-0 z-10">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => runWithSettingsDirtyGuard(() => setLocation(returnTarget))}
              className="h-11 w-11 sm:h-9 sm:w-9"
              aria-label={isReturningToNotebook ? 'Back to notebook' : 'Back to dashboard'}
              title={isReturningToNotebook ? 'Back to notebook' : 'Back to dashboard'}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <h1 className="font-serif text-2xl font-semibold tracking-tight">Settings</h1>
          </div>
          <Badge variant={mode === 'power' ? 'default' : 'secondary'} className="gap-1">
            {mode === 'power' ? <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
            {mode === 'power' ? 'BYOK mode' : 'Default mode'}
          </Badge>
        </div>
      </header>

      <main className={`mx-auto max-w-5xl px-4 sm:px-6 py-8 ${isAiFormDirty ? 'pb-24' : ''}`}>
        <Tabs
          value={activeTab}
          onValueChange={(next) =>
            runWithSettingsDirtyGuard(() => setActiveTab(next as 'ai' | 'appearance' | 'account'))
          }
          className="space-y-6"
        >
          <TabsList className="grid w-full max-w-md grid-cols-3 h-11 sm:h-10">
            <TabsTrigger value="ai" className="gap-2">
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              AI &amp; Keys
            </TabsTrigger>
            <TabsTrigger value="appearance" className="gap-2">
              <Palette className="h-4 w-4" aria-hidden="true" />
              Editor
            </TabsTrigger>
            <TabsTrigger value="account" className="gap-2">
              <Shield className="h-4 w-4" aria-hidden="true" />
              Account
            </TabsTrigger>
          </TabsList>

          {/* ── AI & BYOK Tab ─────────────────────────────────────────────── */}
          <TabsContent value="ai" className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
            <Card className="border-border/70 shadow-sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="h-5 w-5 text-primary" aria-hidden="true" />
                  AI Providers &amp; BYOK Keys
                </CardTitle>
                <CardDescription className="max-w-[65ch]">
                  Connect your own API keys (encrypted with AES-256-GCM at rest) or use workspace defaults. Leaving an input blank keeps your existing saved key.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="space-y-6" onSubmit={handleSaveAiSettings}>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4 rounded-xl border bg-muted/40 px-4 py-3">
                      <div className="max-w-[60ch]">
                        <Label htmlFor="byok-power-mode" className="font-medium cursor-pointer">
                          Power User mode (BYOK)
                        </Label>
                        <p className="text-sm text-muted-foreground max-w-[65ch]">
                          Use personal Gemini, OpenAI, or Claude keys instead of shared quota.
                        </p>
                      </div>
                      <div className="inline-flex min-h-11 min-w-11 items-center justify-center">
                        <Switch
                          id="byok-power-mode"
                          aria-label="Enable Power User mode (BYOK)"
                          checked={mode === 'power'}
                          onCheckedChange={(checked) => setMode(checked ? 'power' : 'standard')}
                        />
                      </div>
                    </div>
                    {mode === 'standard' && hasSavedByok && (
                      <p className="text-xs text-destructive px-1 max-w-[65ch]">
                        Stored personal keys are untouched until you confirm saving in Default mode.
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="preferred-provider">Active AI Engine / Provider</Label>
                    <Select
                      value={preferredProvider}
                      onValueChange={(val) => setPreferredProvider(val as AiProviderPreference)}
                    >
                      <SelectTrigger id="preferred-provider" className="min-h-11 sm:min-h-9">
                        <SelectValue placeholder="Select provider" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto (Intelligent Cloud / Local switching)</SelectItem>
                        <SelectItem value="ollama">Ollama (Free Local Server — No API key)</SelectItem>
                        <SelectItem value="webllm">WebLLM (Free In-Browser WebGPU — No API key)</SelectItem>
                        <SelectItem value="gemini">Google Gemini (Cloud)</SelectItem>
                        <SelectItem value="openai">OpenAI (ChatGPT)</SelectItem>
                        <SelectItem value="claude">Anthropic Claude</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground max-w-[65ch]">
                      Choose <strong>Auto</strong> to automatically switch between cloud and local models, or pick a specific engine to lock requests to that model.
                    </p>
                  </div>

                  {/* ── Auto Mode Switching Priority ──────────────────────────── */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label className="text-sm font-medium">Auto Mode Routing Priority</Label>
                      {preferredProvider !== 'auto' && (
                        <span className="text-[11px] text-muted-foreground">
                          Applies when Active AI Engine is set to Auto
                        </span>
                      )}
                    </div>
                    <div
                      role="radiogroup"
                      aria-label="Auto Mode Routing Priority"
                      className={`grid gap-2.5 sm:grid-cols-2 ${
                        preferredProvider !== 'auto' ? 'opacity-70' : ''
                      }`}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={autoRoutingMode === 'smart_hybrid'}
                        onClick={() => setAutoRoutingModeState('smart_hybrid')}
                        className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          autoRoutingMode === 'smart_hybrid'
                            ? 'border-primary bg-primary/5'
                            : 'border-border/80 bg-background hover:bg-muted/40'
                        }`}
                      >
                        <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-foreground">
                          <span>Auto: Smart Hybrid (Save API Credits)</span>
                          {autoRoutingMode === 'smart_hybrid' && (
                            <Check className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                          )}
                        </span>
                        <span className="text-[11px] leading-relaxed text-muted-foreground">
                          Uses local models (Ollama or already-cached WebLLM) for lightweight edits and simple Q&amp;A; reserves Gemini, Claude &amp; OpenAI for web search, OCR, and heavy tasks.
                        </span>
                      </button>

                      <button
                        type="button"
                        role="radio"
                        aria-checked={autoRoutingMode === 'cloud_first'}
                        onClick={() => setAutoRoutingModeState('cloud_first')}
                        className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          autoRoutingMode === 'cloud_first'
                            ? 'border-primary bg-primary/5'
                            : 'border-border/80 bg-background hover:bg-muted/40'
                        }`}
                      >
                        <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-foreground">
                          <span>Auto: Cloud-first</span>
                          {autoRoutingMode === 'cloud_first' && (
                            <Check className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                          )}
                        </span>
                        <span className="text-[11px] leading-relaxed text-muted-foreground">
                          Always prioritizes Gemini, OpenAI, or Claude whenever API keys are configured, using local Ollama only as fallback.
                        </span>
                      </button>
                    </div>
                  </div>

                  <Separator />

                  {/* ── Free & Local AI: Ollama + WebLLM ──────────────────────── */}
                  <div className="space-y-4 rounded-xl border border-border/80 bg-muted/25 p-4">
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold flex items-center gap-2">
                        <HardDrive className="h-4 w-4 text-primary" aria-hidden="true" />
                        Ollama (Local &amp; Free)
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Runs models natively on your computer with zero API limits. Install from{' '}
                        <a
                          href="https://ollama.com/download"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary underline"
                        >
                          ollama.com
                        </a>
                        , then run <code className="font-mono">ollama pull llama3.2</code>.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="ollama-url" className="text-xs">Ollama Server URL</Label>
                        <div className="flex gap-2">
                          <Input
                            id="ollama-url"
                            value={ollamaUrlInput}
                            onChange={(e) => setOllamaUrlInput(e.target.value)}
                            placeholder={DEFAULT_OLLAMA_BASE_URL}
                            className="min-h-10 sm:min-h-9 text-xs font-mono"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={ollamaProbe.checking}
                            onClick={() => void checkOllamaStatus()}
                            className="min-h-10 sm:min-h-9 shrink-0 gap-1"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${ollamaProbe.checking ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            Check
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="ollama-model" className="text-xs">Ollama Model (Chat &amp; Actions)</Label>
                          {ollamaProbe.models.length > 0 ? (
                            <Select
                              value={ollamaModelInput || '__auto__'}
                              onValueChange={(val) => setOllamaModelInput(val === '__auto__' ? '' : val)}
                            >
                              <SelectTrigger id="ollama-model" className="min-h-10 sm:min-h-9 text-xs">
                                <SelectValue placeholder="Auto-detect installed model" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__auto__">
                                  Auto-detect ({ollamaProbe.models.find((m) => !isDedicatedOcrOllamaModel(m)) ?? ollamaProbe.models[0]})
                                </SelectItem>
                                {ollamaProbe.models.map((m) => {
                                  const isOcr = isDedicatedOcrOllamaModel(m);
                                  const hasVision =
                                    ollamaProbe.visionModels.includes(m) ||
                                    isVisionCapableOllamaModel(m);
                                  return (
                                    <SelectItem key={m} value={m}>
                                      {m}{isOcr ? ' (OCR)' : hasVision ? ' (vision)' : ' (text-only)'}
                                    </SelectItem>
                                  );
                                })}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              id="ollama-model"
                              value={ollamaModelInput}
                              onChange={(e) => setOllamaModelInput(e.target.value)}
                              placeholder="Auto-detect (or e.g. llama3.2)"
                              className="min-h-10 sm:min-h-9 text-xs font-mono"
                            />
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="ollama-ocr-model" className="text-xs">Ollama OCR Model (Images)</Label>
                          {ollamaProbe.models.length > 0 ? (
                            <Select
                              value={ollamaOcrModelInput || '__auto__'}
                              onValueChange={(val) => setOllamaOcrModelInput(val === '__auto__' ? '' : val)}
                            >
                              <SelectTrigger id="ollama-ocr-model" className="min-h-10 sm:min-h-9 text-xs">
                                <SelectValue placeholder="Auto-detect OCR / vision model" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__auto__">
                                  Auto-detect ({resolveOcrOllamaModel('', ollamaModelInput, ollamaProbe) ?? 'none'})
                                </SelectItem>
                                {ollamaProbe.models.map((m) => {
                                  const isOcr = isDedicatedOcrOllamaModel(m);
                                  const hasVision =
                                    ollamaProbe.visionModels.includes(m) ||
                                    isVisionCapableOllamaModel(m);
                                  return (
                                    <SelectItem key={m} value={m}>
                                      {m}{isOcr ? ' (OCR)' : hasVision ? ' (vision)' : ' (text-only)'}
                                    </SelectItem>
                                  );
                                })}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              id="ollama-ocr-model"
                              value={ollamaOcrModelInput}
                              onChange={(e) => setOllamaOcrModelInput(e.target.value)}
                              placeholder="Auto-detect (e.g. richardyoung/lightonocr-3-4b)"
                              className="min-h-10 sm:min-h-9 text-xs font-mono"
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    {ollamaProbe.checked && (
                      <div className="space-y-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={ollamaProbe.available ? 'outline' : 'secondary'} className="gap-1">
                            {ollamaProbe.available ? (
                              <>
                                <Check className="h-3 w-3 text-primary" aria-hidden="true" />
                                Connected ({ollamaProbe.models.length} model{ollamaProbe.models.length === 1 ? '' : 's'} installed)
                              </>
                            ) : (
                              <>
                                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                                Not detected — run <code className="font-mono">ollama serve</code>
                              </>
                            )}
                          </Badge>
                        </div>

                        {!ollamaProbe.available &&
                          isRemoteWebsiteOrigin() &&
                          isLoopbackOllamaUrl(ollamaUrlInput) && (
                            <div className="rounded-lg border border-border/80 bg-background/80 p-2.5 text-[11px] leading-relaxed text-muted-foreground space-y-1">
                              <p className="font-medium text-foreground">
                                Connecting local Ollama to a hosted website
                              </p>
                              <p>
                                Start Ollama with CORS enabled for this site so your browser can reach{' '}
                                <code className="font-mono">{ollamaUrlInput.trim() || DEFAULT_OLLAMA_BASE_URL}</code>{' '}
                                directly:
                              </p>
                              <p className="font-mono text-foreground break-all">
                                OLLAMA_ORIGINS=&quot;*&quot; ollama serve
                              </p>
                              <p>
                                Windows PowerShell:{' '}
                                <code className="font-mono text-foreground">
                                  $env:OLLAMA_ORIGINS=&quot;*&quot;; ollama serve
                                </code>
                              </p>
                            </div>
                          )}
                      </div>
                    )}

                    <Separator />

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold flex items-center gap-2">
                          <Cpu className="h-4 w-4 text-primary" aria-hidden="true" />
                          WebLLM (In-Browser WebGPU)
                        </h3>
                        <Badge variant={webGpuSupported ? 'outline' : 'destructive'} className="text-xs">
                          {webGpuSupported ? 'WebGPU ready' : 'WebGPU unavailable'}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Runs AI completely inside your browser with zero installs or servers. Downloads weights once into browser cache. WebLLM models are text-only (image and PDF OCR require Auto, a cloud key, or an Ollama vision model).
                      </p>
                    </div>

                    <div className="flex flex-wrap items-end gap-2">
                      <div className="flex-1 min-w-[220px] space-y-1.5">
                        <Label htmlFor="webllm-model" className="text-xs">Browser Model</Label>
                        <Select
                          value={webLlmModelInput}
                          onValueChange={(val) => setWebLlmModelInput(val)}
                        >
                          <SelectTrigger id="webllm-model" className="min-h-10 sm:min-h-9 text-xs">
                            <SelectValue placeholder="Choose WebLLM model" />
                          </SelectTrigger>
                          <SelectContent>
                            {WEBLLM_MODEL_OPTIONS.map((opt) => (
                              <SelectItem key={opt.id} value={opt.id}>
                                {opt.label} ({opt.vramLabel})
                                {cachedWebLlmModels.includes(opt.id) ? ' · Downloaded' : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        disabled={!webGpuSupported || webLlmState.status === 'loading' || isCheckingWebLlmCache}
                        onClick={() => void handleRequestWebLlmPreload()}
                        className="min-h-10 sm:min-h-9 gap-1.5"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        {webLlmState.status === 'loading'
                          ? 'Downloading...'
                          : isCheckingWebLlmCache
                            ? 'Checking...'
                            : webLlmState.status === 'ready' && webLlmState.modelId === webLlmModelInput
                              ? 'Loaded'
                              : cachedWebLlmModels.includes(webLlmModelInput)
                                ? 'Load from cache'
                                : 'Preload Model'}
                      </Button>

                      {webLlmState.status === 'loading' && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={isCancellingWebLlmDownload}
                          onClick={() => void handleStopWebLlmDownload()}
                          className="min-h-10 sm:min-h-9 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          {isCancellingWebLlmDownload ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                          )}
                          {isCancellingWebLlmDownload ? 'Stopping...' : 'Stop download'}
                        </Button>
                      )}

                      {webLlmState.status === 'ready' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void unloadWebLlmEngine()}
                          className="min-h-10 sm:min-h-9 text-xs text-muted-foreground"
                        >
                          Unload
                        </Button>
                      )}
                    </div>

                    <p className="text-[11px] leading-snug text-muted-foreground">
                      Download: <strong className="font-medium text-foreground">{selectedWebLlmOption.downloadSizeLabel}</strong>
                      {' · '}GPU: <strong className="font-medium text-foreground">{selectedWebLlmOption.vramLabel}</strong>
                      {' · '}RAM: <strong className="font-medium text-foreground">{selectedWebLlmOption.recommendedRamLabel}</strong>
                      {' — '}{selectedWebLlmOption.resourceNote}.
                    </p>

                    {webLlmState.progressText && (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground break-words">
                          {webLlmState.progressText}
                        </p>
                        {webLlmState.status === 'loading' && (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full bg-primary transition-all duration-200"
                              style={{ width: `${Math.round((webLlmState.progress || 0) * 100)}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="rounded-lg border border-border/80 bg-background/70 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-foreground tabular-nums">
                          Downloaded browser models ({cachedWebLlmModels.length})
                        </span>
                        {cachedWebLlmModels.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={webLlmState.status === 'loading' || !!deletingWebLlmTarget}
                            onClick={() => setWebLlmDeleteTarget('__all__')}
                            className="h-8 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive gap-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Delete all
                          </Button>
                        )}
                      </div>

                      {isRefreshingWebLlmCache && cachedWebLlmModels.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Checking browser storage...</p>
                      ) : cachedWebLlmModels.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No browser models are currently stored on this device.
                        </p>
                      ) : (
                        <ul className="space-y-1.5" aria-label="Downloaded browser models">
                          {cachedWebLlmModels.map((modelId) => {
                            const info = getWebLlmModelOption(modelId);
                            const isLoaded =
                              webLlmState.status === 'ready' && webLlmState.modelId === modelId;
                            const isDeletingThis = deletingWebLlmTarget === modelId;
                            return (
                              <li
                                key={modelId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-card/70 px-2.5 py-2 text-xs"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-foreground break-words">
                                      {info.label}
                                    </span>
                                    {isLoaded && (
                                      <Badge variant="secondary" className="text-[11px] py-0">
                                        Loaded
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-[11px] tabular-nums text-muted-foreground">
                                    {info.downloadSizeLabel} cached · {info.vramLabel}
                                  </p>
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={webLlmState.status === 'loading' || !!deletingWebLlmTarget}
                                  onClick={() => setWebLlmDeleteTarget(modelId)}
                                  aria-label={`Delete ${info.label} from browser cache`}
                                  className="h-9 lg:h-8 px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive gap-1.5 shrink-0"
                                >
                                  {isDeletingThis ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  Delete
                                </Button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>

                  <Separator />

                  {keyFields.map((field) => {
                    const feedback = verifyFeedback[field.id];
                    return (
                    <div key={field.id} className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Label htmlFor={`${field.id}-key`}>{field.label}</Label>
                          {field.isSaved && field.needsResave ? (
                            <Badge variant="destructive" className="text-xs gap-1">
                              <AlertCircle className="h-3 w-3" aria-hidden="true" />
                              Needs re-save
                            </Badge>
                          ) : field.isSaved ? (
                            <Badge variant="secondary" className="text-xs gap-1">
                              <Check className="h-3 w-3 text-primary" aria-hidden="true" />
                              Saved
                            </Badge>
                          ) : null}
                          {feedback && (
                            <Badge
                              variant={feedback.valid ? 'outline' : 'destructive'}
                              className="text-xs gap-1 max-w-[260px] truncate"
                              title={feedback.message}
                            >
                              {feedback.valid ? (
                                <Check className="h-3 w-3 text-primary shrink-0" aria-hidden="true" />
                              ) : (
                                <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              )}
                              <span className="truncate">{feedback.message}</span>
                            </Badge>
                          )}
                        </div>
                        <a
                          href={field.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-7 items-center gap-1 rounded px-1 text-xs text-primary underline hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {field.linkLabel}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </div>

                      <div className="flex flex-wrap sm:flex-nowrap gap-2">
                        <div className="relative flex-1 min-w-[200px]">
                          <Input
                            id={`${field.id}-key`}
                            type={revealedKey[field.id] ? 'text' : 'password'}
                            placeholder={field.placeholder}
                            value={field.value}
                            onChange={(e) => {
                              field.setValue(e.target.value);
                              setVerifyFeedback((prev) => ({ ...prev, [field.id]: undefined }));
                            }}
                            disabled={mode !== 'power'}
                            className={`pr-11 min-h-11 sm:min-h-9 ${
                              field.isSaved && !field.needsResave && !field.value
                                ? 'placeholder:text-foreground placeholder:opacity-100 placeholder:tracking-wide'
                                : ''
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedKey((prev) => ({ ...prev, [field.id]: !prev[field.id] }))
                            }
                            className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={`Toggle ${field.id} key visibility`}
                          >
                            {revealedKey[field.id] ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 sm:min-h-9"
                          disabled={
                            mode !== 'power' ||
                            (!field.value.trim() && !field.isSaved) ||
                            verifyingProvider === field.id
                          }
                          onClick={() => void handleVerifySingleKey(field.id, field.value, field.isSaved)}
                        >
                          {verifyingProvider === field.id ? 'Checking...' : 'Verify'}
                        </Button>

                        {field.isSaved && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={updateProfile.isPending}
                            className="h-11 w-11 sm:h-9 sm:w-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => handleClearKey(field.id)}
                            aria-label={`Remove saved ${field.id} key`}
                            title={`Remove saved ${field.id} key`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground max-w-[65ch]">{field.helpText}</p>
                      {field.needsResave && (
                        <p className="text-xs text-destructive max-w-[65ch]">
                          Saved key was encrypted with an older server secret. Paste your key above and click Save AI settings — no need to remove it first.
                        </p>
                      )}
                    </div>
                  );
                  })}

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Button type="submit" disabled={updateProfile.isPending} className="min-h-11 sm:min-h-9">
                      {updateProfile.isPending ? 'Saving...' : 'Save AI settings'}
                    </Button>
                    {isAiFormDirty && (
                      <span className="text-xs text-muted-foreground">Unsaved changes</span>
                    )}
                  </div>
                </form>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card className="border-border/70 shadow-sm">
                <CardHeader>
                  <CardTitle className="text-[0.9375rem]">Configured Keys</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Active Engine</span>
                    <span className="font-medium capitalize">{preferredProvider}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Ollama (Local)</span>
                    <span className="font-medium">
                      {ollamaProbe.available ? `Online (${ollamaProbe.models.length})` : 'Offline'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">WebLLM (Browser)</span>
                    <span className="font-medium">
                      {webLlmState.status === 'ready'
                        ? 'Loaded'
                        : webGpuSupported
                          ? 'Ready to load'
                          : 'No WebGPU'}
                    </span>
                  </div>
                  <Separator />
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Gemini</span>
                    <span className="font-medium">
                      {profile?.has_byok_gemini ? 'Custom BYOK' : 'Workspace default'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">OpenAI</span>
                    <span className="font-medium">
                      {profile?.has_byok_openai ? 'Custom BYOK' : 'Workspace default'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Claude</span>
                    <span className="font-medium">
                      {profile?.has_byok_claude ? 'Custom BYOK' : 'Workspace default'}
                    </span>
                  </div>
                </CardContent>
              </Card>

              <Card className="border-border/70 shadow-sm">
                <CardHeader>
                  <CardTitle className="text-[0.9375rem]">Security &amp; Privacy</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  <p>Personal keys are encrypted server-side with AES-256-GCM before storage and are never returned to the browser.</p>
                  <p>Note: PDF OCR and live Web Search grounding work best with a Google Gemini key.</p>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* ── Editor & Appearance Tab ───────────────────────────────────── */}
          <TabsContent value="appearance">
            <Card className="border-border/70 shadow-sm max-w-2xl">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Palette className="h-5 w-5 text-primary" />
                  Editor &amp; Appearance
                </CardTitle>
                <CardDescription>
                  Customize your visual theme, default writing typography, and auto-save cadence.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-3">
                  <Label>Color Theme</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Button
                      type="button"
                      variant={theme === 'light' ? 'default' : 'outline'}
                      className="justify-start gap-2"
                      onClick={() => handleThemeChange('light')}
                    >
                      <Sun className="h-4 w-4" />
                      Light Paper
                    </Button>
                    <Button
                      type="button"
                      variant={theme === 'dark' ? 'default' : 'outline'}
                      className="justify-start gap-2"
                      onClick={() => handleThemeChange('dark')}
                    >
                      <Moon className="h-4 w-4" />
                      Dark Ink
                    </Button>
                    <Button
                      type="button"
                      variant={theme === 'system' ? 'default' : 'outline'}
                      className="justify-start gap-2"
                      onClick={() => handleThemeChange('system')}
                    >
                      <Monitor className="h-4 w-4" />
                      System
                    </Button>
                  </div>
                </div>

                <Separator />

                <div className="space-y-2">
                  <Label htmlFor="editor-font">Default Editor Font</Label>
                  <Select value={editorFont} onValueChange={(v) => handleFontChange(v as EditorFontPreference)}>
                    <SelectTrigger id="editor-font">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="serif">EB Garamond (Editorial Serif)</SelectItem>
                      <SelectItem value="sans">Inter (Clean Sans-serif)</SelectItem>
                      <SelectItem value="mono">Monospace (Technical)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="autosave-delay">Auto-Save Cadence</Label>
                  <Select value={String(autoSaveMs)} onValueChange={handleAutoSaveChange}>
                    <SelectTrigger id="autosave-delay">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1000">Fast (1 second after typing)</SelectItem>
                      <SelectItem value="2000">Relaxed (2 seconds after typing)</SelectItem>
                      <SelectItem value="0">Manual save only (Cmd/Ctrl + S)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Account & Security Tab ────────────────────────────────────── */}
          <TabsContent value="account">
            <Card className="border-border/70 shadow-sm max-w-2xl">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-primary" />
                  Account &amp; Security
                </CardTitle>
                <CardDescription>Manage your Noesis account credentials and active session.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="flex items-center justify-between rounded-xl border bg-muted/30 p-4">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Signed in as</p>
                    <p className="font-medium">{profile?.email}</p>
                  </div>
                  <Badge variant="outline">Active</Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4">
                  <div>
                    <p className="font-medium">Password Reset</p>
                    <p className="text-sm text-muted-foreground">
                      Receive an email link to set or change your account password.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleSendPasswordReset()}
                    disabled={resetEmailSent || sendingReset}
                  >
                    {sendingReset
                      ? 'Sending...'
                      : resetEmailSent
                        ? 'Reset Email Sent'
                        : 'Send Reset Link'}
                  </Button>
                </div>

                <Separator />

                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="gap-2 min-h-11 sm:min-h-9"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    {signingOut ? 'Signing out...' : 'Sign out'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      {isAiFormDirty && (
        <div
          role="region"
          aria-label="Unsaved settings notice"
          className="fixed inset-x-3 bottom-4 z-40 flex justify-center pointer-events-none sm:inset-x-6 pb-[env(safe-area-inset-bottom)]"
        >
          <div className="popup-enter-bottom pointer-events-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover/95 px-4 py-3 text-popover-foreground shadow-lg backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-primary"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium leading-tight text-foreground">
                  {hasUnsavedApiKeys ? 'Unsaved API key changes' : 'Unsaved AI settings'}
                </p>
                <p className="text-xs text-muted-foreground break-words">
                  {hasUnsavedApiKeys
                    ? 'Save before leaving so your API keys are encrypted and stored.'
                    : 'Save to apply your updated AI engine or model.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={updateProfile.isPending}
                onClick={resetAiForm}
                className="h-9 lg:h-8 text-xs text-muted-foreground hover:text-foreground"
              >
                Discard
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={updateProfile.isPending}
                onClick={saveAiSettings}
                className="h-9 lg:h-8 text-xs"
              >
                {updateProfile.isPending ? 'Saving...' : 'Save AI settings'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <AlertDialog
        open={confirmClearKeysOpen}
        onOpenChange={(open) => {
          if (!open && !updateProfile.isPending) {
            setConfirmClearKeysOpen(false);
            setPendingPostClearAction(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Switch to Default mode and clear saved keys?</AlertDialogTitle>
            <AlertDialogDescription>
              Saving in Workspace Default mode will permanently remove your stored personal Gemini, OpenAI, and Claude keys.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateProfile.isPending}>Keep BYOK keys</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={updateProfile.isPending}
              onClick={(e) => {
                e.preventDefault();
                const nextAction = pendingPostClearAction;
                commitAiSettings(() => {
                  setPendingPostClearAction(null);
                  nextAction?.();
                });
              }}
            >
              {updateProfile.isPending ? 'Saving...' : 'Clear keys & switch'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!pendingLeaveAction}
        onOpenChange={(open) => !open && !updateProfile.isPending && setPendingLeaveAction(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>You have unsaved changes</AlertDialogTitle>
            <AlertDialogDescription>
              {hasUnsavedApiKeys
                ? 'Your entered API keys have not been saved yet. Save them before leaving, or discard your changes.'
                : 'Your changes in AI Providers & BYOK Keys have not been saved yet.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateProfile.isPending}>Stay here</AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              disabled={updateProfile.isPending}
              onClick={() => {
                const act = pendingLeaveAction;
                resetAiForm();
                setPendingLeaveAction(null);
                act?.();
              }}
            >
              Discard changes
            </Button>
            <AlertDialogAction
              disabled={updateProfile.isPending}
              onClick={(e) => {
                e.preventDefault();
                const act = pendingLeaveAction;
                if (!act) return;
                if (mode === 'standard' && hasSavedByok) {
                  setPendingLeaveAction(null);
                  setPendingPostClearAction(() => act);
                  setConfirmClearKeysOpen(true);
                  return;
                }
                commitAiSettings(() => {
                  setPendingLeaveAction(null);
                  act();
                });
              }}
            >
              {updateProfile.isPending ? 'Saving...' : 'Save & continue'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <WebLlmDownloadDialog
        open={!!pendingWebLlmPreloadModel}
        modelId={pendingWebLlmPreloadModel ?? webLlmModelInput}
        confirmLabel={`Download & preload (${selectedWebLlmOption.downloadSizeLabel})`}
        onCancel={() => setPendingWebLlmPreloadModel(null)}
        onConfirm={() => {
          const modelId = pendingWebLlmPreloadModel;
          setPendingWebLlmPreloadModel(null);
          if (modelId) {
            startWebLlmPreload(modelId);
          }
        }}
      />

      <AlertDialog
        open={!!webLlmDeleteTarget}
        onOpenChange={(open) => !open && !deletingWebLlmTarget && setWebLlmDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {webLlmDeleteTarget === '__all__'
                ? 'Delete all downloaded models?'
                : 'Delete downloaded model?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {webLlmDeleteTarget === '__all__' ? (
                <>
                  Remove all {cachedWebLlmModels.length} downloaded WebLLM models from browser
                  storage to free up disk space? You can download any model again anytime.
                </>
              ) : webLlmDeleteTarget ? (
                <>
                  Remove{' '}
                  <span className="break-words font-medium text-foreground">
                    &ldquo;{getWebLlmModelOption(webLlmDeleteTarget).label}&rdquo;
                  </span>{' '}
                  ({getWebLlmModelOption(webLlmDeleteTarget).downloadSizeLabel}) from browser
                  storage?
                  {webLlmState.status === 'ready' &&
                  webLlmState.modelId === webLlmDeleteTarget
                    ? ' It will also be unloaded from memory.'
                    : ''}
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!deletingWebLlmTarget} className="min-h-10 sm:min-h-9">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={!!deletingWebLlmTarget}
              aria-busy={!!deletingWebLlmTarget}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteWebLlmCache();
              }}
              className="min-h-10 gap-1.5 sm:min-h-9"
            >
              {deletingWebLlmTarget ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {deletingWebLlmTarget
                ? 'Deleting...'
                : webLlmDeleteTarget === '__all__'
                  ? 'Delete all'
                  : 'Delete model'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
