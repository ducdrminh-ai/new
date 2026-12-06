import { useCallback, useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Highlighter,
  Maximize2,
  Minimize2,
  NotebookPen,
  PanelLeft,
  Search,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  getDocument,
  GlobalWorkerOptions,
  Util,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { useApp } from '@/context/appContextStore';
import { binaryPreviewCache, buildFileCacheKey, pdfThumbnailCache } from '@/lib/previewCache';
import {
  createNote,
  createPdfAnnotation,
  deletePdfAnnotation,
  extractErrorMessage,
  listPdfAnnotations,
  readBinaryFile,
} from '@/lib/tauri';
import type { PdfAnnotationRecord, ViewerTab } from '@/types/viewer';
import { decodeBase64ToBytes } from './base64';

try {
  if (GlobalWorkerOptions && !GlobalWorkerOptions.workerSrc) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
} catch {
  // Ignore worker configuration error in restricted mock environments.
}

interface PdfTextSpan {
  str: string;
  left: number;
  top: number;
  fontSize: number;
  width: number;
}

type FitMode = 'custom' | 'fit-width' | 'fit-page';

function PdfPageThumbnail({
  pdfDoc,
  pageNumber,
  fileCacheKey,
}: {
  pdfDoc: PDFDocumentProxy | null;
  pageNumber: number;
  fileCacheKey: string;
}) {
  const thumbKey = `${fileCacheKey}:thumb:${pageNumber}`;
  const [src, setSrc] = useState<string | null>(() => pdfThumbnailCache.get(thumbKey) ?? null);

  useEffect(() => {
    let active = true;
    const cached = pdfThumbnailCache.get(thumbKey);
    if (cached) {
      const timer = window.setTimeout(() => {
        if (active) setSrc(cached);
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }

    if (!pdfDoc) {
      return;
    }

    let renderTask: RenderTask | null = null;
    void (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (!active) return;
        const viewport = page.getViewport({ scale: 0.22 });
        if (typeof document === 'undefined') return;
        const offscreen = document.createElement('canvas');
        const ctx = offscreen.getContext('2d');
        if (!ctx) return;
        offscreen.width = Math.max(1, Math.floor(viewport.width));
        offscreen.height = Math.max(1, Math.floor(viewport.height));
        renderTask = page.render({ canvas: offscreen, canvasContext: ctx, viewport });
        await renderTask.promise;
        if (!active) return;
        const dataUrl = offscreen.toDataURL('image/jpeg', 0.72);
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          pdfThumbnailCache.set(thumbKey, dataUrl, dataUrl.length);
          setSrc(dataUrl);
        }
      } catch {
        // Ignore when offscreen 2D canvas is unavailable (e.g. jsdom).
      }
    })();

    return () => {
      active = false;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancellation errors on completed thumbnail render.
      }
    };
  }, [pdfDoc, pageNumber, thumbKey]);

  if (!src) {
    return (
      <div className="flex h-[62px] w-full items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-[10px] text-[var(--text-muted)] tabular-nums">
        {pageNumber}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt=""
      className="h-[62px] w-full rounded-[3px] border border-[var(--border-subtle)] bg-white object-contain"
    />
  );
}

