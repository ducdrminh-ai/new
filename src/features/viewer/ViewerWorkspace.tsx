import { Suspense, lazy } from 'react';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { useApp } from '@/context/appContextStore';
import { cn } from '@/lib/cn';
import type { ViewerTab } from '@/types/viewer';
import { CsvViewer } from './CsvViewer';
import { ImageViewer } from './ImageViewer';
import { UnsupportedViewer } from './UnsupportedViewer';

const MarkdownTextViewer = lazy(() =>
  import('./MarkdownTextViewer').then((m) => ({ default: m.MarkdownTextViewer })),
);
const PdfViewer = lazy(() =>
  import('./PdfViewer').then((m) => ({ default: m.PdfViewer })),
);
const CodeViewer = lazy(() =>
  import('./CodeViewer').then((m) => ({ default: m.CodeViewer })),
);
const DocxViewer = lazy(() =>
  import('./DocxViewer').then((m) => ({ default: m.DocxViewer })),
);
const ViewerNotesPanel = lazy(() =>
  import('../notes/ViewerNotesPanel').then((m) => ({ default: m.ViewerNotesPanel })),
);

function ViewerSurface({ tab }: { tab: ViewerTab }) {
  switch (tab.viewerKind) {
    case 'markdown':
    case 'text':
      return <MarkdownTextViewer key={tab.id} tab={tab} />;
    case 'pdf':
      return <PdfViewer key={tab.id} tab={tab} />;
    case 'code':
      return <CodeViewer key={tab.id} tab={tab} />;
    case 'image':
      return <ImageViewer key={tab.id} tab={tab} />;
    case 'csv':
      return <CsvViewer key={tab.id} tab={tab} />;
    case 'docx':
      return <DocxViewer key={tab.id} tab={tab} />;
    case 'unsupported':
      return <UnsupportedViewer key={tab.id} tab={tab} />;
  }
}

function ViewerFallback() {
  return (
    <div className="flex h-full items-center justify-center text-[12px] text-[var(--text-muted)]">
      Loading viewer…
    </div>
  );
}

export function ViewerWorkspace() {
  const {
    openTabs,
    activeTabId,
    secondaryTabId,
    splitMode,
    activePane,
    setActivePane,
    viewerNotesOpen,
    closeTab,
    setViewerNotesOpen,
  } = useApp();

  const primaryTab = openTabs.find((t) => t.id === activeTabId) ?? openTabs[0] ?? null;
  const secondaryTab = splitMode
    ? openTabs.find((t) => t.id === secondaryTabId) ??
      openTabs.find((t) => t.id !== primaryTab?.id) ??
      primaryTab
    : null;

  if (!primaryTab) {
    return null;
  }

  const focusedTab = activePane === 1 && secondaryTab ? secondaryTab : primaryTab;

  return (
    <div
      aria-label="Integrated document viewer"
      className="flex h-full min-h-0 min-w-0 w-full flex-1 overflow-hidden"
    >
      <div
        className={cn(
          'min-w-0 flex-1 h-full min-h-0',
          splitMode && secondaryTab
            ? 'grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-default)]'
            : 'flex flex-col',
        )}
      >
        <div
          onMouseDown={() => setActivePane(0)}
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
            splitMode && activePane === 0 ? 'ring-1 ring-inset ring-[var(--accent)]/40' : '',
          )}
        >
          <ErrorBoundary
            scope="Document Viewer"
            resetKey={primaryTab.id}
            secondaryActionLabel="Close Tab"
            onSecondaryAction={() => closeTab(primaryTab.id)}
          >
            <Suspense fallback={<ViewerFallback />}>
              <ViewerSurface tab={primaryTab} />
            </Suspense>
          </ErrorBoundary>
        </div>

        {splitMode && secondaryTab ? (
          <div
            onMouseDown={() => setActivePane(1)}
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
              activePane === 1 ? 'ring-1 ring-inset ring-[var(--accent)]/40' : '',
            )}
          >
            <ErrorBoundary
              scope="Document Viewer"
              resetKey={secondaryTab.id}
              secondaryActionLabel="Close Tab"
              onSecondaryAction={() => closeTab(secondaryTab.id)}
            >
              <Suspense fallback={<ViewerFallback />}>
                <ViewerSurface tab={secondaryTab} />
              </Suspense>
            </ErrorBoundary>
          </div>
        ) : null}
      </div>

      {viewerNotesOpen ? (
        <ErrorBoundary
          scope="Notes Panel"
          resetKey={focusedTab.id}
          secondaryActionLabel="Hide Notes Panel"
          onSecondaryAction={() => setViewerNotesOpen(false)}
        >
          <Suspense fallback={null}>
            <ViewerNotesPanel tab={focusedTab} />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </div>
  );
}
