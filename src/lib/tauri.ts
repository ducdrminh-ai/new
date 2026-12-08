import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import {
  EMPTY_HOME_DASHBOARD,
  type FileDetail,
  type FileListQuery,
  type FileRecord,
  type HomeDashboard,
  type PagedFileList,
} from '@/types/file';
import {
  EMPTY_INDEXING_OVERVIEW,
  type FsChangedEvent,
  type IndexedDirectory,
  type IndexingOverview,
  type IndexingProgressEvent,
  type IndexingStatusEvent,
  type IndexJobHandle,
} from '@/types/indexing';
import type {
  AddExternalFilesResult,
  CollectionDetail,
  CollectionSummary,
  WorkspaceDetail,
  WorkspaceSummary,
} from '@/types/organization';
import { EMPTY_SEARCH_RESPONSE, type SearchQuery, type SearchResponse } from '@/types/search';
import {
  DEFAULT_PREFERENCES,
  type AppInfo,
  type RuntimeDiagnostics,
  type UiPreferences,
} from '@/types/system';
import type {
  CreateNoteInput,
  NoteFileLink,
  NoteListQuery,
  NoteRecord,
  NoteSummary,
  UpdateNoteInput,
} from '@/types/note';
import type {
  BinaryFilePayload,
  CreatePdfAnnotationInput,
  OpenTabRecord,
  PdfAnnotationRecord,
  SaveTextFileResult,
  TextFilePayload,
} from '@/types/viewer';

const PREFERENCES_STORAGE_KEY = 'filepilot.preferences.v1';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function extractErrorMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const maybeMessage = (err as { message?: unknown }).message;
    if (typeof maybeMessage === 'string') return maybeMessage;
  }
  return 'An unexpected error occurred.';
}

function readBrowserPreferences(): UiPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_PREFERENCES };
  }

  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      inspectorCollapsed: Boolean(parsed.inspectorCollapsed),
      defaultViewMode: parsed.defaultViewMode === 'grid' ? 'grid' : 'list',
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

function writeBrowserPreferences(preferences: UiPreferences): UiPreferences {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota / private mode failures in browser preview.
    }
  }
  return preferences;
}

export async function getAppInfo(): Promise<AppInfo> {
  if (isTauriRuntime()) {
    return invoke<AppInfo>('get_app_info');
  }

  return {
    name: 'FilePilot',
    version: '0.1.0',
    os: 'linux',
    arch: 'web-preview',
    dataDir: 'Browser preview (localStorage)',
    dbStatus: 'browser_preview',
    indexedDirectoriesCount: 0,
    indexedFilesCount: 0,
    missingFilesCount: 0,
    totalSizeBytes: 0,
    runtime: 'browser-preview',
  };
}

export async function getUiPreferences(): Promise<UiPreferences> {
  if (isTauriRuntime()) {
    return invoke<UiPreferences>('get_ui_preferences');
  }
  return readBrowserPreferences();
}

export async function saveUiPreferences(preferences: UiPreferences): Promise<UiPreferences> {
  if (isTauriRuntime()) {
    return invoke<UiPreferences>('save_ui_preferences', { preferences });
  }
  return writeBrowserPreferences(preferences);
}

