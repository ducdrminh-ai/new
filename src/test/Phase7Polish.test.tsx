import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import mammoth from 'mammoth';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { getPreviewCacheSnapshot } from '@/lib/previewCache';
import * as tauriApi from '@/lib/tauri';
import type { FileRecord } from '@/types/file';
import { EMPTY_INDEXING_OVERVIEW } from '@/types/indexing';
import type { NoteSummary } from '@/types/note';
import { DEFAULT_PREFERENCES, type AppInfo } from '@/types/system';

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  Util: { transform: (_a: number[], b: number[]) => b },
  getDocument: vi.fn(),
}));

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: 'blob:mock-pdf-worker',
}));

vi.mock('mammoth', () => ({
  default: {
    convertToHtml: vi.fn(),
  },
}));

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
    listCollections: vi.fn(),
    listWorkspaces: vi.fn(),
    recordFileOpened: vi.fn(),
    readBinaryFile: vi.fn(),
    listPdfAnnotations: vi.fn(),
    listOpenTabs: vi.fn(),
    saveOpenTabs: vi.fn(),
    listNotes: vi.fn(),
    listNoteTags: vi.fn(),
    getNote: vi.fn(),
    getRuntimeDiagnostics: vi.fn(),
    optimizeDatabase: vi.fn(),
    subscribeToIndexingEvents: vi.fn(async () => () => {}),
  };
});

function makeFile(
  overrides: Partial<FileRecord> & { id: string; name: string; extension: string },
): FileRecord {
  const stem = overrides.name.includes('.')
    ? overrides.name.slice(0, overrides.name.lastIndexOf('.'))
    : overrides.name;
  return {
    directoryId: 'dir-1',
    path: `/projects/demo/${overrides.name}`,
    parentDir: '/projects/demo',
    stem,
    category: 'document',
    mimeType: 'application/octet-stream',
    sizeBytes: 1024,
    createdAt: '2026-12-01T10:00:00Z',
    modifiedAt: '2026-12-05T12:00:00Z',
    lastIndexedAt: '2026-12-06T01:00:00Z',
    contentHash: null,
    status: 'active',
    isFavorite: false,
    lastOpenedAt: null,
    ...overrides,
  };
}

const IMG_FILE = makeFile({
  id: 'f-img',
  name: 'diagram.png',
  extension: 'png',
  category: 'image',
  mimeType: 'image/png',
});

const DOCX_FILE = makeFile({
  id: 'f-docx',
  name: 'report.docx',
  extension: 'docx',
  category: 'document',
});

const DESKTOP_INFO: AppInfo = {
  name: 'FilePilot',
  version: '0.1.0',
  os: 'linux',
  arch: 'x86_64',
  dataDir: '/tmp/fp-phase7-test',
  dbStatus: 'ready',
  indexedDirectoriesCount: 1,
  indexedFilesCount: 2,
  missingFilesCount: 0,
  totalSizeBytes: 2048,
  runtime: 'tauri',
};

