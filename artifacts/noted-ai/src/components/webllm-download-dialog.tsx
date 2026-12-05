import { getWebLlmModelOption } from '@/lib/preferences';
import { isWebGpuSupported } from '@/lib/webllm';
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
import { Button } from '@/components/ui/button';
import { AlertTriangle, Cpu, Download, HardDrive } from 'lucide-react';

interface WebLlmDownloadDialogProps {
  open: boolean;
  modelId: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  onSwitchToAuto?: () => void;
}

/**
 * Confirmation warning shown before downloading a WebLLM model onto the user's device.
 * Discloses approximate download size, GPU VRAM, system RAM, and hardware requirements.
 */
export function WebLlmDownloadDialog({
  open,
  modelId,
  confirmLabel,
  onConfirm,
  onCancel,
  onSwitchToAuto,
}: WebLlmDownloadDialogProps) {
  const model = getWebLlmModelOption(modelId);
  const webGpuReady = isWebGpuSupported();
  const actionText = confirmLabel ?? `Download (${model.downloadSizeLabel})`;

  return (
    <AlertDialog open={open} onOpenChange={(nextOpen) => !nextOpen && onCancel()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2.5 text-left">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary"
              aria-hidden="true"
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <span>Download AI model to your device?</span>
          </AlertDialogTitle>
          <AlertDialogDescription className="text-left leading-relaxed">
            Noesis is about to download this AI model into your browser storage and run it on your
            own hardware. Downloading and running models locally uses significant bandwidth, disk
            cache, GPU memory, and battery — nothing has started yet.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground shrink-0">Model</span>
            <span className="text-right font-medium text-foreground break-words">{model.label}</span>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Download size
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {model.downloadSizeLabel} <span className="font-normal text-muted-foreground">(cached locally)</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              GPU memory (VRAM)
            </span>
            <span className="font-semibold tabular-nums text-foreground">{model.vramLabel}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">System memory</span>
            <span className="font-semibold tabular-nums text-foreground">{model.recommendedRamLabel}</span>
          </div>
          <p className="border-t border-border/60 pt-2 text-[11px] leading-snug text-muted-foreground">
            {model.resourceNote}
          </p>
        </div>

        {!webGpuReady && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            WebGPU is not available in this browser, so this model cannot run here. Switch to Auto
            or local Ollama instead.
          </div>
        )}

        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel onClick={onCancel} className="min-h-10 sm:min-h-9">
            Cancel
          </AlertDialogCancel>
          {onSwitchToAuto && (
            <Button
              type="button"
              variant="outline"
              onClick={onSwitchToAuto}
              className="min-h-10 sm:min-h-9"
            >
              Use Auto instead
            </Button>
          )}
          <AlertDialogAction
            disabled={!webGpuReady}
            onClick={onConfirm}
            className="min-h-10 gap-1.5 sm:min-h-9"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {actionText}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
