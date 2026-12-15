import { test, expect, type Page } from '@playwright/test';

async function visit(page: Page, slug: string, name: string) {
  await page.goto('posts/vllm/' + slug + '/');
  const figure = page.getByRole('group', { name, exact: true });
  await figure.scrollIntoViewIfNeeded();
  await expect(page.locator('astro-island:not([ssr])').filter({ has: figure })).toBeAttached();
  return figure;
}
const chapter = '03-paged-attention-and-block-kv-cache';
const name = '连续分配、逐轮写入与空闲区检查';

test('playback changes slots and explanation, holds on pause and replays', async ({
  page,
  isMobile,
}) => {
  await page.clock.install();
  const figure = await visit(page, chapter, name);
  const slot = isMobile
    ? figure.locator('.kv-compact__grid').first().locator('.kv-compact__cell').nth(3)
    : figure.getByRole('button', { name: /物理连续槽 3（A）/ });
  const restart = figure.getByRole('button', { name: '重播', exact: true });
  await restart.click();
  await expect(slot).toBeVisible();
  async function checkSlot(written: boolean) {
    if (isMobile) await expect(slot).toHaveText(written ? 'A' : '');
    else
      await expect(slot).toHaveAccessibleName(
        written ? /^3 3，物理连续槽 3/ : /^预 3，物理连续槽 3/,
      );
  }
  await checkSlot(false);
  await expect(figure).toContainText('读完提示词后');
  await figure.getByRole('button', { name: '暂停演示' }).click();
  const counter = figure.locator('.kv-stepper [aria-live]');
  const paused = await counter.textContent();
  await page.clock.runFor(2500);
  await expect(counter).toHaveText(paused!);
  await checkSlot(false);
  await figure.getByRole('button', { name: '继续播放' }).click();
  await page.clock.runFor(2600);
  await checkSlot(true);
  await expect(figure).toContainText('A 已写入');
  await restart.click();
  await checkSlot(false);
  await expect(figure).toContainText('读完提示词后');
});

test('reduced motion stays still and supports manual stepping', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  const figure = await visit(page, chapter, name);
  await figure.getByRole('button', { name: '重播', exact: true }).click();
  const counter = figure.locator('.kv-stepper [aria-live]');
  await page.clock.runFor(2600);
  await expect(counter).toContainText('1 /');
  await figure.getByRole('button', { name: '下一步' }).click();
  await expect(counter).toContainText('2 /');
  await figure.getByRole('button', { name: '上一步' }).click();
  await expect(counter).toContainText('1 /');
  const slider = figure.getByRole('slider');
  await slider.press('ArrowRight');
  await expect(slider).toHaveValue('6');
});

test('changing the budget updates the scheduled work', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const figure = await visit(
    page,
    '02-continuous-batching-and-scheduler',
    '两条请求正在生成，第三条请求刚到',
  );
  await figure.getByText('16', { exact: true }).first().click();
  await expect(figure.locator('.kv-stepper')).toContainText('C 处理 14 个输入');
});

test('changing the first input invalidates the cached prefix', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const figure = await visit(
    page,
    '05-block-pool-and-prefix-caching',
    '对照两次输入，查看哪些位置可以复用',
  );
  const block = figure.getByRole('button', { name: /检查 P\d+，/ }).first();
  await expect(block).toHaveAccessibleName(/复用/);
  await figure.getByText('位置 0', { exact: true }).first().click();
  await expect(block).toHaveAccessibleName(/重新计算/);
});

test('a full tail triggers a new page on the next write and reset restores the initial slot', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const figure = await visit(page, chapter, 'PagedAttention 逻辑块、页表与一维物理槽位映射交互图');
  const next = figure.getByRole('button', { name: '下一步' });
  const step = figure.locator('.kv-stepper');
  const slots = [28, 29, 30, 31, 4, 5, 6, 7, 12];
  for (const [position, slot] of slots.entries()) {
    if (position > 0) await next.click();
    await expect(step).toContainText(`${position + 1} / 9`);
    await expect(step).toContainText(`位置 ${position} · 槽号 ${slot}`);
    if (position === 4) await expect(figure).toContainText('页表变成 [7, 1]');
    if (position === 7) await expect(figure).toContainText('页表仍为 [7, 1]');
  }
  await expect(figure).toContainText('页表变成 [7, 1, 3]');
  await figure.getByRole('button', { name: '恢复默认', exact: true }).click();
  await expect(step).toContainText('位置 0 · 槽号 28');
});

test('in-flight protection holds P5 until the old window is clear', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const figure = await visit(
    page,
    '07-hybrid-kv-cache-and-hma',
    'Full 组与 SWA 组共享 16 块的 BlockPool，演示分配、回收与异步保护',
  );
  const time = figure.getByRole('combobox');
  await expect(figure).toContainText('Prefill 分配完成');
  await time.selectOption({ label: 't=1' });
  await expect(figure).toContainText('首次检查回收');
  await expect(figure).toContainText('P4 已入队');
  await time.selectOption({ label: 't=3' });
  await expect(figure).toContainText('Full 组已取得 P5');
  await figure.getByText('等计算完成', { exact: true }).click();
  await expect(figure).toContainText('暂时保留');
  await figure.getByText('立即归还', { exact: true }).click();
  await time.selectOption({ label: 't=4' });
  await expect(figure).toContainText('安全边界为 8');
  await expect(figure).not.toContainText('存在覆盖风险');
});
