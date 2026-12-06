import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  addFilesToCollection,
  addFilesToWorkspace,
  addIndexedDirectory,
  cancelIndexing as cancelIndexingIpc,
  extractErrorMessage,
  getAppInfo,
  getFileDetail,
  getHomeDashboard,
  getIndexingOverview,
  getUiPreferences,
  listCollections,
  listOpenTabs,
  listWorkspaces,
  openFileExternal,
  pickDirectoryDialog,
  recordFileOpened,
  recordWorkspaceOpened,
  removeFileFromCollection,
  removeFileFromWorkspace,
  removeIndexedDirectory,
  revealInFolder,
  saveOpenTabs,
  saveUiPreferences,
  subscribeToIndexingEvents,
  toggleDirectoryPause as toggleDirectoryPauseIpc,
  toggleFavorite as toggleFavoriteIpc,
  triggerReindex as triggerReindexIpc,
  updateDirectoryExclusions as updateDirectoryExclusionsIpc,
} from '@/lib/tauri';
import { EMPTY_HOME_DASHBOARD, type FileDetail, type FileRecord, type HomeDashboard } from '@/types/file';
import {
  EMPTY_INDEXING_OVERVIEW,
  type IndexingOverview,
  type IndexingProgressEvent,
} from '@/types/indexing';
import type { NavSectionId } from '@/types/navigation';
import { getSectionMeta } from '@/types/navigation';
import type { CollectionSummary, WorkspaceSummary } from '@/types/organization';
import {
  DEFAULT_PREFERENCES,
  type AppInfo,
  type ThemeMode,
  type UiPreferences,
  type ViewMode,
} from '@/types/system';
import { classifyViewerKind, type ViewerTab } from '@/types/viewer';
import {
  AppContext,
  type AppContextValue,
  type CommandPaletteMode,
  type FileActionModalKind,
  type FileActionModalState,
} from './appContextStore';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return Boolean(target.isContentEditable || target.closest('.cm-content'));
}

interface AppProviderProps {
  children: ReactNode;
  initialSection?: NavSectionId;
}

