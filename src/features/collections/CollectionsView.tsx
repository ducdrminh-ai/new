import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  FilePlus2,
  Folder,
  FolderPlus,
  HardDriveUpload,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useApp } from '@/context/appContextStore';
import { FileRowQuickActions } from '@/features/library/FileRowQuickActions';
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';
import {
  createCollection,
  deleteCollection,
  extractErrorMessage,
  getCollectionDetail,
  isTauriRuntime,
  listFiles,
  pickFilesDialog,
  removeFileFromCollection,
  reorderCollectionFiles,
  updateCollection,
} from '@/lib/tauri';
import type { FileRecord } from '@/types/file';
import type { CollectionDetail } from '@/types/organization';

export function CollectionsView() {
  const {
    isHydrating,
    collections,
    activeCollectionId,
    selectCollection,
    refreshOrganization,
    attachFilesToCollection,
    attachExternalFilesToCollection,
    selectFile,
    openFileTab,
    setActiveSection,
    libraryRefreshTick,
    osDragState,
    pushToast,
  } = useApp();

  const [detail, setDetail] = useState<CollectionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [availableFiles, setAvailableFiles] = useState<FileRecord[]>([]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [internalDragOver, setInternalDragOver] = useState(false);

  const addMenuRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    let active = true;
    const targetId = activeCollectionId;

    async function load() {
      if (!targetId) {
        if (active) setDetail(null);
        return;
      }
      setLoadingDetail(true);
      try {
        const res = await getCollectionDetail(targetId);
        if (active) {
          setDetail(res);
          setConfirmDelete(false);
          setAddMenuOpen(false);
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
  }, [activeCollectionId, libraryRefreshTick]);

  useEffect(() => {
    if (!addMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        addMenuRef.current &&
        event.target instanceof Node &&
        !addMenuRef.current.contains(event.target)
      ) {
        setAddMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAddMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [addMenuOpen]);

  const openCreateForm = () => {
    setEditingId(null);
    setNameInput('');
    setDescInput('');
    setTagsInput('');
    setErrorMsg(null);
    setFormOpen(true);
  };

  const openEditForm = () => {
    if (!detail) return;
    setEditingId(detail.collection.id);
    setNameInput(detail.collection.name);
    setDescInput(detail.collection.description);
    setTagsInput(detail.collection.tags.join(', '));
    setErrorMsg(null);
    setFormOpen(true);
  };

  const handleSaveForm = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    const parsedTags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      if (editingId) {
        await updateCollection({
          id: editingId,
          name: nameInput,
          description: descInput,
          icon: 'folder',
          tags: parsedTags,
        });
        await refreshOrganization();
        const refreshed = await getCollectionDetail(editingId);
        setDetail(refreshed);
      } else {
        const created = await createCollection({
          name: nameInput,
          description: descInput,
          icon: 'folder',
          tags: parsedTags,
        });
        await refreshOrganization();
        selectCollection(created.id);
      }
      setFormOpen(false);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleDelete = async () => {
    if (!detail) return;
    try {
      await deleteCollection(detail.collection.id);
      await refreshOrganization();
      selectCollection(null);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleOpenPicker = async () => {
    setAddMenuOpen(false);
    setPickerOpen(true);
    try {
      const res = await listFiles({ limit: 100, sortBy: 'modified', sortDir: 'desc' });
      setAvailableFiles(res.items);
    } catch {
      setAvailableFiles([]);
    }
  };

  const handlePickExternalFiles = async () => {
    setAddMenuOpen(false);
    if (!detail) return;
    setErrorMsg(null);
    try {
      const paths = await pickFilesDialog();
      if (paths.length === 0) return;
      await attachExternalFilesToCollection(detail.collection.id, paths);
      const refreshed = await getCollectionDetail(detail.collection.id);
      setDetail(refreshed);
    } catch (err) {
      const msg = extractErrorMessage(err);
      if (!isTauriRuntime()) {
        pushToast(msg, 'info');
      } else {
        setErrorMsg(msg);
      }
    }
  };

  const handleAttachFile = async (fileId: string) => {
    if (!detail) return;
    try {
      await attachFilesToCollection(detail.collection.id, [fileId]);
      const refreshed = await getCollectionDetail(detail.collection.id);
      setDetail(refreshed);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleRemoveMember = async (fileId: string) => {
    if (!detail) return;
    try {
      await removeFileFromCollection(detail.collection.id, fileId);
      await refreshOrganization();
      const refreshed = await getCollectionDetail(detail.collection.id);
      setDetail(refreshed);
      pushToast(`Removed file from ${detail.collection.name}`, 'info');
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleMoveOrder = async (index: number, delta: -1 | 1) => {
    if (!detail) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= detail.files.length) return;
    const reordered = [...detail.files];
    const [item] = reordered.splice(index, 1);
    reordered.splice(nextIdx, 0, item);
    setDetail({ ...detail, files: reordered });
    try {
      await reorderCollectionFiles(
        detail.collection.id,
        reordered.map((f) => f.id),
      );
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const isOsDropActive = Boolean(
    detail &&
      osDragState.active &&
      osDragState.targetCollectionId === detail.collection.id &&
      osDragState.targetZone === 'view',
  );
  const isDropActive = Boolean(detail && (internalDragOver || isOsDropActive));

  return (
    <div className="mx-auto max-w-[1000px] space-y-5 px-7 py-6">
      {activeCollectionId && detail ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => selectCollection(null)}
                className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>All Collections</span>
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {detail.collection.name}
                </h2>
                <Badge tone="neutral" className="font-mono-code tabular-nums">
                  {detail.files.length} {detail.files.length === 1 ? 'file' : 'files'}
                </Badge>
                {detail.collection.tags.map((tag) => (
                  <Badge key={tag} tone="accent">
                    #{tag}
                  </Badge>
                ))}
              </div>
              {detail.collection.description ? (
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {detail.collection.description}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div ref={addMenuRef} className="relative">
                <Button
                  variant="primary"
                  size="sm"
                  aria-haspopup="menu"
                  aria-expanded={addMenuOpen}
                  onClick={() => setAddMenuOpen((open) => !open)}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>Add Files</span>
                  <ChevronDown className="h-3 w-3 opacity-80" />
                </Button>

                {addMenuOpen ? (
                  <div
                    role="menu"
                    aria-label="Add files options"
                    className="absolute right-0 top-full z-30 mt-1.5 w-[224px] rounded-[7px] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-overlay)]"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handlePickExternalFiles()}
                      className="flex w-full items-center gap-2.5 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-active)] transition-colors"
                    >
                      <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-[var(--btn-primary-text)]" />
                      <div className="min-w-0">
                        <div className="font-medium">Add from Computer…</div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          Link files directly from disk
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleOpenPicker()}
                      className="flex w-full items-center gap-2.5 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-active)] transition-colors"
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                      <div className="min-w-0">
                        <div className="font-medium">Link Indexed Files…</div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          Pick from your existing library
                        </div>
                      </div>
                    </button>
                  </div>
                ) : null}
              </div>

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
                Delete collection &ldquo;{detail.collection.name}&rdquo;? Original files on disk are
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
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Collections
              </h2>
              <Badge tone="neutral" className="font-mono-code tabular-nums">
                {collections.length} {collections.length === 1 ? 'collection' : 'collections'}
              </Badge>
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Virtual cross-folder groups referencing original files without copying or moving them.
            </p>
          </div>

          <Button variant="primary" size="sm" onClick={openCreateForm}>
            <Plus className="h-3.5 w-3.5" />
            <span>New Collection</span>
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

      {/* Create / Edit collection form */}
      {formOpen ? (
        <form
          onSubmit={(e) => void handleSaveForm(e)}
          className="space-y-3 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
        >
          <div className="text-[13px] font-medium text-[var(--text-primary)]">
            {editingId ? 'Edit Collection' : 'Create Collection'}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--text-secondary)]">Name</span>
              <input
                type="text"
                autoFocus
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. AI Research"
                className="h-8 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--text-secondary)]">
                Tags (comma-separated)
              </span>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="vision, papers, coursework"
                className="h-8 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[12px] text-[var(--text-secondary)]">Description</span>
            <input
              type="text"
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              placeholder="Optional description…"
              className="h-8 w-full rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {editingId ? 'Save Changes' : 'Create Collection'}
            </Button>
          </div>
        </form>
      ) : null}

      {/* Quick file picker drawer when linking indexed library files */}
      {pickerOpen && detail ? (
        <div className="space-y-2.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-primary)]">
              Link indexed files to {detail.collection.name}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setPickerOpen(false)}>
              Done
            </Button>
          </div>
          {availableFiles.length === 0 ? (
            <p className="text-[12px] text-[var(--text-muted)]">
              No indexed files available yet. Drop files directly from your computer or index a
              folder in Settings.
            </p>
          ) : (
            <div className="max-h-[220px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {availableFiles.map((file) => {
                const alreadyIn = detail.files.some((f) => f.id === file.id);
                return (
                  <div
                    key={file.id}
                    className="flex items-center justify-between gap-2 px-1 py-2 text-[12px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileTypeIcon category={file.category} extension={file.extension} />
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {file.name}
                      </span>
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
                      {alreadyIn ? 'Added' : 'Add'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Main body + Dropzone */}
      {activeCollectionId && detail ? (
        <div
          data-collection-dropzone={detail.collection.id}
          onDragEnter={(e) => {
            if (e.dataTransfer.types.includes('application/x-filepilot-file-ids')) {
              e.preventDefault();
              dragDepthRef.current += 1;
              setInternalDragOver(true);
            }
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/x-filepilot-file-ids')) {
              e.preventDefault();
              if (!internalDragOver) setInternalDragOver(true);
            }
          }}
          onDragLeave={() => {
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) {
              setInternalDragOver(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            dragDepthRef.current = 0;
            setInternalDragOver(false);
            const raw = e.dataTransfer.getData('application/x-filepilot-file-ids');
            if (!raw) return;
            try {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                const ids = parsed.filter((id): id is string => typeof id === 'string');
                if (ids.length > 0) {
                  void handleAttachFileList(ids);
                }
              }
            } catch {
              // Ignore malformed drop payload
            }
          }}
          className={cn(
            'relative rounded-[6px] border transition-colors',
            isDropActive
              ? 'border-dashed border-blue-500/50 bg-blue-500/5'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]',
          )}
        >
          {isDropActive ? (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-[6px] bg-blue-500/5 backdrop-blur-[1px]">
              <div className="inline-flex items-center gap-2 rounded-[7px] border border-blue-500/40 bg-[var(--bg-elevated)] px-3.5 py-2 text-[12px] font-medium text-[var(--btn-primary-text)] shadow-[var(--shadow-overlay)]">
                <HardDriveUpload className="h-4 w-4" />
                <span>Drop files to link to {detail.collection.name}</span>
              </div>
            </div>
          ) : null}

          {loadingDetail ? (
            <div className="p-4">
              <ListSkeleton rows={4} />
            </div>
          ) : detail.files.length === 0 ? (
            <div className="p-4">
              <div
                role="button"
                tabIndex={0}
                onClick={() => void handlePickExternalFiles()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handlePickExternalFiles();
                  }
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[7px] border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-6 py-10 text-center transition-colors hover:border-blue-500/50 hover:bg-blue-500/5"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--btn-primary-text)]">
                  <HardDriveUpload className="h-5 w-5" strokeWidth={1.6} />
                </div>
                <div className="space-y-1 max-w-[440px]">
                  <div className="text-[13px] font-medium text-[var(--text-primary)]">
                    Drag &amp; drop files from your computer here, or click to browse
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Files remain in their original disk locations — only paths and metadata are
                    linked to {detail.collection.name}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleOpenPicker();
                  }}
                  className="text-[11px] font-medium text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
                >
                  or link from indexed library
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {detail.files.map((file, idx) => (
                <div
                  key={file.id}
                  onClick={() => selectFile(file.id, [file.id])}
                  onDoubleClick={() => openFileTab(file)}
                  className="group flex cursor-pointer items-center justify-between gap-3 px-3 py-2 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileTypeIcon category={file.category} extension={file.extension} />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {file.name}
                      </div>
                      <div className="truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                        {file.path}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="mr-1.5 font-mono-code text-[11px] text-[var(--text-secondary)] tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </span>
                    <FileRowQuickActions file={file} />
                    <button
                      type="button"
                      aria-label={`Move ${file.name} up`}
                      disabled={idx === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleMoveOrder(idx, -1);
                      }}
                      className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-active)] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${file.name} down`}
                      disabled={idx === detail.files.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleMoveOrder(idx, 1);
                      }}
                      className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-active)] disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name} from collection`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRemoveMember(file.id);
                      }}
                      className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--status-err)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          {isHydrating ? (
            <ListSkeleton rows={4} />
          ) : collections.length === 0 ? (
            <EmptyState
              icon={Folder}
              title="No collections created yet"
              description="Collections let one file belong to Physics 2, DSA, or Personal Projects at the same time while staying in its original folder."
              actions={
                <>
                  <Button variant="primary" size="sm" onClick={openCreateForm}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Collection</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setActiveSection('all-files')}>
                    Inspect File Library
                  </Button>
                </>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {collections.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => selectCollection(col.id)}
                  className="flex flex-col justify-between gap-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-left hover:border-[var(--border-default)] hover:bg-[var(--bg-active)] transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {col.name}
                      </span>
                      <Badge tone="neutral" className="font-mono-code tabular-nums">
                        {col.fileCount}
                      </Badge>
                    </div>
                    <p className="line-clamp-2 text-[12px] text-[var(--text-secondary)]">
                      {col.description || 'Virtual file collection'}
                    </p>
                  </div>
                  {col.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {col.tags.map((tag) => (
                        <Badge key={tag} tone="accent">
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  async function handleAttachFileList(fileIds: string[]) {
    if (!detail) return;
    try {
      await attachFilesToCollection(detail.collection.id, fileIds);
      const refreshed = await getCollectionDetail(detail.collection.id);
      setDetail(refreshed);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  }
}
