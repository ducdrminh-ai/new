# FilePilot — System Architecture

## 1. Product Philosophy & Non-Negotiable Invariants

FilePilot is a local-first personal file management system and integrated document workspace layered over the user's existing filesystem.

### Core Invariants

1. **Filesystem as Source of Truth**: Original files remain in their existing directories. FilePilot never requires importing, uploading, or copying files into an internal vault.
2. **Local-First & Offline**: All indexing, search, organization, and note storage run locally with zero cloud dependency and no mandatory AI API.
3. **Explicit Directory Scope**: FilePilot indexes only directories explicitly added by the user and skips noisy build/cache internals (`node_modules`, `.git`, `build`, `dist`, `target`, `__pycache__`, `.cache`, etc.) via configurable exclusion rules.
4. **Never Silently Mutate Original Files**: Read-only preview is the default for documents and code; any explicit user-initiated file edit or move/rename/delete uses safe atomic operations or explicit confirmation.
5. **Metadata & Notes Survivability**: Notes, collections, workspaces, and PDF page references live in FilePilot's SQLite store independently of original files. If a file moves, is renamed externally, becomes temporarily unavailable, or its parent directory is removed from indexing, associated notes and metadata are preserved rather than silently discarded.
6. **Non-Blocking UI**: Filesystem scans, text extraction, watchers, and SQLite FTS5 queries run on background Rust threads/tasks and communicate incrementally with the WebView.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph UI["Tauri 2 WebView (React 19 + TypeScript + Vite + Tailwind CSS v4)"]
        Shell["AppShell (Sidebar / TopBar / Main / Inspector)"]
        Palette["CommandPalette (Ctrl+K / Ctrl+Shift+Space)"]
        Views["Feature Views (Home, Library, Collections, Workspaces, Notes, Viewer, Settings)"]
        Context["AppContext + Typed IPC Client (src/lib/tauri.ts)"]
    end

    subgraph IPC["Tauri 2 IPC & Security Boundary"]
        Commands["Typed Tauri Commands (invoke)"]
        Events["Backend Events (indexer:progress, indexer:status, fs:changed)"]
        Caps["Capabilities ACL (src-tauri/capabilities/) & Strict CSP"]
    end

    subgraph Rust["Rust Core Backend (src-tauri/src)"]
        CmdMod["commands/ (system, directories, files, search, collections, workspaces, notes, viewer)"]
        Prefs["preferences.rs (Atomic JSON UI preferences)"]
        DB["db/ (SQLite Connection Pool, Migrations, Queries)"]
        Indexer["indexer/ (Bounded Walker, Exclusions, Metadata, Text Extraction)"]
        Watcher["watcher/ (notify-rs debounced FS events & reconcile)"]
        FsOps["fs_ops/ (Validated Rename, Move, Copy, Delete, External Open)"]
        Search["search/ (SQLite FTS5 BM25 + Faceted Filters)"]
    end

    subgraph OS["Local Host & OS Services"]
        SQLite[("SQLite + FTS5 (WAL Mode)\napp_data_dir/filepilot.db")]
        PrefsFile["app_data_dir/preferences.json"]
        UserFS["User Filesystem (Explicitly Indexed Directories)"]
        Desktop["OS Opener / File Dialogs (xdg-open / portal)"]
    end

    UI <--> IPC
    IPC <--> Rust
    Prefs <--> PrefsFile
    DB <--> SQLite
    Search <--> SQLite
    Indexer --> UserFS
    Indexer --> DB
    Watcher --> UserFS
    Watcher --> DB
    FsOps --> UserFS
    FsOps --> Desktop
