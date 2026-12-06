export type FileCategory = 'document' | 'code' | 'image' | 'archive' | 'other';

export type FileStatus = 'active' | 'missing' | 'inaccessible';

export type FileSortBy = 'modified' | 'name' | 'size' | 'type' | 'recent';

export type SortDirection = 'asc' | 'desc';

export interface FileRecord {
  id: string;
  directoryId: string | null;
  path: string;
  parentDir: string;
  name: string;
  stem: string;
  extension: string;
  category: FileCategory;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string | null;
  modifiedAt: string | null;
  lastIndexedAt: string;
  contentHash: string | null;
  status: FileStatus;
  isFavorite: boolean;
  lastOpenedAt: string | null;
}

export interface FileListQuery {
  category?: FileCategory | null;
  directoryId?: string | null;
  status?: FileStatus | null;
  search?: string | null;
  favoritesOnly?: boolean;
  recentOnly?: boolean;
  sortBy?: FileSortBy;
  sortDir?: SortDirection;
  limit?: number;
  offset?: number;
}

export interface PagedFileList {
  items: FileRecord[];
  total: number;
  hasMore: boolean;
}

export interface LinkedEntitySummary {
  id: string;
  name: string;
  icon: string;
}

export interface FileDetail {
  file: FileRecord;
  collections: LinkedEntitySummary[];
  workspaces: LinkedEntitySummary[];
  noteCount: number;
  tags: string[];
}

export interface HomeWorkspaceStub {
  id: string;
  name: string;
  description: string;
  icon: string;
  fileCount: number;
  noteCount: number;
  lastOpenedAt: string | null;
}

export interface HomeDashboard {
  recentlyOpened: FileRecord[];
  favorites: FileRecord[];
  recentlyModified: FileRecord[];
  frequentWorkspaces: HomeWorkspaceStub[];
}

export const EMPTY_HOME_DASHBOARD: HomeDashboard = {
  recentlyOpened: [],
  favorites: [],
  recentlyModified: [],
  frequentWorkspaces: [],
};
