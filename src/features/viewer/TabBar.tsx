import { Columns2, LayoutGrid, NotebookPen, RotateCcw, X } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { useApp } from '@/context/appContextStore';
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { cn } from '@/lib/cn';

export function TabBar() {
  const {
    openTabs,
    activeTabId,
    secondaryTabId,
    viewerVisible,
    splitMode,
    activePane,
    recentClosedTabs,
    viewerNotesOpen,
    toggleViewerNotes,
    activateTab,
    closeTab,
    reopenClosedTab,
    toggleSplitMode,
    showBrowserView,
  } = useApp();

  if (openTabs.length === 0) {
    return null;
  }

  return (
    <div
      aria-label="Open document tabs"
      className="flex h-[36px] shrink-0 items-end justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2.5 select-none"
    >
      <div className="flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto">
        <button
          type="button"
          onClick={showBrowserView}
          className={cn(
            'relative inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-t-[6px] px-2.5 text-[11px] font-medium transition-colors',
            !viewerVisible
              ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] border-x border-t border-[var(--border-subtle)] after:absolute after:inset-x-2 after:bottom-0 after:h-[1.5px] after:rounded-full after:bg-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Browse</span>
        </button>

        <div className="mx-1.5 mb-1.5 h-3.5 w-px shrink-0 bg-[var(--border-subtle)]" />

        <div
          role="tablist"
          aria-label="Document tabs"
          onKeyDown={(event) => {
            if (openTabs.length <= 1) return;
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
            const currentId = activePane === 1 && secondaryTabId ? secondaryTabId : activeTabId;
            const currentIdx = openTabs.findIndex((t) => t.id === currentId);
            if (currentIdx < 0) return;
            event.preventDefault();
            const nextIdx =
              event.key === 'ArrowRight'
                ? (currentIdx + 1) % openTabs.length
                : (currentIdx - 1 + openTabs.length) % openTabs.length;
            const nextTab = openTabs[nextIdx];
            if (nextTab) activateTab(nextTab.id);
          }}
          className="flex items-end gap-0.5"
        >
          {openTabs.map((tab) => {
            const isPrimaryActive = viewerVisible && tab.id === activeTabId;
            const isSecondaryActive = viewerVisible && splitMode && tab.id === secondaryTabId;
            const isActive = isPrimaryActive || isSecondaryActive;
            const isFocusedPane =
              (activePane === 0 && isPrimaryActive) || (activePane === 1 && isSecondaryActive);

            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    closeTab(tab.id);
                  }
                }}
                className={cn(
                  'group relative flex h-[30px] max-w-[210px] items-center gap-1.5 rounded-t-[6px] border-x border-t px-2.5 text-[12px] transition-colors',
                  isFocusedPane
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] font-medium after:absolute after:inset-x-2 after:bottom-0 after:h-[1.5px] after:rounded-full after:bg-[var(--accent)]'
                    : isActive
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                <button
                  type="button"
                  onClick={() => activateTab(tab.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  title={tab.file.path}
                >
                  <FileTypeIcon
                    category={tab.file.category}
                    extension={tab.file.extension}
                    size="sm"
                  />
                  <span className="truncate">{tab.file.name}</span>
                  {tab.dirty ? (
                    <span
                      aria-label="Unsaved changes"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-warn)]"
                    />
                  ) : null}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${tab.file.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className={cn(
                    'rounded-[4px] p-0.5 text-[var(--text-muted)] transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] focus-visible:opacity-100',
                    isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-100',
                  )}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mb-1 flex shrink-0 items-center gap-1">
        {recentClosedTabs.length > 0 ? (
          <IconButton
            label="Reopen closed tab"
            title="Reopen closed tab (Ctrl+Shift+T)"
            onClick={reopenClosedTab}
            size="sm"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </IconButton>
        ) : null}

        <IconButton
          label="Toggle viewer notes panel"
          title="Toggle side-by-side notes (Ctrl+Shift+N)"
          active={viewerNotesOpen}
          onClick={toggleViewerNotes}
          size="sm"
        >
          <NotebookPen className="h-3.5 w-3.5" />
        </IconButton>

        <IconButton
          label={splitMode ? 'Exit split view' : 'Split view'}
          title="Toggle split view (Ctrl+\)"
          active={splitMode}
          onClick={toggleSplitMode}
          size="sm"
        >
          <Columns2 className="h-3.5 w-3.5" />
        </IconButton>
      </div>
    </div>
  );
}
