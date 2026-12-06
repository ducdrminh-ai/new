import { useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import { ExternalLink, FileText } from 'lucide-react';
import mammoth from 'mammoth';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/context/appContextStore';
import { buildFileCacheKey, docxHtmlCache } from '@/lib/previewCache';
import { extractErrorMessage, readBinaryFile } from '@/lib/tauri';
import type { ViewerTab } from '@/types/viewer';
import { decodeBase64ToBytes } from './base64';

export function DocxViewer({ tab }: { tab: ViewerTab }) {
  const { openFileDefault } = useApp();

  const [html, setHtml] = useState<string>('');
  const [warningsCount, setWarningsCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileCacheKey = buildFileCacheKey(tab.file);

  useEffect(() => {
    let active = true;

    async function loadDocx() {
      const cached = docxHtmlCache.get(fileCacheKey);
      if (cached) {
        setHtml(cached.html);
        setWarningsCount(cached.warningsCount);
        setErrorMsg(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const binary = await readBinaryFile(tab.file.id, 15 * 1024 * 1024);
        if (!active) return;

        const bytes = decodeBase64ToBytes(binary.dataBase64);
        const arrayBuffer = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;

        const result = await mammoth.convertToHtml({ arrayBuffer });
        if (!active) return;

        const sanitized = DOMPurify.sanitize(result.value);
        const warnCount = result.messages.filter((m) => m.type === 'warning').length;
        docxHtmlCache.set(
          fileCacheKey,
          { html: sanitized, warningsCount: warnCount },
          sanitized.length * 2,
        );
        setHtml(sanitized);
        setWarningsCount(warnCount);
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

    void loadDocx();
    return () => {
      active = false;
    };
  }, [fileCacheKey, tab.file.id]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Badge tone="neutral">DOCX</Badge>
          <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
            {tab.file.name}
          </span>
          <Badge tone="neutral">Read-Only Preview</Badge>
          {warningsCount > 0 ? (
            <Badge tone="warn" className="tabular-nums">
              {warningsCount} formatting {warningsCount === 1 ? 'note' : 'notes'}
            </Badge>
          ) : null}
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => void openFileDefault(tab.file.id)}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Open Externally</span>
        </Button>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-[12px] text-[var(--status-err)]"
        >
          <FileText className="h-6 w-6 text-[var(--text-muted)]" />
          <span>{errorMsg}</span>
          <Button variant="primary" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Externally</span>
          </Button>
        </div>
      ) : loading ? (
        <div className="flex flex-1 items-center justify-center text-[12px] text-[var(--text-muted)]">
          Converting Word document…
        </div>
      ) : html.trim().length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-[12px] text-[var(--text-muted)]">
          <FileText className="h-6 w-6" />
          <span>Document preview has no extractable body text.</span>
          <Button variant="secondary" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            Open Externally
          </Button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-8 py-6">
          <article
            aria-label={`${tab.file.name} preview`}
            className="fp-prose mx-auto"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </div>
      )}
    </div>
  );
}
