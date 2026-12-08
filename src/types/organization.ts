import type { FileRecord } from './file';

export interface CollectionSummary {
  id: string;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  fileCount: number;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CollectionDetail {
  collection: CollectionSummary;
  files: FileRecord[];
}

export interface AddExternalFilesResult {
  addedCount: number;
  duplicateCount: number;
  skippedCount: number;
  addedFiles: FileRecord[];
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  fileCount: number;
  pinnedCount: number;
  noteCount: number;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceFileItem {
  file: FileRecord;
  isPinned: boolean;
  sortOrder: number;
  addedAt: string;
}

export interface ActivityRecord {
  id: number;
  entityType: string;
  entityId: string;
  entityName: string | null;
  action: string;
  metadataJson: string;
  occurredAt: string;
}

export interface WorkspaceDetail {
  workspace: WorkspaceSummary;
  files: WorkspaceFileItem[];
  collections: CollectionSummary[];
  recentActivity: ActivityRecord[];
}
