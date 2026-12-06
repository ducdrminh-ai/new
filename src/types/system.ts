export type ThemeMode = 'dark' | 'light';

export type ViewMode = 'list' | 'grid';

export interface UiPreferences {
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  defaultViewMode: ViewMode;
}

export interface AppInfo {
  name: string;
  version: string;
  os: string;
  arch: string;
  dataDir: string;
  dbStatus: string;
  indexedDirectoriesCount: number;
  indexedFilesCount: number;
  missingFilesCount: number;
  totalSizeBytes: number;
  runtime: 'tauri' | 'browser-preview';
}

export interface RuntimeDiagnostics {
  dbPageCount: number;
  dbPageSizeBytes: number;
  dbSizeBytes: number;
  dbFreelistPages: number;
  sqliteCacheKib: number;
  journalMode: string;
}

export interface DefaultExclusionRule {
  pattern: string;
  reason: string;
}

export const DEFAULT_PREFERENCES: UiPreferences = {
  theme: 'dark',
  sidebarCollapsed: false,
  inspectorCollapsed: false,
  defaultViewMode: 'list',
};

export const DEFAULT_EXCLUSION_RULES: readonly DefaultExclusionRule[] = [
  { pattern: 'node_modules', reason: 'JavaScript dependency tree' },
  { pattern: '.git', reason: 'Git internal object store' },
  { pattern: 'build', reason: 'Compiled build output' },
  { pattern: 'dist', reason: 'Distribution bundles' },
  { pattern: 'target', reason: 'Rust / JVM build artifacts' },
  { pattern: '__pycache__', reason: 'Python bytecode cache' },
  { pattern: '.cache', reason: 'Tooling & system caches' },
  { pattern: '.venv', reason: 'Python virtual environments' },
] as const;

export const DEFAULT_EXCLUSION_PATTERNS: readonly string[] = [
  'node_modules',
  '.git',
  'build',
  'dist',
  'target',
  '__pycache__',
  '.cache',
  '.venv',
  '.next',
  '.nuxt',
  '.DS_Store',
  'Thumbs.db',
] as const;
