import { AlertCircle, Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type SaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';

interface SaveIndicatorProps {
  status: SaveStatus;
  onRetry?: () => void;
}

export function SaveIndicator({ status, onRetry }: SaveIndicatorProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-w-[78px] items-center justify-end gap-1.5 text-xs"
    >
      {status === 'unsaved' && (
        <span className="status-confirm inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-accent shrink-0" aria-hidden="true" />
          <span className="text-muted-foreground">Unsaved</span>
        </span>
      )}
      {status === 'saving' && (
        <span className="status-confirm inline-flex items-center gap-1.5">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="text-muted-foreground saving-indicator">Saving...</span>
        </span>
      )}
      {status === 'saved' && (
        <span className="status-confirm inline-flex items-center gap-1.5">
          <Check className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
          <span className="text-muted-foreground">Saved</span>
        </span>
      )}
      {status === 'error' && (
        <span className="status-confirm inline-flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 text-destructive shrink-0" aria-hidden="true" />
          <span className="text-destructive">Failed</span>
          {onRetry && (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={onRetry}
              className="h-auto p-0 text-xs focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </Button>
          )}
        </span>
      )}
    </div>
  );
}
