export type NotesFilterTab = 'all' | 'personal' | 'file-linked' | 'favorites';

export interface NoteFileLink {
  id: string;
  noteId: string;
  fileId: string | null;
  filePathSnapshot: string;
  fileNameSnapshot: string;
  pdfPage: number | null;
  fileStatus: string | null;
  createdAt: string;
}

export interface NoteSummary {
  id: string;
  title: string;
  excerpt: string;
  workspaceId: string | null;
  workspaceName: string | null;
  isPinned: boolean;
  isFavorite: boolean;
  tags: string[];
  fileLinkCount: number;
  linkedFiles: NoteFileLink[];
  createdAt: string;
  updatedAt: string;
}

export interface NoteRecord {
  id: string;
  title: string;
  contentMd: string;
  workspaceId: string | null;
  workspaceName: string | null;
  isPinned: boolean;
  isFavorite: boolean;
  tags: string[];
  linkedFiles: NoteFileLink[];
  createdAt: string;
  updatedAt: string;
}

export interface NoteListQuery {
  filter?: NotesFilterTab;
  search?: string;
  tag?: string;
  workspaceId?: string;
  fileId?: string;
  pdfPage?: number;
  limit?: number;
}

export interface CreateNoteInput {
  title?: string;
  contentMd?: string;
  workspaceId?: string | null;
  isPinned?: boolean;
  tags?: string[];
  fileId?: string | null;
  pdfPage?: number | null;
}

export interface UpdateNoteInput {
  id: string;
  title?: string;
  contentMd?: string;
  workspaceId?: string | null;
  clearWorkspace?: boolean;
  isPinned?: boolean;
  tags?: string[];
}
