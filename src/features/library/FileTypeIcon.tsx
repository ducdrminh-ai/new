import type { CSSProperties } from 'react';
import {
  Archive,
  File,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type { FileCategory } from '@/types/file';

interface BadgeStyleSpec {
  icon: LucideIcon;
  fgVar: string;
  bgVar: string;
}

function resolveFileBadgeSpec(category: FileCategory, ext?: string): BadgeStyleSpec {
  switch (ext) {
    case 'pdf':
      return { icon: FileText, fgVar: 'var(--ft-pdf-fg)', bgVar: 'var(--ft-pdf-bg)' };
    case 'c':
    case 'h':
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
    case 'hh':
    case 'ts':
    case 'tsx':
      return {
        icon: FileCode2,
        fgVar: 'var(--ft-code-blue-fg)',
        bgVar: 'var(--ft-code-blue-bg)',
      };
    case 'xlsx':
    case 'xls':
    case 'csv':
    case 'tsv':
      return {
        icon: FileSpreadsheet,
        fgVar: 'var(--ft-sheet-fg)',
        bgVar: 'var(--ft-sheet-bg)',
      };
    case 'docx':
    case 'doc':
    case 'rtf':
    case 'odt':
      return { icon: FileText, fgVar: 'var(--ft-docx-fg)', bgVar: 'var(--ft-docx-bg)' };
    case 'py':
    case 'rs':
    case 'go':
    case 'java':
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
    case 'sh':
    case 'zsh':
    case 'json':
    case 'yaml':
    case 'yml':
    case 'toml':
      return {
        icon: FileCode2,
        fgVar: 'var(--ft-script-fg)',
        bgVar: 'var(--ft-script-bg)',
      };
    case 'md':
    case 'mdx':
    case 'txt':
      return { icon: FileText, fgVar: 'var(--ft-md-fg)', bgVar: 'var(--ft-md-bg)' };
  }

  switch (category) {
    case 'document':
      return { icon: FileText, fgVar: 'var(--ft-md-fg)', bgVar: 'var(--ft-md-bg)' };
    case 'code':
      return { icon: FileCode2, fgVar: 'var(--ft-code-blue-fg)', bgVar: 'var(--ft-code-blue-bg)' };
    case 'image':
      return { icon: ImageIcon, fgVar: 'var(--ft-img-fg)', bgVar: 'var(--ft-img-bg)' };
    case 'archive':
      return { icon: Archive, fgVar: 'var(--ft-arc-fg)', bgVar: 'var(--ft-arc-bg)' };
    default:
      return { icon: File, fgVar: 'var(--ft-other-fg)', bgVar: 'var(--ft-other-bg)' };
  }
}

export function FileTypeIcon({
  category,
  extension,
  size = 'md',
  className,
}: {
  category: FileCategory;
  extension?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const ext = extension?.trim().toLowerCase().replace(/^\./, '');
  const spec = resolveFileBadgeSpec(category, ext);
  const Icon = spec.icon;

  const boxSizeClass =
    size === 'sm'
      ? 'h-4 w-4 rounded-[4px]'
      : size === 'lg'
        ? 'h-7 w-7 rounded-[6px]'
        : 'h-6 w-6 rounded-[5px]';

  const iconSizeClass =
    size === 'sm' ? 'h-2.5 w-2.5' : size === 'lg' ? 'h-4 w-4' : 'h-3.5 w-3.5';

  const style: CSSProperties = {
    color: spec.fgVar,
    backgroundColor: spec.bgVar,
  };

  return (
    <span
      aria-hidden="true"
      data-file-ext={ext || category}
      style={style}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        boxSizeClass,
        className,
      )}
    >
      <Icon className={iconSizeClass} strokeWidth={1.85} />
    </span>
  );
}
