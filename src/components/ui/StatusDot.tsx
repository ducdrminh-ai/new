import { cn } from '@/lib/cn';

export type StatusDotState = 'idle' | 'ok' | 'indexing' | 'warn' | 'err';

const stateClasses: Record<StatusDotState, string> = {
  idle: 'bg-[var(--text-muted)]',
  ok: 'bg-[var(--status-ok)]',
  indexing: 'bg-[var(--accent)]',
  warn: 'bg-[var(--status-warn)]',
  err: 'bg-[var(--status-err)]',
};

export interface StatusDotProps {
  state?: StatusDotState;
  className?: string;
}

export function StatusDot({ state = 'idle', className }: StatusDotProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block h-2 w-2 rounded-full shrink-0', stateClasses[state], className)}
    />
  );
}
