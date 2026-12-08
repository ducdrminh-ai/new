import { useEffect, useRef, useState, type ComponentType } from 'react';
import {
  Archive,
  Clock,
  Code2,
  File,
  FileText,
  Folder,
  FolderKanban,
  FolderPlus,
  HardDrive,
  Home,
  Image,
  Layers,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Settings,
  Star,
  Sun,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { StatusDot } from '@/components/ui/StatusDot';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';
import type { NavSectionId } from '@/types/navigation';

interface NavItemConfig {
  id: NavSectionId;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}

const HOME_ITEMS: readonly NavItemConfig[] = [
  { id: 'overview', label: 'Overview', icon: Home },
  { id: 'recent', label: 'Recent', icon: Clock },
  { id: 'favorites', label: 'Favorites', icon: Star },
];

const LIBRARY_ITEMS: readonly NavItemConfig[] = [
  { id: 'all-files', label: 'All Files', icon: Layers },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'images', label: 'Images', icon: Image },
  { id: 'archives', label: 'Archives', icon: Archive },
  { id: 'other-files', label: 'Other Files', icon: File },
];

function BrandMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5 shrink-0">
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="5"
        fill="var(--bg-elevated)"
        stroke="var(--border-default)"
        strokeWidth="1.25"
      />
      <path d="M8.5 11.5L15.5 8.5L12.5 15.5L11 12.8L8.5 11.5Z" fill="var(--accent)" />
    </svg>
  );
}

