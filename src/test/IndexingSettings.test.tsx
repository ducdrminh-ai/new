import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import * as tauriApi from '@/lib/tauri';
import type {
  IndexedDirectory,
  IndexingOverview,
  IndexingProgressEvent,
} from '@/types/indexing';
import { DEFAULT_PREFERENCES, type AppInfo } from '@/types/system';

let progressCallback: ((event: IndexingProgressEvent) => void) | undefined;

vi.mock('@/lib/tauri', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tauri')>();
  return {
    ...actual,
    getAppInfo: vi.fn(actual.getAppInfo),
    getUiPreferences: vi.fn(actual.getUiPreferences),
    saveUiPreferences: vi.fn(actual.saveUiPreferences),
    getIndexingOverview: vi.fn(actual.getIndexingOverview),
    addIndexedDirectory: vi.fn(),
    removeIndexedDirectory: vi.fn(),
    toggleDirectoryPause: vi.fn(),
    updateDirectoryExclusions: vi.fn(),
    triggerReindex: vi.fn(),
    cancelIndexing: vi.fn(),
    subscribeToIndexingEvents: vi.fn(async (handlers) => {
      progressCallback = handlers.onProgress;
      return () => {
        progressCallback = undefined;
      };
    }),
  };
});

function makeAppInfo(dirs: number, files: number, bytes: number): AppInfo {
  return {
    name: 'FilePilot',
    version: '0.1.0',
    os: 'linux',
    arch: 'x86_64',
    dataDir: '/tmp/filepilot-test-data',
    dbStatus: 'ready',
    indexedDirectoriesCount: dirs,
    indexedFilesCount: files,
    missingFilesCount: 0,
    totalSizeBytes: bytes,
    runtime: 'tauri',
  };
}

