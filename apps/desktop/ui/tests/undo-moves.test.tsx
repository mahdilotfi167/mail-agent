import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetMockRuntime } from '@/api/mock';
import { renderApp } from './render';

const rows = async () => within(await screen.findByRole('region', { name: 'Messages' })).findAllByRole('option');
const titles = async () => (await rows()).map((row) => row.getAttribute('data-row-id') ?? row.textContent);

async function undo() {
  const toast = (await screen.findAllByRole('status')).find((node) => within(node).queryByRole('button', { name: 'Undo' }))!;
  await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
}

describe('Undo after moving mail', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('mailagent:agent-open:v1', '0');
    resetMockRuntime();
  });

  for (const action of ['Archive', 'Delete']) {
    it(`brings the conversation back after ${action} from the reader`, async () => {
      renderApp('#/mail/f-inbox');
      const before = await titles();
      await userEvent.click((await rows())[0]!);
      const reader = await screen.findByRole('article', { name: 'Message' });
      await userEvent.click(within(reader).getAllByRole('button', { name: action })[0]!);
      await waitFor(async () => expect(await titles()).not.toContain(before[0]));
      await undo();
      await waitFor(async () => expect(await titles()).toContain(before[0]));
    });

    it(`brings it back after ${action} from the list, with Ctrl+Z`, async () => {
      renderApp('#/mail/f-inbox');
      const before = await titles();
      const row = (await rows())[0]!;
      await userEvent.pointer({ keys: '[MouseRight]', target: row });
      await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${action}`) }));
      await waitFor(async () => expect(await titles()).not.toContain(before[0]));
      await screen.findByRole('button', { name: 'Undo' });
      await userEvent.keyboard('{Control>}z{/Control}');
      await waitFor(async () => expect(await titles()).toContain(before[0]));
    });
  }
});
