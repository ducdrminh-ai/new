import { useEffect, useRef } from 'react';
import {
  Copy,
  ExternalLink,
  Eye,
  FolderInput,
  FolderKanban,
  FolderOpen,
  Layers,
  Pencil,
  Star,
  Trash2,
} from 'lucide-react';
import { useApp } from '@/context/appContextStore';
import type { FileRecord } from '@/types/file';

export interface FileContextMenuProps {
  file: FileRecord;
  x: number;
  y: number;
  onClose: () => void;
}

export function FileContextMenu({ file, x, y, onClose }: FileContextMenuProps) {
  const {
    openFileTab,
    openFileDefault,
    revealFileInFolder,
    toggleFileFavorite,
    openFileActionModal,
    collections,
    workspaces,
    attachFilesToCollection,
    attachFilesToWorkspace,
  } = useApp();

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const firstItem = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    firstItem?.focus();

    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }

      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
        );
        if (items.length === 0) return;
        event.preventDefault();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (event.key === 'ArrowDown') {
          nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
        } else if (event.key === 'ArrowUp') {
          nextIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
        } else if (event.key === 'End') {
          nextIdx = items.length - 1;
        }
        items[nextIdx]?.focus();
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey, true);
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  const left = Math.min(x, Math.max(12, window.innerWidth - 240));
  const top = Math.min(y, Math.max(12, window.innerHeight - 410));

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(file.path);
    } catch {
      // Clipboard unavailable in restricted headless context.
    }
    onClose();
  };

  const itemClass =
    'flex w-full items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-left text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Actions for ${file.name}`}
      style={{ left, top }}
      className="fixed z-50 w-[212px] rounded-[7px] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-overlay)]"
    >
      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          openFileTab(file);
          onClose();
        }}
      >
        <Eye className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>Open in Viewer</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          void openFileDefault(file.id);
          onClose();
        }}
      >
        <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>Open Externally</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          void revealFileInFolder(file.id);
          onClose();
        }}
      >
        <FolderOpen className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>Reveal in Folder</span>
      </button>

      <button type="button" role="menuitem" className={itemClass} onClick={() => void copyPath()}>
        <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>Copy Path</span>
      </button>

      <div className="my-1 border-t border-[var(--border-subtle)]" />

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          void toggleFileFavorite(file.id);
          onClose();
        }}
      >
        <Star className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>{file.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</span>
      </button>

      <div className="my-1 border-t border-[var(--border-subtle)]" />

      <div className="space-y-1 px-2 py-1">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <select
            aria-label="Add to Collection"
            value=""
            disabled={collections.length === 0}
            onChange={(event) => {
              const collectionId = event.target.value;
              if (collectionId) {
                void attachFilesToCollection(collectionId, [file.id]);
                onClose();
              }
            }}
            className="h-7 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
          >
            <option value="" disabled>
              {collections.length === 0 ? 'No collections yet' : 'Add to Collection…'}
            </option>
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <select
            aria-label="Add to Workspace"
            value=""
            disabled={workspaces.length === 0}
            onChange={(event) => {
              const workspaceId = event.target.value;
              if (workspaceId) {
                void attachFilesToWorkspace(workspaceId, [file.id]);
                onClose();
              }
            }}
            className="h-7 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
          >
            <option value="" disabled>
              {workspaces.length === 0 ? 'No workspaces yet' : 'Add to Workspace…'}
            </option>
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="my-1 border-t border-[var(--border-subtle)]" />

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          openFileActionModal('rename', file);
          onClose();
        }}
      >
        <Pencil className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>Rename</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          openFileActionModal('move', file);
          onClose();
        }}
      >
        <FolderInput className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>Move to…</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          openFileActionModal('copy', file);
          onClose();
        }}
      >
        <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        <span>Copy to…</span>
      </button>

      <div className="my-1 border-t border-[var(--border-subtle)]" />

      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-left text-[12px] text-[var(--status-err)] hover:bg-[var(--bg-hover)] transition-colors"
        onClick={() => {
          openFileActionModal('delete', file);
          onClose();
        }}
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>Delete…</span>
      </button>
    </div>
  );
}
