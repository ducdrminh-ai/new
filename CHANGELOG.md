# Changelog

All notable changes to FilePilot will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.0] - 2026-12-08

### Changed — Native Desktop UI Overhaul
- **Surface Layering & Palette (`src/styles/tokens.css`, `src/styles/globals.css`, `Button.tsx`, `Badge.tsx`)**: Deepened dark theme canvas to `#0D0E11`, sidebar to `#111317`, elevated/hover rows to `#171A20`, and active selections to `#1E222B` with subtle `rgba(255, 255, 255, 0.06)` hairline dividers, matched Light theme tokens, muted slate/indigo primary action buttons (`--btn-primary-*`), and refined optical font rendering.
- **Unified Search, Compact Overview & Popover Status (`TopBar.tsx`, `HomeView.tsx`, `Sidebar.tsx`, `TabBar.tsx`)**: Consolidated search into a single centered `Ctrl K` trigger in `TopBar`, removed the greeting banner and bulky Overview Indexing Status card in favor of category quick-filter pills, `List`/`Grid` toggle, and inline index health, moved `Indexing Status` into a bottom-left sidebar popover, and restyled `TabBar` into flush native desktop tabs with hover close controls.
- **File Badges & Row Quick-Actions (`FileTypeIcon.tsx`, `FileRowQuickActions.tsx`, `LibraryView.tsx`)**: Added color-coded extension badges (`.pdf`, `.c`/`.cpp`/`.ts`, `.xlsx`/`.csv`, `.docx`, `.py`/`.rs`/`.json`, `.md`/`.txt`, images, archives), monospace metadata with `tabular-nums`, tighter `py-2 px-3` row density, and hover quick-actions (`Open`, `Reveal in Folder`, `Pin to Favorites`, `Copy Path`).

### Added — Collections Native File Picker & OS Drag-and-Drop
- **Rust External File Linking & Auto-Indexing (`src-tauri/src/db/collections.rs`, `files.rs`, `commands/collections.rs`, `lib.rs`)**: Added `add_external_files_to_collection` and nullable `directory_id` support in `upsert_file_in_tx` so files selected from anywhere on disk or dropped from the OS are automatically indexed (metadata, sampled hash, FTS5 text), deduplicated via `collection_files`, and linked without copying or modifying originals.
- **Native Picker Dropdown, OS Dropzone & Toasts (`CollectionsView.tsx`, `Sidebar.tsx`, `AppContext.tsx`, `dragDrop.ts`, `Toast.tsx`, `tauri.ts`)**: Added `Add Files` dropdown (`Add from Computer…` via `@tauri-apps/plugin-dialog` + `Link Indexed Files…`), Tauri v2 `onDragDropEvent` + internal drag-and-drop overlays (`Drop files to link to [Collection]`) across the Collection view and sidebar Collections, an interactive empty-state dropzone card, and bottom-right toast notifications (`ToastViewport`).

### Fixed — PDF Viewer Continuous Multi-Page Scrolling
- **Bounded Layout & Unclipped Zoomed Scroll (`AppShell.tsx`, `ViewerWorkspace.tsx`, `PdfViewer.tsx`)**: Fixed `min-h-0`/`min-w-0` flex constraints through the layout hierarchy, switched the main PDF stage from a static `flex justify-center` container to a continuous vertical + horizontal block scroll viewport wrapping a `w-fit min-w-full` multi-page stack, added lazy `IntersectionObserver` page rendering, bidirectional scroll-to-page/thumbnail synchronization, and smooth thumbnail navigation.

## [1.0.0] - 2026-12-06

### Added — Phase 8

- Linux Release Packaging & Desktop Metadata (`src-tauri/tauri.conf.json`, `src-tauri/assets/filepilot.desktop.hbs`, `LICENSE`, `package.json`): added bundle publisher, MIT license, descriptions, multi-resolution hicolor PNG icon list (`32x32`, `64x64`, `128x128`, `256x256@2`, `512x512`), custom `.desktop` entry template (`GenericName=Document Workspace`, `StartupWMClass=filepilot`, `Keywords`, `StartupNotify=true`), and `pnpm build:linux` script generating `FilePilot_1.0.0_amd64.deb` and `FilePilot_1.0.0_amd64.AppImage`.
- Clean-Environment Release Verification & Docs (`scripts/verify-linux-bundles.sh`, `README.md`): verified `dpkg-deb` metadata, `desktop-file-validate` on both `.deb` and `.AppImage` desktop entries, hicolor icon dimensions, zero unresolved `ldd` dependencies, `dpkg --dry-run` install compatibility, and isolated clean-home launches initializing `filepilot.db`; updated `README.md` with Linux build, verification, and installation guides.

