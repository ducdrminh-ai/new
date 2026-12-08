import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileSearch,
  FolderOpen,
  NotebookPen,
  PanelRightClose,
  Pencil,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Kbd } from '@/components/ui/Kbd';
import { KeyValueRow } from '@/components/ui/KeyValueRow';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { InspectorSkeleton } from '@/components/ui/Skeleton';
import { useApp } from '@/context/appContextStore';
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import { listFileNotes } from '@/lib/tauri';
import { getSectionMeta } from '@/types/navigation';
import type { NoteSummary } from '@/types/note';

const INSPECTOR_PLACEHOLDER_FIELDS = [
  { label: 'Filename', value: '—' },
  { label: 'File type', value: '—' },
  { label: 'Size', value: '—' },
  { label: 'Last modified', value: '—' },
  { label: 'Location', value: '—' },
] as const;

const SHORTCUTS = [
  { label: 'Global search', keys: 'Ctrl + K' },
  { label: 'Quick launcher', keys: 'Ctrl + Shift + Space' },
  { label: 'Star selected', keys: 'Ctrl + Shift + F' },
  { label: 'Toggle sidebar', keys: 'Ctrl + B' },
  { label: 'Toggle inspector', keys: 'Ctrl + I' },
  { label: 'All shortcuts', keys: 'Ctrl + /' },
  { label: 'Close overlay', keys: 'Esc' },
] as const;

