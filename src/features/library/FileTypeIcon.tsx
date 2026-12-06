import {
  Archive,
  File,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type { FileCategory } from '@/types/file';

export function FileTypeIcon({
  category,
  extension,
  className,
}: {
  category: FileCategory;
  extension?: string;
  className?: string;
}) {
  const ext = extension?.toLowerCase();
  const baseClass = cn('h-4 w-4 shrink-0', className);

  if (ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls') {
    return <FileSpreadsheet className={cn(baseClass, 'text-[var(--status-ok)]')} strokeWidth={1.7} />;
  }

  switch (category) {
    case 'document':
      return <FileText className={cn(baseClass, 'text-[var(--accent)]')} strokeWidth={1.7} />;
    case 'code':
      return <FileCode2 className={cn(baseClass, 'text-[var(--status-warn)]')} strokeWidth={1.7} />;
    case 'image':
      return <ImageIcon className={cn(baseClass, 'text-[var(--text-secondary)]')} strokeWidth={1.7} />;
    case 'archive':
      return <Archive className={cn(baseClass, 'text-[var(--text-muted)]')} strokeWidth={1.7} />;
    default:
      return <File className={cn(baseClass, 'text-[var(--text-muted)]')} strokeWidth={1.7} />;
  }
}
