import { useEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { Kbd } from '@/components/ui/Kbd';
import { useApp } from '@/context/appContextStore';

interface ShortcutEntry {
  action: string;
  keys: string[];
}

interface ShortcutGroup {
  title: string;
  items: ShortcutEntry[];
}

const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Navigation',
    items: [
      { action: 'Global search', keys: ['Ctrl', 'K'] },
      { action: 'Quick launcher', keys: ['Ctrl', 'Shift', 'Space'] },
      { action: 'Overview', keys: ['Ctrl', '1'] },
      { action: 'All Files', keys: ['Ctrl', '2'] },
      { action: 'Collections', keys: ['Ctrl', '3'] },
      { action: 'Workspaces', keys: ['Ctrl', '4'] },
      { action: 'All Notes', keys: ['Ctrl', '5'] },
      { action: 'Settings', keys: ['Ctrl', ','] },
    ],
  },
  {
    title: 'Workspace & Layout',
    items: [
      { action: 'Toggle left sidebar', keys: ['Ctrl', 'B'] },
      { action: 'Toggle right inspector', keys: ['Ctrl', 'I'] },
      { action: 'Toggle List / Grid view', keys: ['Ctrl', 'Shift', 'L'] },
      { action: 'Keyboard shortcuts', keys: ['Ctrl', '/'] },
      { action: 'Shortcuts (unfocused input)', keys: ['?'] },
      { action: 'Close dialog / overlay', keys: ['Esc'] },
    ],
  },
  {
    title: 'Files & Lists',
    items: [
      { action: 'Navigate items', keys: ['↑', '↓'] },
      { action: 'Jump to first / last item', keys: ['Home', 'End'] },
      { action: 'Open selected item', keys: ['Enter'] },
      { action: 'Star / unstar selected file', keys: ['Ctrl', 'Shift', 'F'] },
      { action: 'Range / multi-select', keys: ['Shift / Ctrl', 'Click'] },
    ],
  },
  {
    title: 'Document Viewer & Notes',
    items: [
      { action: 'Close active viewer tab', keys: ['Ctrl', 'W'] },
      { action: 'Reopen closed tab', keys: ['Ctrl', 'Shift', 'T'] },
      { action: 'Toggle split view', keys: ['Ctrl', '\\'] },
      { action: 'Previous / next viewer tab', keys: ['Alt', '← / →'] },
      { action: 'Toggle viewer notes panel', keys: ['Ctrl', 'Shift', 'N'] },
      { action: 'Save active note or file', keys: ['Ctrl', 'S'] },
    ],
  },
];

export function ShortcutsModal() {
  const { shortcutsOpen, setShortcutsOpen } = useApp();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!shortcutsOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    return () => {
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [shortcutsOpen]);

  if (!shortcutsOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--backdrop-overlay)] pt-[10vh] px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          setShortcutsOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="w-full max-w-[680px] overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-overlay)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} />
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close keyboard shortcuts"
            onClick={() => setShortcutsOpen(false)}
            className="rounded-[4px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid max-h-[68vh] grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                {group.title}
              </h3>
              <div className="divide-y divide-[var(--border-subtle)] rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                {group.items.map((item) => (
                  <div
                    key={item.action}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
                  >
                    <span className="text-[var(--text-secondary)]">{item.action}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((keyLabel) => (
                        <Kbd key={keyLabel}>{keyLabel}</Kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-2.5 text-[11px] text-[var(--text-muted)]">
          <span>Works across navigation, library views, integrated viewers, and Markdown notes.</span>
          <Kbd>Esc</Kbd>
        </div>
      </div>
    </div>
  );
}
