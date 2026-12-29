import { demoCopy } from './fixtures.mjs';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function capture(work) {
  const server = await createServer({
    root: resolve('apps/desktop/ui'),
    plugins: [demoCopy],
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
  });
  let browser;
  try {
    await server.listen();
    const origin = new URL(server.resolvedUrls.local[0]).origin;
    browser = await chromium.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH });
    for (const [scene, prompt] of [
      ['briefing', 'What does Sara need?'],
      ['approval', 'Draft a reply to Sara.'],
    ]) {
      const dir = resolve(work, scene);
      await mkdir(dir, { recursive: true });
      const page = await browser.newPage({
        viewport: { width: 1440, height: 880 }, timezoneId: 'UTC',
        locale: 'en-US', colorScheme: scene === 'approval' ? 'dark' : 'light',
        reducedMotion: 'reduce', serviceWorkers: 'block',
      });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await page.clock.setFixedTime(new Date('2026-12-09T10:42:00Z'));
      await page.addInitScript(() => localStorage.setItem("mailagent:mock-agent-stream-ms", "35"));
      await page.goto(origin + '/?mock=1', { timeout: 90000 });
      const button = name => page.getByRole('button', { name, exact: true });
      const input = page.getByPlaceholder('Ask about your mail…');
      const budget = page.locator('[data-message-id="c-budget"]');
      const marks = {};
      async function mark(name, target) {
        const {x, y, width, height} = await target.boundingBox();
        marks[name] = [Math.round(x + width / 2), Math.round(y + height / 2)];
      }
      async function snap(name) {
        await page.screenshot({path: resolve(dir, name + '.png'), animations: 'disabled', caret: 'hide'});
      }
      await button('New chat').click();
      await page.mouse.move(0, 0);
      await input.waitFor();
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByText('Save draft reply to Sara')).toHaveCount(0);
      await mark('thread', budget);
      await page.waitForTimeout(250);
      await snap('inbox');
      await budget.click();
      await page.mouse.move(0, 0);
      await expect(page.getByRole('article', {name:'Message'})).toContainText('Q4 budget review');
      await input.click();
      await mark('ask', input);
      await snap('open');
      const chunks = prompt.match(/.{1,2}/g);
      for (const [i, chunk] of chunks.entries()) {
        await input.pressSequentially(chunk);
        await snap('type' + i);
      }
      marks.count = chunks.length;
      await mark('send', button('Send'));
      await button('Send').click();
      await page.mouse.move(0, 0);
      await expect(input).toHaveValue('');
      await snap('waiting');
      await button('Send').waitFor();
      if (scene === 'briefing') {
        await expect(page.getByText(/needs two answers/).first()).toBeVisible({timeout:15000});
      } else {
        await expect(button('Deny')).toBeEnabled({timeout:15000});
        await mark('deny', button('Deny'));
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      await snap('result');
      if (scene === 'approval') {
        await button('Deny').click();
        await page.mouse.move(0, 0);
        await expect(page.getByText(/Nothing was changed|Denied by you/).first()).toBeVisible();
        await page.waitForTimeout(250);
        await snap('denied');
      }
      if (errors.length) throw new Error(errors.join('\n'));
      await writeFile(resolve(dir, 'marks.json'), JSON.stringify(marks));
      console.log(scene, marks);
      await page.close();
    }
    // Persian calendar
    const calendar = await browser.newPage({
      viewport: { width: 1440, height: 880 }, timezoneId: 'UTC',
      locale: 'fa-IR', reducedMotion: 'reduce', serviceWorkers: 'block',
    });
    await calendar.route('**/*', route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await calendar.clock.setFixedTime(new Date('2026-12-09T10:42:00Z'));
    await calendar.addInitScript(() => {
      localStorage.setItem('mailagent:settings:v1', JSON.stringify({language:'fa',theme:'light'}));
      localStorage.setItem('mailagent:language:v1', 'fa');
    });
    await calendar.goto(origin + '/?mock=1');
    await expect(calendar.locator('html')).toHaveAttribute('dir','rtl');
    await calendar.getByRole('button',{name:'بستن',exact:true}).first().click();
    await calendar.getByRole('navigation').getByRole('button',{name:'تقویم',exact:true}).click();
    await calendar.mouse.move(0,0);
    await expect(calendar.getByText('Atlas launch review',{exact:true}).first()).toBeVisible();
    await calendar.evaluate(() => document.fonts.ready);
    await calendar.screenshot({path: resolve(work,'calendar-fa.png'), animations:'disabled'});
  } finally {
    await browser?.close();
    await server.close();
  }
}