export function PdfViewer({ tab }: { tab: ViewerTab }) {
  const {
    openFileDefault,
    updateTabState,
    pdfJumpRequest,
    setViewerNotesOpen,
    setActiveNoteId,
    bumpNotesRefresh,
    notesRefreshTick,
  } = useApp();

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(() => {
    try {
      const parsed = JSON.parse(tab.stateJson) as { page?: number };
      return parsed.page && parsed.page >= 1 ? parsed.page : 1;
    } catch {
      return 1;
    }
  });
  const [draftPageInput, setDraftPageInput] = useState<string | null>(null);
  const [scale, setScale] = useState<number>(1.15);
  const [fitMode, setFitMode] = useState<FitMode>('custom');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [sidebarTab, setSidebarTab] = useState<'pages' | 'annotations'>('pages');
  const [annotations, setAnnotations] = useState<PdfAnnotationRecord[]>([]);
  const [textSpans, setTextSpans] = useState<PdfTextSpan[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMatches, setSearchMatches] = useState<number[]>([]);
  const [matchCursor, setMatchCursor] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pagesListRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  const fileCacheKey = buildFileCacheKey(tab.file);
  const pageInput = draftPageInput ?? String(pageNumber);

  // eslint-disable-next-line react-hooks/incompatible-library
  const pageThumbVirtualizer = useVirtualizer({
    count: sidebarTab === 'pages' ? numPages : 0,
    getScrollElement: () => pagesListRef.current,
    estimateSize: () => 112,
    overscan: 4,
    initialRect: { width: 184, height: 520 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return;
      const measure = () => {
        cb({
          width: el.clientWidth || 184,
          height: el.clientHeight || 520,
        });
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    },
  });

  const refreshAnnotations = useCallback(async () => {
    try {
      const rows = await listPdfAnnotations(tab.file.id);
      setAnnotations(rows);
    } catch {
      setAnnotations([]);
    }
  }, [tab.file.id]);

  // Load PDF document & annotations
  useEffect(() => {
    let active = true;
    let loadingTask: PDFDocumentLoadingTask | null = null;
    let loadedDoc: PDFDocumentProxy | null = null;

    async function load() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const cachedBinary = binaryPreviewCache.get(fileCacheKey);
        const [binaryEntry, existingAnnotations] = await Promise.all([
          cachedBinary
            ? Promise.resolve(cachedBinary)
            : readBinaryFile(tab.file.id, 50 * 1024 * 1024).then((bin) => {
                const decoded = decodeBase64ToBytes(bin.dataBase64);
                const entry = { bytes: decoded, mimeType: bin.mimeType };
                binaryPreviewCache.set(fileCacheKey, entry, decoded.byteLength);
                return entry;
              }),
          listPdfAnnotations(tab.file.id).catch(() => []),
        ]);
        if (!active) return;

        // Copy cached bytes because PDF.js transfers ownership to its worker.
        loadingTask = getDocument({ data: binaryEntry.bytes.slice() });
        const doc = await loadingTask.promise;
        if (!active) {
          await loadingTask.destroy();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setAnnotations(existingAnnotations);
        setPageNumber((prev) => Math.min(Math.max(1, prev), Math.max(1, doc.numPages)));
      } catch (err) {
        if (active) {
          setErrorMsg(extractErrorMessage(err));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
      renderTaskRef.current?.cancel();
      if (loadedDoc) {
        void loadedDoc.cleanup();
      }
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [fileCacheKey, tab.file.id]);

  // Render active page + selectable text layer
  useEffect(() => {
    let active = true;
    const doc = pdfDoc;
    if (!doc || pageNumber < 1 || pageNumber > doc.numPages) {
      return;
    }

    async function renderPage(activeDoc: PDFDocumentProxy) {
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // Ignore cancellation errors on completed tasks.
      }

      try {
        const page = await activeDoc.getPage(pageNumber);
        if (!active) return;

        const baseViewport = page.getViewport({ scale: 1 });
        let targetScale = scale;

        if (stageRef.current) {
          const availW = Math.max(320, stageRef.current.clientWidth - 48);
          const availH = Math.max(320, stageRef.current.clientHeight - 48);
          if (fitMode === 'fit-width' && baseViewport.width > 0) {
            targetScale = Number((availW / baseViewport.width).toFixed(2));
          } else if (
            fitMode === 'fit-page' &&
            baseViewport.width > 0 &&
            baseViewport.height > 0
          ) {
            targetScale = Number(
              Math.min(availW / baseViewport.width, availH / baseViewport.height).toFixed(2),
            );
          }
        }

        const viewport = page.getViewport({ scale: targetScale });
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
          canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
          canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const task = page.render({ canvas, canvasContext: ctx, viewport });
            renderTaskRef.current = task;
            await task.promise.catch(() => {});
          }
        }

        const textContent = await page.getTextContent();
        if (!active) return;

        const spans: PdfTextSpan[] = [];
        for (const item of textContent.items) {
          if ('str' in item && item.str.trim()) {
            const rawTransform = 'transform' in item ? item.transform : undefined;
            if (Array.isArray(rawTransform) && rawTransform.length === 6) {
              const tx = Util.transform(viewport.transform, rawTransform);
              const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
              spans.push({
                str: item.str,
                left: tx[4],
                top: tx[5] - fontHeight,
                fontSize: fontHeight,
                width: ('width' in item ? item.width : 40) * viewport.scale,
              });
            } else {
              spans.push({
                str: item.str,
                left: 16,
                top: 16 + spans.length * 18,
                fontSize: 12,
                width: 240,
              });
            }
          }
        }
        setTextSpans(spans);
      } catch {
        // Ignore transient cancellation or test canvas unavailability.
      }
    }

    void renderPage(doc);

    return () => {
      active = false;
    };
  }, [fitMode, pageNumber, pdfDoc, scale]);

  const goToPage = useCallback(
    (next: number) => {
      const clamped = Math.min(Math.max(1, next), Math.max(1, numPages));
      setPageNumber(clamped);
      setDraftPageInput(null);
      updateTabState(tab.id, JSON.stringify({ page: clamped }));
    },
    [numPages, tab.id, updateTabState],
  );

  useEffect(() => {
    if (!pdfJumpRequest || pdfJumpRequest.fileId !== tab.file.id || numPages === 0) {
      return;
    }
    const targetPage = pdfJumpRequest.page;
    const timer = window.setTimeout(() => {
      goToPage(targetPage);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [goToPage, numPages, pdfJumpRequest, tab.file.id]);

  useEffect(() => {
    let active = true;
    listPdfAnnotations(tab.file.id)
      .then((rows) => {
        if (active) setAnnotations(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [notesRefreshTick, tab.file.id]);

  // Search across all PDF pages
  useEffect(() => {
    let active = true;
    const q = searchQuery.trim().toLowerCase();
    const doc = pdfDoc;

    if (!doc || !q) {
      const clearTimer = window.setTimeout(() => {
        if (active) {
          setSearchMatches([]);
          setMatchCursor(0);
        }
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(clearTimer);
      };
    }

    const timer = window.setTimeout(async () => {
      const matchingPages: number[] = [];
      for (let p = 1; p <= doc.numPages; p += 1) {
        if (!active) return;
        const page = await doc.getPage(p);
        const text = await page.getTextContent();
        const combined = text.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .toLowerCase();
        if (combined.includes(q)) {
          matchingPages.push(p);
        }
      }
      if (!active) return;
      setSearchMatches(matchingPages);
      setMatchCursor(0);
      if (matchingPages.length > 0) {
        goToPage(matchingPages[0]);
      }
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [goToPage, pdfDoc, searchQuery]);

  const stepSearchMatch = (delta: 1 | -1) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (matchCursor + delta + searchMatches.length) % searchMatches.length;
    setMatchCursor(nextIdx);
    goToPage(searchMatches[nextIdx]);
  };

  const handleAddAnnotation = async (annotationType: 'bookmark' | 'highlight') => {
    const selectionText =
      typeof window !== 'undefined' ? window.getSelection()?.toString().trim() ?? '' : '';
    const defaultLabel =
      annotationType === 'bookmark'
        ? `Bookmark on page ${pageNumber}`
        : selectionText.slice(0, 80) || `Highlight on page ${pageNumber}`;

    try {
      await createPdfAnnotation({
        fileId: tab.file.id,
        pageNumber,
        annotationType,
        label: defaultLabel,
        color: annotationType === 'bookmark' ? '#5B8DEF' : '#D99B38',
      });
      await refreshAnnotations();
      setSidebarOpen(true);
      setSidebarTab('annotations');
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleAddPageNote = async () => {
    setErrorMsg(null);
    try {
      const title = `${tab.file.name} · Page ${pageNumber}`;
      const created = await createNote({
        title,
        contentMd: '',
        fileId: tab.file.id,
        pdfPage: pageNumber,
      });
      await createPdfAnnotation({
        fileId: tab.file.id,
        pageNumber,
        annotationType: 'note_anchor',
        label: title,
        color: '#5B8DEF',
        noteId: created.id,
      }).catch(() => {});
      setActiveNoteId(created.id);
      setViewerNotesOpen(true);
      bumpNotesRefresh();
      await refreshAnnotations();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const handleDeleteAnnotation = async (id: string) => {
    try {
      await deletePdfAnnotation(id);
      await refreshAnnotations();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const toggleFullscreen = async () => {
    if (typeof document === 'undefined') return;
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        await rootRef.current?.requestFullscreen?.();
      } catch {
        // Fallback CSS fullscreen active even when native Fullscreen API is unavailable.
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore fullscreen exit rejection.
        }
      }
    }
  };

  return (
    <div
      ref={rootRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[var(--bg-canvas)]'
          : 'flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]'
      }
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <IconButton
            label="Toggle PDF sidebar"
            active={sidebarOpen}
            onClick={() => setSidebarOpen((v) => !v)}
            size="sm"
          >
            <PanelLeft className="h-4 w-4" />
          </IconButton>

          <Badge tone="neutral">PDF</Badge>

          <div className="flex items-center gap-1 ml-1">
            <IconButton
              label="Previous page"
              disabled={pageNumber <= 1}
              onClick={() => goToPage(pageNumber - 1)}
              size="sm"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </IconButton>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Number.parseInt(pageInput, 10);
                if (Number.isFinite(parsed)) {
                  goToPage(parsed);
                }
              }}
              className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]"
            >
              <input
                type="text"
                aria-label="PDF page number"
                value={pageInput}
                onChange={(e) => setDraftPageInput(e.target.value)}
                onBlur={() => setDraftPageInput(null)}
                className="h-6 w-10 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1 text-center text-[11px] text-[var(--text-primary)] tabular-nums"
              />
              <span className="tabular-nums">/ {numPages || '—'}</span>
            </form>
            <IconButton
              label="Next page"
              disabled={numPages === 0 || pageNumber >= numPages}
              onClick={() => goToPage(pageNumber + 1)}
              size="sm"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </IconButton>
          </div>

          <div className="ml-2 flex items-center gap-1">
            <IconButton
              label="Zoom out"
              onClick={() => {
                setFitMode('custom');
                setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))));
              }}
              size="sm"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </IconButton>
            <span className="w-11 text-center text-[11px] text-[var(--text-secondary)] tabular-nums">
              {fitMode === 'fit-width'
                ? 'Width'
                : fitMode === 'fit-page'
                  ? 'Page'
                  : `${Math.round(scale * 100)}%`}
            </span>
            <IconButton
              label="Zoom in"
              onClick={() => {
                setFitMode('custom');
                setScale((s) => Math.min(3, Number((s + 0.15).toFixed(2))));
              }}
              size="sm"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </IconButton>
            <Button
              variant={fitMode === 'fit-width' ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => setFitMode('fit-width')}
            >
              Fit Width
            </Button>
            <Button
              variant={fitMode === 'fit-page' ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => setFitMode('fit-page')}
            >
              Fit Page
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 h-7">
            <Search className="h-3 w-3 text-[var(--text-muted)]" />
            <input
              type="search"
              aria-label="Search inside PDF"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find in PDF…"
              className="w-28 bg-transparent text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {searchMatches.length > 0 ? (
              <div className="flex items-center gap-0.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                <span>
                  {matchCursor + 1}/{searchMatches.length}
                </span>
                <button
                  type="button"
                  aria-label="Previous search match"
                  onClick={() => stepSearchMatch(-1)}
                  className="px-0.5 hover:text-[var(--text-primary)]"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label="Next search match"
                  onClick={() => stepSearchMatch(1)}
                  className="px-0.5 hover:text-[var(--text-primary)]"
                >
                  ↓
                </button>
              </div>
            ) : null}
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleAddAnnotation('bookmark')}
            title="Bookmark current page"
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>Bookmark</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleAddAnnotation('highlight')}
            title="Save highlight annotation"
          >
            <Highlighter className="h-3.5 w-3.5" />
            <span>Highlight</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleAddPageNote()}
            title="Create note anchored to this page"
          >
            <NotebookPen className="h-3.5 w-3.5" />
            <span>Page Note</span>
          </Button>
          <IconButton
            label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen reading mode'}
            onClick={() => void toggleFullscreen()}
            size="sm"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </IconButton>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void openFileDefault(tab.file.id)}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Externally</span>
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-[var(--status-err)]/40 bg-[var(--bg-surface)] px-4 py-2 text-[12px] text-[var(--status-err)]"
        >
          <span>{errorMsg}</span>
          <Button variant="secondary" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            Open Externally
          </Button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Thumbnails & Annotations sidebar */}
        {sidebarOpen ? (
          <aside
            aria-label="PDF pages and annotations"
            className="flex w-[200px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
          >
            <div className="flex border-b border-[var(--border-subtle)] p-1.5 gap-1">
              <button
                type="button"
                onClick={() => setSidebarTab('pages')}
                className={`flex-1 rounded-[4px] py-1 text-[11px] font-medium ${
                  sidebarTab === 'pages'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                Pages ({numPages})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('annotations')}
                className={`flex-1 rounded-[4px] py-1 text-[11px] font-medium ${
                  sidebarTab === 'annotations'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                Notes ({annotations.length})
              </button>
            </div>

            <div ref={pagesListRef} className="flex-1 overflow-y-auto p-2">
              {sidebarTab === 'pages' ? (
                <div
                  style={{
                    height: `${pageThumbVirtualizer.getTotalSize()}px`,
                    position: 'relative',
                    width: '100%',
                  }}
                >
                  {pageThumbVirtualizer.getVirtualItems().map((virtualRow) => {
                    const p = virtualRow.index + 1;
                    const isCurrent = p === pageNumber;
                    const isSearchHit = searchMatches.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => goToPage(p)}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: `${virtualRow.size - 6}px`,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                        className={`flex flex-col justify-between rounded-[5px] border px-2 py-1.5 text-[11px] transition-colors ${
                          isCurrent
                            ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <PdfPageThumbnail
                          pdfDoc={pdfDoc}
                          pageNumber={p}
                          fileCacheKey={fileCacheKey}
                        />
                        <div className="flex w-full items-center justify-between gap-1 pt-1">
                          <span>Page {p}</span>
                          {isSearchHit ? <Badge tone="accent">Match</Badge> : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : annotations.length === 0 ? (
                <p className="px-1 py-2 text-[11px] text-[var(--text-muted)]">
                  No bookmarks or highlights yet. Use the toolbar above to bookmark a page or save a
                  selection.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {annotations.map((ann) => (
                    <div
                      key={ann.id}
                      className="group rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => goToPage(ann.pageNumber)}
                          className="font-medium text-[var(--accent)] hover:underline"
                        >
                          Page {ann.pageNumber} · {ann.annotationType}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete annotation ${ann.label}`}
                          onClick={() => void handleDeleteAnnotation(ann.id)}
                          className="text-[var(--text-muted)] hover:text-[var(--status-err)]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <p className="mt-1 text-[var(--text-secondary)] break-words">{ann.label}</p>
                      {ann.noteId ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!ann.noteId) return;
                            setActiveNoteId(ann.noteId);
                            setViewerNotesOpen(true);
                          }}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:border-[var(--border-strong)]"
                        >
                          <NotebookPen className="h-2.5 w-2.5" />
                          Open Note
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        ) : null}

        {/* PDF Canvas & Selectable Text Layer */}
        <div
          ref={stageRef}
          className="flex flex-1 items-start justify-center overflow-auto bg-[var(--bg-canvas)] p-6"
        >
          {loading ? (
            <div className="self-center text-[12px] text-[var(--text-muted)]">
              Rendering PDF document…
            </div>
          ) : (
            <div className="relative inline-block rounded-[4px] border border-[var(--border-default)] bg-white shadow-sm">
              <canvas ref={canvasRef} className="block" />
              <div
                aria-label={`PDF page ${pageNumber} text`}
                className="pointer-events-auto absolute inset-0 overflow-hidden select-text"
              >
                {textSpans.map((span, idx) => (
                  <span
                    key={idx}
                    style={{
                      position: 'absolute',
                      left: `${span.left}px`,
                      top: `${span.top}px`,
                      fontSize: `${span.fontSize}px`,
                      width: `${span.width}px`,
                      color: 'transparent',
                      lineHeight: 1,
                      whiteSpace: 'pre',
                    }}
                  >
                    {span.str}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
