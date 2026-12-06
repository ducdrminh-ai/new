export interface IndexedDirectory {
  id: string;
  path: string;
  label: string;
  isPaused: boolean;
  exclusions: string[];
  lastScanAt: string | null;
  lastScanStatus: 'idle' | 'scanning' | 'paused' | 'error' | string;
  lastError: string | null;
  fileCount: number;
  totalSizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryCounts {
  document: number;
  code: number;
  image: number;
  archive: number;
  other: number;
}

export interface IndexStats {
  directoriesCount: number;
  activeFilesCount: number;
  missingFilesCount: number;
  totalSizeBytes: number;
  categoryCounts: CategoryCounts;
}

export interface IndexingOverview {
  directories: IndexedDirectory[];
  stats: IndexStats;
  activeJobIds: string[];
}

export interface IndexingProgressEvent {
  jobId: string;
  directoryId: string;
  directoryLabel: string;
  scannedFiles: number;
  indexedFiles: number;
  skippedFiles: number;
  errorsCount: number;
  currentPath: string;
}

export interface IndexingStatusEvent {
  status: 'scanning' | 'idle' | 'error' | string;
  activeJobs: number;
  directoryId: string | null;
  lastCompletedAt: string | null;
  error: string | null;
}

export interface FsChangedEvent {
  directoryId: string;
  added: number;
  updated: number;
  moved: number;
  markedMissing: number;
}

export interface IndexJobHandle {
  jobId: string;
  directoryId: string;
}

export const EMPTY_INDEXING_OVERVIEW: IndexingOverview = {
  directories: [],
  stats: {
    directoriesCount: 0,
    activeFilesCount: 0,
    missingFilesCount: 0,
    totalSizeBytes: 0,
    categoryCounts: {
      document: 0,
      code: 0,
      image: 0,
      archive: 0,
      other: 0,
    },
  },
  activeJobIds: [],
};
