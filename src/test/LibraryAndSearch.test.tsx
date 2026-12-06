import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import * as tauriApi from '@/lib/tauri';
import type { FileDetail, FileRecord } from '@/types/file';
import { EMPTY_INDEXING_OVERVIEW } from '@/types/indexing';
import { DEFAULT_PREFERENCES, type AppInfo } from '@/types/system';

vi.mock('@/lib/tauri', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tauri')>();
  return {
    ...actual,
    getAppInfo: vi.fn(),
    getUiPreferences: vi.fn(),
    saveUiPreferences: vi.fn(actual.saveUiPreferences),
    getIndexingOverview: vi.fn(),
    getHomeDashboard: vi.fn(),
    listFiles: vi.fn(),
    getFileDetail: vi.fn(),
    toggleFavorite: vi.fn(),
    renameFile: vi.fn(),
    deleteFile: vi.fn(),
    searchGlobal: vi.fn(),
    subscribeToIndexingEvents: vi.fn(async () => () => {}),
  };
});

const SAMPLE_FILE: FileRecord = {
  id: 'file-1',
  directoryId: 'dir-1',
  path: '/projects/ai/paper.pdf',
  parentDir: '/projects/ai',
  name: 'paper.pdf',
  stem: 'paper',
  extension: 'pdf',
  category: 'document',
  mimeType: 'application/pdf',
  sizeBytes: 4096,
  createdAt: '2026-12-01T10:00:00Z',
  modifiedAt: '2026-12-05T12:00:00Z',
  lastIndexedAt: '2026-12-06T01:00:00Z',
  contentHash: null,
  status: 'active',
  isFavorite: false,
  lastOpenedAt: null,
};

const SAMPLE_DETAIL: FileDetail = {
  file: SAMPLE_FILE,
  collections: [{ id: 'col-1', name: 'AI Research', icon: 'folder' }],
  workspaces: [{ id: 'ws-1', name: 'Brain Tumor Detection', icon: 'briefcase' }],
  noteCount: 2,
  tags: ['vision'],
};

const DESKTOP_INFO: AppInfo = {
  name: 'FilePilot',
  version: '0.1.0',
  os: 'linux',
  arch: 'x86_64',
  dataDir: '/tmp/fp-test',
  dbStatus: 'ready',
  indexedDirectoriesCount: 1,
  indexedFilesCount: 1,
  missingFilesCount: 0,
  totalSizeBytes: 4096,
  runtime: 'tauri',
};

describe('Phase 3 Library, Search, Inspector & Safe File Ops', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tauriApi.getUiPreferences).mockResolvedValue(DEFAULT_PREFERENCES);
    vi.mocked(tauriApi.getAppInfo).mockResolvedValue(DESKTOP_INFO);
    vi.mocked(tauriApi.getIndexingOverview).mockResolvedValue({
      ...EMPTY_INDEXING_OVERVIEW,
      stats: {
        directoriesCount: 1,
        activeFilesCount: 1,
        missingFilesCount: 0,
        totalSizeBytes: 4096,
        categoryCounts: { document: 1, code: 0, image: 0, archive: 0, other: 0 },
      },
    });
    vi.mocked(tauriApi.getHomeDashboard).mockResolvedValue({
      recentlyOpened: [],
      favorites: [],
      recentlyModified: [SAMPLE_FILE],
      frequentWorkspaces: [],
    });
    vi.mocked(tauriApi.listFiles).mockResolvedValue({
      items: [SAMPLE_FILE],
      total: 1,
      hasMore: false,
    });
    vi.mocked(tauriApi.getFileDetail).mockResolvedValue(SAMPLE_DETAIL);
    vi.mocked(tauriApi.toggleFavorite).mockResolvedValue(true);
    vi.mocked(tauriApi.renameFile).mockResolvedValue({
      ...SAMPLE_FILE,
      name: 'paper_v2.pdf',
      path: '/projects/ai/paper_v2.pdf',
    });
    vi.mocked(tauriApi.deleteFile).mockResolvedValue(undefined);
    vi.mocked(tauriApi.searchGlobal).mockResolvedValue({
      files: [{ file: SAMPLE_FILE, score: -2.4, snippet: 'Attention <mark>pilot</mark> summary' }],
      notes: [],
      totalFiles: 1,
      totalNotes: 0,
      tookMs: 3,
    });
  });

  it('lists indexed files, inspects FileDetail, toggles favorites, and executes Rename/Delete confirmation', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: 'All Files' }));

    expect(await screen.findByText('paper.pdf')).toBeInTheDocument();
    await user.click(screen.getByText('paper.pdf'));

    const inspector = screen.getByRole('complementary', { name: 'Inspector' });
    expect(await within(inspector).findByText('/projects/ai/paper.pdf')).toBeInTheDocument();
    expect(within(inspector).getByText('AI Research')).toBeInTheDocument();
    expect(within(inspector).getByText('Brain Tumor Detection')).toBeInTheDocument();

    // Star file
    await user.click(screen.getByRole('button', { name: 'Star paper.pdf' }));
    expect(tauriApi.toggleFavorite).toHaveBeenCalledWith('file', 'file-1');

    // Open context menu -> Rename
    await user.click(screen.getByRole('button', { name: 'Actions for paper.pdf' }));
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const renameDialog = screen.getByRole('dialog', { name: 'Rename File' });
    const renameInput = within(renameDialog).getByLabelText('New filename');
    await user.clear(renameInput);
    await user.type(renameInput, 'paper_v2.pdf');
    await user.click(within(renameDialog).getByRole('button', { name: 'Rename' }));
    expect(tauriApi.renameFile).toHaveBeenCalledWith('file-1', 'paper_v2.pdf');

    // Delete requires explicit confirmation
    await user.click(within(inspector).getByRole('button', { name: 'Delete' }));
    const deleteDialog = screen.getByRole('dialog', { name: 'Delete File' });
    expect(tauriApi.deleteFile).not.toHaveBeenCalled();
    await user.click(within(deleteDialog).getByRole('button', { name: 'Confirm Move to Trash' }));
    expect(tauriApi.deleteFile).toHaveBeenCalledWith('file-1', false, true);
  }, 15000);

  it('queries SQLite FTS5 search from Ctrl+K and selects the hit on Enter', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = screen.getByRole('dialog', { name: 'Global search' });
    const input = within(dialog).getByLabelText('Command palette search');
    await user.type(input, 'pilot');

    expect(await within(dialog).findByText('paper.pdf')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /paper\.pdf/i })).toBeInTheDocument();
    const inspector = screen.getByRole('complementary', { name: 'Inspector' });
    expect(await within(inspector).findByText('/projects/ai/paper.pdf')).toBeInTheDocument();
  }, 15000);
});
