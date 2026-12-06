import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { FileText, NotebookPen, Pin, Plus, Search, Star } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';
import { formatRelativeTime } from '@/lib/format';
import { createNote, extractErrorMessage, listNoteTags, listNotes } from '@/lib/tauri';
import type { NoteSummary, NotesFilterTab } from '@/types/note';

const NoteEditor = lazy(() =>
  import('./NoteEditor').then((m) => ({ default: m.NoteEditor })),
);

const TABS: readonly {
  id: NotesFilterTab;
  label: string;
  emptyTitle: string;
  description: string;
}[] = [
  {
    id: 'all',
    label: 'All Notes',
    emptyTitle: 'No notes yet',
    description: 'Every personal note, file-linked observation, and PDF page reference.',
  },
  {
    id: 'personal',
    label: 'Personal',
    emptyTitle: 'No personal notes yet',
    description: 'Standalone Markdown notes for project planning, study notes, and ideas.',
  },
  {
    id: 'file-linked',
    label: 'File-Linked',
    emptyTitle: 'No file-linked notes yet',
    description: 'Notes attached to specific files or PDF pages while stored safely in SQLite.',
  },
  {
    id: 'favorites',
    label: 'Favorites',
    emptyTitle: 'No favorite notes yet',
    description: 'Pinned and starred notes ready for immediate recall.',
  },
];

