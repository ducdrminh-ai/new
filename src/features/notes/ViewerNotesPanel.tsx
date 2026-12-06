import { useCallback, useEffect, useState } from 'react';
import { Bookmark, NotebookPen, Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';
import {
  createNote,
  createPdfAnnotation,
  extractErrorMessage,
  listFileNotes,
} from '@/lib/tauri';
import type { NoteSummary } from '@/types/note';
import type { ViewerTab } from '@/types/viewer';
import { NoteEditor } from './NoteEditor';

export function ViewerNotesPanel({ tab }: { tab: ViewerTab }) {
  const {
    activeNoteId,
    setActiveNoteId,
    setViewerNotesOpen,
    notesRefreshTick,
    bumpNotesRefresh,
    openNoteInLibrary,
    openFileAtPdfPage,
  } = useApp();

  const [fileNotes, setFileNotes] = useState<NoteSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentPdfPage = (() => {
    if (tab.viewerKind !== 'pdf') return null;
    try {
      const parsed = JSON.parse(tab.stateJson) as { page?: number };
      return parsed.page && parsed.page >= 1 ? parsed.page : 1;
    } catch {
      return 1;
    }
  })();

  const fetchNotes = useCallback(async () => {
    try {
      const rows = await listFileNotes(tab.file.id);
      setFileNotes(rows);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [tab.file.id]);

  useEffect(() => {
    let active = true;
    listFileNotes(tab.file.id)
      .then((rows) => {
        if (!active) return;
        setFileNotes(rows);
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
  }, [tab.file.id, notesRefreshTick]);

  const handleCreateAttachedNote = async (pdfPage?: number | null) => {
    setErrorMsg(null);
    try {
      const defaultTitle = pdfPage
        ? `${tab.file.name} · Page ${pdfPage}`
        : `Notes on ${tab.file.name}`;
      const created = await createNote({
        title: defaultTitle,
        contentMd: '',
        fileId: tab.file.id,
        pdfPage: pdfPage ?? null,
      });

      if (pdfPage) {
        await createPdfAnnotation({
          fileId: tab.file.id,
          pageNumber: pdfPage,
          annotationType: 'note_anchor',
          label: defaultTitle,
          noteId: created.id,
        }).catch(() => {});
      }

      setActiveNoteId(created.id);
      bumpNotesRefresh();
      await fetchNotes();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const selectedNoteId =
    activeNoteId && fileNotes.some((n) => n.id === activeNoteId)
      ? activeNoteId
      : fileNotes[0]?.id ?? null;

  return (
    <aside
      aria-label="Viewer notes panel"
      className="flex h-full w-[340px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <NotebookPen className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
          <span className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
            File Notes
          </span>
          <Badge tone="neutral" className="tabular-nums">
            {fileNotes.length}
          </Badge>
        </div>

        <IconButton
          label="Close notes panel"
          onClick={() => setViewerNotesOpen(false)}
          size="sm"
        >
          <X className="h-3.5 w-3.5" />
        </IconButton>
      </div>

      {/* Create action row */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] px-3 py-2 shrink-0">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void handleCreateAttachedNote(null)}
        >
          <Plus className="h-3 w-3" />
          <span>File Note</span>
        </Button>
        {tab.viewerKind === 'pdf' && currentPdfPage ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleCreateAttachedNote(currentPdfPage)}
          >
            <Bookmark className="h-3 w-3" />
            <span>Page {currentPdfPage} Note</span>
          </Button>
        ) : null}
      </div>

      {errorMsg ? (
        <div role="alert" className="border-b border-[var(--border-subtle)] px-3 py-1.5 text-[11px] text-[var(--status-err)]">
          {errorMsg}
        </div>
      ) : null}

      {/* Note switcher list */}
      <div className="max-h-[156px] overflow-y-auto border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        {loading && fileNotes.length === 0 ? (
          <div className="p-3 text-[11px] text-[var(--text-muted)]">Loading notes…</div>
        ) : fileNotes.length === 0 ? (
          <div className="p-3 text-[11px] text-[var(--text-muted)]">
            No notes attached to {tab.file.name} yet.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {fileNotes.map((item) => {
              const linkForThisFile = item.linkedFiles.find((l) => l.fileId === tab.file.id);
              const isSelected = item.id === selectedNoteId;
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-center justify-between gap-2 px-3 py-2 text-[12px] transition-colors',
                    isSelected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setActiveNoteId(item.id)}
                    className="min-w-0 flex-1 truncate text-left font-medium text-[var(--text-primary)]"
                  >
                    {item.title}
                  </button>
                  {linkForThisFile?.pdfPage ? (
                    <button
                      type="button"
                      onClick={() => openFileAtPdfPage(tab.file, linkForThisFile.pdfPage ?? 1)}
                      className="shrink-0 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:border-[var(--accent)] tabular-nums"
                      title={`Jump to page ${linkForThisFile.pdfPage}`}
                    >
                      p. {linkForThisFile.pdfPage}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Inline compact editor */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {selectedNoteId ? (
          <NoteEditor
            key={selectedNoteId}
            noteId={selectedNoteId}
            compact
            onOpenFullNote={openNoteInLibrary}
            onDeleted={() => {
              setActiveNoteId(null);
              void fetchNotes();
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-[11px] text-[var(--text-muted)]">
            Click &ldquo;+ File Note&rdquo;{tab.viewerKind === 'pdf' ? ' or "+ Page Note"' : ''} to
            start writing side-by-side.
          </div>
        )}
      </div>
    </aside>
  );
}
