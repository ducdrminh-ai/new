import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import mammoth from 'mammoth';
import * as pdfjs from 'pdfjs-dist';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import * as tauriApi from '@/lib/tauri';
import type { FileRecord } from '@/types/file';
import { EMPTY_INDEXING_OVERVIEW } from '@/types/indexing';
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
    openFileExternal: vi.fn(),
    revealInFolder: vi.fn(),
    readTextFile: vi.fn(),
    saveTextFile: vi.fn(),
    readBinaryFile: vi.fn(),
    listPdfAnnotations: vi.fn(),
    createPdfAnnotation: vi.fn(),
    deletePdfAnnotation: vi.fn(),
    listOpenTabs: vi.fn(),
    saveOpenTabs: vi.fn(),
    subscribeToIndexingEvents: vi.fn(async () => () => {}),
  };
});

function makeFile(overrides: Partial<FileRecord> & { id: string; name: string; extension: string }): FileRecord {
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

const MD_FILE = makeFile({ id: 'f-md', name: 'README.md', extension: 'md', category: 'document' });
const PDF_FILE = makeFile({ id: 'f-pdf', name: 'paper.pdf', extension: 'pdf', category: 'document' });
const CODE_FILE = makeFile({ id: 'f-py', name: 'train.py', extension: 'py', category: 'code' });
const IMG_FILE = makeFile({
  id: 'f-img',
  name: 'diagram.png',
  extension: 'png',
  category: 'image',
  mimeType: 'image/png',
});
const CSV_FILE = makeFile({ id: 'f-csv', name: 'results.csv', extension: 'csv', category: 'document' });
const DOCX_FILE = makeFile({ id: 'f-docx', name: 'report.docx', extension: 'docx', category: 'document' });
const BIN_FILE = makeFile({ id: 'f-bin', name: 'weights.pt', extension: 'pt', category: 'other' });

const ALL_FILES = [MD_FILE, PDF_FILE, CODE_FILE, IMG_FILE, CSV_FILE, DOCX_FILE, BIN_FILE];

const DESKTOP_INFO: AppInfo = {
  name: 'FilePilot',
  version: '0.1.0',
  os: 'linux',
  arch: 'x86_64',
  dataDir: '/tmp/fp-test',
  dbStatus: 'ready',
  indexedDirectoriesCount: 1,
  indexedFilesCount: ALL_FILES.length,
  missingFilesCount: 0,
  totalSizeBytes: 7168,
  runtime: 'tauri',
};

describe('Phase 5 Integrated Multi-Tab Viewers', () => {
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
      recentlyModified: ALL_FILES,
      frequentWorkspaces: [],
    });
    vi.mocked(tauriApi.listCollections).mockResolvedValue([]);
    vi.mocked(tauriApi.listWorkspaces).mockResolvedValue([]);
    vi.mocked(tauriApi.listOpenTabs).mockResolvedValue([]);
    vi.mocked(tauriApi.saveOpenTabs).mockImplementation(async (tabs) => tabs);
    vi.mocked(tauriApi.recordFileOpened).mockResolvedValue(undefined);
    vi.mocked(tauriApi.openFileExternal).mockResolvedValue(undefined);
    vi.mocked(tauriApi.revealInFolder).mockResolvedValue(undefined);
    vi.mocked(tauriApi.listPdfAnnotations).mockResolvedValue([]);

    vi.mocked(tauriApi.listFiles).mockResolvedValue({
      items: ALL_FILES,
      total: ALL_FILES.length,
      hasMore: false,
    });

    vi.mocked(tauriApi.getFileDetail).mockImplementation(async (id: string) => {
      const file = ALL_FILES.find((f) => f.id === id) ?? MD_FILE;
      return {
        file,
        collections: [],
        workspaces: [],
        noteCount: 0,
        tags: [],
      };
    });

    vi.mocked(tauriApi.readTextFile).mockImplementation(async (id: string) => {
      if (id === MD_FILE.id) {
        return {
          fileId: id,
          name: MD_FILE.name,
          path: MD_FILE.path,
          extension: 'md',
          sizeBytes: 128,
          modifiedAt: '2026-12-05T12:00:00Z',
          content: '# Architecture\nSafe summary.<script>window.__xss = true</script>',
        };
      }
      if (id === CODE_FILE.id) {
        return {
          fileId: id,
          name: CODE_FILE.name,
          path: CODE_FILE.path,
          extension: 'py',
          sizeBytes: 256,
          modifiedAt: '2026-12-05T12:00:00Z',
          content: 'def train_step(x):\n    return x * 2\n',
        };
      }
      return {
        fileId: id,
        name: CSV_FILE.name,
        path: CSV_FILE.path,
        extension: 'csv',
        sizeBytes: 200,
        modifiedAt: '2026-12-05T12:00:00Z',
        content: 'epoch,loss,model\n10,0.42,yolov8\n2,0.91,resnet\n',
      };
    });

    vi.mocked(tauriApi.saveTextFile).mockResolvedValue({
      fileId: MD_FILE.id,
      sizeBytes: 150,
      modifiedAt: '2026-12-06T03:00:00Z',
    });

    vi.mocked(tauriApi.readBinaryFile).mockImplementation(async (id: string) => ({
      fileId: id,
      name: id,
      path: `/projects/demo/${id}`,
      extension: id === PDF_FILE.id ? 'pdf' : id === DOCX_FILE.id ? 'docx' : 'png',
      mimeType: id === IMG_FILE.id ? 'image/png' : null,
      sizeBytes: 64,
      modifiedAt: '2026-12-05T12:00:00Z',
      dataBase64: btoa('mock-binary-content'),
    }));

    const fakePage = (pageNum: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
        scale,
        transform: [scale, 0, 0, -scale, 0, 800 * scale],
      }),
      render: () => ({
        promise: Promise.resolve(),
        cancel: () => {},
      }),
      getTextContent: async () => ({
        items: [
          {
            str: pageNum === 1 ? 'Introduction overview' : 'YOLO detection results',
            transform: [1, 0, 0, 1, 20, 700],
            width: 120,
          },
        ],
      }),
    });

    vi.mocked(pdfjs.getDocument).mockReturnValue({
      destroy: async () => {},
      promise: Promise.resolve({
        numPages: 2,
        getPage: async (n: number) => fakePage(n),
        cleanup: async () => {},
      }),
    } as unknown as ReturnType<typeof pdfjs.getDocument>);

    vi.mocked(mammoth.convertToHtml).mockResolvedValue({
      value: '<h1>Quarterly Report</h1><script>evil()</script><p>Verified DOCX content.</p>',
      messages: [{ type: 'warning', message: 'Unrecognized style' }],
    });

    vi.mocked(tauriApi.createPdfAnnotation).mockResolvedValue({
      id: 'ann-1',
      fileId: PDF_FILE.id,
      pageNumber: 2,
      annotationType: 'bookmark',
      label: 'Bookmark on page 2',
      color: '#5B8DEF',
      rectsJson: '[]',
      noteId: null,
      createdAt: '2026-12-06T03:00:00Z',
      updatedAt: '2026-12-06T03:00:00Z',
    });
  });

  async function openLibraryFile(user: ReturnType<typeof userEvent.setup>, fileName: string) {
    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: 'All Files' }));
    const fileNode = await screen.findByText(fileName);
    await user.dblClick(fileNode);
  }

  it('opens Markdown viewer with DOMPurify XSS sanitization, manual Save, and conflict handling', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    await openLibraryFile(user, 'README.md');

    const preview = await screen.findByLabelText('README.md preview');
    expect(within(preview).getByRole('heading', { name: 'Architecture' })).toBeInTheDocument();
    expect(preview.querySelector('script')).toBeNull();

    // Test conflict banner + Overwrite Disk Copy
    vi.mocked(tauriApi.saveTextFile).mockRejectedValueOnce(
      new Error('Conflict: File was modified outside FilePilot'),
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/modified externally/i);

    await user.click(screen.getByRole('button', { name: 'Overwrite Disk Copy' }));
    expect(tauriApi.saveTextFile).toHaveBeenLastCalledWith(
      'f-md',
      expect.stringContaining('Safe summary.'),
      null,
    );
  }, 15000);

  it('opens PDF viewer with navigation, zoom, search, and SQLite bookmark annotation', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    await openLibraryFile(user, 'paper.pdf');

    expect(await screen.findByText('/ 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('130%')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fit Width' }));
    expect(screen.getByText('Width')).toBeInTheDocument();

    // In-PDF search jumps to matching page 2
    await user.type(screen.getByLabelText('Search inside PDF'), 'YOLO');
    await waitFor(() => {
      expect(screen.getByLabelText('PDF page number')).toHaveValue('2');
    });

    // Save bookmark annotation
    vi.mocked(tauriApi.listPdfAnnotations).mockResolvedValueOnce([
      {
        id: 'ann-1',
        fileId: PDF_FILE.id,
        pageNumber: 2,
        annotationType: 'bookmark',
        label: 'Bookmark on page 2',
        color: '#5B8DEF',
        rectsJson: '[]',
        noteId: null,
        createdAt: '2026-12-06T03:00:00Z',
        updatedAt: '2026-12-06T03:00:00Z',
      },
    ]);
    await user.click(screen.getByRole('button', { name: 'Bookmark' }));
    expect(tauriApi.createPdfAnnotation).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: PDF_FILE.id,
        pageNumber: 2,
        annotationType: 'bookmark',
      }),
    );
    expect(await screen.findByText('Bookmark on page 2')).toBeInTheDocument();
  }, 15000);

  it('supports continuous multi-page vertical/horizontal scrolling, scroll-to-page sync, and smooth thumbnail navigation', async () => {
    const makeFivePageDoc = (pageNum: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
        scale,
        transform: [scale, 0, 0, -scale, 0, 800 * scale],
      }),
      render: () => ({
        promise: Promise.resolve(),
        cancel: () => {},
      }),
      getTextContent: async () => ({
        items: [
          {
            str: `Page ${pageNum} body`,
            transform: [1, 0, 0, 1, 20, 700],
            width: 100,
          },
        ],
      }),
    });

    vi.mocked(pdfjs.getDocument).mockReturnValue({
      destroy: async () => {},
      promise: Promise.resolve({
        numPages: 5,
        getPage: async (n: number) => makeFivePageDoc(n),
        cleanup: async () => {},
      }),
    } as unknown as ReturnType<typeof pdfjs.getDocument>);

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    await openLibraryFile(user, 'paper.pdf');
    expect(await screen.findByText('/ 5')).toBeInTheDocument();

    // Verify bounded flex/scroll hierarchy and non-clipping continuous viewport classes
    const mainEl = screen.getByRole('main');
    expect(mainEl).toHaveClass('min-h-0', 'min-w-0', 'flex-1', 'overflow-hidden');

    const viewport = screen.getByTestId('pdf-scroll-viewport');
    expect(viewport).toHaveClass(
      'flex-1',
      'min-h-0',
      'min-w-0',
      'overflow-y-auto',
      'overflow-x-auto',
      'overscroll-contain',
    );
    expect(viewport).not.toHaveClass('justify-center');

    // All 5 pages exist in a continuous vertical stack inside a w-fit min-w-full wrapper
    const pageEls = [1, 2, 3, 4, 5].map(
      (n) => viewport.querySelector(`[data-pdf-page="${n}"]`) as HTMLElement,
    );
    expect(pageEls.every(Boolean)).toBe(true);
    expect(pageEls[0].parentElement).toHaveClass('w-fit', 'min-w-full', 'flex-col', 'items-center');

    // Zoom in twice (115% -> 130% -> 145%) scales inline page width/height for horizontal scrolling
    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('145%')).toBeInTheDocument();
    expect(pageEls[0].style.width).toBe(`${Math.floor(600 * 1.45)}px`);
    expect(pageEls[0].style.height).toBe(`${Math.floor(800 * 1.45)}px`);

    // Simulate vertical scrolling to page 3 -> page input and left thumbnail highlight update
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 700,
      left: 200,
      right: 1000,
      width: 800,
      height: 600,
      x: 200,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect);

    pageEls.forEach((el, idx) => {
      const top = idx === 2 ? 120 : idx < 2 ? -1200 : 1200;
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        top,
        bottom: top + 800,
        left: 224,
        right: 1094,
        width: 870,
        height: 800,
        x: 224,
        y: top,
        toJSON: () => ({}),
      } as DOMRect);
    });

    fireEvent.scroll(viewport);
    expect(screen.getByLabelText('PDF page number')).toHaveValue('3');

    const pdfSidebar = screen.getByRole('complementary', { name: 'PDF pages and annotations' });
    const thumbPage3 = within(pdfSidebar).getByRole('button', { name: /Page 3/i });
    expect(thumbPage3).toHaveClass('border-[var(--accent)]');

    // Clicking Page 4 in sidebar smoothly scrolls viewport to page 4
    const scrollIntoViewMock = vi.fn();
    pageEls[3].scrollIntoView = scrollIntoViewMock;
    await user.click(within(pdfSidebar).getByRole('button', { name: /Page 4/i }));
    expect(screen.getByLabelText('PDF page number')).toHaveValue('4');
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
      inline: 'nearest',
    });
  }, 15000);

  it('opens Code viewer read-only by default, toggles Edit mode, and opens Image viewer with ObjectURL cleanup', async () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    await openLibraryFile(user, 'train.py');
    const codeRegion = await screen.findByLabelText('train.py code viewer');
    expect(codeRegion).toHaveAttribute('data-readonly', 'true');
    expect(screen.getByText('Read-Only')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enable Editing' }));
    expect(codeRegion).toHaveAttribute('data-readonly', 'false');
    expect(screen.getByText('Editing Enabled')).toBeInTheDocument();

    // Open Image viewer in another tab
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    await user.dblClick(await screen.findByText('diagram.png'));

    const img = await screen.findByAltText('diagram.png');
    expect(img).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Rotate clockwise' }));
    expect(screen.getByText(/Rotation: 90°/)).toBeInTheDocument();

    // Closing Image tab revokes ObjectURL
    await user.click(screen.getByRole('button', { name: 'Close diagram.png' }));
    expect(revokeSpy).toHaveBeenCalled();
  }, 15000);

  it('opens CSV virtualized table, DOCX sanitized preview, Unsupported fallback, and supports multi-tab close/reopen/split', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    // CSV viewer sort & filter
    await openLibraryFile(user, 'results.csv');
    expect(await screen.findByText('yolov8')).toBeInTheDocument();
    expect(screen.getByText('resnet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'epoch' }));
    const rows = screen.getAllByRole('row');
    expect(within(rows[0]).getByText('resnet')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Search CSV rows'), 'yolo');
    expect(screen.queryByText('resnet')).not.toBeInTheDocument();

    // DOCX sanitized preview
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    await user.dblClick(await screen.findByText('report.docx'));
    const docxPreview = await screen.findByLabelText('report.docx preview');
    expect(within(docxPreview).getByText('Verified DOCX content.')).toBeInTheDocument();
    expect(docxPreview.querySelector('script')).toBeNull();

    // Unsupported fallback
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    await user.dblClick(await screen.findByText('weights.pt'));
    expect(await screen.findByText(/Inline preview is not supported/i)).toBeInTheDocument();
    const viewer = screen.getByLabelText('Integrated document viewer');
    await user.click(within(viewer).getByRole('button', { name: 'Open Externally' }));
    expect(tauriApi.openFileExternal).toHaveBeenCalledWith('f-bin');

    // Toggle split view (shows 2 panes side-by-side)
    await user.click(screen.getByRole('button', { name: 'Split view' }));
    expect(screen.getAllByRole('tab').length).toBeGreaterThanOrEqual(2);

    // Close via Ctrl+W and reopen via Ctrl+Shift+T
    fireEvent.keyDown(window, { key: 'w', ctrlKey: true });
    expect(screen.queryByRole('tab', { name: /weights\.pt/i })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'T', ctrlKey: true, shiftKey: true });
    expect(await screen.findByRole('tab', { name: /weights\.pt/i })).toBeInTheDocument();
  }, 15000);
});
