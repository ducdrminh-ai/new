import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Compass,
  FolderKanban,
  Keyboard,
  Moon,
  NotebookPen,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Kbd } from '@/components/ui/Kbd';
import { useApp } from '@/context/appContextStore';
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { cn } from '@/lib/cn';
import { searchGlobal } from '@/lib/tauri';
import type { FileCategory } from '@/types/file';
import { NAV_SECTIONS } from '@/types/navigation';
import type { FileSearchHit, NoteSearchHit } from '@/types/search';

interface PaletteItem {
  id: string;
  title: string;
  subtitle: string;
  category: 'File' | 'Note' | 'Navigation' | 'Action';
  keywords: string;
  icon: 'nav' | 'theme' | 'sidebar' | 'inspector' | 'settings' | 'workspace' | 'note' | 'keyboard';
  fileHit?: FileSearchHit;
  noteHit?: NoteSearchHit;
  run: () => void;
}

const FILTER_CHIPS: readonly { id: FileCategory | null; label: string }[] = [
  { id: null, label: 'All' },
  { id: 'document', label: 'Documents' },
  { id: 'code', label: 'Code' },
  { id: 'image', label: 'Images' },
  { id: 'archive', label: 'Archives' },
];

function renderSnippet(snippet: string | null, fallbackPath: string) {
  if (!snippet) return fallbackPath;
  const parts = snippet.split(/(<mark>.*?<\/mark>)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('<mark>') && part.endsWith('</mark>')) {
      return (
        <mark
          key={idx}
          className="rounded-[2px] bg-[var(--bg-active)] px-0.5 text-[var(--text-primary)]"
        >
          {part.slice(6, -7)}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function CommandPalette() {
  const { commandPaletteOpen, commandPaletteMode } = useApp();

  if (!commandPaletteOpen) {
    return null;
  }

  return <CommandPaletteDialog key={commandPaletteMode} />;
}

function CommandPaletteDialog() {
  const {
    commandPaletteMode,
    closeCommandPalette,
    setActiveSection,
    theme,
    toggleTheme,
    sidebarCollapsed,
    toggleSidebar,
    inspectorCollapsed,
    toggleInspector,
    viewMode,
    setViewMode,
    openFileTab,
    openNoteInLibrary,
    setShortcutsOpen,
  } = useApp();

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FileCategory | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [fileHits, setFileHits] = useState<FileSearchHit[]>([]);
  const [noteHits, setNoteHits] = useState<NoteSearchHit[]>([]);
  const [tookMs, setTookMs] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();

    return () => {
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    const trimmed = query.trim();

    if (commandPaletteMode !== 'search' || !trimmed) {
      const clearTimer = window.setTimeout(() => {
        if (active) {
          setFileHits([]);
          setNoteHits([]);
          setTookMs(null);
        }
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(clearTimer);
      };
    }

    const timer = window.setTimeout(async () => {
      try {
        const res = await searchGlobal({
          query: trimmed,
          category: categoryFilter,
          limit: 15,
        });
        if (!active) return;
        setFileHits(res.files);
        setNoteHits(categoryFilter ? [] : res.notes);
        setTookMs(res.tookMs);
      } catch {
        if (!active) return;
        setFileHits([]);
        setNoteHits([]);
        setTookMs(null);
      }
    }, 90);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [categoryFilter, commandPaletteMode, query]);

  const staticItems = useMemo<PaletteItem[]>(() => {
    const navItems: PaletteItem[] = NAV_SECTIONS.map((section) => ({
      id: `nav-${section.id}`,
      title: section.label,
      subtitle: section.description,
      category: 'Navigation',
      keywords: `${section.label} ${section.group} ${section.description}`.toLowerCase(),
      icon:
        section.id === 'settings'
          ? 'settings'
          : section.id === 'workspaces'
            ? 'workspace'
            : 'nav',
      run: () => {
        setActiveSection(section.id);
        closeCommandPalette();
      },
    }));

    const actionItems: PaletteItem[] = [
      {
        id: 'action-theme',
        title: theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        subtitle: `Current appearance: ${theme} mode`,
        category: 'Action',
        keywords: 'theme appearance dark light mode toggle',
        icon: 'theme',
        run: () => {
          toggleTheme();
          closeCommandPalette();
        },
      },
      {
        id: 'action-sidebar',
        title: sidebarCollapsed ? 'Expand Left Sidebar' : 'Collapse Left Sidebar',
        subtitle: 'Toggle navigation rail width (Ctrl+B)',
        category: 'Action',
        keywords: 'sidebar navigation panel toggle collapse expand',
        icon: 'sidebar',
        run: () => {
          toggleSidebar();
          closeCommandPalette();
        },
      },
      {
        id: 'action-inspector',
        title: inspectorCollapsed ? 'Show Right Inspector' : 'Hide Right Inspector',
        subtitle: 'Toggle details and metadata inspector (Ctrl+I)',
        category: 'Action',
        keywords: 'inspector panel metadata details toggle',
        icon: 'inspector',
        run: () => {
          toggleInspector();
          closeCommandPalette();
        },
      },
      {
        id: 'action-view-mode',
        title: viewMode === 'list' ? 'Switch Library to Grid View' : 'Switch Library to List View',
        subtitle: `Default library layout: ${viewMode} (Ctrl+Shift+L)`,
        category: 'Action',
        keywords: 'library layout list grid view mode',
        icon: 'nav',
        run: () => {
          setViewMode(viewMode === 'list' ? 'grid' : 'list');
          closeCommandPalette();
        },
      },
      {
        id: 'action-shortcuts',
        title: 'Show Keyboard Shortcuts',
        subtitle: 'View navigation, viewer, and editing shortcuts (Ctrl+/)',
        category: 'Action',
        keywords: 'keyboard shortcuts help keybindings reference',
        icon: 'keyboard',
        run: () => {
          closeCommandPalette();
          setShortcutsOpen(true);
        },
      },
    ];

    return commandPaletteMode === 'launcher'
      ? [...actionItems, ...navItems]
      : [...navItems, ...actionItems];
  }, [
    closeCommandPalette,
    commandPaletteMode,
    inspectorCollapsed,
    setActiveSection,
    setShortcutsOpen,
    setViewMode,
    sidebarCollapsed,
    theme,
    toggleInspector,
    toggleSidebar,
    toggleTheme,
    viewMode,
  ]);

  const combinedItems = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const matchingStatic = !trimmed
      ? staticItems
      : staticItems.filter(
          (item) =>
            item.title.toLowerCase().includes(trimmed) ||
            item.keywords.includes(trimmed) ||
            item.category.toLowerCase().includes(trimmed),
        );

    const filePaletteItems: PaletteItem[] = fileHits.map((hit) => ({
      id: `file-${hit.file.id}`,
      title: hit.file.name,
      subtitle: hit.file.parentDir,
      category: 'File',
      keywords: hit.file.path.toLowerCase(),
      icon: 'nav',
      fileHit: hit,
      run: () => {
        openFileTab(hit.file);
        closeCommandPalette();
      },
    }));

    const notePaletteItems: PaletteItem[] = noteHits.map((hit) => ({
      id: `note-${hit.id}`,
      title: hit.title,
      subtitle: 'Markdown note',
      category: 'Note',
      keywords: hit.title.toLowerCase(),
      icon: 'note',
      noteHit: hit,
      run: () => {
        openNoteInLibrary(hit.id);
        closeCommandPalette();
      },
    }));

    return [...filePaletteItems, ...notePaletteItems, ...matchingStatic];
  }, [closeCommandPalette, fileHits, noteHits, openFileTab, openNoteInLibrary, query, staticItems]);

  const activeIndex =
    combinedItems.length === 0 ? 0 : Math.min(selectedIndex, combinedItems.length - 1);
  const activeItem = combinedItems[activeIndex];

  const renderIcon = (item: PaletteItem) => {
    if (item.fileHit) {
      return (
        <FileTypeIcon category={item.fileHit.file.category} extension={item.fileHit.file.extension} />
      );
    }

    const className = 'h-4 w-4 shrink-0 text-[var(--text-muted)]';
    switch (item.icon) {
      case 'note':
        return <NotebookPen className={className} strokeWidth={1.75} />;
      case 'keyboard':
        return <Keyboard className={className} strokeWidth={1.75} />;
      case 'theme':
        return theme === 'dark' ? (
          <Sun className={className} strokeWidth={1.75} />
        ) : (
          <Moon className={className} strokeWidth={1.75} />
        );
      case 'sidebar':
        return <PanelLeft className={className} strokeWidth={1.75} />;
      case 'inspector':
        return <PanelRight className={className} strokeWidth={1.75} />;
      case 'settings':
        return <Settings className={className} strokeWidth={1.75} />;
      case 'workspace':
        return <FolderKanban className={className} strokeWidth={1.75} />;
      default:
        return <Compass className={className} strokeWidth={1.75} />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--backdrop-overlay)] pt-[12vh] px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeCommandPalette();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={commandPaletteMode === 'launcher' ? 'Quick launcher' : 'Global search'}
        className="w-full max-w-[600px] overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-overlay)]"
      >
        {/* Search input header */}
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeItem ? `cmd-opt-${activeItem.id}` : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                if (combinedItems.length > 0) {
                  setSelectedIndex((prev) => (prev + 1) % combinedItems.length);
                }
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                if (combinedItems.length > 0) {
                  setSelectedIndex(
                    (prev) => (prev - 1 + combinedItems.length) % combinedItems.length,
                  );
                }
              } else if (event.key === 'Home') {
                event.preventDefault();
                setSelectedIndex(0);
              } else if (event.key === 'End') {
                event.preventDefault();
                if (combinedItems.length > 0) {
                  setSelectedIndex(combinedItems.length - 1);
                }
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const target = combinedItems[activeIndex];
                if (target) {
                  target.run();
                }
              } else if (event.key === 'Escape') {
                event.preventDefault();
                closeCommandPalette();
              }
            }}
            placeholder={
              commandPaletteMode === 'launcher'
                ? 'Run a command or jump to a section…'
                : 'Search files, content, navigation, or commands…'
            }
            aria-label="Command palette search"
            className="flex-1 bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {commandPaletteMode === 'launcher' ? <Badge tone="accent">Launcher</Badge> : null}
          <Kbd>Esc</Kbd>
        </div>

        {/* File category filter chips in search mode */}
        {commandPaletteMode === 'search' ? (
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5">
            {FILTER_CHIPS.map((chip) => {
              const active = categoryFilter === chip.id;
              return (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(chip.id);
                    setSelectedIndex(0);
                  }}
                  className={cn(
                    'rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Results */}
        <div className="max-h-[360px] overflow-y-auto p-1.5">
          {combinedItems.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-[13px] font-medium text-[var(--text-primary)]">
                No matching files or commands
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                Try another keyword or check your indexed folders in Settings.
              </p>
            </div>
          ) : (
            <ul
              id="command-palette-listbox"
              role="listbox"
              aria-label="Command results"
              className="space-y-0.5"
            >
              {combinedItems.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <li
                    key={item.id}
                    id={`cmd-opt-${item.id}`}
                    role="option"
                    aria-selected={isSelected}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={item.run}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-[5px] px-3 py-2 text-left transition-colors',
                        isSelected
                          ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {renderIcon(item)}
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {item.fileHit
                              ? renderSnippet(item.fileHit.snippet, item.fileHit.file.parentDir)
                              : item.noteHit
                                ? renderSnippet(item.noteHit.snippet, item.subtitle)
                                : item.subtitle}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.fileHit?.file.extension ? (
                          <Badge tone="neutral" className="font-mono-code">
                            .{item.fileHit.file.extension}
                          </Badge>
                        ) : null}
                        <Badge
                          tone={
                            item.category === 'File' || item.category === 'Note'
                              ? 'accent'
                              : 'neutral'
                          }
                        >
                          {item.category}
                        </Badge>
                        {isSelected ? (
                          <ArrowRight className="h-3.5 w-3.5 text-[var(--accent)]" />
                        ) : null}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
          <span className="truncate tabular-nums">
            {tookMs !== null
              ? `${fileHits.length} file${fileHits.length === 1 ? '' : 's'}, ${noteHits.length} note${noteHits.length === 1 ? '' : 's'} in ${tookMs} ms (SQLite FTS5)`
              : 'SQLite FTS5 instant search across filenames, paths, and indexed text.'}
          </span>
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
          </div>
        </div>
      </div>
    </div>
  );
}
