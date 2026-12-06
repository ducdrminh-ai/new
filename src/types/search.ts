import type { FileCategory, FileStatus } from './file';

export interface SearchQuery {
  query: string;
  category?: FileCategory | null;
  directoryId?: string | null;
  extension?: string | null;
  favoritesOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface FileSearchHit {
  file: import('./file').FileRecord;
  score: number;
  snippet: string | null;
}

export interface NoteSearchHit {
  id: string;
  title: string;
  snippet: string | null;
  updatedAt: string;
}

export interface SearchResponse {
  files: FileSearchHit[];
  notes: NoteSearchHit[];
  totalFiles: number;
  totalNotes: number;
  tookMs: number;
}

export const EMPTY_SEARCH_RESPONSE: SearchResponse = {
  files: [],
  notes: [],
  totalFiles: 0,
  totalNotes: 0,
  tookMs: 0,
};

export type { FileStatus };
