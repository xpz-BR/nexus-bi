import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

const VARIANTS: Record<Variant, string> = {
  primary:
    'border border-transparent bg-accent text-[#0B0B0D] font-semibold hover:bg-[#A8C9FF] shadow-[0_6px_16px_-10px_rgba(143,184,255,0.9)]',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-elevated hover:border-transparent',
  ghost: 'border border-transparent bg-transparent text-ink-2 hover:bg-surface hover:text-ink',
  danger: 'border border-transparent bg-neg/15 text-neg hover:bg-neg/25',
};

const SIZES: Record<Size, string> = {
  sm: 'h-7 px-3 text-[12px] gap-1.5',
  md: 'h-9 px-4 text-[13px] gap-2',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center rounded-full font-medium whitespace-nowrap transition-all duration-150 select-none',
        'disabled:cursor-not-allowed disabled:opacity-40',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
