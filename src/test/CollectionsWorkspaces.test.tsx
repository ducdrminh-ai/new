import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import * as tauriApi from '@/lib/tauri';
import type { FileDetail, FileRecord } from '@/types/file';
import { EMPTY_INDEXING_OVERVIEW } from '@/types/indexing';
import type {
  AddExternalFilesResult,
  CollectionDetail,
  CollectionSummary,
  WorkspaceDetail,
  WorkspaceSummary,
} from '@/types/organization';
import { DEFAULT_PREFERENCES, type AppInfo } from '@/types/system';

vi.mock('@/lib/tauri', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tauri')>();
  return {
    ...actual,
    isTauriRuntime: vi.fn(() => true),
    getAppInfo: vi.fn(),
    getUiPreferences: vi.fn(),
    saveUiPreferences: vi.fn(actual.saveUiPreferences),
    getIndexingOverview: vi.fn(),
    getHomeDashboard: vi.fn(),
    listFiles: vi.fn(),
    getFileDetail: vi.fn(),
    listCollections: vi.fn(),
    getCollectionDetail: vi.fn(),
    createCollection: vi.fn(),
    updateCollection: vi.fn(),
    deleteCollection: vi.fn(),
    addFilesToCollection: vi.fn(),
    addExternalFilesToCollection: vi.fn(),
    pickFilesDialog: vi.fn(),
    removeFileFromCollection: vi.fn(),
    reorderCollectionFiles: vi.fn(),
    listWorkspaces: vi.fn(),
    getWorkspaceDetail: vi.fn(),
    createWorkspace: vi.fn(),
    updateWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
    recordWorkspaceOpened: vi.fn(),
    addFilesToWorkspace: vi.fn(),
    removeFileFromWorkspace: vi.fn(),
    toggleWorkspaceFilePin: vi.fn(),
    linkCollectionToWorkspace: vi.fn(),
    unlinkCollectionFromWorkspace: vi.fn(),
    subscribeToIndexingEvents: vi.fn(async () => () => {}),
    subscribeToOsFileDrop: vi.fn(async () => () => {}),
  };
});

const SAMPLE_FILE: FileRecord = {
  id: 'file-1',
  directoryId: 'dir-1',
  path: '/projects/ai/train.py',
  parentDir: '/projects/ai',
  name: 'train.py',
  stem: 'train',
  extension: 'py',
  category: 'code',
  mimeType: 'text/x-python',
  sizeBytes: 2048,
  createdAt: '2026-12-01T10:00:00Z',
  modifiedAt: '2026-12-05T12:00:00Z',
  lastIndexedAt: '2026-12-06T01:00:00Z',
  contentHash: null,
  status: 'active',
  isFavorite: false,
  lastOpenedAt: null,
};

function makeExternalFileRecord(path: string, idx: number): FileRecord {
  const parts = path.split('/');
  const name = parts[parts.length - 1] || `file_${idx}`;
  const parentDir = parts.slice(0, -1).join('/') || '/';
  const dotIdx = name.lastIndexOf('.');
  const extension = dotIdx > 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
  const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  return {
    id: `ext-${idx}-${name}`,
    directoryId: null,
    path,
    parentDir,
    name,
    stem,
    extension,
    category: extension === 'xlsx' || extension === 'pdf' ? 'document' : 'other',
    mimeType: null,
    sizeBytes: 4096,
    createdAt: '2026-12-06T00:00:00Z',
    modifiedAt: '2026-12-06T00:00:00Z',
    lastIndexedAt: '2026-12-06T00:00:00Z',
    contentHash: null,
    status: 'active',
    isFavorite: false,
    lastOpenedAt: null,
  };
}

const DESKTOP_INFO: AppInfo = {
  name: 'FilePilot',
  version: '1.0.0',
  os: 'linux',
  arch: 'x86_64',
  dataDir: '/tmp/fp-test',
  dbStatus: 'ready',
  indexedDirectoriesCount: 1,
  indexedFilesCount: 1,
  missingFilesCount: 0,
  totalSizeBytes: 2048,
  runtime: 'tauri',
};

