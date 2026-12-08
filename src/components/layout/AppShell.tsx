import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { ToastViewport } from '@/components/ui/Toast';
import { useApp } from '@/context/appContextStore';
import { CollectionsView } from '@/features/collections/CollectionsView';
import { HomeView } from '@/features/home/HomeView';
import { FileActionModals } from '@/features/library/FileActionModals';
import { LibraryView } from '@/features/library/LibraryView';
import { NotesView } from '@/features/notes/NotesView';
import { SettingsView } from '@/features/settings/SettingsView';
import { TabBar } from '@/features/viewer/TabBar';
import { ViewerWorkspace } from '@/features/viewer/ViewerWorkspace';
import { WorkspacesView } from '@/features/workspaces/WorkspacesView';
import { CommandPalette } from './CommandPalette';
import { InspectorPanel } from './InspectorPanel';
import { ShortcutsModal } from './ShortcutsModal';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

function MainContent() {
  const { activeSection } = useApp();

  switch (activeSection) {
    case 'overview':
      return <HomeView />;
    case 'recent':
    case 'favorites':
    case 'all-files':
    case 'documents':
    case 'code':
    case 'images':
    case 'archives':
    case 'other-files':
      return <LibraryView section={activeSection} />;
    case 'collections':
      return <CollectionsView />;
    case 'workspaces':
      return <WorkspacesView />;
    case 'notes':
      return <NotesView />;
    case 'settings':
      return <SettingsView />;
  }
}

export function AppShell() {
  const { viewerVisible, openTabs, activeSection, setActiveSection, liveAnnouncement } = useApp();
  const showingViewer = viewerVisible && openTabs.length > 0;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-[5px] focus:bg-[var(--btn-primary-bg)] focus:px-3 focus:py-1.5 focus:text-[12px] focus:font-medium focus:text-[var(--btn-primary-text)] focus:border focus:border-[var(--btn-primary-border)]"
      >
        Skip to main content
      </a>
      <Sidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar />
        <TabBar />
        <main
          id="main-content"
          tabIndex={-1}
          className={
            showingViewer
              ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)] focus:outline-none'
              : 'min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--bg-canvas)] focus:outline-none'
          }
        >
          {showingViewer ? (
            <ViewerWorkspace />
          ) : (
            <ErrorBoundary
              scope="Workspace View"
              resetKey={activeSection}
              secondaryActionLabel="Return to Overview"
              onSecondaryAction={() => setActiveSection('overview')}
            >
              <MainContent />
            </ErrorBoundary>
          )}
        </main>
      </div>
      <InspectorPanel />
      <CommandPalette />
      <ShortcutsModal />
      <FileActionModals />
      <ToastViewport />
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>
    </div>
  );
}
