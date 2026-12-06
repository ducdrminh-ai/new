import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Archive,
  ArrowDownUp,
  Clock,
  Code2,
  File,
  FileText,
  Image,
  Layers,
  LayoutGrid,
  List,
  MoreHorizontal,
  Search,
  Star,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import { listFiles, searchGlobal } from '@/lib/tauri';
import type { FileCategory, FileRecord, FileSortBy, SortDirection } from '@/types/file';
import { getSectionMeta, type NavSectionId } from '@/types/navigation';
import { FileContextMenu } from './FileContextMenu';
import { FileTypeIcon } from './FileTypeIcon';

export type LibrarySectionId = Extract<
  NavSectionId,
  'recent' | 'favorites' | 'all-files' | 'documents' | 'code' | 'images' | 'archives' | 'other-files'
>;

const CATEGORY_FOR_SECTION: Record<LibrarySectionId, FileCategory | null> = {
  recent: null,
  favorites: null,
  'all-files': null,
  documents: 'document',
  code: 'code',
  images: 'image',
  archives: 'archive',
  'other-files': 'other',
};

const CATEGORY_COPY: Record<
  LibrarySectionId,
  {
    icon: LucideIcon;
    emptyTitle: string;
    emptyDescription: string;
    formats?: string;
  }
> = {
  recent: {
    icon: Clock,
    emptyTitle: 'No recent files yet',
    emptyDescription:
      'Recently opened and recently modified files across your indexed directories will appear here.',
  },
  favorites: {
    icon: Star,
    emptyTitle: 'No favorites pinned yet',
    emptyDescription:
      'Favorite any file with Ctrl+Shift+F or the star button to keep it one click away.',
  },
  'all-files': {
    icon: Layers,
    emptyTitle: 'Your file library is ready',
    emptyDescription:
      'Add directories in Settings to build a local SQLite index without copying or moving any original files.',
  },
  documents: {
    icon: FileText,
    emptyTitle: 'No indexed documents yet',
    emptyDescription:
      'Documents from your selected folders will appear here with integrated PDF, Markdown, CSV, and DOCX previews.',
    formats: 'PDF · Markdown · TXT · CSV · DOCX',
  },
  code: {
    icon: Code2,
    emptyTitle: 'No indexed source files yet',
    emptyDescription:
      'Code files across your projects will appear here with syntax highlighting and external editor launch.',
    formats: 'Python · C/C++ · Rust · TypeScript · Java · JSON · YAML',
  },
  images: {
    icon: Image,
    emptyTitle: 'No indexed images yet',
    emptyDescription:
      'Visual assets in your indexed directories will appear here with zoom, rotation, and metadata inspection.',
    formats: 'PNG · JPG · WebP · SVG · GIF',
  },
  archives: {
    icon: Archive,
    emptyTitle: 'No indexed archives yet',
    emptyDescription:
      'Compressed packages and archives discovered in indexed folders will be listed here.',
    formats: 'ZIP · TAR.GZ · 7Z · XZ',
  },
  'other-files': {
    icon: File,
    emptyTitle: 'No other files indexed yet',
    emptyDescription:
      'Model checkpoints, datasets, and custom file formats will display metadata and external open actions.',
  },
};

