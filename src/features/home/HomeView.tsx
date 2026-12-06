import { Clock, FolderKanban, FolderPlus, HardDrive, Search, Sparkles, Star } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Kbd } from '@/components/ui/Kbd';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { DashboardSkeleton } from '@/components/ui/Skeleton';
import { StatusDot } from '@/components/ui/StatusDot';
import { useApp } from '@/context/appContextStore';
import { FileTypeIcon } from '@/features/library/FileTypeIcon';
import { formatHeaderDate, getTimeGreeting } from '@/lib/date';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import type { FileRecord } from '@/types/file';

export function HomeView() {
  const {
    isHydrating,
    appInfo,
    indexingOverview,
    homeDashboard,
    activeProgress,
    pickAndAddDirectory,
    openCommandPalette,
    setActiveSection,
    selectWorkspace,
    selectFile,
    openFileTab,
  } = useApp();

  if (isHydrating) {
    return <DashboardSkeleton />;
  }

  const now = new Date();
  const greeting = getTimeGreeting(now);
  const formattedDate = formatHeaderDate(now);
  const { stats, activeJobIds } = indexingOverview;
  const progressList = Object.values(activeProgress);
  const isScanning = activeJobIds.length > 0 || progressList.length > 0;
  const isTauri = appInfo?.runtime === 'tauri';

  const renderFileList = (files: FileRecord[]) => (
    <div className="mt-2.5 divide-y divide-[var(--border-subtle)]">
      {files.slice(0, 5).map((file) => (
        <button
          key={file.id}
          type="button"
          onClick={() => {
            selectFile(file.id, [file.id]);
            setActiveSection('all-files');
          }}
          onDoubleClick={() => openFileTab(file)}
          className="flex w-full items-center justify-between gap-2.5 py-2 text-left hover:bg-[var(--bg-hover)] rounded-[4px] px-1.5 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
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
          <span className="shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">
            {formatRelativeTime(file.lastOpenedAt ?? file.modifiedAt)}
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-[960px] space-y-6 px-7 py-6">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            {greeting}
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">{formattedDate}</p>
        </div>

        <button
          type="button"
          onClick={() => setActiveSection('settings')}
          className="flex items-center gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:text-[var(--text-primary)] transition-colors"
        >
          <StatusDot
            state={isScanning ? 'indexing' : stats.directoriesCount > 0 ? 'ok' : 'idle'}
          />
          <span className="tabular-nums">
            {isScanning
              ? 'Scanning folders…'
              : `${stats.directoriesCount} ${stats.directoriesCount === 1 ? 'folder' : 'folders'} indexed`}
          </span>
          <Badge tone="neutral">Local-first</Badge>
        </button>
      </div>

      {/* Global search bar trigger */}
      <button
        type="button"
        onClick={() => openCommandPalette('search')}
        aria-label="Search files, notes, and workspaces"
        className="flex h-10 w-full items-center justify-between gap-3 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] transition-colors"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
          <span className="text-[13px] text-[var(--text-muted)] truncate">
            Search files, notes, workspaces, or run a command…
          </span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <Kbd>Ctrl K</Kbd>
        </div>
      </button>

      {/* Four core sections */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <SectionHeader
            title="Recently Opened"
            count={homeDashboard.recentlyOpened.length}
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveSection('recent')}>
                View all
              </Button>
            }
          />
          {homeDashboard.recentlyOpened.length > 0 ? (
            renderFileList(homeDashboard.recentlyOpened)
          ) : (
            <EmptyState
              compact
              icon={Clock}
              title="No recently opened files"
              description="Files you inspect or open inside FilePilot appear here for quick return."
            />
          )}
        </section>

        <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <SectionHeader
            title="Favorites"
            count={homeDashboard.favorites.length}
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveSection('favorites')}>
                View all
              </Button>
            }
          />
          {homeDashboard.favorites.length > 0 ? (
            renderFileList(homeDashboard.favorites)
          ) : (
            <EmptyState
              compact
              icon={Star}
              title="No favorite items yet"
              description="Star important files with Ctrl+Shift+F to keep them one keystroke away."
            />
          )}
        </section>

        <section className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <SectionHeader
            title="Recently Modified"
            count={homeDashboard.recentlyModified.length}
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveSection('all-files')}>
                Browse library
              </Button>
            }
          />
          {homeDashboard.recentlyModified.length > 0 ? (
            renderFileList(homeDashboard.recentlyModified)
          ) : (
            <EmptyState
              compact
              icon={Sparkles}
              title="No indexed file activity yet"
              description="Add folders below to start indexing local files without copying or moving them."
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
            <div className="mt-2.5 divide-y divide-[var(--border-subtle)]">
              {homeDashboard.frequentWorkspaces.slice(0, 4).map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => selectWorkspace(ws.id)}
                  className="flex w-full items-center justify-between gap-2.5 py-2 text-left hover:bg-[var(--bg-hover)] rounded-[4px] px-1.5 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {ws.name}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {ws.description || `${ws.fileCount} files · ${ws.noteCount} notes`}
                    </div>
                  </div>
                  <Badge tone="neutral" className="tabular-nums">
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

      {/* Indexing status strip */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
            <HardDrive className="h-4 w-4" strokeWidth={1.6} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Indexing Status
              </span>
              <Badge tone="neutral">{isTauri ? 'Tauri Desktop' : 'Browser Preview'}</Badge>
              {isScanning && progressList[0] ? (
                <Badge tone="accent" className="tabular-nums">
                  {progressList[0].scannedFiles} scanned
                </Badge>
              ) : null}
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] tabular-nums truncate">
              {stats.directoriesCount} directories · {stats.activeFilesCount} files (
              {formatBytes(stats.totalSizeBytes)}) · Original filesystem remains source of truth
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isTauri ? (
            <Button variant="primary" size="sm" onClick={() => void pickAndAddDirectory()}>
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Add Folder</span>
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => setActiveSection('settings')}>
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Indexing Settings</span>
          </Button>
        </div>
      </section>
    </div>
  );
}
