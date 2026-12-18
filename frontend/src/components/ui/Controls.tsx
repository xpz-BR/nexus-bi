import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const CONTROL_BASE =
  'h-[30px] w-full rounded-xl border border-line-strong bg-surface px-2.5 text-[12.5px] text-ink transition-colors placeholder:text-ink-3 hover:border-ink-3 focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45';

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  children: ReactNode;
  wrapperClassName?: string;
}

export function SelectField({ label, id, children, className, wrapperClassName, ...rest }: SelectFieldProps) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1', wrapperClassName)}>
      <span className="ui-label text-ink-3">{label}</span>
      <select id={id} className={cn(CONTROL_BASE, 'appearance-none pr-6', className)} {...rest}>
        {children}
      </select>
    </label>
  );
}

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  icon?: ReactNode;
  wrapperClassName?: string;
}

export function TextField({ label, id, icon, className, wrapperClassName, ...rest }: TextFieldProps) {
  const input = (
    <div className="relative flex items-center">
      {icon ? (
        <span className="pointer-events-none absolute left-2.5 flex text-ink-3" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <input
        id={id}
        className={cn(CONTROL_BASE, icon && 'pl-8', !label && 'w-auto', className)}
        {...rest}
      />
    </div>
  );
  if (!label) return input;
  return (
    <label className={cn('flex min-w-0 flex-col gap-1', wrapperClassName)}>
      <span className="ui-label text-ink-3">{label}</span>
      {input}
    </label>
  );
}

export { CONTROL_BASE };
