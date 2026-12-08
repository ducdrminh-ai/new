import { createContext, useContext } from 'react';
import type { ToastItem } from '@/components/ui/Toast';
import type { FileDetail, FileRecord, HomeDashboard } from '@/types/file';
import type { IndexingOverview, IndexingProgressEvent } from '@/types/indexing';
import type { NavSectionId } from '@/types/navigation';
import type {
  AddExternalFilesResult,
  CollectionSummary,
  WorkspaceSummary,
} from '@/types/organization';
import type { AppInfo, ThemeMode, UiPreferences, ViewMode } from '@/types/system';
import type { ViewerTab } from '@/types/viewer';

export type CommandPaletteMode = 'search' | 'launcher';

export type FileActionModalKind = 'rename' | 'move' | 'copy' | 'delete';

export interface FileActionModalState {
  kind: FileActionModalKind;
  file: FileRecord;
}

export interface OsDragState {
  active: boolean;
  pathsCount: number;
  targetCollectionId: string | null;
  targetZone: 'sidebar' | 'view' | null;
}

export interface AppContextValue {
  activeSection: NavSectionId;
  setActiveSection: (section: NavSectionId) => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  inspectorCollapsed: boolean;
  setInspectorCollapsed: (collapsed: boolean) => void;
  toggleInspector: () => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  commandPaletteOpen: boolean;
  commandPaletteMode: CommandPaletteMode;
  openCommandPalette: (mode?: CommandPaletteMode) => void;
  closeCommandPalette: () => void;
  isHydrating: boolean;
  appInfo: AppInfo | null;
  preferences: UiPreferences;
  indexingOverview: IndexingOverview;
  activeProgress: Record<string, IndexingProgressEvent>;
  indexingError: string | null;
  isIndexingBusy: boolean;
  pickAndAddDirectory: () => Promise<void>;
  addDirectoryByPath: (path: string, exclusions?: string[]) => Promise<boolean>;
  removeDirectory: (id: string) => Promise<void>;
  toggleDirectoryPause: (id: string, paused: boolean) => Promise<void>;
  updateDirectoryExclusions: (id: string, exclusions: string[], reindex?: boolean) => Promise<void>;
  triggerReindex: (directoryId?: string) => Promise<void>;
  cancelIndexing: (jobId?: string) => Promise<void>;
  refreshIndexing: () => Promise<void>;
  clearIndexingError: () => void;
  selectedFileId: string | null;
  selectedFileIds: string[];
  selectedFileDetail: FileDetail | null;
  libraryRefreshTick: number;
  homeDashboard: HomeDashboard;
  selectFile: (fileId: string | null, selection?: string[]) => void;
  toggleFileFavorite: (fileId: string) => Promise<void>;
  openFileActionModal: (kind: FileActionModalKind, file: FileRecord) => void;
  fileActionModal: FileActionModalState | null;
  closeFileActionModal: () => void;
  bumpLibraryRefresh: () => void;
  openFileDefault: (fileId: string) => Promise<void>;
  revealFileInFolder: (fileId: string) => Promise<void>;
  collections: CollectionSummary[];
  workspaces: WorkspaceSummary[];
  activeCollectionId: string | null;
  activeWorkspaceId: string | null;
  selectCollection: (id: string | null) => void;
  selectWorkspace: (id: string | null) => void;
  refreshOrganization: () => Promise<void>;
  attachFilesToCollection: (collectionId: string, fileIds: string[]) => Promise<void>;
  attachExternalFilesToCollection: (
    collectionId: string,
    paths: string[],
  ) => Promise<AddExternalFilesResult | null>;
  attachFilesToWorkspace: (workspaceId: string, fileIds: string[]) => Promise<void>;
  removeCollectionMembership: (collectionId: string, fileId: string) => Promise<void>;
  removeWorkspaceMembership: (workspaceId: string, fileId: string) => Promise<void>;
  osDragState: OsDragState;
  toasts: ToastItem[];
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  openTabs: ViewerTab[];
  activeTabId: string | null;
  secondaryTabId: string | null;
  viewerVisible: boolean;
  splitMode: boolean;
  activePane: 0 | 1;
  recentClosedTabs: FileRecord[];
  openFileTab: (file: FileRecord, targetPane?: 0 | 1) => void;
  activateTab: (tabId: string) => void;
  closeTab: (tabId: string, force?: boolean) => void;
  reopenClosedTab: () => void;
  toggleSplitMode: () => void;
  setActivePane: (pane: 0 | 1) => void;
  setTabDirty: (tabId: string, dirty: boolean) => void;
  updateTabState: (tabId: string, stateJson: string) => void;
  showBrowserView: () => void;
  activeNoteId: string | null;
  setActiveNoteId: (id: string | null) => void;
  openNoteInLibrary: (noteId: string) => void;
  viewerNotesOpen: boolean;
  setViewerNotesOpen: (open: boolean) => void;
  toggleViewerNotes: () => void;
  notesRefreshTick: number;
  bumpNotesRefresh: () => void;
  pdfJumpRequest: { fileId: string; page: number; seq: number } | null;
  openFileAtPdfPage: (file: FileRecord, pdfPage?: number) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  toggleShortcuts: () => void;
  liveAnnouncement: string;
  announce: (message: string) => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
