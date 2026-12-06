# FilePilot — Development Plan

Phased roadmap for building FilePilot with strict verification gates after every phase.

---

## Phase Overview

| Phase | Scope | Status |
| :--- | :--- | :--- |
| **Phase 0** | Architecture, Database Schema, Project Structure & Docs | Complete |
| **Phase 1** | Desktop Foundation, Three-Panel UI, Theme System & Command Palette | Complete |
| **Phase 2** | SQLite Migrations, Directory Selection, Indexer, Watcher & Exclusions | Complete |
| **Phase 3** | File Library Views, FTS5 Global Search, Favorites, Recents & Safe File Ops | Complete |
| **Phase 4** | Virtual Collections, Project Workspaces & Drag-and-Drop Organization | Complete |
| **Phase 5** | Multi-Tab Integrated Viewers (TXT/MD, PDF, Code, Images, CSV, DOCX) | Complete |
| **Phase 6** | Personal & File-Associated Markdown Notes, Autosave, Tags & PDF Page Links | Complete |
| **Phase 7** | Performance, Shortcuts, Accessibility, Memory Tuning & Regression Suite | Complete |
| **Phase 8** | Linux Packaging (.deb / AppImage), Icons, Desktop Entry & Packaged Verification | Complete |

---

## Detailed Milestones & Exit Criteria

### Phase 0 — Architecture and Planning
- [x] Analyze core philosophy, security invariants, and technical risks (`ARCHITECTURE.md`)
- [x] Design full SQLite + FTS5 relational schema & migrations (`DATABASE_SCHEMA.md`)
- [x] Define frontend component tree and Rust IPC command contracts (`ARCHITECTURE.md`)
- [x] Establish milestone plan, docs, and ignore rules (`DEVELOPMENT_PLAN.md`, `README.md`, `CHANGELOG.md`, `.gitignore`)
- **Gate**: All 5 design docs + `.gitignore` created, mutually consistent, and reviewed.

### Phase 1 — Desktop Foundation and UI
- [x] Configure Tauri 2 + Rust + Vite + React 19 + TypeScript + Tailwind CSS v4
- [x] Implement dark-default and light design tokens (`src/styles/tokens.css`)
- [x] Build three-panel collapsible layout (`Sidebar`, `TopBar`, `InspectorPanel`, `AppShell`)
- [x] Build Raycast-style `CommandPalette` (`Ctrl+K` / `Ctrl+Shift+Space` / `Esc`)
- [x] Build `HomeView`, `LibraryView`, `CollectionsView`, `WorkspacesView`, `NotesView`, `SettingsView` with honest empty states & loading skeletons
- [x] Implement Rust `get_app_info`, `get_ui_preferences`, `save_ui_preferences` with atomic persistence
- **Gate**: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, `pnpm tauri build --no-bundle`, native binary launch, and browser visual check all pass.

### Phase 2 — Filesystem Indexing
- [x] SQLite connection manager + embedded SQL migrations
- [x] Native folder picker (`tauri-plugin-dialog`), add/remove/pause/resume indexed directories
- [x] Recursive walker (`follow_links(false)`) with configurable exclusion rules
- [x] Incremental re-indexing, `(fs_dev, fs_ino)` identity tracking, `notify-rs` watcher
- [x] Background progress events & interruption recovery
- **Gate**: Real multi-type directory test + unit/integration tests proving zero file duplication.

### Phase 3 — Library and Search
- [x] Paginated/virtualized `All Files` and category views (`Documents`, `Code`, `Images`, `Archives`, `Other`)
- [x] SQLite FTS5 global search + filters + relevance/field sorting
- [x] Favorites (`Ctrl+Shift+F`), Recent Activity, Context Menus
- [x] Safe rename, move, copy, confirmed delete, open externally (`tauri-plugin-opener`), reveal in folder
- **Gate**: Large directory performance benchmark + search/FS safety tests.

### Phase 4 — Collections and Workspaces
- [x] Collections CRUD, custom ordering, tags, drag-and-drop file membership
- [x] Workspaces CRUD, pinned files, linked collections, activity timeline
- **Gate**: Tests confirming zero physical file moves/copies when organizing.

### Phase 5 — Integrated Viewers
- [x] Multi-tab viewer shell with split view, recent tab reopen, dirty indicator
- [x] Ordered implementation: 1) TXT/MD, 2) PDF (PDF.js), 3) Code (CodeMirror), 4) Images, 5) CSV, 6) DOCX
- **Gate**: Each file format verified independently with safe read/write limits.

### Phase 6 — Note-taking
- [x] Personal & file-associated Markdown notes with debounced autosave
- [x] Notes FTS5 search, tags, favorites, side-by-side viewer notes panel
- [x] PDF page-linked notes & annotations surviving restarts and file moves/renames
- **Gate**: Restart & move/rename survivability integration tests.

### Phase 7 — Polish and Optimization
- [x] Virtualized rendering, thumbnail/preview caching, memory profiling
- [x] Full keyboard navigation, accessibility audit, error boundaries, full regression suite

### Phase 8 — Packaging and Release
- [x] Linux `.deb` and AppImage packaging (`pnpm tauri build`)
- [x] `.desktop` metadata, icon verification, clean-environment install & launch test

---

## Multi-Agent Coordination Rules

1. One writer per file at any time; coordinate frontend (`src/`), backend (`src-tauri/`), and test ownership cleanly.
2. Never skip verification gates between phases.
3. Require explicit user confirmation for destructive operations, schema resets, or releases.
