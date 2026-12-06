# FilePilot

**Personal File Management & Integrated Document Workspace**

FilePilot is a local-first desktop application built with **Tauri 2**, **Rust**, **React**, **TypeScript**, and **SQLite (FTS5)**. It adds a fast organizational, search, preview, and note-taking layer directly over your existing filesystem without copying, importing, or silently modifying original files.

---

## Core Principles

- **Filesystem as Source of Truth**: Keep files where they live; organize via virtual collections and project workspaces.
- **Local-First**: Zero cloud storage, zero telemetry, zero mandatory AI APIs.
- **Safe by Design**: Explicit confirmation for destructive filesystem operations and atomic writes for preferences, notes, and user-initiated edits.
- **Speed & Restraint**: Keyboard-driven navigation (`Ctrl+K` global search, `Ctrl+Shift+Space` quick launcher), dark-first minimal interface with a full light theme.

---

## Technology Stack

- **Desktop Shell & Backend**: Tauri 2, Rust
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, CodeMirror 6, PDF.js, Lucide Icons
- **Database & Search**: SQLite (WAL mode) + FTS5 full-text search
- **Filesystem Monitoring**: `notify-rs`

---

## Core Capabilities

- **Indexed Library & Instant Search**: Selective folder indexing with configurable exclusions, live filesystem watcher, paginated/virtualized list and grid views, and `Ctrl+K` global FTS5 search.
- **Virtual Collections & Project Workspaces**: Organize files across multiple virtual collections and project workspaces via drag-and-drop or Inspector controls without duplicating disk files.
- **Integrated Multi-Tab Viewers**: Built-in viewers for Markdown/Text (CodeMirror + DOMPurify preview + autosave), PDF (PDF.js + text selection + search + bookmarks/highlights/thumbnails), Code (read-only by default), Images (zoom/rotation + cached blobs), CSV/TSV (virtualized sortable table), and DOCX (sanitized read-only preview).
- **Independent Note-Taking System**: Personal and file/PDF-page-linked Markdown notes stored in SQLite (`Ctrl+Shift+N` side-by-side drawer), surviving restarts, renames, moves, and file deletions.
- **Keyboard-Driven UX**: `Ctrl+K` (Global search), `Ctrl+Shift+Space` (Launcher), `Ctrl+1..5` (Sections), `Ctrl+,` (Settings), `Ctrl+B` / `Ctrl+I` (Panels), `Ctrl+Shift+L` (List/Grid), `Ctrl+/` or `?` (Shortcuts reference).

---

## Prerequisites (Ubuntu / Debian Linux)

```bash
sudo apt-get update && sudo apt-get install -y \
  libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev librsvg2-bin \
  libayatana-appindicator3-dev patchelf libxdo-dev build-essential \
  pkg-config libssl-dev desktop-file-utils
```

Also requires:
- Node.js 22+ and `pnpm`
- Rust toolchain (`rustc`, `cargo`)

---

## Development & Release Commands

```bash
# Install frontend dependencies
pnpm install

# Frontend checks & production bundle
pnpm typecheck
pnpm lint
pnpm test
pnpm build

# Run Vite frontend dev server or full Tauri desktop dev mode
pnpm dev
pnpm tauri dev

# Build native Linux binary only
pnpm tauri build --no-bundle

# Build Linux release packages (.deb and .AppImage)
pnpm build:linux

# Verify packaged .deb and .AppImage in a clean isolated environment
./scripts/verify-linux-bundles.sh

# Rust backend checks
cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

---

## Installing Linux Release Packages

- **Debian / Ubuntu (`.deb`)**:
  ```bash
  sudo apt install ./src-tauri/target/release/bundle/deb/FilePilot_1.0.0_amd64.deb
  ```
- **Portable AppImage (`.AppImage`)**:
  ```bash
  chmod +x ./src-tauri/target/release/bundle/appimage/FilePilot_1.0.0_amd64.AppImage
  ./src-tauri/target/release/bundle/appimage/FilePilot_1.0.0_amd64.AppImage
  ```

---

## Project Structure

```text
filepilot/
├── ARCHITECTURE.md               # System design, IPC contracts, security & risks
├── DATABASE_SCHEMA.md            # SQLite + FTS5 relational schema & migrations
├── DEVELOPMENT_PLAN.md           # Phased roadmap & verification checklist
├── CHANGELOG.md                  # Release & milestone history
├── LICENSE                       # MIT license
├── scripts/
│   └── verify-linux-bundles.sh   # Clean-environment .deb & .AppImage verifier
├── src/                          # React + TypeScript frontend
└── src-tauri/                    # Tauri 2 Rust backend, icons & desktop template
```

---

## Documentation

- [System Architecture](ARCHITECTURE.md)
- [Database Schema](DATABASE_SCHEMA.md)
- [Development Plan](DEVELOPMENT_PLAN.md)
- [Changelog](CHANGELOG.md)