export function NotesView() {
  const {
    isHydrating,
    activeNoteId,
    setActiveNoteId,
    notesRefreshTick,
    bumpNotesRefresh,
  } = useApp();

  const [activeTab, setActiveTab] = useState<NotesFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [loadingNotes, setLoadingNotes] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const notesListRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(async () => {
    try {
      const [rows, allTags] = await Promise.all([
        listNotes({
          filter: activeTab,
          search: searchQuery.trim() || undefined,
          tag: selectedTag ?? undefined,
          limit: 500,
        }),
        listNoteTags(),
      ]);
      setNotes(rows);
      setTags(allTags);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setLoadingNotes(false);
    }
  }, [activeTab, searchQuery, selectedTag]);

  useEffect(() => {
    let active = true;
    const delay = searchQuery.trim() ? 120 : 0;
    const timer = window.setTimeout(() => {
      if (active) {
        void loadList();
      }
    }, delay);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [loadList, notesRefreshTick, searchQuery]);

  // eslint-disable-next-line react-hooks/incompatible-library
  const noteVirtualizer = useVirtualizer({
    count: notes.length,
    getScrollElement: () => notesListRef.current,
    estimateSize: () => 98,
    overscan: 8,
    initialRect: { width: 300, height: 560 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return;
      const measure = () => {
        cb({
          width: el.clientWidth || 300,
          height: el.clientHeight || 560,
        });
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    },
  });

  const handleCreateNote = async () => {
    setErrorMsg(null);
    try {
      const created = await createNote({
        title: 'Untitled Note',
        contentMd: '',
      });
      setActiveNoteId(created.id);
      bumpNotesRefresh();
      await loadList();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const currentTab = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];
  const resolvedSelectedId =
    activeNoteId && notes.some((n) => n.id === activeNoteId)
      ? activeNoteId
      : activeNoteId ?? notes[0]?.id ?? null;

  const handleNotesListKeyDown = (event: React.KeyboardEvent) => {
    if (notes.length === 0) return;
    const currentIdx = notes.findIndex((n) => n.id === resolvedSelectedId);
    let nextIdx: number | null = null;
    if (event.key === 'ArrowDown') {
      nextIdx = Math.min(notes.length - 1, currentIdx + 1);
    } else if (event.key === 'ArrowUp') {
      nextIdx = Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1);
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = notes.length - 1;
    }

    if (nextIdx !== null && notes[nextIdx]) {
      event.preventDefault();
      setActiveNoteId(notes[nextIdx].id);
      noteVirtualizer.scrollToIndex(nextIdx, { align: 'auto' });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Top header & filter strip */}
      <div className="space-y-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-6 py-4 shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Notes
              </h2>
              <Badge tone="neutral" className="tabular-nums">
                {notes.length} {notes.length === 1 ? 'note' : 'notes'}
              </Badge>
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
              Independent Markdown notes persisted in SQLite so notes survive file renames and
              moves.
            </p>
          </div>

          <Button variant="primary" size="sm" onClick={() => void handleCreateNote()}>
            <Plus className="h-3.5 w-3.5" />
            <span>New Note</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Note categories" className="flex flex-wrap items-center gap-1">
            {TABS.map((tab) => {
              const isSelected = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'rounded-[5px] px-2.5 py-1 text-[12px] font-medium transition-colors',
                    isSelected
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 h-7">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="search"
              aria-label="Search notes"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes & tags…"
              className="w-48 bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>
        </div>

        {tags.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--text-muted)]">Tags:</span>
            <button
              type="button"
              onClick={() => setSelectedTag(null)}
              className={cn(
                'rounded-[4px] px-2 py-0.5 text-[11px]',
                selectedTag === null
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
              )}
            >
              All
            </button>
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                className={cn(
                  'rounded-[4px] px-2 py-0.5 text-[11px]',
                  selectedTag === tag
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                )}
              >
                #{tag}
              </button>
            ))}
          </div>
        ) : null}

        {errorMsg ? (
          <div role="alert" className="text-[12px] text-[var(--status-err)]">
            {errorMsg}
          </div>
        ) : null}
      </div>

      {/* Main split workspace: Virtualized Note list + Lazy Markdown NoteEditor */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={notesListRef}
          tabIndex={0}
          onKeyDown={handleNotesListKeyDown}
          aria-label="Notes navigation"
          className="w-[300px] shrink-0 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] focus:outline-none"
        >
          {isHydrating || (loadingNotes && notes.length === 0) ? (
            <div className="p-3">
              <ListSkeleton rows={5} />
            </div>
          ) : notes.length === 0 ? (
            <div className="p-4">
              <EmptyState
                compact
                icon={NotebookPen}
                title={currentTab.emptyTitle}
                description={currentTab.description}
                actions={
                  <Button variant="primary" size="sm" onClick={() => void handleCreateNote()}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Note</span>
                  </Button>
                }
              />
            </div>
          ) : (
            <div
              role="listbox"
              aria-label="Notes list"
              style={{
                height: `${noteVirtualizer.getTotalSize()}px`,
                position: 'relative',
                width: '100%',
              }}
            >
              {noteVirtualizer.getVirtualItems().map((virtualRow) => {
                const item = notes[virtualRow.index];
                const isSelected = item.id === resolvedSelectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => setActiveNoteId(item.id)}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className={cn(
                      'flex w-full flex-col justify-between gap-1 border-b border-[var(--border-subtle)] px-3.5 py-2.5 text-left transition-colors',
                      isSelected
                        ? 'bg-[var(--bg-active)]'
                        : 'hover:bg-[var(--bg-hover)]',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {item.title}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {item.isPinned ? (
                          <Pin className="h-3 w-3 text-[var(--accent)]" />
                        ) : null}
                        {item.isFavorite ? (
                          <Star
                            className="h-3 w-3 text-[var(--status-warn)]"
                            fill="currentColor"
                          />
                        ) : null}
                      </div>
                    </div>

                    <p className="line-clamp-2 text-[11.5px] text-[var(--text-secondary)]">
                      {item.excerpt || 'Empty note'}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[var(--text-muted)]">
                      <div className="flex flex-wrap items-center gap-1">
                        {item.linkedFiles.slice(0, 1).map((link) => (
                          <Badge key={link.id} tone="neutral" className="inline-flex items-center gap-1">
                            <FileText className="h-2.5 w-2.5" />
                            <span className="max-w-[110px] truncate">{link.fileNameSnapshot}</span>
                            {link.pdfPage ? <span>p.{link.pdfPage}</span> : null}
                          </Badge>
                        ))}
                        {item.tags.slice(0, 2).map((tag) => (
                          <span key={tag} className="text-[var(--accent)]">
                            #{tag}
                          </span>
                        ))}
                      </div>
                      <span className="tabular-nums">{formatRelativeTime(item.updatedAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 overflow-hidden">
          {resolvedSelectedId ? (
            <ErrorBoundary scope="Note Editor" resetKey={resolvedSelectedId}>
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-[12px] text-[var(--text-muted)]">
                    Loading note editor…
                  </div>
                }
              >
                <NoteEditor
                  key={resolvedSelectedId}
                  noteId={resolvedSelectedId}
                  onDeleted={() => {
                    setActiveNoteId(null);
                    void loadList();
                  }}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <div className="flex h-full items-center justify-center p-6">
              <EmptyState
                icon={NotebookPen}
                title="Select or create a note"
                description="Write Markdown research notes, attach files or PDF page references, and search them instantly with Ctrl+K."
                actions={
                  <Button variant="primary" size="sm" onClick={() => void handleCreateNote()}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Note</span>
                  </Button>
                }
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