export async function pickDirectoryDialog(): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error('Native folder picker is available in the FilePilot desktop app.');
  }
  const selected = await open({
    directory: true,
    multiple: false,
    title: 'Select folder to index',
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickFilesDialog(): Promise<string[]> {
  if (!isTauriRuntime()) {
    throw new Error('Native file picker is available in the FilePilot desktop app.');
  }
  const selected = await open({
    directory: false,
    multiple: true,
    title: 'Add files to collection',
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function listIndexedDirectories(): Promise<IndexedDirectory[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<IndexedDirectory[]>('list_indexed_directories');
}

export async function getIndexingOverview(): Promise<IndexingOverview> {
  if (!isTauriRuntime()) {
    return EMPTY_INDEXING_OVERVIEW;
  }
  return invoke<IndexingOverview>('get_indexing_overview');
}

export async function addIndexedDirectory(
  path: string,
  exclusions?: string[],
): Promise<IndexedDirectory> {
  if (!isTauriRuntime()) {
    throw new Error('Native directory indexing requires the FilePilot desktop app.');
  }
  return invoke<IndexedDirectory>('add_indexed_directory', {
    path,
    exclusions: exclusions ?? null,
  });
}

export async function removeIndexedDirectory(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Native directory indexing requires the FilePilot desktop app.');
  }
  await invoke<void>('remove_indexed_directory', { id });
}

export async function toggleDirectoryPause(
  id: string,
  paused: boolean,
): Promise<IndexedDirectory> {
  if (!isTauriRuntime()) {
    throw new Error('Native directory indexing requires the FilePilot desktop app.');
  }
  return invoke<IndexedDirectory>('toggle_directory_pause', { id, paused });
}

export async function updateDirectoryExclusions(
  id: string,
  exclusions: string[],
  reindex = true,
): Promise<IndexedDirectory> {
  if (!isTauriRuntime()) {
    throw new Error('Native directory indexing requires the FilePilot desktop app.');
  }
  return invoke<IndexedDirectory>('update_directory_exclusions', {
    id,
    exclusions,
    reindex,
  });
}

export async function triggerReindex(directoryId?: string): Promise<IndexJobHandle[]> {
  if (!isTauriRuntime()) {
    throw new Error('Native directory indexing requires the FilePilot desktop app.');
  }
  return invoke<IndexJobHandle[]>('trigger_reindex', {
    directoryId: directoryId ?? null,
  });
}

export async function cancelIndexing(jobId?: string): Promise<number> {
  if (!isTauriRuntime()) {
    return 0;
  }
  return invoke<number>('cancel_indexing', { jobId: jobId ?? null });
}

export async function listFiles(query: FileListQuery): Promise<PagedFileList> {
  if (!isTauriRuntime()) {
    return { items: [], total: 0, hasMore: false };
  }
  return invoke<PagedFileList>('list_files', { query });
}

export async function getFileDetail(fileId: string): Promise<FileDetail | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<FileDetail>('get_file_detail', { fileId });
}

export async function getHomeDashboard(): Promise<HomeDashboard> {
  if (!isTauriRuntime()) {
    return EMPTY_HOME_DASHBOARD;
  }
  return invoke<HomeDashboard>('get_home_dashboard');
}

export async function toggleFavorite(
  entityType: 'file' | 'note' | 'workspace' | 'collection',
  entityId: string,
): Promise<boolean> {
  if (!isTauriRuntime()) {
    throw new Error('Favorites persistence requires the FilePilot desktop app.');
  }
  return invoke<boolean>('toggle_favorite', { entityType, entityId });
}

export async function recordFileOpened(fileId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('record_file_opened', { fileId });
}

export async function renameFile(fileId: string, newName: string): Promise<FileRecord> {
  if (!isTauriRuntime()) {
    throw new Error('File operations require the FilePilot desktop app.');
  }
  return invoke<FileRecord>('rename_file', { fileId, newName });
}

export async function moveFile(fileId: string, targetDir: string): Promise<FileRecord> {
  if (!isTauriRuntime()) {
    throw new Error('File operations require the FilePilot desktop app.');
  }
  return invoke<FileRecord>('move_file', { fileId, targetDir });
}

export async function copyFile(
  fileId: string,
  targetDir: string,
  newName?: string,
): Promise<FileRecord> {
  if (!isTauriRuntime()) {
    throw new Error('File operations require the FilePilot desktop app.');
  }
  return invoke<FileRecord>('copy_file', { fileId, targetDir, newName: newName ?? null });
}

export async function deleteFile(
  fileId: string,
  permanent: boolean,
  confirmed: boolean,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('File operations require the FilePilot desktop app.');
  }
  await invoke<void>('delete_file', { fileId, permanent, confirmed });
}

export async function openFileExternal(fileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Opening files externally requires the FilePilot desktop app.');
  }
  await invoke<void>('open_file_external', { fileId });
}

export async function revealInFolder(fileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Revealing files requires the FilePilot desktop app.');
  }
  await invoke<void>('reveal_in_folder', { fileId });
}

