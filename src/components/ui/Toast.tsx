import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'info' | 'error';
}

export function ToastViewport() {
  const { toasts, dismissToast } = useApp();

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex max-w-[360px] flex-col gap-2">
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'error'
              ? AlertCircle
              : Info;
        return (
          <div
            key={toast.id}
            role="status"
            aria-live="polite"
            className={cn(
              'pointer-events-auto flex items-center justify-between gap-2.5 rounded-[7px] border px-3 py-2 text-[12px] shadow-[var(--shadow-overlay)] backdrop-blur-sm',
              toast.tone === 'error'
                ? 'border-[var(--status-err)]/40 bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-primary)]',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon
                className={cn(
                  'h-3.5 w-3.5 shrink-0',
                  toast.tone === 'success'
                    ? 'text-[var(--status-ok)]'
                    : toast.tone === 'error'
                      ? 'text-[var(--status-err)]'
                      : 'text-[var(--accent)]',
                )}
                strokeWidth={1.9}
              />
              <span className="truncate font-medium">{toast.message}</span>
            </span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(toast.id)}
              className="rounded-[4px] p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