function makeDirectory(overrides: Partial<IndexedDirectory> = {}): IndexedDirectory {
  return {
    id: 'dir-1',
    path: '/workspace/research',
    label: 'research',
    isPaused: false,
    exclusions: ['node_modules', '.git', 'dist'],
    lastScanAt: new Date().toISOString(),
    lastScanStatus: 'idle',
    lastError: null,
    fileCount: 42,
    totalSizeBytes: 2048,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeOverview(dirs: IndexedDirectory[], activeJobIds: string[] = []): IndexingOverview {
  const activeFilesCount = dirs.reduce((sum, d) => sum + d.fileCount, 0);
  const totalSizeBytes = dirs.reduce((sum, d) => sum + d.totalSizeBytes, 0);
  return {
    directories: dirs,
    stats: {
      directoriesCount: dirs.length,
      activeFilesCount,
      missingFilesCount: 0,
      totalSizeBytes,
      categoryCounts: {
        document: activeFilesCount,
        code: 0,
        image: 0,
        archive: 0,
        other: 0,
      },
    },
    activeJobIds,
  };
}

async function openSettings() {
  const user = userEvent.setup();
  render(<App />);
  await waitFor(() => {
    expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
  });
  const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
  await user.click(within(sidebar).getByRole('button', { name: 'Settings' }));
  return user;
}

describe('Phase 2 Indexing Settings UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tauriApi.getUiPreferences).mockResolvedValue(DEFAULT_PREFERENCES);
  });

  it('adds directories by path and displays dismissible validation errors', async () => {
    let currentDirs: IndexedDirectory[] = [];
    vi.mocked(tauriApi.getAppInfo).mockImplementation(async () =>
      makeAppInfo(
        currentDirs.length,
        currentDirs.reduce((s, d) => s + d.fileCount, 0),
        currentDirs.reduce((s, d) => s + d.totalSizeBytes, 0),
      ),
    );
    vi.mocked(tauriApi.getIndexingOverview).mockImplementation(async () =>
      makeOverview(currentDirs),
    );
    vi.mocked(tauriApi.addIndexedDirectory).mockImplementation(async (path) => {
      if (path === '/bad/path') {
        throw { code: 'NOT_FOUND', message: 'Directory does not exist: /bad/path' };
      }
      const added = makeDirectory();
      currentDirs = [added];
      return added;
    });

    const user = await openSettings();
    expect(screen.getByText('No directories indexed yet')).toBeInTheDocument();

    const pathInput = screen.getByLabelText('Folder path to index');
    await user.type(pathInput, '/bad/path');
    await user.click(screen.getByRole('button', { name: 'Add Path' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Directory does not exist: /bad/path',
    );
    await user.click(screen.getByRole('button', { name: 'Dismiss indexing error' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.clear(pathInput);
    await user.type(pathInput, '/workspace/research');
    await user.click(screen.getByRole('button', { name: 'Add Path' }));

    expect(await screen.findByText('/workspace/research')).toBeInTheDocument();
    expect(screen.getByText('42 files')).toBeInTheDocument();
  }, 15000);

  it('renders live scan progress with cancellation and toggles pause/resume', async () => {
    let currentDirs: IndexedDirectory[] = [makeDirectory()];
    vi.mocked(tauriApi.getAppInfo).mockImplementation(async () => makeAppInfo(1, 42, 2048));
    vi.mocked(tauriApi.getIndexingOverview).mockImplementation(async () =>
      makeOverview(currentDirs),
    );
    vi.mocked(tauriApi.cancelIndexing).mockResolvedValue(1);
    vi.mocked(tauriApi.toggleDirectoryPause).mockImplementation(async (id, paused) => {
      currentDirs = currentDirs.map((d) =>
        d.id === id
          ? { ...d, isPaused: paused, lastScanStatus: paused ? 'paused' : 'idle' }
          : d,
      );
      return currentDirs[0];
    });

    const user = await openSettings();

    act(() => {
      progressCallback?.({
        jobId: 'job-99',
        directoryId: 'dir-1',
        directoryLabel: 'research',
        scannedFiles: 15,
        indexedFiles: 10,
        skippedFiles: 5,
        errorsCount: 0,
        currentPath: '/workspace/research/notes/overview.md',
      });
    });

    expect(await screen.findByText('Indexing research')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(tauriApi.cancelIndexing).toHaveBeenCalledWith('job-99');

    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(tauriApi.toggleDirectoryPause).toHaveBeenCalledWith('dir-1', true);
    expect(await screen.findByText('Paused')).toBeInTheDocument();
  }, 15000);

  it('edits per-directory exclusions and requires explicit confirmation before removal', async () => {
    let currentDirs: IndexedDirectory[] = [makeDirectory()];
    vi.mocked(tauriApi.getAppInfo).mockImplementation(async () =>
      makeAppInfo(currentDirs.length, currentDirs.length * 42, currentDirs.length * 2048),
    );
    vi.mocked(tauriApi.getIndexingOverview).mockImplementation(async () =>
      makeOverview(currentDirs),
    );
    vi.mocked(tauriApi.updateDirectoryExclusions).mockImplementation(async (id, exclusions) => {
      currentDirs = currentDirs.map((d) => (d.id === id ? { ...d, exclusions } : d));
      return currentDirs[0];
    });
    vi.mocked(tauriApi.removeIndexedDirectory).mockImplementation(async (id) => {
      currentDirs = currentDirs.filter((d) => d.id !== id);
    });

    const user = await openSettings();

    await user.click(screen.getByRole('button', { name: 'Exclusions' }));
    const patternInput = screen.getByLabelText('New exclusion pattern for research');
    await user.type(patternInput, '*.log');
    await user.click(screen.getByRole('button', { name: 'Add Pattern' }));
    await user.click(screen.getByRole('button', { name: 'Remove exclusion dist' }));
    await user.click(screen.getByRole('button', { name: 'Save & Re-index' }));

    expect(tauriApi.updateDirectoryExclusions).toHaveBeenCalledWith(
      'dir-1',
      ['node_modules', '.git', '*.log'],
      true,
    );

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText(/Remove from FilePilot index\?/i)).toBeInTheDocument();
    expect(tauriApi.removeIndexedDirectory).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Confirm Remove' }));
    expect(tauriApi.removeIndexedDirectory).toHaveBeenCalledWith('dir-1');
    expect(await screen.findByText('No directories indexed yet')).toBeInTheDocument();
  }, 15000);
});