export async function searchGlobal(query: SearchQuery): Promise<SearchResponse> {
  if (!isTauriRuntime()) {
    return EMPTY_SEARCH_RESPONSE;
  }
  return invoke<SearchResponse>('search_global', { query });
}

export async function listCollections(): Promise<CollectionSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CollectionSummary[]>('list_collections');
}

export async function getCollectionDetail(id: string): Promise<CollectionDetail | null> {
  if (!isTauriRuntime()) return null;
  return invoke<CollectionDetail>('get_collection_detail', { id });
}

export async function createCollection(params: {
  name: string;
  description?: string;
  icon?: string;
  tags?: string[];
}): Promise<CollectionSummary> {
  if (!isTauriRuntime()) {
    throw new Error('Collections require the FilePilot desktop app.');
  }
  return invoke<CollectionSummary>('create_collection', {
    name: params.name,
    description: params.description ?? null,
    icon: params.icon ?? null,
    tags: params.tags ?? null,
  });
}

export async function updateCollection(params: {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  tags?: string[];
}): Promise<CollectionSummary> {
  if (!isTauriRuntime()) {
    throw new Error('Collections require the FilePilot desktop app.');
  }
  return invoke<CollectionSummary>('update_collection', {
    id: params.id,
    name: params.name,
    description: params.description ?? null,
    icon: params.icon ?? null,
    tags: params.tags ?? null,
  });
}

export async function deleteCollection(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Collections require the FilePilot desktop app.');
  }
  await invoke<void>('delete_collection', { id });
}

export async function addFilesToCollection(
  collectionId: string,
  fileIds: string[],
): Promise<number> {
  if (!isTauriRuntime()) {
    throw new Error('Collections require the FilePilot desktop app.');
  }
  return invoke<number>('add_files_to_collection', { collectionId, fileIds });
}

export async function addExternalFilesToCollection(
  collectionId: string,
  paths: string[],
): Promise<AddExternalFilesResult> {
  if (!isTauriRuntime()) {
    throw new Error('Collections require the FilePilot desktop app.');
  }
  return invoke<AddExternalFilesResult>('add_external_files_to_collection', {
    collectionId,
    paths,
  });
}

export async function removeFileFromCollection(
  collectionId: string,
  fileId: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Collections require the FilePilot desktop app.');
  }
  await invoke<void>('remove_file_from_collection', { collectionId, fileId });
}

export async function reorderCollectionFiles(
  collectionId: string,
  orderedFileIds: string[],
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Collections require the FilePilot desktop app.');
  }
  await invoke<void>('reorder_collection_files', { collectionId, orderedFileIds });
}

export async function listWorkspaces(): Promise<WorkspaceSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<WorkspaceSummary[]>('list_workspaces');
}

export async function getWorkspaceDetail(id: string): Promise<WorkspaceDetail | null> {
  if (!isTauriRuntime()) return null;
  return invoke<WorkspaceDetail>('get_workspace_detail', { id });
}

export async function createWorkspace(params: {
  name: string;
  description?: string;
  icon?: string;
}): Promise<WorkspaceSummary> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  return invoke<WorkspaceSummary>('create_workspace', {
    name: params.name,
    description: params.description ?? null,
    icon: params.icon ?? null,
  });
}

export async function updateWorkspace(params: {
  id: string;
  name: string;
  description?: string;
  icon?: string;
}): Promise<WorkspaceSummary> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  return invoke<WorkspaceSummary>('update_workspace', {
    id: params.id,
    name: params.name,
    description: params.description ?? null,
    icon: params.icon ?? null,
  });
}

