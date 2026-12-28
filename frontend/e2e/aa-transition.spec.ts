// AS-IS/TO-BE: 두 배치안을 짝지어 보고 Excel로 내려받고 결정으로 넘긴다. 버전 비교에는 지운 것이 보인다.
import { test, expect, type Page } from '@playwright/test';
import { TEST_PREFIX, skipReason } from './env';
import { deleteAaProject } from './api';

test.skip(!!skipReason, skipReason || '');

let created: { id: string; name: string } | null = null;
test.afterEach(async () => { if (created) await deleteAaProject(created.id, created.name); created = null; });
const shot = (page: Page, name: string) => process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }) : undefined;

async function openStudio(page: Page) {
  const name = `${TEST_PREFIX} transition ${new Date().toISOString().slice(0, 19)}`;
  await page.goto('/aa/projects');
  await page.getByRole('button', { name: '새 프로젝트' }).first().click();
  const dialog = page.getByRole('dialog', { name: '새 프로젝트' });
  await dialog.getByTestId('aa-template-sample-migration').click();
  await dialog.getByPlaceholder('예: AI Platform Reports').fill(name);
  await dialog.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/aa\/projects\/[0-9a-f-]{36}\/architecture/, { timeout: 60_000 });
  created = { id: page.url().match(/projects\/([0-9a-f-]{36})/)![1], name };
  await expect(page.getByTestId('aa-node').first()).toBeVisible();
}

test('배치안 두 개를 짝지어 보고, 거르고, 바꾸고, 내려받는다', async ({ page }) => {
  test.setTimeout(120_000);
  await openStudio(page);
  await page.getByTestId('aa-view-tab-aws').click();
  await page.getByTestId('aa-transition-open').click();
  const rows = page.getByTestId('aa-transition-row');
  await expect(rows.filter({ hasText: '조회 API' })).toHaveAttribute('data-status', 'moved', { timeout: 60_000 });
  await expect(rows.filter({ hasText: '정산 배치' })).toHaveAttribute('data-status', 'removed');
  await expect(page.getByTestId('aa-transition-from').locator('option:checked')).toContainText('현재 · VM');
  await expect(page.getByTestId('aa-transition-to').locator('option:checked')).toContainText('목표 · EKS');
  await expect(page.getByTestId('aa-transition-loose')).toContainText('기존 LB');
  await shot(page, 'transition');

  await page.getByTestId('aa-transition-counts').getByRole('button', { name: /AS-IS에만 있음/ }).click();
  await expect(rows).toHaveCount(1);
  await page.getByTestId('aa-transition-swap').click();
  await expect(rows.filter({ hasText: '정산 배치' })).toHaveAttribute('data-status', 'added');
  await page.reload();
  await expect(rows.filter({ hasText: '정산 배치' })).toHaveAttribute('data-status', 'added');
  await page.getByTestId('aa-transition-swap').click();

  const download = page.waitForEvent('download');
  await page.getByTestId('aa-transition-excel').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  if (process.env.E2E_SHOTS) await file.saveAs(`${process.env.E2E_SHOTS}/transition.xlsx`);

  // 휴대폰 폭에서도 화면이 옆으로 밀리지 않는다
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, 'transition-phone');
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByTestId('aa-transition-decide').click();
  await expect(page.getByTestId('aa-decision-editor').getByTestId('aa-compare-option')).toHaveCount(2, { timeout: 60_000 });
});

test('버전 비교에서 지운 노드와 선이 예전 자리에 보인다', async ({ page }) => {
  test.setTimeout(120_000);
  await openStudio(page);
  await page.getByRole('button', { name: '버전 발행' }).click();
  await page.getByTestId('aa-publish-submit').click();
  await expect(page.getByTestId('aa-import-toast')).toContainText('발행했습니다');
  await page.locator('.react-flow__node').filter({ hasText: '정산 배치' }).first().click();
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/draft') && r.ok());
  await page.keyboard.press('Delete');
  await page.getByTestId('aa-delete-components').click();
  await saved;
  await page.goto(`/aa/projects/${created!.id}/compare`);
  const canvas = page.getByTestId('aa-compare-canvas');
  await expect(canvas.locator('rect[data-tone="removed"]')).toHaveCount(1, { timeout: 60_000 });
  await expect(canvas.locator('line[data-tone="removed"]')).toHaveCount(1);
  await shot(page, 'compare-removed');
});
