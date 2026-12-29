import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderApp } from './render';

describe('reader layout', () => {
  it('puts the summary box and the messages in the same centred column', async () => {
    renderApp('#/mail/f-inbox/c-budget');
    await screen.findByRole('complementary', { name: 'AI summary' });
    await waitFor(() => expect(document.querySelectorAll('[data-reader-column]').length).toBe(2));
    const [summary, messages] = [...document.querySelectorAll('[data-reader-column]')];
    // One shared class string, so the width, centring and side padding cannot drift apart.
    const shared = (node: Element) => node.className.split(/\s+/).filter((name) => /^(mx-auto|w-full|max-w-|px-)/.test(name)).sort().join(' ');
    expect(shared(summary!)).toBe(shared(messages!));
    expect(shared(summary!)).toContain('max-w-[980px]');
    expect(summary!.querySelector('[data-triage-card]')).not.toBeNull();
    expect(messages!.querySelector('[data-message-id]')).not.toBeNull();
  });
});