export async function deleteWorkspace(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  await invoke<void>('delete_workspace', { id });
}

export async function recordWorkspaceOpened(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('record_workspace_opened', { id });
}

export async function addFilesToWorkspace(
  workspaceId: string,
  fileIds: string[],
): Promise<number> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  return invoke<number>('add_files_to_workspace', { workspaceId, fileIds });
}

export async function removeFileFromWorkspace(
  workspaceId: string,
  fileId: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  await invoke<void>('remove_file_from_workspace', { workspaceId, fileId });
}

export async function toggleWorkspaceFilePin(
  workspaceId: string,
  fileId: string,
  pinned: boolean,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  await invoke<void>('toggle_workspace_file_pin', { workspaceId, fileId, pinned });
}

export async function linkCollectionToWorkspace(
  workspaceId: string,
  collectionId: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  await invoke<void>('link_collection_to_workspace', { workspaceId, collectionId });
}

export async function unlinkCollectionFromWorkspace(
  workspaceId: string,
  collectionId: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Workspaces require the FilePilot desktop app.');
  }
  await invoke<void>('unlink_collection_from_workspace', { workspaceId, collectionId });
}

export async function subscribeToIndexingEvents(handlers: {
  onProgress?: (event: IndexingProgressEvent) => void;
  onStatus?: (event: IndexingStatusEvent) => void;
  onFsChanged?: (event: FsChangedEvent) => void;
}): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const unlisteners: UnlistenFn[] = await Promise.all([
    listen<IndexingProgressEvent>('indexer:progress', (evt) => {
      handlers.onProgress?.(evt.payload);
    }),
    listen<IndexingStatusEvent>('indexer:status', (evt) => {
      handlers.onStatus?.(evt.payload);
    }),
    listen<FsChangedEvent>('fs:changed', (evt) => {
      handlers.onFsChanged?.(evt.payload);
    }),
  ]);

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}

export type OsDragDropPayload =
  | {
      type: 'enter';
      paths: string[];
      position: { x: number; y: number };
    }
  | {
      type: 'over';
      position: { x: number; y: number };
    }
  | {
      type: 'drop';
      paths: string[];
      position: { x: number; y: number };
    }
  | {
      type: 'leave';
    };

export async function subscribeToOsFileDrop(
  handler: (event: OsDragDropPayload) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  try {
    const unlisten = await getCurrentWebview().onDragDropEvent((evt) => {
      handler(evt.payload as OsDragDropPayload);
    });
    return unlisten;
  } catch {
    return () => {};
  }
}

export async function readTextFile(fileId: string): Promise<TextFilePayload> {
  if (!isTauriRuntime()) {
    throw new Error('Integrated file viewer requires the FilePilot desktop app.');
  }
  return invoke<TextFilePayload>('read_text_file', { fileId });
}

export async function saveTextFile(
  fileId: string,
  content: string,
  expectedModifiedAt?: string | null,
): Promise<SaveTextFileResult> {
  if (!isTauriRuntime()) {
    throw new Error('Saving files requires the FilePilot desktop app.');
  }
  return invoke<SaveTextFileResult>('save_text_file', {
    fileId,
    content,
    expectedModifiedAt: expectedModifiedAt ?? null,
  });
}

export async function readBinaryFile(
  fileId: string,
  maxBytes?: number,
): Promise<BinaryFilePayload> {
  if (!isTauriRuntime()) {
    throw new Error('Integrated binary file viewer requires the FilePilot desktop app.');
  }
  return invoke<BinaryFilePayload>('read_binary_file', {
    fileId,
    maxBytes: maxBytes ?? null,
  });
}

export async function listPdfAnnotations(fileId: string): Promise<PdfAnnotationRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<PdfAnnotationRecord[]>('list_pdf_annotations', { fileId });
}

