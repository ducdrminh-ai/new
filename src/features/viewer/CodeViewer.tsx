import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/context/appContextStore';
import { extractErrorMessage, readTextFile, saveTextFile } from '@/lib/tauri';
import type { ViewerTab } from '@/types/viewer';
import { isConflictError } from './base64';
import { filePilotEditorTheme, languageExtensionForFile } from './codeMirrorTheme';

export function CodeViewer({ tab }: { tab: ViewerTab }) {
  const { setTabDirty, openFileDefault, bumpLibraryRefresh } = useApp();
  const lang = languageExtensionForFile(tab.file.extension);

  const [editable, setEditable] = useState<boolean>(false);
  const [content, setContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [modifiedAt, setModifiedAt] = useState<string | null>(tab.file.modifiedAt);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [conflict, setConflict] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const editCompartmentRef = useRef<Compartment>(new Compartment());
  const contentRef = useRef<string>('');
  const modifiedAtRef = useRef<string | null>(tab.file.modifiedAt);
  const editableRef = useRef<boolean>(false);
  const savingRef = useRef<boolean>(false);

  const isDirty = editable && content !== savedContent;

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
      if (viewRef.current) {
        const doc = viewRef.current.state.doc.toString();
        if (doc !== payload.content) {
          viewRef.current.dispatch({
            changes: { from: 0, to: doc.length, insert: payload.content },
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
      if (!editableRef.current || savingRef.current) return;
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

  // Mount CodeMirror read-only by default
  useEffect(() => {
    const host = hostRef.current;
    if (loading || !host) return;

    const langExts = lang.extension ? [lang.extension] : [];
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
          ...langExts,
          editCompartmentRef.current.of([
            EditorState.readOnly.of(!editableRef.current),
            EditorView.editable.of(editableRef.current),
          ]),
          filePilotEditorTheme,
          keymap.of([
            {
              key: 'Mod-s',
              run: () => {
                if (editableRef.current) {
                  void performSave(false);
                  return true;
                }
                return false;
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
            }
          }),
        ],
      }),
      parent: host,
    });

    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [lang.extension, loading, performSave]);

  useEffect(() => {
    editableRef.current = editable;
    if (viewRef.current) {
      viewRef.current.dispatch({
        effects: editCompartmentRef.current.reconfigure([
          EditorState.readOnly.of(!editable),
          EditorView.editable.of(editable),
        ]),
      });
    }
  }, [editable]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted contexts.
    }
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]"
      onKeyDown={(e) => {
        if (editable && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void performSave(false);
        }
      }}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Badge tone="neutral">{lang.label}</Badge>
          <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
            {tab.file.name}
          </span>
          <Badge tone={editable ? 'warn' : 'neutral'}>
            {editable ? 'Editing Enabled' : 'Read-Only'}
          </Badge>
          {isDirty ? <Badge tone="warn">Unsaved</Badge> : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (viewRef.current) {
                openSearchPanel(viewRef.current);
              }
            }}
          >
            <Search className="h-3.5 w-3.5" />
            <span>Search</span>
          </Button>

          <Button variant="ghost" size="sm" onClick={() => void handleCopyCode()}>
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </Button>

          <Button
            variant={editable ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setEditable((v) => !v)}
          >
            {editable ? <Lock className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
            <span>{editable ? 'Lock Read-Only' : 'Enable Editing'}</span>
          </Button>

          {editable ? (
            <Button
              variant={isDirty ? 'primary' : 'secondary'}
              size="sm"
              disabled={!isDirty || saving}
              onClick={() => void performSave(false)}
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving…' : 'Save'}</span>
            </Button>
          ) : null}

          <Button
            variant="secondary"
            size="sm"
            onClick={() => void openFileDefault(tab.file.id)}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>External Editor</span>
          </Button>
        </div>
      </div>

      {conflict ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-warn)]/40 bg-[var(--bg-surface)] px-4 py-2 text-[12px]"
        >
          <span className="flex items-center gap-2 text-[var(--status-warn)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              File changed on disk externally since opened ({modifiedAt ?? 'newer disk timestamp'}).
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
          ref={hostRef}
          aria-label={`${tab.file.name} code viewer`}
          data-readonly={editable ? 'false' : 'true'}
          className="min-h-0 flex-1 overflow-hidden"
        />
      )}
    </div>
  );
}
