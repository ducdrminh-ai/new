import { useState } from 'react';
import { Check, Copy, Eye, FolderOpen, Star } from 'lucide-react';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';
import type { FileRecord } from '@/types/file';

export function FileRowQuickActions({
  file,
  className,
}: {
  file: FileRecord;
  className?: string;
}) {
  const { openFileTab, revealFileInFolder, toggleFileFavorite, pushToast } = useApp();
  const [copied, setCopied] = useState(false);

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(file.path);
      setCopied(true);
      pushToast(`Copied path for ${file.name}`, 'info');
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      pushToast('Clipboard unavailable in this context', 'error');
    }
  };

  return (
    <div className={cn('flex items-center gap-0.5 shrink-0', className)}>
      <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
        <button
          type="button"
          aria-label={`Open ${file.name}`}
          title="Open"
          onClick={(e) => {
            e.stopPropagation();
            openFileTab(file);
          }}
          className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] transition-colors"
        >
          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          aria-label={`Reveal ${file.name} in folder`}
          title="Reveal in Folder"
          onClick={(e) => {
            e.stopPropagation();
            void revealFileInFolder(file.id);
          }}
          className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] transition-colors"
        >
          <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          aria-label={`Copy path of ${file.name}`}
          title={copied ? 'Copied path' : 'Copy Path'}
          onClick={(e) => {
            e.stopPropagation();
            void handleCopyPath();
          }}
          className={cn(
            'rounded-[4px] p-1 transition-colors',
            copied
              ? 'text-[var(--status-ok)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]',
          )}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5" strokeWidth={1.9} />
          ) : (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </button>
      </div>

      <button
        type="button"
        aria-label={file.isFavorite ? `Unstar ${file.name}` : `Star ${file.name}`}
        title={file.isFavorite ? 'Remove from Favorites' : 'Pin to Favorites'}
        onClick={(e) => {
          e.stopPropagation();
          void toggleFileFavorite(file.id);
        }}
        className={cn(
          'rounded-[4px] p-1 transition-all duration-150',
          file.isFavorite
            ? 'text-[var(--status-warn)] opacity-100'
            : 'text-[var(--text-muted)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]',
        )}
      >
        <Star
          className="h-3.5 w-3.5"
          strokeWidth={1.75}
          fill={file.isFavorite ? 'currentColor' : 'none'}
        />
      </button>
    </div>
  );
}
