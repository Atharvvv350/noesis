import type { KeyboardEvent } from 'react';

/**
 * Bespoke Noesis folio monogram matching `public/favicon.svg`.
 */
export function NoesisMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M12 5.2C10.1 4.2 7.5 4.2 5 5V18.2C7.5 17.4 10.1 17.4 12 18.6C13.9 17.4 16.5 17.4 19 18.2V5C16.5 4.2 13.9 4.2 12 5.2Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M12 5.2V18.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M7.2 8.6H9.8M7.2 11.4H9.4M14.2 8.6H16.8M14.6 11.4H16.8"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        opacity="0.72"
      />
      <circle cx="15.8" cy="14.2" r="1.1" fill="hsl(var(--accent))" />
    </svg>
  );
}

/**
 * Roving keyboard handler for ARIA `role="tablist"` widgets.
 * Supports ArrowLeft, ArrowRight, Home, and End and focuses the activated tab button.
 */
export function handleTabKeyDown<T extends string>(
  event: KeyboardEvent<HTMLButtonElement>,
  values: readonly T[],
  currentValue: T,
  onSelect: (next: T) => void,
  idPrefix: string,
) {
  const index = values.indexOf(currentValue);
  if (index === -1) return;

  let nextIndex: number | null = null;
  if (event.key === 'ArrowRight') {
    nextIndex = (index + 1) % values.length;
  } else if (event.key === 'ArrowLeft') {
    nextIndex = (index - 1 + values.length) % values.length;
  } else if (event.key === 'Home') {
    nextIndex = 0;
  } else if (event.key === 'End') {
    nextIndex = values.length - 1;
  }

  if (nextIndex === null) return;

  event.preventDefault();
  const nextValue = values[nextIndex];
  onSelect(nextValue);

  window.requestAnimationFrame(() => {
    document.getElementById(`${idPrefix}-tab-${nextValue}`)?.focus();
  });
}
