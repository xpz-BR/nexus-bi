import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import type { RecordStatus, Severity } from '../../types/api';

export type BadgeTone = 'positive' | 'negative' | 'warning' | 'neutral' | 'accent';

const TONE_CLASSES: Record<BadgeTone, string> = {
  positive: 'border-pos/40 bg-pos/10 text-pos',
  negative: 'border-neg/45 bg-neg/10 text-neg',
  warning: 'border-warn/45 bg-warn/10 text-warn',
  neutral: 'border-line-strong bg-surface text-ink-2',
  accent: 'border-accent/50 bg-accent/10 text-accent',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
  title,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-[3px] text-[10.5px] font-medium leading-none whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const STATUS_TONE: Record<RecordStatus, BadgeTone> = {
  valid: 'positive',
  warning: 'warning',
  error: 'negative',
};

const STATUS_LABEL: Record<RecordStatus, string> = {
  valid: 'Valid',
  warning: 'Warning',
  error: 'Error',
};

export function StatusBadge({ status, className }: { status: RecordStatus; className?: string }) {
  return (
    <Badge tone={STATUS_TONE[status]} className={className}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge tone={severity === 'error' ? 'negative' : 'warning'}>{severity}</Badge>;
}

export function ToneBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <Badge tone={tone}>{children}</Badge>;
}
