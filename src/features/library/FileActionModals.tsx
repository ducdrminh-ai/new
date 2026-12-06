import { useState, type FormEvent } from 'react';
import { AlertCircle, FolderSearch, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/context/appContextStore';
import {
  copyFile,
  deleteFile,
  extractErrorMessage,
  isTauriRuntime,
  moveFile,
  pickDirectoryDialog,
  renameFile,
} from '@/lib/tauri';

export function FileActionModals() {
  const { fileActionModal, closeFileActionModal, refreshIndexing, selectFile } = useApp();

  if (!fileActionModal) {
    return null;
  }

  return (
    <FileActionModalInner
      key={`${fileActionModal.kind}-${fileActionModal.file.id}`}
      kind={fileActionModal.kind}
      file={fileActionModal.file}
      onClose={closeFileActionModal}
      onSuccess={async (updatedFileId) => {
        if (updatedFileId === null) {
          selectFile(null);
        }
        await refreshIndexing();
        closeFileActionModal();
      }}
    />
  );
}

function FileActionModalInner({
  kind,
  file,
  onClose,
  onSuccess,
}: {
  kind: 'rename' | 'move' | 'copy' | 'delete';
  file: NonNullable<ReturnType<typeof useApp>['fileActionModal']>['file'];
  onClose: () => void;
  onSuccess: (updatedFileId?: string | null) => Promise<void>;
}) {
  const [nameValue, setNameValue] = useState(
    kind === 'copy' ? `${file.stem}_copy${file.extension ? `.${file.extension}` : ''}` : file.name,
  );
  const [dirValue, setDirValue] = useState(file.parentDir);
  const [permanentDelete, setPermanentDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleBrowse = async () => {
    setError(null);
    try {
      const selected = await pickDirectoryDialog();
      if (selected) {
        setDirValue(selected);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (kind === 'rename') {
        const updated = await renameFile(file.id, nameValue);
        await onSuccess(updated.id);
      } else if (kind === 'move') {
        const updated = await moveFile(file.id, dirValue);
        await onSuccess(updated.id);
      } else if (kind === 'copy') {
        const created = await copyFile(file.id, dirValue, nameValue.trim() || undefined);
        await onSuccess(created.id);
      } else {
        await deleteFile(file.id, permanentDelete, true);
        await onSuccess(null);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const titles = {
    rename: 'Rename File',
    move: 'Move File',
    copy: 'Copy File',
    delete: 'Delete File',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop-overlay)] p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titles[kind]}
        className="w-full max-w-[440px] rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-overlay)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{titles[kind]}</h3>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4">
          <div className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="text-[12px] font-medium text-[var(--text-primary)] truncate">
              {file.name}
            </div>
            <div className="mt-0.5 truncate font-mono-code text-[11px] text-[var(--text-muted)]">
              {file.path}
            </div>
          </div>

          {kind === 'rename' ? (
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                New filename
              </span>
              <input
                type="text"
                autoFocus
                value={nameValue}
                onChange={(e) => setNameValue(e.target.value)}
                aria-label="New filename"
                className="h-8 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
          ) : null}

          {kind === 'move' || kind === 'copy' ? (
            <div className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Destination folder
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    autoFocus
                    value={dirValue}
                    onChange={(e) => setDirValue(e.target.value)}
                    aria-label="Destination folder"
                    className="h-8 flex-1 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  {isTauriRuntime() ? (
                    <Button variant="secondary" size="sm" onClick={() => void handleBrowse()}>
                      <FolderSearch className="h-3.5 w-3.5" />
                      <span>Browse</span>
                    </Button>
                  ) : null}
                </div>
              </label>

              {kind === 'copy' ? (
                <label className="block space-y-1.5">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Copy filename
                  </span>
                  <input
                    type="text"
                    value={nameValue}
                    onChange={(e) => setNameValue(e.target.value)}
                    aria-label="Copy filename"
                    className="h-8 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </label>
              ) : null}
            </div>
          ) : null}

          {kind === 'delete' ? (
            <div className="space-y-3">
              <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                This will remove the file on disk. Any notes or PDF page links associated with this
                file are preserved in FilePilot.
              </p>
              <label className="flex items-center gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={permanentDelete}
                  onChange={(e) => setPermanentDelete(e.target.checked)}
                />
                <span>Delete permanently (skip OS Trash)</span>
              </label>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[5px] border border-[var(--status-err)]/40 bg-[var(--bg-surface)] px-3 py-2 text-[12px] text-[var(--status-err)]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="break-words">{error}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={kind === 'delete' ? 'danger' : 'primary'}
              size="sm"
              disabled={submitting}
            >
              {kind === 'rename'
                ? 'Rename'
                : kind === 'move'
                  ? 'Move File'
                  : kind === 'copy'
                    ? 'Copy File'
                    : permanentDelete
                      ? 'Confirm Permanent Delete'
                      : 'Confirm Move to Trash'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
