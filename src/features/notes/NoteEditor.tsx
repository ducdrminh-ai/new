import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap } from '@codemirror/view';
import DOMPurify from 'dompurify';
import {
  Check,
  Columns2,
  Eye,
  FileText,
  FolderKanban,
  Link2,
  Maximize2,
  Pencil,
  Pin,
  Plus,
  Save,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { marked } from 'marked';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { useApp } from '@/context/appContextStore';
import { filePilotEditorTheme } from '@/features/viewer/codeMirrorTheme';
import { cn } from '@/lib/cn';
import { formatRelativeTime } from '@/lib/format';
import {
  deleteNote,
  extractErrorMessage,
  getFileDetail,
  getNote,
  linkNoteToFile,
  listFiles,
  toggleNoteFavorite,
  unlinkNoteFromFile,
  updateNote,
} from '@/lib/tauri';
import type { FileRecord } from '@/types/file';
import type { NoteFileLink, NoteRecord } from '@/types/note';

type NoteEditorMode = 'edit' | 'split' | 'preview';

export interface NoteEditorProps {
  noteId: string;
  compact?: boolean;
  onDeleted?: (deletedId: string) => void;
  onOpenFullNote?: (noteId: string) => void;
}

export function NoteEditor({
  noteId,
  compact = false,
  onDeleted,
  onOpenFullNote,
}: NoteEditorProps) {
  const { workspaces, bumpNotesRefresh, openFileAtPdfPage } = useApp();

  const [note, setNote] = useState<NoteRecord | null>(null);
  const [title, setTitle] = useState<string>('');
  const [contentMd, setContentMd] = useState<string>('');
  const [mode, setMode] = useState<NoteEditorMode>(compact ? 'edit' : 'split');
  const [loading, setLoading] = useState<boolean>(true);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [tagDraft, setTagDraft] = useState<string>('');
  const [linkPickerOpen, setLinkPickerOpen] = useState<boolean>(false);
  const [availableFiles, setAvailableFiles] = useState<FileRecord[]>([]);
  const [linkPdfPage, setLinkPdfPage] = useState<string>('');

  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const titleRef = useRef<string>('');
  const contentRef = useRef<string>('');
  const savedSnapshotRef = useRef<{ title: string; contentMd: string }>({
    title: '',
    contentMd: '',
  });
  const savingRef = useRef<boolean>(false);

  useEffect(() => {
    let active = true;
    getNote(noteId)
      .then((loaded) => {
        if (!active) return;
        if (!loaded) {
          setErrorMsg('Note could not be loaded.');
          return;
        }
        setNote(loaded);
        setTitle(loaded.title);
        setContentMd(loaded.contentMd);
        titleRef.current = loaded.title;
        contentRef.current = loaded.contentMd;
        savedSnapshotRef.current = {
          title: loaded.title,
          contentMd: loaded.contentMd,
        };
        setErrorMsg(null);
      })
      .catch((err) => {
        if (active) setErrorMsg(extractErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [noteId]);

  const persistTextChanges = useCallback(async () => {
    if (savingRef.current) return;
    const nextTitle = titleRef.current.trim() || 'Untitled Note';
    const nextContent = contentRef.current;

    if (
      nextTitle === savedSnapshotRef.current.title &&
      nextContent === savedSnapshotRef.current.contentMd
    ) {
      return;
    }

    savingRef.current = true;
    setSaveStatus('saving');
    setErrorMsg(null);
    try {
      const updated = await updateNote({
        id: noteId,
        title: nextTitle,
        contentMd: nextContent,
      });
      savedSnapshotRef.current = {
        title: updated.title,
        contentMd: updated.contentMd,
      };
      setNote(updated);
      setSaveStatus('saved');
      bumpNotesRefresh();
    } catch (err) {
      setSaveStatus('error');
      setErrorMsg(extractErrorMessage(err));
    } finally {
      savingRef.current = false;
    }
  }, [bumpNotesRefresh, noteId]);

  const isDirty = note !== null && (title !== note.title || contentMd !== note.contentMd);

  // 750ms debounced autosave on title or Markdown body change
  useEffect(() => {
    if (loading || !note) return;
    if (title === note.title && contentMd === note.contentMd) return;

    const timer = window.setTimeout(() => {
      void persistTextChanges();
    }, 750);

    return () => window.clearTimeout(timer);
  }, [contentMd, loading, note, persistTextChanges, title]);

  const showEditor = mode === 'edit' || mode === 'split';
  const showPreview = mode === 'preview' || mode === 'split';
  const hasLoadedNote = note !== null;

  useEffect(() => {
    const host = hostRef.current;
    if (loading || !hasLoadedNote || !showEditor || !host) {
      return;
    }

    const view = new EditorView({
      state: EditorState.create({
        doc: contentRef.current,
        extensions: [
          highlightActiveLine(),
          history(),
          bracketMatching(),
          syntaxHighlighting(defaultHighlightStyle),
          markdown(),
          EditorView.lineWrapping,
          filePilotEditorTheme,
          keymap.of([
            {
              key: 'Mod-s',
              run: () => {
                void persistTextChanges();
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const next = update.state.doc.toString();
              contentRef.current = next;
              setContentMd(next);
              setSaveStatus('idle');
            }
          }),
        ],
      }),
      parent: host,
    });

    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [hasLoadedNote, loading, persistTextChanges, showEditor]);

  const sanitizedHtml = useMemo(() => {
    if (!showPreview) return '';
    const parsed = marked.parse(contentMd, { async: false });
    return DOMPurify.sanitize(typeof parsed === 'string' ? parsed : '');
  }, [contentMd, showPreview]);

  const handleTogglePin = async () => {
    if (!note) return;
    try {
      const updated = await updateNote({ id: note.id, isPinned: !note.isPinned });
      setNote(updated);
      bumpNotesRefresh();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleToggleFavorite = async () => {
    if (!note) return;
    try {
      const fav = await toggleNoteFavorite(note.id);
      setNote((prev) => (prev ? { ...prev, isFavorite: fav } : prev));
      bumpNotesRefresh();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleWorkspaceChange = async (nextWsId: string) => {
    if (!note) return;
    try {
      const updated = await updateNote({
        id: note.id,
        workspaceId: nextWsId || null,
        clearWorkspace: nextWsId === '',
      });
      setNote(updated);
      bumpNotesRefresh();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleAddTag = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!note) return;
    const parts = tagDraft
      .split(',')
      .map((t) => t.trim().replace(/^#+/, ''))
      .filter(Boolean);
    if (parts.length === 0) return;

    const merged = [...note.tags];
    for (const part of parts) {
      if (!merged.some((t) => t.toLowerCase() === part.toLowerCase())) {
        merged.push(part);
      }
    }
    try {
      const updated = await updateNote({ id: note.id, tags: merged });
      setNote(updated);
      setTagDraft('');
      bumpNotesRefresh();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    if (!note) return;
    const nextTags = note.tags.filter((t) => t !== tagToRemove);
    try {
      const updated = await updateNote({ id: note.id, tags: nextTags });
      setNote(updated);
      bumpNotesRefresh();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleOpenLinkPicker = async () => {
    const next = !linkPickerOpen;
    setLinkPickerOpen(next);
    if (next) {
      try {
        const res = await listFiles({ limit: 50, sortBy: 'modified', sortDir: 'desc' });
        setAvailableFiles(res.items);
      } catch {
        setAvailableFiles([]);
      }
    }
  };

  const handleAttachFile = async (fileId: string) => {
    if (!note) return;
    const parsedPage = linkPdfPage.trim() ? Number.parseInt(linkPdfPage.trim(), 10) : null;
    const pdfPage = parsedPage && Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : null;

    try {
      await linkNoteToFile(note.id, fileId, pdfPage);
      const refreshed = await getNote(note.id);
      if (refreshed) setNote(refreshed);
      setLinkPdfPage('');
      setLinkPickerOpen(false);
      bumpNotesRefresh();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleUnlinkFile = async (relationId: string) => {
    if (!note) return;
    try {
      await unlinkNoteFromFile(relationId);
      const refreshed = await getNote(note.id);
      if (refreshed) setNote(refreshed);
      bumpNotesRefresh();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleOpenLinkedFile = async (link: NoteFileLink) => {
    if (!link.fileId || link.fileStatus === 'missing') return;
    try {
      const detail = await getFileDetail(link.fileId);
      if (detail?.file) {
        openFileAtPdfPage(detail.file, link.pdfPage ?? undefined);
      }
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleDeleteNote = async () => {
    if (!note) return;
    try {
      await deleteNote(note.id);
      bumpNotesRefresh();
      onDeleted?.(note.id);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-[12px] text-[var(--text-muted)]">
        Loading note…
      </div>
    );
  }

  if (!note) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-[12px] text-[var(--status-err)]">
        {errorMsg ?? 'Note not found.'}
      </div>
    );
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void persistTextChanges();
        }
      }}
    >
      {/* Top title & action bar */}
      <div className="space-y-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            aria-label="Note title"
            value={title}
            onChange={(e) => {
              const next = e.target.value;
              titleRef.current = next;
              setTitle(next);
              setSaveStatus('idle');
            }}
            placeholder="Untitled Note"
            className="min-w-0 flex-1 bg-transparent text-[14px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          <div className="flex shrink-0 items-center gap-1">
            {saveStatus === 'saving' ? (
              <Badge tone="neutral">Saving…</Badge>
            ) : saveStatus === 'saved' && !isDirty ? (
              <Badge tone="ok" className="inline-flex items-center gap-1">
                <Check className="h-2.5 w-2.5" />
                <span>Saved</span>
              </Badge>
            ) : isDirty ? (
              <Badge tone="warn">Unsaved</Badge>
            ) : null}

            <IconButton
              label={note.isPinned ? 'Unpin note' : 'Pin note'}
              active={note.isPinned}
              onClick={() => void handleTogglePin()}
              size="sm"
            >
              <Pin className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              label={note.isFavorite ? 'Remove note from favorites' : 'Favorite note'}
              active={note.isFavorite}
              onClick={() => void handleToggleFavorite()}
              size="sm"
            >
              <Star
                className={note.isFavorite ? 'h-3.5 w-3.5 text-[var(--status-warn)]' : 'h-3.5 w-3.5'}
                fill={note.isFavorite ? 'currentColor' : 'none'}
              />
            </IconButton>

            {compact && onOpenFullNote ? (
              <IconButton
                label="Open in Notes workspace"
                onClick={() => onOpenFullNote(note.id)}
                size="sm"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </IconButton>
            ) : null}

            <IconButton
              label="Delete note"
              onClick={() => setConfirmDelete((v) => !v)}
              size="sm"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </div>

        {/* Mode bar + Workspace + Save */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div
            role="group"
            aria-label="Note display mode"
            className="flex items-center rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5"
          >
            <button
              type="button"
              onClick={() => setMode('edit')}
              aria-pressed={mode === 'edit'}
              className={cn(
                'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 transition-colors',
                mode === 'edit'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <Pencil className="h-3 w-3" />
              <span>Edit</span>
            </button>
            {!compact ? (
              <button
                type="button"
                onClick={() => setMode('split')}
                aria-pressed={mode === 'split'}
                className={cn(
                  'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 transition-colors',
                  mode === 'split'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                <Columns2 className="h-3 w-3" />
                <span>Split</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setMode('preview')}
              aria-pressed={mode === 'preview'}
              className={cn(
                'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 transition-colors',
                mode === 'preview'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <Eye className="h-3 w-3" />
              <span>Preview</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!compact ? (
              <div className="flex items-center gap-1">
                <FolderKanban className="h-3 w-3 text-[var(--text-muted)]" />
                <select
                  aria-label="Assign note to workspace"
                  value={note.workspaceId ?? ''}
                  onChange={(e) => void handleWorkspaceChange(e.target.value)}
                  className="h-6 max-w-[148px] rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 text-[11px] text-[var(--text-primary)]"
                >
                  <option value="">Personal (No Workspace)</option>
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <Button
              variant="secondary"
              size="sm"
              onClick={() => void persistTextChanges()}
              title="Save now (Ctrl+S)"
            >
              <Save className="h-3 w-3" />
              <span>Save</span>
            </Button>

            <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
              {formatRelativeTime(note.updatedAt)}
            </span>
          </div>
        </div>

        {/* Tags & File/PDF links */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
          {note.tags.map((tag) => (
            <Badge key={tag} tone="accent" className="inline-flex items-center gap-1 pr-1">
              <span>#{tag}</span>
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => void handleRemoveTag(tag)}
                className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </Badge>
          ))}

          <form onSubmit={(e) => void handleAddTag(e)} className="inline-flex items-center gap-1">
            <Tag className="h-3 w-3 text-[var(--text-muted)]" />
            <input
              type="text"
              aria-label="Add note tag"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              placeholder="+ tag"
              className="h-5 w-16 bg-transparent text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:w-24 focus:outline-none"
            />
          </form>

          <span className="text-[var(--border-strong)]">|</span>

          {note.linkedFiles.map((link) => {
            const isDetached = !link.fileId || link.fileStatus === 'missing';
            return (
              <Badge
                key={link.id}
                tone={isDetached ? 'warn' : 'neutral'}
                className="inline-flex items-center gap-1 pr-1"
              >
                <button
                  type="button"
                  disabled={isDetached}
                  onClick={() => void handleOpenLinkedFile(link)}
                  title={
                    isDetached
                      ? `Detached file snapshot: ${link.filePathSnapshot}`
                      : link.filePathSnapshot
                  }
                  className={cn(
                    'inline-flex items-center gap-1',
                    isDetached ? 'cursor-default' : 'hover:text-[var(--accent)] hover:underline',
                  )}
                >
                  <FileText className="h-2.5 w-2.5 shrink-0" />
                  <span className="max-w-[140px] truncate">{link.fileNameSnapshot}</span>
                  {link.pdfPage ? <span className="tabular-nums">· p. {link.pdfPage}</span> : null}
                  {isDetached ? <span>(detached)</span> : null}
                </button>
                <button
                  type="button"
                  aria-label={`Unlink ${link.fileNameSnapshot}`}
                  onClick={() => void handleUnlinkFile(link.id)}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--status-err)]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </Badge>
            );
          })}

          <button
            type="button"
            onClick={() => void handleOpenLinkPicker()}
            className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Link2 className="h-3 w-3" />
            <span>Link File</span>
          </button>
        </div>

        {/* Confirm delete inline banner */}
        {confirmDelete ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[5px] border border-[var(--status-err)]/40 bg-[var(--bg-surface)] px-3 py-2 text-[12px]">
            <span className="text-[var(--text-secondary)]">
              Delete note &ldquo;{note.title}&rdquo;? Linked files on disk stay untouched.
            </span>
            <div className="flex items-center gap-1.5">
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={() => void handleDeleteNote()}>
                Confirm Delete
              </Button>
            </div>
          </div>
        ) : null}

        {/* Quick file link picker */}
        {linkPickerOpen ? (
          <div className="space-y-2 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[var(--text-primary)]">
                Link note to indexed file
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  aria-label="Optional PDF page number"
                  value={linkPdfPage}
                  onChange={(e) => setLinkPdfPage(e.target.value)}
                  placeholder="PDF page #"
                  className="h-6 w-24 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-primary)]"
                />
                <Button variant="ghost" size="sm" onClick={() => setLinkPickerOpen(false)}>
                  Close
                </Button>
              </div>
            </div>
            {availableFiles.length === 0 ? (
              <p className="text-[var(--text-muted)]">No indexed files available yet.</p>
            ) : (
              <div className="max-h-[140px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
                {availableFiles.map((file) => (
                  <div key={file.id} className="flex items-center justify-between gap-2 py-1">
                    <span className="truncate font-mono-code text-[var(--text-secondary)]">
                      {file.name} — {file.parentDir}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleAttachFile(file.id)}
                    >
                      <Plus className="h-3 w-3" />
                      <span>Link</span>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--status-err)]/40 bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--status-err)]"
          >
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)}>
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Markdown editor / preview body */}
      <div
        className={
          showEditor && showPreview
            ? 'grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]'
            : 'flex min-h-0 flex-1 flex-col'
        }
      >
        {showEditor ? (
          <div
            ref={hostRef}
            aria-label={`Markdown editor for ${note.title}`}
            className="min-h-0 flex-1 overflow-hidden"
          />
        ) : null}

        {showPreview ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {contentMd.trim().length === 0 ? (
              <p className="text-[12px] text-[var(--text-muted)]">
                Empty Markdown note. Switch to Edit or Split mode to start writing.
              </p>
            ) : (
              <article
                aria-label={`Preview for ${note.title}`}
                className="fp-prose"
                dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
              />
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