export function InspectorPanel() {
  const {
    activeSection,
    inspectorCollapsed,
    toggleInspector,
    isHydrating,
    selectedFileDetail,
    toggleFileFavorite,
    openFileTab,
    openFileDefault,
    revealFileInFolder,
    openFileActionModal,
    collections,
    workspaces,
    attachFilesToCollection,
    attachFilesToWorkspace,
    removeCollectionMembership,
    removeWorkspaceMembership,
    selectCollection,
    selectWorkspace,
    notesRefreshTick,
    openNoteInLibrary,
    setViewerNotesOpen,
  } = useApp();

  const [copiedPath, setCopiedPath] = useState(false);
  const [linkedNotes, setLinkedNotes] = useState<NoteSummary[]>([]);

  const selectedFileId = selectedFileDetail?.file.id ?? null;

  useEffect(() => {
    let active = true;
    if (!selectedFileId) {
      const clearTimer = window.setTimeout(() => {
        if (active) setLinkedNotes([]);
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(clearTimer);
      };
    }

    listFileNotes(selectedFileId)
      .then((rows) => {
        if (active) setLinkedNotes(rows);
      })
      .catch(() => {
        if (active) setLinkedNotes([]);
      });
    return () => {
      active = false;
    };
  }, [notesRefreshTick, selectedFileId]);

  if (inspectorCollapsed) {
    return null;
  }

  const section = getSectionMeta(activeSection);
  const file = selectedFileDetail?.file ?? null;

  const handleCopyPath = async () => {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.path);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1500);
    } catch {
      // Clipboard unavailable in restricted contexts.
    }
  };

  return (
    <aside
      aria-label="Inspector"
      className="flex h-full w-[288px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none"
    >
      <div className="flex h-[44px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <span className="text-[12px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Inspector
        </span>
        <IconButton
          label="Collapse inspector panel"
          title="Collapse inspector (Ctrl+I)"
          onClick={toggleInspector}
          size="sm"
        >
          <PanelRightClose className="h-4 w-4" />
        </IconButton>
      </div>

      {isHydrating ? (
        <InspectorSkeleton />
      ) : file && selectedFileDetail ? (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {/* Selected file header */}
          <section className="p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <FileTypeIcon
                  category={file.category}
                  extension={file.extension}
                  size="lg"
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)] break-words select-text">
                    {file.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge tone="neutral">{file.category}</Badge>
                    {file.extension ? (
                      <Badge tone="neutral" className="font-mono-code">
                        .{file.extension}
                      </Badge>
                    ) : null}
                    {file.status === 'missing' ? <Badge tone="warn">Missing</Badge> : null}
                  </div>
                </div>
              </div>
              <IconButton
                label={file.isFavorite ? 'Remove favorite' : 'Add favorite'}
                active={file.isFavorite}
                onClick={() => void toggleFileFavorite(file.id)}
                size="sm"
              >
                <Star
                  className={file.isFavorite ? 'h-3.5 w-3.5 text-[var(--status-warn)]' : 'h-3.5 w-3.5'}
                  fill={file.isFavorite ? 'currentColor' : 'none'}
                />
              </IconButton>
            </div>
          </section>

          {/* Metadata */}
          <section className="p-4 space-y-1">
            <SectionHeader title="Metadata" className="pb-1.5" />
            <KeyValueRow label="Size" value={formatBytes(file.sizeBytes)} />
            <KeyValueRow label="Modified" value={formatRelativeTime(file.modifiedAt)} />
            <KeyValueRow label="Created" value={formatRelativeTime(file.createdAt)} />
            <KeyValueRow label="Last opened" value={formatRelativeTime(file.lastOpenedAt)} />
            <KeyValueRow label="MIME" value={file.mimeType ?? '—'} mono />
          </section>

          {/* Original filesystem location */}
          <section className="p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <SectionHeader title="Location" />
              <button
                type="button"
                onClick={() => void handleCopyPath()}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {copiedPath ? <Check className="h-3 w-3 text-[var(--status-ok)]" /> : <Copy className="h-3 w-3" />}
                <span>{copiedPath ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="break-all rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 font-mono-code text-[11px] leading-relaxed text-[var(--text-secondary)] select-text">
              {file.path}
            </p>
          </section>

          {/* Associations */}
          <section className="p-4 space-y-3">
            <SectionHeader title="Associations" />
            <div className="space-y-2.5 text-[12px]">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">Collections</span>
                  <select
                    aria-label="Add file to collection"
                    value=""
                    disabled={collections.length === 0}
                    onChange={(event) => {
                      const collectionId = event.target.value;
                      if (collectionId) {
                        void attachFilesToCollection(collectionId, [file.id]);
                      }
                    }}
                    className="h-6 max-w-[132px] rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
                  >
                    <option value="" disabled>
                      + Add…
                    </option>
                    {collections
                      .filter((c) => !selectedFileDetail.collections.some((linked) => linked.id === c.id))
                      .map((collection) => (
                        <option key={collection.id} value={collection.id}>
                          {collection.name}
                        </option>
                      ))}
                  </select>
                </div>
                {selectedFileDetail.collections.length === 0 ? (
                  <div className="text-[var(--text-secondary)]">None</div>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {selectedFileDetail.collections.map((c) => (
                      <Badge key={c.id} tone="neutral" className="inline-flex items-center gap-1 pr-1">
                        <button
                          type="button"
                          onClick={() => selectCollection(c.id)}
                          className="hover:text-[var(--text-primary)] hover:underline"
                          title={`Open ${c.name} collection`}
                        >
                          {c.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove from ${c.name}`}
                          onClick={() => void removeCollectionMembership(c.id, file.id)}
                          className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">Workspaces</span>
                  <select
                    aria-label="Add file to workspace"
                    value=""
                    disabled={workspaces.length === 0}
                    onChange={(event) => {
                      const workspaceId = event.target.value;
                      if (workspaceId) {
                        void attachFilesToWorkspace(workspaceId, [file.id]);
                      }
                    }}
                    className="h-6 max-w-[132px] rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
                  >
                    <option value="" disabled>
                      + Add…
                    </option>
                    {workspaces
                      .filter((w) => !selectedFileDetail.workspaces.some((linked) => linked.id === w.id))
                      .map((workspace) => (
                        <option key={workspace.id} value={workspace.id}>
                          {workspace.name}
                        </option>
                      ))}
                  </select>
                </div>
                {selectedFileDetail.workspaces.length === 0 ? (
                  <div className="text-[var(--text-secondary)]">None</div>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {selectedFileDetail.workspaces.map((w) => (
                      <Badge key={w.id} tone="neutral" className="inline-flex items-center gap-1 pr-1">
                        <button
                          type="button"
                          onClick={() => selectWorkspace(w.id)}
                          className="hover:text-[var(--text-primary)] hover:underline"
                          title={`Open ${w.name} workspace`}
                        >
                          {w.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove from ${w.name}`}
                          onClick={() => void removeWorkspaceMembership(w.id, file.id)}
                          className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Linked notes ({Math.max(selectedFileDetail.noteCount, linkedNotes.length)})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      openFileTab(file);
                      setViewerNotesOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                  >
                    <NotebookPen className="h-3 w-3" />
                    <span>+ Add Note</span>
                  </button>
                </div>
                {linkedNotes.length === 0 ? (
                  selectedFileDetail.noteCount === 0 ? (
                    <div className="text-[var(--text-secondary)]">None</div>
                  ) : null
                ) : (
                  <div className="space-y-1">
                    {linkedNotes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => openNoteInLibrary(n.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-left text-[11px] text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        <span className="truncate">{n.title}</span>
                        {n.linkedFiles[0]?.pdfPage ? (
                          <span className="shrink-0 text-[10px] text-[var(--accent)] tabular-nums">
                            p.{n.linkedFiles[0].pdfPage}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Actions */}
          <section className="p-4 space-y-2">
            <SectionHeader title="Actions" />
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                variant="primary"
                size="sm"
                className="col-span-2"
                onClick={() => openFileTab(file)}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Open in Viewer</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void openFileDefault(file.id)}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Externally</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void revealFileInFolder(file.id)}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Reveal</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openFileActionModal('rename', file)}
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Rename</span>
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => openFileActionModal('delete', file)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          <section className="p-4 space-y-1.5">
            <SectionHeader title="Current View" />
            <p className="text-[13px] font-medium text-[var(--text-primary)]">{section.label}</p>
            <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
              {section.description}
            </p>
          </section>

          <section className="p-4 space-y-3">
            <SectionHeader title="Selection Details" />
            <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <FileSearch
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]"
                strokeWidth={1.6}
              />
              <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                Select a file to inspect its path, size, timestamps, collections, workspaces, and
                associated notes.
              </p>
            </div>
            <div className="space-y-0.5">
              {INSPECTOR_PLACEHOLDER_FIELDS.map((field) => (
                <KeyValueRow key={field.label} label={field.label} value={field.value} />
              ))}
            </div>
          </section>

          <section className="p-4 space-y-2.5">
            <SectionHeader title="Associations" />
            <KeyValueRow label="Collections" value="None" />
            <KeyValueRow label="Workspaces" value="None" />
            <KeyValueRow label="Linked notes" value="0" />
          </section>

          <section className="p-4 space-y-2.5">
            <SectionHeader title="Keyboard Shortcuts" />
            <div className="space-y-1.5">
              {SHORTCUTS.map((shortcut) => (
                <div
                  key={shortcut.label}
                  className="flex items-center justify-between gap-2 text-[12px]"
                >
                  <span className="text-[var(--text-secondary)]">{shortcut.label}</span>
                  <Kbd>{shortcut.keys}</Kbd>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </aside>
  );
}
