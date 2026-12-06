import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface KeyValueRowProps {
  label: string;
  value: ReactNode;
  mono?: boolean;
  className?: string;
}

export function KeyValueRow({ label, value, mono = false, className }: KeyValueRowProps) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 py-1 text-[12px]', className)}>
      <span className="text-[var(--text-muted)] shrink-0">{label}</span>
      <span
        className={cn(
          'text-right text-[var(--text-primary)] truncate min-w-0 select-text',
          mono ? 'font-mono-code text-[11px]' : 'tabular-nums',
        )}
      >
        {value}
      </span>
    </div>
  );
}
