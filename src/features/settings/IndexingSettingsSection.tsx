import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  FolderPlus,
  FolderRoot,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StatusDot, type StatusDotState } from '@/components/ui/StatusDot';
import { useApp } from '@/context/appContextStore';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import type { IndexedDirectory } from '@/types/indexing';
import { DEFAULT_EXCLUSION_PATTERNS, DEFAULT_EXCLUSION_RULES } from '@/types/system';

function statusDotForDirectory(dir: IndexedDirectory): StatusDotState {
  if (dir.lastScanStatus === 'scanning') return 'indexing';
  if (dir.lastScanStatus === 'error') return 'err';
  if (dir.isPaused || dir.lastScanStatus === 'paused') return 'warn';
  return 'ok';
}

function statusLabelForDirectory(dir: IndexedDirectory): string {
  if (dir.lastScanStatus === 'scanning') return 'Scanning';
  if (dir.lastScanStatus === 'error') return 'Error';
  if (dir.isPaused || dir.lastScanStatus === 'paused') return 'Paused';
  return 'Watching';
}

export function IndexingSettingsSection() {
  const {
    indexingOverview,
    activeProgress,
    indexingError,
    isIndexingBusy,
    pickAndAddDirectory,
    addDirectoryByPath,
    removeDirectory,
    toggleDirectoryPause,
    updateDirectoryExclusions,
    triggerReindex,
    cancelIndexing,
    clearIndexingError,
  } = useApp();

  const [manualPath, setManualPath] = useState('');
  const [editingExclusionsId, setEditingExclusionsId] = useState<string | null>(null);
  const [draftExclusions, setDraftExclusions] = useState<string[]>([]);
  const [newPattern, setNewPattern] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const { directories, stats, activeJobIds } = indexingOverview;
  const progressList = Object.values(activeProgress);
  const isScanning = activeJobIds.length > 0 || progressList.length > 0;

  const handleManualAdd = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = manualPath.trim();
    if (!trimmed) return;
    const ok = await addDirectoryByPath(trimmed);
    if (ok) {
      setManualPath('');
    }
  };

  const openExclusionsEditor = (dir: IndexedDirectory) => {
    if (editingExclusionsId === dir.id) {
      setEditingExclusionsId(null);
      return;
    }
    setConfirmRemoveId(null);
    setEditingExclusionsId(dir.id);
    setDraftExclusions([...dir.exclusions]);
    setNewPattern('');
  };

  const handleAddExclusionPattern = () => {
    const trimmed = newPattern.trim();
    if (!trimmed) return;
    if (!draftExclusions.includes(trimmed)) {
      setDraftExclusions((prev) => [...prev, trimmed]);
    }
    setNewPattern('');
  };

  const handleSaveExclusions = async (dirId: string) => {
    await updateDirectoryExclusions(dirId, draftExclusions, true);
    setEditingExclusionsId(null);
  };

  const handleConfirmRemove = async (dirId: string) => {
    await removeDirectory(dirId);
    setConfirmRemoveId(null);
  };

  return (
    <section className="space-y-4 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <SectionHeader
        title="Indexing & Default Exclusions"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral" className="tabular-nums">
              {stats.directoriesCount}{' '}
              {stats.directoriesCount === 1 ? 'directory' : 'directories'} ·{' '}
              {stats.activeFilesCount} files · {formatBytes(stats.totalSizeBytes)}
            </Badge>
            {directories.length > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={isScanning || isIndexingBusy}
                onClick={() => void triggerReindex()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Re-index All</span>
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="sm"
              disabled={isIndexingBusy}
              onClick={() => void pickAndAddDirectory()}
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Add Folder</span>
            </Button>
          </div>
        }
      />

      <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
        FilePilot only indexes directories you explicitly select. Original files stay untouched in
        their filesystem locations while metadata and full-text snippets live in local SQLite.
      </p>

      {/* Add by explicit path form */}
      <form onSubmit={(e) => void handleManualAdd(e)} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={manualPath}
          onChange={(event) => setManualPath(event.target.value)}
          placeholder="Add folder by path (e.g. /home/user/Documents)…"
          aria-label="Folder path to index"
          className="h-8 flex-1 min-w-[220px] rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 text-[12px] font-mono-code text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
        />
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          disabled={!manualPath.trim() || isIndexingBusy}
          className="h-8"
        >
          Add Path
        </Button>
      </form>

      {/* Error banner */}
      {indexingError ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-[5px] border border-[var(--status-err)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-[12px] text-[var(--status-err)]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{indexingError}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss indexing error"
            onClick={clearIndexingError}
            className="rounded-[4px] p-0.5 hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Active scan progress strip */}
      {progressList.length > 0 ? (
        <div className="space-y-2">
          {progressList.map((prog) => (
            <div
              key={prog.jobId}
              className="space-y-2 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <StatusDot state="indexing" />
                  <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                    Indexing {prog.directoryLabel}
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {prog.scannedFiles} scanned · {prog.indexedFiles} indexed · {prog.skippedFiles}{' '}
                    unchanged
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void cancelIndexing(prog.jobId)}
                >
                  Cancel
                </Button>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
                <div className="h-full w-2/5 animate-pulse rounded-full bg-[var(--accent)]" />
              </div>
              <p className="truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                {prog.currentPath}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {/* Category breakdown when files exist */}
      {stats.activeFilesCount > 0 || stats.missingFilesCount > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="neutral" className="tabular-nums">
            Documents: {stats.categoryCounts.document}
          </Badge>
          <Badge tone="neutral" className="tabular-nums">
            Code: {stats.categoryCounts.code}
          </Badge>
          <Badge tone="neutral" className="tabular-nums">
            Images: {stats.categoryCounts.image}
          </Badge>
          <Badge tone="neutral" className="tabular-nums">
            Archives: {stats.categoryCounts.archive}
          </Badge>
          <Badge tone="neutral" className="tabular-nums">
            Other: {stats.categoryCounts.other}
          </Badge>
          {stats.missingFilesCount > 0 ? (
            <Badge tone="warn" className="tabular-nums">
              Missing: {stats.missingFilesCount}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {/* Indexed directories list */}
      {directories.length === 0 ? (
        <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
          <EmptyState
            compact
            icon={FolderRoot}
            title="No directories indexed yet"
            description="Choose a folder to index metadata locally and monitor filesystem changes automatically without copying files."
          />
        </div>
      ) : (
        <div className="space-y-2">
          {directories.map((dir) => {
            const isEditing = editingExclusionsId === dir.id;
            const isConfirmingRemove = confirmRemoveId === dir.id;
            const isDirScanning = dir.lastScanStatus === 'scanning';

            return (
              <div
                key={dir.id}
                className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusDot state={statusDotForDirectory(dir)} />
                      <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {dir.label}
                      </span>
                      <Badge
                        tone={
                          dir.lastScanStatus === 'error'
                            ? 'err'
                            : dir.isPaused
                              ? 'warn'
                              : isDirScanning
                                ? 'accent'
                                : 'ok'
                        }
                      >
                        {statusLabelForDirectory(dir)}
                      </Badge>
                    </div>
                    <div className="truncate font-mono-code text-[11px] text-[var(--text-secondary)] select-text">
                      {dir.path}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                      <span>{dir.fileCount} files</span>
                      <span>·</span>
                      <span>{formatBytes(dir.totalSizeBytes)}</span>
                      <span>·</span>
                      <span>Last scan: {formatRelativeTime(dir.lastScanAt)}</span>
                      <span>·</span>
                      <span>{dir.exclusions.length} exclusions</span>
                    </div>
                    {dir.lastError ? (
                      <p className="text-[11px] text-[var(--status-err)]">{dir.lastError}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={dir.isPaused || isDirScanning}
                      onClick={() => void triggerReindex(dir.id)}
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Re-index</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void toggleDirectoryPause(dir.id, !dir.isPaused)}
                    >
                      {dir.isPaused ? (
                        <>
                          <Play className="h-3 w-3" />
                          <span>Resume</span>
                        </>
                      ) : (
                        <>
                          <Pause className="h-3 w-3" />
                          <span>Pause</span>
                        </>
                      )}
                    </Button>
                    <Button
                      variant={isEditing ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => openExclusionsEditor(dir)}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>Exclusions</span>
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setEditingExclusionsId(null);
                        setConfirmRemoveId(isConfirmingRemove ? null : dir.id);
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove</span>
                    </Button>
                  </div>
                </div>

                {/* Inline exclusions editor */}
                {isEditing ? (
                  <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[var(--text-primary)]">
                        Exclusion Patterns for {dir.label}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDraftExclusions([...DEFAULT_EXCLUSION_PATTERNS])}
                      >
                        Reset Defaults
                      </Button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {draftExclusions.length === 0 ? (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          No exclusions configured for this directory.
                        </span>
                      ) : (
                        draftExclusions.map((pattern) => (
                          <span
                            key={pattern}
                            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono-code text-[11px] text-[var(--text-primary)]"
                          >
                            <span>{pattern}</span>
                            <button
                              type="button"
                              aria-label={`Remove exclusion ${pattern}`}
                              onClick={() =>
                                setDraftExclusions((prev) => prev.filter((p) => p !== pattern))
                              }
                              className="rounded-[2px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={newPattern}
                        onChange={(e) => setNewPattern(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddExclusionPattern();
                          }
                        }}
                        placeholder="Add folder or glob (e.g. *.log, data/cache)…"
                        aria-label={`New exclusion pattern for ${dir.label}`}
                        className="h-7 flex-1 min-w-[180px] rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[12px] font-mono-code text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!newPattern.trim()}
                        onClick={handleAddExclusionPattern}
                      >
                        Add Pattern
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingExclusionsId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleSaveExclusions(dir.id)}
                      >
                        Save &amp; Re-index
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Explicit removal confirmation */}
                {isConfirmingRemove ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Remove from FilePilot index? Original files on disk are untouched and linked
                      notes are preserved.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmRemoveId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void handleConfirmRemove(dir.id)}
                      >
                        Confirm Remove
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Default exclusions reference */}
      <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
        <div className="text-[11px] font-medium text-[var(--text-muted)]">
          Default exclusions applied to newly added directories
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DEFAULT_EXCLUSION_RULES.map((rule) => (
            <div
              key={rule.pattern}
              className="flex items-center justify-between gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5"
            >
              <code className="font-mono-code text-[11px] text-[var(--text-primary)]">
                {rule.pattern}
              </code>
              <span className="text-[11px] text-[var(--text-muted)] truncate">{rule.reason}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