```

---

## 3. Frontend Component Architecture

```text
src/
├── main.tsx                        # React 19 entry point
├── App.tsx                         # AppProvider + AppShell root
├── styles/
│   ├── tokens.css                  # Dark (default) & Light semantic design tokens
│   └── globals.css                 # Tailwind CSS v4 import + desktop typography/scrollbars
├── types/
│   ├── navigation.ts               # Sidebar section IDs, groups, metadata registry
│   └── system.ts                   # ThemeMode, ViewMode, UiPreferences, AppInfo, errors
├── lib/
│   ├── cn.ts                       # Class-name helper (clsx + tailwind-merge)
│   ├── date.ts                     # Greeting & localized date formatting
│   └── tauri.ts                    # Typed Tauri invoke wrapper + browser-preview fallback
├── context/
│   └── AppContext.tsx              # UI session state, theme sync, shortcuts, responsive layout
├── components/
│   ├── ui/                         # Reusable design-system primitives
│   │   ├── Badge.tsx
│   │   ├── Button.tsx
│   │   ├── EmptyState.tsx
│   │   ├── IconButton.tsx
│   │   ├── Kbd.tsx
│   │   ├── KeyValueRow.tsx
│   │   ├── SectionHeader.tsx
│   │   ├── Skeleton.tsx
│   │   └── StatusDot.tsx
│   └── layout/                     # Three-panel desktop shell & global overlays
│       ├── AppShell.tsx
│       ├── CommandPalette.tsx
│       ├── InspectorPanel.tsx
│       ├── Sidebar.tsx
│       └── TopBar.tsx
├── features/
│   ├── home/HomeView.tsx           # Minimal greeting, search trigger, recent/favorites/workspaces/status
│   ├── library/LibraryView.tsx     # Recent, Favorites, All Files, category views, list/grid toggle
│   ├── collections/CollectionsView.tsx
│   ├── workspaces/WorkspacesView.tsx
│   ├── notes/NotesView.tsx
│   ├── settings/SettingsView.tsx   # Appearance, layout, exclusions summary, runtime info
│   └── viewer/                     # Phase 5: multi-tab viewer workspace (MD/TXT, PDF, Code, Image, CSV, DOCX)
└── test/
    ├── setup.ts
    └── App.test.tsx
```

### State Management Boundaries

- **Authoritative Persistent State (Rust / SQLite / Preferences JSON)**: Indexed directories, file metadata, collections, workspaces, notes, tags, favorites, activity, and persisted UI preferences (`theme`, `sidebar_collapsed`, `inspector_collapsed`, `default_view_mode`).
- **UI Session State (`AppContext`)**: Active navigation section, transient search/filter text, multi-selection IDs, active inspector target, command palette open state, and open viewer tabs (later persisted in `open_tabs`).

### Keyboard-First Navigation Contract

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+K` / `Cmd+K` | Toggle Global Search overlay |
| `Ctrl+Shift+Space` | Open Quick Launcher overlay |
| `Ctrl+B` / `Cmd+B` | Toggle Left Sidebar |
| `Ctrl+I` / `Cmd+I` | Toggle Right Inspector panel |
| `Enter` | Execute selected palette command / open selected file |
| `Ctrl+Shift+F` | Toggle favorite on selected file (Phase 3+) |
| `Escape` | Close active overlay, palette, or modal |

---

## 4. Rust Backend Module Structure

```text
src-tauri/
├── Cargo.toml
├── build.rs
├── tauri.conf.json
├── capabilities/
│   └── default.json
├── icons/
└── src/
    ├── main.rs                     # Desktop binary entry point
    ├── lib.rs                      # Tauri builder, state setup, command registration
    ├── error.rs                    # Unified AppError enum serialized as { code, message }
    ├── preferences.rs              # Atomic load/save for UI preferences JSON
    ├── commands/
    │   ├── mod.rs
    │   ├── system.rs               # Phase 1: get_app_info, get_ui_preferences, save_ui_preferences
    │   ├── directories.rs          # Phase 2: indexed root management & exclusions
    │   ├── files.rs                # Phase 3: file listing, metadata, safe FS operations
    │   ├── search.rs               # Phase 3: FTS5 search & facets
    │   ├── collections.rs          # Phase 4: virtual collections & ordering
    │   ├── workspaces.rs           # Phase 4: workspaces, pins, workspace links
    │   ├── viewer.rs               # Phase 5: bounded content reads & atomic saves
    │   └── notes.rs                # Phase 6: notes, tags, PDF page links & annotations
    ├── db/                         # Phase 2+: connection manager, migrations, query helpers
    ├── indexer/                    # Phase 2+: directory walker, exclusions, incremental sync
    ├── watcher/                    # Phase 2+: notify-rs watcher + debouncer
    ├── fs_ops/                     # Phase 3+: validated path ops, OS identity, trash/delete
    └── search/                     # Phase 3+: FTS5 query sanitizer & BM25 ranking
```

