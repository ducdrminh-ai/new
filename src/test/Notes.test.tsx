import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as pdfjs from 'pdfjs-dist';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import * as tauriApi from '@/lib/tauri';
import type { FileRecord } from '@/types/file';
import { EMPTY_INDEXING_OVERVIEW } from '@/types/indexing';
import type {
  CreateNoteInput,
  NoteFileLink,
  NoteListQuery,
  NoteRecord,
  NoteSummary,
  UpdateNoteInput,
} from '@/types/note';
import type { WorkspaceSummary } from '@/types/organization';
import { DEFAULT_PREFERENCES, type AppInfo } from '@/types/system';
import type { PdfAnnotationRecord } from '@/types/viewer';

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
    convertToHtml: vi.fn().mockResolvedValue({ value: '<p>Mock</p>', messages: [] }),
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
    getWorkspaceDetail: vi.fn(),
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
    searchGlobal: vi.fn(),
    listNotes: vi.fn(),
    listFileNotes: vi.fn(),
    getNote: vi.fn(),
    createNote: vi.fn(),
    updateNote: vi.fn(),
    deleteNote: vi.fn(),
    toggleNoteFavorite: vi.fn(),
    linkNoteToFile: vi.fn(),
    unlinkNoteFromFile: vi.fn(),
    listNoteTags: vi.fn(),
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

const PDF_FILE = makeFile({
  id: 'f-pdf',
  name: 'paper.pdf',
  extension: 'pdf',
  category: 'document',
});

const CODE_FILE = makeFile({
  id: 'f-py',
  name: 'train.py',
  extension: 'py',
  category: 'code',
});

const WORKSPACE_ALPHA: WorkspaceSummary = {
  id: 'ws-alpha',
  name: 'ML Research',
  description: 'Experiments and paper reading notes',
  icon: 'folder-kanban',
  sortOrder: 0,
  fileCount: 2,
  pinnedCount: 1,
  noteCount: 0,
  lastOpenedAt: '2026-12-06T01:00:00Z',
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-06T01:00:00Z',
};

const DESKTOP_INFO: AppInfo = {
  name: 'FilePilot',
  version: '0.1.0',
  os: 'linux',
  arch: 'x86_64',
  dataDir: '/tmp/fp-notes-test',
  dbStatus: 'ready',
  indexedDirectoriesCount: 1,
  indexedFilesCount: 2,
  missingFilesCount: 0,
  totalSizeBytes: 2048,
  runtime: 'tauri',
};

