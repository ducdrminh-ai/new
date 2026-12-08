import { Keyboard, PanelRightClose, PanelRightOpen, Search } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { Kbd } from '@/components/ui/Kbd';
import { useApp } from '@/context/appContextStore';
import { getSectionMeta } from '@/types/navigation';

export function TopBar() {
  const {
    activeSection,
    inspectorCollapsed,
    toggleInspector,
    openCommandPalette,
    shortcutsOpen,
    toggleShortcuts,
  } = useApp();

  const meta = getSectionMeta(activeSection);

  return (
    <header className="grid h-[44px] shrink-0 grid-cols-[minmax(0,1fr)_minmax(200px,420px)_minmax(0,1fr)] items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 select-none">
      <div className="flex min-w-0 items-center gap-2.5">
        <h1 className="shrink-0 text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          {meta.label}
        </h1>
      </div>

      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => openCommandPalette('search')}
          aria-label="Open global search"
          className="flex h-7 w-full items-center justify-between gap-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
            <span className="truncate text-[var(--text-muted)]">
              Search files, notes, or commands…
            </span>
          </span>
          <Kbd className="hidden shrink-0 sm:inline-flex">Ctrl K</Kbd>
        </button>
      </div>

      <div className="flex items-center justify-end gap-1.5">
        <IconButton
          label="Keyboard shortcuts"
          title="Keyboard shortcuts (Ctrl+/)"
          active={shortcutsOpen}
          onClick={toggleShortcuts}
          size="sm"
        >
          <Keyboard className="h-4 w-4" />
        </IconButton>

        <IconButton
          label={inspectorCollapsed ? 'Show inspector panel' : 'Hide inspector panel'}
          title={inspectorCollapsed ? 'Show inspector (Ctrl+I)' : 'Hide inspector (Ctrl+I)'}
          active={!inspectorCollapsed}
          onClick={toggleInspector}
          size="sm"
        >
          {inspectorCollapsed ? (
            <PanelRightOpen className="h-4 w-4" />
          ) : (
            <PanelRightClose className="h-4 w-4" />
          )}
        </IconButton>
      </div>
    </header>
  );
}