---

## 5. IPC Command & Event Contract

### Phase 1 Commands (Implemented)

| Command | Input | Output | Description |
| :--- | :--- | :--- | :--- |
| `get_app_info` | — | `AppInfo` | Returns app metadata, OS/arch, resolved `app_data_dir`, DB status, and counts |
| `get_ui_preferences` | — | `UiPreferences` | Loads `preferences.json` from `app_data_dir` (defaults if missing) |
| `save_ui_preferences` | `preferences: UiPreferences` | `UiPreferences` | Atomically writes `preferences.json` and returns saved state |

### Phase 2–6 Planned Commands

- **Directories (Phase 2)**:
  - `list_indexed_directories() -> Vec<IndexedDirectory>`
  - `add_indexed_directory(path, exclusions?) -> IndexedDirectory`
  - `remove_indexed_directory(id, keep_notes: true) -> ()`
  - `toggle_directory_pause(id, paused) -> IndexedDirectory`
  - `update_directory_exclusions(id, exclusions) -> IndexedDirectory`
  - `trigger_reindex(directory_id?) -> IndexJobHandle`
  - `cancel_indexing(job_id) -> ()`
- **Library & Safe File Operations (Phase 3)**:
  - `list_files(query: FileListQuery) -> PagedFileList`
  - `get_file_detail(file_id) -> FileDetail`
  - `toggle_favorite(entity_type, entity_id) -> bool`
  - `rename_file(file_id, new_name) -> FileRecord`
  - `move_file(file_id, target_dir) -> FileRecord`
  - `copy_file(file_id, target_dir, new_name?) -> FileRecord`
  - `delete_file(file_id, mode: "trash" | "permanent", confirmed: bool) -> ()`
  - `open_file_external(file_id) -> ()`
  - `reveal_in_folder(file_id) -> ()`
- **Search (Phase 3)**:
  - `search_global(query, filters, limit, offset) -> SearchResponse`
  - `search_quick(query, limit) -> QuickSearchResponse`
- **Collections & Workspaces (Phase 4)**:
  - `list_collections()`, `create_collection(...)`, `update_collection(...)`, `delete_collection(id)`
  - `add_files_to_collection(collection_id, file_ids)`, `remove_file_from_collection(collection_id, file_id)`, `reorder_collection_files(...)`
  - `list_workspaces()`, `get_workspace_detail(id)`, `create_workspace(...)`, `update_workspace(...)`, `delete_workspace(id)`
  - `add_files_to_workspace(...)`, `remove_file_from_workspace(...)`, `toggle_workspace_pin(...)`, `link_collection_to_workspace(...)`
- **Integrated Viewers (Phase 5)**:
  - `read_text_file(file_id, max_bytes?) -> TextFilePayload`
  - `save_text_file_atomic(file_id, content, expected_modified_at) -> FileRecord`
  - `read_binary_chunk(file_id, offset, len)` / asset protocol scope validation for PDF & images
  - `list_open_tabs()`, `save_open_tabs(tabs)`
- **Notes & PDF Annotations (Phase 6)**:
  - `list_notes(filter)`, `get_note(id)`, `create_note(...)`, `update_note(...)`, `delete_note(id)`
  - `link_note_to_file(note_id, file_id, pdf_page?)`, `unlink_note_from_file(relation_id)`
  - `list_pdf_annotations(file_id)`, `create_pdf_annotation(...)`, `delete_pdf_annotation(id)`

### Backend-to-Frontend Events

| Event | Payload | Purpose |
| :--- | :--- | :--- |
| `indexer:progress` | `{ job_id, directory_id, scanned_files, indexed_files, current_path }` | Throttled progress updates without flooding WebView |
| `indexer:status` | `{ status, active_jobs, last_completed_at, error? }` | Global indexing status dot & summary refresh |
| `fs:changed` | `{ directory_id, added, modified, removed, moved }` | Incremental UI refresh after debounced watcher events |

---

## 6. File Identity, Move Reconciliation & Safe Filesystem Operations