### Added — Phase 7

- SQLite Memory Tuning, Runtime Diagnostics & Scaling Benchmark (`src-tauri/src/db/mod.rs`, `src-tauri/src/commands/system.rs`, `src-tauri/src/lib.rs`): added bounded SQLite `cache_size = -16384` (16 MiB), `mmap_size = 67108864` (WAL), `wal_autocheckpoint = 1000`, startup `PRAGMA optimize`, exposed `get_runtime_diagnostics` and `optimize_database` commands, and added 5,000-file + 500-note latency/memory scaling benchmark test (`scales_to_5000_files_and_500_notes_within_desktop_latency_and_memory_bounds`).
- Bounded LRU Preview Caching, Virtualization & Bundle Splitting (`src/lib/previewCache.ts`, `ImageViewer.tsx`, `DocxViewer.tsx`, `PdfViewer.tsx`, `LibraryView.tsx`, `NotesView.tsx`, `vite.config.ts`): implemented byte- and entry-bounded LRU caches for binary payloads (`24 MiB`), sanitized DOCX previews (`8 MiB`), and offscreen-rendered PDF page thumbnails (`6 MiB`); virtualized Library Grid View (responsive `ResizeObserver` columns + `Load more files` pagination), Notes list (`role="listbox"`), and PDF page thumbnails; lazy-loaded `NoteEditor` + split React/CodeMirror chunks in `vite.config.ts` reducing the main entry bundle from `1,394.99 kB` down to `280.30 kB` (`70.25 kB` gzip).
- 3-Tier Error Boundaries, Full Keyboard Shortcuts & Accessibility Audit (`ErrorBoundary.tsx`, `ShortcutsModal.tsx`, `AppShell.tsx`, `TopBar.tsx`, `CommandPalette.tsx`, `FileContextMenu.tsx`, `TabBar.tsx`, `SettingsView.tsx`, `HomeView.tsx`, `tokens.css`, `globals.css`): isolated Application, Workspace View, Viewer pane, Notes Panel, and Note Editor error boundaries with automatic `resetKey` recovery; added categorized Keyboard Shortcuts modal (`Ctrl+/` and `?`), section shortcuts (`Ctrl+1..5`, `Ctrl+,`), `Ctrl+Shift+L` view toggle, `Alt+←/→` viewer tab cycling, `Home`/`End` navigation across Library/Notes/CommandPalette/ContextMenu, focus restoration, ARIA combobox/listbox/tablist semantics, skip-to-main-content link, polite `aria-live` announcer, WCAG AA `--text-muted` contrast tokens, `prefers-reduced-motion` support, and a `Performance & Memory` Settings card.
- Added cache unit suite `src/lib/previewCache.test.ts` and regression/polish suite `src/test/Phase7Polish.test.tsx`.

### Added — Phase 6

- Independent SQLite Note-Taking & Survivability Backend (`src-tauri/src/db/notes.rs`, `src-tauri/src/commands/notes.rs`, `src-tauri/src/search/mod.rs`, `src-tauri/src/db/files.rs`): personal and file-linked Markdown notes CRUD (`list_notes`, `list_file_notes`, `get_note`, `create_note`, `update_note`, `delete_note`, `toggle_note_favorite`, `link_note_to_file`, `unlink_note_from_file`, `list_note_tags`), normalized `#tag` and favorite toggles, SQLite FTS5 BM25 notes search with snippets (`0.0` UNINDEXED weight alignment + `LIKE` punctuation fallback), and preserved note/PDF-page-anchor references across restarts, renames/moves (`note_file_relations` snapshot reconciliation), and deletions (`missing` status retention).
- Full Notes Workspace & Reusable Markdown Editor (`src/features/notes/NotesView.tsx`, `src/features/notes/NoteEditor.tsx`, `src/types/note.ts`, `src/lib/tauri.ts`): split-pane workspace with `All Notes` / `Personal` / `File-Linked` / `Favorites` tabs, FTS5 search, tag filter chips, CodeMirror 6 + DOMPurify-sanitized Edit/Split/Preview modes, 750ms debounced autosave + `Ctrl+S` manual save, workspace assignment, multi-file & PDF page link chips with `(detached)` snapshot indicators, and explicit inline delete confirmation.
- Side-by-Side Viewer Notes, PDF Page Links & Cross-Surface Wiring (`src/features/notes/ViewerNotesPanel.tsx`, `src/features/viewer/PdfViewer.tsx`, `src/features/viewer/TabBar.tsx`, `src/features/workspaces/WorkspacesView.tsx`, `src/components/layout/InspectorPanel.tsx`, `src/components/layout/CommandPalette.tsx`, `src/context/AppContext.tsx`): collapsible side-by-side viewer notes drawer (`Ctrl+Shift+N`), `+ Page Note` PDF toolbar action creating `note_anchor` annotations and bidirectional `p. N` jump links, clickable Inspector notes list, Workspace Project Notes section with quick note creation, and `Ctrl+K` Command Palette `NoteSearchHit` results.
- Added backend restart/move/rename/delete survivability & FTS5 BM25 tests (`src-tauri`) plus frontend component/integration suite `src/test/Notes.test.tsx`.

