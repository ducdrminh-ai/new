import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import DOMPurify from 'dompurify';
import {
  AlertTriangle,
  Columns2,
  ExternalLink,
  Eye,
  Pencil,
  RefreshCw,
  Save,
  Search,
  WrapText,
} from 'lucide-react';
import { marked } from 'marked';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/context/appContextStore';
import { extractErrorMessage, readTextFile, saveTextFile } from '@/lib/tauri';
import type { ViewerTab } from '@/types/viewer';
import { isConflictError } from './base64';
import { filePilotEditorTheme } from './codeMirrorTheme';

type MarkdownViewMode = 'preview' | 'split' | 'edit';

export function MarkdownTextViewer({ tab }: { tab: ViewerTab }) {
  const { setTabDirty, openFileDefault, bumpLibraryRefresh } = useApp();
  const isMarkdown = tab.viewerKind === 'markdown';

  const [mode, setMode] = useState<MarkdownViewMode>(isMarkdown ? 'split' : 'edit');
  const [lineWrap, setLineWrap] = useState<boolean>(true);
  const [content, setContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [modifiedAt, setModifiedAt] = useState<string | null>(tab.file.modifiedAt);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [conflict, setConflict] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);

  const editorHostRef = useRef<HTMLDivElement>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const wrapCompartmentRef = useRef<Compartment>(new Compartment());
  const contentRef = useRef<string>('');
  const modifiedAtRef = useRef<string | null>(tab.file.modifiedAt);
  const savingRef = useRef<boolean>(false);

  const isDirty = content !== savedContent;

  useEffect(() => {
    setTabDirty(tab.id, isDirty);
  }, [isDirty, setTabDirty, tab.id]);

  const loadFromDisk = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setConflict(false);
    try {
      const payload = await readTextFile(tab.file.id);
      setContent(payload.content);
      setSavedContent(payload.content);
      setModifiedAt(payload.modifiedAt);
      contentRef.current = payload.content;
      modifiedAtRef.current = payload.modifiedAt;
      setLastSavedLabel(null);
      if (editorViewRef.current) {
        const currentDoc = editorViewRef.current.state.doc.toString();
        if (currentDoc !== payload.content) {
          editorViewRef.current.dispatch({
            changes: { from: 0, to: currentDoc.length, insert: payload.content },
          });
        }
      }
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [tab.file.id]);

  useEffect(() => {
    let active = true;
    readTextFile(tab.file.id)
      .then((payload) => {
        if (!active) return;
        setContent(payload.content);
        setSavedContent(payload.content);
        setModifiedAt(payload.modifiedAt);
        contentRef.current = payload.content;
        modifiedAtRef.current = payload.modifiedAt;
        setConflict(false);
        setErrorMsg(null);
        setLastSavedLabel(null);
      })
      .catch((err) => {
        if (active) setErrorMsg(extractErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab.file.id]);

  const performSave = useCallback(
    async (forceOverwrite = false) => {
      if (savingRef.current) return;
      savingRef.current = true;
      setSaving(true);
      setErrorMsg(null);
      try {
        const textToSave = contentRef.current;
        const result = await saveTextFile(
          tab.file.id,
          textToSave,
          forceOverwrite ? null : modifiedAtRef.current,
        );
        setSavedContent(textToSave);
        setModifiedAt(result.modifiedAt);
        modifiedAtRef.current = result.modifiedAt;
        setConflict(false);
        setLastSavedLabel('Saved');
        bumpLibraryRefresh();
      } catch (err) {
        if (isConflictError(err)) {
          setConflict(true);
        } else {
          setErrorMsg(extractErrorMessage(err));
        }
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [bumpLibraryRefresh, tab.file.id],
  );

  // Debounced autosave (1200ms) for text and markdown edits
  useEffect(() => {
    if (loading || !isDirty || conflict) return;
    const timer = window.setTimeout(() => {
      void performSave(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [conflict, content, isDirty, loading, performSave]);

  const showEditor = !isMarkdown || mode === 'edit' || mode === 'split';
  const showPreview = isMarkdown && (mode === 'preview' || mode === 'split');

  // Mount / destroy CodeMirror editor when editor pane is active
  useEffect(() => {
    const host = editorHostRef.current;
    if (loading || !showEditor || !host) {
      return;
    }

    const wrapExt = lineWrap ? [EditorView.lineWrapping] : [];
    const view = new EditorView({
      state: EditorState.create({
        doc: contentRef.current,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          history(),
          bracketMatching(),
          syntaxHighlighting(defaultHighlightStyle),
          search(),
          ...(isMarkdown ? [markdown()] : []),
          wrapCompartmentRef.current.of(wrapExt),
          filePilotEditorTheme,
          keymap.of([
            {
              key: 'Mod-s',
              run: () => {
                void performSave(false);
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const next = update.state.doc.toString();
              contentRef.current = next;
              setContent(next);
              setLastSavedLabel(null);
            }
          }),
        ],
      }),
      parent: host,
    });

    editorViewRef.current = view;
    return () => {
      view.destroy();
      editorViewRef.current = null;
    };
  }, [isMarkdown, lineWrap, loading, performSave, showEditor]);

  const sanitizedHtml = useMemo(() => {
    if (!showPreview) return '';
    const parsed = marked.parse(content, { async: false });
    const rawHtml = typeof parsed === 'string' ? parsed : '';
    return DOMPurify.sanitize(rawHtml);
  }, [content, showPreview]);

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void performSave(false);
        }
      }}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Badge tone="neutral">{isMarkdown ? 'Markdown' : 'Text'}</Badge>
          <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
            {tab.file.name}
          </span>
          {isDirty ? (
            <Badge tone="warn">Unsaved</Badge>
          ) : saving ? (
            <Badge tone="neutral">Saving…</Badge>
          ) : lastSavedLabel ? (
            <Badge tone="ok">{lastSavedLabel}</Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isMarkdown ? (
            <div
              role="group"
              aria-label="Markdown display mode"
              className="flex items-center rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setMode('preview')}
                aria-pressed={mode === 'preview'}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] transition-colors ${
                  mode === 'preview'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Eye className="h-3 w-3" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('split')}
                aria-pressed={mode === 'split'}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] transition-colors ${
                  mode === 'split'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Columns2 className="h-3 w-3" />
                <span>Split</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('edit')}
                aria-pressed={mode === 'edit'}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] transition-colors ${
                  mode === 'edit'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </button>
            </div>
          ) : null}

          {showEditor ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLineWrap((w) => !w)}
                title="Toggle line wrapping"
              >
                <WrapText className="h-3.5 w-3.5" />
                <span>{lineWrap ? 'Wrap: On' : 'Wrap: Off'}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (editorViewRef.current) {
                    openSearchPanel(editorViewRef.current);
                  }
                }}
              >
                <Search className="h-3.5 w-3.5" />
                <span>Find</span>
              </Button>
            </>
          ) : null}

          <Button
            variant={isDirty ? 'primary' : 'secondary'}
            size="sm"
            disabled={loading || saving}
            onClick={() => void performSave(false)}
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => void openFileDefault(tab.file.id)}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Externally</span>
          </Button>
        </div>
      </div>

      {/* Conflict banner */}
      {conflict ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-warn)]/40 bg-[var(--bg-surface)] px-4 py-2 text-[12px]"
        >
          <span className="flex items-center gap-2 text-[var(--status-warn)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              This file was modified externally ({modifiedAt ?? 'newer disk timestamp'}).
            </span>
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void loadFromDisk()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reload from Disk</span>
            </Button>
            <Button variant="danger" size="sm" onClick={() => void performSave(true)}>
              <span>Overwrite Disk Copy</span>
            </Button>
          </div>
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-[var(--status-err)]/40 bg-[var(--bg-surface)] px-4 py-2 text-[12px] text-[var(--status-err)]"
        >
          <span>{errorMsg}</span>
          <Button variant="ghost" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            Open Externally
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="flex flex-1 items-center justify-center text-[12px] text-[var(--text-muted)]">
          Loading {tab.file.name}…
        </div>
      ) : (
        <div
          className={
            showEditor && showPreview
              ? 'grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]'
              : 'flex min-h-0 flex-1 flex-col'
          }
        >
          {showEditor ? (
            <div
              ref={editorHostRef}
              aria-label={`${tab.file.name} editor`}
              className="min-h-0 flex-1 overflow-hidden"
            />
          ) : null}

          {showPreview ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
              <article
                aria-label={`${tab.file.name} preview`}
                className="fp-prose"
                dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