describe('Phase 4 Virtual Collections, Project Workspaces & Drag-and-Drop', () => {
  let collectionsStore: CollectionSummary[];
  let collectionFilesStore: Record<string, FileRecord[]>;
  let workspacesStore: WorkspaceSummary[];
  let workspaceFilesStore: Record<
    string,
    { file: FileRecord; isPinned: boolean; sortOrder: number; addedAt: string }[]
  >;
  let workspaceCollectionsStore: Record<string, string[]>;
  let osDropHandler: ((payload: tauriApi.OsDragDropPayload) => void) | null;

  beforeEach(() => {
    vi.clearAllMocks();
    osDropHandler = null;

    vi.mocked(tauriApi.subscribeToOsFileDrop).mockImplementation(async (handler) => {
      osDropHandler = handler;
      return () => {
        if (osDropHandler === handler) {
          osDropHandler = null;
        }
      };
    });

    collectionsStore = [
      {
        id: 'col-1',
        name: 'AI Research',
        description: 'ML papers and scripts',
        icon: 'folder',
        sortOrder: 0,
        fileCount: 0,
        tags: ['vision'],
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];
    collectionFilesStore = { 'col-1': [] };

    workspacesStore = [
      {
        id: 'ws-1',
        name: 'Brain Tumor Detection',
        description: 'Medical imaging pipeline',
        icon: 'briefcase',
        sortOrder: 0,
        fileCount: 1,
        pinnedCount: 0,
        noteCount: 0,
        lastOpenedAt: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];
    workspaceFilesStore = {
      'ws-1': [
        {
          file: SAMPLE_FILE,
          isPinned: false,
          sortOrder: 0,
          addedAt: '2026-12-02T00:00:00Z',
        },
      ],
    };
    workspaceCollectionsStore = { 'ws-1': [] };

    vi.mocked(tauriApi.getUiPreferences).mockResolvedValue(DEFAULT_PREFERENCES);
    vi.mocked(tauriApi.getAppInfo).mockResolvedValue(DESKTOP_INFO);
    vi.mocked(tauriApi.getIndexingOverview).mockResolvedValue({
      ...EMPTY_INDEXING_OVERVIEW,
      stats: {
        directoriesCount: 1,
        activeFilesCount: 1,
        missingFilesCount: 0,
        totalSizeBytes: 2048,
        categoryCounts: { document: 0, code: 1, image: 0, archive: 0, other: 0 },
      },
    });
    vi.mocked(tauriApi.getHomeDashboard).mockResolvedValue({
      recentlyOpened: [],
      favorites: [],
      recentlyModified: [SAMPLE_FILE],
      frequentWorkspaces: workspacesStore,
    });
    vi.mocked(tauriApi.listFiles).mockResolvedValue({
      items: [SAMPLE_FILE],
      total: 1,
      hasMore: false,
    });

    vi.mocked(tauriApi.getFileDetail).mockImplementation(async (fileId: string): Promise<FileDetail> => {
      const linkedCols = collectionsStore
        .filter((c) => (collectionFilesStore[c.id] ?? []).some((f) => f.id === fileId))
        .map((c) => ({ id: c.id, name: c.name, icon: c.icon }));
      const linkedWs = workspacesStore
        .filter((w) => (workspaceFilesStore[w.id] ?? []).some((item) => item.file.id === fileId))
        .map((w) => ({ id: w.id, name: w.name, icon: w.icon }));
      return {
        file: SAMPLE_FILE,
        collections: linkedCols,
        workspaces: linkedWs,
        noteCount: 0,
        tags: [],
      };
    });

    vi.mocked(tauriApi.listCollections).mockImplementation(async () =>
      collectionsStore.map((c) => ({
        ...c,
        fileCount: (collectionFilesStore[c.id] ?? []).length,
      })),
    );
    vi.mocked(tauriApi.getCollectionDetail).mockImplementation(async (id: string): Promise<CollectionDetail> => {
      const col = collectionsStore.find((c) => c.id === id) ?? collectionsStore[0];
      const files = collectionFilesStore[col.id] ?? [];
      return {
        collection: { ...col, fileCount: files.length },
        files,
      };
    });
    vi.mocked(tauriApi.createCollection).mockImplementation(async (input) => {
      const created: CollectionSummary = {
        id: `col-${collectionsStore.length + 1}`,
        name: input.name,
        description: input.description ?? '',
        icon: input.icon ?? 'folder',
        sortOrder: collectionsStore.length,
        fileCount: 0,
        tags: input.tags ?? [],
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
      };
      collectionsStore.push(created);
      collectionFilesStore[created.id] = [];
      return created;
    });
    vi.mocked(tauriApi.addFilesToCollection).mockImplementation(async (collectionId, fileIds) => {
      const existing = collectionFilesStore[collectionId] ?? [];
      let added = 0;
      for (const id of fileIds) {
        if (id === SAMPLE_FILE.id && !existing.some((f) => f.id === id)) {
          existing.push(SAMPLE_FILE);
          added += 1;
        }
      }
      collectionFilesStore[collectionId] = existing;
      return added;
    });
    vi.mocked(tauriApi.addExternalFilesToCollection).mockImplementation(
      async (collectionId, paths): Promise<AddExternalFilesResult> => {
        const existing = collectionFilesStore[collectionId] ?? [];
        const addedFiles: FileRecord[] = [];
        let duplicateCount = 0;
        let skippedCount = 0;

        paths.forEach((rawPath, idx) => {
          if (rawPath.endsWith('/folder')) {
            skippedCount += 1;
            return;
          }
          if (existing.some((f) => f.path === rawPath)) {
            duplicateCount += 1;
            return;
          }
          const rec = makeExternalFileRecord(rawPath, idx + 1);
          existing.push(rec);
          addedFiles.push(rec);
        });

        collectionFilesStore[collectionId] = existing;
        return {
          addedCount: addedFiles.length,
          duplicateCount,
          skippedCount,
          addedFiles,
        };
      },
    );
    vi.mocked(tauriApi.pickFilesDialog).mockResolvedValue([]);
    vi.mocked(tauriApi.removeFileFromCollection).mockImplementation(async (collectionId, fileId) => {
      collectionFilesStore[collectionId] = (collectionFilesStore[collectionId] ?? []).filter(
        (f) => f.id !== fileId,
      );
    });

    vi.mocked(tauriApi.listWorkspaces).mockImplementation(async () =>
      workspacesStore.map((w) => {
        const items = workspaceFilesStore[w.id] ?? [];
        return {
          ...w,
          fileCount: items.length,
          pinnedCount: items.filter((item) => item.isPinned).length,
        };
      }),
    );
    vi.mocked(tauriApi.getWorkspaceDetail).mockImplementation(async (id: string): Promise<WorkspaceDetail> => {
      const ws = workspacesStore.find((w) => w.id === id) ?? workspacesStore[0];
      const items = workspaceFilesStore[ws.id] ?? [];
      const linkedIds = workspaceCollectionsStore[ws.id] ?? [];
      const cols = collectionsStore.filter((c) => linkedIds.includes(c.id));
      return {
        workspace: {
          ...ws,
          fileCount: items.length,
          pinnedCount: items.filter((i) => i.isPinned).length,
        },
        files: items,
        collections: cols,
        recentActivity: [
          {
            id: 1,
            entityType: 'workspace',
            entityId: ws.id,
            entityName: ws.name,
            action: 'created',
            metadataJson: '{}',
            occurredAt: '2026-12-06T00:00:00Z',
          },
        ],
      };
    });
    vi.mocked(tauriApi.createWorkspace).mockImplementation(async (input) => {
      const created: WorkspaceSummary = {
        id: `ws-${workspacesStore.length + 1}`,
        name: input.name,
        description: input.description ?? '',
        icon: input.icon ?? 'briefcase',
        sortOrder: workspacesStore.length,
        fileCount: 0,
        pinnedCount: 0,
        noteCount: 0,
        lastOpenedAt: null,
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
      };
      workspacesStore.push(created);
      workspaceFilesStore[created.id] = [];
      workspaceCollectionsStore[created.id] = [];
      return created;
    });
    vi.mocked(tauriApi.addFilesToWorkspace).mockImplementation(async (workspaceId, fileIds) => {
      const existing = workspaceFilesStore[workspaceId] ?? [];
      let added = 0;
      for (const id of fileIds) {
        if (id === SAMPLE_FILE.id && !existing.some((item) => item.file.id === id)) {
          existing.push({
            file: SAMPLE_FILE,
            isPinned: false,
            sortOrder: existing.length,
            addedAt: '2026-12-06T00:00:00Z',
          });
          added += 1;
        }
      }
      workspaceFilesStore[workspaceId] = existing;
      return added;
    });
    vi.mocked(tauriApi.removeFileFromWorkspace).mockImplementation(async (workspaceId, fileId) => {
      workspaceFilesStore[workspaceId] = (workspaceFilesStore[workspaceId] ?? []).filter(
        (item) => item.file.id !== fileId,
      );
    });
    vi.mocked(tauriApi.toggleWorkspaceFilePin).mockImplementation(async (workspaceId, fileId, pinned) => {
      workspaceFilesStore[workspaceId] = (workspaceFilesStore[workspaceId] ?? []).map((item) =>
        item.file.id === fileId ? { ...item, isPinned: pinned } : item,
      );
    });
    vi.mocked(tauriApi.linkCollectionToWorkspace).mockImplementation(async (workspaceId, collectionId) => {
      const current = workspaceCollectionsStore[workspaceId] ?? [];
      if (!current.includes(collectionId)) {
        workspaceCollectionsStore[workspaceId] = [...current, collectionId];
      }
    });
    vi.mocked(tauriApi.recordWorkspaceOpened).mockResolvedValue(undefined);
  });

  it('creates a collection with tags, links indexed files via dropdown, and removes membership', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Collections$/ }));

    await user.click(screen.getByRole('button', { name: /new collection/i }));
    await user.type(screen.getByLabelText('Name'), 'Robotics');
    await user.type(screen.getByLabelText(/tags/i), 'ros2, slam');
    await user.type(screen.getByLabelText('Description'), 'Autonomous navigation references');
    await user.click(screen.getByRole('button', { name: 'Create Collection' }));

    expect(tauriApi.createCollection).toHaveBeenCalledWith({
      name: 'Robotics',
      description: 'Autonomous navigation references',
      icon: 'folder',
      tags: ['ros2', 'slam'],
    });
    expect(await screen.findByRole('heading', { level: 2, name: 'Robotics' })).toBeInTheDocument();
    expect(screen.getByText('#ros2')).toBeInTheDocument();

    // Attach file via Add Files dropdown -> Link Indexed Files…
    await user.click(screen.getByRole('button', { name: /Add Files/i }));
    await user.click(screen.getByRole('menuitem', { name: /Link Indexed Files/i }));
    const addBtn = await screen.findByRole('button', { name: /^Add$/ });
    await user.click(addBtn);
    expect(tauriApi.addFilesToCollection).toHaveBeenCalledWith('col-2', ['file-1']);
    expect(await screen.findByText('Added 1 file to Robotics')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('train.py')).toBeInTheDocument();

    // Remove membership without deleting from filesystem
    await user.click(screen.getByRole('button', { name: 'Remove train.py from collection' }));
    expect(tauriApi.removeFileFromCollection).toHaveBeenCalledWith('col-2', 'file-1');
  }, 15000);

  it('adds external computer files via native file picker dropdown and empty-state dropzone with deduplication toasts', async () => {
    vi.mocked(tauriApi.pickFilesDialog)
      .mockResolvedValueOnce(['/home/user/physics/chapter4.pdf', '/home/user/physics/lab.xlsx'])
      .mockResolvedValueOnce(['/home/user/physics/chapter4.pdf']);

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /AI Research/i }));

    expect(await screen.findByRole('heading', { level: 2, name: 'AI Research' })).toBeInTheDocument();

    // Empty state interactive dropzone triggers native file picker on click
    const emptyDropzone = screen.getByRole('button', {
      name: /Drag & drop files from your computer here, or click to browse/i,
    });
    await user.click(emptyDropzone);

    await waitFor(() => {
      expect(tauriApi.pickFilesDialog).toHaveBeenCalledTimes(1);
      expect(tauriApi.addExternalFilesToCollection).toHaveBeenCalledWith('col-1', [
        '/home/user/physics/chapter4.pdf',
        '/home/user/physics/lab.xlsx',
      ]);
    });

    expect(await screen.findByText('chapter4.pdf')).toBeInTheDocument();
    expect(screen.getByText('lab.xlsx')).toBeInTheDocument();
    expect(await screen.findByText('Added 2 files to AI Research')).toBeInTheDocument();

    // Add Files -> Add from Computer… with already-linked file shows deduplication toast
    await user.click(screen.getByRole('button', { name: /Add Files/i }));
    await user.click(screen.getByRole('menuitem', { name: /Add from Computer/i }));

    await waitFor(() => {
      expect(tauriApi.pickFilesDialog).toHaveBeenCalledTimes(2);
      expect(tauriApi.addExternalFilesToCollection).toHaveBeenLastCalledWith('col-1', [
        '/home/user/physics/chapter4.pdf',
      ]);
    });
    expect(await screen.findByText('Already linked in AI Research')).toBeInTheDocument();
  }, 15000);

  it('supports Tauri v2 OS drag-and-drop and visual overlay on collection view and sidebar collections', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    const sidebarColBtn = within(sidebar).getByRole('button', { name: /AI Research/i });
    await user.click(sidebarColBtn);
    expect(await screen.findByRole('heading', { level: 2, name: 'AI Research' })).toBeInTheDocument();

    expect(osDropHandler).not.toBeNull();

    // 1. OS hover/drop over active collection dropzone
    const viewDropzone = document.querySelector('[data-collection-dropzone="col-1"]') as HTMLElement;
    expect(viewDropzone).not.toBeNull();
    vi.spyOn(viewDropzone, 'getBoundingClientRect').mockReturnValue({
      left: 300,
      top: 100,
      right: 1000,
      bottom: 600,
      width: 700,
      height: 500,
      x: 300,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect);

    act(() => {
      osDropHandler?.({
        type: 'enter',
        paths: ['/desktop/notes.md'],
        position: { x: 450, y: 250 },
      });
    });

    expect(await screen.findByText('Drop files to link to AI Research')).toBeInTheDocument();

    await act(async () => {
      osDropHandler?.({
        type: 'drop',
        paths: ['/desktop/notes.md'],
        position: { x: 450, y: 250 },
      });
    });

    await waitFor(() => {
      expect(tauriApi.addExternalFilesToCollection).toHaveBeenCalledWith('col-1', [
        '/desktop/notes.md',
      ]);
    });
    expect(await screen.findByText('notes.md')).toBeInTheDocument();
    expect(await screen.findByText('Added 1 file to AI Research')).toBeInTheDocument();

    // 2. OS hover/drop over sidebar collection button while browsing Overview
    await user.click(within(sidebar).getByRole('button', { name: 'Overview' }));

    const dropColBtn = sidebar.querySelector('[data-collection-drop-id="col-1"]') as HTMLElement;
    expect(dropColBtn).not.toBeNull();
    vi.spyOn(dropColBtn, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 320,
      right: 210,
      bottom: 348,
      width: 200,
      height: 28,
      x: 10,
      y: 320,
      toJSON: () => ({}),
    } as DOMRect);

    act(() => {
      osDropHandler?.({
        type: 'enter',
        paths: ['/desktop/syllabus.pdf', '/desktop/formulas.docx'],
        position: { x: 80, y: 332 },
      });
    });

    expect(await screen.findByText('Drop files to link to AI Research')).toBeInTheDocument();

    await act(async () => {
      osDropHandler?.({
        type: 'drop',
        paths: ['/desktop/syllabus.pdf', '/desktop/formulas.docx'],
        position: { x: 80, y: 332 },
      });
    });

    await waitFor(() => {
      expect(tauriApi.addExternalFilesToCollection).toHaveBeenLastCalledWith('col-1', [
        '/desktop/syllabus.pdf',
        '/desktop/formulas.docx',
      ]);
    });
    expect(await screen.findByText('Added 2 files to AI Research')).toBeInTheDocument();
  }, 15000);

  it('creates a workspace, pins a file, and links a collection', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Workspaces$/ }));

    // Open existing workspace to pin a file and link a collection
    await user.click(within(sidebar).getByRole('button', { name: /Brain Tumor Detection/i }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Brain Tumor Detection' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Pin train.py' }));
    expect(tauriApi.toggleWorkspaceFilePin).toHaveBeenCalledWith('ws-1', 'file-1', true);

    await user.selectOptions(screen.getByLabelText('Link collection to workspace'), 'col-1');
    expect(tauriApi.linkCollectionToWorkspace).toHaveBeenCalledWith('ws-1', 'col-1');

    // Create a brand new workspace
    await user.click(screen.getByRole('button', { name: 'All Workspaces' }));
    await user.click(screen.getByRole('button', { name: /new workspace/i }));
    await user.type(screen.getByLabelText('Workspace Name'), 'Autonomous Drone');
    await user.click(screen.getByRole('button', { name: 'Create Workspace' }));
    expect(tauriApi.createWorkspace).toHaveBeenCalledWith({
      name: 'Autonomous Drone',
      description: '',
      icon: 'briefcase',
    });
  }, 15000);

  it('supports drag-and-drop onto sidebar collections/workspaces, collection view dropzone, and inspector controls', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: 'All Files' }));

    const row = (await screen.findByText('train.py')).closest('[role="row"]');
    expect(row).not.toBeNull();

    const dataStore: Record<string, string> = {};
    const dataTransfer = {
      types: ['application/x-filepilot-file-ids'],
      effectAllowed: 'copyLink',
      setData: (type: string, value: string) => {
        dataStore[type] = value;
      },
      getData: (type: string) => dataStore[type] ?? '',
    };

    fireEvent.dragStart(row as Element, { dataTransfer });
    const sidebarColBtn = within(sidebar).getByRole('button', { name: /AI Research/i });
    fireEvent.dragOver(sidebarColBtn, { dataTransfer });
    fireEvent.drop(sidebarColBtn, { dataTransfer });

    await waitFor(() => {
      expect(tauriApi.addFilesToCollection).toHaveBeenCalledWith('col-1', ['file-1']);
    });

    const sidebarWsBtn = within(sidebar).getByRole('button', { name: /Brain Tumor Detection/i });
    fireEvent.dragOver(sidebarWsBtn, { dataTransfer });
    fireEvent.drop(sidebarWsBtn, { dataTransfer });

    await waitFor(() => {
      expect(tauriApi.addFilesToWorkspace).toHaveBeenCalledWith('ws-1', ['file-1']);
    });

    // Select file and inspect + remove collection via InspectorPanel
    await user.click(screen.getByText('train.py'));
    const inspector = screen.getByRole('complementary', { name: 'Inspector' });
    expect(await within(inspector).findByLabelText('Remove from AI Research')).toBeInTheDocument();

    await user.click(within(inspector).getByLabelText('Remove from AI Research'));
    expect(tauriApi.removeFileFromCollection).toHaveBeenCalledWith('col-1', 'file-1');

    // Re-attach via InspectorPanel + Add selector
    await waitFor(() => {
      expect(
        within(inspector).queryByLabelText('Remove from AI Research'),
      ).not.toBeInTheDocument();
    });
    await user.selectOptions(within(inspector).getByLabelText('Add file to collection'), 'col-1');
    expect(tauriApi.addFilesToCollection).toHaveBeenLastCalledWith('col-1', ['file-1']);

    // Context menu Add to Workspace
    await user.click(screen.getByRole('button', { name: 'Actions for train.py' }));
    await user.selectOptions(screen.getByLabelText('Add to Workspace'), 'ws-1');
    expect(tauriApi.addFilesToWorkspace).toHaveBeenLastCalledWith('ws-1', ['file-1']);
  }, 15000);
});
