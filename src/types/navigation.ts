export type NavSectionId =
  | 'overview'
  | 'recent'
  | 'favorites'
  | 'all-files'
  | 'documents'
  | 'code'
  | 'images'
  | 'archives'
  | 'other-files'
  | 'collections'
  | 'workspaces'
  | 'notes'
  | 'settings';

export type NavGroupId = 'home' | 'library' | 'collections' | 'workspaces' | 'notes' | 'system';

export interface NavSectionMeta {
  id: NavSectionId;
  group: NavGroupId;
  label: string;
  description: string;
  shortcut?: string;
}

export const NAV_SECTIONS: readonly NavSectionMeta[] = [
  {
    id: 'overview',
    group: 'home',
    label: 'Overview',
    description: 'Immediate access to recent files, pinned favorites, workspaces, and index health.',
  },
  {
    id: 'recent',
    group: 'home',
    label: 'Recent',
    description: 'Files recently opened or modified across your indexed folders.',
  },
  {
    id: 'favorites',
    group: 'home',
    label: 'Favorites',
    description: 'Starred files, notes, and references pinned for quick recall.',
  },
  {
    id: 'all-files',
    group: 'library',
    label: 'All Files',
    description: 'Unified index of every file inside explicitly selected directories.',
  },
  {
    id: 'documents',
    group: 'library',
    label: 'Documents',
    description: 'PDF, Markdown, plain text, DOCX, and structured CSV documents.',
  },
  {
    id: 'code',
    group: 'library',
    label: 'Code',
    description: 'Source files across Python, C/C++, Rust, TypeScript, Java, JSON, and YAML.',
  },
  {
    id: 'images',
    group: 'library',
    label: 'Images',
    description: 'PNG, JPEG, WebP, SVG, and visual assets kept in their native folders.',
  },
  {
    id: 'archives',
    group: 'library',
    label: 'Archives',
    description: 'Compressed packages and archives (.zip, .tar.gz, .7z, .xz).',
  },
  {
    id: 'other-files',
    group: 'library',
    label: 'Other Files',
    description: 'Datasets, binaries, weights, and specialized formats without an inline preview.',
  },
  {
    id: 'collections',
    group: 'collections',
    label: 'Collections',
    description: 'Virtual cross-folder groups referencing original filesystem paths without duplication.',
  },
  {
    id: 'workspaces',
    group: 'workspaces',
    label: 'Workspaces',
    description: 'Focused project environments uniting files, collections, and project notes.',
  },
  {
    id: 'notes',
    group: 'notes',
    label: 'All Notes',
    description: 'Independent Markdown notes, file-linked thoughts, and PDF page references.',
  },
  {
    id: 'settings',
    group: 'system',
    label: 'Settings',
    description: 'Theme preferences, workspace layout, indexed directory exclusions, and storage info.',
  },
] as const;

export function getSectionMeta(id: NavSectionId): NavSectionMeta {
  return NAV_SECTIONS.find((section) => section.id === id) ?? NAV_SECTIONS[0];
}
