import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Maximize,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { useApp } from '@/context/appContextStore';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import { extractErrorMessage, readBinaryFile } from '@/lib/tauri';
import { binaryPreviewCache, buildFileCacheKey } from '@/lib/previewCache';
import type { ViewerTab } from '@/types/viewer';
import { decodeBase64ToBytes } from './base64';

export function ImageViewer({ tab }: { tab: ViewerTab }) {
  const { openFileDefault } = useApp();

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [fitToScreen, setFitToScreen] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileCacheKey = buildFileCacheKey(tab.file);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function loadImage() {
      setLoading(true);
      setErrorMsg(null);
      try {
        let entry = binaryPreviewCache.get(fileCacheKey);
        if (!entry) {
          const binary = await readBinaryFile(tab.file.id, 50 * 1024 * 1024);
          if (!active) return;
          const bytes = decodeBase64ToBytes(binary.dataBase64);
          entry = { bytes, mimeType: binary.mimeType };
          binaryPreviewCache.set(fileCacheKey, entry, bytes.byteLength);
        }

        const mime =
          entry.mimeType ||
          (tab.file.extension.toLowerCase() === 'svg' ? 'image/svg+xml' : 'image/png');
        const blob = new Blob([entry.bytes.buffer as ArrayBuffer], { type: mime });
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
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

    void loadImage();

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [fileCacheKey, tab.file.extension, tab.file.id]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Badge tone="neutral">Image</Badge>
          <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
            {tab.file.name}
          </span>
          {dimensions ? (
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {dimensions.width} × {dimensions.height}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <IconButton
            label="Zoom out"
            onClick={() => {
              setFitToScreen(false);
              setZoom((z) => Math.max(0.1, Number((z - 0.25).toFixed(2))));
            }}
            size="sm"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </IconButton>
          <span className="w-12 text-center text-[11px] text-[var(--text-secondary)] tabular-nums">
            {fitToScreen ? 'Fit' : `${Math.round(zoom * 100)}%`}
          </span>
          <IconButton
            label="Zoom in"
            onClick={() => {
              setFitToScreen(false);
              setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))));
            }}
            size="sm"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </IconButton>

          <Button
            variant={fitToScreen ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setFitToScreen(true)}
          >
            <Maximize className="h-3.5 w-3.5" />
            <span>Fit</span>
          </Button>
          <Button
            variant={!fitToScreen && zoom === 1 ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => {
              setFitToScreen(false);
              setZoom(1);
            }}
          >
            100%
          </Button>

          <IconButton
            label="Rotate counter-clockwise"
            onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
            size="sm"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton
            label="Rotate clockwise"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            size="sm"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </IconButton>

          <Button variant="ghost" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Externally</span>
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-[12px] text-[var(--status-err)]"
        >
          <span>{errorMsg}</span>
          <Button variant="secondary" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            Open Externally
          </Button>
        </div>
      ) : loading || !objectUrl ? (
        <div className="flex flex-1 items-center justify-center text-[12px] text-[var(--text-muted)]">
          Loading image…
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center overflow-auto bg-[var(--bg-canvas)] p-6">
          <img
            src={objectUrl}
            alt={tab.file.name}
            onLoad={(e) => {
              setDimensions({
                width: e.currentTarget.naturalWidth,
                height: e.currentTarget.naturalHeight,
              });
            }}
            style={{
              transform: `rotate(${rotation}deg) scale(${fitToScreen ? 1 : zoom})`,
              maxWidth: fitToScreen ? '100%' : 'none',
              maxHeight: fitToScreen ? '100%' : 'none',
            }}
            className="rounded-[4px] object-contain shadow-sm transition-transform duration-150"
          />
        </div>
      )}

      {/* Metadata footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-1.5 text-[11px] text-[var(--text-muted)] shrink-0">
        <span>
          {tab.file.extension ? `.${tab.file.extension.toUpperCase()}` : 'IMAGE'} ·{' '}
          {formatBytes(tab.file.sizeBytes)}
        </span>
        <span>
          Rotation: {rotation}° · Modified {formatRelativeTime(tab.file.modifiedAt)}
        </span>
      </div>
    </div>
  );
}
