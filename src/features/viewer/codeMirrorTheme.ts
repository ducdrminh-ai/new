import { css } from '@codemirror/lang-css';
import { cpp } from '@codemirror/lang-cpp';
import { html } from '@codemirror/lang-html';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { yaml } from '@codemirror/lang-yaml';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export const filePilotEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--bg-canvas)',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-mono)',
    fontSize: '12.5px',
    height: '100%',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.6',
    overflow: 'auto',
  },
  '.cm-content': {
    caretColor: 'var(--accent)',
    padding: '14px 0',
  },
  '.cm-line': {
    padding: '0 16px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-sidebar)',
    color: 'var(--text-muted)',
    borderRight: '1px solid var(--border-subtle)',
    userSelect: 'none',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--bg-hover)',
    color: 'var(--text-primary)',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--bg-hover)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '&.cm-focused .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--bg-active)',
  },
  '.cm-panels': {
    backgroundColor: 'var(--bg-sidebar)',
    color: 'var(--text-primary)',
    borderBottom: '1px solid var(--border-subtle)',
  },
  '.cm-searchMatch': {
    backgroundColor: 'var(--bg-active)',
    outline: '1px solid var(--accent)',
  },
  '.cm-textfield': {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-default)',
    borderRadius: '4px',
  },
  '.cm-button': {
    backgroundColor: 'var(--bg-elevated)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-default)',
    borderRadius: '4px',
  },
});

export function languageExtensionForFile(extension: string): {
  label: string;
  extension: Extension | null;
} {
  const ext = extension.trim().toLowerCase();
  switch (ext) {
    case 'md':
    case 'markdown':
    case 'mdx':
      return { label: 'Markdown', extension: markdown() };
    case 'py':
    case 'pyi':
      return { label: 'Python', extension: python() };
    case 'c':
    case 'h':
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
      return { label: 'C / C++', extension: cpp() };
    case 'java':
      return { label: 'Java', extension: java() };
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return {
        label: ext === 'jsx' ? 'JSX' : 'JavaScript',
        extension: javascript({ jsx: ext === 'jsx' }),
      };
    case 'ts':
    case 'tsx':
      return {
        label: ext === 'tsx' ? 'TSX' : 'TypeScript',
        extension: javascript({ typescript: true, jsx: ext === 'tsx' }),
      };
    case 'json':
    case 'jsonc':
      return { label: 'JSON', extension: json() };
    case 'yaml':
    case 'yml':
      return { label: 'YAML', extension: yaml() };
    case 'html':
    case 'htm':
      return { label: 'HTML', extension: html() };
    case 'css':
    case 'scss':
      return { label: 'CSS', extension: css() };
    case 'rs':
      return { label: 'Rust', extension: rust() };
    default:
      return { label: ext ? ext.toUpperCase() : 'Plain Text', extension: null };
  }
}
