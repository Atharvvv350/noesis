import { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import type { AiActionType } from '@workspace/api-client-react';
import type { AiActionErrorKind } from '@/lib/ai-errors';
import type { AiEnginePreference } from '@/lib/preferences';
import { Button } from '@/components/ui/button';
import {
  AlertCircle,
  Cpu,
  HardDrive,
  Loader2,
  RotateCcw,
  Settings,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';

export interface AiActionFailureState {
  action: AiActionType;
  actionLabel: string;
  kind: AiActionErrorKind;
  title: string;
  message: string;
  retryable: boolean;
}

interface AiActionErrorPopupProps {
  error: AiActionFailureState | null;
  activeEngine: AiEnginePreference;
  isRetrying: boolean;
  onRetry: () => void;
  onDismiss: () => void;
  onFocusEditor?: () => void;
  onSwitchEngineAndRetry?: (engine: AiEnginePreference) => void;
  onOpenSettings?: () => void;
}

/**
 * Non-blocking bottom-of-screen error popup for failed notebook AI actions.
 * Portaled to document.body so parent scroll/overflow containers never clip it.
 */
export function AiActionErrorPopup({
  error,
  activeEngine,
  isRetrying,
  onRetry,
  onDismiss,
  onFocusEditor,
  onSwitchEngineAndRetry,
  onOpenSettings,
}: AiActionErrorPopupProps) {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!error) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const openOverlay = document.querySelector(
        '[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]',
      );
      if (openOverlay) return;
      onDismiss();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [error, onDismiss]);

  if (!error || typeof document === 'undefined') return null;

  const showSettings =
    !!onOpenSettings &&
    (error.kind === 'byok' ||
      error.kind === 'rate_limit' ||
      error.kind === 'ollama' ||
      error.kind === 'webllm' ||
      error.kind === 'server');

  const showEngineSwitch =
    !!onSwitchEngineAndRetry &&
    (error.kind === 'byok' ||
      error.kind === 'rate_limit' ||
      error.kind === 'network' ||
      error.kind === 'ollama' ||
      error.kind === 'webllm');

  const Icon = error.kind === 'network' ? WifiOff : AlertCircle;

  return createPortal(
    <div
      className="fixed inset-x-3 bottom-[4.5rem] z-40 flex justify-center pointer-events-none sm:inset-x-6 lg:bottom-5 pb-[env(safe-area-inset-bottom)]"
      aria-live="assertive"
    >
      <div
        role="alert"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="popup-enter-bottom pointer-events-auto w-full max-w-lg rounded-xl border border-destructive/35 bg-popover/95 p-3.5 text-popover-foreground shadow-lg backdrop-blur-md sm:p-4"
      >
        <div className="flex items-start gap-3">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-destructive/25 bg-destructive/10 text-destructive"
            aria-hidden="true"
          >
            <Icon className="h-4 w-4" />
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p id={titleId} className="text-sm font-semibold leading-snug text-foreground">
                {error.title}
              </p>
              <span className="inline-flex items-center rounded-md border border-border/80 bg-muted/70 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {error.actionLabel}
              </span>
            </div>
            <p
              id={descId}
              className="max-h-24 overflow-y-auto break-words text-xs leading-relaxed text-muted-foreground"
            >
              {error.message}
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onDismiss}
            aria-label="Dismiss AI action error"
            title="Dismiss"
            className="-mr-1 -mt-1 h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground lg:h-7 lg:w-7"
          >
            <X className="h-4 w-4 lg:h-3.5 lg:w-3.5" aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5 sm:pl-11">
          {error.retryable && (
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={isRetrying}
              onClick={onRetry}
              className="h-9 gap-1.5 text-xs lg:h-8"
            >
              {isRetrying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isRetrying ? 'Retrying...' : 'Retry'}
            </Button>
          )}

          {error.kind === 'empty_note' && onFocusEditor && (
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={onFocusEditor}
              className="h-9 gap-1.5 text-xs lg:h-8"
            >
              Focus editor
            </Button>
          )}

          {showEngineSwitch && (
            <>
              {(error.kind === 'ollama' || error.kind === 'webllm') && activeEngine !== 'auto' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isRetrying}
                  onClick={() => onSwitchEngineAndRetry('auto')}
                  className="h-9 gap-1.5 text-xs lg:h-8"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry with Auto
                </Button>
              )}
              {activeEngine !== 'ollama' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isRetrying}
                  onClick={() => onSwitchEngineAndRetry('ollama')}
                  className="h-9 gap-1.5 text-xs lg:h-8"
                >
                  <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry with Ollama
                </Button>
              )}
              {activeEngine !== 'webllm' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isRetrying}
                  onClick={() => onSwitchEngineAndRetry('webllm')}
                  className="h-9 gap-1.5 text-xs lg:h-8"
                >
                  <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry with WebLLM
                </Button>
              )}
            </>
          )}

          {error.kind === 'auth' && (
            <Button type="button" size="sm" variant="default" asChild className="h-9 gap-1.5 text-xs lg:h-8">
              <Link href="/login">Sign in again</Link>
            </Button>
          )}

          {showSettings && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onOpenSettings}
              className="h-9 gap-1.5 text-xs text-muted-foreground hover:text-foreground lg:h-8"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Settings
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