function parseDraggedFileIds(event: React.DragEvent): string[] {
  const raw = event.dataTransfer.getData('application/x-filepilot-file-ids');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function Sidebar() {
  const {
    activeSection,
    setActiveSection,
    sidebarCollapsed,
    toggleSidebar,
    theme,
    toggleTheme,
    appInfo,
    indexingOverview,
    activeProgress,
    pickAndAddDirectory,
    triggerReindex,
    collections,
    workspaces,
    activeCollectionId,
    activeWorkspaceId,
    selectCollection,
    selectWorkspace,
    attachFilesToCollection,
    attachFilesToWorkspace,
    osDragState,
  } = useApp();

  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState<boolean>(false);
  const statusContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!statusPopoverOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        statusContainerRef.current &&
        event.target instanceof Node &&
        !statusContainerRef.current.contains(event.target)
      ) {
        setStatusPopoverOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setStatusPopoverOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [statusPopoverOpen]);

  const { stats } = indexingOverview;
  const indexedDirs = stats.directoriesCount;
  const indexedFiles = stats.activeFilesCount;
  const progressList = Object.values(activeProgress);
  const isScanning = indexingOverview.activeJobIds.length > 0 || progressList.length > 0;
  const isTauri = appInfo?.runtime === 'tauri';
  const statusDotState = isScanning ? 'indexing' : indexedDirs > 0 ? 'ok' : 'idle';
  const statusText = isScanning
    ? 'Indexing files…'
    : `${indexedDirs} ${indexedDirs === 1 ? 'dir' : 'dirs'} · ${indexedFiles.toLocaleString()} files`;

  const renderNavItem = (item: NavItemConfig, onCustomClick?: () => void, customActive?: boolean) => {
    const Icon = item.icon;
    const isActive = customActive ?? activeSection === item.id;

    return (
      <button
        key={item.id}
        type="button"
        onClick={onCustomClick ?? (() => setActiveSection(item.id))}
        aria-current={isActive ? 'page' : undefined}
        title={sidebarCollapsed ? item.label : undefined}
        className={cn(
          'group flex w-full items-center rounded-[5px] text-[13px] transition-colors duration-150',
          sidebarCollapsed ? 'h-8 justify-center px-0' : 'h-[30px] gap-2.5 px-2.5',
          isActive
            ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
        )}
      >
        <Icon
          className={cn(
            'h-4 w-4 shrink-0 transition-colors',
            isActive
              ? 'text-[var(--accent)]'
              : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]',
          )}
          strokeWidth={1.75}
        />
        {!sidebarCollapsed ? <span className="truncate">{item.label}</span> : null}
      </button>
    );
  };

  return (
    <aside
      aria-label="Primary navigation"
      data-collapsed={sidebarCollapsed ? 'true' : 'false'}
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none transition-[width] duration-150',
        sidebarCollapsed ? 'w-[52px]' : 'w-[232px]',
      )}
    >
      {/* Brand header */}
      <div
        className={cn(
          'flex h-[44px] shrink-0 items-center border-b border-[var(--border-subtle)]',
          sidebarCollapsed ? 'justify-center px-1.5' : 'justify-between px-3',
        )}
      >
        {!sidebarCollapsed ? (
          <button
            type="button"
            onClick={() => setActiveSection('overview')}
            className="flex items-center gap-2 rounded-[5px] px-1 py-1 text-left hover:bg-[var(--bg-hover)]"
          >
            <BrandMark />
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              FilePilot
            </span>
          </button>
        ) : null}

        <IconButton
          label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={sidebarCollapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}
          onClick={toggleSidebar}
          size="sm"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </IconButton>
      </div>

      {/* Scrollable navigation groups */}
      <nav aria-label="Sidebar sections" className="flex-1 overflow-y-auto px-2 py-3 space-y-5">
        {/* HOME */}
        <div className="space-y-0.5">
          {!sidebarCollapsed ? (
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
              Home
            </div>
          ) : null}
          {HOME_ITEMS.map((item) => renderNavItem(item))}
        </div>

        {/* LIBRARY */}
        <div className="space-y-0.5">
          {!sidebarCollapsed ? (
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
              Library
            </div>
          ) : null}
          {LIBRARY_ITEMS.map((item) => renderNavItem(item))}
        </div>

        {/* COLLECTIONS */}
        <div className="space-y-0.5">
          {!sidebarCollapsed ? (
            <div className="flex items-center justify-between px-2.5 pb-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
                Collections
              </span>
              <button
                type="button"
                aria-label="Open collections"
                title="Manage collections"
                onClick={() => selectCollection(null)}
                className="rounded-[4px] p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          {renderNavItem(
            { id: 'collections', label: 'Collections', icon: Folder },
            () => selectCollection(null),
            activeSection === 'collections' && activeCollectionId === null,
          )}

          {!sidebarCollapsed ? (
            collections.length === 0 ? (
              <p className="px-2.5 pt-0.5 text-[11px] text-[var(--text-muted)]">No collections yet</p>
            ) : (
              <div className="space-y-0.5 pt-0.5">
                {collections.map((col) => {
                  const isActive =
                    activeSection === 'collections' && activeCollectionId === col.id;
                  const dropKey = `col:${col.id}`;
                  const isOsHover =
                    osDragState.active &&
                    osDragState.targetCollectionId === col.id &&
                    osDragState.targetZone === 'sidebar';
                  const isDropHighlighted = dragOverTarget === dropKey || isOsHover;

                  return (
                    <div key={col.id} className="relative">
                      <button
                        type="button"
                        data-collection-drop-id={col.id}
                        onClick={() => selectCollection(col.id)}
                        onDragOver={(e) => {
                          if (e.dataTransfer.types.includes('application/x-filepilot-file-ids')) {
                            e.preventDefault();
                            setDragOverTarget(dropKey);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverTarget === dropKey) setDragOverTarget(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverTarget(null);
                          const ids = parseDraggedFileIds(e);
                          if (ids.length > 0) {
                            void attachFilesToCollection(col.id, ids);
                          }
                        }}
                        className={cn(
                          'flex h-[28px] w-full items-center justify-between gap-2 rounded-[5px] border pl-5 pr-2.5 text-[12px] transition-colors',
                          isDropHighlighted
                            ? 'border-dashed border-blue-500/50 bg-blue-500/5 text-[var(--text-primary)] font-medium'
                            : isActive
                              ? 'border-transparent bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                              : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <span className="truncate">{col.name}</span>
                        <span className="font-mono-code text-[11px] text-[var(--text-muted)] tabular-nums">
                          {col.fileCount}
                        </span>
                      </button>

                      {isDropHighlighted ? (
                        <div className="pointer-events-none mt-1 ml-3 inline-flex items-center rounded-[5px] border border-blue-500/40 bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--btn-primary-text)] shadow-[var(--shadow-overlay)]">
                          Drop files to link to {col.name}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )
          ) : null}
        </div>

        {/* WORKSPACES */}
        <div className="space-y-0.5">
          {!sidebarCollapsed ? (
            <div className="flex items-center justify-between px-2.5 pb-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
                Workspaces
              </span>
              <button
                type="button"
                aria-label="Open workspaces"
                title="Manage workspaces"
                onClick={() => selectWorkspace(null)}
                className="rounded-[4px] p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          {renderNavItem(
            { id: 'workspaces', label: 'Workspaces', icon: FolderKanban },
            () => selectWorkspace(null),
            activeSection === 'workspaces' && activeWorkspaceId === null,
          )}

          {!sidebarCollapsed ? (
            workspaces.length === 0 ? (
              <p className="px-2.5 pt-0.5 text-[11px] text-[var(--text-muted)]">No workspaces yet</p>
            ) : (
              <div className="space-y-0.5 pt-0.5">
                {workspaces.map((ws) => {
                  const isActive =
                    activeSection === 'workspaces' && activeWorkspaceId === ws.id;
                  const dropKey = `ws:${ws.id}`;
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => selectWorkspace(ws.id)}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('application/x-filepilot-file-ids')) {
                          e.preventDefault();
                          setDragOverTarget(dropKey);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverTarget === dropKey) setDragOverTarget(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverTarget(null);
                        const ids = parseDraggedFileIds(e);
                        if (ids.length > 0) {
                          void attachFilesToWorkspace(ws.id, ids);
                        }
                      }}
                      className={cn(
                        'flex h-[28px] w-full items-center justify-between gap-2 rounded-[5px] pl-5 pr-2.5 text-[12px] transition-colors',
                        dragOverTarget === dropKey
                          ? 'ring-1 ring-[var(--accent)] bg-[var(--bg-active)] text-[var(--text-primary)]'
                          : isActive
                            ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <span className="truncate">{ws.name}</span>
                      <span className="font-mono-code text-[11px] text-[var(--text-muted)] tabular-nums">
                        {ws.fileCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          ) : null}
        </div>

        {/* NOTES */}
        <div className="space-y-0.5">
          {!sidebarCollapsed ? (
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
              Notes
            </div>
          ) : null}
          {renderNavItem({ id: 'notes', label: 'All Notes', icon: NotebookPen })}
        </div>
      </nav>

      {/* Bottom sticky footer with compact Indexing Status popover */}
      <div
        ref={statusContainerRef}
        className="relative shrink-0 border-t border-[var(--border-subtle)] px-2 py-2 space-y-1"
      >
        {statusPopoverOpen ? (
          <div
            role="dialog"
            aria-label="Indexing Status"
            className="absolute bottom-full left-2 z-40 mb-2 w-[272px] rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5 shadow-[var(--shadow-overlay)]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <HardDrive className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                  Indexing Status
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge tone="neutral">{isTauri ? 'Desktop' : 'Preview'}</Badge>
                <button
                  type="button"
                  aria-label="Close indexing status popover"
                  onClick={() => setStatusPopoverOpen(false)}
                  className="rounded-[4px] p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="mt-2.5 space-y-1.5 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-[11px]">
              <div className="flex items-center justify-between text-[var(--text-secondary)]">
                <span>Indexed folders</span>
                <span className="font-mono-code font-medium text-[var(--text-primary)] tabular-nums">
                  {stats.directoriesCount}
                </span>
              </div>
              <div className="flex items-center justify-between text-[var(--text-secondary)]">
                <span>Tracked files</span>
                <span className="font-mono-code font-medium text-[var(--text-primary)] tabular-nums">
                  {stats.activeFilesCount.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between text-[var(--text-secondary)]">
                <span>Indexed footprint</span>
                <span className="font-mono-code font-medium text-[var(--text-primary)] tabular-nums">
                  {formatBytes(stats.totalSizeBytes)}
                </span>
              </div>
              {stats.missingFilesCount > 0 ? (
                <div className="flex items-center justify-between text-[var(--status-warn)]">
                  <span>Missing on disk</span>
                  <span className="font-mono-code font-medium tabular-nums">
                    {stats.missingFilesCount}
                  </span>
                </div>
              ) : null}
              {isScanning && progressList[0] ? (
                <div className="pt-1 text-[10px] font-mono-code text-[var(--btn-primary-text)] tabular-nums truncate">
                  Scanning: {progressList[0].scannedFiles} files…
                </div>
              ) : null}
            </div>

            <p className="mt-2 text-[11px] text-[var(--text-muted)] leading-snug">
              Files remain in their original disk locations; only metadata is indexed locally.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {isTauri ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setStatusPopoverOpen(false);
                    void pickAndAddDirectory();
                  }}
                >
                  <FolderPlus className="h-3 w-3" />
                  <span>Add Folder</span>
                </Button>
              ) : null}
              {indexedDirs > 0 && !isScanning ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void triggerReindex();
                  }}
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Reindex</span>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatusPopoverOpen(false);
                  setActiveSection('settings');
                }}
              >
                <span>Settings</span>
              </Button>
            </div>
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => setStatusPopoverOpen((open) => !open)}
          aria-label="Indexing status summary"
          aria-haspopup="dialog"
          aria-expanded={statusPopoverOpen}
          title={sidebarCollapsed ? statusText : 'Inspect indexing status'}
          className={cn(
            'flex w-full items-center rounded-[5px] text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors',
            statusPopoverOpen ? 'bg-[var(--bg-active)] text-[var(--text-primary)]' : '',
            sidebarCollapsed ? 'h-8 justify-center px-0' : 'h-[28px] gap-2 px-2.5',
          )}
        >
          <StatusDot state={statusDotState} />
          {!sidebarCollapsed ? (
            <span className="truncate font-mono-code text-[11px] tabular-nums">{statusText}</span>
          ) : null}
        </button>

        {renderNavItem({ id: 'settings', label: 'Settings', icon: Settings })}

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className={cn(
            'flex w-full items-center rounded-[5px] text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors',
            sidebarCollapsed ? 'h-8 justify-center px-0' : 'h-[30px] justify-between px-2.5',
          )}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {theme === 'dark' ? (
              <Moon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
            ) : (
              <Sun className="h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
            )}
            {!sidebarCollapsed ? (
              <span className="truncate">{theme === 'dark' ? 'Dark theme' : 'Light theme'}</span>
            ) : null}
          </span>
          {!sidebarCollapsed ? (
            <span className="text-[11px] text-[var(--text-muted)]">
              {theme === 'dark' ? 'Light' : 'Dark'}
            </span>
          ) : null}
        </button>
      </div>
    </aside>
  );
}
