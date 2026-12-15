import { expect, test } from '@playwright/test';

test('Mermaid 视图切换保留原图、题注、灯箱和打印', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('posts/vllm/06-kv-cache-manager-and-scheduler-protocol/');
  const figure = page.locator('.wisp-pele').filter({
    has: page.locator('figcaption', { hasText: '前缀查找、容量检查与块分配' }),
  });
  const reader = figure.locator('.wisp-pele-reader');
  const svg = figure.locator('.wisp-pele-body > svg');
  const steps = reader.locator('.wisp-seq-step');
  await expect(steps).toHaveCount(20);
  await expect(steps.first()).toContainText('get_computed_blocks()');
  await expect(steps.nth(8)).toContainText('allocate_slots()');
  await expect(reader).toBeVisible();
  await expect(svg).toBeHidden();
  const caption = figure.locator('figcaption');
  const body = (await reader.boundingBox())!;
  expect((await caption.boundingBox())!.y).toBeGreaterThanOrEqual(body.y + body.height - 1);
  await figure.getByRole('button', { name: '原图', exact: true }).press('Enter');
  await expect(svg).toBeVisible();
  await figure.getByRole('button', { name: '消息顺序' }).press('Space');
  await expect(reader).toBeVisible();
  await figure.locator('[data-wisp-lightbox-trigger]').click();
  await expect(page.locator('dialog[open] svg.pele-sequence')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.emulateMedia({ media: 'print' });
  await expect(svg).toBeVisible();
  await expect(reader).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 1280, height: 850 });
  await expect(svg).toBeVisible();
  await expect(figure.locator('.wisp-pele-options')).toBeHidden();
});

test('窄屏类图、并行泳道和独立决策分支', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('posts/vllm/05-block-pool-and-prefix-caching/');
  const reader = page.locator('.wisp-pele-reader').first();
  await expect(reader.locator('.wisp-uml-edge')).toHaveCount(7);
  await reader.getByText('BlockPool', { exact: true }).filter({ visible: true }).last().click();
  await expect(reader.locator('.wisp-uml-member').first()).toBeVisible();
  expect(await reader.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await page.goto('posts/vllm/08-worker-and-model-runner-v2/');
  const parallel = page.locator('.wisp-pele').filter({ hasText: '采样结果的异步拷贝与状态写回' });
  await expect(parallel.locator('.wisp-pele-body')).toBeVisible();
  await expect(parallel.locator('.wisp-pele-options')).toHaveCount(0);
  await page.goto('posts/vllm-ascend/10-ascend-megamoe-and-mc2/');
  const tree = page.locator('.wisp-pele-reader').filter({ has: page.locator('.wisp-tree-node') });
  await expect(tree.locator('summary')).toHaveCount(3);
  await tree.locator('summary').filter({ hasText: 'A5:' }).click();
  await expect(tree.locator('details[open]')).toContainText('num_experts_per_tok');
  expect(await tree.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
});
