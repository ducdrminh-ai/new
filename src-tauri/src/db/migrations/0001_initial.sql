CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS indexed_directories (
    id               TEXT PRIMARY KEY,
    path             TEXT NOT NULL UNIQUE,
    label            TEXT NOT NULL,
    is_paused        INTEGER NOT NULL DEFAULT 0 CHECK (is_paused IN (0, 1)),
    exclusions_json  TEXT NOT NULL DEFAULT '[]',
    last_scan_at     TEXT,
    last_scan_status TEXT NOT NULL DEFAULT 'idle' CHECK (last_scan_status IN ('idle', 'scanning', 'paused', 'error')),
    last_error       TEXT,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
    id              TEXT PRIMARY KEY,
    directory_id    TEXT REFERENCES indexed_directories(id) ON DELETE SET NULL,
    path            TEXT NOT NULL UNIQUE,
    parent_dir      TEXT NOT NULL,
    name            TEXT NOT NULL,
    stem            TEXT NOT NULL,
    extension       TEXT NOT NULL DEFAULT '',
    category        TEXT NOT NULL CHECK (category IN ('document', 'code', 'image', 'archive', 'other')),
    mime_type       TEXT,
    size_bytes      INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT,
    modified_at     TEXT,
    last_indexed_at TEXT NOT NULL,
    content_hash    TEXT,
    fs_dev          INTEGER,
    fs_ino          INTEGER,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'missing', 'inaccessible')),
    text_indexed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_files_directory_id ON files(directory_id);
CREATE INDEX IF NOT EXISTS idx_files_category_status ON files(category, status);
CREATE INDEX IF NOT EXISTS idx_files_modified_at ON files(modified_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_name ON files(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_files_inode ON files(fs_dev, fs_ino);

CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(
    file_id UNINDEXED,
    name,
    extension,
    parent_dir,
    path,
    extracted_text,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS tags (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color      TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collections (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon        TEXT NOT NULL DEFAULT 'folder',
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_files (
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    file_id       TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    sort_order    INTEGER NOT NULL DEFAULT 0,
    added_at      TEXT NOT NULL,
    PRIMARY KEY (collection_id, file_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_files_file_id ON collection_files(file_id);
CREATE INDEX IF NOT EXISTS idx_collection_files_order ON collection_files(collection_id, sort_order);

CREATE TABLE IF NOT EXISTS collection_tags (
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    tag_id        TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (collection_id, tag_id)
);

CREATE TABLE IF NOT EXISTS workspaces (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    icon           TEXT NOT NULL DEFAULT 'briefcase',
    sort_order     INTEGER NOT NULL DEFAULT 0,
    last_opened_at TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_files (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    file_id      TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    is_pinned    INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    sort_order   INTEGER NOT NULL DEFAULT 0,
    added_at     TEXT NOT NULL,
    PRIMARY KEY (workspace_id, file_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_files_file_id ON workspace_files(file_id);
CREATE INDEX IF NOT EXISTS idx_workspace_files_pinned ON workspace_files(workspace_id, is_pinned DESC, sort_order);

CREATE TABLE IF NOT EXISTS workspace_collections (
    workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    added_at      TEXT NOT NULL,
    PRIMARY KEY (workspace_id, collection_id)
);

CREATE TABLE IF NOT EXISTS notes (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL DEFAULT 'Untitled Note',
    content_md   TEXT NOT NULL DEFAULT '',
    workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
    is_pinned    INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_updated_at ON notes(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_workspace_id ON notes(workspace_id);

CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
    note_id UNINDEXED,
    title,
    content_md,
    tags_text,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS note_file_relations (
    id                 TEXT PRIMARY KEY,
    note_id            TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    file_id            TEXT REFERENCES files(id) ON DELETE SET NULL,
    file_path_snapshot TEXT NOT NULL,
    file_name_snapshot TEXT NOT NULL,
    pdf_page           INTEGER CHECK (pdf_page IS NULL OR pdf_page >= 1),
    created_at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_note_file_relations_note_id ON note_file_relations(note_id);
CREATE INDEX IF NOT EXISTS idx_note_file_relations_file_id ON note_file_relations(file_id);
CREATE INDEX IF NOT EXISTS idx_note_file_relations_pdf_page ON note_file_relations(file_id, pdf_page);

CREATE TABLE IF NOT EXISTS note_tags (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, tag_id)
);

CREATE TABLE IF NOT EXISTS file_tags (
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (file_id, tag_id)
);

CREATE TABLE IF NOT EXISTS favorites (
    entity_type TEXT NOT NULL CHECK (entity_type IN ('file', 'note', 'workspace', 'collection')),
    entity_id   TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    PRIMARY KEY (entity_type, entity_id)
);

CREATE TABLE IF NOT EXISTS recent_activity (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type   TEXT NOT NULL CHECK (entity_type IN ('file', 'note', 'workspace', 'collection')),
    entity_id     TEXT NOT NULL,
    action        TEXT NOT NULL CHECK (action IN ('opened', 'modified', 'created', 'annotated', 'renamed', 'moved')),
    metadata_json TEXT NOT NULL DEFAULT '{}',
    occurred_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recent_activity_occurred ON recent_activity(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_recent_activity_entity ON recent_activity(entity_type, entity_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS pdf_annotations (
    id              TEXT PRIMARY KEY,
    file_id         TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    page_number     INTEGER NOT NULL CHECK (page_number >= 1),
    annotation_type TEXT NOT NULL CHECK (annotation_type IN ('highlight', 'bookmark', 'note_anchor')),
    label           TEXT NOT NULL DEFAULT '',
    color           TEXT NOT NULL DEFAULT '#5B8DEF',
    rects_json      TEXT NOT NULL DEFAULT '[]',
    note_id         TEXT REFERENCES notes(id) ON DELETE SET NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pdf_annotations_file_page ON pdf_annotations(file_id, page_number);

CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS open_tabs (
    id         TEXT PRIMARY KEY,
    tab_type   TEXT NOT NULL CHECK (tab_type IN ('file', 'note', 'workspace')),
    entity_id  TEXT NOT NULL,
    title      TEXT NOT NULL,
    pane_index INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active  INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
    state_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
);
