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
    <header className="flex h-[44px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 select-none">
      <div className="flex items-center gap-2.5 min-w-0">
        <h1 className="shrink-0 text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          {meta.label}
        </h1>
        <span className="hidden lg:inline text-[12px] text-[var(--text-muted)] truncate">
          {meta.description}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => openCommandPalette('search')}
          aria-label="Open global search"
          className="flex h-7 items-center gap-2 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors"
        >
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.75} />
          <span className="hidden sm:inline truncate">Search files, notes…</span>
          <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
        </button>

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
