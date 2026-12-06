import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface SectionHeaderProps {
  title: string;
  count?: number;
  action?: ReactNode;
  className?: string;
}

export function SectionHeader({ title, count, action, className }: SectionHeaderProps) {
  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      <div className="flex items-center gap-2 min-w-0">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] truncate">
          {title}
        </h2>
        {typeof count === 'number' ? (
          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{count}</span>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
