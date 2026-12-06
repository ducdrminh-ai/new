import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Check,
  Database,
  Keyboard,
  LayoutGrid,
  List,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { KeyValueRow } from '@/components/ui/KeyValueRow';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';
import {
  clearAllPreviewCaches,
  getPreviewCacheSnapshot,
  subscribePreviewCache,
} from '@/lib/previewCache';
import { getRuntimeDiagnostics, optimizeDatabase } from '@/lib/tauri';
import type { RuntimeDiagnostics } from '@/types/system';
import { IndexingSettingsSection } from './IndexingSettingsSection';

export function SettingsView() {
  const {
    theme,
    setTheme,
    viewMode,
    setViewMode,
    sidebarCollapsed,
    setSidebarCollapsed,
    inspectorCollapsed,
    setInspectorCollapsed,
    appInfo,
    toggleShortcuts,
    announce,
  } = useApp();

  const cacheSnapshot = useSyncExternalStore(
    subscribePreviewCache,
    getPreviewCacheSnapshot,
    getPreviewCacheSnapshot,
  );
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null);
  const [optimizingDb, setOptimizingDb] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    getRuntimeDiagnostics()
      .then((diag) => {
        if (active) setDiagnostics(diag);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleClearCache = () => {
    clearAllPreviewCaches();
    announce('Preview cache cleared');
  };

  const handleOptimizeDatabase = async () => {
    setOptimizingDb(true);
    try {
      const updated = await optimizeDatabase();
      setDiagnostics(updated);
      announce('SQLite index optimized');
    } catch {
      // Preserve UI stability if optimization fails transiently.
    } finally {
      setOptimizingDb(false);
    }
  };

  return (
    <div className="mx-auto max-w-[820px] space-y-6 px-7 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Settings
          </h2>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            Configure appearance, desktop layout, indexed directories, and inspect local storage.
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={toggleShortcuts}>
          <Keyboard className="h-3.5 w-3.5" />
          <span>Keyboard Shortcuts</span>
        </Button>
      </div>

      {/* Indexing & Directories */}
      <IndexingSettingsSection />

      {/* Appearance */}
      <section className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <SectionHeader title="Appearance" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
            className={cn(
              'flex items-start justify-between gap-3 rounded-[6px] border p-3 text-left transition-colors',
              theme === 'dark'
                ? 'border-[var(--accent)] bg-[var(--bg-active)]'
                : 'border-[var(--border-default)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]',
            )}
          >
            <div className="flex items-start gap-2.5">
              <Moon className="mt-0.5 h-4 w-4 text-[var(--text-primary)]" strokeWidth={1.75} />
              <div>
                <div className="text-[13px] font-medium text-[var(--text-primary)]">Dark Theme</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Soft charcoal canvas with subtle contrast (default)
                </div>
              </div>
            </div>
            {theme === 'dark' ? <Check className="h-4 w-4 text-[var(--accent)] shrink-0" /> : null}
          </button>

          <button
            type="button"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
            className={cn(
              'flex items-start justify-between gap-3 rounded-[6px] border p-3 text-left transition-colors',
              theme === 'light'
                ? 'border-[var(--accent)] bg-[var(--bg-active)]'
                : 'border-[var(--border-default)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]',
            )}
          >
            <div className="flex items-start gap-2.5">
              <Sun className="mt-0.5 h-4 w-4 text-[var(--text-primary)]" strokeWidth={1.75} />
              <div>
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Light Theme
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  High-legibility crisp daylight workspace palette
                </div>
              </div>
            </div>
            {theme === 'light' ? (
              <Check className="h-4 w-4 text-[var(--accent)] shrink-0" />
            ) : null}
          </button>
        </div>
      </section>

      {/* Interface & Layout */}
      <section className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <SectionHeader title="Interface & Layout" />
        <div className="divide-y divide-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0">
            <div>
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                Default Library View
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">
                Choose how file collections and library categories render by default.
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant={viewMode === 'list' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setViewMode('list')}
              >
                <List className="h-3.5 w-3.5" />
                <span>List</span>
              </Button>
              <Button
                variant={viewMode === 'grid' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setViewMode('grid')}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Grid</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div>
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                Left Navigation Sidebar
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">
                Collapse to a compact icon rail or keep full labels visible.
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            >
              {sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 last:pb-0">
            <div>
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                Right Inspector Panel
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">
                Display contextual file metadata, associations, and keyboard shortcuts.
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setInspectorCollapsed(!inspectorCollapsed)}
            >
              {inspectorCollapsed ? 'Show Inspector' : 'Hide Inspector'}
            </Button>
          </div>
        </div>
      </section>

      {/* Performance & Memory */}
      <section className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <SectionHeader
          title="Performance & Memory"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={handleClearCache}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear Preview Cache</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={optimizingDb}
                onClick={() => void handleOptimizeDatabase()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{optimizingDb ? 'Optimizing…' : 'Optimize SQLite Index'}</span>
              </Button>
            </div>
          }
        />
        <div className="divide-y divide-[var(--border-subtle)]">
          <KeyValueRow
            label="Preview & Thumbnail Cache"
            value={`${cacheSnapshot.entries} entries · ${formatBytes(cacheSnapshot.totalBytes)} / ${formatBytes(cacheSnapshot.maxBytes)}`}
          />
          <KeyValueRow
            label="Cache Efficiency"
            value={`${cacheSnapshot.hits} hits · ${cacheSnapshot.misses} misses · ${cacheSnapshot.evictions} evicted`}
          />
          <KeyValueRow
            label="SQLite Engine"
            value={
              diagnostics
                ? `${diagnostics.journalMode.toUpperCase()} · ${formatBytes(diagnostics.dbSizeBytes)} (${Math.abs(diagnostics.sqliteCacheKib)} KiB page cache)`
                : 'WAL · 16,384 KiB page cache'
            }
            mono
          />
          <KeyValueRow
            label="Database Pages"
            value={
              diagnostics ? (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Database className="h-3 w-3 text-[var(--text-muted)]" />
                  <span>
                    {diagnostics.dbPageCount} pages ({diagnostics.dbFreelistPages} free)
                  </span>
                </span>
              ) : (
                '—'
              )
            }
          />
        </div>
      </section>

      {/* System & Storage */}
      <section className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <SectionHeader
          title="System & Local Storage"
          action={
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--status-ok)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Local-first</span>
            </span>
          }
        />
        <div className="divide-y divide-[var(--border-subtle)]">
          <KeyValueRow
            label="Application"
            value={`${appInfo?.name ?? 'FilePilot'} v${appInfo?.version ?? '0.1.0'}`}
          />
          <KeyValueRow
            label="Runtime"
            value={appInfo?.runtime === 'tauri' ? 'Tauri 2 Desktop' : 'Browser Preview'}
          />
          <KeyValueRow
            label="Platform"
            value={appInfo ? `${appInfo.os} (${appInfo.arch})` : 'linux'}
          />
          <KeyValueRow
            label="App Data Directory"
            value={appInfo?.dataDir ?? 'Resolving…'}
            mono
          />
          <KeyValueRow label="Database Status" value={appInfo?.dbStatus ?? 'ready'} mono />
          <KeyValueRow
            label="Indexed Footprint"
            value={`${appInfo?.indexedFilesCount ?? 0} files (${formatBytes(appInfo?.totalSizeBytes ?? 0)})`}
          />
        </div>
      </section>
    </div>
  );
}
