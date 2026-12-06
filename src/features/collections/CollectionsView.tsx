import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Folder,
  FolderPlus,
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
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { formatBytes } from '@/lib/format';
import {
  addFilesToCollection,
  createCollection,
  deleteCollection,
  extractErrorMessage,
  getCollectionDetail,
  listFiles,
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
    selectFile,
    openFileTab,
    setActiveSection,
    libraryRefreshTick,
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
      await addFilesToCollection(detail.collection.id, [fileId]);
      await refreshOrganization();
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

  return (
    <div className="mx-auto max-w-[960px] space-y-5 px-7 py-6">
      {activeCollectionId && detail ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4">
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
                <Badge tone="neutral" className="tabular-nums">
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
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Collections
              </h2>
              <Badge tone="neutral" className="tabular-nums">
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

      {/* Quick file picker drawer when adding files */}
      {pickerOpen && detail ? (
        <div className="space-y-2.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-primary)]">
              Add indexed files to {detail.collection.name}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setPickerOpen(false)}>
              Done
            </Button>
          </div>
          {availableFiles.length === 0 ? (
            <p className="text-[12px] text-[var(--text-muted)]">
              No indexed files available yet. Index a folder in Settings or drag files onto the
              sidebar collection.
            </p>
          ) : (
            <div className="max-h-[200px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {availableFiles.map((file) => {
                const alreadyIn = detail.files.some((f) => f.id === file.id);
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
                      {alreadyIn ? 'Added' : 'Add'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Main body */}
      {activeCollectionId && detail ? (
        <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {loadingDetail ? (
            <div className="p-4">
              <ListSkeleton rows={4} />
            </div>
          ) : detail.files.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Folder}
                title="This collection has no files yet"
                description="Drag files from the Library onto this collection in the sidebar or click Add Files above."
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {detail.files.map((file, idx) => (
                <div
                  key={file.id}
                  onClick={() => selectFile(file.id, [file.id])}
                  onDoubleClick={() => openFileTab(file)}
                  className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--bg-hover)] transition-colors"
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
                    <span className="mr-2 text-[11px] text-[var(--text-secondary)] tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Move ${file.name} up`}
                      disabled={idx === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleMoveOrder(idx, -1);
                      }}
                      className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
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
                      className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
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
                      className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--status-err)]"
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
              description="Collections let one file belong to University, AI Research, or Personal Projects at the same time while staying in its original folder."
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
                  className="flex flex-col justify-between gap-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-left hover:border-[var(--border-default)] transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {col.name}
                      </span>
                      <Badge tone="neutral" className="tabular-nums">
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
}
