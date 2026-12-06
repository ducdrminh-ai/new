import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actions?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actions,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'px-4 py-6' : 'px-6 py-12',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
          compact ? 'mb-2.5 h-8 w-8' : 'mb-3.5 h-10 w-10',
        )}
      >
        <Icon className={compact ? 'h-4 w-4' : 'h-5 w-5'} strokeWidth={1.6} />
      </div>
      <h3
        className={cn(
          'font-medium text-[var(--text-primary)]',
          compact ? 'text-[13px]' : 'text-[14px]',
        )}
      >
        {title}
      </h3>
      <p
        className={cn(
          'mt-1 text-[var(--text-secondary)] leading-relaxed',
          compact ? 'max-w-[300px] text-[12px]' : 'max-w-[420px] text-[13px]',
        )}
      >
        {description}
      </p>
      {actions ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{actions}</div> : null}
    </div>
  );
}
