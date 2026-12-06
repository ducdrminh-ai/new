import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: 'sm' | 'md';
  children: ReactNode;
}

export function IconButton({
  label,
  active,
  size = 'md',
  className,
  type = 'button',
  title,
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      aria-pressed={active !== undefined ? active : undefined}
      className={cn(
        'inline-flex items-center justify-center rounded-[5px] transition-colors duration-150 shrink-0',
        size === 'sm' ? 'h-6 w-6' : 'h-7 w-7',
        active
          ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
        'disabled:opacity-45',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
