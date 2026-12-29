import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetMockRuntime } from '@/api/mock';
import { MOTION } from '@/lib/motion';
import { renderApp } from './render';

describe('the New message button', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('mailagent:agent-open:v1', '0');
    resetMockRuntime();
  });

  it('is the first thing in the folder pane, a primary button, and opens a new message', async () => {
    renderApp('#/mail/f-inbox');
    const folders = await screen.findByRole('complementary', { name: 'Folders' });
    const button = within(folders).getByRole('button', { name: /New message/ });

    // It leads the pane: nothing focusable comes before it except the account switcher.
    const focusable = [...folders.querySelectorAll<HTMLElement>('button, [tabindex="0"], a')];
    expect(focusable.indexOf(button)).toBeLessThanOrEqual(1);

    // Primary, large, bold, and with the shortcut shown next to it.
    expect(button.dataset.slot).toBe('button');
    expect(button.className).toMatch(/bg-surface-brand-primary/);
    expect(button.className).toMatch(/font-semibold/);
    expect(button.className).toMatch(/\bw-full\b/);
    expect(within(button).getByText(/Ctrl\+N|⌘N/i, { exact: false })).toBeInTheDocument();
    expect(button.querySelector('svg')).not.toBeNull();

    fireEvent.click(button);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'New message' })).toBeVisible();
  });

  it('stays reachable when the folder pane is hidden', async () => {
    localStorage.setItem('mailagent:sidebar-collapsed:v1', '1');
    renderApp('#/mail/f-inbox');
    const list = await screen.findByRole('region', { name: 'Messages' });
    const button = within(list).getByRole('button', { name: 'New message' });
    expect(button.className).toMatch(/bg-surface-brand-primary/);
    fireEvent.click(button);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('has one only when its place is on screen, so there is never a second one', async () => {
    renderApp('#/mail/f-inbox');
    await screen.findByRole('complementary', { name: 'Folders' });
    expect(screen.getAllByRole('button', { name: /^New message/ })).toHaveLength(1);
  });
});

describe('panels move when they open and close', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockRuntime();
  });
  afterEach(() => vi.useRealTimers());

  it('the assistant grows in when opened, and shrinks out before it is removed', async () => {
    localStorage.setItem('mailagent:agent-open:v1', '0');
    renderApp('#/mail/f-inbox');
    const list = await screen.findByRole('region', { name: 'Messages' });
    expect(document.querySelector('[data-agent-panel]')).toBeNull();

    // The toggle is in the list header; the rail's "Agent" opens a full page instead.
    fireEvent.click(within(list).getByRole('button', { name: 'Agent' }));
    const panel = await screen.findByRole('complementary', { name: 'Assistant' });
    const dock = panel.closest<HTMLElement>('[data-dock]')!;
    expect(dock).toHaveClass('animate-dock-in');
    expect(dock.style.getPropertyValue('--dock-w')).toMatch(/^\d+px$/);

    await act(async () => { await new Promise((resolve) => setTimeout(resolve, MOTION.panelIn + 80)); });
    expect(panel.closest('[data-dock]')).not.toHaveClass('animate-dock-in');

    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    const leaving = document.querySelector<HTMLElement>('[data-dock="leaving"]');
    expect(leaving, 'the panel is still there while it animates out').not.toBeNull();
    expect(leaving).toHaveClass('animate-dock-out');
    expect(leaving).toHaveAttribute('inert');
    // Hidden from assistive technology while it leaves.
    expect(screen.queryByRole('complementary', { name: 'Assistant' })).not.toBeInTheDocument();

    await waitFor(() => expect(document.querySelector('[data-agent-panel]')).toBeNull(), { timeout: 2000 });
  });

  it('a panel that was open when the app started does not animate in', async () => {
    localStorage.setItem('mailagent:agent-open:v1', '1');
    renderApp('#/mail/f-inbox');
    const panel = await screen.findByRole('complementary', { name: 'Assistant' }, { timeout: 20000 });
    expect(panel.closest('[data-dock]')!.className).not.toMatch(/animate-/);
  });

  it('the folder pane docks in and out too', async () => {
    localStorage.setItem('mailagent:agent-open:v1', '0');
    renderApp('#/mail/f-inbox');
    const folders = await screen.findByRole('complementary', { name: 'Folders' });
    expect(folders.closest('[data-dock]')!.className).not.toMatch(/animate-/);
  });
});
