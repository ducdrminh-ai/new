import { useMemo, useState } from 'react';
import {
  Clock,
  FolderKanban,
  FolderPlus,
  LayoutGrid,
  List,
  Sparkles,
  Star,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { DashboardSkeleton } from '@/components/ui/Skeleton';
import { StatusDot } from '@/components/ui/StatusDot';
import { useApp } from '@/context/appContextStore';
import { FileRowQuickActions } from '@/features/library/FileRowQuickActions';
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { cn } from '@/lib/cn';
import { formatRelativeTime } from '@/lib/format';
import type { FileCategory, FileRecord } from '@/types/file';

type QuickCategoryFilter = 'all' | FileCategory;

const QUICK_FILTERS: readonly { id: QuickCategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'document', label: 'Documents' },
  { id: 'code', label: 'Code' },
  { id: 'image', label: 'Images' },
  { id: 'archive', label: 'Archives' },
];

export function HomeView() {
  const {
    isHydrating,
    appInfo,
    indexingOverview,
    homeDashboard,
    activeProgress,
    viewMode,
    setViewMode,
    pickAndAddDirectory,
    setActiveSection,
    selectWorkspace,
    selectFile,
    openFileTab,
  } = useApp();

  const [categoryFilter, setCategoryFilter] = useState<QuickCategoryFilter>('all');

  const filterFiles = useMemo(
    () => (files: FileRecord[]) =>
      categoryFilter === 'all'
        ? files
        : files.filter((file) => file.category === categoryFilter),
    [categoryFilter],
  );

  if (isHydrating) {
    return <DashboardSkeleton />;
  }

  const { stats, activeJobIds } = indexingOverview;
  const progressList = Object.values(activeProgress);
  const isScanning = activeJobIds.length > 0 || progressList.length > 0;
  const isTauri = appInfo?.runtime === 'tauri';

  const recentFiles = filterFiles(homeDashboard.recentlyOpened);
  const favoriteFiles = filterFiles(homeDashboard.favorites);
  const modifiedFiles = filterFiles(homeDashboard.recentlyModified);

  const renderFileItems = (files: FileRecord[]) => {
    if (viewMode === 'grid') {
      return (
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {files.slice(0, 6).map((file) => (
            <div
              key={file.id}
              role="button"
              tabIndex={0}
              onClick={() => {
                selectFile(file.id, [file.id]);
              }}
              onDoubleClick={() => openFileTab(file)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  openFileTab(file);
                } else if (e.key === ' ') {
                  e.preventDefault();
                  selectFile(file.id, [file.id]);
                }
              }}
              className="group flex cursor-pointer items-center justify-between gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-left transition-colors hover:border-[var(--border-default)] hover:bg-[var(--bg-active)]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <FileTypeIcon category={file.category} extension={file.extension} />
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {file.name}
                  </div>
                  <div className="truncate font-mono-code text-[10px] text-[var(--text-muted)] tabular-nums">
                    {formatRelativeTime(file.lastOpenedAt ?? file.modifiedAt)}
                  </div>
                </div>
              </div>
              <FileRowQuickActions file={file} />
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="mt-2 divide-y divide-[var(--border-subtle)]">
        {files.slice(0, 5).map((file) => (
          <div
            key={file.id}
            role="button"
            tabIndex={0}
            onClick={() => {
              selectFile(file.id, [file.id]);
            }}
            onDoubleClick={() => openFileTab(file)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                openFileTab(file);
              } else if (e.key === ' ') {
                e.preventDefault();
                selectFile(file.id, [file.id]);
              }
            }}
            className="group flex cursor-pointer items-center justify-between gap-2.5 rounded-[4px] px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <FileTypeIcon category={file.category} extension={file.extension} />
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                  {file.name}
                </div>
                <div className="truncate font-mono-code text-[10px] text-[var(--text-muted)]">
                  {file.parentDir}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <FileRowQuickActions file={file} />
              <span className="font-mono-code text-[11px] text-[var(--text-muted)] tabular-nums">
                {formatRelativeTime(file.lastOpenedAt ?? file.modifiedAt)}
              </span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[1040px] space-y-5 px-6 py-5">
      {/* Compact utility-first header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div
          role="group"
          aria-label="Quick category filter"
          className="flex flex-wrap items-center gap-1"
        >
          {QUICK_FILTERS.map((filter) => {
            const active = categoryFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(filter.id)}
                className={cn(
                  'h-7 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors',
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setActiveSection('settings')}
            className="flex h-7 items-center gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
          >
            <StatusDot
              state={isScanning ? 'indexing' : stats.directoriesCount > 0 ? 'ok' : 'idle'}
            />
            <span className="font-mono-code tabular-nums">
              {isScanning
                ? `Scanning (${progressList[0]?.scannedFiles ?? 0})…`
                : `${stats.activeFilesCount.toLocaleString()} files indexed · ${stats.directoriesCount} ${stats.directoriesCount === 1 ? 'dir' : 'dirs'}`}
            </span>
          </button>

          <div
            role="group"
            aria-label="Overview layout"
            className="flex items-center rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            <IconButton
              label="List layout"
              active={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              size="sm"
            >
              <List className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              label="Grid layout"
              active={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              size="sm"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </IconButton>
          </div>

          {isTauri ? (
            <Button variant="primary" size="sm" onClick={() => void pickAndAddDirectory()}>
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Add Folder</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Four core sections */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <SectionHeader
            title="Recently Opened"
            count={recentFiles.length}
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveSection('recent')}>
                View all
              </Button>
            }
          />
          {recentFiles.length > 0 ? (
            renderFileItems(recentFiles)
          ) : (
            <EmptyState
              compact
              icon={Clock}
              title={
                categoryFilter === 'all'
                  ? 'No recently opened files'
                  : `No recent ${categoryFilter} files`
              }
              description="Files you inspect or open inside FilePilot appear here for quick return."
            />
          )}
        </section>

        <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <SectionHeader
            title="Favorites"
            count={favoriteFiles.length}
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveSection('favorites')}>
                View all
              </Button>
            }
          />
          {favoriteFiles.length > 0 ? (
            renderFileItems(favoriteFiles)
          ) : (
            <EmptyState
              compact
              icon={Star}
              title={
                categoryFilter === 'all'
                  ? 'No favorite items yet'
                  : `No favorite ${categoryFilter} items`
              }
              description="Star important files with Ctrl+Shift+F to keep them one keystroke away."
            />
          )}
        </section>

        <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <SectionHeader
            title="Recently Modified"
            count={modifiedFiles.length}
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveSection('all-files')}>
                Browse library
              </Button>
            }
          />
          {modifiedFiles.length > 0 ? (
            renderFileItems(modifiedFiles)
          ) : (
            <EmptyState
              compact
              icon={Sparkles}
              title={
                categoryFilter === 'all'
                  ? 'No indexed file activity yet'
                  : `No modified ${categoryFilter} files`
              }
              description="Add folders in Settings to start indexing local files without copying or moving them."
            />
          )}
        </section>

        <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <SectionHeader
            title="Frequently Accessed Workspaces"
            count={homeDashboard.frequentWorkspaces.length}
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveSection('workspaces')}>
                View all
              </Button>
            }
          />
          {homeDashboard.frequentWorkspaces.length > 0 ? (
            <div className="mt-2 divide-y divide-[var(--border-subtle)]">
              {homeDashboard.frequentWorkspaces.slice(0, 4).map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => selectWorkspace(ws.id)}
                  className="flex w-full items-center justify-between gap-2.5 rounded-[4px] px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {ws.name}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {ws.description || `${ws.fileCount} files · ${ws.noteCount} notes`}
                    </div>
                  </div>
                  <Badge tone="neutral" className="font-mono-code tabular-nums">
                    {ws.fileCount} files
                  </Badge>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              icon={FolderKanban}
              title="No workspaces created"
              description="Group project files, collections, and notes together without moving files on disk."
            />
          )}
        </section>
      </div>
    </div>
  );
}