### Added — Phase 5

- Safe Rust viewer backend & persistence (`src-tauri/src/db/viewer.rs`, `src-tauri/src/commands/viewer.rs`, `src-tauri/tauri.conf.json`): size-capped UTF-8 text reads with NUL-byte rejection, atomic saves with external modification conflict checks (`CONFLICT`), FTS5 + `recent_activity` sync, base64 binary reads (PDF/Image/DOCX), SQLite `pdf_annotations` CRUD, persistent `open_tabs` state, and `worker-src 'self' blob:;` CSP for local PDF.js workers.
- Multi-tab split-pane document workspace (`src/context/AppContext.tsx`, `TabBar.tsx`, `ViewerWorkspace.tsx`, `AppShell.tsx`): persistent document tabs across Library/Collections/Workspaces/Command Palette, unsaved-change dirty indicators & close confirmation, `Ctrl+W` close tab, `Ctrl+Shift+T` reopen closed tabs, `Ctrl+\` 2-pane split view, and `UnsupportedViewer` fallback.
- Integrated viewers in strict ordered sequence: `MarkdownTextViewer` (CodeMirror 6 + DOMPurify-sanitized `marked` Preview/Split/Edit + 1200ms debounced autosave & conflict resolution), `PdfViewer` (`pdfjs-dist` local worker, page nav, zoom/fit width/fit page, text layer, in-PDF search, thumbnails/bookmarks/highlights sidebar, fullscreen), `CodeViewer` (CodeMirror 6 read-only by default with Edit toggle, language detection, `Ctrl+S`, search, copy), `ImageViewer` (Blob `ObjectURL` with unmount cleanup, zoom/fit/90° rotation, dimensions metadata), `CsvViewer` (RFC-4180 CSV/TSV parser, sortable columns, search/filter, virtualized rows), and `DocxViewer` (`mammoth` + `DOMPurify` read-only preview).
- Added unit/integration test suites `src/lib/csv.test.ts` and `src/test/Viewers.test.tsx`.

### Added — Phase 4

- Virtual collections backend & UI (`src-tauri/src/db/collections.rs`, `src-tauri/src/commands/collections.rs`, `CollectionsView`): CRUD, custom ordering, tags, picker attachment, and membership removal without duplicating or altering original files on disk.
- Project workspaces backend & UI (`src-tauri/src/db/workspaces.rs`, `src-tauri/src/commands/workspaces.rs`, `WorkspacesView`): CRUD, pinned files, linked collections, workspace open timestamps, and activity timelines.
- Cross-surface organization wiring (`Sidebar`, `LibraryView`, `FileContextMenu`, `InspectorPanel`, `HomeView`): HTML5 drag-and-drop file assignment onto sidebar collections and workspaces, bulk multi-selection selectors, context-menu quick-assign, interactive Inspector badges, and `CollectionsWorkspaces.test.tsx`.

### Added — Phase 3 (File Library, Search & Safe File Operations)
- Added paginated file library queries, `FileDetail` associations, home dashboard aggregations, and recent activity / favorites persistence (`src-tauri/src/db/files.rs`, `src-tauri/src/db/activity.rs`).
- Implemented SQLite FTS5 global search with query sanitization, BM25 ranking, snippets, category/directory/favorites filtering, and punctuation fallback (`src-tauri/src/search/mod.rs`).
- Implemented validated safe file operations (`rename_file`, `move_file`, `copy_file`, confirmed `delete_file` with `trash` crate + note preservation) and `tauri-plugin-opener` external open / reveal commands (`src-tauri/src/fs_ops/mod.rs`, `src-tauri/src/commands/files.rs`, `src-tauri/src/commands/search.rs`).
- Upgraded `LibraryView` (virtualized list + grid, multi-selection, sorting, folder filtering, `FileContextMenu`, `FileActionModals`), `InspectorPanel`, `CommandPalette` (`Ctrl+K` FTS5 hits), and `HomeView` live lists.
- Verified with 16 Rust unit/integration tests (including 1,000-file FTS5 search benchmark) and 11 Vitest UI tests.

### Added — Phase 2 (Filesystem Indexing)
- Implemented SQLite database manager (`src-tauri/src/db/`) with WAL pragmas, foreign-key enforcement, FTS5 (`files_fts`, `notes_fts`), embedded migration `0001_initial.sql`, and interrupted-scan crash recovery.
- Implemented directory validation, note-preserving directory removal, file categorization (`classifier.rs`), globset exclusion matching (`exclusions.rs`), sampled SHA-256 hashing & bounded plain-text/code extraction (`metadata.rs`), and incremental directory scanning with Unix `(fs_dev, fs_ino)` move/rename reconciliation (`scanner.rs`).
- Implemented debounced `notify-rs` filesystem watcher (`src-tauri/src/watcher/`) with overflow rescanning and `fs:changed` event emission.
- Added Tauri 2 dialog plugin (`tauri-plugin-dialog` / `@tauri-apps/plugin-dialog` with `dialog:allow-open`), `AppState` background scan workers (`indexer:progress`, `indexer:status`), and 8 directory/indexing IPC commands (`src-tauri/src/commands/directories.rs`).
- Built `IndexingSettingsSection` inside `SettingsView` and wired live directory/file counts and progress indicators into `Sidebar`, `HomeView`, and `LibraryView`.
- Verified with 12 Rust unit/integration tests (real mixed directory, circular symlinks, zero-copy verification, note preservation across renames/deletes/removals, `notify-rs` watcher), 9 Vitest UI tests, native Tauri binary SQLite startup migration check, and browser verification.

### Added — Phase 1 (Desktop Foundation & UI)
- Scaffolded Tauri 2 + Rust desktop application (`src-tauri/`) with geometric SVG/PNG/ICO/ICNS icon assets, strict CSP, and Linux WebKit2GTK system setup in `/home/antigravity/env-setup.sh`.
- Implemented Rust backend commands `get_app_info`, `get_ui_preferences`, and `save_ui_preferences` with structured `AppError` serialization, OS data directory resolution, and atomic temporary-file writes (`src-tauri/src/`).
- Built React 19 + TypeScript + Tailwind CSS v4 frontend with dark-first (`#111214`) and light (`#FAFAFB`) design token palettes (`src/styles/tokens.css`).
- Built collapsible three-panel desktop shell (`Sidebar`, `TopBar`, `InspectorPanel`, `AppShell`), Raycast-style `CommandPalette` (`Ctrl+K` / `Ctrl+Shift+Space` / `Esc`), reusable UI primitives (`src/components/ui/`), and honest empty/skeleton states across `HomeView`, `LibraryView`, `CollectionsView`, `WorkspacesView`, `NotesView`, and `SettingsView`.
- Added Vitest + React Testing Library UI suite (`src/test/App.test.tsx`) and Rust unit tests (`src-tauri/src/`), verified native Linux binary build and headless launch (`src-tauri/target/release/filepilot`), and verified interactive layout/theme/responsive behavior in browser.

### Added — Phase 0 (Architecture & Planning)
- Defined system architecture, module layout, IPC command contract, file identity strategy, security model, and technical risk mitigations in `ARCHITECTURE.md`.
- Designed full SQLite + FTS5 schema with migrations and note-survivability guarantees in `DATABASE_SCHEMA.md`.
- Established phased milestones and verification gates in `DEVELOPMENT_PLAN.md`.
- Created `README.md`, `CHANGELOG.md`, and `.gitignore`.