export function LibraryView({ section }: { section: LibrarySectionId }) {
  const {
    viewMode,
    setViewMode,
    isHydrating,
    indexingOverview,
    libraryRefreshTick,
    selectedFileId,
    selectedFileIds,
    selectFile,
    toggleFileFavorite,
    openFileTab,
    setActiveSection,
    collections,
    workspaces,
    attachFilesToCollection,
    attachFilesToWorkspace,
  } = useApp();

  const [filterText, setFilterText] = useState('');
  const [directoryFilter, setDirectoryFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<FileSortBy>(section === 'recent' ? 'recent' : 'modified');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [items, setItems] = useState<FileRecord[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState<boolean>(false);
  const [gridCols, setGridCols] = useState<number>(3);
  const [contextMenu, setContextMenu] = useState<{
    file: FileRecord;
    x: number;
    y: number;
  } | null>(null);

  const listParentRef = useRef<HTMLDivElement>(null);
  const gridParentRef = useRef<HTMLDivElement>(null);
  const anchorIndexRef = useRef<number | null>(null);

  const meta = getSectionMeta(section);
  const copy = CATEGORY_COPY[section];
  const category = CATEGORY_FOR_SECTION[section];

  useEffect(() => {
    let active = true;
    const trimmed = filterText.trim();
    const delay = trimmed ? 120 : 0;

    const timer = window.setTimeout(async () => {
      if (!active) return;
      setIsLoadingFiles(true);
      try {
        if (trimmed) {
          const res = await searchGlobal({
            query: trimmed,
            category,
            directoryId: directoryFilter || null,
            favoritesOnly: section === 'favorites',
            limit: 300,
          });
          if (!active) return;
          setItems(res.files.map((hit) => hit.file));
          setTotal(res.totalFiles);
          setHasMore(false);
        } else {
          const res = await listFiles({
            category,
            directoryId: directoryFilter || null,
            favoritesOnly: section === 'favorites',
            recentOnly: section === 'recent',
            sortBy: section === 'recent' && sortBy === 'modified' ? 'recent' : sortBy,
            sortDir,
            limit: 500,
            offset: 0,
          });
          if (!active) return;
          setItems(res.items);
          setTotal(res.total);
          setHasMore(res.hasMore);
        }
      } catch {
        if (!active) return;
        setItems([]);
        setTotal(0);
        setHasMore(false);
      } finally {
        if (active) {
          setIsLoadingFiles(false);
        }
      }
    }, delay);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [category, directoryFilter, filterText, libraryRefreshTick, section, sortBy, sortDir]);

  useEffect(() => {
    if (viewMode !== 'grid') return;
    const el = gridParentRef.current;
    if (!el) return;

    const updateCols = () => {
      const w = el.clientWidth || 840;
      const next = w >= 1024 ? 4 : w >= 720 ? 3 : w >= 460 ? 2 : 1;
      setGridCols((prev) => (prev === next ? prev : next));
    };

    updateCols();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateCols);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length, viewMode]);

  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: viewMode === 'list' ? items.length : 0,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 40,
    overscan: 12,
    initialRect: { width: 840, height: 560 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return;
      const measure = () => {
        cb({
          width: el.clientWidth || 840,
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

  const gridRowCount = Math.ceil(items.length / Math.max(1, gridCols));

  const gridVirtualizer = useVirtualizer({
    count: viewMode === 'grid' ? gridRowCount : 0,
    getScrollElement: () => gridParentRef.current,
    estimateSize: () => 136,
    overscan: 4,
    initialRect: { width: 840, height: 560 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return;
      const measure = () => {
        cb({
          width: el.clientWidth || 840,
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

  const selectedSet = useMemo(() => new Set(selectedFileIds), [selectedFileIds]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore || filterText.trim()) return;
    setLoadingMore(true);
    try {
      const res = await listFiles({
        category,
        directoryId: directoryFilter || null,
        favoritesOnly: section === 'favorites',
        recentOnly: section === 'recent',
        sortBy: section === 'recent' && sortBy === 'modified' ? 'recent' : sortBy,
        sortDir,
        limit: 500,
        offset: items.length,
      });
      setItems((prev) => {
        const seen = new Set(prev.map((f) => f.id));
        return [...prev, ...res.items.filter((f) => !seen.has(f.id))];
      });
      setTotal(res.total);
      setHasMore(res.hasMore);
    } catch {
      // Keep previously loaded items if subsequent page fails transiently.
    } finally {
      setLoadingMore(false);
    }
  };

  const handleRowClick = (file: FileRecord, index: number, event: React.MouseEvent) => {
    if (event.shiftKey && anchorIndexRef.current !== null && items.length > 0) {
      const start = Math.min(anchorIndexRef.current, index);
      const end = Math.max(anchorIndexRef.current, index);
      const rangeIds = items.slice(start, end + 1).map((f) => f.id);
      selectFile(file.id, rangeIds);
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      const next = selectedSet.has(file.id)
        ? selectedFileIds.filter((id) => id !== file.id)
        : [...selectedFileIds, file.id];
      anchorIndexRef.current = index;
      selectFile(next.length > 0 ? file.id : null, next);
      return;
    }

    anchorIndexRef.current = index;
    selectFile(file.id, [file.id]);
  };

  const handleListKeyDown = (event: React.KeyboardEvent) => {
    if (items.length === 0) return;
    if (event.key === 'Enter' && selectedFileId) {
      const target = items.find((f) => f.id === selectedFileId);
      if (target) {
        event.preventDefault();
        openFileTab(target);
      }
      return;
    }

    let nextIdx: number | null = null;
    if (event.key === 'ArrowDown') {
      const currentIdx = items.findIndex((f) => f.id === selectedFileId);
      nextIdx = Math.min(items.length - 1, currentIdx + 1);
    } else if (event.key === 'ArrowUp') {
      const currentIdx = items.findIndex((f) => f.id === selectedFileId);
      nextIdx = Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1);
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = items.length - 1;
    }

    if (nextIdx !== null) {
      event.preventDefault();
      const target = items[nextIdx];
      if (target) {
        anchorIndexRef.current = nextIdx;
        selectFile(target.id, [target.id]);
        if (viewMode === 'list') {
          rowVirtualizer.scrollToIndex(nextIdx, { align: 'auto' });
        } else {
          gridVirtualizer.scrollToIndex(Math.floor(nextIdx / Math.max(1, gridCols)), {
            align: 'auto',
          });
        }
      }
    }
  };

  const handleDragStart = (file: FileRecord, event: React.DragEvent) => {
    const draggedIds = selectedSet.has(file.id) && selectedFileIds.length > 0
      ? selectedFileIds
      : [file.id];
    event.dataTransfer.setData('application/x-filepilot-file-ids', JSON.stringify(draggedIds));
    event.dataTransfer.effectAllowed = 'copyLink';
  };

  const handleBatchFavorite = async () => {
    for (const id of selectedFileIds) {
      await toggleFileFavorite(id);
    }
  };

  const showSkeleton = isHydrating || (isLoadingFiles && items.length === 0);

  return (
    <div className="mx-auto flex h-full max-w-[1140px] flex-col gap-4 px-7 py-6">
      {/* Section header */}
      <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {meta.label}
            </h2>
            <Badge tone="neutral" className="tabular-nums">
              {total} {total === 1 ? 'item' : 'items'}
            </Badge>
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{meta.description}</p>
        </div>

        {copy.formats ? <Badge tone="neutral">{copy.formats}</Badge> : null}
      </div>

      {/* Filter, directory filter, sort, and view mode toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 shrink-0">
        <div className="flex flex-1 items-center gap-2 min-w-[180px]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
          <input
            type="text"
            value={filterText}
            onChange={(event) => setFilterText(event.target.value)}
            placeholder={`Search ${meta.label.toLowerCase()} by name, path, or content…`}
            aria-label={`Filter ${meta.label}`}
            className="w-full bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {indexingOverview.directories.length > 0 ? (
            <select
              aria-label="Filter by folder"
              value={directoryFilter}
              onChange={(event) => setDirectoryFilter(event.target.value)}
              className="h-7 max-w-[170px] rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 text-[12px] text-[var(--text-primary)] focus:outline-none"
            >
              <option value="">All folders</option>
              {indexingOverview.directories.map((dir) => (
                <option key={dir.id} value={dir.id}>
                  {dir.label}
                </option>
              ))}
            </select>
          ) : null}

          <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <span className="text-[var(--text-muted)]">Sort</span>
            <select
              aria-label="Sort files by"
              value={sortBy}
              onChange={(event) => {
                const nextSort = event.target.value as FileSortBy;
                setSortBy(nextSort);
                setSortDir(nextSort === 'name' || nextSort === 'type' ? 'asc' : 'desc');
              }}
              className="h-7 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 text-[12px] text-[var(--text-primary)] focus:outline-none"
            >
              <option value="modified">Last modified</option>
              <option value="name">Name</option>
              <option value="size">Size</option>
              <option value="type">Type</option>
              <option value="recent">Recent activity</option>
            </select>
          </label>

          <IconButton
            label={`Sort direction: ${sortDir === 'asc' ? 'ascending' : 'descending'}`}
            onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            size="sm"
          >
            <ArrowDownUp className="h-3.5 w-3.5" />
          </IconButton>

          <div
            role="group"
            aria-label="View layout"
            className="flex items-center rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-0.5"
          >
            <IconButton
              label="List view"
              active={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              size="sm"
            >
              <List className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              label="Grid view"
              active={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              size="sm"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </div>
      </div>

      {/* Multi-selection bar */}
      {selectedFileIds.length > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--accent)]/40 bg-[var(--bg-active)] px-3 py-1.5 text-[12px] shrink-0">
          <span className="font-medium text-[var(--text-primary)] tabular-nums">
            {selectedFileIds.length} files selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Assign selected to collection"
              value=""
              disabled={collections.length === 0}
              onChange={(event) => {
                const collectionId = event.target.value;
                if (collectionId) {
                  void attachFilesToCollection(collectionId, selectedFileIds);
                }
              }}
              className="h-7 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
            >
              <option value="" disabled>
                + Collection…
              </option>
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Assign selected to workspace"
              value=""
              disabled={workspaces.length === 0}
              onChange={(event) => {
                const workspaceId = event.target.value;
                if (workspaceId) {
                  void attachFilesToWorkspace(workspaceId, selectedFileIds);
                }
              }}
              className="h-7 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
            >
              <option value="" disabled>
                + Workspace…
              </option>
              {workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </select>

            <Button variant="secondary" size="sm" onClick={() => void handleBatchFavorite()}>
              <Star className="h-3.5 w-3.5" />
              <span>Toggle Favorites</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => selectFile(null, [])}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      {/* Content area */}
      <div
        data-view-mode={viewMode}
        tabIndex={0}
        onKeyDown={handleListKeyDown}
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] focus:outline-none"
      >
        {showSkeleton ? (
          <div className="p-4">
            <ListSkeleton rows={6} />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-4">
            <EmptyState
              icon={copy.icon}
              title={
                filterText.trim()
                  ? `No matches for "${filterText.trim()}"`
                  : copy.emptyTitle
              }
              description={
                filterText.trim()
                  ? 'Try a broader keyword, clear the folder filter, or index additional directories.'
                  : copy.emptyDescription
              }
              actions={
                <>
                  {filterText.trim() ? (
                    <Button variant="secondary" size="sm" onClick={() => setFilterText('')}>
                      Clear filter
                    </Button>
                  ) : null}
                  <Button variant="secondary" size="sm" onClick={() => setActiveSection('settings')}>
                    Manage Indexed Folders
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setActiveSection('overview')}>
                    Back to Overview
                  </Button>
                </>
              }
            />
          </div>
        ) : viewMode === 'list' ? (
          <>
            {/* Table header */}
            <div className="grid grid-cols-[minmax(200px,2fr)_minmax(120px,1.2fr)_78px_110px_68px] items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)] shrink-0">
              <span>Name</span>
              <span className="hidden sm:block">Folder</span>
              <span className="text-right">Size</span>
              <span className="hidden md:block text-right">Modified</span>
              <span className="text-right">Actions</span>
            </div>

            {/* Virtualized rows */}
            <div ref={listParentRef} className="flex-1 overflow-y-auto">
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                  width: '100%',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const file = items[virtualRow.index];
                  const isSelected = selectedSet.has(file.id);

                  return (
                    <div
                      key={file.id}
                      role="row"
                      aria-selected={isSelected}
                      draggable
                      onDragStart={(e) => handleDragStart(file, e)}
                      onClick={(e) => handleRowClick(file, virtualRow.index, e)}
                      onDoubleClick={() => openFileTab(file)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        selectFile(file.id, [file.id]);
                        setContextMenu({ file, x: e.clientX, y: e.clientY });
                      }}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className={cn(
                        'grid cursor-pointer grid-cols-[minmax(200px,2fr)_minmax(120px,1.2fr)_78px_110px_68px] items-center gap-3 border-b border-[var(--border-subtle)] px-4 text-[12px] transition-colors select-none',
                        isSelected
                          ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                          : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileTypeIcon category={file.category} extension={file.extension} />
                        <span className="truncate font-medium">{file.name}</span>
                        {file.status === 'missing' ? <Badge tone="warn">Missing</Badge> : null}
                      </div>

                      <span className="hidden sm:block truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                        {file.parentDir}
                      </span>

                      <span className="text-right text-[11px] text-[var(--text-secondary)] tabular-nums">
                        {formatBytes(file.sizeBytes)}
                      </span>

                      <span className="hidden md:block text-right text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatRelativeTime(file.modifiedAt)}
                      </span>

                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          aria-label={file.isFavorite ? `Unstar ${file.name}` : `Star ${file.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleFileFavorite(file.id);
                          }}
                          className={cn(
                            'rounded-[4px] p-1 transition-colors',
                            file.isFavorite
                              ? 'text-[var(--status-warn)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <Star
                            className="h-3.5 w-3.5"
                            fill={file.isFavorite ? 'currentColor' : 'none'}
                          />
                        </button>
                        <button
                          type="button"
                          aria-label={`Actions for ${file.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            selectFile(file.id, [file.id]);
                            setContextMenu({ file, x: rect.left - 160, y: rect.bottom + 4 });
                          }}
                          className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {hasMore && !filterText.trim() ? (
                <div className="border-t border-[var(--border-subtle)] px-4 py-2.5 text-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                  >
                    {loadingMore
                      ? 'Loading more…'
                      : `Load more files (showing ${items.length} of ${total})`}
                  </Button>
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <div ref={gridParentRef} className="flex-1 overflow-y-auto p-4">
            <div
              role="grid"
              aria-label="Files grid"
              style={{
                height: `${gridVirtualizer.getTotalSize()}px`,
                position: 'relative',
                width: '100%',
              }}
            >
              {gridVirtualizer.getVirtualItems().map((virtualRow) => {
                const cols = Math.max(1, gridCols);
                const startIndex = virtualRow.index * cols;
                const rowFiles = items.slice(startIndex, startIndex + cols);
                return (
                  <div
                    key={virtualRow.index}
                    role="row"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size - 10}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                      gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                    }}
                    className="grid gap-2.5"
                  >
                    {rowFiles.map((file, colOffset) => {
                      const idx = startIndex + colOffset;
                      const isSelected = selectedSet.has(file.id);
                      return (
                        <div
                          key={file.id}
                          role="gridcell"
                          aria-selected={isSelected}
                          draggable
                          onDragStart={(e) => handleDragStart(file, e)}
                          onClick={(e) => handleRowClick(file, idx, e)}
                          onDoubleClick={() => openFileTab(file)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            selectFile(file.id, [file.id]);
                            setContextMenu({ file, x: e.clientX, y: e.clientY });
                          }}
                          className={cn(
                            'cursor-pointer rounded-[6px] border p-3 transition-colors select-none',
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--bg-active)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-default)]',
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <FileTypeIcon
                              category={file.category}
                              extension={file.extension}
                              className="mt-0.5 h-5 w-5"
                            />
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={
                                  file.isFavorite ? `Unstar ${file.name}` : `Star ${file.name}`
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void toggleFileFavorite(file.id);
                                }}
                                className={cn(
                                  'rounded-[4px] p-1',
                                  file.isFavorite
                                    ? 'text-[var(--status-warn)]'
                                    : 'text-[var(--text-muted)]',
                                )}
                              >
                                <Star
                                  className="h-3.5 w-3.5"
                                  fill={file.isFavorite ? 'currentColor' : 'none'}
                                />
                              </button>
                            </div>
                          </div>
                          <div className="mt-2.5 truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {file.name}
                          </div>
                          <div className="mt-0.5 truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                            {file.parentDir}
                          </div>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
                            <span>{formatBytes(file.sizeBytes)}</span>
                            <span>{formatRelativeTime(file.modifiedAt)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {hasMore && !filterText.trim() ? (
              <div className="pt-3 text-center">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore
                    ? 'Loading more…'
                    : `Load more files (showing ${items.length} of ${total})`}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {contextMenu ? (
        <FileContextMenu
          file={contextMenu.file}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
        />
      ) : null}
    </div>
  );
}
