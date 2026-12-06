import type { FileRecord } from './file';

export type ViewerKind =
  | 'markdown'
  | 'text'
  | 'pdf'
  | 'code'
  | 'image'
  | 'csv'
  | 'docx'
  | 'unsupported';

export interface TextFilePayload {
  fileId: string;
  name: string;
  path: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: string | null;
  content: string;
}

export interface BinaryFilePayload {
  fileId: string;
  name: string;
  path: string;
  extension: string;
  mimeType: string | null;
  sizeBytes: number;
  modifiedAt: string | null;
  dataBase64: string;
}

export interface SaveTextFileResult {
  fileId: string;
  sizeBytes: number;
  modifiedAt: string | null;
}

export type PdfAnnotationType = 'highlight' | 'bookmark' | 'note_anchor';

export interface PdfAnnotationRecord {
  id: string;
  fileId: string;
  pageNumber: number;
  annotationType: PdfAnnotationType;
  label: string;
  color: string;
  rectsJson: string;
  noteId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePdfAnnotationInput {
  fileId: string;
  pageNumber: number;
  annotationType: PdfAnnotationType;
  label?: string;
  color?: string;
  rectsJson?: string;
  noteId?: string | null;
}

export interface OpenTabRecord {
  id: string;
  tabType: 'file' | 'note' | 'workspace';
  entityId: string;
  title: string;
  paneIndex: number;
  sortOrder: number;
  isActive: boolean;
  stateJson: string;
  updatedAt: string;
}

export interface ViewerTab {
  id: string;
  tabType: 'file';
  file: FileRecord;
  viewerKind: ViewerKind;
  dirty: boolean;
  paneIndex: 0 | 1;
  stateJson: string;
}

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx']);
const TEXT_EXTENSIONS = new Set(['txt', 'log', 'conf', 'ini', 'env', 'cfg']);
const CODE_EXTENSIONS = new Set([
  'py',
  'pyi',
  'c',
  'h',
  'cpp',
  'cc',
  'cxx',
  'hpp',
  'java',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'toml',
  'html',
  'htm',
  'css',
  'scss',
  'rs',
  'go',
  'sh',
  'bash',
  'zsh',
  'sql',
  'xml',
]);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif']);

export function classifyViewerKind(file: FileRecord): ViewerKind {
  const ext = file.extension.trim().toLowerCase();
  const lowerName = file.name.trim().toLowerCase();

  if (MARKDOWN_EXTENSIONS.has(ext)) {
    return 'markdown';
  }
  if (ext === 'pdf') {
    return 'pdf';
  }
  if (ext === 'csv' || ext === 'tsv') {
    return 'csv';
  }
  if (ext === 'docx') {
    return 'docx';
  }
  if (IMAGE_EXTENSIONS.has(ext) || file.category === 'image') {
    return 'image';
  }
  if (CODE_EXTENSIONS.has(ext) || file.category === 'code') {
    return 'code';
  }
  if (
    TEXT_EXTENSIONS.has(ext) ||
    lowerName === 'readme' ||
    lowerName === 'license' ||
    lowerName === '.gitignore' ||
    lowerName.startsWith('.env')
  ) {
    return 'text';
  }
  return 'unsupported';
}
