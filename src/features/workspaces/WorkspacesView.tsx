import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  FolderKanban,
  FolderPlus,
  Link2,
  NotebookPen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useApp } from '@/context/appContextStore';
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { cn } from '@/lib/cn';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import {
  addFilesToWorkspace,
  createNote,
  createWorkspace,
  deleteWorkspace,
  extractErrorMessage,
  getWorkspaceDetail,
  linkCollectionToWorkspace,
  listFiles,
  listNotes,
  removeFileFromWorkspace,
  toggleWorkspaceFilePin,
  unlinkCollectionFromWorkspace,
  updateWorkspace,
} from '@/lib/tauri';
import type { FileRecord } from '@/types/file';
import type { NoteSummary } from '@/types/note';
import type { WorkspaceDetail } from '@/types/organization';

export function WorkspacesView() {
  const {
    isHydrating,
    workspaces,
    collections,
    activeWorkspaceId,
    selectWorkspace,
    selectCollection,
    refreshOrganization,
    selectFile,
    openFileTab,
    setActiveSection,
    libraryRefreshTick,
    notesRefreshTick,
    bumpNotesRefresh,
    openNoteInLibrary,
  } = useApp();

  const [detail, setDetail] = useState<WorkspaceDetail | null>(null);
  const [workspaceNotes, setWorkspaceNotes] = useState<NoteSummary[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [availableFiles, setAvailableFiles] = useState<FileRecord[]>([]);

  useEffect(() => {
    let active = true;
    const targetId = activeWorkspaceId;

    async function load() {
      if (!targetId) {
        if (active) {
          setDetail(null);
          setWorkspaceNotes([]);
        }
        return;
      }
      setLoadingDetail(true);
      try {
        const [res, notesRes] = await Promise.all([
          getWorkspaceDetail(targetId),
          listNotes({ workspaceId: targetId, limit: 50 }).catch(() => []),
        ]);
        if (active) {
          setDetail(res);
          setWorkspaceNotes(notesRes);
          setConfirmDelete(false);
        }
      } catch (err) {
        if (active) setErrorMsg(extractErrorMessage(err));
      } finally {
        if (active) setLoadingDetail(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [activeWorkspaceId, libraryRefreshTick, notesRefreshTick]);

  const openCreateForm = () => {
    setEditingId(null);
    setNameInput('');
    setDescInput('');
    setErrorMsg(null);
    setFormOpen(true);
  };

  const openEditForm = () => {
    if (!detail) return;
    setEditingId(detail.workspace.id);
    setNameInput(detail.workspace.name);
    setDescInput(detail.workspace.description);
    setErrorMsg(null);
    setFormOpen(true);
  };

  const handleSaveForm = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    try {
      if (editingId) {
        await updateWorkspace({
          id: editingId,
          name: nameInput,
          description: descInput,
          icon: 'briefcase',
        });
        await refreshOrganization();
        setDetail(await getWorkspaceDetail(editingId));
      } else {
        const created = await createWorkspace({
          name: nameInput,
          description: descInput,
          icon: 'briefcase',
        });
        await refreshOrganization();
        selectWorkspace(created.id);
      }
      setFormOpen(false);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleDelete = async () => {
    if (!detail) return;
    try {
      await deleteWorkspace(detail.workspace.id);
      await refreshOrganization();
      selectWorkspace(null);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleOpenPicker = async () => {
    setPickerOpen(true);
    try {
      const res = await listFiles({ limit: 100, sortBy: 'modified', sortDir: 'desc' });
      setAvailableFiles(res.items);
    } catch {
      setAvailableFiles([]);
    }
  };

  const handleAttachFile = async (fileId: string) => {
    if (!detail) return;
    try {
      await addFilesToWorkspace(detail.workspace.id, [fileId]);
      await refreshOrganization();
      setDetail(await getWorkspaceDetail(detail.workspace.id));
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleRemoveFile = async (fileId: string) => {
    if (!detail) return;
    try {
      await removeFileFromWorkspace(detail.workspace.id, fileId);
      await refreshOrganization();
      setDetail(await getWorkspaceDetail(detail.workspace.id));
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleTogglePin = async (fileId: string, pinned: boolean) => {
    if (!detail) return;
    try {
      await toggleWorkspaceFilePin(detail.workspace.id, fileId, pinned);
      await refreshOrganization();
      setDetail(await getWorkspaceDetail(detail.workspace.id));
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleLinkCollection = async (collectionId: string) => {
    if (!detail || !collectionId) return;
    try {
      await linkCollectionToWorkspace(detail.workspace.id, collectionId);
      setDetail(await getWorkspaceDetail(detail.workspace.id));
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleUnlinkCollection = async (collectionId: string) => {
    if (!detail) return;
    try {
      await unlinkCollectionFromWorkspace(detail.workspace.id, collectionId);
      setDetail(await getWorkspaceDetail(detail.workspace.id));
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const pinnedFiles = detail?.files.filter((item) => item.isPinned) ?? [];

  return (
    <div className="mx-auto max-w-[960px] space-y-5 px-7 py-6">
      {activeWorkspaceId && detail ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => selectWorkspace(null)}
                className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>All Workspaces</span>
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {detail.workspace.name}
                </h2>
                <Badge tone="neutral" className="tabular-nums">
                  {detail.files.length} files
                </Badge>
                <Badge tone="neutral" className="tabular-nums">
                  {detail.workspace.noteCount} notes
                </Badge>
              </div>
              {detail.workspace.description ? (
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {detail.workspace.description}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => void handleOpenPicker()}>
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Add Files</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={openEditForm}>
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </Button>
              <Button variant="danger" size="sm" onClick={() => setConfirmDelete((v) => !v)}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </Button>
            </div>
          </div>

          {confirmDelete ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--status-err)]/40 bg-[var(--bg-surface)] px-4 py-3 text-[12px]">
              <span className="text-[var(--text-secondary)]">
                Delete workspace &ldquo;{detail.workspace.name}&rdquo;? Original files on disk are
                untouched.
              </span>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
                <Button variant="danger" size="sm" onClick={() => void handleDelete()}>
                  Confirm Delete
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Workspaces
              </h2>
              <Badge tone="neutral" className="tabular-nums">
                {workspaces.length} {workspaces.length === 1 ? 'workspace' : 'workspaces'}
              </Badge>
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Focused project environments combining pinned files, collections, and project notes.
            </p>
          </div>

          <Button variant="primary" size="sm" onClick={openCreateForm}>
            <Plus className="h-3.5 w-3.5" />
            <span>New Workspace</span>
          </Button>
        </div>
      )}

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--status-err)]/40 bg-[var(--bg-surface)] px-3 py-2 text-[12px] text-[var(--status-err)]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </span>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {formOpen ? (
        <form
          onSubmit={(e) => void handleSaveForm(e)}
          className="space-y-3 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
        >
          <div className="text-[13px] font-medium text-[var(--text-primary)]">
            {editingId ? 'Edit Workspace' : 'Create Project Workspace'}
          </div>
          <label className="block space-y-1">
            <span className="text-[12px] text-[var(--text-secondary)]">Workspace Name</span>
            <input
              type="text"
              autoFocus
              required
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Brain Tumor Detection"
              className="h-8 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] text-[var(--text-secondary)]">Description</span>
            <input
              type="text"
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              placeholder="Project summary, model architecture notes, dataset goals…"
              className="h-8 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {editingId ? 'Save Changes' : 'Create Workspace'}
            </Button>
          </div>
        </form>
      ) : null}

      {pickerOpen && detail ? (
        <div className="space-y-2.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-primary)]">
              Associate files with {detail.workspace.name}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setPickerOpen(false)}>
              Done
            </Button>
          </div>
          {availableFiles.length === 0 ? (
            <p className="text-[12px] text-[var(--text-muted)]">
              No indexed files available yet. Index a folder in Settings first.
            </p>
          ) : (
            <div className="max-h-[200px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {availableFiles.map((file) => {
                const alreadyIn = detail.files.some((item) => item.file.id === file.id);
                return (
                  <div
                    key={file.id}
                    className="flex items-center justify-between gap-2 py-1.5 text-[12px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileTypeIcon category={file.category} extension={file.extension} />
                      <span className="truncate text-[var(--text-primary)]">{file.name}</span>
                      <span className="truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                        {file.parentDir}
                      </span>
                    </div>
                    <Button
                      variant={alreadyIn ? 'ghost' : 'secondary'}
                      size="sm"
                      disabled={alreadyIn}
                      onClick={() => void handleAttachFile(file.id)}
                    >
                      {alreadyIn ? 'Linked' : 'Add'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {activeWorkspaceId && detail ? (
        loadingDetail ? (
          <ListSkeleton rows={5} />
        ) : (
          <div className="space-y-5">
            {/* Pinned Files */}
            {pinnedFiles.length > 0 ? (
              <section className="space-y-2.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <SectionHeader title="Pinned Files" count={pinnedFiles.length} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {pinnedFiles.map((item) => (
                    <div
                      key={item.file.id}
                      onClick={() => selectFile(item.file.id, [item.file.id])}
                      onDoubleClick={() => openFileTab(item.file)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 hover:border-[var(--border-default)]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileTypeIcon
                          category={item.file.category}
                          extension={item.file.extension}
                        />
                        <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                          {item.file.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Unpin ${item.file.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleTogglePin(item.file.id, false);
                        }}
                        className="rounded-[4px] p-1 text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                      >
                        <PinOff className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Workspace Files */}
            <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="border-b border-[var(--border-subtle)] px-4 py-3">
                <SectionHeader title="Project Files" count={detail.files.length} />
              </div>
              {detail.files.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    compact
                    icon={FolderKanban}
                    title="No files linked to this workspace yet"
                    description="Drag files from the Library onto this workspace in the sidebar or click Add Files above."
                  />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {detail.files.map((item) => (
                    <div
                      key={item.file.id}
                      onClick={() => selectFile(item.file.id, [item.file.id])}
                      onDoubleClick={() => openFileTab(item.file)}
                      className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileTypeIcon
                          category={item.file.category}
                          extension={item.file.extension}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                              {item.file.name}
                            </span>
                            {item.isPinned ? <Badge tone="accent">Pinned</Badge> : null}
                          </div>
                          <div className="truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                            {item.file.path}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="mr-2 text-[11px] text-[var(--text-secondary)] tabular-nums">
                          {formatBytes(item.file.sizeBytes)}
                        </span>
                        <button
                          type="button"
                          aria-label={
                            item.isPinned ? `Unpin ${item.file.name}` : `Pin ${item.file.name}`
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleTogglePin(item.file.id, !item.isPinned);
                          }}
                          className={cn(
                            'rounded-[4px] p-1 hover:bg-[var(--bg-hover)]',
                            item.isPinned
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${item.file.name} from workspace`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleRemoveFile(item.file.id);
                          }}
                          className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--status-err)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Linked Collections & Activity */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <SectionHeader
                  title="Linked Collections"
                  count={detail.collections.length}
                  action={
                    collections.length > 0 ? (
                      <select
                        aria-label="Link collection to workspace"
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) {
                            void handleLinkCollection(e.target.value);
                            e.target.value = '';
                          }
                        }}
                        className="h-6 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 text-[11px] text-[var(--text-primary)]"
                      >
                        <option value="">+ Link collection…</option>
                        {collections
                          .filter((c) => !detail.collections.some((lc) => lc.id === c.id))
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    ) : null
                  }
                />
                {detail.collections.length === 0 ? (
                  <p className="text-[12px] text-[var(--text-muted)]">
                    No collections linked yet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.collections.map((col) => (
                      <div
                        key={col.id}
                        className="flex items-center justify-between gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px]"
                      >
                        <button
                          type="button"
                          onClick={() => selectCollection(col.id)}
                          className="flex items-center gap-2 min-w-0 text-left hover:text-[var(--accent)]"
                        >
                          <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          <span className="truncate font-medium">{col.name}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Unlink ${col.name}`}
                          onClick={() => void handleUnlinkCollection(col.id)}
                          className="text-[var(--text-muted)] hover:text-[var(--status-err)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <SectionHeader title="Recent Activity" count={detail.recentActivity.length} />
                {detail.recentActivity.length === 0 ? (
                  <p className="text-[12px] text-[var(--text-muted)]">No workspace activity yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.recentActivity.slice(0, 6).map((act) => (
                      <div
                        key={act.id}
                        className="flex items-center justify-between gap-2 text-[12px]"
                      >
                        <span className="truncate text-[var(--text-secondary)]">
                          <span className="font-medium text-[var(--text-primary)]">
                            {act.entityName ?? act.entityType}
                          </span>{' '}
                          {act.action}
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">
                          {formatRelativeTime(act.occurredAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <section className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between gap-2">
                <SectionHeader title="Project Notes" count={workspaceNotes.length} />
                <button
                  type="button"
                  onClick={() => {
                    void (async () => {
                      try {
                        const created = await createNote({
                          workspaceId: detail.workspace.id,
                          title: `${detail.workspace.name} Notes`,
                        });
                        bumpNotesRefresh();
                        openNoteInLibrary(created.id);
                      } catch (err) {
                        setErrorMsg(extractErrorMessage(err));
                      }
                    })();
                  }}
                  className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  <NotebookPen className="h-3 w-3 text-[var(--accent)]" />
                  New Note
                </button>
              </div>
              {workspaceNotes.length === 0 ? (
                <p className="text-[12px] text-[var(--text-muted)]">
                  No notes associated with this workspace yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {workspaceNotes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => openNoteInLibrary(note.id)}
                      className="flex flex-col items-start rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-left transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                          {note.title}
                        </span>
                        <span className="shrink-0 text-[10px] text-[var(--text-muted)] tabular-nums">
                          {formatRelativeTime(note.updatedAt)}
                        </span>
                      </div>
                      {note.excerpt ? (
                        <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                          {note.excerpt}
                        </p>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )
      ) : (
        <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          {isHydrating ? (
            <ListSkeleton rows={4} />
          ) : workspaces.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title="No project workspaces yet"
              description="Create dedicated workspaces for research papers, codebases, or coursework to link scattered files and notes into one unified context."
              actions={
                <>
                  <Button variant="primary" size="sm" onClick={openCreateForm}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Workspace</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setActiveSection('overview')}>
                    Return to Overview
                  </Button>
                </>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => selectWorkspace(ws.id)}
                  className="flex flex-col justify-between gap-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-left hover:border-[var(--border-default)] transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {ws.name}
                      </span>
                      <Badge tone="neutral" className="tabular-nums">
                        {ws.fileCount} files
                      </Badge>
                    </div>
                    <p className="line-clamp-2 text-[12px] text-[var(--text-secondary)]">
                      {ws.description || 'Project workspace'}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>{ws.pinnedCount} pinned</span>
                    <span>{ws.noteCount} notes</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