describe('Phase 7 Polish, Virtualization, Caching, Error Boundaries & Accessibility', () => {
  beforeAll(() => {
    if (typeof Range !== 'undefined') {
      Range.prototype.getClientRects = () =>
        ({
          length: 0,
          item: () => null,
          [Symbol.iterator]: function* () {},
        }) as DOMRectList;
      Range.prototype.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          bottom: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }

    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: () => 'blob:mock-image-url',
      });
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: () => {},
      });
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(tauriApi.getUiPreferences).mockResolvedValue(DEFAULT_PREFERENCES);
    vi.mocked(tauriApi.getAppInfo).mockResolvedValue(DESKTOP_INFO);
    vi.mocked(tauriApi.getIndexingOverview).mockResolvedValue(EMPTY_INDEXING_OVERVIEW);
    vi.mocked(tauriApi.getHomeDashboard).mockResolvedValue({
      recentlyOpened: [],
      favorites: [],
      recentlyModified: [IMG_FILE, DOCX_FILE],
      frequentWorkspaces: [],
    });
    vi.mocked(tauriApi.listCollections).mockResolvedValue([]);
    vi.mocked(tauriApi.listWorkspaces).mockResolvedValue([]);
    vi.mocked(tauriApi.listOpenTabs).mockResolvedValue([]);
    vi.mocked(tauriApi.saveOpenTabs).mockImplementation(async (tabs) => tabs);
    vi.mocked(tauriApi.recordFileOpened).mockResolvedValue(undefined);
    vi.mocked(tauriApi.listPdfAnnotations).mockResolvedValue([]);
    vi.mocked(tauriApi.listNoteTags).mockResolvedValue([]);
    vi.mocked(tauriApi.listNotes).mockResolvedValue([]);
    vi.mocked(tauriApi.getNote).mockResolvedValue(null);

    vi.mocked(tauriApi.listFiles).mockResolvedValue({
      items: [IMG_FILE, DOCX_FILE],
      total: 2,
      hasMore: false,
    });
    vi.mocked(tauriApi.getFileDetail).mockImplementation(async (id: string) => ({
      file: id === DOCX_FILE.id ? DOCX_FILE : IMG_FILE,
      collections: [],
      workspaces: [],
      noteCount: 0,
      tags: [],
    }));
    vi.mocked(tauriApi.readBinaryFile).mockImplementation(async (id: string) => ({
      fileId: id,
      name: id === DOCX_FILE.id ? DOCX_FILE.name : IMG_FILE.name,
      path: id === DOCX_FILE.id ? DOCX_FILE.path : IMG_FILE.path,
      extension: id === DOCX_FILE.id ? 'docx' : 'png',
      mimeType: id === IMG_FILE.id ? 'image/png' : null,
      sizeBytes: 64,
      modifiedAt: '2026-12-05T12:00:00Z',
      dataBase64: btoa('mock-binary-content'),
    }));
    vi.mocked(mammoth.convertToHtml).mockResolvedValue({
      value: '<h1>Cached Doc</h1><p>Body text</p>',
      messages: [],
    });
    vi.mocked(tauriApi.getRuntimeDiagnostics).mockResolvedValue({
      dbPageCount: 42,
      dbPageSizeBytes: 4096,
      dbSizeBytes: 172032,
      dbFreelistPages: 2,
      sqliteCacheKib: -16384,
      journalMode: 'wal',
    });
    vi.mocked(tauriApi.optimizeDatabase).mockResolvedValue({
      dbPageCount: 40,
      dbPageSizeBytes: 4096,
      dbSizeBytes: 163840,
      dbFreelistPages: 0,
      sqliteCacheKib: -16384,
      journalMode: 'wal',
    });
  });

  it('virtualizes Library grid view with 600 items, loads next page via offset, and supports Home/End keyboard navigation', async () => {
    const manyFiles = Array.from({ length: 600 }, (_, i) =>
      makeFile({
        id: `file-${i}`,
        name: `doc_${String(i).padStart(3, '0')}.txt`,
        extension: 'txt',
      }),
    );

    vi.mocked(tauriApi.listFiles).mockImplementation(async (query) => {
      const offset = query?.offset ?? 0;
      const limit = query?.limit ?? 500;
      const slice = manyFiles.slice(offset, offset + limit);
      return {
        items: slice,
        total: manyFiles.length,
        hasMore: offset + slice.length < manyFiles.length,
      };
    });

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    await user.keyboard('{Control>}2{/Control}');
    expect(await screen.findByText('doc_000.txt')).toBeInTheDocument();

    // Switch to Grid View
    await user.click(screen.getByRole('button', { name: 'Grid view' }));
    const grid = await screen.findByRole('grid', { name: 'Files grid' });
    const renderedCells = within(grid).getAllByRole('gridcell');
    expect(renderedCells.length).toBeLessThan(80);

    // Home/End keyboard navigation selects first/last loaded items
    const container = grid.closest('[data-view-mode="grid"]') as HTMLElement;
    container.focus();
    fireEvent.keyDown(container, { key: 'End' });
    await waitFor(() => {
      expect(tauriApi.getFileDetail).toHaveBeenCalledWith('file-499');
    });

    fireEvent.keyDown(container, { key: 'Home' });
    await waitFor(() => {
      expect(tauriApi.getFileDetail).toHaveBeenCalledWith('file-0');
    });

    // Pagination Load More button loads the remaining 100 items
    const loadMoreBtn = screen.getByRole('button', { name: /Load more files \(showing 500 of 600\)/i });
    await user.click(loadMoreBtn);
    await waitFor(() => {
      expect(tauriApi.listFiles).toHaveBeenCalledWith(expect.objectContaining({ offset: 500 }));
      expect(screen.queryByRole('button', { name: /Load more files/i })).not.toBeInTheDocument();
    });
  }, 20000);

  it('virtualizes Notes list with 250 notes and supports ArrowDown/End/Home navigation', async () => {
    const manyNotes: NoteSummary[] = Array.from({ length: 250 }, (_, i) => ({
      id: `note-${i}`,
      title: `Research Note ${i}`,
      excerpt: `Summary line ${i}`,
      workspaceId: null,
      workspaceName: null,
      isPinned: false,
      isFavorite: false,
      tags: [],
      fileLinkCount: 0,
      linkedFiles: [],
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-05T10:00:00Z',
    }));

    vi.mocked(tauriApi.listNotes).mockResolvedValue(manyNotes);
    vi.mocked(tauriApi.getNote).mockImplementation(async (id: string) => ({
      id,
      title: `Research Note ${id.replace('note-', '')}`,
      contentMd: '',
      workspaceId: null,
      workspaceName: null,
      isPinned: false,
      isFavorite: false,
      tags: [],
      linkedFiles: [],
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-05T10:00:00Z',
    }));

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    await user.keyboard('{Control>}5{/Control}');
    const listbox = await screen.findByRole('listbox', { name: 'Notes list' });
    const renderedOptions = within(listbox).getAllByRole('option');
    expect(renderedOptions.length).toBeLessThan(50);

    const navContainer = screen.getByLabelText('Notes navigation');
    fireEvent.keyDown(navContainer, { key: 'ArrowDown' });
    await waitFor(() => {
      expect(tauriApi.getNote).toHaveBeenCalledWith('note-1');
    });

    fireEvent.keyDown(navContainer, { key: 'End' });
    await waitFor(() => {
      expect(tauriApi.getNote).toHaveBeenCalledWith('note-249');
    });

    fireEvent.keyDown(navContainer, { key: 'Home' });
    await waitFor(() => {
      expect(tauriApi.getNote).toHaveBeenCalledWith('note-0');
    });
  }, 20000);

  it('serves cached Image/DOCX previews on reopen and resets preview cache + optimizes SQLite from Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const main = screen.getByRole('main');
    await user.keyboard('{Control>}2{/Control}');
    await user.dblClick(await within(main).findByText('diagram.png'));
    expect(await screen.findByAltText('diagram.png')).toBeInTheDocument();
    expect(tauriApi.readBinaryFile).toHaveBeenCalledTimes(1);

    // Close and reopen diagram.png -> served from binaryPreviewCache without second IPC read
    await user.click(screen.getByRole('button', { name: 'Close diagram.png' }));
    await user.dblClick(await within(main).findByText('diagram.png'));
    expect(await screen.findByAltText('diagram.png')).toBeInTheDocument();
    expect(tauriApi.readBinaryFile).toHaveBeenCalledTimes(1);

    // Open report.docx -> mammoth runs once; close and reopen -> served from docxHtmlCache
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    await user.dblClick(await within(main).findByText('report.docx'));
    expect(await screen.findByText('Cached Doc')).toBeInTheDocument();
    expect(mammoth.convertToHtml).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Close report.docx' }));
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    await user.dblClick(await within(main).findByText('report.docx'));
    expect(await screen.findByText('Cached Doc')).toBeInTheDocument();
    expect(mammoth.convertToHtml).toHaveBeenCalledTimes(1);

    expect(getPreviewCacheSnapshot().entries).toBeGreaterThanOrEqual(2);

    // Navigate to Settings via Ctrl+, and clear cache + optimize SQLite
    await user.keyboard('{Control>},{/Control}');
    expect(await screen.findByText('Performance & Memory')).toBeInTheDocument();
    expect(await screen.findByText(/42 pages \(2 free\)/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear Preview Cache' }));
    await waitFor(() => {
      expect(getPreviewCacheSnapshot().entries).toBe(0);
    });

    await user.click(screen.getByRole('button', { name: 'Optimize SQLite Index' }));
    expect(tauriApi.optimizeDatabase).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/40 pages \(0 free\)/)).toBeInTheDocument();
  }, 20000);

  it('isolates rendering errors in ErrorBoundary with Retry and resetKey auto-recovery', async () => {
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function FlakyViewer() {
      if (shouldThrow) {
        throw new Error('Corrupt document stream');
      }
      return <div>Recovered Viewer Content</div>;
    }

    const user = userEvent.setup();
    const { rerender } = render(
      <ErrorBoundary scope="Document Viewer" resetKey="tab-1">
        <FlakyViewer />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Document Viewer encountered an error')).toBeInTheDocument();
    expect(within(alert).getByText('Corrupt document stream')).toBeInTheDocument();

    // Retry recovery
    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByText('Recovered Viewer Content')).toBeInTheDocument();

    // Automatic reset when resetKey changes
    shouldThrow = true;
    rerender(
      <ErrorBoundary scope="Document Viewer" resetKey="tab-2">
        <FlakyViewer />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    shouldThrow = false;
    rerender(
      <ErrorBoundary scope="Document Viewer" resetKey="tab-3">
        <FlakyViewer />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Recovered Viewer Content')).toBeInTheDocument();

    consoleErr.mockRestore();
  });

  it('supports global shortcuts modal, view-mode shortcut, context-menu arrow nav, and ARIA combobox landmarks', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    // Accessibility landmarks: skip link, main#main-content, polite live status region
    const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');

    // Open Keyboard Shortcuts modal via Ctrl+/ and close on Escape
    await user.keyboard('{Control>}/{/Control}');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();

    // Reopen via '?' key when not focused in an editable input
    await user.keyboard('?');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close keyboard shortcuts' }));
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();

    // Switch to All Files with Ctrl+2 and toggle view mode with Ctrl+Shift+L
    await user.keyboard('{Control>}2{/Control}');
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard('{Control>}{Shift>}l{/Shift}{/Control}');
    expect(screen.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard('{Control>}{Shift>}l{/Shift}{/Control}');

    // Open FileContextMenu and verify keyboard navigation across menuitems
    await user.click(await screen.findByRole('button', { name: 'Actions for diagram.png' }));
    const menu = screen.getByRole('menu', { name: 'Actions for diagram.png' });
    const menuItems = within(menu).getAllByRole('menuitem');
    expect(document.activeElement).toBe(menuItems[0]);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(menuItems[1]);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(menuItems[menuItems.length - 1]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(menuItems[0]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Verify CommandPalette combobox ARIA attributes
    await user.keyboard('{Control>}k{/Control}');
    const combobox = screen.getByRole('combobox', { name: 'Command palette search' });
    expect(combobox).toHaveAttribute('aria-expanded', 'true');
    expect(combobox).toHaveAttribute('aria-controls', 'command-palette-listbox');
    expect(combobox.getAttribute('aria-activedescendant')).toMatch(/^cmd-opt-/);
  }, 20000);
});