function toSummary(note: NoteRecord): NoteSummary {
  const plain = note.contentMd.replace(/[#>*`[\]()_-]/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    id: note.id,
    title: note.title,
    excerpt: plain.slice(0, 120),
    workspaceId: note.workspaceId,
    workspaceName: note.workspaceName,
    isPinned: note.isPinned,
    isFavorite: note.isFavorite,
    tags: [...note.tags],
    fileLinkCount: note.linkedFiles.length,
    linkedFiles: note.linkedFiles,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
}

describe('Phase 6 Note-Taking System', () => {
  let noteStore: NoteRecord[] = [];
  let annotationStore: PdfAnnotationRecord[] = [];
  let nextSeq = 1;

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
  });

  beforeEach(() => {
    vi.clearAllMocks();
    nextSeq = 1;
    annotationStore = [];
    noteStore = [
      {
        id: 'note-detached',
        title: 'Detached Archive Reference',
        contentMd: '# Old Paper Summary\n<script>window.__noteXss = true</script>\nKey findings.',
        workspaceId: null,
        workspaceName: null,
        isPinned: false,
        isFavorite: false,
        tags: ['archive'],
        linkedFiles: [
          {
            id: 'rel-detached-1',
            noteId: 'note-detached',
            fileId: null,
            filePathSnapshot: '/archive/deleted_paper.pdf',
            fileNameSnapshot: 'deleted_paper.pdf',
            pdfPage: 4,
            fileStatus: 'missing',
            createdAt: '2026-12-02T10:00:00Z',
          },
        ],
        createdAt: '2026-12-02T10:00:00Z',
        updatedAt: '2026-12-02T10:00:00Z',
      },
      {
        id: 'note-searchable',
        title: 'Transformer Scaling Laws',
        contentMd: 'Compute-optimal training curves and chinchilla ratios.',
        workspaceId: WORKSPACE_ALPHA.id,
        workspaceName: WORKSPACE_ALPHA.name,
        isPinned: false,
        isFavorite: false,
        tags: ['ml'],
        linkedFiles: [],
        createdAt: '2026-12-03T10:00:00Z',
        updatedAt: '2026-12-03T10:00:00Z',
      },
    ];

    vi.mocked(tauriApi.getUiPreferences).mockResolvedValue(DEFAULT_PREFERENCES);
    vi.mocked(tauriApi.getAppInfo).mockResolvedValue(DESKTOP_INFO);
    vi.mocked(tauriApi.getIndexingOverview).mockResolvedValue(EMPTY_INDEXING_OVERVIEW);
    vi.mocked(tauriApi.getHomeDashboard).mockResolvedValue({
      recentlyOpened: [],
      favorites: [],
      recentlyModified: [PDF_FILE, CODE_FILE],
      frequentWorkspaces: [WORKSPACE_ALPHA],
    });
    vi.mocked(tauriApi.listCollections).mockResolvedValue([]);
    vi.mocked(tauriApi.listWorkspaces).mockResolvedValue([WORKSPACE_ALPHA]);
    vi.mocked(tauriApi.getWorkspaceDetail).mockResolvedValue({
      workspace: WORKSPACE_ALPHA,
      files: [
        {
          file: PDF_FILE,
          isPinned: true,
          sortOrder: 0,
          addedAt: '2026-12-04T10:00:00Z',
        },
      ],
      collections: [],
      recentActivity: [],
    });
    vi.mocked(tauriApi.listOpenTabs).mockResolvedValue([]);
    vi.mocked(tauriApi.saveOpenTabs).mockImplementation(async (tabs) => tabs);
    vi.mocked(tauriApi.recordFileOpened).mockResolvedValue(undefined);
    vi.mocked(tauriApi.listFiles).mockResolvedValue({
      items: [PDF_FILE, CODE_FILE],
      total: 2,
      hasMore: false,
    });
    vi.mocked(tauriApi.getFileDetail).mockImplementation(async (id: string) => {
      const file = id === CODE_FILE.id ? CODE_FILE : PDF_FILE;
      return {
        file,
        collections: [],
        workspaces: [WORKSPACE_ALPHA],
        noteCount: noteStore.filter((n) => n.linkedFiles.some((l) => l.fileId === file.id)).length,
        tags: [],
      };
    });
    vi.mocked(tauriApi.readBinaryFile).mockResolvedValue({
      fileId: PDF_FILE.id,
      name: PDF_FILE.name,
      path: PDF_FILE.path,
      extension: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 64,
      modifiedAt: PDF_FILE.modifiedAt,
      dataBase64: btoa('mock-pdf-bytes'),
    });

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

    vi.mocked(tauriApi.listPdfAnnotations).mockImplementation(async (fileId: string) =>
      annotationStore.filter((ann) => ann.fileId === fileId),
    );
    vi.mocked(tauriApi.createPdfAnnotation).mockImplementation(async (input) => {
      const record: PdfAnnotationRecord = {
        id: `ann-${nextSeq++}`,
        fileId: input.fileId,
        pageNumber: input.pageNumber,
        annotationType: input.annotationType,
        label: input.label ?? '',
        color: input.color ?? '#5B8DEF',
        rectsJson: '[]',
        noteId: input.noteId ?? null,
        createdAt: '2026-12-06T03:10:00Z',
        updatedAt: '2026-12-06T03:10:00Z',
      };
      annotationStore = [record, ...annotationStore];
      return record;
    });

    vi.mocked(tauriApi.listNotes).mockImplementation(async (query?: NoteListQuery) => {
      let rows = [...noteStore];
      if (query?.filter === 'personal') {
        rows = rows.filter((n) => n.linkedFiles.length === 0);
      } else if (query?.filter === 'file-linked') {
        rows = rows.filter((n) => n.linkedFiles.length > 0);
      } else if (query?.filter === 'favorites') {
        rows = rows.filter((n) => n.isFavorite);
      }
      if (query?.tag) {
        const tag = query.tag.toLowerCase();
        rows = rows.filter((n) => n.tags.some((t) => t.toLowerCase() === tag));
      }
      if (query?.workspaceId) {
        rows = rows.filter((n) => n.workspaceId === query.workspaceId);
      }
      if (query?.fileId) {
        rows = rows.filter((n) =>
          n.linkedFiles.some(
            (l) =>
              l.fileId === query.fileId &&
              (query.pdfPage === undefined || l.pdfPage === query.pdfPage),
          ),
        );
      }
      if (query?.search && query.search.trim().length > 0) {
        const q = query.search.trim().toLowerCase();
        rows = rows.filter(
          (n) =>
            n.title.toLowerCase().includes(q) ||
            n.contentMd.toLowerCase().includes(q) ||
            n.tags.some((t) => t.toLowerCase().includes(q)),
        );
      }
      return rows.map(toSummary);
    });

    vi.mocked(tauriApi.listFileNotes).mockImplementation(async (fileId: string, pdfPage?: number) =>
      noteStore
        .filter((n) =>
          n.linkedFiles.some(
            (l) =>
              l.fileId === fileId && (pdfPage === undefined || l.pdfPage === pdfPage),
          ),
        )
        .map(toSummary),
    );

    vi.mocked(tauriApi.getNote).mockImplementation(async (id: string) => {
      const found = noteStore.find((n) => n.id === id);
      return found ? { ...found, tags: [...found.tags], linkedFiles: [...found.linkedFiles] } : null;
    });

    vi.mocked(tauriApi.createNote).mockImplementation(async (input: CreateNoteInput) => {
      const id = `note-${nextSeq++}`;
      const ts = `2026-12-06T03:20:0${Math.min(nextSeq, 9)}Z`;
      const linkedFiles: NoteFileLink[] = [];
      if (input.fileId) {
        const target = input.fileId === CODE_FILE.id ? CODE_FILE : PDF_FILE;
        linkedFiles.push({
          id: `rel-${nextSeq++}`,
          noteId: id,
          fileId: target.id,
          filePathSnapshot: target.path,
          fileNameSnapshot: target.name,
          pdfPage: input.pdfPage ?? null,
          fileStatus: target.status,
          createdAt: ts,
        });
      }
      const created: NoteRecord = {
        id,
        title: input.title ?? 'Untitled Note',
        contentMd: input.contentMd ?? '',
        workspaceId: input.workspaceId ?? null,
        workspaceName: input.workspaceId === WORKSPACE_ALPHA.id ? WORKSPACE_ALPHA.name : null,
        isPinned: input.isPinned ?? false,
        isFavorite: false,
        tags: input.tags ?? [],
        linkedFiles,
        createdAt: ts,
        updatedAt: ts,
      };
      noteStore = [created, ...noteStore];
      return created;
    });

    vi.mocked(tauriApi.updateNote).mockImplementation(async (input: UpdateNoteInput) => {
      const existing = noteStore.find((n) => n.id === input.id);
      if (!existing) throw new Error('Note not found');
      const nextWorkspaceId = input.clearWorkspace
        ? null
        : input.workspaceId !== undefined
          ? input.workspaceId
          : existing.workspaceId;
      const updated: NoteRecord = {
        ...existing,
        title: input.title ?? existing.title,
        contentMd: input.contentMd ?? existing.contentMd,
        workspaceId: nextWorkspaceId,
        workspaceName: nextWorkspaceId === WORKSPACE_ALPHA.id ? WORKSPACE_ALPHA.name : null,
        isPinned: input.isPinned ?? existing.isPinned,
        tags: input.tags ?? existing.tags,
        updatedAt: '2026-12-06T03:25:00Z',
      };
      noteStore = noteStore.map((n) => (n.id === input.id ? updated : n));
      return updated;
    });

    vi.mocked(tauriApi.deleteNote).mockImplementation(async (id: string) => {
      noteStore = noteStore.filter((n) => n.id !== id);
    });

    vi.mocked(tauriApi.toggleNoteFavorite).mockImplementation(async (id: string) => {
      let nextFav = false;
      noteStore = noteStore.map((n) => {
        if (n.id !== id) return n;
        nextFav = !n.isFavorite;
        return { ...n, isFavorite: nextFav };
      });
      return nextFav;
    });

    vi.mocked(tauriApi.listNoteTags).mockImplementation(async () => {
      const tags = new Set<string>();
      for (const n of noteStore) {
        for (const t of n.tags) tags.add(t);
      }
      return Array.from(tags).sort();
    });

    vi.mocked(tauriApi.searchGlobal).mockImplementation(async (query) => {
      const q = query.query.trim().toLowerCase();
      const matchingNotes = noteStore
        .filter((n) => n.title.toLowerCase().includes(q) || n.contentMd.toLowerCase().includes(q))
        .map((n) => ({
          id: n.id,
          title: n.title,
          snippet: n.contentMd.slice(0, 80),
          updatedAt: n.updatedAt,
        }));
      return {
        files: [],
        notes: matchingNotes,
        totalFiles: 0,
        totalNotes: matchingNotes.length,
        tookMs: 3,
      };
    });
  });

  it('supports personal note CRUD, DOMPurify XSS preview stripping, tags, pin/favorite, filters, search, and confirmed delete', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    // Navigate to Notes workspace via Sidebar
    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: 'All Notes' }));

    // Verify detached file snapshot note preserves snapshot filename + (detached) indicator
    expect(await screen.findByText('Detached Archive Reference')).toBeInTheDocument();
    await user.click(screen.getByText('Detached Archive Reference'));
    const detachedMatches = await screen.findAllByText('deleted_paper.pdf');
    expect(detachedMatches.length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText('(detached)')).toBeInTheDocument();

    // Preview mode renders sanitized Markdown with <script> stripped
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    const previewArticle = await screen.findByLabelText('Preview for Detached Archive Reference');
    expect(within(previewArticle).getByRole('heading', { name: 'Old Paper Summary' })).toBeInTheDocument();
    expect(previewArticle.querySelector('script')).toBeNull();

    // Create a brand new personal note
    await user.click(screen.getByRole('button', { name: /new note/i }));
    const titleInput = await screen.findByLabelText('Note title');
    await user.clear(titleInput);
    await user.type(titleInput, 'Architecture Decisions');

    // Manual save via Save button updates noteStore
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(tauriApi.updateNote).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Architecture Decisions' }),
      );
    });

    // Add and remove #tag
    const tagInput = screen.getByLabelText('Add note tag');
    await user.type(tagInput, '#architecture{enter}');
    expect(await screen.findByText('#architecture')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove tag architecture' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Remove tag architecture' })).not.toBeInTheDocument();
    });

    // Re-add #plan tag, toggle Pin and Favorite
    await user.type(screen.getByLabelText('Add note tag'), 'plan{enter}');
    expect(await screen.findByText('#plan')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pin note' }));
    await user.click(screen.getByRole('button', { name: 'Favorite note' }));
    await waitFor(() => {
      expect(tauriApi.toggleNoteFavorite).toHaveBeenCalled();
    });

    // Switch filter tabs: Personal -> File-Linked -> Favorites
    await user.click(screen.getByRole('tab', { name: 'Personal' }));
    expect(await screen.findByText('Architecture Decisions')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'File-Linked' }));
    expect(await screen.findByText('Detached Archive Reference')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Favorites' }));
    expect(await screen.findByText('Architecture Decisions')).toBeInTheDocument();

    // FTS5 search filters notes cleanly
    const searchInput = screen.getByPlaceholderText(/search notes/i);
    await user.type(searchInput, 'Architecture');
    await waitFor(() => {
      expect(tauriApi.listNotes).toHaveBeenCalledWith(
        expect.objectContaining({ filter: 'favorites', search: 'Architecture' }),
      );
    });

    // Delete with explicit inline confirmation
    await user.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(screen.getByText(/linked files on disk stay untouched/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => {
      expect(tauriApi.deleteNote).toHaveBeenCalled();
    });
  }, 20000);

  it('creates PDF page-linked notes side-by-side and jumps back to the anchored PDF page', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: 'All Files' }));
    await user.dblClick(await screen.findByText('paper.pdf'));

    expect(await screen.findByText('/ 2')).toBeInTheDocument();

    // Navigate to page 2 via in-PDF search
    await user.type(screen.getByLabelText('Search inside PDF'), 'YOLO');
    await waitFor(() => {
      expect(screen.getByLabelText('PDF page number')).toHaveValue('2');
    });

    // Click Page Note button on PdfViewer toolbar
    await user.click(screen.getByRole('button', { name: 'Page Note' }));

    await waitFor(() => {
      expect(tauriApi.createNote).toHaveBeenCalledWith(
        expect.objectContaining({
          fileId: PDF_FILE.id,
          pdfPage: 2,
        }),
      );
      expect(tauriApi.createPdfAnnotation).toHaveBeenCalledWith(
        expect.objectContaining({
          fileId: PDF_FILE.id,
          pageNumber: 2,
          annotationType: 'note_anchor',
        }),
      );
    });

    const notesDrawer = await screen.findByRole('complementary', { name: /viewer notes panel/i });
    expect(await within(notesDrawer).findByRole('button', { name: 'p. 2' })).toBeInTheDocument();

    // Jump PDF back to page 1
    const pdfSearch = screen.getByLabelText('Search inside PDF');
    await user.clear(pdfSearch);
    await user.type(pdfSearch, 'Introduction');
    await waitFor(() => {
      expect(screen.getByLabelText('PDF page number')).toHaveValue('1');
    });

    // Click p. 2 jump chip in ViewerNotesPanel -> PDF jumps back to page 2
    await user.click(within(notesDrawer).getByRole('button', { name: 'p. 2' }));
    await waitFor(() => {
      expect(screen.getByLabelText('PDF page number')).toHaveValue('2');
    });
  }, 20000);

  it('surfaces NoteSearchHit results in Ctrl+K Command Palette and creates Project Notes from WorkspacesView', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    // Open Command Palette via Ctrl+K
    await user.keyboard('{Control>}k{/Control}');
    const dialog = screen.getByRole('dialog', { name: 'Global search' });
    const searchInput = within(dialog).getByLabelText('Command palette search');
    await user.type(searchInput, 'Scaling');

    expect(await within(dialog).findByText('Transformer Scaling Laws')).toBeInTheDocument();
    expect(within(dialog).getByText('Note')).toBeInTheDocument();

    // Select note hit with Enter -> opens NotesView with that note loaded
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.getByLabelText('Note title')).toHaveValue('Transformer Scaling Laws');
    });

    // Open Workspace view and create a Project Note
    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /ML Research/ }));

    expect(await screen.findByText('Project Notes')).toBeInTheDocument();
    expect(await screen.findByText('Transformer Scaling Laws')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New Note' }));
    await waitFor(() => {
      expect(tauriApi.createNote).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WORKSPACE_ALPHA.id,
          title: 'ML Research Notes',
        }),
      );
      expect(screen.getByLabelText('Note title')).toHaveValue('ML Research Notes');
    });
  }, 20000);
});
