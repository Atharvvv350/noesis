import { Loader2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  secondaryActionDisabled?: boolean;
  secondaryActionLoading?: boolean;
  secondaryActionIcon?: LucideIcon;
  secondaryActionNote?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  actionDisabled,
  secondaryActionLabel,
  onSecondaryAction,
  secondaryActionDisabled,
  secondaryActionLoading,
  secondaryActionIcon: SecondaryIcon,
  secondaryActionNote,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center px-6 py-10">
      <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center mb-4">
        <Icon className="w-7 h-7 text-muted-foreground" aria-hidden="true" />
      </div>
      <h2 className="text-lg font-semibold mb-2">{title}</h2>
      <p className="text-sm text-muted-foreground max-w-md mb-6">{description}</p>
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {actionLabel && onAction && (
          <Button
            type="button"
            onClick={onAction}
            disabled={actionDisabled}
            data-testid="empty-state-action"
          >
            {actionLabel}
          </Button>
        )}
        {secondaryActionLabel && onSecondaryAction && (
          <Button
            type="button"
            variant="outline"
            onClick={onSecondaryAction}
            disabled={secondaryActionDisabled || secondaryActionLoading}
            className="gap-2"
          >
            {secondaryActionLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : SecondaryIcon ? (
              <SecondaryIcon className="h-4 w-4" aria-hidden="true" />
            ) : null}
            {secondaryActionLabel}
          </Button>
        )}
      </div>
      {secondaryActionNote && (
        <p className="mt-3 max-w-md text-xs text-muted-foreground">{secondaryActionNote}</p>
      )}
    </div>
  );
}