1. **OS File Identity Abstraction**:
   - On Linux/Unix (`#[cfg(unix)]`), store `(fs_dev, fs_ino)` via `std::os::unix::fs::MetadataExt`.
   - On future Windows/macOS targets, isolate identity lookup behind a platform module so Windows can fall back to `(size, modified_at, partial_hash)` or file IDs without changing database schema semantics.
2. **Lifecycle States**:
   - Every `files` row tracks `status`: `'active' | 'missing' | 'inaccessible'`.
   - When an external move/rename occurs within an indexed root, the watcher/reconciler checks `(fs_dev, fs_ino)` first and updates `path`, `parent_dir`, `name`, and `extension` in place — preserving `files.id`, collections, workspaces, favorites, annotations, and notes automatically.
   - If a file disappears, its row transitions to `'missing'` rather than being hard-deleted, and `note_file_relations` also keeps `file_path_snapshot` and `file_name_snapshot`.
3. **Path Traversal & Symlink Safety**:
   - Directory walkers disable symlink recursion (`follow_links(false)`) to prevent symlink loops and escaping outside explicit indexed roots.
   - Every destructive or mutating file operation validates canonicalized paths against explicit indexed roots or user-picked dialog paths, forbids `..` segment traversal in new names, and requires `confirmed: true` for deletes.
   - All FilePilot-managed writes (`preferences.json`, edited text/markdown files, SQLite exports) write to a sibling temporary file, `sync_all()`, and atomically rename.
4. **Cross-Platform Path Portability**:
   - Resolve app data paths exclusively via `app.path().app_data_dir()` — never hardcode `/home/...` or OS-specific prefixes.
   - Store canonical UTF-8 paths cleanly and avoid Linux-only assumptions in shared domain structs.

---

## 7. Security & Data Safety Model

- **Minimal Tauri 2 Capabilities**: Start in Phase 1 with `core:default` only; grant dialog (`dialog:allow-open`) and opener (`opener:allow-open-path`, `opener:allow-reveal-item-in-dir`) strictly in the phases that require them.
- **Strict CSP**: Disallow remote scripts, remote frames, and external data exfiltration in `tauri.conf.json`.
- **Parameterized SQL**: All SQLite queries use bound parameters; FTS5 user input is sanitized before `MATCH` execution so malformed syntax cannot throw uncaught query errors.
- **No Unbounded Reads**: Text/code/CSV viewers enforce size thresholds with clear warnings or chunked viewing before loading huge files into WebView memory.

---

## 8. Technical Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| Linux WebKit2GTK DMABUF / EGL rendering glitches in containers/VMs | Blank window or crash on certain GPU drivers | Verify runtime launch with software/DMABUF fallback flags during testing; document flags for headless/VM Linux environments |
| SQLite write lock contention between background indexer, watcher, and note autosave | `SQLITE_BUSY` errors or UI stalls | Enable `WAL` mode, `busy_timeout = 5000`, `synchronous = NORMAL`, batch indexer inserts in transactions (200–500 rows), serialize writes through a dedicated DB actor/mutex |
| Linux `inotify` watch exhaustion or `IN_Q_OVERFLOW` on huge trees | Missed FS change events | Enforce default exclusions before registering watches, coalesce bursts with debouncer, trigger targeted directory rescan on overflow |
| Symlink loops or permission-denied folders | Infinite indexing loops or crashes | Never follow directory symlinks during recursive walk; record `inaccessible` / warning counts and continue scanning |
| PDF.js worker blocked by Tauri CSP or missing asset | PDF rendering fails in production bundle | Bundle PDF.js worker locally with Vite (zero CDN scripts) and configure CSP `worker-src 'self' blob:` in Phase 5 |
| Huge log/CSV/binary files freezing WebView | High memory usage or unresponsive UI | Inspect byte size in Rust first; cap eager text preview size, virtualize large tables/lists, and offer external open for oversized binaries |
| Complex DOCX layout edge cases | Imperfect rendering in browser preview | Use read-only DOCX preview (`mammoth` / structured HTML sanitizer) with clear "Open Externally" fallback |
| Cross-platform filesystem differences | Windows/macOS path & inode mismatches | Keep path handling and file identity behind OS-conditional Rust modules (`#[cfg(unix)]` / `#[cfg(windows)]`) |
