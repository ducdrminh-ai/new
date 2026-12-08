import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import * as tauriApi from '@/lib/tauri';
import { DEFAULT_PREFERENCES } from '@/types/system';

vi.mock('@/lib/tauri', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tauri')>();
  return {
    ...actual,
    getAppInfo: vi.fn(actual.getAppInfo),
    getUiPreferences: vi.fn(actual.getUiPreferences),
    saveUiPreferences: vi.fn(actual.saveUiPreferences),
  };
});

describe('FilePilot Desktop Foundation', () => {
  it('renders loading skeletons while hydrating and resolves to the Overview dashboard', async () => {
    let resolvePrefs: (val: typeof DEFAULT_PREFERENCES) => void = () => {};
    vi.mocked(tauriApi.getUiPreferences).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePrefs = resolve;
        }),
    );

    render(<App />);

    expect(screen.getByTestId('loading-skeleton')).toBeInTheDocument();
    expect(screen.getByTestId('inspector-skeleton')).toBeInTheDocument();

    resolvePrefs(DEFAULT_PREFERENCES);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open global search' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Quick category filter' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Overview layout' })).toBeInTheDocument();
    expect(screen.getByText(/0 files indexed · 0 dirs/i)).toBeInTheDocument();
    expect(screen.getByText('Recently Opened')).toBeInTheDocument();
    expect(screen.getByText('Frequently Accessed Workspaces')).toBeInTheDocument();
    expect(screen.queryByText(/good (morning|afternoon|evening)/i)).not.toBeInTheDocument();

    // Indexing Status now lives in the compact sidebar footer popover
    expect(screen.queryByRole('dialog', { name: 'Indexing Status' })).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Indexing status summary' }));
    const statusPopover = screen.getByRole('dialog', { name: 'Indexing Status' });
    expect(statusPopover).toBeInTheDocument();
    expect(within(statusPopover).getByText('Indexed folders')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Indexing Status' })).not.toBeInTheDocument();
  });

  it('defaults to dark theme and switches cleanly between dark and light themes via sidebar and settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    expect(document.documentElement.dataset.theme).toBe('dark');

    // Toggle theme from the sidebar footer
    await user.click(screen.getByRole('button', { name: /switch to light theme/i }));
    expect(document.documentElement.dataset.theme).toBe('light');

    // Navigate to Settings and toggle back to Dark Theme
    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: 'Settings' }));

    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    const main = screen.getByRole('main');
    const darkThemeBtn = within(main).getByRole('button', { name: /dark theme/i });
    await user.click(darkThemeBtn);

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(darkThemeBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('navigates across all sidebar sections accurately', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });

    const targets = [
      { button: 'All Files', heading: 'All Files', body: 'Your file library is ready' },
      { button: 'Documents', heading: 'Documents', body: 'No indexed documents yet' },
      { button: 'Collections', heading: 'Collections', body: 'No collections created yet' },
      { button: 'Workspaces', heading: 'Workspaces', body: 'No project workspaces yet' },
      { button: 'All Notes', heading: 'All Notes', body: 'No notes yet' },
      { button: 'Settings', heading: 'Settings', body: 'Indexing & Default Exclusions' },
      { button: 'Overview', heading: 'Overview', body: 'Recently Opened' },
    ];

    for (const target of targets) {
      await user.click(within(sidebar).getByRole('button', { name: target.button }));
      expect(screen.getByRole('heading', { level: 1, name: target.heading })).toBeInTheDocument();
      expect(screen.getByText(target.body)).toBeInTheDocument();
    }
  });

  it('toggles left sidebar and right inspector via buttons and keyboard shortcuts', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    expect(sidebar).toHaveAttribute('data-collapsed', 'false');
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeInTheDocument();

    // Collapse sidebar via button
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(sidebar).toHaveAttribute('data-collapsed', 'true');

    // Expand sidebar via Ctrl+B
    await user.keyboard('{Control>}b{/Control}');
    expect(sidebar).toHaveAttribute('data-collapsed', 'false');

    // Hide inspector via TopBar button
    await user.click(screen.getByRole('button', { name: 'Hide inspector panel' }));
    expect(screen.queryByRole('complementary', { name: 'Inspector' })).not.toBeInTheDocument();

    // Show inspector via Ctrl+I
    await user.keyboard('{Control>}i{/Control}');
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeInTheDocument();
  });

  it('opens Command Palette with Ctrl+K, filters commands, navigates on Enter, and closes on Esc', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    // Open with Ctrl+K
    await user.keyboard('{Control>}k{/Control}');
    const dialog = screen.getByRole('dialog', { name: 'Global search' });
    expect(dialog).toBeInTheDocument();

    const searchInput = within(dialog).getByLabelText('Command palette search');
    await user.type(searchInput, 'Settings');
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    // Open Quick Launcher via Ctrl+Shift+Space and close with Escape
    await user.keyboard('{Control>}{Shift>} {/Shift}{/Control}');
    expect(screen.getByRole('dialog', { name: 'Quick launcher' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('toggles Library list and grid layout modes', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    });

    const sidebar = screen.getByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: 'All Files' }));

    const listButton = screen.getByRole('button', { name: 'List view' });
    const gridButton = screen.getByRole('button', { name: 'Grid view' });

    expect(listButton).toHaveAttribute('aria-pressed', 'true');
    expect(gridButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(gridButton);
    expect(gridButton).toHaveAttribute('aria-pressed', 'true');
    expect(listButton).toHaveAttribute('aria-pressed', 'false');
  });
});
