import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface ToggleButtonProps {
  pressed: boolean;
  onChange: (next: boolean) => void;
  children: ReactNode;
  title?: string;
  className?: string;
  disabled?: boolean;
}

/** Accessible pressed-state toggle (used for "vs prior" comparisons). */
export function ToggleButton({
  pressed,
  onChange,
  children,
  title,
  className,
  disabled = false,
}: ToggleButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!pressed)}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition-colors duration-150',
        pressed
          ? 'border-accent/40 bg-accent/15 text-accent'
          : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
        'disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
    >
      {children}
    </button>
  );
}
