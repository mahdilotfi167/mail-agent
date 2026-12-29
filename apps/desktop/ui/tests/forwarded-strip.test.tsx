import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SettingsProvider } from '@/app/settings-context';
import { I18nProvider } from '@/i18n/i18n';
import { ForwardedStrip } from '@/components/mail/forwarded-strip';

function Providers({ children }: { children: ReactNode }) {
  return <SettingsProvider><I18nProvider>{children}</I18nProvider></SettingsProvider>;
}

const person = (name: string, email: string) => ({ id: email, name, email });

describe('ForwardedStrip', () => {
  it('shows the original sender, date, recipients and subject as UI', () => {
    const { getByLabelText, container } = render(
      <Providers>
        <ForwardedStrip
          headers={{
            from: person('Amin Mahmoudvandi', 'amin@example.test'),
            sent: 'Tuesday, June 2, 2026 11:00 AM',
            to: [person('Babak D', 'reza@example.test'), person('Devops', 'devops@example.test')],
            cc: [person('Arash M', 'arash@example.test')],
            subject: 'Re: Website launch plan',
          }}
        />
      </Providers>,
    );
    expect(getByLabelText('Forwarded message')).toBeTruthy();
    const text = container.textContent ?? '';
    expect(text).toContain('Amin Mahmoudvandi');
    expect(text).toContain('Tuesday, June 2, 2026 11:00 AM');
    expect(text).toContain('Babak D');
    expect(text).toContain('Arash M');
    expect(text).toContain('Re: Website launch plan');
    expect(text).not.toContain('From:');
  });

  it('gives a Persian subject a right-to-left direction', () => {
    const { container } = render(
      <Providers>
        <ForwardedStrip headers={{ from: person('سارا احمدی', 's@example.test'), to: [], cc: [], subject: 'صورت جلسه' }} />
      </Providers>,
    );
    const subject = Array.from(container.querySelectorAll('span[dir]')).find((node) => node.textContent?.includes('صورت جلسه'));
    expect(subject?.getAttribute('dir')).toBe('rtl');
  });

  it('collapses long recipient lists to a count', () => {
    const many = Array.from({ length: 6 }, (_, index) => person(`User ${index}`, `u${index}@example.test`));
    const { container } = render(
      <Providers>
        <ForwardedStrip headers={{ from: person('A', 'a@example.test'), to: many, cc: [] }} />
      </Providers>,
    );
    expect(container.textContent).toContain('+3');
    expect(container.textContent).not.toContain('User 5');
  });
});

describe('history with no text', () => {
  it('says so instead of showing an empty card', async () => {
    const { QuotedHistory } = await import('@/components/mail/quoted-history');
    const { fireEvent } = await import('@testing-library/react');
    const { container, getByRole } = render(
      <Providers>
        <QuotedHistory
          accountId="acc"
          messageId="m1"
          attachments={[]}
          theme="light"
          quoted={[{ headers: { from: person('Omid N', 'a@example.test'), to: [], cc: [], subject: 'invoice-import-draft' } }]}
        />
      </Providers>,
    );
    fireEvent.click(getByRole('button', { name: /earlier message/ }));
    expect(container.textContent).toContain('Omid N');
    expect(container.textContent).toContain('invoice-import-draft');
    expect(container.textContent).toContain('No message text');
  });
});