export function AppProvider({ children, initialSection = 'overview' }: AppProviderProps) {
  const [activeSection, setActiveSectionState] = useState<NavSectionId>(initialSection);
  const [preferences, setPreferences] = useState<UiPreferences>(DEFAULT_PREFERENCES);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [indexingOverview, setIndexingOverview] =
    useState<IndexingOverview>(EMPTY_INDEXING_OVERVIEW);
  const [homeDashboard, setHomeDashboard] = useState<HomeDashboard>(EMPTY_HOME_DASHBOARD);
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);

  const [activeProgress, setActiveProgress] = useState<Record<string, IndexingProgressEvent>>({});
  const [indexingError, setIndexingError] = useState<string | null>(null);
  const [isIndexingBusy, setIsIndexingBusy] = useState<boolean>(false);
  const [isHydrating, setIsHydrating] = useState<boolean>(true);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [commandPaletteMode, setCommandPaletteMode] = useState<CommandPaletteMode>('search');
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');

  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [selectedFileDetail, setSelectedFileDetail] = useState<FileDetail | null>(null);
  const [libraryRefreshTick, setLibraryRefreshTick] = useState<number>(0);
  const [fileActionModal, setFileActionModal] = useState<FileActionModalState | null>(null);

  const [openTabs, setOpenTabs] = useState<ViewerTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [secondaryTabId, setSecondaryTabId] = useState<string | null>(null);
  const [viewerVisible, setViewerVisible] = useState<boolean>(false);
  const [splitMode, setSplitMode] = useState<boolean>(false);
  const [activePane, setActivePane] = useState<0 | 1>(0);
  const [recentClosedTabs, setRecentClosedTabs] = useState<FileRecord[]>([]);
  const [tabsHydrated, setTabsHydrated] = useState<boolean>(false);

  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [viewerNotesOpen, setViewerNotesOpen] = useState<boolean>(false);
  const [notesRefreshTick, setNotesRefreshTick] = useState<number>(0);
  const [pdfJumpRequest, setPdfJumpRequest] = useState<{
    fileId: string;
    page: number;
    seq: number;
  } | null>(null);

  const updatePreferences = useCallback(
    (updater: (prev: UiPreferences) => UiPreferences, persist = true) => {
      setPreferences((prev) => {
        const next = updater(prev);
        if (persist) {
          void saveUiPreferences(next).catch(() => {
            // Keep responsive in-memory state if persistence fails transiently.
          });
        }
        return next;
      });
    },
    [],
  );

  const bumpLibraryRefresh = useCallback(() => {
    setLibraryRefreshTick((tick) => tick + 1);
  }, []);

  const refreshOrganization = useCallback(async () => {
    try {
      const [cols, wss, dashboard] = await Promise.all([
        listCollections(),
        listWorkspaces(),
        getHomeDashboard(),
      ]);
      setCollections(cols);
      setWorkspaces(wss);
      setHomeDashboard(dashboard);
      setLibraryRefreshTick((tick) => tick + 1);
    } catch (err) {
      setIndexingError(extractErrorMessage(err));
    }
  }, []);

  const refreshIndexing = useCallback(async () => {
    try {
      const [overview, info, dashboard, cols, wss] = await Promise.all([
        getIndexingOverview(),
        getAppInfo(),
        getHomeDashboard(),
        listCollections(),
        listWorkspaces(),
      ]);
      setIndexingOverview(overview);
      setAppInfo(info);
      setHomeDashboard(dashboard);
      setCollections(cols);
      setWorkspaces(wss);
      setLibraryRefreshTick((tick) => tick + 1);
    } catch (err) {
      setIndexingError(extractErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
  }, [preferences.theme]);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      try {
        const [
          loadedPrefs,
          loadedInfo,
          loadedOverview,
          loadedDashboard,
          loadedCols,
          loadedWss,
          loadedTabs,
        ] = await Promise.all([
          getUiPreferences(),
          getAppInfo(),
          getIndexingOverview(),
          getHomeDashboard(),
          listCollections(),
          listWorkspaces(),
          listOpenTabs().catch(() => []),
        ]);
        if (!active) return;

        const isCompactViewport =
          typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 860;

        setPreferences({
          ...loadedPrefs,
          sidebarCollapsed: isCompactViewport ? true : loadedPrefs.sidebarCollapsed,
          inspectorCollapsed: isCompactViewport ? true : loadedPrefs.inspectorCollapsed,
        });
        setAppInfo(loadedInfo);
        setIndexingOverview(loadedOverview);
        setHomeDashboard(loadedDashboard);
        setCollections(loadedCols);
        setWorkspaces(loadedWss);

        if (loadedTabs.length > 0) {
          const fileTabs = loadedTabs.filter((t) => t.tabType === 'file');
          const detailResults = await Promise.allSettled(
            fileTabs.map((t) => getFileDetail(t.entityId)),
          );
          if (!active) return;

          const restored: ViewerTab[] = [];
          let nextPrimary: string | null = null;
          let nextSecondary: string | null = null;

          fileTabs.forEach((tabRec, idx) => {
            const detailRes = detailResults[idx];
            if (detailRes?.status === 'fulfilled' && detailRes.value?.file) {
              const file = detailRes.value.file;
              const pane: 0 | 1 = tabRec.paneIndex === 1 ? 1 : 0;
              const vTab: ViewerTab = {
                id: tabRec.id,
                tabType: 'file',
                file,
                viewerKind: classifyViewerKind(file),
                dirty: false,
                paneIndex: pane,
                stateJson: tabRec.stateJson || '{}',
              };
              restored.push(vTab);
              if (tabRec.isActive && pane === 0) {
                nextPrimary = vTab.id;
              } else if (tabRec.isActive && pane === 1) {
                nextSecondary = vTab.id;
              }
            }
          });

          if (restored.length > 0) {
            setOpenTabs(restored);
            setActiveTabId(nextPrimary ?? restored[0].id);
            setSecondaryTabId(nextSecondary);
          }
        }
      } catch {
        if (!active) return;
        setPreferences(DEFAULT_PREFERENCES);
      } finally {
        if (active) {
          setIsHydrating(false);
          setTabsHydrated(true);
        }
      }
    }

    void hydrate();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const targetId = selectedFileId;

    async function loadDetail() {
      if (!targetId) {
        if (active) setSelectedFileDetail(null);
        return;
      }
      try {
        const detail = await getFileDetail(targetId);
        if (active) {
          setSelectedFileDetail(detail);
        }
      } catch {
        if (active) {
          setSelectedFileDetail(null);
        }
      }
    }

    void loadDetail();
    return () => {
      active = false;
    };
  }, [selectedFileId, libraryRefreshTick]);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | undefined;

    void subscribeToIndexingEvents({
      onProgress: (evt) => {
        if (!mounted) return;
        setActiveProgress((prev) => ({
          ...prev,
          [evt.directoryId]: evt,
        }));
      },
      onStatus: (evt) => {
        if (!mounted) return;
        if (evt.status !== 'scanning' && evt.directoryId) {
          setActiveProgress((prev) => {
            const next = { ...prev };
            delete next[evt.directoryId!];
            return next;
          });
        }
        if (evt.error) {
          setIndexingError(evt.error);
        }
        void refreshIndexing();
      },
      onFsChanged: () => {
        if (!mounted) return;
        void refreshIndexing();
      },
    }).then((fn) => {
      if (mounted) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [refreshIndexing]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let prevWidth = window.innerWidth;

    const handleResize = () => {
      const width = window.innerWidth;
      if (width <= 0) return;

      if (prevWidth >= 1120 && width < 1120) {
        setPreferences((prev) =>
          prev.inspectorCollapsed ? prev : { ...prev, inspectorCollapsed: true },
        );
      }
      if (prevWidth >= 860 && width < 860) {
        setPreferences((prev) =>
          prev.sidebarCollapsed ? prev : { ...prev, sidebarCollapsed: true },
        );
      }

      prevWidth = width;
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const announce = useCallback((message: string) => {
    setLiveAnnouncement(message);
  }, []);

  const toggleShortcuts = useCallback(() => {
    setShortcutsOpen((open) => !open);
  }, []);

  const setTheme = useCallback(
    (theme: ThemeMode) => {
      updatePreferences((prev) => ({ ...prev, theme }));
      announce(`Switched to ${theme} theme`);
    },
    [announce, updatePreferences],
  );

  const toggleTheme = useCallback(() => {
    const next = preferences.theme === 'dark' ? 'light' : 'dark';
    updatePreferences((prev) => ({
      ...prev,
      theme: prev.theme === 'dark' ? 'light' : 'dark',
    }));
    announce(`Switched to ${next} theme`);
  }, [announce, preferences.theme, updatePreferences]);

  const setSidebarCollapsed = useCallback(
    (sidebarCollapsed: boolean) => {
      updatePreferences((prev) => ({ ...prev, sidebarCollapsed }));
    },
    [updatePreferences],
  );

  const toggleSidebar = useCallback(() => {
    updatePreferences((prev) => ({
      ...prev,
      sidebarCollapsed: !prev.sidebarCollapsed,
    }));
  }, [updatePreferences]);

  const setInspectorCollapsed = useCallback(
    (inspectorCollapsed: boolean) => {
      updatePreferences((prev) => ({ ...prev, inspectorCollapsed }));
    },
    [updatePreferences],
  );

  const toggleInspector = useCallback(() => {
    updatePreferences((prev) => ({
      ...prev,
      inspectorCollapsed: !prev.inspectorCollapsed,
    }));
  }, [updatePreferences]);

  const setViewMode = useCallback(
    (defaultViewMode: ViewMode) => {
      updatePreferences((prev) => ({ ...prev, defaultViewMode }));
      announce(`Library layout switched to ${defaultViewMode} view`);
    },
    [announce, updatePreferences],
  );

  const openCommandPalette = useCallback((mode: CommandPaletteMode = 'search') => {
    setCommandPaletteMode(mode);
    setCommandPaletteOpen(true);
  }, []);

  const closeCommandPalette = useCallback(() => {
    setCommandPaletteOpen(false);
  }, []);

  const clearIndexingError = useCallback(() => {
    setIndexingError(null);
  }, []);

  const addDirectoryByPath = useCallback(
    async (path: string, exclusions?: string[]): Promise<boolean> => {
      setIndexingError(null);
      setIsIndexingBusy(true);
      try {
        await addIndexedDirectory(path, exclusions);
        await refreshIndexing();
        return true;
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
        return false;
      } finally {
        setIsIndexingBusy(false);
      }
    },
    [refreshIndexing],
  );

  const pickAndAddDirectory = useCallback(async () => {
    setIndexingError(null);
    try {
      const selected = await pickDirectoryDialog();
      if (!selected) return;
      await addDirectoryByPath(selected);
    } catch (err) {
      setIndexingError(extractErrorMessage(err));
    }
  }, [addDirectoryByPath]);

  const removeDirectory = useCallback(
    async (id: string) => {
      setIndexingError(null);
      setIsIndexingBusy(true);
      try {
        await removeIndexedDirectory(id);
        setActiveProgress((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        await refreshIndexing();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      } finally {
        setIsIndexingBusy(false);
      }
    },
    [refreshIndexing],
  );

  const toggleDirectoryPause = useCallback(
    async (id: string, paused: boolean) => {
      setIndexingError(null);
      try {
        await toggleDirectoryPauseIpc(id, paused);
        await refreshIndexing();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshIndexing],
  );

  const updateDirectoryExclusions = useCallback(
    async (id: string, exclusions: string[], reindex = true) => {
      setIndexingError(null);
      try {
        await updateDirectoryExclusionsIpc(id, exclusions, reindex);
        await refreshIndexing();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshIndexing],
  );

  const triggerReindex = useCallback(
    async (directoryId?: string) => {
      setIndexingError(null);
      try {
        await triggerReindexIpc(directoryId);
        await refreshIndexing();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshIndexing],
  );

  const cancelIndexing = useCallback(
    async (jobId?: string) => {
      setIndexingError(null);
      try {
        await cancelIndexingIpc(jobId);
        await refreshIndexing();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshIndexing],
  );

  const selectFile = useCallback((fileId: string | null, selection?: string[]) => {
    setSelectedFileId(fileId);
    if (selection) {
      setSelectedFileIds(selection);
    } else if (fileId) {
      setSelectedFileIds([fileId]);
    } else {
      setSelectedFileIds([]);
    }
  }, []);

  const toggleFileFavorite = useCallback(async (fileId: string) => {
    try {
      await toggleFavoriteIpc('file', fileId);
      const dashboard = await getHomeDashboard();
      setHomeDashboard(dashboard);
      setLibraryRefreshTick((tick) => tick + 1);
    } catch (err) {
      setIndexingError(extractErrorMessage(err));
    }
  }, []);

  const openFileActionModal = useCallback((kind: FileActionModalKind, file: FileRecord) => {
    setFileActionModal({ kind, file });
  }, []);

  const closeFileActionModal = useCallback(() => {
    setFileActionModal(null);
  }, []);

  const openFileDefault = useCallback(async (fileId: string) => {
    try {
      await openFileExternal(fileId);
      const dashboard = await getHomeDashboard();
      setHomeDashboard(dashboard);
      setLibraryRefreshTick((tick) => tick + 1);
    } catch (err) {
      setIndexingError(extractErrorMessage(err));
    }
  }, []);

  const revealFileInFolder = useCallback(async (fileId: string) => {
    try {
      await revealInFolder(fileId);
    } catch (err) {
      setIndexingError(extractErrorMessage(err));
    }
  }, []);

  const setActiveSection = useCallback(
    (section: NavSectionId) => {
      setActiveSectionState(section);
      setViewerVisible(false);
      announce(`Opened ${getSectionMeta(section).label}`);
    },
    [announce],
  );

  const selectCollection = useCallback(
    (id: string | null) => {
      setActiveCollectionId(id);
      setActiveSection('collections');
    },
    [setActiveSection],
  );

  const selectWorkspace = useCallback(
    (id: string | null) => {
      setActiveWorkspaceId(id);
      setActiveSection('workspaces');
      if (id) {
        void recordWorkspaceOpened(id).catch(() => {});
      }
    },
    [setActiveSection],
  );

  const showBrowserView = useCallback(() => {
    setViewerVisible(false);
  }, []);

  const openFileTab = useCallback(
    (file: FileRecord, targetPane?: 0 | 1) => {
      const pane: 0 | 1 = targetPane ?? (splitMode ? activePane : 0);
      const existing = openTabs.find((t) => t.file.id === file.id);

      if (existing) {
        if (targetPane !== undefined && existing.paneIndex !== targetPane) {
          setOpenTabs((prev) =>
            prev.map((t) => (t.id === existing.id ? { ...t, paneIndex: targetPane } : t)),
          );
        }
        if (pane === 1) {
          setSecondaryTabId(existing.id);
        } else {
          setActiveTabId(existing.id);
        }
        setActivePane(pane);
        setViewerVisible(true);
        selectFile(file.id, [file.id]);
        void recordFileOpened(file.id)
          .then(() => getHomeDashboard().then(setHomeDashboard))
          .catch(() => {});
        return;
      }

      const newTab: ViewerTab = {
        id: `file:${file.id}`,
        tabType: 'file',
        file,
        viewerKind: classifyViewerKind(file),
        dirty: false,
        paneIndex: pane,
        stateJson: '{}',
      };

      setOpenTabs((prev) => [...prev, newTab]);
      if (pane === 1) {
        setSecondaryTabId(newTab.id);
      } else {
        setActiveTabId(newTab.id);
      }
      setActivePane(pane);
      setViewerVisible(true);
      selectFile(file.id, [file.id]);
      void recordFileOpened(file.id)
        .then(() => getHomeDashboard().then(setHomeDashboard))
        .catch(() => {});
    },
    [activePane, openTabs, selectFile, splitMode],
  );

  const activateTab = useCallback(
    (tabId: string) => {
      const target = openTabs.find((t) => t.id === tabId);
      if (!target) return;

      if (target.paneIndex === 1 && splitMode) {
        setSecondaryTabId(target.id);
        setActivePane(1);
      } else {
        setActiveTabId(target.id);
        setActivePane(0);
      }
      setViewerVisible(true);
      selectFile(target.file.id, [target.file.id]);
    },
    [openTabs, selectFile, splitMode],
  );

  const closeTab = useCallback(
    (tabId: string, force = false) => {
      const idx = openTabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return;
      const target = openTabs[idx];

      if (target.dirty && !force && typeof window !== 'undefined') {
        const confirmed = window.confirm(
          `Discard unsaved changes in "${target.file.name}"?`,
        );
        if (!confirmed) {
          return;
        }
      }

      const remaining = openTabs.filter((t) => t.id !== tabId);
      setOpenTabs(remaining);
      setRecentClosedTabs((prev) =>
        [target.file, ...prev.filter((f) => f.id !== target.file.id)].slice(0, 15),
      );

      if (remaining.length === 0) {
        setActiveTabId(null);
        setSecondaryTabId(null);
        setSplitMode(false);
        setActivePane(0);
        setViewerVisible(false);
        return;
      }

      const fallbackTab = remaining[Math.min(idx, remaining.length - 1)];

      if (tabId === activeTabId) {
        const nextPrimary =
          remaining.find((t) => t.paneIndex === 0 && t.id !== secondaryTabId) ?? fallbackTab;
        setActiveTabId(nextPrimary.id);
        if (viewerVisible && activePane === 0) {
          selectFile(nextPrimary.file.id, [nextPrimary.file.id]);
        }
      }

      if (tabId === secondaryTabId) {
        const nextSecondary =
          remaining.find((t) => t.paneIndex === 1 && t.id !== activeTabId) ??
          remaining.find((t) => t.id !== activeTabId) ??
          null;
        setSecondaryTabId(nextSecondary ? nextSecondary.id : null);
        if (!nextSecondary) {
          setSplitMode(false);
          setActivePane(0);
        }
      }

      if (remaining.length < 2 && splitMode) {
        setSplitMode(false);
        setActivePane(0);
      }
    },
    [activePane, activeTabId, openTabs, secondaryTabId, selectFile, splitMode, viewerVisible],
  );

  const reopenClosedTab = useCallback(() => {
    const [latest, ...rest] = recentClosedTabs;
    if (!latest) return;
    setRecentClosedTabs(rest);
    openFileTab(latest);
  }, [openFileTab, recentClosedTabs]);

  const toggleSplitMode = useCallback(() => {
    if (splitMode) {
      setSplitMode(false);
      setActivePane(0);
      return;
    }
    if (openTabs.length === 0) return;
    const candidate = openTabs.find((t) => t.id !== activeTabId) ?? openTabs[0];
    setSecondaryTabId(candidate.id);
    setSplitMode(true);
    setViewerVisible(true);
  }, [activeTabId, openTabs, splitMode]);

  const setTabDirty = useCallback((tabId: string, dirty: boolean) => {
    setOpenTabs((prev) =>
      prev.map((tab) => (tab.id === tabId && tab.dirty !== dirty ? { ...tab, dirty } : tab)),
    );
  }, []);

  const updateTabState = useCallback((tabId: string, stateJson: string) => {
    setOpenTabs((prev) =>
      prev.map((tab) => (tab.id === tabId ? { ...tab, stateJson } : tab)),
    );
  }, []);

  useEffect(() => {
    if (!tabsHydrated) return;
    const timer = window.setTimeout(() => {
      const payload = openTabs.map((tab, index) => ({
        id: tab.id,
        tabType: 'file' as const,
        entityId: tab.file.id,
        title: tab.file.name,
        paneIndex: tab.paneIndex,
        sortOrder: index,
        isActive: tab.id === activeTabId || (splitMode && tab.id === secondaryTabId),
        stateJson: tab.stateJson,
        updatedAt: '',
      }));
      void saveOpenTabs(payload).catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [activeTabId, openTabs, secondaryTabId, splitMode, tabsHydrated]);

  const attachFilesToCollection = useCallback(
    async (collectionId: string, fileIds: string[]) => {
      if (fileIds.length === 0) return;
      try {
        await addFilesToCollection(collectionId, fileIds);
        await refreshOrganization();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshOrganization],
  );

  const attachFilesToWorkspace = useCallback(
    async (workspaceId: string, fileIds: string[]) => {
      if (fileIds.length === 0) return;
      try {
        await addFilesToWorkspace(workspaceId, fileIds);
        await refreshOrganization();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshOrganization],
  );

  const removeCollectionMembership = useCallback(
    async (collectionId: string, fileId: string) => {
      try {
        await removeFileFromCollection(collectionId, fileId);
        await refreshOrganization();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshOrganization],
  );

  const removeWorkspaceMembership = useCallback(
    async (workspaceId: string, fileId: string) => {
      try {
        await removeFileFromWorkspace(workspaceId, fileId);
        await refreshOrganization();
      } catch (err) {
        setIndexingError(extractErrorMessage(err));
      }
    },
    [refreshOrganization],
  );

  const openNoteInLibrary = useCallback(
    (noteId: string) => {
      setActiveNoteId(noteId);
      setActiveSection('notes');
    },
    [setActiveSection],
  );

  const toggleViewerNotes = useCallback(() => {
    setViewerNotesOpen((open) => !open);
  }, []);

  const bumpNotesRefresh = useCallback(() => {
    setNotesRefreshTick((t) => t + 1);
    setLibraryRefreshTick((t) => t + 1);
    void listWorkspaces()
      .then(setWorkspaces)
      .catch(() => {});
  }, []);

  const openFileAtPdfPage = useCallback(
    (file: FileRecord, pdfPage?: number) => {
      openFileTab(file);
      if (pdfPage && pdfPage >= 1) {
        const existing = openTabs.find((t) => t.file.id === file.id);
        const tabId = existing?.id ?? `file:${file.id}`;
        updateTabState(tabId, JSON.stringify({ page: pdfPage }));
        setPdfJumpRequest((prev) => ({
          fileId: file.id,
          page: pdfPage,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [openFileTab, openTabs, updateTabState],
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (mod && !event.shiftKey && !event.altKey && (key === '/' || event.code === 'Slash')) {
        event.preventDefault();
        toggleShortcuts();
        return;
      }

      if (!mod && !event.altKey && event.key === '?' && !isEditableTarget(event.target)) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (mod && !event.shiftKey && !event.altKey && key === ',') {
        event.preventDefault();
        setActiveSection('settings');
        return;
      }

      if (mod && !event.shiftKey && !event.altKey && !isEditableTarget(event.target)) {
        const sectionMap: Record<string, NavSectionId> = {
          '1': 'overview',
          '2': 'all-files',
          '3': 'collections',
          '4': 'workspaces',
          '5': 'notes',
        };
        const targetSection = sectionMap[key];
        if (targetSection) {
          event.preventDefault();
          setActiveSection(targetSection);
          return;
        }
      }

      if (mod && event.shiftKey && !event.altKey && key === 'l') {
        event.preventDefault();
        setViewMode(preferences.defaultViewMode === 'list' ? 'grid' : 'list');
        return;
      }

      if (
        event.altKey &&
        !mod &&
        !event.shiftKey &&
        (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
      ) {
        if (viewerVisible && openTabs.length > 1) {
          const currentId = activePane === 1 && secondaryTabId ? secondaryTabId : activeTabId;
          const currentIdx = openTabs.findIndex((t) => t.id === currentId);
          if (currentIdx >= 0) {
            event.preventDefault();
            const nextIdx =
              event.key === 'ArrowRight'
                ? (currentIdx + 1) % openTabs.length
                : (currentIdx - 1 + openTabs.length) % openTabs.length;
            const nextTab = openTabs[nextIdx];
            if (nextTab) activateTab(nextTab.id);
            return;
          }
        }
      }

      if (mod && !event.shiftKey && !event.altKey && key === 'k') {
        event.preventDefault();
        setCommandPaletteMode('search');
        setCommandPaletteOpen((open) => !open);
        return;
      }

      if (event.ctrlKey && event.shiftKey && (event.code === 'Space' || key === ' ')) {
        event.preventDefault();
        setCommandPaletteMode('launcher');
        setCommandPaletteOpen(true);
        return;
      }

      if (event.ctrlKey && event.shiftKey && key === 'f') {
        if (selectedFileId) {
          event.preventDefault();
          void toggleFileFavorite(selectedFileId);
        }
        return;
      }

      if (mod && event.shiftKey && !event.altKey && key === 'n') {
        if (viewerVisible && openTabs.length > 0) {
          event.preventDefault();
          setViewerNotesOpen((open) => !open);
          return;
        }
      }

      if (mod && !event.shiftKey && !event.altKey && key === 'w') {
        const targetId = activePane === 1 && secondaryTabId ? secondaryTabId : activeTabId;
        if (viewerVisible && targetId) {
          event.preventDefault();
          closeTab(targetId);
          return;
        }
      }

      if (mod && event.shiftKey && !event.altKey && key === 't') {
        if (recentClosedTabs.length > 0) {
          event.preventDefault();
          reopenClosedTab();
          return;
        }
      }

      if (mod && !event.shiftKey && !event.altKey && (event.code === 'Backslash' || event.key === '\\')) {
        if (openTabs.length > 0) {
          event.preventDefault();
          toggleSplitMode();
          return;
        }
      }

      if (mod && !event.shiftKey && !event.altKey && key === 'b') {
        event.preventDefault();
        toggleSidebar();
        return;
      }

      if (mod && !event.shiftKey && !event.altKey && key === 'i') {
        event.preventDefault();
        toggleInspector();
        return;
      }

      if (event.key === 'Escape') {
        if (shortcutsOpen) {
          event.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (fileActionModal) {
          event.preventDefault();
          setFileActionModal(null);
          return;
        }
        setCommandPaletteOpen((open) => {
          if (open) {
            event.preventDefault();
            return false;
          }
          return open;
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activateTab,
    activePane,
    activeTabId,
    closeTab,
    fileActionModal,
    openTabs,
    preferences.defaultViewMode,
    recentClosedTabs.length,
    reopenClosedTab,
    secondaryTabId,
    selectedFileId,
    setActiveSection,
    setShortcutsOpen,
    setViewMode,
    shortcutsOpen,
    toggleFileFavorite,
    toggleInspector,
    toggleShortcuts,
    toggleSidebar,
    toggleSplitMode,
    viewerVisible,
  ]);

  const value = useMemo<AppContextValue>(
    () => ({
      activeSection,
      setActiveSection,
      theme: preferences.theme,
      setTheme,
      toggleTheme,
      sidebarCollapsed: preferences.sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebar,
      inspectorCollapsed: preferences.inspectorCollapsed,
      setInspectorCollapsed,
      toggleInspector,
      viewMode: preferences.defaultViewMode,
      setViewMode,
      commandPaletteOpen,
      commandPaletteMode,
      openCommandPalette,
      closeCommandPalette,
      isHydrating,
      appInfo,
      preferences,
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
      refreshIndexing,
      clearIndexingError,
      selectedFileId,
      selectedFileIds,
      selectedFileDetail,
      libraryRefreshTick,
      homeDashboard,
      selectFile,
      toggleFileFavorite,
      openFileActionModal,
      fileActionModal,
      closeFileActionModal,
      bumpLibraryRefresh,
      openFileDefault,
      revealFileInFolder,
      collections,
      workspaces,
      activeCollectionId,
      activeWorkspaceId,
      selectCollection,
      selectWorkspace,
      refreshOrganization,
      attachFilesToCollection,
      attachFilesToWorkspace,
      removeCollectionMembership,
      removeWorkspaceMembership,
      openTabs,
      activeTabId,
      secondaryTabId,
      viewerVisible,
      splitMode,
      activePane,
      recentClosedTabs,
      openFileTab,
      activateTab,
      closeTab,
      reopenClosedTab,
      toggleSplitMode,
      setActivePane,
      setTabDirty,
      updateTabState,
      showBrowserView,
      activeNoteId,
      setActiveNoteId,
      openNoteInLibrary,
      viewerNotesOpen,
      setViewerNotesOpen,
      toggleViewerNotes,
      notesRefreshTick,
      bumpNotesRefresh,
      pdfJumpRequest,
      openFileAtPdfPage,
      shortcutsOpen,
      setShortcutsOpen,
      toggleShortcuts,
      liveAnnouncement,
      announce,
    }),
    [
      activateTab,
      activeCollectionId,
      activeNoteId,
      activePane,
      activeProgress,
      activeSection,
      activeTabId,
      activeWorkspaceId,
      addDirectoryByPath,
      announce,
      appInfo,
      attachFilesToCollection,
      attachFilesToWorkspace,
      bumpLibraryRefresh,
      bumpNotesRefresh,
      cancelIndexing,
      clearIndexingError,
      closeCommandPalette,
      closeFileActionModal,
      closeTab,
      collections,
      commandPaletteMode,
      commandPaletteOpen,
      fileActionModal,
      homeDashboard,
      indexingError,
      indexingOverview,
      isHydrating,
      isIndexingBusy,
      libraryRefreshTick,
      liveAnnouncement,
      notesRefreshTick,
      openCommandPalette,
      openFileActionModal,
      openFileAtPdfPage,
      openFileDefault,
      openFileTab,
      openNoteInLibrary,
      openTabs,
      pdfJumpRequest,
      pickAndAddDirectory,
      preferences,
      recentClosedTabs,
      refreshIndexing,
      refreshOrganization,
      removeCollectionMembership,
      removeDirectory,
      removeWorkspaceMembership,
      reopenClosedTab,
      revealFileInFolder,
      secondaryTabId,
      selectCollection,
      selectFile,
      selectWorkspace,
      selectedFileDetail,
      selectedFileId,
      selectedFileIds,
      setActiveSection,
      setInspectorCollapsed,
      setSidebarCollapsed,
      setTabDirty,
      setTheme,
      setViewMode,
      shortcutsOpen,
      showBrowserView,
      splitMode,
      toggleDirectoryPause,
      toggleFileFavorite,
      toggleInspector,
      toggleShortcuts,
      toggleSidebar,
      toggleSplitMode,
      toggleTheme,
      toggleViewerNotes,
      triggerReindex,
      updateDirectoryExclusions,
      updateTabState,
      viewerNotesOpen,
      viewerVisible,
      workspaces,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
