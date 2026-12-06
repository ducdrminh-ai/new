import { ExternalLink, FileQuestion, FolderOpen } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { KeyValueRow } from '@/components/ui/KeyValueRow';
import { useApp } from '@/context/appContextStore';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import type { ViewerTab } from '@/types/viewer';

export function UnsupportedViewer({ tab }: { tab: ViewerTab }) {
  const { openFileDefault, revealFileInFolder } = useApp();

  return (
    <div className="flex h-full items-center justify-center bg-[var(--bg-canvas)] p-6">
      <div className="w-full max-w-[460px] space-y-4 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
            <FileQuestion className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
              {tab.file.name}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="neutral">{tab.file.category}</Badge>
              {tab.file.extension ? (
                <Badge tone="neutral" className="font-mono-code">
                  .{tab.file.extension}
                </Badge>
              ) : null}
            </div>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Inline preview is not supported for this binary format. Open it directly with your
              default system application.
            </p>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1">
          <KeyValueRow label="Size" value={formatBytes(tab.file.sizeBytes)} />
          <KeyValueRow label="Modified" value={formatRelativeTime(tab.file.modifiedAt)} />
          <KeyValueRow label="Location" value={tab.file.path} mono />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void revealFileInFolder(tab.file.id)}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Reveal in Folder</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void openFileDefault(tab.file.id)}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Externally</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