export async function createPdfAnnotation(
  input: CreatePdfAnnotationInput,
): Promise<PdfAnnotationRecord> {
  if (!isTauriRuntime()) {
    throw new Error('PDF annotations require the FilePilot desktop app.');
  }
  return invoke<PdfAnnotationRecord>('create_pdf_annotation', { input });
}

export async function deletePdfAnnotation(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('PDF annotations require the FilePilot desktop app.');
  }
  await invoke<void>('delete_pdf_annotation', { id });
}

export async function listOpenTabs(): Promise<OpenTabRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<OpenTabRecord[]>('list_open_tabs');
}

export async function saveOpenTabs(tabs: OpenTabRecord[]): Promise<OpenTabRecord[]> {
  if (!isTauriRuntime()) {
    return tabs;
  }
  return invoke<OpenTabRecord[]>('save_open_tabs', { tabs });
}

export async function listNotes(query?: NoteListQuery): Promise<NoteSummary[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<NoteSummary[]>('list_notes', { query: query ?? null });
}

export async function listFileNotes(
  fileId: string,
  pdfPage?: number,
): Promise<NoteSummary[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<NoteSummary[]>('list_file_notes', {
    fileId,
    pdfPage: pdfPage ?? null,
  });
}

export async function getNote(id: string): Promise<NoteRecord | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<NoteRecord>('get_note', { id });
}

export async function createNote(input: CreateNoteInput): Promise<NoteRecord> {
  if (!isTauriRuntime()) {
    throw new Error('Notes persistence requires the FilePilot desktop app.');
  }
  return invoke<NoteRecord>('create_note', { input });
}

export async function updateNote(input: UpdateNoteInput): Promise<NoteRecord> {
  if (!isTauriRuntime()) {
    throw new Error('Notes persistence requires the FilePilot desktop app.');
  }
  return invoke<NoteRecord>('update_note', { input });
}

export async function deleteNote(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Notes persistence requires the FilePilot desktop app.');
  }
  await invoke<void>('delete_note', { id });
}

export async function toggleNoteFavorite(id: string): Promise<boolean> {
  if (!isTauriRuntime()) {
    throw new Error('Notes persistence requires the FilePilot desktop app.');
  }
  return invoke<boolean>('toggle_note_favorite', { id });
}

export async function linkNoteToFile(
  noteId: string,
  fileId: string,
  pdfPage?: number | null,
): Promise<NoteFileLink> {
  if (!isTauriRuntime()) {
    throw new Error('Notes persistence requires the FilePilot desktop app.');
  }
  return invoke<NoteFileLink>('link_note_to_file', {
    noteId,
    fileId,
    pdfPage: pdfPage ?? null,
  });
}

export async function unlinkNoteFromFile(relationId: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Notes persistence requires the FilePilot desktop app.');
  }
  await invoke<void>('unlink_note_from_file', { relationId });
}

export async function listNoteTags(): Promise<string[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<string[]>('list_note_tags');
}

export async function getRuntimeDiagnostics(): Promise<RuntimeDiagnostics> {
  if (!isTauriRuntime()) {
    return {
      dbPageCount: 16,
      dbPageSizeBytes: 4096,
      dbSizeBytes: 65536,
      dbFreelistPages: 0,
      sqliteCacheKib: -16384,
      journalMode: 'wal',
    };
  }
  return invoke<RuntimeDiagnostics>('get_runtime_diagnostics');
}

export async function optimizeDatabase(): Promise<RuntimeDiagnostics> {
  if (!isTauriRuntime()) {
    return {
      dbPageCount: 16,
      dbPageSizeBytes: 4096,
      dbSizeBytes: 65536,
      dbFreelistPages: 0,
      sqliteCacheKib: -16384,
      journalMode: 'wal',
    };
  }
  return invoke<RuntimeDiagnostics>('optimize_database');
}


